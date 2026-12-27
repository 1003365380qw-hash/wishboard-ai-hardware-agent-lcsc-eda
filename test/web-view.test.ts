import test from "node:test";
import assert from "node:assert/strict";
import {example} from "../src/parts/command.ts";
import {select,defaults} from "../src/parts/select.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};

// 直接检查浏览器使用的 ES 模块，无网络或浏览器依赖。
const dir=new URL("../src/web/public/",import.meta.url);
const {boardSvg}=await import(new URL("board.js",dir).href);
const view=await import(new URL("views.js",dir).href);

test("额度圆环分别显示两个周期，单周期用整圈，零额度和未返回时不显示剩余进度",async()=>{
 const {quotaRing}=await import(new URL("quota.js",dir).href);
 const ring=quotaRing([{remaining:34},{remaining:90}]);
 assert.match(ring,/stroke-dasharray="34 100".*stroke-dasharray="90 100"/);
 assert.equal(quotaRing([{remaining:85}]).match(/stroke-dasharray/g)?.length,1);
 assert.doesNotMatch(quotaRing([{remaining:0}]),/stroke-dasharray/);
 assert.doesNotMatch(quotaRing([]),/stroke-dasharray|NaN|undefined/);
});

test("历史对话逐条显示，转义用户及模型文本，保留完整问题和版本分界",()=>{
 const chat=Array.from({length:22},(_,j)=>({user:"问题"+j,reply:"答复 <script>",questions:["供电？","安装？","批量？"]}));
 const markup=view.transcript([...chat,{version:1,reply:"计时器"}]);
 assert.equal(markup.match(/class="request"/g)?.length,22);
 assert.equal(markup.match(/class="design-mark"/g)?.length,1);
 assert.match(markup,/问题0.*问题21.*批量？.*V1/);
 assert.doesNotMatch(markup,/<script>|查看之前/);
});

test("原理图入口随准备状态出现，允许继续完善，历史版和冲突时不显示",async()=>{
 const {drawingPrompt}=await import(new URL("agent.js",dir).href);
 const s={run:{state:{fields:{voltageV:12}},brief:{plan:{}}},drawing:{kind:"modules",ready:true},versions:[{},{}],draft:true};
 assert.match(drawingPrompt(s),/是否生成原理图.*确认 V3.*输入 12 V.*继续完善.*一键生成原理图/);
 for(const blocked of [{blocked:{}},{readOnly:true},{reason:"内容未确定"},{drawing:{kind:"modules",ready:false}}])
   assert.equal(drawingPrompt({...s,...blocked}),"");
 assert.doesNotMatch(drawingPrompt({...s,refining:true}),/是否生成原理图/);
});

test("模块原理图完成后不显示伪造的整机工程入口",async()=>{
 const {drawingPrompt}=await import(new URL("agent.js",dir).href);
 const s={run:{state:{fields:{voltageV:12}},brief:{plan:{}}},drawing:{kind:"modules",ready:true},versions:[{}],draft:false,
   moduleFlow:{result:{info:{modules:{revision:1},engineering:null}}}};
 const prompt=drawingPrompt(s);
 assert.match(prompt,/模块原理图草稿已生成/);
 assert.match(prompt,/不能直接制板/);
 assert.doesNotMatch(prompt,/生成完整工程/);
});

test("3D 成品根据当前产品、功能与工程网格选择不同结构",async()=>{
 const {productSpec}=await import(new URL("product.js",dir).href);
 const product=(product:string,keys:string[])=>({state:{fields:{product}},brief:{plan:{modules:keys.map(key=>({key}))}}});
 const feeder=productSpec(product("鱼缸喂食器",["probe","motor","display","button","scale"]));
 assert.equal(feeder.kind,"feeder");
 assert.ok(feeder.parts.includes("水温探头")&&feeder.parts.includes("称重出料机构"));
 assert.equal(productSpec(product("溶氧投餌機",["motor"])).oxygen,true);
 assert.equal(productSpec(product("智能水杯",["display"])).kind,"cup");
 assert.equal(productSpec(product("植物浇水器",["drive"])).kind,"plant");
 assert.equal(productSpec(product("闹钟",["clock"])).kind,"clock");
 const shell={tray:[[]],lid:[[]],metrics:{sizeMm:[69,40,16.5]}};
 const result=productSpec(example("atelier"),{shell});
 assert.equal(result.kind,"engineering");
 assert.deepEqual(result.dimensions,[69,40,16.5]);
});

