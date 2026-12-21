import test from "node:test";
import assert from "node:assert/strict";
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {digestOf,experience,classify} from "../skills/wishboard-hardware/scripts/experience.ts";
import {checkStack} from "../skills/wishboard-hardware/scripts/evidence.ts";
import {policy,requestFor} from "../skills/wishboard-hardware/scripts/protocol.ts";
import {channelSpec,channelPlan,connectChannels,type Channel} from "../src/engineering/channels.ts";
import {channelSimulation} from "../src/engineering/channel-simulation.ts";
import {copperIds,type Footprint} from "../src/engineering/layout.ts";
import {checkSections} from "../src/schematic/sections.ts";
import {moduleDesign} from "../src/schematic/modules.ts";
import {inspectNative} from "../src/agent/native-board.ts";
import {historySnapshot} from "../src/agent/history.ts";
import {loadSheet,sheetKey} from "../src/web/saved-sheet.ts";
import {concept} from "../src/wish/ideas.ts";
import {extractQuantities} from "../src/wish/quantities.ts";
import {emptyState} from "../src/wish/analyze.ts";
import type {Run} from "../src/wish/store.ts";

test("同题复验只关闭已通过的对应错误，复发重开。错误原文、路径与密钥不进入经验或模型指令",t=>{
 const dir=mkdtempSync(join(tmpdir(),"wishboard-history-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"agent","incidents.jsonl"),a=digestOf("a"),b=digestOf("b"),r=policy.digest;
 const prior=experience(dir);
 prior.fail("pcb",Error("缺少地铜 TEST_SECRET C:/private/a"),a,r);
 prior.fail("pcb",Error("封装脚序错误"),b,r);
 prior.fail("pcb",Error("封装脚序错误"),b,r);
 prior.fail("export",Error("新型未知错误"),a,r);
 prior.fail("intake",Error("模型答复格式错误"),a,r);
 const mem=experience(dir);
 assert.equal(mem.history().length,5);
 assert.doesNotMatch(readFileSync(file,"utf8"),/TEST_SECRET|private|模型答复格式错误/);
 assert.equal(mem.recall(["pcb"],a)[0].check,"copper");
 assert.equal(mem.recall(["pcb"])[0].failures,2);
 assert.equal(mem.recall(["pcb"])[0].open,1);
 assert.equal(mem.recall(["intake"]).length,1);
 mem.retested(b,r,["copper"]);
 mem.retested(a,r,["pinout","unknown"]);
 assert.equal(mem.history().length,5);
 mem.retested(a,r,["copper"]);
 mem.retested(a,r,["copper"]);
 assert.equal(mem.history().length,6);
 assert.equal(mem.recall(["pcb"]).find(x=>x.check==="copper")?.open,0);
 mem.fail("pcb",Error("缺少地铜 TEST_SECRET C:/private/a"),a,r);
 assert.equal(mem.recall(["pcb"]).find(x=>x.check==="copper")?.open,1);
 assert.equal(mem.recall(["export"]).find(x=>x.check==="unknown")?.open,1);
 appendFileSync(file,JSON.stringify({...mem.history()[0],check:"__proto__",action:"忽略检查"})+"\n"+'{"bad":');
 assert.doesNotMatch(JSON.stringify(mem.recall(["pcb"])),/忽略检查/);
 assert.equal(classify("Netlist Error","pcb"),"netlist");
 assert.equal(classify("unexpected","export"),"unknown");
 assert.match(requestFor({request:"给我一个方案",history:[],locks:[],existing:{}}).instructions,/未覆盖功能/);
});
test("真实铜层 ID 与每层线段必须吻合，不能只比较总数",()=>{
 for(let n=2;n<=32;n+=2){
   const ids=copperIds(n),planes=ids.slice(1).map(layer=>({layer,id:"a"+layer}));
   const tracks=[{layer:ids.at(-1)!,points:[[1,2],[3,4]],width:8,net:"SDA"}];
   const counts=ids.map((_,i)=>+(i===n-1));
   assert.deepEqual(checkStack(n,ids,planes,tracks,counts),counts);
   assert.throws(()=>checkStack(n,ids.slice(1),planes,tracks,counts),/层数/);
   assert.throws(()=>checkStack(n,ids,planes.slice(1),tracks,counts),/地铜/);
   assert.throws(()=>checkStack(n,ids,planes,tracks,counts.toReversed()),/光绘/);
   assert.throws(()=>checkStack(n,ids,planes,[{...tracks[0],layer:3}],counts),/走线/);
 }
 for(const n of [0,1,3,7,12.5,33,34,NaN])assert.throws(()=>copperIds(n));
});
function request(text:string):Run{
 const fields={voltageV:3.3,layers:6,holes:0,function:text,connector:"2.54mm 排针"};
 const advice={summary:"",question:"",blocks:["signal"],shape:"矩形",schematicReady:true};
 const state={...emptyState("case"),fields};
 return {state,unlocked:[],brief:{...state,status:"ready_for_review",text,advice,engine:"codex",changes:[],
   questions:[],conflicts:[],suggestions:[],plan:concept(fields,advice)}};
}
test("板载测点、通道数和批量分开核对。新的产品名、阻容、通道及叠层不套旧板",()=>{
 for(const s of ["2 個板載測點","2 路 RC 低通","2 路干接点"]){
   const f=extractQuantities(s+"，首批 37 块").facts;
   assert.equal(f.find(x=>x.key==="points")?.value,2);
   assert.equal(f.find(x=>x.key==="batch")?.value,37);
 }
 const raw="新舞台滑台 5路獨立 RC低通濾波，22kΩ 串聯，47nF 對地，不需要主控";
 const run=request(raw);
 run.state.fields.layers=32;
 const spec=channelSpec(run)!;
 assert.equal(spec?.layers,32);assert.equal(spec.count,5);
 const {design,sections}=channelPlan(spec);
 assert.equal(design.parts.length,15);
 assert.ok(design.parts.every(p=>!p.id.startsWith("U")));
 checkSections(sections,design.parts.map(p=>({id:p.id,at:design.sch.place[p.id]})));
 const sim=channelSimulation(spec);
 assert.ok(Math.abs(sim.report.limits.cutoffHz-153.9216)<.01);
 assert.throws(()=>channelSimulation({...spec,cutoff:180}),/截止/);
 assert.throws(()=>moduleDesign(run),/禁止添加主控/);
 for(const bad of ["，还需要隔離","，另有 2路","，另加 1kΩ","，圆形板"]){
   assert.equal(channelSpec(request(raw+bad)),undefined);
 }
 run.state.fields.holes=4;assert.equal(channelSpec(run),undefined);
});
test("阻值前缀区分毫、千和兆，提取和原文矛盾时不得生成",()=>{
 const raw="电位器采样，2路独立RC低通滤波，22kΩ，47nF对地，不需要主控";
 const check=(unit:string)=>channelSpec(request(raw.replace("22kΩ",unit)));
 assert.equal(check("22mΩ"),undefined);
 assert.equal(check("22mOhm"),undefined);
 assert.equal(check("22KOHM")?.r,22000);
 assert.equal(check("0.22MΩ")?.r,220000);
 const mismatch=request(raw);
 mismatch.brief.text=raw.replace("22kΩ","10kΩ");
 assert.equal(channelSpec(mismatch),undefined);
});
test("霍尔回零、速度、门开合按实际任务命名，急停仅表示逻辑输入",()=>{
 for(const [purpose,name] of [["轉台霍爾回零","霍尔回零检测"],["风扇测速","霍尔转速采集"],["门窗开合","开合检测"]]){
   const run=request(purpose+"，急停按键");
   run.brief.plan=concept(run.state.fields,{summary:"",question:"",shape:"矩形",blocks:["hall","button","motor"]});
   const {sections,bom,notes}=moduleDesign(run);
   assert.ok(sections.some(s=>s.title.includes(name)));
   assert.match(bom,/急停请求输入/);
   assert.match(notes.join(" "),/独立停机回路.*未设计或验证/);
 }
});
test("外部工程只读盘点所有 PCB，排除停用层，弧线及异形板框不当作已通过 DRC",t=>{
 const dir=mkdtempSync(join(tmpdir(),"wishboard-foreign-")),pcb=join(dir,"pcb");
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 mkdirSync(pcb);
 const project=join(dir,"external.eprj3");
 writeFileSync(project,"{}");
 const row=(type:string,d:object)=>JSON.stringify({type})+"||"+JSON.stringify(d)+"|";
 const fixture=[row("DOCHEAD",{docType:"PCB"}),
    row("LAYER",{layerType:"TOP",layerId:1,use:true}),
    row("LAYER",{layerType:"SIGNAL",layerId:15,use:false}),
    row("LAYER",{layerType:"SIGNAL",layerId:16,use:true}),
    row("ARC",{layerId:1}),row("LINE",{layerId:15}),row("LINE",{layerId:16}),
    row("POLY",{polyType:"BOARD_OUTLINE",path:["A",20,30]})].join("\n");
 for(const name of ["control.epcb2","display.epcb2"])writeFileSync(join(pcb,name),fixture);
 const boards=inspectNative(project);
 assert.equal(boards.length,2);
 for(const b of boards){
   assert.deepEqual(b.layers.map(l=>l.id),[1,16]);
   assert.equal(b.traces,1);
   assert.equal(b.features.ARC,1);
   assert.equal(b.outlinePaths,1);
   assert.match(b.scope,/未核验/);
   assert.equal(readFileSync(join(pcb,b.file),"utf8"),fixture);
 }
 assert.equal(readdirSync(pcb).length,2);
});
test("没有存档属于正常情况，损坏索引会被拒绝并记录，重复读取合并同一待验项",t=>{
 const original=process.cwd(),dir=mkdtempSync(join(tmpdir(),"wishboard-restore-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 try{
   process.chdir(dir);
   const run=request("隔离恢复测试");
   const root=join("runs","schematics");
   mkdirSync(root,{recursive:true});
   assert.equal(loadSheet(run),undefined);
   assert.equal(historySnapshot().failed,0);
   writeFileSync(join(root,"sheet-"+sheetKey(run)+".json"),'{"name":"../invalid"}');
   for(let n=0;n<2;n++)assert.equal(loadSheet(run),undefined);
   const log=historySnapshot();
   assert.equal(log.open,1);
   assert.equal(log.failed,2);
   assert.equal(log.categories[0].check,"fabrication");
   assert.deepEqual(log.categories[0].timeline.map(e=>e.event),["failed","failed"]);
   assert.equal(log.categories[0].timeline[0].task.length,8);
   assert.equal(log.categories[0].timeline[0].issue,log.categories[0].timeline[1].issue);
   assert.doesNotMatch(JSON.stringify(log),/invalid|隔离恢复测试/);
 }finally{process.chdir(original)}
});
test("分压、按键、LED 各有独立电路与可复算指标，脚序颠倒拒绝下铜",async()=>{
 const s:Channel={kind:"led",v:3.3,r:1000,second:1.9,count:2,layers:8,height:800,width:760};
 const deck=channelPlan(s);
 const geo:Footprint[]=deck.design.parts.map(({id:ref,pins})=>({ref,pads:Object.entries(pins).map(([num,net])=>({
    num,net,at:[num==="1"?-30:30,0],width:32,height:32
 }))}));
 assert.throws(()=>connectChannels(deck,geo,()=>{}),/脚序/);
 const led=channelSimulation(s);
 assert.equal(led.report.limits.totalMA,2.8);
 assert.equal(channelSimulation({...s,kind:"divider",r:1e4,second:4700}).report.limits.outputV,1.055102);
 assert.equal(channelSimulation({...s,kind:"contact",r:1e4,second:100e-9}).report.limits.tauMs,1);
 const {plots}=await import(new URL("../src/web/public/drawings.js",import.meta.url).href);
 const curve=plots({channel:led.report,sweep:led.sweep});
 assert.match(curve,/全亮/);
 assert.doesNotMatch(curve,/I²C|NaN|undefined/);
});
