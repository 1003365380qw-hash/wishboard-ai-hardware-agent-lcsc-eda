import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";

// 只读取已在本机单独安装并核对过的 v0.6.0 工具。工程数据不参与选择脚本。
const root=fileURLToPath(new URL("../.local/lceda-layout-skill/",import.meta.url));
const version="c77ce5dd2da511bc62351f520ec54cae76d17dba";
const fingerprints={
 "rules/lceda-rules.yaml":"86fdf91e3d88535e5ffbfd228a516ba375d353edd241ab0efba7a5e0736cc93a",
 "tools/epru_reader.py":"d184cdc7e19f35d0003d768efae4b3ee8d965fd0f4de7d421f1db8d599ba3a3c",
 "tools/route_score.py":"ad686bfa15faa8b43f0a2fdcfa857c98eceff01c59e159ee046686fd74460367",
 "tools/gerber_gate.py":"4a21cc16df77e71759a7e36264e6169f6ed4b70143874f7ea59e8f22867ef4ff",
 "skills/lceda-sch-rules/scripts/check_sch_rules.py":"365a52f9674ca008c5382f224c653f1ff4ab9c53a731a57a4a198040a48e3a39",
};
function checked(file:keyof typeof fingerprints){
 const path=join(root,file);
 const hash=createHash("sha256").update(readFileSync(path,"utf8").replaceAll("\r\n","\n").trimEnd()).digest("hex");
 if(hash!==fingerprints[file])throw Error("图面检查工具与核对过的版本不同，已停止。请查看 docs/m4.md。");
 return path;
}
function python(file:keyof typeof fingerprints,...args:string[]){
 const p=spawnSync("python",["-I","-X","utf8",checked(file),...args],{encoding:"utf8",windowsHide:true,timeout:60000,maxBuffer:4*1024*1024});
 if(p.error||p.status===null)throw Error("图面检查未执行，请检查 Python 3 环境。");
 return {status:p.status,text:p.stdout};
}
export function checkDrawing(sheet:string,dir:string){
 const script="skills/lceda-sch-rules/scripts/check_sch_rules.py";
 if(!existsSync(join(root,script)))return null;
 const result=python(script,resolve(sheet));
 writeFileSync(join(dir,"drawing.txt"),result.text);
 const m=result.text.match(/SUMMARY:\s+1 sheet\(s\) checked \| (\d+) ERROR\(s\), (\d+) WARN/);
 if(!m||result.status!==0||Number(m[1]))throw Error("图面检查未通过，已暂停导出。请查看 runs/schematics 中的 drawing.txt。");
 return {version,errors:Number(m[1]),warnings:Number(m[2])};
}

const read=(file:string)=>JSON.parse(readFileSync(file,"utf8"));
export const layoutToolsAvailable=()=>Object.keys(fingerprints).every(name=>existsSync(join(root,name)));
export function checkLayout(project:string,gerber?:string){
 mkdirSync("runs/inspection",{recursive:true});
 const dir=mkdtempSync("runs/inspection/check-"),board=join(dir,"board.json"),audit=join(dir,"audit.json");
 const stats=python("tools/epru_reader.py","--input",project,"--output",board);
 if(stats.status||!existsSync(board))throw Error("PCB 解析失败");
 const data=read(board);
 if(data.parse_stats?.parse_errors!==0||!data.summary?.component_count||!data.summary.line_count)
   throw Error("未读到完整 PCB、元件和走线，不能评分");
 if(python("tools/route_score.py","--board",board,"--rules",checked("rules/lceda-rules.yaml"),"--output",audit).status)
   throw Error("走线检查未完成");
 const {metrics,cost_score}=read(audit);
 if(metrics?.total_lines!==data.summary.line_count)throw Error("检查的走线数量不匹配");
 let production=null;
 if(gerber){
   const path=join(dir,"gerber.json");
   const result=python("tools/gerber_gate.py","--board",board,"--gerber",gerber,"--output",path);
   if(!existsSync(path))throw Error("未能读取 Gerber 压缩包");
   const report=read(path);
   production=assessGerber(result.status,report);
 }
 const summary={version,parts:data.summary.component_count,lines:metrics.total_lines,metrics,score:cost_score.total,
   gerber:production,nativeDrc:null,simulation:null,enclosure:null,manufacturingReady:false};
 writeFileSync(join(dir,"inspection.json"),JSON.stringify(summary,null,2)+"\n");
 return {dir,summary};
}

// 工具只比较部分制造信息，缺少飞针身份或外层文件时不允许推断已验证。
export function assessGerber(status:number,report:{passed?:boolean,checks?:{components?:{identity_verified?:boolean},copper_layer_files?:string[]}}){
 const layers=report.checks?.copper_layer_files??[];
 const outerLayers=[".gtl",".gbl"].every(ext=>layers.some(name=>name.toLowerCase().endsWith(ext)));
 const identity=report.checks?.components?.identity_verified===true;
 const consistent=status===0&&report.passed===true;
 return {consistent,identity,outerLayers,verified:consistent&&identity&&outerLayers};
}
if(import.meta.main){
 const [project="examples/m1/WishBoard-M1/WishBoard-M1.eprj3",gerber]=process.argv.slice(2);
 const {dir,summary}=checkLayout(project,gerber);
 console.log(dir,summary);
 if(gerber&&!summary.gerber?.verified)process.exitCode=1;
}
