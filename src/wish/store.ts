import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { analyze, emptyState, lockedEdit, validValue } from "./analyze.ts";
import {isReadOnly} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import { renderBrief } from "./brief.ts";
import { withCodex, type AgentOptions, type Turn } from "./codex.ts";
import { startsProduct, concept, scopeIssue, detectProduct } from "./ideas.ts";
import { isField, type Brief, type Field, type State } from "./types.ts";
import {validateDesign} from "./design.ts";

export type Run = {
  state:State, brief:Brief,
  partDesign?:{profile:string,edits:Record<string,Record<string,number|string>>,operations?:SolidStep[]},
  metrics?:Omit<ReturnType<typeof withCodex>,"extraction">,
  unlocked:Field[],
};

export class RevisionConflict extends Error {}
export type SolidStep={op:string,id:string,shape:string,at:number[],rotate:number[],size:number[],ref:string,name:string};

function version(n:number) {return String(n).padStart(6,"0");}

export function directory(project:string) {
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,47}$/u.test(project) ||
      /^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(project))
    throw Error("项目名限 1–48 个中英文字、数字、短横线或下划线，以文字或数字开头");
  let root="";
  for (const part of ["runs","wishes",project]) {
    root=join(root,part);
    if (existsSync(root) && !lstatSync(root).isDirectory()) throw Error("需求目录异常");
  }
  return root;
}

export function latest(project:string):{run:Run,dir:string} | undefined {
  const root=directory(project);
  if(!existsSync(root)) return;
  const v=readdirSync(root).filter(n=>/^\d{6}$/.test(n)).sort().at(-1);
  if(!v) return;
  return readRevision(project,Number(v));
}

export function readRevision(project:string, revision:number):{run:Run,dir:string} | undefined {
  if(!Number.isSafeInteger(revision) || revision<1 || revision>999999) throw Error("无效的需求版本");
  const root=directory(project), v=version(revision);
  const dir=join(root,v);
  if(!existsSync(dir)) return;
  const path=join(dir,"requirements.json");
  if (!lstatSync(dir).isDirectory() || !lstatSync(path).isFile()) throw Error("存档路径异常");
  const run:Run=JSON.parse(readFileSync(path,"utf8"));
  const state=run?.state;
  if (state?.schema!=="wishboard-intake/v1" || state.project!==project || state.revision!==Number(v) ||
      !Array.isArray(state.locks) || state.locks.some(k=>!isField(k)) ||
      !state.fields || Array.isArray(state.fields) || typeof state.fields!=="object" ||
      !Object.entries(state.fields).every(([k,value])=>isField(k) && validValue(k,value)) ||
      run.brief?.revision!==state.revision || run.brief.project!==project)
    throw Error("存档不匹配，请核对项目大小写及最近的 requirements.json");
  if(state.design)validateDesign(state.design);
  if(run.brief?.design)validateDesign(run.brief.design,Boolean(run.brief.advice?.schematicReady));
  if(run.brief?.advice?.design)validateDesign(run.brief.advice.design,Boolean(run.brief.advice.schematicReady));
  // 旧版会把全新产品套在示例上。读取时隔离错配字段，保留磁盘中的原始历史。
  const text=run.brief.text;
  const changed=state.sources.product?.revision===revision && (state.sources.function?.revision??revision)<revision;
  if(!run.brief.advice&&revision>1&&state.fields.function&&(
     startsProduct(state,text) || (changed&&scopeIssue(state.fields,text)&&detectProduct(text)))){
    const fresh=analyze({...emptyState(project),revision:revision-1},text);
    if(fresh.state.fields.product&&fresh.brief.status!=="blocked"){
      fresh.brief.restored=true;
      return {run:{...fresh,unlocked:[]},dir};
    }
  }
  if(!run.brief.plan&&(run.brief.design||scopeIssue(state.fields,text))&&run.brief.status!=="blocked")
    run.brief.plan=concept(state.fields,run.brief.advice);
  return {run,dir};
}

// 从当前版本向前找，只带本项目最近的问答。旧项目中误套用的示例在 restored 处截断。
export function conversation(prior:State):Turn[]{
  const turns:Turn[]=[];
  for(let v=prior.revision;v>0&&turns.length<16;v--){
    const brief=readRevision(prior.project,v)?.run.brief;
    if(!brief)break;
    const reply=brief.advice?.summary??brief.plan?.summary;
    const questions=brief.advice?(brief.advice.questions??(brief.advice.question?[brief.advice.question]:[])):
      (brief.plan?.todo.length?brief.plan.todo:brief.questions).slice(0,2);
    turns.unshift({user:brief.text,reply,questions,...(v===prior.revision?{decisions:brief.advice?.decisions}:{} )});
    if(brief.restored)break;
  }
  return turns;
}

