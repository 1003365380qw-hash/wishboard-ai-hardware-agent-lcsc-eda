import {existsSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {checkSectionFile} from "./sections.ts";
import {riseLimit} from "./limits.ts";
import type {Check} from "./experience.ts";

export const gates={sections:"原生功能分区与位号",netlist:"原理图与引脚回读",pinout:"导入、脚序与焊盘",
 copper:"有效铜层与地铜",route:"布线、过孔与原生 DRC",simulation:"按拓扑复算标称指标",
 fabrication:"光绘、钻孔与飞针",enclosure:"样壳网格与板框"} as const;
type Gate=keyof typeof gates;
const equal=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<Math.max(1e-6,Math.abs(b)*1e-5);
function requirePass(test:unknown,key:Gate,why:string):asserts test{
 if(!test)throw Object.assign(Error("工程复验未通过 · "+gates[key]+" · "+why),{check:key});
}
type Track={points:number[][],width:number,layer:number,net:string};
type Part={id:string,value:string,pins:Record<string,string>,lcsc?:string};
type Plane={layer:number,id:string};
export function checkStack(n:number,observed:number[],planes:Plane[],tracks:Track[],counts?:number[]){
 const ids=[1,2,...Array.from({length:Math.max(0,Math.min(30,n-2))},(_,i)=>15+i)];
 requirePass(n>=2&&n<=32&&n%2===0&&observed?.length===n&&ids.every(id=>observed.includes(id)),"copper","层数或层号不符");
 requirePass(planes?.length===n-1&&new Set(planes.map(p=>p.id)).size===n-1&&ids.slice(1).every(id=>planes.some(p=>p.layer===id&&p.id)),"copper","缺少有效地铜");
 const expected=ids.map(()=>0);
 for(const t of tracks){
   const idx=ids.indexOf(t.layer);
   requirePass(idx>=0&&t.width>0&&t.net&&t.points?.length>=2&&t.points.every(pt=>pt.length===2&&pt.every(Number.isFinite)),"route","走线层、宽度或坐标无效");
   expected[idx]+=t.points.length-1;
 }
 if(counts)requirePass(counts.length===n&&counts.every((c,i)=>expected[i]===c),"fabrication","各层线段数与光绘不符");
 return expected;
}
const valueOf=(v:string)=>parseFloat(v)*(/k$/i.test(v)?1e3:/nF$/i.test(v)?1e-9:1);
function checkChannels(parts:Part[],sim:{spec:{kind:string,count:number,r:number,second:number,v:number,cutoff?:number},limits:Record<string,number>}){
 const {limits,spec:{kind,count,r,second,v}}=sim,led=kind==="led",div=kind==="divider",contact=kind==="contact";
 requirePass(["lowpass","divider","led","contact"].includes(kind)&&count>0&&Number.isInteger(count)&&parts.length===3*count&&r>0&&second>0&&v>0,
   "simulation","支路数量或参数不一致");
 for(let i=1;i<=count;i++){
   const get=(ref:string)=>parts.find(p=>p.id===ref);
   const j=get("J"+i),a=get("R"+i),b=get(led?"D"+i:div?"R"+(i+count):"C"+i);
   const feed=contact?"VCC"+String(v).replace(".","V"):"IN"+i,out=(contact?"KEY":led?"LED":"OUT")+i;
   requirePass(j&&a&&b&&a.pins[1]===feed&&a.pins[2]===out&&b.pins[1]===out&&b.pins[2]==="GND"&&
     j.pins[1]===feed&&j.pins[2]===(led?"GND":out)&&(led||j.pins[3]==="GND"),"pinout","支路接法或极性不符 "+i);
   requirePass(equal(valueOf(a.value),r)&&(led?b.value==="RED":equal(valueOf(b.value),second)),"simulation","阻容与电路值不符 "+i);
 }
 const ok=led?equal(limits.currentMA,1000*(v-second)/r)&&equal(limits.totalMA,limits.currentMA*count):
   div?equal(limits.outputV,v*second/(r+second))&&equal(limits.loaded100kV,v/(1+r/second+r/1e5)):
   contact?equal(limits.riseTo70Ms,Math.log(10/3)*r*second*1000)&&equal(limits.closedMA,1000*v/r):
   equal(limits.cutoffHz,1/(2*Math.PI*r*second))&&(!sim.spec.cutoff||Math.abs(limits.cutoffHz/sim.spec.cutoff-1)<=.05);
 requirePass(ok,"simulation","支路指标独立复算不一致");
}

// Re-read artifacts produced by this run. The host must also perform native EDA
// checks and exact coordinate comparisons, which cannot be inferred from totals.
export function evidence(dir:string){
 const raw=(file:string)=>readFileSync(join(dir,file),"utf8");
 const json=(file:string)=>JSON.parse(raw(file));
 const design=json("design.json"),{info,nets}=json("summary.json");
 const parts:Part[]=design.parts,passed:Check[]=[];
 const sheet=design.sheetNames[0];
 requirePass(/^[a-zA-Z0-9_]+$/.test(sheet)&&info.sections?.length>0&&info.parts===parts.length,"sections","缺少清单");
 checkSectionFile(join(dir,"WishBoard-M4","sch","Schematic1",sheet+".esch2"),info.sections,design);
 passed.push("sections");
 requirePass(info.netMatch&&info.ercErrors===0&&Object.keys(nets).length===info.nets,"netlist","离线网表未通过");
 const board=info.channelBoard??info.engineering??info.rtcBoard;
 if(info.nativeVerified){
   requirePass(json("native.json").passed===true&&info.readback?.parts===info.parts&&info.readback.nets===info.nets&&
     info.readback.pins===Object.values(nets as Record<string,string[]>).flat().length&&raw("native.net").trim(),"netlist","客户端原理图或引脚数不符");
   passed.push("netlist","connection");
 }
 requirePass(!design.board===!board&&!design.pcb===!board,"route","设计与交付范围不一致");
 if(!board)return {level:info.nativeVerified?"schematic":"draft",passed,manufacturingReady:false};
 const actual=json("board-readback.json"),pad=json("pads.json"),drc=json("routed-drc.json"),sim=json("simulation.json");
 requirePass(info.nativeVerified&&actual.schPass===true&&actual.pcbPass===true&&board.nativeDrc===true&&board.rats===0&&drc.errors===0,"route","客户端或离线检查失败");
 requirePass(board.aligned&&actual.parts.length===parts.length&&!pad.errors.length&&pad.counts.vias===design.pcb.vias.length&&board.vias===pad.counts.vias,"pinout","焊盘或装配数量不符");
 const fab=board.gerber?.verified?json("fabrication.json"):undefined;
 const n=design.board.layers;
 requirePass(board.layers===n,"copper","报告层数错误");
 const segments=checkStack(n,actual.copperLayers?.map((x:{id:number})=>x.id),board.planes??board.copper?.planes,design.pcb.tracks,fab?.segmentsByLayer);
 requirePass(segments.reduce((a,b)=>a+b,0)===board.traces&&board.traces===actual.traces.length,"route","走线数不符");
 if(info.rtcBoard){
   const u=parts.find(p=>p.id==="U1");
   requirePass(parts.length===7&&u?.lcsc==="C722469"&&u.pins["2"]==="VCC3V3"&&
     u.pins["3"]==="INT_N"&&u.pins["15"]==="SDA"&&u.pins["16"]==="SCL"&&
     Array.from({length:10},(_,i)=>String(i+5)).every(k=>u.pins[k]==="GND"),"pinout","RTC 引脚或接地要求不符");
   requirePass(sim.limitNs===1000&&sim.frequencyKHz===100&&sim.lines?.length===2&&
    ["SDA","SCL","INT_N"].every(net=>parts.some(p=>p.lcsc==="C23162"&&p.value==="4.7k"&&p.pins[1]==="VCC3V3"&&p.pins[2]===net))&&
    ["SDA","SCL"].every(net=>sim.lines.some((p:{net:string;ohm:number;pF:number;worstNs:number})=>p.net===net&&p.ohm===4700&&p.pF===100&&
     equal(p.worstNs,Math.log(7/3)*4.7*100*1.05*1.3)&&p.worstNs<=sim.limitNs)),"simulation","计时板上拉或上升时间不符");
 }
 else if(info.channelBoard)checkChannels(parts,sim);
 else{
   const timing=riseLimit(parts,sim.assumptions.busTargetKHz);
   requirePass(sim.phase==="routed"&&sim.passed===true&&sim.timing?.limitNs===timing.limitNs&&sim.worstV>=3&&sim.lines.length===2&&["SDA","SCL"].every(net=>
      sim.lines.some((l:{net:string,ohm:number,pF:number,worstNs:number})=>l.net===net&&l.ohm>0&&l.pF>0&&l.worstNs<=timing.limitNs&&
        equal(l.worstNs,Math.log(7/3)*l.ohm*l.pF/1000*1.05*1.3))),"simulation","电源或总线上升时间不符");
   requirePass(board.copper?.filled&&board.copper.slotMinMil>=5,"pinout","USB 槽孔环宽不合格");
   requirePass(board.solids?.length===2&&board.solids.every(Boolean)&&board.enclosure.boardMm.length===3&&
     board.enclosure.boardMm[2]>0&&board.enclosure.boardMm.slice(0,2).every((x:number,i:number)=>
     equal(x,[design.board.width,design.board.height][i]*.0254)),"enclosure","样壳与板框不一致");
   passed.push("enclosure");
 }
 requirePass(JSON.stringify(sim)===JSON.stringify(board.simulation)&&raw("waveforms.csv").trim().split(/\r?\n/).length>2,"simulation","波形或报告缺失");
 passed.push("simulation","pinout","copper","route");
 if(board.gerber?.verified){
   requirePass(fab?.passed===true&&fab.segmentsByLayer?.length===n&&fab.components===info.parts&&fab.vias===board.vias&&
     existsSync(join(dir,"Gerber.zip")),"fabrication","缺少比对报告或光绘文件");
   passed.push("fabrication");
 }
 return {level:"board-review",passed,segments,manufacturingReady:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(evidence(process.argv[2])));
