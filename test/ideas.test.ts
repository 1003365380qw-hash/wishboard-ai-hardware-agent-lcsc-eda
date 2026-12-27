import test from "node:test";
import assert from "node:assert/strict";
import {cases,replay} from "../examples/diversity/replay.ts";
import {analyze,emptyState} from "../src/wish/analyze.ts";
import {agentArgs,decodeModel,modelList} from "../src/wish/codex.ts";
import {library,startsProduct} from "../src/wish/ideas.ts";
import {example} from "../src/parts/command.ts";
import {route} from "../src/web/api.ts";
const {conceptSvg}=await import(new URL("../src/web/public/concept.js",import.meta.url).href);

test("不同领域两轮请求不会复用温湿度板整板报价",()=>{
  const results=cases.map(replay);
  assert.equal(results.length,32);
  assert.deepEqual(results.filter(r=>!r.ok),[]);
  assert.equal(results.filter(r=>r.priced).length,5);
});
test("25 个本地样例生成可交互功能块，图中显示实际模块",()=>{
  assert.ok(library.length>=25);
  const views=new Set<string>();
  for(const item of library) {
    const {brief}=analyze(emptyState("独立设计"),item.sample);
    assert.ok(brief.plan,item.title);
    const keys=brief.plan.modules.map(m=>m.key);
    assert.ok(item.blocks.every(key=>keys.includes(key)),item.title+" "+keys);
    for(const view of ["iso","top"]){
      const svg:string=conceptSvg(brief.fields,brief.plan,view);
      assert.doesNotMatch(svg,/undefined|NaN|Infinity/);
      assert.deepEqual(Array.from(svg.matchAll(/data-block="(\w+)"/g),m=>m[1]),keys);
      views.add(svg);
    }
  }
  assert.ok(views.size>=40);
});
test("从示例直接许愿自动新建，后续修改沿用水杯且不会偷偷回到双测点板",()=>{
 const origin=example("dual");
 const text="你幫我做一個智能水杯";
 assert.equal(route({text,demo:"dual",revision:origin.state.revision}).fresh,true);
 assert.equal(analyze(origin.state,text).brief.status,"blocked");
 const first=analyze(emptyState("杯子"),text);
 assert.deepEqual(first.state.fields,{product:"智能水杯"});
 assert.deepEqual(first.state.locks,[]);
 assert.equal(first.brief.questions.length,1);
 assert.equal(first.brief.plan?.shape,"disc");
 assert.equal(first.brief.plan?.modules.some(m=>m.code),false);
 const second=analyze(first.state,"測水溫，在杯蓋顯示，首批 50 塊");
 assert.equal(second.state.revision,2);
 const keys=second.brief.plan!.modules.map(m=>m.key);
 assert.ok(keys.includes("probe")&&keys.includes("display")&&!keys.includes("env"));
 assert.equal(startsProduct(second.state,"首批改成200块"),false);
 assert.equal(startsProduct(second.state,"给直播间做个一键切场景的 USB 快捷键"),true);
 assert.equal(startsProduct(origin.state,"增加一个测点"),false);
});
test("多项回答中的称重功能和试做数量不能将鱼缸对话切换到电子秤",()=>{
 const prior={...emptyState("鱼缸"),revision:1,fields:{product:"鱼缸自动喂食器"}};
 const message="定時餵食，機身按鍵控制，每餐稱重出料。淡水魚缸，缸邊固定，插電。屏幕顯示水溫和溶氧，過低暫停投餌並報警，先做一台。";
 for(const answer of [message,"淡水魚缸，用稱重出料","我想用稱重，每餐獨立設置，先做一台。","1.淡水 2.屏幕 3.按键 4.称重 5.先做1个"])
   assert.equal(startsProduct(prior,answer,true),false);
 assert.equal(startsProduct(prior,"另外做一个厨房电子秤",true),true);
 const {state,brief}=analyze(prior,message,{facts:[],issues:[],advice:{summary:"保留投喂功能",question:"",blocks:["motor","scale"],shape:"wide"}});
 assert.equal(state.fields.product,prior.fields.product);
 assert.notEqual(brief.status,"blocked");
});
test("模型输入有边界，建议与确定的需求分开记录",()=>{
 assert.throws(()=>agentArgs({model:"-c invalid"}));
 assert.throws(()=>agentArgs({effort:"high"}));
 const model=modelList().find(m=>m.efforts.length);
 if(model){
   const effort=model.efforts[0];
   assert.deepEqual(agentArgs({model:model.id,effort}),["--model",model.id,"-c",'model_reasoning_effort="'+effort+'"']);
 }
 const text="想做智能水杯";
 const advice={summary:"先确定杯盖的空间。",question:"什么时候用它？",shape:"disc",blocks:["probe","not-in-catalog"]};
 const data=decodeModel({facts:[],issues:[],advice},text);
 assert.deepEqual(data.advice?.blocks,["probe"]);
 const {brief}=analyze(emptyState("水杯"),text,data);
 assert.deepEqual(brief.fields,{product:"智能水杯"});
 assert.equal(brief.plan?.summary,advice.summary);
 assert.deepEqual(brief.questions,[advice.question]);
 assert.throws(()=>decodeModel({facts:[],issues:[],advice:{...advice,shape:"other"}},text));
});

test("首轮模型返回通用产品名时保留原文识别的产品与功能",()=>{
 const text="我想做一只智能水杯，显示水温并定时提醒喝水，Type-C 5V 供电。";
 const model=decodeModel({facts:[
   {key:"product",value:"智能硬件原型",evidence:text},
   {key:"function",value:"监测并提示状态",evidence:text}
 ],issues:[],advice:{summary:"已整理",question:"",shape:"square",blocks:["mcu","power","display","led"]}},text);
 const {state,brief}=analyze(emptyState("新项目"),text,model);
 assert.equal(state.fields.product,"智能水杯");
 assert.match(String(state.fields.function),/水温|喝水/);
 assert.equal(brief.plan?.shape,"square");
});
