import {channelSpec} from "../engineering/channels.ts";
import {moduleDesign} from "../schematic/modules.ts";
import {planModules,libraryMatch} from "./ideas.ts";
import {supportsRTC} from "../engineering/rtc.ts";
import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {analyze,dedupeQuestions,emptyState,validValue} from "./analyze.ts";
import {directory,readRevision,writeRun,publish,RevisionConflict,type Run} from "./store.ts";
import {isField,keys,type Extraction,type Field,type State} from "./types.ts";
import type {Turn} from "./codex.ts";
import {isReadOnly} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {visibleQuestions} from "./brief.ts";
import {validateDesign} from "./design.ts";
import {extractQuantities} from "./quantities.ts";

type Message=Turn&{version?:number,images?:string[],targets?:string[]};
export type Attachments={images:string[],targets?:string[]};
type Mark={version:number,title:string,at:number};
type RecordItem={run:Run,confirmed:boolean};
type Dialog={
  root:string,seq:number,anchor:string,updatedAt:string,
  chat:Message[],versions:Mark[],run?:Run,draft:boolean,lastDesign?:Run
};
const numbering=(n:number)=>String(n).padStart(8,"0");
const conflict=()=>new RevisionConflict("对话已有更新，请重新打开项目后再提交。");

// Only a standalone command can skip the model. A sentence with edits must still
// go through the normal intake, constraint and conflict checks.
export const wantsSheet=(text:string)=>/^(?:麻煩|麻烦|請|请|幫我|帮我|給我|给我|現在|现在|直接|就|可以|先|繼續|继续|開始|开始|一鍵|一键|按這個方案|按这个方案|來|来|做|畫|画|生成|繪製|绘制|設計|设计|出|製作|制作|個|个|一張|一张|一下|電路|电路|硬件|硬體)+(?:原理[圖图]|[電电]路[图圖])(?:草稿|[設设][計计])?(?:吧|了|啦|啊)?[。！!]*$/.test(text.replace(/\s/g,""));
const accepts=/^(?:可以|好[的啊吧]?|行|沒問題|没问题|同意|就[用按]這個|就[用按]这个|确认|確認|OK)[。！!]*$/i;
function proposedInput(reply:string){
  if(!/(?:外[接部]|輸入|输入|[電电]源|供[电電])/.test(reply)||/[?？]|(?:不要|不能|不建[议議]|不支持|不可|不[適适]合|[或至~～]|\d\s*[-–])/.test(reply))return;
  const hits=[...reply.matchAll(/(\d+(?:\.\d+)?)\s*(?:V\b|伏)/gi)];
  if(hits.length===1&&Number(hits[0][1])>0)return Number(hits[0][1]);
}
// Previous desktop builds rejected a short "可以" even after a single explicit
// DC supply proposal. Recover only this unambiguous case, without rewriting files.
function acceptedSupply(run:Run,prior?:Message){
  const b=run.brief,t=b.text.trim(),s=run.state;
  if(!b.plan||!accepts.test(t)||!prior||prior.version||prior.questions.length||s.locks.includes("voltageV")||
     s.fields.voltageV!==undefined||b.conflicts.length||b.status==="blocked")return run;
  const value=proposedInput(prior.reply??"");
  if(!value||proposedInput(b.advice?.summary??"")!==value)return run;
  const mismatch="请用明确的数值和单位重述「"+t+"」，模型和本地解析结果不一致。";
  if(b.questions.some(q=>q!==mismatch&&!b.confirmations?.some(c=>c.key==="voltageV"&&c.question===q)))return run;
  const fields={...s.fields,voltageV:value};
  const source={engine:b.engine,revision:s.revision,evidence:prior.reply+" → "+t};
  return {...run,state:{...s,fields,sources:{...s.sources,voltageV:source}},
    brief:{...b,fields,status:"ready_for_review" as const,questions:[],confirmations:undefined}};
}

