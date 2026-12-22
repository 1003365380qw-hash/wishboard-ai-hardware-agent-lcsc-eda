import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import type {Diagram} from "../schematic/design.ts";
import type {Layout,Point} from "./layout.ts";
import {normalize,run} from "../schematic/build.ts";
import {checkSectionFile,type Section} from "../schematic/sections.ts";
import {compareInterconnect} from "../agent/native-board.ts";

// A separate, unpowered pin-to-pin fixture. Never replace the product's parts,
// board outline, layers, placement locks or release data with these headers.
// Each post has a unique X. Each net has a unique Y on the opposite layer.
export function breakout(d:Diagram){
 if(!d.parts.length||d.parts.some(p=>!/^([A-Z]+)\d+$/.test(p.id))||new Set(d.parts.map(p=>p.id)).size!==d.parts.length)
   throw Error("试验板位号重复或无效");
 const nets=[...new Set(d.parts.flatMap(p=>Object.values(p.pins)))];
 const height=500+55*(nets.length-1),x=[120,170],place:Layout['pcb']['place']={};
 const tracks:Layout['pcb']['tracks']=[],vias:Layout['pcb']['vias']=[];
 const pads=d.parts.map(({id:ref,pins})=>{
   const row=x[0]<=x[1]?0:1, y=row?110:height-110, start=x[row];
   const list=Object.entries(pins);
   if(!list.length||list.some(([num,net],i)=>num!==String(i+1)||!net||typeof net!=="string"))throw Error("模块端口不连续，需要先核对引脚");
   const mid=(list.length-1)*50;
   place[ref]=[start+mid,y,270]; x[row]+=(list.length+1)*100;
   return {ref,pads:list.map(([num,net],i)=>({num,net,at:[0,i*100-mid],boardAt:[start+i*100,y] as Point,layer:12,width:60,height:60}))};
 });
 for(const [i,net] of nets.entries()){
   const pins=pads.flatMap(p=>p.pads).filter(p=>p.net===net).sort((a,b)=>a.boardAt[0]-b.boardAt[0]);
   if(pins.length<2)throw Error("网络 "+net+" 只有一个端点");
   const width=/^(V|GND|MOT_)/.test(net)?16:10;
   let last:Point|undefined;
   for(const pin of pins){
     const at:Point=[pin.boardAt[0],250+i*55];
     tracks.push({layer:1,net,width,points:[pin.boardAt,at]});
     vias.push({net,at,diameter:26,drill:12});
     if(last)tracks.push({layer:2,net,width,points:[last,at]});
     last=at;
   }
 }
 const board={width:Math.max(...x)-80,height,layers:2};
 const pcb={mode:"routed",place,tracks,vias,rules:{clearance:6,edgeClearance:12,trackWidth:8,minDrill:12,minRing:5,minAngle:45}};
 return {board,pcb,pads,nets};
}

function moduleSource(dir:string){
 const d:Diagram=json(join(dir,"design.json"));
 const saved:Record<string,string[]>=json(join(dir,"summary.json")).nets;
 const actual=new Map<string,string[]>();
 for(const p of d.parts)for(const [n,net] of Object.entries(p.pins)){
   if(!actual.has(net))actual.set(net,[]);
   actual.get(net)!.push(p.id+"."+n);
 }
 if(!saved||Object.keys(saved).length!==actual.size||[...actual].some(([key,pins])=>
   !Array.isArray(saved[key])||!isDeepStrictEqual(saved[key].slice().sort(),pins.sort())))
   throw Error("端口与原理图网表不一致，已停止生成互连试验板");
 return d;
}
export function studyFor(dir:string){
 const d=moduleSource(dir);
 const {board,pcb,pads,nets}=breakout(d);
 return {nets,layout:{board,place:pcb.place,pads},tracks:pcb.tracks,vias:pcb.vias};
}
const json=(path:string)=>JSON.parse(readFileSync(path,"utf8"));

