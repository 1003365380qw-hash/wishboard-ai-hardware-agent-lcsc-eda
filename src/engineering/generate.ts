import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
import {inspectBoard} from "../eda.ts";
import {checkLayout,layoutToolsAvailable} from "../inspection.ts";
import type {Diagram} from "../schematic/design.ts";
import {type BoardSpec,type Footprint,type Layout,type Point,route,mm,copperIds} from "./layout.ts";
import {enclosure,solid} from "./enclosure.ts";
import {simulate} from "./simulate.ts";
import {copper,exploded} from "./preview.ts";

// 矩形封装的开槽不能直接按钻孔长边套圆孔公式。另算同轴长圆孔最窄环宽，
// 同时保留离线工具原始告警。只适用于本板的四个 USB-C 焊脚。
export function readCopper(file:string,id:string){
 const slots:number[]=[];
 let border=false,filled=false;
 for(const row of readFileSync(file,"utf8").trim().split(/\r?\n/)){
   const pos=row.indexOf("||"),h=JSON.parse(row.slice(0,pos));
   if(!["POUR","POURED","PAD"].includes(h.type))continue;
   const v=JSON.parse(row.slice(pos+2).replace(/\|$/,"")||"null");
   if(h.type==="POUR"&&h.id===id&&v?.layerId===2&&v.netName==="GND")border=true;
   if(h.type==="POURED"&&h.id===JSON.stringify(["POURED",id]))
     filled=v?.pourFill?.some((p:{fill:boolean,path:unknown[][]})=>p.fill&&p.path?.[0]?.length>=8)===true;
   if(h.type==="PAD"&&v?.num==="7"&&v.hole?.holeType==="SLOT"&&v.defaultPad?.padType==="OVAL"&&v.plated&&
      v.hole.width>v.hole.height&&v.defaultPad.height>v.defaultPad.width&&Math.abs(v.relativeAngle)%180===90){
     slots.push(Math.min(v.defaultPad.width-v.hole.height,v.defaultPad.height-v.hole.width)/2-
       Math.hypot(v.padOffsetX,v.padOffsetY));
   }
 }
 if(!filled||!border)throw Error("工程未读到完整底层地铜填充");
 const slotMinMil=Number(Math.min(...slots).toFixed(3));
 if(slots.length!==4||!(slotMinMil>=5))throw Error("工程 USB-C 槽孔几何变化，请复核封装");
 return {groundLayer:2,filled,slotMinMil};
}

export type Progress=(stage:string,frame?:{kind:string,[key:string]:unknown})=>void;
export function renderLayers(layout:Layout,footprints:Footprint[]){
 return Object.fromEntries(copperIds(layout.board.layers).map(id=>[
   id===1?"top.svg":id===2?"bottom.svg":"inner-"+(id-14)+".svg",copper(layout,footprints,id)]));
}
export function generate(dir:string,design:Diagram,spec:BoardSpec,layout:Layout,footprints:Footprint[],progress?:Progress){
 // 首先只计入器件与输入电容。走线完成后再按真实线长、过孔复算，只有复算值进入交付文件。
 if(progress){
   const before=simulate(design,layout,0,"placed");
   progress("布线前总线与电源仿真",{kind:"estimate",report:before.report,wave:before.wave});
   progress("按焊盘连接 "+layout.board.layers+" 层板铜线",{kind:"layout",board:layout.board,place:layout.pcb.place,
     pads:footprints.map(({ref,pads})=>({ref,pads:pads.map(({at,width,height,num,layer,net})=>({at,width,height,num,layer,net}))}))});
 }
 route(layout,footprints,event=>progress?.("",event));
 const sim=simulate(design,layout);
 progress?.("按铜线长度和过孔复算",{kind:"simulation",report:sim.report,wave:sim.wave});
 const shell=enclosure(layout,spec);
 const assembly=exploded(layout,shell);
 progress?.("生成底座与上盖",{kind:"shell",assembly,metrics:shell.metrics,
   tray:shell.tray.faces.map(f=>f.points.flat()),lid:shell.cover.faces.map(f=>f.points.flat())});
 const files:Record<string,string|Buffer>={
   ...renderLayers(layout,footprints),"assembly.svg":assembly,
   "waveforms.svg":sim.svg,"waveforms.csv":sim.csv,"bus.cir":sim.spice,"simulation.json":JSON.stringify(sim.report,null,2),
   "base.stl":shell.tray.bytes,"lid.stl":shell.cover.bytes,"enclosure.scad":shell.scad,
   "enclosure.json":JSON.stringify(shell.metrics,null,2),
   "placement.csv":["Reference,X_mm,Y_mm,Rotation_deg,Side",...Object.entries(layout.pcb.place).map(([key,[x,y,a]])=>
     [key,(x*mm).toFixed(4),(y*mm).toFixed(4),a,"Top"].join(","))].join("\n")+"\n"
 };
 for(const [file,content] of Object.entries(files))writeFileSync(join(dir,file),content);
 return {files:Object.keys(files),simulation:sim.report,enclosure:shell.metrics};
}