test("旧项目的通用字段也按原始项目名称生成不同 PCB 概念和外观类型",async()=>{
 const {productSpec}=await import(new URL("product.js",dir).href);
 const {conceptSvg}=await import(new URL("concept.js",dir).href);
 const names=[
   ["智能水杯-11","我想做一只智能水杯，显示水温并定时提醒喝水","cup"],
   ["门窗感应器","我想做一块门窗开合报警板，磁簧开关输入，蜂鸣器和红灯输出","sensor"],
   ["手冲滴水计数器-7","我想做一个手冲滴水计数器，用红外感测并显示滴数","clock"],
   ["一个暗房门口佔用灯-8","我想做一个暗房门口佔用灯，用红绿灯显示占用状态","light"],
   ["植物养护器-8","我想做一个盆栽缺水提示器，用土壤湿度测点和水泵接口","plant"]
 ] as const;
 const kinds:string[]=[],boards:string[]=[];
 for(const [project,text,expected] of names){
   const run={state:{project,fields:{product:"智能硬件原型",function:"监测并提示状态",boardMm:"60x35",holes:2}},
     brief:{project,text,plan:{title:"智能硬件原型",shape:"square",modules:["mcu","power","display","led"].map(key=>({key}))}}};
   const spec=productSpec(run);
   kinds.push(spec.kind);assert.equal(spec.kind,expected);
   const svg=conceptSvg(run.state.fields,run.brief.plan,"top",true,run);
   boards.push(svg);
   assert.match(svg,new RegExp(`data-block="${expected === "cup" ? "probe" : expected === "sensor" ? "hall" : expected === "clock" ? "ir" : expected === "light" ? "light" : "soil"}"`));
   const preview=view.preview({run,view:"top",zoom:100});
   assert.match(preview,new RegExp(project));
   assert.doesNotMatch(preview,/智能硬件原型.*控制核心.*供电管理.*显示模组.*指示灯/);
 }
 assert.equal(new Set(kinds).size,5);
 assert.equal(new Set(boards).size,5);
});

test("更换模型后仅保留该模型支持的思考深度，默认模型不发深度",async()=>{
 const {choosePreference}=await import(new URL("model-menu.js",dir).href);
 const s={models:[{id:"X",efforts:["low","medium","high"],preferred:"medium"},
   {id:"Y",efforts:["low","high"],preferred:"high"}]};
 assert.deepEqual(choosePreference(s,"X","low"),{engine:"codex",model:"X",effort:"low"});
 assert.equal(choosePreference(s,"Y","medium").effort,"high");
 assert.equal(choosePreference(s,"Y","").effort,"");
 assert.equal(choosePreference(s,"","high").effort,"");
});