// The generator assigns independent DEVICE UUIDs to local symbols and pads.
// Preserve placement and pad nets. Only reconcile the fresh single-page fixture.
function pairDevices(sheet:string,pcb:string,count:number){
 function rows(file:string){
   let doc="",uuid="";
   return readFileSync(file,"utf8").trimEnd().split(/\r?\n/).map(line=>{
     const i=line.indexOf("||"),h=JSON.parse(line.slice(0,i)),b=JSON.parse(line.slice(i+2,-1)||"null");
     if(h.type==="DOCHEAD"){doc=b.docType;uuid=b.uuid}
     return {doc,uuid,h,b,line};
   });
 }
 const sch=rows(sheet),board=rows(pcb);
 const ids=new Map<string,{device:string,channel:string,ref:string}>();
 for(const row of sch.filter(r=>r.doc==="SCH_PAGE"&&r.h.type==="COMPONENT"&&r.b)){
   const attrs=sch.filter(r=>r.doc==="SCH_PAGE"&&r.h.type==="ATTR"&&r.b?.parentId===row.h.id);
   const value=(k:string)=>attrs.find(r=>r.b.key===k)?.b.value;
   const uid=value("Unique ID");
   if(!/^gge\d+$/.test(uid))continue;
   const device=row.b.attrs.DeviceName;
   if(ids.has(uid)||JSON.parse(device).uuid!==value("Device"))throw Error("原理图器件编号不一致");
   ids.set(uid,{device,channel:"$1I"+(ids.size+2),ref:value("Designator")});
 }
 if(ids.size!==count)throw Error("原理图器件编号缺失");
 const devices=new Set<string>();
 for(const row of board.filter(r=>r.doc==="PCB"&&r.h.type==="COMPONENT"&&r.b)){
   const a=row.b.attrs,v=ids.get(a["Unique ID"]);
   const attrs=board.filter(r=>r.doc==="PCB"&&r.h.type==="ATTR"&&r.b?.parentId===row.h.id);
   const attr=attrs.find(r=>r.b.key==="Device");
   if(!v||!attr||attrs.find(r=>r.b.key==="Designator")?.b.value!==v.ref)throw Error("试验板位号与原理图不一致");
   ids.delete(a["Unique ID"]);
   const uuid=JSON.parse(v.device).uuid;
   const meta=(all:typeof sch,id:string)=>all.find(r=>r.doc==="DEVICE"&&r.uuid===id&&r.h.type==="META")?.b.attributes;
   const src=meta(sch,uuid),dst=meta(board,attr.b.value);
   if(!src?.Footprint||dst?.Footprint!==src.Footprint||dst.Symbol!==src.Symbol)throw Error("试验板封装或符号不一致 "+v.ref);
   devices.add(uuid);
   Object.assign(a,{DeviceName:v.device,"Channel ID":v.channel,"Relevance":"[]","Add into BOM":"yes"});
   attr.b.value=uuid;
   for(const r of [row,attr])r.line=JSON.stringify(r.h)+"||"+JSON.stringify(r.b)+"|";
 }
 if(ids.size)throw Error("试验板缺少原理图器件");
 const out=board.filter(r=>r.doc!=="DEVICE");
 const index=out.findIndex(r=>r.doc==="PCB");
 if(index<0)throw Error("试验板图页缺失");
 out.splice(index,0,...sch.filter(r=>r.doc==="DEVICE"&&devices.has(r.uuid)));
 writeFileSync(pcb,out.map(r=>r.line).join("\n")+"\n");
}

export function writeFixture(dir:string,work:string,sections:Section[]){
 const d=moduleSource(dir);
 const layout=breakout(d);
 const design={...d,board:layout.board,pcb:layout.pcb,parts:d.parts.map(p=>({...p,
   footprint:{auto:"HDR",pins:Object.keys(p.pins).length,hole:36}}))};
 const project=join(work,"WishBoard-M4"),source=join(work,"design.json"),report=join(work,"build.json"),audit=join(work,"audit.json");
 writeFileSync(source,JSON.stringify(design));
 const args=["--design",source,"--dir",project];
 const geo=JSON.parse(run("build",...args,"--geometry"));
 for(const {ref,pads} of layout.pads){
   const actual=geo.footprints.find((p:{ref:string})=>p.ref===ref)?.pads;
   if(actual?.length!==pads.length||pads.some((p,i)=>p.num!==actual[i].num||p.net!==actual[i].net||
      p.boardAt.join()!==actual[i].boardAt.join()||p.width!==actual[i].width||p.height!==actual[i].height))
     throw Error("试验板焊盘位置与原理图端口不符 "+ref);
 }
 run("build",...args,"--plan");
 run("build",...args,"--report",report);
 const sheet=join(project,"sch","Schematic1","P1.esch2"),board=join(project,"pcb","PCB1.epcb2");
 const left=new Set(d.sch.ports.filter(t=>t.dir?.x===-1).map(t=>t.at.join(",")));
 normalize(sheet,sections,left,undefined,{title:"模块互连试验板",revision:json(join(dir,"summary.json")).info.modules.revision,
   notes:["仅用于核对端口互连。排针替代模块，不可用于产品打样或通电。"]});
 checkSectionFile(sheet,sections,d);
 const silk=Object.fromEntries(Object.entries(layout.pcb.place).map(([ref,[x,y]])=>[ref,
  {x:x-18,y:y+(y>layout.board.height/2?50:-82),fontSize:28,strokeWidth:5,angle:0,origin:"LEFT_BOTTOM"}]));
 normalize(board,undefined,new Set(),silk);
 pairDevices(sheet,board,d.parts.length);
 const summary=compareInterconnect(board,d,layout);
 run("netlist","--dir",project,"--design",source,"--audit",audit);
 const check=json(audit).mechanical,result=json(report);
 const drc=JSON.parse(run("drc",...args,"--routed","--json")),pad=JSON.parse(run("padcheck","--dir",project,"--json"));
 if(!check.ok||!check.netcheck.match||result.erc.errors.length||result.validate.errors.length||
   result.drc?.errors||drc.errors!==0||pad.errors.length)throw Error("试验板未通过离线互连或焊盘检查");
 const review={summary,drc,pad,manufacturingReady:false};
 writeFileSync(join(work,"review.json"),JSON.stringify(review,null,2));
 return review;
}
