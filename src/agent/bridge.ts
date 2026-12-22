import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {isReadOnly,policy,requestFor,validateReply,type Input} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {analyze,emptyState,lockedEdit,validValue} from "../wish/analyze.ts";
import {decodeModel} from "../wish/codex.ts";
import {isField} from "../wish/types.ts";
import {buildModuleSheet} from "../schematic/build.ts";
import {digestOf,journal,noteFailure} from "../../skills/wishboard-hardware/scripts/experience.ts";

// The caller owns the input and keeps the original request ID. Never trust an
// endpoint, action, model identity, output path or project ID from a completion.
export function prepare(data:Partial<Input>){
  const request=requestFor({existing:{},locks:[],history:[],request:"",...data});
  const {existing,locks,history}=request.input;
  const fields=Object.entries(existing);
  if(!fields.every(([key,v])=>isField(key)&&validValue(key,v))||!locks.every(isField))
    throw Error("原始工程字段或锁定条件无效");
  const prior={...emptyState("external"),revision:fields.length||history.length?1:0,fields:existing,locks};
  const id=createHash("sha256").update(JSON.stringify([policy.digest,request.input])).digest("hex");
  return {request:{...request,id},prior};
}
type Packet={input:Partial<Input>,id:string,response:unknown};
export function handle(mode:string,packet:Packet){
  if(!["request","verify","draft"].includes(mode))throw Error("请选择 request、verify 或 draft");
  const {request,prior}=prepare(packet.input);
  const {input,id}=request;
  const blocked=lockedEdit(prior,input.request);
  if(blocked)return {id,policy,status:"blocked",conflicts:blocked.brief.conflicts,fields:prior.fields};
  if(mode==="request")return request;
  if(id!==packet.id)throw Error("规则或任务已变化，拒绝套用旧答卷");
  const task=digestOf([input.existing,input.locks,input.request,input.history]);
  let extraction;
  try{extraction=decodeModel(validateReply(input,packet.response),input.request)}
  catch(error){noteFailure("intake",error,task,policy.digest);throw error}
  const {state,brief}=analyze(prior,input.request,extraction);
  const {fields,changes,locks,advice,questions,conflicts}=brief;
  const mismatch=brief.confirmations?.length?"数量不一致，等待用户确认":undefined;
  if(mismatch)noteFailure("intake",mismatch,task,policy.digest);
  if(brief.status!=="blocked")journal.retested(task,policy.digest,brief.status==="ready_for_review"&&!mismatch?
    ["response","quantity"]:["response"]);
  const readOnly=isReadOnly(advice?.intent);
  const status=readOnly?"read_only":brief.status;
  const result={id,policy,status,fields,locks,changes,questions,conflicts,advice};
  if(mode==="verify")return result;
  if(readOnly||status!=="ready_for_review"||!advice?.schematicReady||!brief.plan||brief.plan.needsPurpose)
    throw Error("只有可绘制的模块设计才能生成独立草稿。请先核对需求及选型。");
  const {dir,info}=buildModuleSheet({state,brief,unlocked:[]});
  return {...result,dir,info};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const data=JSON.parse(readFileSync(0,"utf8").replace(/^\uFEFF/,""));
    const result=handle(process.argv[2],data);
    console.log(JSON.stringify(result));
    if("status" in result&&result.status==="blocked")process.exitCode=2;
  }catch(e){
    console.error(e instanceof Error?e.message:"无法处理答卷");
    process.exitCode=1;
  }
}