function message(run:Run):Message {
  const b=run.brief,a=b.advice;
  const questions=a?.questions??(a?.question?[a.question]:b.plan?.todo??[]);
  return {user:b.text,reply:b.confirmations?.length&&a?.summary?a.summary.replace(/^已(?:经|經)?[确確][认認][，,]?/,"暂按以下理解，"):
      a?.summary||b.plan?.summary||(b.status==="ready_for_review"?"已整理设计要求。":"请补充以下需求。"),
    questions:dedupeQuestions([...questions,...b.questions]),decisions:a?.decisions};
}
function validate(run:Run,project:string) {
  const s=run?.state;
  if(s?.schema!=="wishboard-intake/v1"||s.project!==project||run?.brief?.project!==project||
    !Array.isArray(s.locks)||!s.locks.every(isField)||!s.fields||
    !Object.entries(s.fields).every(([k,v])=>isField(k)&&validValue(k,v)))throw Error("项目对话存档异常");
  if(s.design)validateDesign(s.design);
}

// Recheck the old parser's false alarm on read without rewriting history,
// clearing model questions or changing any design data.
function recheckQuantity(run:Run):Run {
  const b=run.brief;
  const issue="请确认「零件」的具体数值和单位。";
  if(b.status!=="needs_input"||!b.text.includes("零件")||!b.questions.includes(issue)||
     b.advice?.questions?.includes(issue)||b.advice?.question===issue||
     extractQuantities(b.text).issues.includes(issue))return run;
  const questions=b.questions.filter(q=>q!==issue);
  return {...run,brief:{...b,questions,status:questions.length?"needs_input":"ready_for_review"}};
}

function add(d:Dialog,record:RecordItem,legacy=false) {
  const {confirmed}=record;
  const run=confirmed?record.run:acceptedSupply(recheckQuantity(record.run),d.chat.at(-1));
  const {brief:b,state:s}=run;
  // Existing numbered directories are never renamed or rewritten. Collapse
  // old clarification rounds into conversation, numbering only real designs.
  if(legacy&&b.restored){d.chat=[];d.versions=[];d.lastDesign=undefined;}
  const ver=d.versions.length+Number(confirmed);
  const mapped={...run,state:{...s,revision:ver},brief:{...b,revision:ver}};
  if(!confirmed||legacy)d.chat.push(message(run));
  // A review can mention a different voltage or size. Keep the previous design
  // and its pending questions intact, including any unconfirmed draft.
  if(!confirmed&&isReadOnly(b.advice?.intent)){
    d.run??=mapped;
    return;
  }
  if(confirmed){
    const title=String(s.fields.product||s.fields.function||s.project);
    d.versions.push({version:ver,title,at:d.chat.length});
    d.chat.push({version:ver,user:"",questions:[],reply:title});
    d.lastDesign=mapped;
  }
  const last=d.lastDesign?.state;
  const same=last&&keys.every(key=>last.fields[key]===s.fields[key])&&last.locks.length===s.locks.length&&s.locks.every(k=>last.locks.includes(k))
    &&JSON.stringify(last.design)===JSON.stringify(s.design);
  d.draft=!confirmed&&(!same||!!b.confirmations?.length||JSON.stringify(d.lastDesign?.partDesign)!==JSON.stringify(run.partDesign));
  d.run=d.draft?mapped:d.lastDesign;
}

