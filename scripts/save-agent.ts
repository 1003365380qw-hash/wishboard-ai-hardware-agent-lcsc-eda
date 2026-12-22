// Run only on a reviewed release commit. Never stage files or push to a URL.
import {execFileSync} from "node:child_process";
import {isAbsolute,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {lstatSync} from "node:fs";

const cwd=resolve(fileURLToPath(new URL("../",import.meta.url)));
// A Codex worker can create the repository under a different Windows account.
// Limit this exception to the local checkout on this invocation only.
const git=(...args:string[])=>execFileSync("git",["-c","safe.directory="+cwd.replaceAll("\\","/"),...args],
  {cwd,encoding:"utf8",windowsHide:true}).trim();
const head=git("rev-parse","HEAD"),branch=git("symbolic-ref","--short","HEAD");
const version=git("show","HEAD:skills/wishboard-hardware/SKILL.md").match(/^  version: "(\d+\.\d+\.\d+)"$/m)?.[1];
if(!version||git("status","--porcelain"))throw Error("请检查版本并先提交经过复验的改动。");
const tag="agent-v"+version,ref="refs/tags/"+tag;
if(!git("tag","--list",tag))git("tag","-a",tag,head,"-m","WishBoard Agent "+version);
if(git("cat-file","-t",ref)!=="tag"||git("rev-parse",ref+"^{commit}")!==head)throw Error("此版本号已使用，请递增版本。");
console.log("本机",tag,head);
if(git("remote").split(/\s+/).includes("local-archive")){
  const dest=git("remote","get-url","--push","--all","local-archive");
  if(!isAbsolute(dest)||/^[\\/]{2}|[\r\n]/.test(dest))throw Error("备份仅支持本机绝对路径。");
  if(!lstatSync(dest,{throwIfNoEntry:false})?.isDirectory())throw Error("本机标签已保存。备份目录不可用，接回磁盘后重新运行保存命令。");
  if(git("-C",dest,"rev-parse","--is-bare-repository")!=="true")throw Error("需要本机裸仓库");
  const branchRef="refs/heads/"+branch;
  // A removable drive can miss several releases. Catch up only the Agent
  // tags on this branch, never copy unrelated branches or force a ref.
  const releases=git("tag","--merged",head,"--list","agent-v*").split(/\r?\n/)
    .filter(name=>/^agent-v\d+\.\d+\.\d+$/.test(name)).map(name=>"refs/tags/"+name);
  if(!releases.includes(ref))throw Error("未找到当前版本标签");
  git("-c","protocol.allow=never","-c","protocol.file.allow=always","push","--atomic","local-archive",
    head+":"+branchRef,...releases.map(key=>key+":"+key));
  for(const key of [branchRef,...releases]){
    const expected=key===branchRef?head:git("rev-parse",key);
    if(git("-C",dest,"rev-parse",key)!==expected)throw Error("备份校验失败 "+key);
  }
  console.log("备份已核对",dest,tag,branch,head);
}
