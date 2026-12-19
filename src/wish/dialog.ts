import {existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {analyze,emptyState,validValue} from "./analyze.ts";
import {directory,readRevision,writeRun,publish,RevisionConflict,type Run} from "./store.ts";
import {isField,keys,type Extraction,type Field,type State} from "./types.ts";
import type {Turn} from "./codex.ts";

type Message=Turn&{version?:number};
type Mark={version:number,title:string,at:number};
type RecordItem={run:Run,confirmed:boolean};
type Dialog={
  root:string,seq:number,anchor:string,updatedAt:string,
  chat:Message[],versions:Mark[],run?:Run,draft:boolean,lastDesign?:Run
};
const numbering=(n:number)=>String(n).padStart(8,"0");
const conflict=()=>new RevisionConflict("对话已有更新，请重新打开项目后再提交。");

function message(run:Run):Message {
  const b=run.brief,a=b.advice;
  const questions=a?.questions??(a?.question?[a.question]:b.plan?.todo??[]);
  return {user:b.text,reply:a?.summary||b.plan?.summary||(b.status==="ready_for_review"?"已整理设计要求。":"请补充以下需求。"),
    questions:[...new Set([...questions,...b.questions])],decisions:a?.decisions};
}
function validate(run:Run,project:string) {
  const s=run?.state;
  if(s?.schema!=="wishboard-intake/v1"||s.project!==project||run?.brief?.project!==project||
    !Array.isArray(s.locks)||!s.locks.every(isField)||!s.fields||
    !Object.entries(s.fields).every(([k,v])=>isField(k)&&validValue(k,v)))throw Error("项目对话存档异常");
}

function add(d:Dialog,record:RecordItem,legacy=false) {
  const {run,confirmed}=record;
  const {brief:b,state:s}=run;
  // Existing numbered directories are never renamed or rewritten. Collapse
  // old clarification rounds into conversation, numbering only real designs.
  if(legacy&&b.restored){d.chat=[];d.versions=[];d.lastDesign=undefined;}
  const ver=d.versions.length+Number(confirmed);
  const mapped={...run,state:{...s,revision:ver},brief:{...b,revision:ver}};
  if(!confirmed||legacy)d.chat.push(message(run));
  if(confirmed){
    const title=String(s.fields.product||s.fields.function||s.project);
    d.versions.push({version:ver,title,at:d.chat.length});
    d.chat.push({version:ver,user:"",questions:[],reply:title});
    d.lastDesign=mapped;
  }
  const last=d.lastDesign?.state;
  const same=last&&keys.every(key=>last.fields[key]===s.fields[key])&&last.locks.length===s.locks.length&&s.locks.every(k=>last.locks.includes(k));
  d.draft=!confirmed&&!same;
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
  if(!b.plan&&b.status!=="ready_for_review")return "还需补充板卡参数";
  if(b.plan?.needsPurpose||!b.fields.function&&!b.fields.features)return "请先说明核心功能";
  if(b.plan&&b.questions.some(q=>!b.plan!.todo.includes(q)))return "请先核对需求中的疑问";
  return "";
}
export function viewDialog(d:Dialog) {
  return {run:d.run,anchor:d.anchor,chat:d.chat,versions:d.versions,draft:d.draft,reason:review(d)};
}
function append(d:Dialog,run:Run,confirmed:boolean) {
  const current=dialog(run.state.project);
  if(d.anchor!==current.anchor)throw conflict();
  mkdirSync(d.root,{recursive:true});
  const stage=mkdtempSync(join(d.root,".pending-"));
  writeFileSync(join(stage,"event.json"),JSON.stringify({parent:d.anchor,confirmed}));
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
    ({user,reply,questions,...(j===all.length-1?{decisions}:{} )}));
  const prior:State=d.run?{...d.run.state,revision:Math.max(1,d.versions.length)}:emptyState(project);
  return {prior,history};
}
export function saveAnswer(d:Dialog,prior:State,text:string,unlock:Field[],extraction:Extraction,metrics?:Run["metrics"]) {
  const run:Run={...analyze(prior,text,extraction,unlock),unlocked:unlock,metrics};
  if(run.brief.status==="blocked")return {saved:false,run};
  run.state.revision=run.brief.revision=d.versions.length;
  for(const change of run.brief.changes) {
    const origin=run.state.sources[change.key];
    if(origin)origin.revision=d.versions.length+1;
  }
  return {saved:true,...append(d,run,false)};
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
