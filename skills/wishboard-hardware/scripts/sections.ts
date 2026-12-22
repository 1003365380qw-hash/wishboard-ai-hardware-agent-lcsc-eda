import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

// All bounds are in schematic coordinates (Y up). The preview, editable
// sheet and delivery report consume the same numbered groups.
export type Section={title:string,refs:string[],left:number,bottom:number,right:number,top:number};

type Diagram={parts:{id:string}[],sch:{place:Record<string,number[]>,wires:unknown[]}};

function fail(reason:string):never {
  throw Error("原理图功能分区检查未通过，"+reason+"。已停止导出。");
}

function inside(s:Section,x:number,y:number){
  // Reserve the top strip for the heading.
  return x>s.left&&x<s.right&&y>s.bottom&&y<s.top-30;
}

export function checkSections(sections:Section[],parts:{id:string,at:number[]}[]){
  if(!Array.isArray(sections)||sections.length<2)fail("缺少功能分区");
  if(!parts.every(p=>typeof p.id==="string"&&p.id.trim()&&Array.isArray(p.at)&&p.at.length>=2&&p.at.slice(0,2).every(Number.isFinite)))fail("位号或坐标无效");
  const owners=new Map<string,Section>();
  const positions=new Map(parts.map(p=>[p.id,p.at]));
  if(positions.size!==parts.length)fail("元件位号重复");
  for(const [index,s] of sections.entries()){
    if(!s.title.startsWith(String(index+1).padStart(2,"0")+" ")||!/[\u4e00-\u9fff]/.test(s.title))fail("分区编号或中文功能标题缺失");
    if(!s.title.trim()||!Array.isArray(s.refs)||!s.refs.length||![s.left,s.bottom,s.right,s.top].every(Number.isFinite)||
       s.left<20||s.bottom<20||s.right<=s.left||s.top<=s.bottom+30)fail("存在空分区或边界无效");
    for(const other of sections.slice(0,index)){
      if(s.title===other.title||s.right>=other.left&&other.right>=s.left&&s.top>=other.bottom&&other.top>=s.bottom)
        fail(s.title+" 与 "+other.title+" 标题重复或区框重叠");
    }
    for(const ref of s.refs){
      if(owners.has(ref))fail(ref+" 重复分区");
      const pos=positions.get(ref);
      if(!pos||!inside(s,pos[0],pos[1]))fail(ref+" 不在 "+s.title+" 的器件区域内");
      owners.set(ref,s);
    }
  }
  if(parts.length!==owners.size||parts.some(p=>!owners.has(p.id)))fail("有元件未分区");
  return owners;
}

// Read the exported SCH_PAGE itself. Ignore embedded symbol drawings, which
// also contain text and rectangles. No graphical primitive acts as a wire.
export function checkSectionFile(path:string,sections:Section[],design:Diagram,document:"SCH_PAGE"|"SIMULATION"="SCH_PAGE"){
  const owners=checkSections(sections,design.parts.map(({id})=>({id,at:design.sch.place[id]})));
  const components=new Map<string,number[]>(),refs=new Map<string,string>();
  const frames=new Set<Section>(),headings=new Set<Section>();
  let width=0,height=0,page=false,wires=0;
  for(const row of readFileSync(path,"utf8").trimEnd().split(/\r?\n/)){
    const cut=row.indexOf("||"),{type,id}=JSON.parse(row.slice(0,cut));
    const b=JSON.parse(row.slice(cut+2,-1)||"null");
    if(type==="DOCHEAD")page=b.docType===document;
    if(!page||!b)continue;
    if(type==="COMPONENT")components.set(id,[b.x,b.y]);
    if(type==="ATTR"){
      if(b.key==="Width")width=Number(b.value);
      if(b.key==="Height")height=Number(b.value);
      if(b.key==="Name"&&b.valueVisible&&b.value&&b.x!==null&&["LEFT_MIDDLE","RIGHT_MIDDLE"].includes(b.align)){
        const end=b.x+(b.align==="LEFT_MIDDLE"?1:-1)*String(b.value).length*5.5;
        if(!sections.some(s=>inside(s,b.x,b.y)&&inside(s,end,b.y)))fail(b.value+" 端口名称越过区框");
      }
      if(b.key==="Designator"&&b.value){
        if(refs.has(b.value))fail("位号重复 "+b.value);
        refs.set(b.value,b.parentId);
      }
    }
    if(type==="RECT"&&b.strokeWidth>0&&b.fillStyle==="NONE"){
      const s=sections.find(s=>s.left===b.dotX1&&s.right===b.dotX2&&s.top===b.dotY2&&s.bottom===b.dotY1);
      if(s&&frames.has(s))fail(s.title+" 区框重复");
      if(s)frames.add(s);
    }
    if(type==="TEXT"&&b.fontSize>0){
      const s=sections.find(s=>s.title===b.value&&s.left<b.x&&b.x<s.right&&s.top-30<b.y&&b.y<s.top);
      if(s&&headings.has(s))fail(s.title+" 标题重复");
      if(s)headings.add(s);
    }
    if(type==="LINE"&&b.lineGroup){
      if(!sections.some(s=>inside(s,b.startX,b.startY)&&inside(s,b.endX,b.endY)))fail("引线穿过分区边框或标题");
      wires++;
    }
  }
  for(const s of sections){
    if(!(width>=s.right+20&&height>=s.top+20))fail(s.title+" 超出图框");
    if(!frames.has(s)||!headings.has(s))fail(s.title+" 缺失区框或标题");
    for(const ref of s.refs){
      const at=components.get(refs.get(ref)??"");
      if(!at||!inside(s,at[0],at[1]))fail("导出后 "+ref+" 不在指定区域");
    }
  }
  if(refs.size!==owners.size||wires!==design.sch.wires.length)fail("导出后的元件或引线数量不符");
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try {
    const [summaryFile,designFile,sheetFile]=process.argv.slice(2);
    if(!sheetFile)throw Error("请提供 summary.json、design.json 和原生 .esch2 文件");
    const {info:{sections}}=JSON.parse(readFileSync(summaryFile,"utf8"));
    const design=JSON.parse(readFileSync(designFile,"utf8"));
    checkSectionFile(sheetFile,sections,design);
    console.log(JSON.stringify({check:"native-sections",sections,parts:design.parts.length}));
  }catch(e){
    console.error(e instanceof Error?e.message:"原理图核对失败");
    process.exitCode=1;
  }
}
