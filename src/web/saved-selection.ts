import {lstatSync,mkdirSync,readFileSync,renameSync,writeFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {join} from "node:path";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {digestOf} from "../../skills/wishboard-hardware/scripts/experience.ts";
import type {discover} from "../parts/discovery.ts";
import type {Run} from "../wish/store.ts";

type Result=Omit<Awaited<ReturnType<typeof discover>>,"quote">;
export type Selection=Result&{model:string|null,id:string};
const snapshot=(run:Run,anchor:unknown,digest:string)=>digestOf([run.state.project,run.state.revision,anchor,run.state.fields,
  run.state.sources,run.state.locks,run.brief.plan,run.brief.advice?.decisions,digest]);
export const selectionKey=(run:Run,anchor:unknown)=>snapshot(run,anchor,policy.digest);

// Preserve search leads from the same 1.6 snapshot for display only. Never carry
// a previous policy's selection id, device approval or price into the new BOM.
export function previousCandidates(run:Run,anchor:unknown){
 const saved=loadSelection(snapshot(run,anchor,"ec3c4235604e811e4318bc0195b7441d5fff144033608ee2c938e5f94cb4e007"));
 return saved?.rows.map(({key,keywords,item,related})=>({key,term:keywords?.[0],
   rows:[...(item?[item]:[]),...(related??[])].map(({code,mpn,brand,title,package:pkg})=>({code,mpn,brand,title,package:pkg}))}));
}

// Only persist the technical evidence. A restored selection requires a fresh
// account lookup for prices. Neither a quote nor a project path is accepted.
export function selectionRecord(key:string,model:string|null,data:Result):Selection{
 const {rows,notices,terms,checkedAt,manufacturingReady}=data;
 const record={model,rows,notices,terms,checkedAt,manufacturingReady};
 return {...record,id:digestOf([key,record])};
}
const folder=(root:string)=>join(root,"selections");
function valid(key:string,s:Selection){
 if(!/^[0-9a-f]{64}$/.test(key)||!s||s.manufacturingReady!==false||!Array.isArray(s.rows)||
   !Array.isArray(s.notices)||"quote" in s||!Number.isFinite(Date.parse(s.checkedAt))||
   s.id!==selectionRecord(key,s.model,s).id||new Set(s.rows.map(r=>r.key)).size!==s.rows.length)return false;
 return s.rows.every(r=>{
   if(!Number.isSafeInteger(r.quantity)||r.quantity<1||r.quantity>1000||!r.key||!r.label)return false;
   if(r.source==="gap")return !r.device&&!r.code&&!r.item;
   const {item,device}=r;
   if(!item||!/^C[1-9]\d{0,11}$/.test(item.code)||!/^[1-9]\d{0,17}$/.test(item.id)||
     r.code!==item.code||r.brand!==item.brand||r.mpn!==item.mpn||r.package!==item.package)return false;
   if(r.source==="external")return device===null&&!r.retryable;
   return (r.source==="catalog"||r.source==="search")&&device&&
     device.mpn===item.mpn&&device.package===item.package&&
     device.footprint&&device.pinout.length>0&&device.padCount===device.geometry.length&&
     device.pinout.every(pin=>pin.name&&pin.number&&pin.pads>0&&pin.pads===device.geometry.filter(p=>p[0]===pin.number).length);
 });
}
const directory=(path:string)=>lstatSync(path,{throwIfNoEntry:false})?.isDirectory();
export function saveSelection(key:string,s:Selection,root="runs"){
 if(!valid(key,s)||!directory(root))throw Error("选型记录或保存位置异常");
 const dir=folder(root);
 if(!lstatSync(dir,{throwIfNoEntry:false}))mkdirSync(dir);
 if(!directory(dir))throw Error("选型保存位置异常");
 const file=join(dir,key+".json"),temp=join(dir,randomUUID()+".tmp");
 writeFileSync(temp,JSON.stringify(selectionRecord(key,s.model,s)),{flag:"wx"});
 renameSync(temp,file);
}
export function loadSelection(key:string,root="runs"){
 try{
   if(!/^[0-9a-f]{64}$/.test(key)||!directory(root)||!directory(folder(root)))return;
   const file=join(folder(root),key+".json"),stat=lstatSync(file,{throwIfNoEntry:false});
   if(!stat?.isFile()||stat.size>8*1024*1024)return;
   const saved=JSON.parse(readFileSync(file,"utf8"));
   if(valid(key,saved))return saved as Selection;
 }catch{/* A damaged or outdated record never prevents opening the original design. */}
}
