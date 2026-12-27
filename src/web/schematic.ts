import {parentPort,workerData} from "node:worker_threads";
import {buildSchematic,buildModuleSheet,buildRTC} from "../schematic/build.ts";
import type {Progress} from "../engineering/generate.ts";
import {existsSync,readFileSync} from "node:fs";

try{
  const file=new URL("../../.local/eda.json",import.meta.url);
  if(!process.env.LCEDA_PRO_CLI&&existsSync(file))
    process.env.LCEDA_PRO_CLI=JSON.parse(readFileSync(file,"utf8")).executable;
  const notify:Progress=(stage,frame)=>parentPort!.postMessage({stage,frame});
  const {dir,info}=workerData.rtc?buildRTC(workerData.rtc,notify):
    workerData.modules?buildModuleSheet(workerData.modules,workerData.suggested,notify):
    buildSchematic(workerData.choice,workerData.official,workerData.spec,notify);
  parentPort!.postMessage({dir,info});
}catch(e){
  const msg=e instanceof Error?e.message:"";
  const known=["工程","仿真","此母座","请启动嘉立创","未发现 easyeda","原理图未通过","原理图功能分区","原理图准备","AI 设计","网络端点","客户端电气检查","客户端读回","图面检查"];
  parentPort!.postMessage({error:known.some(x=>msg.startsWith(x))?msg:"工程生成未通过。请检查嘉立创专业版运行状态、系统库连接及本地工程技能。已保留选型结果。"});
}