// 没安装 Blender 时仍交付由同一网格绘制的 SVG。渲染只读取本次临时目录中的生成物。
function renderAssembly(dir:string,files:string[]){
 const bin=process.env.WISHBOARD_BLENDER??(process.platform==="win32"&&process.env.ProgramFiles?
   join(process.env.ProgramFiles,"Blender Foundation","Blender 5.3","blender.exe"):"");
 if(!bin||!existsSync(bin))return false;
 const script=fileURLToPath(new URL("../../examples/engineering/render.py",import.meta.url));
 const result=spawnSync(bin,["-b","--factory-startup","--disable-autoexec","--python-exit-code","1","-P",script,"--",dir],
   {encoding:"utf8",timeout:120000,windowsHide:true});
 const required=["assembly.png","mesh-check.json","assembly.blend"];
 if(result.status!==0||!required.every(name=>existsSync(join(dir,name))))return false;
 files.push(...required);
 return true;
}

type Trace={net:string,layer:number,width:number,start:Point,end:Point};
const near=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1])<.015;
export function matchTraces(layout:Layout,actual:Trace[]){
 const remaining=actual.slice();
 for(const {net,layer,width,points} of layout.pcb.tracks){
   for(let j=1;j<points.length;j++){
     const a=points[j-1],b=points[j];
     const i=remaining.findIndex(t=>t.net===net&&t.layer===layer&&Math.abs(t.width-width)<.01&&
       (near(t.start,a)&&near(t.end,b)||near(t.start,b)&&near(t.end,a)));
     if(i<0)return false;
     remaining.splice(i,1);
   }
 }
 return actual.length>0&&!remaining.length;
}

export function verify(dir:string,project:string,layout:Layout,outputs:ReturnType<typeof generate>,
    local:{pcb:{rats:number},drc:{errors:number,warnings:number},netcheck:{match:boolean}},padReport:string){
 const {files,enclosure:caseData,simulation}=outputs;
 const solids=["base.stl","lid.stl"].map((name,i)=>solid(readFileSync(join(dir,name)),caseData.volumeMm3[i]));
 if(!solids.every(Boolean))throw Error("工程外壳网格不闭合或体积不一致");
 if(!simulation.passed)throw Error("工程仿真不满足器件要求的 "+simulation.timing.limitNs+" ns 上升时间或最低供电目标，请检查 simulation.json");
 const board=verifyRouting(dir,project,layout,files,local,padReport,"01_ENVIRONMENT");
 const rendered=renderAssembly(dir,files);
 return {...board,solids,rendered,simulation,enclosure:caseData};
}