// 'anchor' guards every append, independently of the public design number.
// A history view reads the same prefix of events even while a new draft exists.
export function dialog(project:string,version?:number):Dialog {
  const dir=directory(project),root=join(dir,"dialog");
  const d:Dialog={root,seq:0,anchor:"",chat:[],versions:[],draft:false,updatedAt:""};
  if(!existsSync(dir))return d;
  let last=0;
  for(const file of readdirSync(dir).filter(n=>/^\d{6}$/.test(n)).sort()){
    const old=readRevision(project,Number(file));
    if(!old)continue;
    last=Number(file);
    const {run}=old;
    add(d,{run,confirmed:run.brief.status==="ready_for_review"&&!run.brief.plan},true);
    d.anchor=last+".0";
    d.updatedAt=lstatSync(join(old.dir,"requirements.json")).mtime.toISOString();
    if(version&&version===d.versions.length)return d;
  }
  if(!existsSync(root))return d;
  if(!lstatSync(root).isDirectory())throw Error("对话目录异常");
  for(const name of readdirSync(root).filter(n=>/^\d{8}$/.test(n)).sort()){
    const sub=join(root,name),info=join(sub,"event.json"),path=join(sub,"requirements.json");
    if(!lstatSync(sub).isDirectory()||!lstatSync(info).isFile()||!lstatSync(path).isFile())throw Error("对话存档异常");
    const meta=JSON.parse(readFileSync(info,"utf8"));
    if(Number(name)!==d.seq+1||meta.parent!==d.anchor||typeof meta.confirmed!=="boolean")throw Error("对话与项目记录不一致，请检查存档");
    const run:Run=JSON.parse(readFileSync(path,"utf8"));
    validate(run,project);
    add(d,{run,confirmed:meta.confirmed});
    const row=d.chat.at(-1);
    if(row&&!meta.confirmed){
      if(Number.isInteger(meta.pictures)&&meta.pictures>0&&meta.pictures<=4)
        row.images=Array.from({length:meta.pictures},(_,n)=>"/api/reference?project="+encodeURIComponent(project)+"&seq="+name+"&n="+n);
      if(Array.isArray(meta.targets))row.targets=meta.targets.filter((v:unknown)=>typeof v==="string");
    }
    d.seq++;
    d.anchor=last+"."+d.seq;
    d.updatedAt=lstatSync(info).mtime.toISOString();
    if(version&&version===d.versions.length)return d;
  }
  return d;
}
export function review(d:Dialog) {
  const {run}=d;
  if(!run||!d.draft)return "";
  const b=run.brief;
  if(b.confirmations?.length)return "请确认我对需求的理解";
  if(!b.plan&&b.status!=="ready_for_review")return "还需补充板卡参数";
  if(b.plan?.needsPurpose||!b.fields.function&&!b.fields.features)return "请先说明核心功能";
  if(b.plan&&b.questions.some(q=>!b.plan!.todo.includes(q)))return "请先核对需求中的疑问";
  return "";
}
export function viewDialog(d:Dialog) {
  const chat=d.chat.map(t=>({...t,questions:visibleQuestions(t.questions)}));
  const run=d.run&&{...d.run,brief:{...d.run.brief,questions:visibleQuestions(d.run.brief.questions)}};
  if(run?.brief.plan){
    const p=run.brief.plan;
    if(run.brief.design)run.brief.design=validateDesign(run.brief.design);
    run.brief.plan={...p,modules:planModules(run.state.fields,p,run.brief.design)
      .map(m=>({...m,device:libraryMatch(m)}))};
  }
  const drawing=drawingOffer(d);
  let population;
  if(run?.brief.plan&&!drawing?.channel&&!run.brief.plan.needsPurpose){
    try{
      const {design,sections}=moduleDesign(run,drawing?.suggested);
      population={parts:design.parts.map(({id,value,pins})=>({id,value,
        pins:Object.entries(pins).map(([num,net])=>({num,net}))})),sections};
    }catch{ /* Missing interfaces or explicitly passive circuit. Keep functional view only. */ }
  }
  return {run,population:population??null,anchor:d.anchor,chat,versions:d.versions,draft:d.draft,reason:review(d),drawing};
}
export function drawingOffer(d:Dialog){
  const b=d.run?.brief,p=b?.plan;
  if(!b||review(d)||b.status==="blocked"||b.conflicts.length)return null;
  if(b.design&&(!b.advice?.schematicReady||b.design.blocks.length<2||!b.design.nets.length||!b.design.tests.length))return null;
  if(p&&!b.design&&(p.needsPurpose||!p.modules.some(m=>!["mcu","power","battery","usb"].includes(m.key))))return null;
  if(!p&&b.status!=="ready_for_review")return null;
  const latest=d.chat.at(-1),requested=wantsSheet(latest?.user??"");
  const delegated=/(?:你|您|自行|自己|幫我|帮我).{0,8}(?:決定|决定|選|选|安排|看著|看着)/.test(b.text);
  const suggested=b.fields.voltageV||b.locks.includes("voltageV")?undefined:
    b.proposedInputV??(delegated?proposedInput(b.advice?.summary??""):undefined);
  return {kind:p?"modules":"board",suggested,...(!b.design&&p&&d.run&&channelSpec(d.run)?{channel:true}:{}),
    ...(!b.design&&d.run&&!d.draft&&supportsRTC(d.run)?{rtc:true}:{}),
    ready:!d.draft||requested||!p||!!suggested||!!b.advice?.schematicReady||!b.questions.length};
}
export function requestSheet(d:Dialog,text:string) {
  const offer=drawingOffer(d);
  if(!d.run||!offer)throw Error(review(d)||"请先补充产品用途和主要功能，再生成原理图。");
  const run=structuredClone(d.run);
  const b=run.brief;
  const summary="已沿用当前需求。可以直接生成原理图，或继续完善。";
  b.text=text;
  if(offer.suggested)b.proposedInputV=offer.suggested;
  b.advice={...b.advice,summary,question:"",questions:[],schematicReady:true,
    blocks:b.advice?.blocks??b.plan?.modules.map(m=>m.key)??[],shape:b.advice?.shape??"wide"};
  b.questions=[];
  b.changes=[];
  b.status="ready_for_review";
  if(b.plan)b.plan.todo=[];
  delete run.metrics;
  return {saved:true,...append(d,run,false)};
}
function append(d:Dialog,run:Run,confirmed:boolean,refs?:Attachments) {
  const current=dialog(run.state.project);
  if(d.anchor!==current.anchor)throw conflict();
  mkdirSync(d.root,{recursive:true});
  const stage=mkdtempSync(join(d.root,".pending-"));
  refs?.images.forEach((url,n)=>writeFileSync(join(stage,"ref-"+n+".jpg"),Buffer.from(url.split(",")[1],"base64")));
  writeFileSync(join(stage,"event.json"),JSON.stringify({parent:d.anchor,confirmed,pictures:refs?.images.length,targets:refs?.targets}));
  writeRun(stage,run);
  publish(stage,join(d.root,numbering(d.seq+1)));
  return viewDialog(dialog(run.state.project));
}
export function checkDialog(project:string,anchor:unknown){
  const d=dialog(project);
  if(d.anchor!==anchor)throw conflict();
  return d;
}
export function context(d:Dialog,project:string) {
  const history=d.chat.filter(t=>!t.version).slice(-16).map(({user,reply,questions,decisions},j,all)=>
    ({user,reply,questions:visibleQuestions(questions),...(j===all.length-1?{decisions}:{} )}));
  const prior:State=d.run?{...d.run.state,revision:Math.max(1,d.versions.length)}:emptyState(project);
  return {prior,history};
}
// A single, explicit proposal can be accepted without regenerating a whole
// circuit. Older records stored the number only in the displayed question.
export function acceptDesignValue(d:Dialog,text:string){
  const run=d.run,b=run?.brief,last=d.chat.at(-1);
  const proposal=b?.confirmations?.length===1?b.confirmations[0]:undefined;
  if(!run||!b?.design||!b.advice?.schematicReady||!d.draft||!last||last.version||
     last.user!==b.text||!proposal||b.conflicts.length||b.questions.length!==1||
     b.questions[0]!==proposal.question||last.questions.length!==1||last.questions[0]!==proposal.question||
     !(accepts.test(text.trim())||/^是的?[。！!]*$/.test(text.trim())))return;
  const {key,question}=proposal;
  if(key!=="points"&&key!=="voltageV"||run.state.locks.includes(key))return;
  const match=question.match(key==="points"?/^我理解为测点数量是 (\d+)个，是这个意思吗？$/:
    /^我理解为输入电压是 (\d+(?:\.\d+)?) V，是这个意思吗？$/);
  if(!match)return;
  const value=Number(match[1]);
  if(!validValue(key,value)||run.state.fields[key]!==undefined&&run.state.fields[key]!==value)return;
  if(key==="voltageV"){
    const inputs=b.design.rails.filter(r=>r.kind==="input");
    if(!inputs.length||inputs.some(r=>r.voltageV!==value))return;
  }
  const next=structuredClone(run);
  next.state.fields[key]=value;
  next.state.sources[key]={revision:d.versions.length+1,engine:"local",evidence:question+" → "+text};
  const summary="已确认"+question.slice(4,question.indexOf("，"))+"。";
  next.brief={...next.brief,text,fields:next.state.fields,engine:"local",
    changes:[{key,before:run.state.fields[key]??null,after:value}],questions:[],status:"ready_for_review",
    advice:{...b.advice,summary,question:"",questions:[]}};
  delete next.brief.confirmations;
  delete next.metrics;
  next.unlocked=[];
  return {saved:true,...append(d,next,false)};
}

