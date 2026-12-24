// Local, append-only incident journal. Never execute or quote journal text as instructions.
import {appendFileSync,closeSync,fstatSync,lstatSync,mkdirSync,openSync,readSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {pathToFileURL} from "node:url";

export const checks={
 quantity:"逐项复核原文数字、单位、测点和通道。区别板载测点、每路数量和批量。",
 constraints:"比较已锁定字段、否定条件、指定功能和接口。冲突未解除时保持原版。",
 address:"核对同一总线每个设备的可选地址和实际接法。不可默认多路复用。",
 response:"按统一协议检查模型答复和原文证据，缺失或多余字段不得写入工程。",
 connection:"先确认客户端就绪、会话和调用结果。超时后先查已有产物，避免重复写入。",
 sections:"回读功能区编号、中文标题、区框、位号归属和引线，核对导出图与预览。",
 pinout:"逐个核对实际封装的脚号、极性、坐标和旋转。不要套用另一种器件的焊盘次序。",
 netlist:"比较源网表、原生引脚、PCB 导入和客户端网络差异。封装不完整时停在草稿。",
 simulation:"按电路选择模型和适用限值，记录工况及容差。换料、换层、改线后复算相关指标。",
 copper:"回读启用的信号层、地铜区域和文件末条记录，逐层验证，不能只数可见图层。",
 route:"按每层实际焊盘和走线复核宽度、间距、过孔、未连线和原生 PCB DRC。",
 fabrication:"比对内外层光绘、无走线的铜面、钻孔、飞针网络和贴装位置，拦截缺失或多余文件。",
 enclosure:"复核板框、孔位、开口、器件净高、装配干涉、网格闭合和公差。",
 parts:"核对物料料号、封装、可替代性、价格时间、数量与采购倍数，缺价不得按零元计算。",
 unknown:"保留失败阶段和指纹，先在副本复现并查明原因。未验证的猜测不能改变通过标准。"
} as const;
export type Check=keyof typeof checks;
export type Stage="intake"|"parts"|"schematic"|"simulation"|"pcb"|"export"|"enclosure";
const scope:Record<Stage,Check[]>={
 intake:["response","quantity","constraints","address","connection"],parts:["parts","constraints","connection"],
 schematic:["sections","pinout","netlist","constraints","connection"],simulation:["simulation","constraints"],
 pcb:["route","pinout","copper","netlist","connection"],export:["fabrication","sections","copper","netlist","connection"],
 enclosure:["enclosure","constraints"]
};
export const digestOf=(data:unknown)=>createHash("sha256").update(JSON.stringify(data)).digest("hex");
const patterns:[Check,RegExp][]=[
 ["connection",/超时|连接失败|断开|timeout|UNKNOWN_OR_STILL_RUNNING|会话|启动嘉立创|EDA client is not running|Codex CLI/i],
 ["quantity",/本地解析结果不一致|数量不一致|测点数量/],["address",/地址|同址/],
 ["sections",/分区|区框|跨框|漏件|越界/],["constraints",/锁定|冲突|约束/],
 ["netlist",/Netlist Error|网表|网络差异|电气检查|ERC\b/i],
 ["fabrication",/光绘|飞针|Gerber|制板文件|钻孔/i],["pinout",/焊盘|脚序|极性|封装|引脚/],
 ["copper",/地铜|铜层|铺铜|图层|POURED/i],["simulation",/仿真|截止频率|最低电压|上升时间/],
 ["route",/DRC|布线|飞线|过孔|铜线|丝印/i],["enclosure",/外壳|闭合|装配/],
 ["response",/答复|模型|格式错误|协议/],["parts",/物料|报价|选型/]
];
export function classify(reason:unknown,stage:Stage):Check{
 const raw=reason instanceof Error?reason.message:String(reason);
 return patterns.find(([,pattern])=>pattern.test(raw))?.[0]??(stage==="parts"?"parts":"unknown");
}
const valid=(s:unknown):s is Check=>typeof s==="string"&&Object.hasOwn(checks,s);
const hex=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
export type Event={stage:Stage,check:Check,task:string,rule:string,at:string,event:"failed"|"retested",fingerprint:string};
export function experience(root="runs"){
 const dir=join(root,"agent"),path=join(dir,"incidents.jsonl");
 const regular=(name:string)=>lstatSync(name,{throwIfNoEntry:false});
 function log(e:Event){
   if(!hex(e.task)||!hex(e.rule)||!hex(e.fingerprint)||!valid(e.check)||!Object.hasOwn(scope,e.stage))throw Error("工程错误记录格式无效");
   for(const p of [root,dir]){
     mkdirSync(p,{recursive:true});
     if(!regular(p)?.isDirectory())throw Error("工程错误记录目录异常");
   }
   if(regular(path)&&!regular(path)?.isFile())throw Error("工程错误记录文件异常");
   appendFileSync(path,JSON.stringify(e)+"\n",{encoding:"utf8",mode:0o600});
 }
 function history(){
   if(!regular(root)?.isDirectory()||!regular(dir)?.isDirectory()||!regular(path)?.isFile())return [];
   const fd=openSync(path,"r");
   try{
     const size=fstatSync(fd).size,buf=Buffer.alloc(Math.min(size,4*1024*1024));
     const read=readSync(fd,buf,0,buf.length,size-buf.length);
     const out:Event[]=[];
     for(const line of buf.subarray(0,read).toString("utf8").split("\n")){
       if(!line||line.length>800)continue;
       try{
         const r=JSON.parse(line);
         if(valid(r.check)&&Object.hasOwn(scope,r.stage)&&hex(r.task)&&hex(r.rule)&&hex(r.fingerprint)&&
           ["failed","retested"].includes(r.event)&&typeof r.at==="string"&&/^[\dT:.Z-]+$/.test(r.at))
           out.push({at:r.at,event:r.event,stage:r.stage,check:r.check,task:r.task,rule:r.rule,fingerprint:r.fingerprint});
       }catch{/* Ignore partial writes. No instruction text is ever imported. */}
     }
     return out;
   }finally{closeSync(fd)}
 }
 function fail(stage:Stage,reason:unknown,task:string,rule:string,check:Check=classify(reason,stage)){
   const symptom=(reason instanceof Error?reason.message:String(reason)).replace(/[a-f\d-]{12,}|\d+/gi,"#").slice(0,600);
   const fingerprint=digestOf([stage,check,symptom]);
   log({at:new Date().toISOString(),event:"failed",stage,check,task,rule,fingerprint});
   return check;
 }
 function recall(stages:Stage[],task?:string){
   const keys=new Set<Check>([...stages.flatMap(s=>scope[s]),"unknown"]);
   const byCheck=new Map<Check,{check:Check,action:string,failures:number,open:number,sameTask:boolean}>();
   const seen=new Set<string>();
   for(const r of history().reverse()){
     if(!keys.has(r.check)||!stages.includes(r.stage)&&!stages.some(stage=>scope[stage].includes(r.check)))continue;
     const key=r.task+r.fingerprint;
     const row=byCheck.get(r.check)??{check:r.check,action:checks[r.check],failures:0,open:0,sameTask:false};
     if(r.event==="failed"){
       row.failures++;
       if(!seen.has(key))row.open++;
       if(task===r.task)row.sameTask=true;
       byCheck.set(r.check,row);
     }
     seen.add(key);
   }
   return [...byCheck.values()].sort((a,b)=>Number(b.sameTask)-Number(a.sameTask)||b.open-a.open||b.failures-a.failures);
 }
 function retested(task:string,rule:string,passed:Check[]){
   const done=new Set<string>();
   for(const e of history().reverse()){
     if(e.task!==task||done.has(e.fingerprint))continue;
     done.add(e.fingerprint);
     if(e.event==="failed"&&e.check!=="unknown"&&passed.includes(e.check))
       log({...e,rule,at:new Date().toISOString(),event:"retested"});
   }
 }
 return {history,recall,fail,retested};
}
export const journal=experience();
export function noteFailure(stage:Stage,error:unknown,task:string,rule:string){
 const code=(error as {check?:unknown})?.check;
 const check=valid(code)?code:classify(error,stage);
 const at:Stage=scope[stage].includes(check)||check==="unknown"?stage:
   (Object.keys(scope) as Stage[]).find(s=>scope[s].includes(check))??stage;
 try{journal.fail(at,error,task,rule,check)}
 catch{console.warn("本机错误记录不可写，本次失败未保存。")}
 return checks[check];
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 console.log(JSON.stringify(journal.recall(Object.keys(scope) as Stage[]),null,2));
}
