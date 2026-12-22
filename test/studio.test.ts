import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {example} from "../src/parts/command.ts";
import {concept} from "../src/wish/ideas.ts";
import {available,buildModuleSheet} from "../src/schematic/build.ts";
import {moduleDesign} from "../src/schematic/modules.ts";
import {breakout,studyFor} from "../src/engineering/interconnect.ts";
import {prepareEditor} from "../src/engineering/editor.ts";
import {compareBoard,compareInterconnect} from "../src/agent/native-board.ts";
import {checkSectionFile} from "../src/schematic/sections.ts";

function modules(purpose:string,blocks:string[]){
 const run=example("auto");
 run.brief.fields=run.state.fields={product:purpose,function:purpose};
 run.brief.text=purpose;
 run.brief.plan=concept(run.brief.fields,{blocks,shape:"wide",question:"",summary:""});
 return run;
}

test("不同功能的互连板保留每一个端口，换层点不会串网或套用产品封装",()=>{
 for(const [purpose,blocks] of [
   ["馆藏转运记录仪",["env","memory","clock","display","button"]],
   ["模型火车岔道控制",["motor","button","wireless","hall"]],
   ["浇灌定时控制器",["soil","display","drive","clock","level"]]
 ] as [string,string[]][]){
   const {design}=moduleDesign(modules(purpose,blocks));
   const before=structuredClone(design);
   const {pcb,nets,pads}=breakout(design);
   assert.deepEqual(design,before);
   const pins=pads.flatMap(p=>p.pads);
   assert.equal(new Set(pins.map(t=>t.boardAt[0])).size,pins.length);
   assert.equal(pcb.vias.length,pins.length);
   assert.equal(pcb.tracks.length,pins.length*2-nets.length);
   for(const net of nets){
     const chain=pcb.vias.filter(v=>v.net===net);
     assert.equal(new Set(chain.map(v=>v.at[1])).size,1);
     assert.ok(pcb.vias.every(v=>v.net===net||v.at[1]!==chain[0].at[1]));
     for(const [i,via] of chain.entries()){
       const pin=pins.find(p=>p.boardAt[0]===via.at[0])!;
       assert.equal(pin.net,net);
       assert.ok(pcb.tracks.some(t=>t.net===net&&t.layer===1&&t.points[0]===pin.boardAt&&t.points[1]===via.at));
       if(i)assert.ok(pcb.tracks.some(t=>t.net===net&&t.layer===2&&t.points[0]===chain[i-1].at&&t.points[1]===via.at));
     }
   }
   design.parts[0].pins["1"]="SINGLE_END";
   assert.throws(()=>breakout(design),/只有一个端点/);
 }
});