export function verifyRouting(dir:string,project:string,layout:Layout,files:string[],
    local:{pcb:{rats:number},drc:{errors:number,warnings:number},netcheck:{match:boolean}},padReport:string,sheet:string){
 if(!local.netcheck.match||local.pcb.rats!==0||local.drc.errors!==0)throw Error("工程离线布线检查未通过");
 const pad=JSON.parse(padReport);
 writeFileSync(join(dir,"pads.json"),padReport);
 if(pad.errors.length||!pad.counts.pads||pad.counts.vias!==layout.pcb.vias.length)throw Error("工程焊盘或过孔检查不一致");
 const native=inspectBoard(project,dir,true,true,sheet);
 writeFileSync(join(dir,"board-readback.json"),JSON.stringify(native,null,2));
 if(native.schPass!==true||native.pcbPass!==true){
   if(JSON.stringify(native.pcbProblems??[]).includes("Netlist Error"))throw Error("工程原生网表导入差异，请核对客户端封装及同步记录");
   throw Error("工程原生 DRC 未通过，详见 board-readback.json");
 }
 verifyLayers(layout.board.layers,native.copperLayers);
 const aligned=Object.entries(layout.pcb.place).every(([id,[x,y,a]])=>native.parts.some(
   (p:{ref:string,x:number,y:number,angle:number})=>p.ref===id&&near([x,y],[p.x,p.y])&&(p.angle-a)%360===0));
 if(!aligned||native.parts.length!==Object.keys(layout.pcb.place).length||!matchTraces(layout,native.traces))
   throw Error("工程客户端回读的器件位置或铜线与设计不符");
 files.push("pads.json","board-readback.json");
 const gerber=join(dir,"Gerber.zip");
 if(!existsSync(gerber))throw Error("工程缺少 Gerber");
 let audit=null;
 if(layoutToolsAvailable()){
   const result=checkLayout(join(project,"WishBoard-M4.eprj3"),gerber);
   audit=result.summary;
   if(audit.parts!==native.parts.length||audit.lines!==native.traces.length)throw Error("工程走线复核数量与客户端不一致");
   for(const name of ["audit.json","gerber.json"]){
     const target="layout-"+name;
     writeFileSync(join(dir,target),readFileSync(join(result.dir,name)));files.push(target);
   }
 }
 // 独立复读实际生成的光绘、钻孔、飞针文件，不能只看导出命令的返回值。
 const script=fileURLToPath(new URL("./fabrication.py",import.meta.url));
 const processResult=spawnSync("python",["-I","-X","utf8",script,join(dir,"design.json"),gerber,join(dir,"native-pcb.json")],
   {encoding:"utf8",timeout:30000,windowsHide:true});
 const fabrication=processResult.status===0?JSON.parse(processResult.stdout):null;
 if(fabrication?.passed===true&&fabrication.segmentsByLayer.reduce((s:number,n:number)=>s+n,0)===native.traces.length){
   writeFileSync(join(dir,"fabrication.json"),processResult.stdout);
   files.push("fabrication.json");
 }else if(!processResult.error){
   writeFileSync(join(dir,"fabrication-failed.txt"),processResult.stdout||processResult.stderr);
   throw Error("工程光绘、钻孔或飞针回读与设计不符，停止打包");
 }
 const verified=fabrication?.passed===true&&(!audit||audit.gerber?.verified===true);
 if(verified)files.push("Gerber.zip");
 if(existsSync(join(dir,"pcb.png")))files.push("pcb.png");
 return {layers:layout.board.layers,traces:native.traces.length as number,vias:pad.counts.vias as number,rats:local.pcb.rats,
  nativeDrc:true,warnings:local.drc.warnings,padWarnings:pad.warnings.length as number,aligned,
  fabrication,gerber:{...audit?.gerber,verified},routeCost:audit?.score??null};
}

export function verifyLayers(count:number,observed:{id:number}[]){
 const expected=copperIds(count);
 if(!observed||observed.length!==count||!expected.every(layer=>observed.some(l=>l.id===layer)))
   throw Error("工程原生有效铜层与设计不一致");
}
