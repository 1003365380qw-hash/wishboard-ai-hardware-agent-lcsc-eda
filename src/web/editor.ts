import {parentPort,workerData} from "node:worker_threads";
import {openEditor} from "../engineering/editor.ts";
import {digestOf,journal,noteFailure} from "../../skills/wishboard-hardware/scripts/experience.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
const task=digestOf(["editor",workerData.dir,workerData.stage]);
try{
 const result=openEditor(workerData.dir,workerData.stage);
 // Only the separate fixture runs the native DRC on open.
 try{journal.retested(task,policy.digest,result.fixtureDrc?["connection","netlist"]:["connection"])}catch{console.warn("未能记录图页打开结果")}
 parentPort!.postMessage({result});
}catch(e){
 const stage=workerData.stage==="pcb"?"pcb":workerData.stage==="sim"?"simulation":"schematic";
 noteFailure(stage,e,task,policy.digest);
 parentPort!.postMessage({error:e instanceof Error&&!("code" in e)?e.message:"请确认已安装嘉立创 EDA 专业版并连接 CLI。"});
}
