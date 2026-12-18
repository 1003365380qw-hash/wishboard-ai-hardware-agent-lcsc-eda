// 带固定商城快照的离线示例。每步通过公开 CLI 创建独立的报告目录。
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import type {Selection} from "../../src/parts/types.ts";
import {yuan} from "../../src/parts/cost.ts";

const cli=fileURLToPath(new URL("../../src/cli.ts",import.meta.url));
const tiers=fileURLToPath(new URL("./tiers-demo.json",import.meta.url));

function run(name:string,code:number, ...args:string[]) {
  const result=spawnSync(process.execPath,[cli,"parts","--json","--example",name,...args],{
    encoding:"utf8",windowsHide:true,timeout:15000,maxBuffer:4*1024*1024,
  });
  assert.ifError(result.error);
  assert.equal(result.status,code,result.stderr);
  const {report,dir,ok}:{report:Selection,dir:string,ok:boolean}=JSON.parse(result.stdout);
  assert.equal(ok,code===0);
  const top=report.options[0];
  const path=join(dir,"report.html");
  const html=readFileSync(path,"utf8");
  assert.equal((html.match(/<article data-option=/g)??[]).length,report.options.length);
  assert.equal((html.match(/download="WishBoard-/g)??[]).length,report.options.length);
  assert.equal(readFileSync(join(dir,"bom.csv"),"utf8").trim().split("\n").length,top.rows.length+1);
  console.log("\n"+name+" "+args.join(" ")+"　"+top.title);
  console.log(top.totalMicros===null?"总价待询":yuan(top.totalMicros,report.batch,4)+" 元/板");
  if(top.issues.length) console.log(top.issues.join(" · "));
  console.log(path);
  return {report,dir,top};
}

const one=run("single",0);
const two=run("dual",0);
assert.equal(one.top.totalMicros,2214010000);
assert.equal(two.top.totalMicros,3975790000);
assert.equal(two.top.delta?.changeMicros,1761780000);
assert.equal(two.top.delta?.lines.length,4);
assert.ok(readFileSync(join(two.dir,"changes.csv"),"utf8").includes("C80862"));
const auto=run("auto",0,"--strategy","accuracy");
assert.equal(auto.report.options.length,12);
assert.equal(auto.top.sensor,"C90161");
const missing=run("dual",2,"--strict");
assert.equal(missing.top.totalMicros,null);
assert.equal(missing.top.marginMicros,null);
assert.equal(missing.top.delta,undefined);
const test=run("dual",2,"--spare","2","--quote",tiers);
const sensor=test.top.rows.find(r=>r.part.code==="C80862")!;
assert.equal(sensor.buy,210);
assert.equal(sensor.unit,"16.00");
assert.equal(sensor.stock,"short");
console.log("\n五项验证通过。最后一项使用模拟阶梯报价，采购 210 件，库存缺 5 件。");
