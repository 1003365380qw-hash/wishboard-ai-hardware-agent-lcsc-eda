import {journal,type Check,type Stage} from "../../skills/wishboard-hardware/scripts/experience.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";

// No prompt text, error text, file paths or whole task keys leave the journal.
const stages:Record<Stage,string>={intake:"需求",parts:"选型",schematic:"原理图",simulation:"仿真",
 pcb:"PCB",export:"导出",enclosure:"外壳"};
const labels:Record<Check,string>={
  response:"模型答复",quantity:"数量与单位",connection:"工具连接",constraints:"设计约束",address:"总线地址",
  parts:"物料与成本",sections:"功能分区",netlist:"网表同步",pinout:"极性与脚序",copper:"铜层与铺铜",route:"实际走线",
  simulation:"仿真限值",enclosure:"外壳与装配",fabrication:"制造文件",unknown:"待归类"
};
export function historySnapshot(){
 const events=journal.history();
 const categories=journal.recall(["intake","parts","schematic","simulation","pcb","enclosure","export"]).map(row=>{
   const relevant=events.filter(e=>e.check===row.check);
   const timeline=relevant.slice(-50).reverse().map(e=>({
     at:e.at,stage:stages[e.stage],event:e.event,task:e.task.slice(0,8),issue:e.fingerprint.slice(0,8),rule:e.rule.slice(0,8)
   }));
   return {...row,sameTask:undefined,label:labels[row.check],last:relevant.at(-1)?.at,
     retested:relevant.filter(e=>e.event==="retested").length,timeline};
 });
 return {version:policy.version,categories,failed:events.filter(e=>e.event==="failed").length,
   open:categories.reduce((n,row)=>n+row.open,0),retested:events.filter(e=>e.event==="retested").length};
}