export function writeRun(dir:string, run:Run) {
  writeFileSync(join(dir,"requirements.json"),JSON.stringify(run,null,2)+"\n");
  writeFileSync(join(dir,"brief.md"),renderBrief(run.brief,true)+"\n");
}

export function publish(stage:string, dir:string) {
  try { renameSync(stage,dir); }
  catch(error) {
    if(existsSync(dir)) throw new RevisionConflict("已有更新版本，请重新读取需求后再试");
    throw error;
  }
}

// 整个示例的历史一次性发布，避免续写到仅复制了一部分的项目。
export function copyProject(project:string, history:Run[]) {
  const root=directory(project);
  if(existsSync(root)) throw new RevisionConflict("项目已存在，请另取项目名");
  if(!history.length || history.some(({state,brief},i)=>
    state.revision!==i+1 || brief.revision!==i+1 || brief.status==="blocked"))
    throw Error("示例版本不完整");
  mkdirSync(dirname(root),{recursive:true});
  const stage=mkdtempSync(join(dirname(root),".pending-"));
  for(const run of history) {
    const dir=join(stage,version(run.state.revision));
    mkdirSync(dir);
    writeRun(dir,{...run,state:{...run.state,project},brief:{...run.brief,project}});
  }
  publish(stage,root);
  return readRevision(project,history.length)!.run;
}

export function save(run:Run) {
  const {state,brief}=run;
  const root=directory(state.project);
  if(existsSync(join(root,"dialog")))throw new RevisionConflict("这个项目已有工作站对话，请在工作站中继续修改，以保留草稿和方案记录。");
  if (brief.status==="blocked" || state.revision<1 || state.revision>999999)
    throw Error("本次分析不可写入");
  mkdirSync(root,{recursive:true});
  const dir=join(root,version(state.revision));
  // 临时目录写完再改名。模型推理期间若有其他提交，不覆盖胜出的版本。
  if(existsSync(dir)) throw new RevisionConflict("已有更新版本，请重新读取需求后再试");
  const stage=mkdtempSync(join(root,".pending-"));
  writeRun(stage,run);
  publish(stage,dir);
  return dir;
}

function prepare(project:string,text:string,expectedRevision?:number) {
  const prior=latest(project)?.run.state??emptyState(project);
  if(expectedRevision!==undefined && prior.revision!==expectedRevision)
    throw new RevisionConflict("项目版本已变化，请重新读取最新需求后再提交");
  if(!text.trim() || text.length>2000) throw Error("请提供 1 至 2000 个字符的硬件需求");
  return prior;
}

function finish(run:Run){
  const dir=run.brief.status==="blocked"||isReadOnly(run.brief.advice?.intent) ? null : save(run);
  return {run,dir};
}

export async function submitConfigured(project:string,text:string,engine:Brief["engine"],unlock:Field[],expectedRevision?:number,options:AgentOptions={}){
  if(engine!=="codex"||(await import("../web/model-provider.ts")).modelProvider()==="codex")
    return submit(project,text,engine,unlock,expectedRevision,options);
  const prior=prepare(project,text,expectedRevision);
  const blocked=lockedEdit(prior,text,unlock);
  if(blocked)return {run:blocked,dir:null};
  const {discuss}=await import("../web/codex-client.ts");
  const active={...prior,locks:prior.locks.filter(k=>!unlock.includes(k))};
  const {extraction,...metrics}=await discuss(text,active,options,conversation(prior));
  return finish({...analyze(prior,text,extraction,unlock),metrics,unlocked:unlock});
}

export function submit(project:string,text:string,engine:Brief["engine"],unlock:Field[],expectedRevision?:number,options:AgentOptions={}) {
  const prior=prepare(project,text,expectedRevision);
  let run:Run;
  if(engine==="codex") {
    const blocked=lockedEdit(prior,text,unlock);
    if(blocked)return {run:blocked,dir:null};
    const active={...prior,locks:prior.locks.filter(k=>!unlock.includes(k))};
    const {extraction,...metrics}=withCodex(text,active,options,conversation(prior));
    run={...analyze(prior,text,extraction,unlock),metrics,unlocked:unlock};
  } else {
    run={...analyze(prior,text,undefined,unlock),unlocked:unlock};
  }
  return finish(run);
}