test("同一画布按工序展示，未生成的阶段禁用，图内值按文本转义",async()=>{
 const {stageBar}=await import(new URL("studio.js",dir).href);
 const {sheet,pcb}=await import(new URL("drawings.js",dir).href);
 const markup=stageBar({kind:"engineering",stage:"sim",seen:new Set(["concept","schematic","sim"])});
 assert.match(markup,/概念.*原理图.*仿真.*PCB 布线.*外壳.*复验/);
 assert.match(markup,/data-value="pcb"[^>]+disabled/);
 const parts=[{id:"C1",at:[140,500,0],value:"<b>"}];
 const sections=[{title:"01   主控与去耦",refs:["C1"],left:35,bottom:230,right:555,top:565}];
 const drawing=sheet({plan:{parts,official:true,sections},parts:[{ref:"C1",pins:[{sheetAt:[120,500]},{sheetAt:[160,500]}],leads:[{net:"<script>",points:[[120,500],[100,500]]}]}]});
 assert.match(drawing,/01   主控与去耦/);
 assert.match(drawing,/x="35" y="-565" width="520" height="335"/);
 assert.match(drawing,/&lt;script&gt;/);
 assert.doesNotMatch(drawing,/NaN|undefined|<script>|<b>/);
 assert.match(drawing,/data-draw=/);
 const board={width:200,height:110},layout={board,pads:[],place:{}};
 const copper=[1,2].map(layer=>({kind:"track",track:{layer,net:"SCL",width:8,points:[[15,30],[100,60]]}}));
 assert.equal(pcb({layout,copper,layer:1}).match(/data-draw=/g)?.length,1);
 assert.equal(pcb({layout,copper,layer:0}).match(/data-draw=/g)?.length,2);
});

test("桌面预览按真实方案切换主控、排针、测点和指示灯，丝印位号与物料一一对应",()=>{
  const run=example("auto");
  for(const points of [1,2]) for(const outputs of ["串口","灯光提示","串口、灯光提示","无需输出"]) {
    Object.assign(run.state.fields,{points,outputs});
    for(const choice of select(run,snapshot).options) for(const angle of ["iso","top"]) {
      const svg:string=boardSvg({choice,points,width:60,height:35,view:angle});
      const pairs=Array.from(svg.matchAll(/data-ref="([^"]+)" data-code="([^"]+)"/g),m=>m[1]+" "+m[2]);
      const expected=choice.rows.flatMap(r=>r.refs.map(id=>id+" "+r.part.code));
      assert.deepEqual(pairs.sort(),expected.sort());
      assert.doesNotMatch(svg,/NaN|undefined|Infinity/);
    }
  }
});

test("候选器件入口兼容索引、功能 key 和料号，不因保存结果地址变化而静默失效",()=>{
  const rows=[
    {key:"wireless",label:"手机无线发射",code:"C10001",mpn:"TX-1"},
    {key:"clock",label:"时钟",code:"C10002",mpn:"RTC-1"}
  ];
  assert.equal(view.moduleFor(rows,"0")?.key,"wireless");
  assert.equal(view.moduleFor(rows,"wireless")?.code,"C10001");
  assert.equal(view.moduleFor(rows,"C10002")?.key,"clock");
  assert.equal(view.moduleFor(rows,"missing"),undefined);
});

test("预览、成本、物料和方案表的金额取自同一份微元结果，待询价不补零",()=>{
  const run=example("dual");
  const state={run,result:{report:select(run,snapshot),files:{"report.html":"/file"}},option:0,source:"snapshot",strategy:"cost",zoom:100};
  assert.match(view.preview(state),/¥39\.76/);
  assert.match(view.cost(state),/¥3,975\.79/);
  assert.match(view.bom(state),/¥3,516\.00/);
  assert.equal(view.money(-125000,1),"−¥0.13");
  state.result.report=select(run,snapshot,{...defaults,strict:true});
  assert.match(view.preview(state),/待核价/);
  assert.doesNotMatch(view.cost(state),/¥0\.00/);
  assert.doesNotMatch(view.bom(state),/¥0\.00/);
});

test("需求、料号说明及报价来源在浏览器里作为文字显示",()=>{
  const run=example("dual");
  const raw='<script>alert("demo")</script>';
  run.brief.text=raw;
  run.state.fields.product=raw;
  const state={run,head:3,result:{report:select(run,snapshot)},option:0,strategy:"cost"};
  const row=state.result.report.options[0].rows[0];
  const text=[view.feed(state),view.spec(state),view.partInfo({...row,source:raw,role:raw})];
  for(const html of text) {
    assert.doesNotMatch(html,/<script>/);
    assert.match(html,/&lt;script&gt;/);
  }
});
