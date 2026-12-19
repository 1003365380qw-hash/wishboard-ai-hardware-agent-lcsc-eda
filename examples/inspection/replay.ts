import {cpSync,mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {checkLayout} from "../../src/inspection.ts";
import {inspectBoard} from "../../src/eda.ts";
import {checkBoard,fingerprint} from "../../src/m1.ts";

// 始终使用独立副本，将原理图、PCB、走线和 Gerber 结果绑定到同一份工程。
const fixture="examples/m1/WishBoard-M1";
const start=fingerprint(fixture);
mkdirSync("runs/inspection",{recursive:true});
const temp=mkdtempSync("runs/inspection/m1-");
const root=join(temp,"WishBoard-M1");
cpSync(fixture,root,{recursive:true});
if(fingerprint(root)!==start)throw Error("副本不一致");
const client=inspectBoard(root,temp,true);
writeFileSync(join(temp,"native.json"),JSON.stringify(client,null,2));
const errors=checkBoard(client,"base");
if(errors.length||start!==fingerprint(root)||start!==fingerprint(fixture))throw Error("复验失败或工程有变化 "+errors.join(" / "));
const {dir,summary}=checkLayout(join(root,"WishBoard-M1.eprj3"),join(temp,"Gerber.zip"));
const matching=summary.lines===client.traces.length&&summary.parts===client.parts.length;
const report={project:start,client:temp,matching,schPass:client.schPass,...summary,nativeDrc:client.pcbPass};
writeFileSync(join(dir,"inspection.json"),JSON.stringify(report,null,2)+"\n");
console.log(dir,temp,"原理图",client.schPass,"PCB",client.pcbPass,"数量比对",matching,"Gerber",summary.gerber);
if(!matching||!summary.gerber?.verified)process.exitCode=1;
