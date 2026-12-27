import test from "node:test";
import assert from "node:assert/strict";
import {select} from "../src/parts/select.ts";
import {example} from "../src/parts/command.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};
import {defineSchematic} from "../src/schematic/design.ts";
import {moduleDesign} from "../src/schematic/modules.ts";
import {checkSections,checkSectionFile,environmentSections} from "../src/schematic/sections.ts";
import {modelPrompt} from "../src/wish/codex.ts";
import {concept} from "../src/wish/ideas.ts";
import {compareNative} from "../src/schematic/check.ts";
import {assessGerber} from "../src/inspection.ts";
import {available,buildSchematic} from "../src/schematic/build.ts";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("模块原理图按本项目的输入与执行机构布网，区分逻辑电源、执行机构电源与输入",()=>{
 const make=(purpose:string,blocks:string[])=>{
   const r=example("auto");
   r.brief.fields={function:purpose,voltageV:12};
   r.brief.plan=concept(r.brief.fields,{blocks,shape:"wide",question:"",summary:""});
   return moduleDesign(r).design;
 };
 const feeder=make("称重喂鱼、测水温与溶氧",["scale","motor","probe","button","buzzer"]);
 const wiring=(name:string)=>Object.values(feeder.parts.find(p=>p.value===name)!.pins);
 assert.deepEqual(wiring("称重桥接口"),["EXC_P","EXC_N","BR_P","BR_N"]);
 assert.ok(wiring("主控接口").includes("O2_ADC"));
 assert.ok(wiring("主控接口").includes("TEMP_DQ"));
 assert.ok(wiring("电机驱动").includes("VACT"));
 assert.ok(!wiring("电机驱动").includes("VIN12"));
 for(const [name,blocks,key] of [["盆栽浇水",["soil","drive"],"SOIL_ADC"],["门禁",["rfid","servo"],"SERVO_PWM"],["水杯",["probe","display"],"TEMP_DQ"]] as const){
   const nets=make(name,[...blocks]).parts.flatMap(p=>Object.values(p.pins));
   assert.ok(nets.includes(key)&&!nets.includes("WT_DATA")&&!nets.includes("O2_ADC"));
   for(const net of new Set(nets))assert.ok(nets.filter(n=>n===net).length>=2);
 }
});

test("重复传感器、执行器和控制件必须展开为独立位号与网络",()=>{
 const r=example("auto");
 r.brief.fields={function:"4支土壤湿度探头分别独立控制4个水泵",controls:"4个手动按键",points:4,voltageV:12};
 r.brief.plan=concept(r.brief.fields,{blocks:["soil","drive","button"],shape:"wide",question:"",summary:""});
 const {design,notes}=moduleDesign(r);
 const values=design.parts.map(p=>p.value);
 assert.equal(values.filter(v=>v.startsWith("土壤探头 ")).length,4);
 assert.equal(values.filter(v=>v.startsWith("负载驱动 ")).length,4);
 assert.equal(values.filter(v=>v.startsWith("按键输入 ")).length,4);
 const main=design.parts.find(p=>p.value==="主控接口")!;
 for(const n of ["SOIL_ADC1","SOIL_ADC2","SOIL_ADC3","SOIL_ADC4","LOAD_EN1","LOAD_EN2","LOAD_EN3","LOAD_EN4","KEY_IN1","KEY_IN2","KEY_IN3","KEY_IN4"])
   assert.ok(Object.values(main.pins).includes(n),n);
 assert.ok(notes.some(n=>n.includes("4 个独立通道")));
});

test("Agent 强制按功能分区，喂食器的八个区覆盖全部位号且关键接口归属正确",()=>{
 const r=example("auto");
 assert.match(modelPrompt("请接着画",r.state),/原理图必须按功能分区/);
 r.brief.fields={function:"鱼缸自动喂食、检测水温与溶氧并定时按克投喂"};
 r.brief.plan=concept(r.brief.fields,{blocks:["button","display","clock","motor","scale","probe","oxygen","buzzer"],shape:"wide",question:"",summary:""});
 const {sections,design}=moduleDesign(r);
 const parts=design.parts.map(({id})=>({id,at:design.sch.place[id]}));
 const owners=checkSections(sections,parts);
 assert.equal(sections.length,8);
 assert.equal(owners.size,parts.length);
 const byValue=(value:string)=>owners.get(design.parts.find(p=>p.value===value)!.id);
 assert.equal(byValue("电机驱动"),byValue("电机接口"));
 assert.equal(byValue("称重桥接口"),byValue("称重采集接口"));
 assert.notEqual(byValue("称重桥接口"),byValue("溶氧调理接口"));
 assert.equal(byValue("外接温度探头"),byValue("溶氧调理接口"));
 for(const edit of [
   (s:typeof sections)=>s[2].refs.pop(),
   (s:typeof sections)=>s[2].refs.push(s[1].refs[0]),
   (s:typeof sections)=>s[1].top=s[0].bottom+10,
   (s:typeof sections)=>s[1].title="01   重复编号",
   (s:typeof sections)=>s[2].refs=[]
 ]){
   const copy=structuredClone(sections);
   edit(copy);
   assert.throws(()=>checkSections(copy,parts),/分区检查未通过/);
 }
});