export function acceptBudget(d:Dialog,text:string){
  const run=d.run,b=run?.brief,last=d.chat.at(-1);
  const proposal=b?.confirmations?.length===1?b.confirmations[0]:undefined;
  if(!run||!b?.plan||!d.draft||!last||last.version||last.user!==b.text||!proposal?.reply||
    proposal.key!=="productBudgetCny"||b.conflicts.length||b.questions.length!==1||
    last.questions.length!==1||last.questions[0]!==proposal.question||
    !(text===proposal.reply||accepts.test(text.trim())||/^是的?[。！!]*$/.test(text.trim())))return;
  const {prior}=context(d,run.state.project);
  const result=analyze(prior,proposal.reply);
  if(result.brief.status==="blocked")return {saved:false,run:{...result,unlocked:[]}};
  const value=result.state.fields.productBudgetCny;
  if(!value||result.brief.changes.some(c=>c.key!=="productBudgetCny"))return;
  const next=structuredClone(run);
  next.state.fields.productBudgetCny=value;
  next.state.sources.productBudgetCny={revision:d.versions.length+1,engine:"local",evidence:proposal.reply};
  const summary="已确认每台整机总成本上限为 "+value+" 元人民币，包含所有费用。";
  next.brief={...next.brief,text,fields:next.state.fields,engine:"local",changes:result.brief.changes,
    questions:[],status:"ready_for_review",advice:{...b.advice,intent:"revise",summary,question:"",questions:[],
    blocks:b.advice?.blocks??[],shape:b.plan.shape,schematicReady:true}};
  delete next.brief.confirmations;
  delete next.metrics;
  next.unlocked=[];
  return {saved:true,...append(d,next,false)};
}
export function savePartAnswer(d:Dialog,text:string,summary:string,refs:Attachments,partDesign?:Run["partDesign"]){
  if(!d.run)throw Error("请先打开产品");
  const run=structuredClone(d.run),b=run.brief;
  b.text=text;b.changes=[];b.engine="codex";
  b.advice={question:"",shape:"wide",blocks:[],...b.advice,intent:partDesign?"revise":"consult",summary,decisions:[]};
  delete run.metrics;
  if(partDesign)run.partDesign=partDesign;
  return {saved:true,...append(d,run,false,refs)};
}
export function saveAnswer(d:Dialog,prior:State,text:string,unlock:Field[],extraction:Extraction,metrics?:Run["metrics"],refs?:Attachments) {
  const run:Run={...analyze(prior,text,extraction,unlock),unlocked:unlock,metrics};
  if(d.run?.partDesign)run.partDesign=d.run.partDesign;
  if(run.brief.status==="blocked")return {saved:false,run};
  run.state.revision=run.brief.revision=d.versions.length;
  for(const change of run.brief.changes) {
    const origin=run.state.sources[change.key];
    if(origin)origin.revision=d.versions.length+1;
  }
  return {saved:true,...append(d,run,false,refs)};
}
export function confirmDesign(project:string,anchor:unknown) {
  const d=checkDialog(project,anchor);
  if(!d.run||!d.draft)throw Error("请先保存新的需求");
  const reason=review(d);
  if(reason)throw Error(reason);
  const run=structuredClone(d.run),b=run.brief;
  const before=d.lastDesign?.state.fields??{};
  b.changes=keys.filter(k=>before[k]!==b.fields[k]).map(key=>({key,before:before[key]??null,after:b.fields[key]??null}));
  b.revision=run.state.revision=d.versions.length+1;
  for(const key of keys){
    const origin=run.state.sources[key];
    if(origin)origin.revision=before[key]===b.fields[key]?d.lastDesign?.state.sources[key]?.revision??b.revision:b.revision;
  }
  return append(d,run,true);
}
