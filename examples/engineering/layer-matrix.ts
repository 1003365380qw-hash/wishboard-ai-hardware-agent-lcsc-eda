// Isolate stack support from topology. No LLM call and no changes to user projects.
import {mkdirSync,writeFileSync,existsSync} from "node:fs";
import {join} from "node:path";
import {buildModuleSheet} from "../../src/schematic/build.ts";
import {emptyState} from "../../src/wish/analyze.ts";
import {concept} from "../../src/wish/ideas.ts";
import {copperIds} from "../../src/engineering/layout.ts";
import type {Run} from "../../src/wish/store.ts";
import {evidence} from "../../skills/wishboard-hardware/scripts/evidence.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";

export function sample(layers:number):Run{
 copperIds(layers);
 const text="舞台滑台采样，5路独立 RC 低通滤波，22kΩ 串联，47nF 对地，不需要主控。2.54mm 排针，3.3V，无安装孔，"+layers+"层板";
 const fields={function:text,voltageV:3.3,points:5,layers,holes:0,connector:"2.54mm 排针"};
 const state={...emptyState("被动滤波叠层试验"),fields};
 const advice={summary:"无源低通采样",question:"",blocks:["signal"],shape:"矩形",schematicReady:true};
 return {state,unlocked:[],brief:{...state,status:"ready_for_review",text,advice,engine:"local",changes:[],questions:[],conflicts:[],suggestions:[],plan:concept(fields,advice)}};
}
if(import.meta.main){
 const dir=process.argv[2];
 if(!/^runs[\\/]challenge[\\/]run-[\d\w-]+$/.test(dir)||!existsSync(dir))throw Error("需指定试验目录");
 const root=join(dir,"layers");mkdirSync(root,{recursive:true});
 for(const layers of (process.argv[3]||"32").split(",").map(Number)){
   const run=sample(layers);
   const frames:unknown[]=[];
   const item=join(root,layers+".json");
   try{
     const {dir,info}=buildModuleSheet(run,undefined,(stage,frame)=>{
       if(frame)frames.push(frame);
       if(stage)console.log(layers,stage);
     });
     const checks=evidence(dir);
     if(info.channelBoard?.layers!==layers||checks.segments?.length!==layers)throw Error("实际叠层未满足要求");
     writeFileSync(join(dir,"layer-frames.json"),JSON.stringify(frames));
     writeFileSync(item,JSON.stringify({layers,dir,policy,text:run.brief.text,checks,info},null,2));
     console.log(layers,dir);
   }catch(e){
     const reason=(e as Error).message;
     writeFileSync(join(root,layers+"-"+Date.now()+"-failed.json"),JSON.stringify({layers,policy,reason}));
     console.error(layers,reason);process.exitCode=1;
   }
 }
}
