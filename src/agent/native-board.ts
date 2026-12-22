// Inspect native PCB documents independent of generator, product name or board shape.
// This code only reads the original files, including when a comparison fails.
import {lstatSync,readFileSync,readdirSync} from "node:fs";
import {basename,dirname,join} from "node:path";
import {pathToFileURL} from "node:url";
import type {Diagram} from "../schematic/design.ts";
import {copperIds,type Point,type Layout} from "../engineering/layout.ts";
import {matchTraces,verifyLayers} from "../engineering/generate.ts";
import {digestOf,noteFailure} from "../../skills/wishboard-hardware/scripts/experience.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";

export function readBoard(file:string){
 const stat=lstatSync(file);
 if(!stat.isFile()||!file.toLowerCase().endsWith(".epcb2")||stat.size>128*1024**2)throw Error("请提供 128 MB 内的原生 .epcb2 文件");
 const layers:{id:number,name:string,type:string}[]=[],outlines:unknown[][]=[];
 const parts=new Map<string,{x:number,y:number,angle:number,side:number}>(),refs=new Map<string,string>();
 const traces:Parameters<typeof matchTraces>[1]=[],vias:Layout["pcb"]["vias"]=[];
 const terminals:{parent:string,num:string,net:string}[]=[],pours:{layer:number,net:string,id:string}[]=[];
 const filled=new Set<string>(),features:Record<string,number>=Object.create(null);
 let pcb=false,pages=0;
 for(const row of readFileSync(file,"utf8").replace(/^\uFEFF/,"").trim().split(/\r?\n/)){
   if(!row.trim())continue;
   const cut=row.indexOf("||");
   if(cut<0)throw Error("PCB 记录缺少分隔符");
   const {type,id}=JSON.parse(row.slice(0,cut));
   if(!pcb&&type!=="DOCHEAD")continue;
   const d=JSON.parse(row.slice(cut+2).replace(/\|$/,"")||"null");
   if(type==="DOCHEAD"){
     pcb=d.docType==="PCB";
     if(pcb)pages++;
     continue;
   }
   if(!pcb||!d)continue;
   features[type]=(features[type]??0)+1;
   if(type==="LAYER"&&d.use&&["TOP","BOTTOM","SIGNAL","PLANE","POWER"].includes(d.layerType))
     layers.push({id:d.layerId,name:d.layerName,type:d.layerType});
   if(type==="COMPONENT")parts.set(id,{x:d.x,y:d.y,angle:d.angle,side:d.layerId});
   if(type==="ATTR"&&d.key==="Designator")refs.set(d.parentId,d.value);
   if(type==="POLY"&&d.polyType==="BOARD_OUTLINE")outlines.push(d.path);
   if(type==="LINE")traces.push({layer:d.layerId,net:d.netName,width:d.width,start:[d.startX,d.startY],end:[d.endX,d.endY]});
   if(type==="VIA")vias.push({net:d.netName,at:[d.centerX,d.centerY],drill:d.holeDiameter,diameter:d.viaDiameter});
   if(type==="PAD_NET"){
     const [,parent,num]=JSON.parse(id);terminals.push({parent,num:String(num),net:d.padNet});
   }
   if(type==="POUR")pours.push({layer:d.layerId,net:d.netName,id});
   if(type==="POURED"&&d.pourFill?.some((p:{fill:boolean,path:unknown[][]})=>p.fill&&p.path?.[0]?.length>=8))
     filled.add(JSON.parse(id)[1]);
 }
 if(pages!==1||!layers.length)throw Error("无法识别单份 PCB 文档或有效铜层");
 const ids=new Set(layers.map(l=>l.id)),copper=traces.filter(t=>ids.has(t.layer));
 const components=[...parts].map(([id,p])=>({...p,ref:refs.get(id)}));
 const summary={file:basename(file),components:parts.size,terminals:terminals.length,outlinePaths:outlines.length,
   vias:vias.length,traces:copper.length,features,layers:layers.map(l=>({...l,
     segments:copper.filter(t=>t.layer===l.id).length,
     pours:pours.filter(p=>p.layer===l.id).map(p=>({net:p.net,filled:filled.has(p.id)}))})),
   scope:"原生文件只读盘点。未核验闭合板框、曲线连接、工艺、可制造性或原生 DRC。"};
 return {summary,components,terminals:terminals.map(t=>({ref:refs.get(t.parent),num:t.num,net:t.net})),copper,vias,outlines};
}
const near=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<.015;
const same=(a:Point,b:Point)=>near(a[0],b[0])&&near(a[1],b[1]);

