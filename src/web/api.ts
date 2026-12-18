import {existsSync, lstatSync, readdirSync} from "node:fs";
import {join} from "node:path";
import {Worker} from "node:worker_threads";
import {copyProject, latest, readRevision, submit} from "../wish/store.ts";
import {isField, type Field} from "../wish/types.ts";
import {example, runParts} from "../parts/command.ts";
import {bill} from "../parts/csv.ts";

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
      const saved=latest(entry.name);
      if(!saved) continue;
      const {project,revision,fields}=saved.run.state;
      records.push({project,revision,status:saved.run.brief.status,title:fields.product??fields.function,
        updatedAt:lstatSync(join(saved.dir,"requirements.json")).mtime.toISOString()});
    } catch { /* 单个无效存档不影响其他项目。直接读取该项目时返回具体错误。 */ }
  }
  return records.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

export function readApi({pathname,searchParams}:URL) {
  if(pathname==="/api/projects") return {projects:projects()};
  const raw=searchParams.get("revision");
  if(raw!==null && !/^\d{1,6}$/.test(raw)) throw Error("无效的需求版本");
  const version=raw===null?undefined:revision(Number(raw));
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
function codexWish(project:string,text:string,unlock:Field[],version:number) {
  return new Promise<ReturnType<typeof submit>>((resolve,reject)=>{
    const worker=new Worker(new URL("./codex.ts",import.meta.url),{
      workerData:{project,text,unlock,version},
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
  const {run,dir}=engine==="codex"?await codexWish(project,text,unlock,version):
    submit(project,text,engine,unlock,version);
  return {run,saved:dir!==null};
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
  const run=demo?example(demo,version):projectRun(required(input.project,"项目名"),version);
  const {dir,report}=await runParts(run,{strategy,sparePct,strict},{
    demo,live:source==="public",agent:source==="lcsc",review,quote,
  });
  return {dir,report,bills:report.options.map(bill)};
}
