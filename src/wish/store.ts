import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyze, emptyState, validValue } from "./analyze.ts";
import { renderBrief } from "./brief.ts";
import { withCodex } from "./codex.ts";
import { isField, type Brief, type Field, type State } from "./types.ts";

export type Run = {
  state:State, brief:Brief,
  metrics?:Omit<ReturnType<typeof withCodex>,"extraction">,
  unlocked:Field[],
};

function version(n:number) {return String(n).padStart(6,"0");}

function directory(project:string) {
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
  return {run,dir};
}

export function save(run:Run) {
  const {state,brief}=run;
  const root=directory(state.project);
  if (brief.status==="blocked" || state.revision<1 || state.revision>999999)
    throw Error("本次分析不可写入");
  mkdirSync(root,{recursive:true});
  const dir=join(root,version(state.revision));
  // 临时目录写完再改名。模型推理期间若有其他提交，不覆盖胜出的版本。
  if(existsSync(dir)) throw Error("已有更新版本，请重新读取需求后再试");
  const stage=mkdtempSync(join(root,".pending-"));
  writeFileSync(join(stage,"requirements.json"),JSON.stringify(run,null,2)+"\n");
  writeFileSync(join(stage,"brief.md"),renderBrief(brief,true)+"\n");
  renameSync(stage,dir);
  return dir;
}

export function submit(project:string,text:string,engine:Brief["engine"],unlock:Field[]) {
  const prior=latest(project)?.run.state??emptyState(project);
  if(!text.trim() || text.length>2000) throw Error("请提供 1 至 2000 个字符的硬件需求");
  let run:Run;
  if(engine==="codex") {
    const {extraction,...metrics}=withCodex(text,prior);
    run={...analyze(prior,text,extraction,unlock),metrics,unlocked:unlock};
  } else {
    run={...analyze(prior,text,undefined,unlock),unlocked:unlock};
  }
  const dir=run.brief.status==="blocked" ? null : save(run);
  return {run,dir};
}
