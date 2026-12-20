import test from "node:test";
import assert from "node:assert/strict";
import {select} from "../src/parts/select.ts";
import {example} from "../src/parts/command.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};
import {defineSchematic} from "../src/schematic/design.ts";
import {moduleDesign} from "../src/schematic/modules.ts";
import {concept} from "../src/wish/ideas.ts";
import {compareNative} from "../src/schematic/check.ts";
import {assessGerber} from "../src/inspection.ts";
import {available,buildSchematic} from "../src/schematic/build.ts";
import {readFileSync} from "node:fs";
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