// Compare a generated PCB with the source that was bound to the schematic.
// Repeated pads of the same terminal must all agree and NC pads must remain empty.
export function compareBoard(file:string,design:Diagram,layout:Layout){
 const summary=compareInterconnect(file,design,layout);
 for(const id of copperIds(layout.board.layers).slice(1)){
   if(!summary.layers.find(l=>l.id===id)?.pours.some(p=>p.net==="GND"&&p.filled))throw Error("工程地铜缺失 "+id);
 }
 return {...summary,scope:"逐脚核对原生焊盘、位号、封装位置与方向、矩形板框、各铜层地铜、走线与过孔。原生 DRC 见独立回读记录。"};
}

// Connectivity-only fixtures have no reference plane. Product checks always call compareBoard.
export function compareInterconnect(file:string,design:Diagram,layout:Layout){
 const {summary,components,terminals,copper,vias,outlines}=readBoard(file);
 verifyLayers(layout.board.layers,summary.layers);
 const {width:w,height:h}=layout.board;
 const [op,x,y,width,height]=outlines[0]??[];
 if(outlines.length!==1||op!=="R"||x!==0||!near(Number(y),h)||!near(Number(width),w)||!near(Number(height),h))
   throw Error("工程板框不符合指定矩形尺寸");
 if(components.length!==design.parts.length||new Set(components.map(p=>p.ref)).size!==components.length)
   throw Error("工程原生封装数量或位号不符");
 const expected=new Map<string,string>(),seen=new Set<string>();
 for(const part of design.parts){
   const component=components.find(p=>p.ref===part.id),position=layout.pcb.place[part.id];
   if(!component||!position||component.side!==1||!same([component.x,component.y],[position[0],position[1]])||
      (component.angle-position[2])%360)throw Error("工程封装位置或方向不符 "+part.id);
   for(const [n,net] of Object.entries(part.pins))expected.set(part.id+"."+n,net==="NC"?"":net);
 }
 for(const {ref,num,net} of terminals){
   const key=ref+"."+num;
   if(!expected.has(key)||expected.get(key)!==net)throw Error("工程原生引脚网络差异 "+key);
   seen.add(key);
 }
 if(seen.size!==expected.size)throw Error("工程原生焊盘缺失");
 if(!matchTraces(layout,copper))throw Error("工程原生铜线位置、层号或网络不符");
 for(const v of layout.pcb.vias){
   const idx=vias.findIndex(p=>p.net===v.net&&same(p.at,v.at)&&near(p.drill,v.drill)&&near(p.diameter,v.diameter));
   if(idx<0)throw Error("工程过孔坐标、孔径或网络不符");
   vias.splice(idx,1);
 }
 if(vias.length)throw Error("工程存在多余过孔");
 return {...summary,scope:"只核对引脚、板框与互连，未检查地铜或原生 DRC。"};
}
export function inspectNative(path:string){
 if(/\.epcb2$/i.test(path))return [readBoard(path).summary];
 if(!/\.eprj3$/i.test(path)||!lstatSync(path).isFile())throw Error("请选择文件夹工程内的 .eprj3 或 .epcb2 文件");
 const pcb=join(dirname(path),"pcb");
 if(!lstatSync(pcb).isDirectory())throw Error("找不到工程 PCB 目录");
 const files=readdirSync(pcb).filter(f=>/\.epcb2$/i.test(f));
 if(!files.length)throw Error("未发现可读取的 PCB");
 return files.map(f=>readBoard(join(pcb,f)).summary);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const target=process.argv[2];
 try{console.log(JSON.stringify(inspectNative(target),null,2))}
 catch(e){noteFailure("pcb",e,digestOf(["read",target]),policy.digest);console.error((e as Error).message);process.exitCode=1}
}
