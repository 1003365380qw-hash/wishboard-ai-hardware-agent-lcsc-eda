import type {Run} from "../wish/store.ts";
import type {Diagram} from "../schematic/design.ts";
import type {Point,Layout,Footprint} from "./layout.ts";
import {addSection,type Section} from "../schematic/sections.ts";
import padMap from "../parts/pad-map.json" with {type:"json"};
import {physicalModules} from "../wish/ideas.ts";

const v="VCC3V3",g="GND";
export const rtcSource="https://www.analog.com/media/en/technical-documentation/data-sheets/ds3231.pdf#page=9";
export const rtcScope="独立 3.3 V I²C 计时与闹钟中断子板，25.4 × 25.4 mm，双层，无备用电源。仅供外部主控读写，断电后需重新校时。未包含主控、显示、充电或整机验证。";
export function supportsRTC(run:Run){
 const {fields:f,locks}=run.state,p=run.brief.plan;
 return !!p&&!p.needsPurpose&&physicalModules(f,p.modules).some(m=>m.code==="C722469")&&
   !f.excludeParts&&!f.requireParts&&!f.traces&&!locks.some(k=>["boardMm","layers","connector","traces","holes","mounting"].includes(k))&&
   !/断电走时|斷電走時|断电计时|斷電計時|备[份用]电[池源]|備[份用]電[池源]/.test([f.features,f.function].join(" "));
}
export function rtcPlan(){
 const design:Diagram={name:"WishBoard-M4",pcb:false,parts:[],sheetNames:["01_RTC"],powers:{GND:"down",VCC3V3:"up"},
   sch:{place:{},wires:[],flags:[],ports:[]}};
 const layout:Layout={board:{width:1000,height:1000,layers:2},pcb:{place:{},tracks:[],vias:[],mode:"routed",
   rules:{clearance:6,trackWidth:8,edgeClearance:12,minDrill:12,minRing:5,minAngle:45}}};
 const sections:Section[]=[];
 const records=["Designator,Value,ManufacturerPartNumber,LCSC,Package,Footprint"];
 const add=(id:string,code:keyof typeof padMap,nets:string[],at:Point,pos:Point,angle=0)=>{
   const part=padMap[code],pins=Object.fromEntries(nets.map((net,i)=>[i+1,net]));
   if(part.pinout.length!==nets.length||part.pinout.some(p=>!pins[+p.number]))throw Error("工程引脚核对失败 "+id);
   const value=id[0]==="R"?"4.7k":id[0]==="C"?"100nF":part.mpn;
   design.parts.push({id,value,lcsc:code,ic:part.mpn,pins,pinoutSource:id==="U1"?rtcSource:"LCEDA "+code});
   design.sch.place[id]=[...at,0];layout.pcb.place[id]=[...pos,angle];
   records.push([id,value,part.mpn,code,part.package,part.footprint].join(","));
 };
 // Pin 1 is unused. The datasheet requires every N.C. (5–12) and unused VBAT (14) to ground.
 add("U1","C722469",["NC",v,"INT_N","NC",...Array(10).fill(g),"SDA","SCL"],[390,440],[500,500]);
 add("C1","C14663",[v,g],[390,290],[347.44,232],180);
 add("J1","C2932698",[v,"INT_N",g],[880,280],[425,110]);
 add("R3","C23162",[v,"INT_N"],[880,380],[395.34,181]);
 add("J2","C2932698",["SCL","SDA",g],[880,520],[425,900]);
 add("R1","C23162",[v,"SCL"],[750,630],[295.34,795]);
 add("R2","C23162",[v,"SDA"],[1000,630],[454.66,795],180);
 addSection(sections,"时钟与去耦",["U1","C1"],110,235,625,735);
 addSection(sections,"总线接口与上拉",["J2","R1","R2"],640,450,1140,735);
 addSection(sections,"电源与闹钟中断",["J1","R3"],640,235,1140,435);
 const silk=Object.fromEntries(Object.entries({U1:[737,490],R1:[189,782],R2:[523,782],R3:[465,172],
   C1:[217,251],J1:[605,100],J2:[605,890]}).map(([id,[x,y]])=>[id,{x,y,fontSize:27,strokeWidth:5,angle:0,origin:"LEFT_BOTTOM"}]));
 return {design,layout,sections,silk,bom:"\uFEFF"+records.join("\r\n")+"\r\n"};
}
export function connectRTC(layout:Layout,geo:Footprint[]){
 const via=(net:string,x:number,y:number):Point=>{
   layout.pcb.vias.push({net,at:[x,y],diameter:24,drill:12});return [x,y];
 };
 const path=(net:string,layer:number,...nodes:(string|Point)[])=>{
   const points=nodes.map(node=>{
     if(typeof node!=="string")return node;
     const [ref,id]=node.split("."),p=geo.find(f=>f.ref===ref)?.pads.find(p=>p.num===id);
     if(!p||p.net!==net)throw Error("工程引脚网络不符 "+node);
     const [x,y,a]=layout.pcb.place[ref],sgn=a?-1:1;
     return p.boardAt??[x+sgn*p.at[0],y+sgn*p.at[1]] as Point;
   });
   layout.pcb.tracks.push({net,layer,width:net===g||net===v?12:8,points});
 };
 path(v,1,"J1.1",[365.68,150.68],"R3.1",[375,190.32],"C1.1","U1.2");
 path("INT_N",1,"J1.2","R3.2","U1.3");
 path("SCL",1,"U1.16","R1.2","J2.1");
 path("SDA",1,"U1.15",[375,745],"R2.2","J2.2");
 path(v,1,"J1.1",[210,110],[161,159],via(v,161,795),"R1.1");
 path(v,1,"R2.1",via(v,484.32,755));
 path(v,2,[161,795],[444.32,795],[484.32,755]);
 path(g,1,"U1.14","U1.13","U1.12","U1.11","U1.10","U1.9","U1.8","U1.7","U1.6","U1.5","J1.3");
 path(g,1,"U1.12","J2.3");
 path(g,1,"C1.2",via(g,261,232));
 path(g,2,[261,232],[525,232],"J1.3");
}
export function rtcStudy(){
 const lines=["SDA","SCL"].map(net=>({net,ohm:4700,pF:100,worstNs:Math.log(7/3)*4700*.13*1.05}));
 const report={lines,limitNs:1000,frequencyKHz:100,note:"每线按 100 pF，最坏电容增加 30%，上拉增加 5%。仅评估 I²C 上升时间，未实测外部接线、RTC 和主控。"};
 const samples=Array.from({length:301},(_,j)=>[j*10,...[470,470*1.3*1.05].map(rc=>+(3.3*(1-Math.exp(-j*10/rc))).toFixed(6))]);
 const csv="t_ns,nominal_V,worst_V\n"+samples.map(row=>row.join(",")).join("\n")+"\n";
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320"><rect width="640" height="320" fill="#f4f9f7"/>'+
   '<g fill="#15544e" font-family="sans-serif"><text x="35" y="36">SDA / SCL · 100 kHz · 4.7 kΩ</text><text x="35" y="71">3.3 V</text><text x="35" y="283">0</text><text x="545" y="297">3 µs</text></g>'+
   [1,2].map(n=>'<polyline fill="none" stroke="'+(n===1?"#007769":"#d08038")+'" stroke-width="2" points="'+samples.map(r=>(72+r[0]*.17)+","+(280-r[n]*65)).join(" ")+'"/>').join("")+'</svg>';
 return {report,svg,csv};
}
