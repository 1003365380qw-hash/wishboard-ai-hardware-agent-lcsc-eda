import test from "node:test";
import assert from "node:assert/strict";
import {example} from "../src/parts/command.ts";
import {select} from "../src/parts/select.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};
import {defineSchematic} from "../src/schematic/design.ts";
import {placement,route,type Layout} from "../src/engineering/layout.ts";
import {simulate} from "../src/engineering/simulate.ts";
import {enclosure,solid} from "../src/engineering/enclosure.ts";
import {matchTraces} from "../src/engineering/generate.ts";
import {analyze,emptyState} from "../src/wish/analyze.ts";
import {decisionQuotes} from "../src/wish/codex.ts";
import {samples} from "../examples/engineering/replay.ts";

function fixture(name="atelier"){
 const run=example(name);
 const choice=select(run,snapshot).options.find(p=>p.usb==="C7507408"&&p.mcu==="C32908")!;
 const design=defineSchematic(choice,true),layout=placement(design,run.state);
 return {design,layout,spec:run.state};
}
test("随机抽样可重放，首轮两份真实模型需求能走到对应板型",()=>{
 const input=samples(501609856);
 assert.deepEqual(input,samples(501609856));
 assert.notDeepEqual(input,samples(39));
 for(const [i,key] of ["archive","atelier"].entries()){
   const q=example(key);
   assert.equal(q.brief.text,input[i].text);
   assert.equal(q.brief.engine,"codex");
   assert.equal(q.state.fields.points,i+1);
   const {layout}=fixture(key);
   assert.equal(!!layout.pcb.place.U2,!!i);
   assert.equal(!!layout.pcb.place.D1,!!i);
 }
});
test("锁定接口和未定义结构时不生成虚假的原位改版",()=>{
 const {design,spec}=fixture();
 assert.throws(()=>placement(design,{...spec,locks:["connector"]}),/原板/);
 assert.throws(()=>placement(design,{...spec,fields:{...spec.fields,holes:2}}),/安装孔/);
 assert.throws(()=>placement(design,{...spec,fields:{...spec.fields,boardMm:"44x50"}}),/板框/);
 assert.throws(()=>placement(design,{...spec,fields:{...spec.fields,points:1}}),/测点|匹配/);
});
test("布线前仅估算器件电容，复算必须使用实际铜线与过孔",()=>{
 const {layout,design}=fixture();
 const pre=simulate(design,layout,0,"placed");
 assert.equal(pre.wave.length,301);
 assert.match(pre.report.scope,/未计走线/);
 assert.ok(pre.report.lines.every(l=>l.mm===0&&l.viaCount===0));
 assert.throws(()=>simulate(design,layout),/缺少总线铜线/);
 for(const net of ["SDA","SCL"]){
   layout.pcb.tracks.push({net,layer:1,width:8,points:[[0,0],[500,0]]});
   layout.pcb.vias.push({net,at:[500,0],diameter:24,drill:12});
 }
 const final=simulate(design,layout);
 assert.equal(final.report.phase,"routed");
 assert.equal(final.report.lines[1].viaCount,1);
 assert.ok(final.report.lines[1].worstNs>pre.report.lines[1].worstNs);
 assert.deepEqual(pre.report,simulate(design,layout,0,"placed").report);
});

test("原理图和走线长度共同改变仿真，附加电容和断线能拦截",()=>{
 const {layout,design}=fixture();
 const trace=(net:string):Layout["pcb"]["tracks"][number]=>({net,layer:1,width:8,points:[[0,0],[1000,0]]});
 layout.pcb.tracks.push(trace("SDA"),trace("SCL"));
 const s=simulate(design,layout);
 assert.ok(s.report.passed);
 assert.equal(s.report.lines[0].mm,25.4);
 assert.equal(s.csv.trim().split("\n").length,302);
 assert.ok(s.spice.includes("RSDA VCC SDA 4700"));
 assert.equal(simulate(design,layout,300).report.passed,false);
 const loaded=simulate(design,layout,50).report;
 assert.equal(loaded.timing.limitNs,300);
 assert.ok(loaded.lines.every(l=>l.standard&&!l.meetsDevice));
 assert.equal(loaded.passed,false);
 design.parts.find(p=>p.id==="R3")!.value="10k";
 assert.ok(simulate(design,layout).report.lines[0].riseNs>s.report.lines[0].riseNs*2);
 layout.pcb.tracks.pop();
 assert.throws(()=>simulate(design,layout),/SCL/);
 assert.throws(()=>route(layout,[]),/不覆盖/);
});
test("真实走线回读允许反向端点，拒绝改网、漏线、重复线和线宽变化",()=>{
 const {layout}=fixture();
 layout.pcb.tracks=[{net:"TX",layer:1,width:8,points:[[10,20],[15,25]]}];
 const t={net:"TX",layer:1,width:8,start:[15,25],end:[10,20]} as const;
 const trace={...t,start:[15,25] as [number,number],end:[10,20] as [number,number]};
 assert.ok(matchTraces(layout,[trace]));
 for(const bad of [[],[trace,trace],[{...trace,net:"RX"}],[{...trace,width:6}],[{...trace,layer:2}]])
   assert.ok(!matchTraces(layout,bad));
});
test("样壳跟随测点、板框和灯位，串口窗口与灯窗碰撞时停止",()=>{
 for(const [i,key] of ["archive","atelier"].entries()){
   const {layout,spec}=fixture(key),shell=enclosure(layout,spec);
   assert.equal(shell.metrics.apertures.filter(a=>a.kind==="vent").length,5*(i+1));
   assert.equal(shell.metrics.apertures.filter(a=>a.kind==="led").length,i);
   assert.equal(shell.metrics.sizeMm[1],i?40:43);
   for(const part of [shell.cover,shell.tray]){
     assert.ok(solid(part.bytes,part.volume));
     assert.ok(!solid(part.bytes.subarray(0,-50),part.volume));
     const broken=Buffer.from(part.bytes);broken.writeFloatLE(108,96);
     assert.ok(!solid(broken,part.volume));
   }
   if(i){
     layout.pcb.place.J2=[1200,136,0];
     assert.throws(()=>enclosure(layout,spec),/开孔间距/);
   }
 }
});
test("智能杯否决称重后采用当前模型选择，并仅保留用户原话",()=>{
 const user="不加入称重底座",last="通过杯壁间接测温";
 const decisions=decisionQuotes([last,user,"我要加秤",last],user,[{user:last,questions:["我要加秤"]}]);
 assert.deepEqual(decisions,[last,user]);
 const prior=emptyState("智能水杯");
 prior.fields={product:"智能水杯",function:"记录饮水量和显示水温"};
 prior.revision=2;
 const advice={decisions,blocks:["display","probe","memory"],shape:"disc",summary:"保留杯壁探头，移除底座",question:"如何记录饮水量？"};
 const {brief}=analyze(prior,user,{facts:[{key:"features",value:user,evidence:user}],issues:[],advice});
 assert.deepEqual(brief.plan?.modules.map(m=>m.key),advice.blocks);
 assert.deepEqual(brief.questions,[advice.question]);
});
test("串口和灯光提示可以同时进入物料方案",()=>{
 const {state}=analyze(emptyState("监测仪"),"串口输出和灯光提示");
 assert.equal(state.fields.outputs,"串口、灯光提示");
});
