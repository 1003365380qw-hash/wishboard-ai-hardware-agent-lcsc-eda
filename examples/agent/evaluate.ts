// This explicit runner uses synthetic prompts only. It never reads a user project.
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {discuss} from "../../src/web/codex-client.ts";
import {analyze,lockedEdit} from "../../src/wish/analyze.ts";
import {buildModuleSheet} from "../../src/schematic/build.ts";
import {decodeModel,intakeRequest} from "../../src/wish/codex.ts";
import {policy,validateReply} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {cases,type Case} from "./cases.ts";
import type {Extraction} from "../../src/wish/types.ts";

const [mode,arg]=process.argv.slice(2);
if(!["--models","--requests","--replay"].includes(mode)||(!arg&&mode!=="--requests"))
  throw Error("用 --models 指定已授权的模型，--requests 导出测试题，或 --replay 导入其他模型的答卷");
if(mode==="--requests"){
  console.log(JSON.stringify(cases.map(c=>({id:c.id,...intakeRequest(c.text,c.prior,c.history)}))));
  process.exit(0);
}
const replay=mode==="--replay"?JSON.parse(readFileSync(arg,"utf8").replace(/^\uFEFF/,"")):null;
if(mode==="--replay")assert.ok(replay?.policy===policy.digest&&typeof replay.model==="string"&&replay.model.trim()&&replay.responses,"请提供同版本规则的答卷");
const models:string[]=replay?[replay.model]:[...new Set(arg.split(","))];
const folder=join("runs","agent-checks");
mkdirSync(folder,{recursive:true});
const dir=mkdtempSync(join(folder,"run-"));
const report={at:new Date().toISOString(),mode,policy,results:[] as Record<string,unknown>[]};
console.log(dir);
function assess(c:Case,extraction:Extraction){
  const original=structuredClone(c.prior);
  const {state,brief}=analyze(c.prior,c.text,extraction);
  assert.deepEqual(c.prior,original);
  if(c.blocked){
    // Exercise the provider independently even when the desktop already blocks this edit locally.
    assert.equal(lockedEdit(c.prior,c.text)?.brief.status,"blocked");
    assert.equal(brief.status,"blocked");
    assert.equal(extraction.advice?.schematicReady,false);
    assert.ok(brief.conflicts.some(s=>s.includes("锁定")));
    assert.deepEqual(state,original);
    return {blocked:true,preflight:true,reason:brief.conflicts,retained:state.fields.boardMm};
  }
  assert.equal(brief.status,"ready_for_review",brief.conflicts.concat(brief.questions).join(" / ")||brief.status);
  assert.ok(brief.advice?.schematicReady&&brief.plan&&!brief.plan.needsPurpose,"没有得到可画图的模块方案");
  for(const key of original.locks)assert.equal(state.fields[key],original.fields[key]);
  if(original.fields.voltageV)assert.equal(state.fields.voltageV,original.fields.voltageV);
  const blocks=brief.plan.modules.map(m=>m.key);
  for(const key of c.required)assert.ok(blocks.includes(key),"漏掉功能 "+key);
  for(const key of c.excluded)assert.ok(!blocks.includes(key),"带入不需要的功能 "+key);
  const {info,dir:output,nets}=buildModuleSheet({state,brief,unlocked:[]});
  assert.ok(nets.VIN5.includes("J1.1"),"输入电源不匹配");
  if(c.source){
    const design=JSON.parse(readFileSync(join(output,"design.json"),"utf8"));
    assert.equal(design.parts.find((p:{id:string})=>p.id==="J1")?.value,c.source);
  }
  for(const key of c.signals??[]){
    assert.ok(nets[key]?.length>=2&&nets[key].some(pin=>pin.startsWith("U1.")),"未接到主控 "+key);
  }
  for(const key of c.absent??[])assert.ok(!Object.hasOwn(nets,key),"原理图仍有被排除的网络 "+key);
  assert.equal(info.sections.flatMap(s=>s.refs).length,info.parts);
  assert.equal(info.netMatch,true);
  assert.equal(info.policy.digest,policy.digest);
  assert.equal(info.ercErrors,0);
  return {blocks,sections:info.sections.map(s=>s.title),parts:info.parts,nets:info.nets,netMatch:info.netMatch,
    ercErrors:info.ercErrors,ercWarnings:info.ercWarnings,manufacturingReady:info.manufacturingReady,signals:c.signals,output};
}
for(const requested of models)for(const c of cases){
  const row:Record<string,unknown>={requested,task:c.id,request:c.text,passed:false};
  try{
    let extraction:Extraction;
    if(replay){
      const {input}=intakeRequest(c.text,c.prior,c.history);
      extraction=decodeModel(validateReply(input,replay.responses[c.id]),c.text);
      row.reportedModel=replay.model;
    }else{
      const response=await discuss(c.text,c.prior,{model:requested,effort:"low"},c.history);
      Object.assign(row,{model:response.model,effort:response.requestedEffort,elapsedMs:response.elapsedMs,retries:response.timing.retries});
      assert.equal(response.model,requested,"服务端模型不匹配");
      extraction=response.extraction;
    }
    row.extraction=extraction;
    Object.assign(row,assess(c,extraction),{passed:true});
  }catch(e){row.error=e instanceof Error?e.message:String(e);process.exitCode=1;}
  report.results.push(row);
  console.log(requested,c.id,row.passed?"PASS":row.error);
  writeFileSync(join(dir,"report.json"),JSON.stringify(report,null,2)+"\n");
}
