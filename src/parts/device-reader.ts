import {Worker,isMainThread,parentPort,workerData} from "node:worker_threads";
import {createRequire} from "node:module";
import {binary} from "../eda.ts";
import type {RawDevice} from "./pad-check.ts";

// CLI calls are synchronous. Keep them off the desktop HTTP loop and never
// pass model text, project contents or paths to the library resolver.
if(!isMainThread&&workerData?.wishBoardReadLibrary===true){
  const lib=createRequire(import.meta.url)("../../.agents/skills/easyeda-eprj3/scripts/lib/cli-lib.js");
  const devices=lib.resolveDevices(workerData.codes.map((key:string)=>({key,lcsc:key})),{cli:binary(),timeout:120000});
  parentPort!.postMessage(devices);
}
export async function readDevices(codes:string[]):Promise<RawDevice[]>{
 if(!codes.length)return [];
 if(codes.length>24||codes.some(k=>!/^C[1-9]\d{0,11}$/.test(k)))throw Error("器件库查询编号无效。");
 return new Promise((resolve,reject)=>{
   const worker=new Worker(new URL("./device-reader.ts",import.meta.url),{execArgv:[],workerData:{wishBoardReadLibrary:true,codes}});
   const fail=()=>reject(Error("无法读取嘉立创器件库，请检查专业版客户端。"));
   worker.once("error",fail);
   worker.once("message",msg=>Array.isArray(msg)?resolve(msg):fail());
   worker.once("exit",fail);
 });
}
