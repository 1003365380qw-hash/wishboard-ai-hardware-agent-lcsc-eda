import {digestOf,journal,noteFailure} from "../../skills/wishboard-hardware/scripts/experience.ts";
import {policy as hardwarePolicy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {existsSync, lstatSync, readdirSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {Worker} from "node:worker_threads";
import {copyProject, latest, readRevision, submit} from "../wish/store.ts";
import {isField, type Field} from "../wish/types.ts";
import {lockedEdit} from "../wish/analyze.ts";
import {example, runParts} from "../parts/command.ts";
import {bill} from "../parts/csv.ts";
import {modelList,agentArgs,type AgentOptions} from "../wish/codex.ts";
import {dialog,viewDialog,checkDialog,confirmDesign,context,saveAnswer,savePartAnswer,requestSheet,wantsSheet,acceptBudget,acceptDesignValue,drawingOffer} from "../wish/dialog.ts";
import {discuss,planSearch,type Progress} from "./codex-client.ts";
import {editParts,imageInputs,ScopeExpansionError} from "./part-edit.ts";
import {discoveryInput,discover,quotePicks,retryInput} from "../parts/discovery.ts";
import {selectionKey as searchKey,selectionRecord,loadSelection,saveSelection,previousCandidates,type Selection} from "./saved-selection.ts";
import {startsProduct,detectProduct,planModules,libraryMatch} from "../wish/ideas.ts";
import {checkLcscSearch,queryLcsc} from "../parts/lcsc-client.ts";
import {smtQuote} from "../parts/smt.ts";
import {printService} from "../parts/jlc-print.ts";
import {engineeringReview,loadSheet} from "./saved-sheet.ts";
import {lcscQuote} from "../parts/lcsc.ts";
import {batchQuotes} from "../parts/batches.ts";
import {providerDescription} from "./model-provider.ts";
import type {Catalog} from "../parts/catalog.ts";
import snapshot from "../parts/snapshot.json" with {type:"json"};
import modules from "../parts/module-parts.json" with {type:"json"};

type Input = Record<string,unknown>;

export class RequestError extends Error {
  status:number;
  constructor(status:number,message:string) {
    super(message);
    this.status=status;
  }
}

function required(value:unknown,label:string) {
  if(typeof value!=="string" || !value.trim()) throw Error("请提供"+label);
  return value;
}

function revision(value:unknown,allowNew=false) {
  if(typeof value!=="number" || !Number.isInteger(value) || value<(allowNew?0:1) || value>999999)
    throw Error("无效的需求版本");
  return value;
}

function projectRun(project:string,version?:number) {
  const saved=version===undefined?latest(project):readRevision(project,version);
  if(!saved) throw new RequestError(404,"找不到项目或指定的需求版本");
  return saved.run;
}

function projects() {
  const root=join("runs","wishes");
  for(const path of ["runs",root]) {
    if(!existsSync(path)) return [];
    if(!lstatSync(path).isDirectory()) throw Error("需求目录异常");
  }
  const records=[];
  for(const entry of readdirSync(root,{withFileTypes:true})) {
    if(!entry.isDirectory() || entry.name.startsWith(".")) continue;
    try {
      const d=dialog(entry.name);
      if(!d.run) continue;
      const {project,revision,fields}=d.run.state;
      // Keep the old /api/project revision addressable for command-line projects.
      records.push({project,revision:d.seq?revision:Number(d.anchor.split(".")[0]),designVersion:revision,
        draft:d.draft,status:d.run.brief.status,title:fields.product??fields.function,updatedAt:d.updatedAt});
    } catch { /* 单个无效存档不影响其他项目。直接读取该项目时返回具体错误。 */ }
  }
  return records.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

export function readApi({pathname,searchParams}:URL) {
  if(pathname==="/api/setup"){
    const provider=providerDescription();
    return {models:provider.provider==="codex"?modelList():[],provider,agentVersion:hardwarePolicy.version};
  }
  if(pathname==="/api/projects") return {projects:projects()};
  const raw=searchParams.get("revision");
  if(raw!==null && !/^\d{1,6}$/.test(raw)) throw Error("无效的需求版本");
  const version=raw===null?undefined:revision(Number(raw));
  if(pathname==="/api/dialog"){
    const d=dialog(required(searchParams.get("project"),"项目名"),version);
    if(!d.run||version&&(d.draft||d.versions.length!==version))throw new RequestError(404,"找不到对话或方案");
    const cached=selection(searchKey(d.run,d.anchor));
    return {...viewDialog(d),...(cached?{sourced:cached}:{previousCandidates:previousCandidates(d.run,d.anchor)})};
  }
  if(pathname==="/api/project") return {run:projectRun(required(searchParams.get("project"),"项目名"),version)};
  if(pathname==="/api/demo") return {run:example(required(searchParams.get("name"),"示例名"),version)};
  throw new RequestError(404,"没有该接口");
}

export function fork(input:Input) {
  const name=required(input.demo,"示例名");
  const project=required(input.project,"项目名");
  const run=example(name);
  const version=input.revision===undefined?run.state.revision:revision(input.revision);
  if(version>run.state.revision) throw Error("无效的示例版本");
  const history=Array.from({length:version},(_,i)=>example(name,i+1));
  return {run:copyProject(project,history)};
}

// CLI 的 Codex 调用是同步的，隔离到工作线程，等待时仍可浏览项目和下载报告。
function codexWish(project:string,text:string,unlock:Field[],version:number,options:AgentOptions) {
  return new Promise<ReturnType<typeof submit>>((resolve,reject)=>{
    const worker=new Worker(new URL("./codex.ts",import.meta.url),{
      workerData:{project,text,unlock,version,options},
    });
    worker.once("message",result=>{
      if(result.conflict) reject(new RequestError(409,result.conflict));
      else resolve(result);
    });
    worker.once("error",reject);
    worker.once("exit",()=>reject(Error("Codex 需求分析未完成")));
  });
}

export async function wish(input:Input) {
  const project=required(input.project,"项目名");
  const text=required(input.text,"硬件需求");
  const version=revision(input.revision,true);
  const {engine="local",unlock=[]}=input;
  if(engine!=="local" && engine!=="codex") throw Error("分析模式应为 local 或 codex");
  if(!Array.isArray(unlock) || !unlock.every(isField) || new Set(unlock).size!==unlock.length)
    throw Error("请检查要解锁的字段");
  const options={model:input.model,effort:input.effort} as AgentOptions;
  if(engine==="codex"&&providerDescription().provider==="codex")agentArgs(options);
  const {run,dir}=engine==="codex"?await codexWish(project,text,unlock,version,options):
    submit(project,text,engine,unlock,version);
  return {run,saved:dir!==null};
}

// A reconnect can submit the same draft before the first request has saved.
const pendingAnswers=new Set<string>();
export function checkRuntimeVersion(installed:string|undefined){
  if(installed!==hardwarePolicy.version)
    throw new RequestError(409,"工作站仍在运行 v"+hardwarePolicy.version+"，本次未发送。请复制输入内容，完全关闭 WishBoard 后重新打开。");
}
export async function answer(input:Input,notify?:Progress){
  const guide=readFileSync(new URL("../../skills/wishboard-hardware/SKILL.md",import.meta.url),"utf8");
  checkRuntimeVersion(guide.match(/^  version: "(\d+\.\d+\.\d+)"$/m)?.[1]);
  const key=required(input.project,"项目名").trim().toLowerCase();
  if(pendingAnswers.has(key))throw new RequestError(409,"该项目仍在处理上一条消息，已阻止重复提交。请稍后重新打开项目查看结果。");
  pendingAnswers.add(key);
  try{return await answerOnce(input,notify)}
  finally{pendingAnswers.delete(key)}
}
async function answerOnce(input:Input,notify?:Progress){
  const project=required(input.project,"项目名");
  const text=required(input.text,"需求");
  if(text.length>2000)throw Error("单次输入请控制在 2000 字以内。");
  const unlock=input.unlock??[];
  if(!Array.isArray(unlock)||!unlock.every(isField)||new Set(unlock).size!==unlock.length)throw Error("无效的解锁字段");
  const d=checkDialog(project,input.anchor);
  const images=imageInputs(input.images);
  const options={model:input.model,effort:input.effort} as AgentOptions;
  if(input.scope!==undefined){
    if(!d.run||unlock.length)throw Error("请先打开产品，并单独处理约束变更。");
    const task=digestOf([project,d.anchor,input.scope,text,images]);
    try{
      const history=d.chat.filter(t=>!t.version).slice(-4).map(({user,reply,targets})=>({user,reply,targets}));
      const edit=await editParts(viewDialog(d).run!,input.scope,text,images,options,notify,undefined,history);
      const saved=savePartAnswer(d,text,edit.summary,{images,targets:edit.targets},edit.partDesign);
      if(edit.partDesign)journal.retested(task,hardwarePolicy.digest,["enclosure"]);
      return {...saved,modelChanged:!!edit.partDesign};
    }catch(error){
      // An approval prompt is a normal pause, not a failed CAD operation.
      if(!(error instanceof ScopeExpansionError))noteFailure("enclosure",error,task,hardwarePolicy.digest);
      throw error;
    }
  }
  if(d.run&&!unlock.length&&!images.length&&wantsSheet(text))return requestSheet(d,text);
  if(!unlock.length&&!images.length){
    const confirmed=acceptDesignValue(d,text)??acceptBudget(d,text);
    if(confirmed)return confirmed;
  }
  const {prior,history}=context(d,project);
  const blocked=lockedEdit(prior,text,unlock);
  if(blocked)return {saved:false,run:blocked};
  const active={...prior,locks:prior.locks.filter(k=>!unlock.includes(k))};
  const task=digestOf([active.fields,active.locks,text,history,...images]);
  try{
    const review=d.run&&!d.draft&&active.design?engineeringReview(d.run,drawingOffer(d)?.suggested):undefined;
    const {extraction,...metrics}=await discuss(text,active,options,history,notify,images,review);
    notify?.("正在保存对话");
    const answer=saveAnswer(d,prior,text,unlock,extraction,metrics,{images});
    const mismatch=answer.run?.brief.confirmations?.length?"数量不一致，等待用户确认":undefined;
    if(mismatch)noteFailure("intake",mismatch,task,hardwarePolicy.digest);
    if(answer.saved)journal.retested(task,hardwarePolicy.digest,answer.run?.brief.status==="ready_for_review"&&!mismatch?
      ["response","connection","quantity"]:["response","connection"]);
    return answer;
  }catch(error){
    noteFailure("intake",error,task,hardwarePolicy.digest);
    throw error;
  }
}
export function approve(input:Input) {
  return confirmDesign(required(input.project,"项目名"),input.anchor);
}
function selected(input:Input,project:string,version:number) {
  if(input.anchor===undefined)return projectRun(project,version);
  const head=dialog(project);
  const d=head.anchor===input.anchor?head:dialog(project,version||undefined);
  if(!d.run||d.anchor!==input.anchor||d.run.state.revision!==version)throw new RequestError(409,"请重新打开项目后再操作");
  return d.run;
}

// 客户端只传项目名与版本。服务端根据真实存档判断从零开始还是在原方案上改版。
export function route(input:Input) {
  const text=required(input.text,"硬件需求");
  const version=revision(input.revision,true);
  const prior=input.anchor?checkDialog(required(input.project,"项目名"),input.anchor).run:
    version?(input.demo?example(required(input.demo,"示例名"),version):projectRun(required(input.project,"项目名"),version)):undefined;
  if(prior&&(wantsSheet(text)||!startsProduct({...prior.state,revision:prior.state.revision||1},text,!!input.anchor)))return {fresh:false};
  const base=(detectProduct(text)||"我的设计").replace(/[^\p{L}\p{N}]/gu,"").slice(0,30)||"新设计";
  const taken=new Set(projects().map(p=>p.project.toLowerCase()));
  let name=base;
  for(let i=2;taken.has(name.toLowerCase())||/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name);i++)name=base+"-"+i;
  return {fresh:true,project:name};
}

export async function parts(input:Input) {
  const {strategy="cost",sparePct=0,source="snapshot",strict=false,review,quote}=input;
  if(strategy!=="cost" && strategy!=="accuracy" && strategy!=="memory") throw Error("不支持的选型策略");
  if(typeof sparePct!=="number" || typeof strict!=="boolean") throw Error("请检查备料比例与严格核价选项");
  if(typeof source!=="string" || !["snapshot","lcsc","public","review","quote"].includes(source))
    throw Error("不支持的报价来源");
  if((source==="review")!==(review!==undefined) || (review!==undefined && typeof review!=="string"))
    throw Error("请仅在导入复核表时提交 review.csv 内容");
  if((source==="quote")!==(quote!==undefined)) throw Error("请仅在导入报价时提交报价 JSON");
  if((input.demo===undefined)===(input.project===undefined)) throw Error("请选择一个项目或示例");
  const version=input.revision===undefined?undefined:revision(input.revision);
  const demo=input.demo===undefined?undefined:required(input.demo,"示例名");
  const project=demo?"":required(input.project,"项目名");
  const run=demo?example(demo,version):input.anchor!==undefined?selected(input,project,revision(version)):projectRun(project,version);
  const baseline=!demo&&input.anchor!==undefined&&version&&version>1?dialog(project,version-1).lastDesign:undefined;
  const task=digestOf([run.state.fields,run.state.locks,strategy,sparePct,strict,source]);
  const {dir,report}=await runParts(run,{strategy,sparePct,strict},{
    demo,live:source==="public",agent:source==="lcsc",review,quote,baseline,
  }).catch(error=>{noteFailure("parts",error,task,hardwarePolicy.digest);throw error});
  if(report.options.length)journal.retested(task,hardwarePolicy.digest,["parts","connection"]);
  return {dir,report,bills:report.options.map(bill),spec:{fields:run.state.fields,locks:run.state.locks}};
}

// Only server-derived candidates may introduce new codes for price lookup.
// Bind them to this exact saved snapshot and keep account prices out of history.
const searches=new Map<string,Selection>();
const selection=(key:string)=>searches.get(key)??loadSelection(key);
function current(input:Input){
  const project=required(input.project,"项目名");
  return selected(input,project,revision(input.revision,true));
}
export async function source(input:Input,notify:Progress=()=>{}){
  const run=current(input),key=searchKey(run,input.anchor);
  const task=digestOf(["discovery",run.state.fields]);
  const prior=input.searchId===undefined?undefined:selection(key);
  if(input.searchId!==undefined&&(!prior||prior.id!==input.searchId))throw new RequestError(409,"原选型已变化，请重新选型。");
  const request=prior?retryInput(run,prior.rows):discoveryInput(run).input;
  const options={model:input.model,effort:input.effort} as AgentOptions;
  try{
    notify("正在检查立创商城连接，尚未调用模型");
    try{await checkLcscSearch()}
    catch(error){throw new Error((error instanceof Error?error.message:"立创商城连接失败")+" 本次选型未调用模型。")}
    notify(prior?"根据未通过原因补选，保留已核对料号":"根据当前功能、接口和锁定项整理检索条件");
    const {model,raw}=await planSearch(request,options);
    const {quote,...data}=await discover(run,raw,async r=>(await planSearch(r,options,true)).raw,undefined,notify,prior?.rows);
    if(key!==searchKey(current(input),input.anchor))throw new RequestError(409,"方案已变化，未套用上次选型。");
    let result=selectionRecord(key,model,data);
    try{saveSelection(key,result);searches.delete(key)}
    catch{
      if(!searches.has(key)&&searches.size>=24)searches.delete(searches.keys().next().value!);
      result=selectionRecord(key,model,{...data,notices:[...data.notices,"选型仅本次有效，请导出记录。"]});
      searches.set(key,result);
    }
    if(!data.rows.some(m=>m.source==="gap"))journal.retested(task,hardwarePolicy.digest,["parts"]);
    else noteFailure("parts",Object.assign(Error("存在未通过检索或核库的功能"),{check:"parts"}),task,hardwarePolicy.digest);
    return {sourced:result,quote};
  }catch(e){noteFailure("parts",e,task,hardwarePolicy.digest);throw e}
}
export async function inquire(input:Input) {
  const run=current(input);
  const plan=run.brief.plan;
  const batch=run.state.fields.batch??1;
  if(!plan)throw Error("请先生成候选模块");
  if(typeof batch!=="number"||!Number.isSafeInteger(batch)||batch<=0)throw Error("试样数量必须是正整数");
  if(input.searchId!==undefined){
    const saved=selection(searchKey(run,input.anchor));
    if(!saved||saved.id!==input.searchId)throw new RequestError(409,"选型记录已变化，请重新选型。");
    if(input.channel==="smt")return smtQuote(saved.rows,batch);
    const result=await quotePicks(saved.rows,batch);
    if(!result)throw Error("尚无通过库核对的器件。");
    return result;
  }
  const picks=planModules(run.state.fields,plan,run.brief.design);
  if(input.channel==="smt")return smtQuote(picks.map(m=>({...m,device:libraryMatch(m)})),batch);
  const quantities:Record<string,number>={};
  for(const m of picks)if(m.code&&libraryMatch(m))quantities[m.code]=(quantities[m.code]??0)+1;
  const codes=Object.keys(quantities);
  const catalog:Catalog={...snapshot};
  for(const [code,part] of Object.entries(modules))catalog[code]={code,...part,url:"",datasheet:null,
    specs:{},moq:1,stock:null,reference:null,fetchedAt:"",pageAt:null};
  if(!codes.length||codes.some(code=>!Object.hasOwn(catalog,code)))throw Error("请先核对候选料号");
  const {quote,warnings,queriedAt}=lcscQuote(codes,await queryLcsc(codes),catalog);
  return {...batchQuotes(quote,quantities,batch),warnings,queriedAt};
}

const estimate=printService();
export async function printQuote(input:Input,aborted=()=>false){
  const {token,ids,anchor,material,color,count}=input;
  if(input.confirmUpload!==true||typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token)||typeof anchor!=="string")
    throw Error("请先确认当前外观并同意上传所选 STL");
  const project=required(input.project,"项目名");
  const check=()=>{
    if(aborted())throw Error("已中止打印询价");
    return checkDialog(project,anchor);
  };
  const d=check(),{run,drawing}=viewDialog(d);
  if(!run||run.state.revision!==input.revision)throw Error("请重新确认当前方案");
  if(run.brief.conflicts?.length||run.brief.confirmations?.length)throw Error("请先处理待确认的需求");
  const load=(name:string)=>import(new URL("./public/"+name+".js",import.meta.url).href);
  const [{productSpec},{printIntent},{generateModel},{confirmedParts}]=await Promise.all(
    ["product","product-intent","print-kernel","print-check"].map(load));
  const shell=input.shell===true&&!d.draft&&drawing?.kind==="modules"?
    loadSheet(run,drawing.suggested)?.frames.find((f:{kind:string})=>f.kind==="shell"):null;
  const intent=printIntent(run,productSpec(run,{shell}));
  const model=await generateModel(intent);
  const parts=await confirmedParts(intent,model,token,ids);
  check();
  return estimate(parts,{material,color,count},check);
}