test("原生页缺区框、缺标题、符号错区或引线越界时禁止导出",{skip:!available()},t=>{
 const choice=select(example("dual"),snapshot).options[0];
 const {dir,info}=buildSchematic(choice);
 const design=JSON.parse(readFileSync(join(dir,"design.json"),"utf8"));
 const original=readFileSync(join(dir,"WishBoard-M4/sch/Schematic1/P1.esch2"),"utf8");
 const tmp=mkdtempSync(join(tmpdir(),"wishboard-sections-"));
 t.after(()=>rmSync(tmp,{recursive:true,force:true}));
 const file=join(tmp,"P1.esch2");
 const page=original.lastIndexOf('"docType":"SCH_PAGE"');
 assert.ok(page>0);
 const src=original.slice(page);
 for(const [bad,error] of [
   [src.replace('"type":"RECT"','"type":"REMOVED"'),/缺失区框或标题/],
   [src.replace(info.sections[0].title,""),/缺失区框或标题/],
   [src.replace('"x":250,"y":920,','"x":970,"y":920,'),/不在指定区域/],
   [src.replace(/"endX":[\d.]+/,'"endX":0'),/引线穿过/]
 ] as const){
   assert.notEqual(src,bad);
   writeFileSync(file,original.slice(0,page)+bad);
   assert.throws(()=>checkSectionFile(file,info.sections,design),error);
 }
});

test("安装工程技能后，离线生成空属性齐全的单、双测点工程和 ZIP",{skip:!available()},()=>{
 for(const name of ["single","dual"]){
   const choice=select(example(name),snapshot).options[0];
   const {dir,info}=buildSchematic(choice);
   assert.equal(info.netMatch,true);
   assert.equal(info.nativeVerified,false);
   assert.equal(info.manufacturingReady,false);
   assert.equal(info.ercErrors,0);
   const zip=readFileSync(join(dir,"WishBoard-M4.zip"));
   assert.equal(zip.readUInt32LE(0),0x04034b50);
   for(const name of ["WishBoard-M4.eprj3","P1.esch2","BOM.csv","summary.json"])assert.ok(zip.includes(name));
 }
});

test("单、双测点方案的位号、地址脚、串口与指示灯均来自所选 BOM",()=>{
 for(const name of ["single","dual","auto"]){
   const req=example(name);
   for(const choice of select(req,snapshot).options){
     const design=defineSchematic(choice);
     const ids=design.parts.map(p=>p.id);
     for(const native of [false,true]){
       if(native&&choice.usb!=="C7507408")continue;
       const d=defineSchematic(choice,native);
       const sections=environmentSections(ids,native);
       assert.equal(checkSections(sections,ids.map(id=>({id,at:d.sch.place[id]}))).size,ids.length);
       assert.equal(sections.length,ids.includes("D1")||ids.includes("J2")?5:4);
     }
     assert.deepEqual(design.parts.map(p=>p.id).sort(),choice.rows.flatMap(r=>r.refs).sort());
     const get=(key:string)=>design.parts.find(p=>p.id===key);
     assert.equal(get("U1")?.pins[2],"GND");
     assert.equal(get("U2")?.pins[2],req.state.fields.points===2?"VCC3V3":undefined);
     assert.equal(!!get("U3")&&Object.values(get("U3")!.pins).includes("TX"),!!get("J2"));
     assert.equal(Object.values(get("U3")!.pins).includes("STATUS"),!!get("D1"));
     if(choice.usb!=="C7507408")assert.throws(()=>defineSchematic(choice,true),/母座/);
     else assert.equal(defineSchematic(choice,true).parts.find(p=>p.id==="J1")?.pins.B5,"CC2");
   }
 }
});
test("原生导出网表允许换序，漏端点、错脚、多网、空画布均失败",()=>{
 const fixture="[\r\nJ1\r\n]\r\n(\r\nGND \r\nR1-1 10k\r\nJ1-B12 GND\r\n)\r\n";
 const check=(text:string,refs=["R1","J1"])=>compareNative(text,refs,{GND:["J1.B12","R1.1"]},["J1","R1"]);
 assert.deepEqual(check(fixture),{parts:2,nets:1,pins:2});
 for(const s of ["",fixture.replace("B12","B9"),fixture.replace("R1-1 10k",""),fixture+fixture,fixture+"\n(\nSDA\nJ1-1\n)\n"])
   assert.throws(()=>check(s));
 assert.throws(()=>check(fixture,[]));
});
test("Gerber 脚本成功退出仍须核对结果、飞针位号和上下铜层",()=>{
 const report={passed:true,checks:{components:{identity_verified:true},copper_layer_files:["test.GTL","test.GBL"]}};
 assert.ok(assessGerber(0,report).verified);
 assert.equal(assessGerber(0,{...report,passed:false}).verified,false);
 assert.equal(assessGerber(1,report).verified,false);
 report.checks.components.identity_verified=false;
 assert.equal(assessGerber(0,report).verified,false);
 report.checks.components.identity_verified=true;
 report.checks.copper_layer_files.pop();
 assert.equal(assessGerber(0,report).verified,false);
});