test("分区原理图、仿真工作副本和试验板分别回读，禁止将试验结果升级为生产检查",{skip:!available()},t=>{
 const root=mkdtempSync(join(tmpdir(),"wb-lab-")),cwd=process.cwd();
 process.chdir(root);
 t.after(()=>{process.chdir(cwd);rmSync(root,{recursive:true,force:true})});
 const {dir,info}=buildModuleSheet(modules("无线卷帘控制器",["motor","wireless","charge","battery","button"]));
 const file=join(dir,"WishBoard-M4.zip"),before=readFileSync(file);
 const study=studyFor(dir),d=JSON.parse(readFileSync(join(dir,"design.json"),"utf8"));
 const a=prepareEditor(dir,"schematic"),b=prepareEditor(dir,"sim");
 assert.equal(a.path,b.path);
 assert.notEqual(a.uuid,b.uuid);
 assert.equal(prepareEditor(dir,"sim").uuid,b.uuid);
 const sim=join(dirname(b.path),"sch","Simulation1","NGspice1.esch2");
 checkSectionFile(sim,info.sections,d,"SIMULATION");
 assert.throws(()=>checkSectionFile(sim,info.sections,d));
 const c=prepareEditor(dir,"pcb");
 assert.equal(c.fixture,true);
 assert.notEqual(a.path,c.path);
 assert.equal(info.manufacturingReady,false);
 const pcb=join(dirname(c.path),"pcb","PCB1.epcb2");
 const lines=(path:string)=>readFileSync(path,"utf8").trimEnd().split(/\r?\n/).map(line=>{
   const offset=line.indexOf("||");
   return {head:JSON.parse(line.slice(0,offset)),data:JSON.parse(line.slice(offset+2,-1)||"null")};
 });
 const parts=lines(pcb).filter(r=>r.head.type==="COMPONENT"&&r.data?.attrs?.["Unique ID"]);
 const fixtureSheet=lines(join(dirname(c.path),"sch","Schematic1","P1.esch2"));
 assert.equal(parts.length,info.parts);
 for(const {data:{attrs}} of parts){
   const uid=fixtureSheet.find(r=>r.data?.key==="Unique ID"&&r.data.value===attrs["Unique ID"]);
   const id=fixtureSheet.find(r=>r.data?.key==="Device"&&r.data.parentId===uid?.data.parentId);
   assert.equal(JSON.parse(attrs.DeviceName).uuid,id?.data.value);
   assert.match(attrs["Channel ID"],/^\$1I\d+$/);
 }
 assert.equal(new Set(parts.map(p=>p.data.attrs["Channel ID"])).size,parts.length);
 const layout=breakout(d);
 const native=compareInterconnect(pcb,d,layout);
 assert.equal(native.vias,study.vias.length);
 assert.equal(native.traces,study.tracks.length);
 assert.throws(()=>compareBoard(pcb,d,layout),/地铜/);
 const broken=structuredClone(layout);
 broken.pcb.tracks[0].net="BAD";
 assert.throws(()=>compareInterconnect(pcb,d,broken),/铜线/);
 const keep=join(dirname(c.path),"user-note.txt");
 writeFileSync(keep,"kept");
 assert.equal(prepareEditor(dir,"pcb").uuid,c.uuid);
 assert.ok(existsSync(keep));
 assert.deepEqual(readFileSync(file),before);
 const changed=structuredClone(d);
 changed.parts[0].pins["1"]="GND";
 writeFileSync(join(dir,"design.json"),JSON.stringify(changed));
 assert.throws(()=>studyFor(dir),/网表不一致/);
});

test("桌面仿真的时间常数、五档、换网络和 CSV 与 SPICE 激励保持一致",async()=>{
 const {sampleStudy,sampleCSV,spiceDeck}=await import(new URL("../src/web/public/scope.js",import.meta.url).href);
 const nets=["MOT_A","MOT_B","KEY_IN","VIO"];
 for(let level=1;level<=5;level++){
   const m=sampleStudy(nets,level);
   assert.equal(m.data.length,801);
   assert.equal(m.data[800][0],8);
   assert.equal(m.data.slice(0,200).filter((v:number[])=>v[1]).length,40*level);
   assert.ok(Math.abs(m.data[10][2]-1000*3.7/30*(1-Math.exp(-1)))<1e-9);
   assert.equal(sampleCSV(m).split("\n").length,802);
   assert.match(spiceDeck(m),/Lwinding load 0 3m/);
   assert.equal(spiceDeck(m).includes("PULSE("),level!==5);
 }
 const v=sampleStudy(nets,2,{net:"KEY_IN",r:2000,reactive:100,supply:3,frequency:1000});
 assert.equal(v.motor,false);
 assert.equal(v.data[800][0],4);
 assert.ok(Math.abs(v.data[40][2]-3*(1-Math.exp(-1)))<1e-9);
 assert.match(spiceDeck(v),/Cload load 0 100n/);
 assert.throws(()=>sampleStudy(nets,2,{r:0}));
 assert.equal(sampleStudy(["SDA","SCL"]).motor,false);
});

test("按外形、供电、控制方式和档位生成卵形概念机，保留其他类别",async()=>{
 const {productSpec}=await import(new URL("../src/web/public/product.js",import.meta.url).href);
 const run=modules("卵形无线振动器",["motor","wireless","battery","button"]);
 run.state.fields.controls="手機藍牙＋外接線控按鍵";
 run.state.fields.features="震动 5 档";
 const spec=productSpec(run);
 assert.equal(spec.kind,"ovoid");assert.ok(spec.wired&&spec.battery&&spec.motor);
 assert.equal(spec.levels,5);
 run.state.fields.controls="只用蓝牙，不要线控";
 assert.equal(productSpec(run).wired,false);
 assert.ok(productSpec(modules("有線控制的卵形振动器",["motor","button"])).wired);
 assert.notEqual(productSpec(modules("椭圆形桌面电子钟",["clock"])).kind,"ovoid");
 assert.equal(productSpec(modules("鱼缸自动喂食器",["motor","clock"])).kind,"feeder");
});
