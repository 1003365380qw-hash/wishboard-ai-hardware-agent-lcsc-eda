// Run only on a reviewed release commit. Never stage files or push to a URL.
import {execFileSync} from "node:child_process";
import {isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
import {lstatSync} from "node:fs";

const cwd=fileURLToPath(new URL("../",import.meta.url));
const git=(...args:string[])=>execFileSync("git",args,{cwd,encoding:"utf8",windowsHide:true}).trim();
const head=git("rev-parse","HEAD"),branch=git("symbolic-ref","--short","HEAD");
const version=git("show","HEAD:skills/wishboard-hardware/SKILL.md").match(/^  version: "(\d+\.\d+\.\d+)"$/m)?.[1];
if(!version||git("status","--porcelain"))throw Error("请检查版本并先提交经过复验的改动。");
const tag="agent-v"+version,ref="refs/tags/"+tag;
if(!git("tag","--list",tag))git("tag","-a",tag,head,"-m","WishBoard Agent "+version);
if(git("rev-parse",ref+"^{commit}")!==head)throw Error("此版本号已使用，请递增版本。");
console.log("本机",tag,head);
if(git("remote").split(/\s+/).includes("local-archive")){
  const dest=git("remote","get-url","--push","--all","local-archive");
  if(!isAbsolute(dest)||/^[\\/]{2}|[\r\n]/.test(dest)||!lstatSync(dest).isDirectory()||
    git("-C",dest,"rev-parse","--is-bare-repository")!=="true")throw Error("需要本机裸仓库");
  const branchRef="refs/heads/"+branch;
  git("push","--atomic",dest,head+":"+branchRef,ref+":"+ref);
  for(const key of [branchRef,ref])if(git("-C",dest,"rev-parse",key+"^{commit}")!==head)throw Error("备份校验失败");
  console.log("备份已核对",dest,tag,branch,head);
}
