import test from "node:test";
import assert from "node:assert/strict";
import {decodeModel,intakeRequest} from "../src/wish/codex.ts";
import {analyze,emptyState} from "../src/wish/analyze.ts";
import {validateDesign} from "../src/wish/design.ts";
import {designViews} from "../src/wish/design-pipeline.ts";

const design=(title:string,key:string,net:string)=>validateDesign({version:1,title,purpose:title+"用途",
  blocks:[{id:"mcu",key:"mcu",title:"控制核心",interfaces:["BUS"]},{id:"input1",key,title:"输入功能",interfaces:["BUS"]}],
  rails:[{name:"VCC3V3",kind:"logic",voltageV:3.3}],
  nets:[{name:net,purpose:title+"信号",endpoints:["mcu.BUS","input1.BUS"],rail:"VCC3V3"}],
  tests:[{id:"t1",name:title+"边界",stimulus:"输入达到阈值",observe:net,criterion:"输出在允许误差内"}]},true)!;

test("AI 设计状态拒绝悬空端点和奇数层",()=>{
  const d=design("光照提醒","light","LIGHT_BUS");
  assert.equal(d.blocks[1].key,"light");
  assert.throws(()=>validateDesign({...d,nets:[{...d.nets[0],endpoints:["mcu.BUS","missing.BUS"]}]}));
  assert.throws(()=>validateDesign({...d,board:{widthMm:60,heightMm:35,layers:3}}));
});

test("四个工程阶段都从当前 AI 设计状态读取",()=>{
  const light=design("光照提醒","light","LIGHT_BUS");
  const plant=design("土壤浇水","soil","PUMP_EN");
  const a=designViews(light),b=designViews(plant);
  assert.equal(a.concept.blocks[1].key,"light");
  assert.equal(a.schematic.nets[0].name,"LIGHT_BUS");
  assert.match(a.simulation.tests[0].name,/光照/);
  assert.equal(a.pcb.nets[0].name,"LIGHT_BUS");
  assert.notDeepEqual(a,b);
});

test("模型答复把设计图保留到需求草稿和概念计划",()=>{
  const d=design("光照提醒","light","LIGHT_BUS");
  const text="做一个光照提醒器，光照低时点灯";
  const extraction=decodeModel({facts:[{key:"function",value:"光照低时点灯",evidence:"光照提醒器"}],issues:[],advice:{
    intent:"design",summary:"按光照输入和灯光提示设计",questions:[],decisions:[],blocks:["mcu","light","led"],shape:"wide",schematicReady:true,design:d,
  }},text);
  const result=analyze(emptyState("光照提醒器"),text,extraction);
  assert.equal(result.brief.design?.nets[0].name,"LIGHT_BUS");
  assert.equal(result.brief.plan?.designBlocks?.[1].key,"light");
  assert.equal(result.brief.plan?.modules.some(m=>m.key==="soil"),false);
  assert.equal(intakeRequest("把提醒改成夜间闪烁",result.state).input.design?.title,"光照提醒");
});
