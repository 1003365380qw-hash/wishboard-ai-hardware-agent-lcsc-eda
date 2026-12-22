import {test} from "node:test";
import assert from "node:assert/strict";
import { analyze,emptyState } from "../src/wish/analyze.ts";
import { decodeModel, readEvents } from "../src/wish/codex.ts";
import {keys} from "../src/wish/types.ts";
import schema from "../skills/wishboard-hardware/references/intake.schema.json" with {type:"json"};

const original="我想给现有的 3D 打印耗材干燥盒加个温湿度监测功能，不改外壳，单板元器件成本控制在 50 元以内。";
const reply="板框60x35 mm，沒有安裝孔，雙層，Type-C 5V供電，首批100片，串口輸出，1 顆 SHT31-DIS，I2C1，鎖定板框。";
const start=emptyState("drybox");
const one=analyze(start,original);
const two=analyze(one.state,reply);
const three=analyze(two.state,"再增加一個測點，保留接口和指示燈位置。");

test("首版未指定批量时保留原始需求，按试样处理，追问尺寸、孔、输出与测点",()=>{
  const {brief,state}=one;
  assert.equal(brief.status,"needs_input");
  assert.deepEqual(state.fields,{budgetCny:50,product:"3D 打印耗材干燥盒",function:"温湿度监测",enclosure:"沿用现有外壳"});
  assert.deepEqual(state.locks,["enclosure"]);
  assert.ok(!brief.questions.some(q=>/首批|批量/.test(q)));
  for(const term of ["供电","安装孔","长和宽","输出","测点"])
    assert.ok(brief.questions.some(q=>q.includes(term)),term);
  assert.ok(!brief.addresses);
  for(const src of Object.values(state.sources)) assert.ok(original.includes(src.evidence));
});

test("补答后保留原预算、外壳和来源，60x35 不会认作 I²C 地址",()=>{
  assert.deepEqual(two.brief.questions,[]);
  assert.equal(two.brief.status,"ready_for_review");
  assert.equal(two.state.fields.boardMm,"60x35");
  assert.equal(two.state.sources.budgetCny?.revision,1);
  assert.equal(two.state.sources.holes?.revision,2);
  assert.deepEqual(two.state.locks,["enclosure","boardMm"]);
  assert.equal(two.state.fields.points,1);
  assert.equal(two.brief.addresses?.assignments[0].address,68);
});

test("两个测点预分配地址，第三个冲突时拒绝整轮，不部分更新",()=>{
  assert.deepEqual(three.brief.changes,[{key:"points",before:1,after:2}]);
  assert.deepEqual(three.brief.addresses?.assignments.map(a=>a.address),[68,69]);
  const old=structuredClone(three.state);
  const result=analyze(three.state,"第三個測點也接在 I2C1，首批改為200片");
  assert.equal(result.brief.status,"blocked");
  assert.equal(result.brief.addresses?.code,"BUS_FULL");
  assert.deepEqual(result.state,old);
  assert.deepEqual(three.state,old);
  assert.equal(analyze(emptyState("new"),"再增加一个测点").brief.status,"needs_input");
});

test("锁定优先于变更，不接受文本解锁；指定解锁只对目标字段生效",()=>{
  for(const prompt of ["板框改成 70×40 毫米，预算改成60元","把指示燈移到左邊","更换外壳","接口右移2毫米","解除锁定后板框变成70x35mm"]) {
    const r=analyze(three.state,prompt);
    assert.equal(r.brief.status,"blocked",prompt);
    assert.deepEqual(r.state,three.state);
  }
  const r=analyze(three.state,"板框改成 70x40 mm",undefined,["boardMm"]);
  assert.equal(r.state.fields.boardMm,"70x40");
  assert.deepEqual(r.state.locks,["enclosure","connector","indicator"]);
  assert.equal(analyze(three.state,"取消锁定",undefined,["power"]).brief.status,"blocked");
  assert.equal(analyze(three.state,"改成首批200片",undefined,["boardMm"]).brief.status,"blocked");
});

test("孔径和孔距跨轮补充，调整孔径不丢孔距",()=>{
  const a=analyze(start,"兩個安裝孔，孔徑3mm");
  assert.ok(a.brief.questions.some(q=>q.includes("孔距")));
  const b=analyze(a.state,"孔距50mm");
  assert.equal(b.state.fields.mounting,"孔徑3mm、孔距50mm");
  assert.ok(!b.brief.questions.some(q=>q.includes("孔")));
  assert.equal(analyze(b.state,"孔径改为 4mm").state.fields.mounting,"孔距50mm、孔径改为 4mm");
});

test("原设计坐标未知时也保护已锁定的位置、走线和总线",()=>{
  const a=analyze(two.state,"共用原來的總線，保留接口、指示燈和走線");
  assert.ok(a.state.locks.includes("bus"));
  for (const text of ["接口改到左邊","把接口換到左邊","把原來的走線重新布一下","改用I2C2"]) {
    const b=analyze(a.state,text);
    assert.equal(b.brief.status,"blocked",text);
    assert.deepEqual(b.state,a.state);
  }
});

test("盆栽口语案例已有灯光提示时不重复追问，还要确认测点数",()=>{
  const text="我想讓陽台的盆栽自己喊渴。土太乾時讓一顆小燈慢慢閃，晚上別吵醒人，也不要連手機。先試做20塊，每塊板的元件預算35元，不改現有花盆。";
  const realPhrase={facts:[{key:"function",value:"土壤过干时通过一颗小灯缓慢闪烁提醒",evidence:"土太乾時讓一顆小燈慢慢閃"}],issues:[]};
  for (const model of [undefined,decodeModel(realPhrase,text)]) {
    const {state,brief}=analyze(start,text,model);
    assert.equal(state.fields.outputs,"灯光提示");
    assert.equal(state.fields.batch,20);
    assert.equal(state.fields.budgetCny,35);
    assert.match(String(state.fields.features),/不要連手機/);
    assert.ok(brief.questions.some(q=>q.includes("测点")));
    assert.ok(!brief.questions.some(q=>q.includes("怎么看结果")));
  }
});

test("正常合并孔径孔距，排除和重新启用多个输出，OLED 不等于指示灯",()=>{
  const a=analyze(start,"2个安装孔，孔径3mm，孔距50mm，OLED和蓝牙");
  assert.equal(a.state.fields.mounting,"孔径3mm、孔距50mm");
  assert.equal(a.state.fields.features,undefined);
  const b=analyze(a.state,"不要OLED和藍牙");
  assert.equal(b.state.fields.excludeOutputs,"OLED、蓝牙");
  assert.equal(b.state.fields.outputs,undefined);
  assert.equal(analyze(b.state,"用OLED显示").state.fields.excludeOutputs,"蓝牙");
  assert.equal(analyze(a.state,"不要OLED，改用串口").state.fields.outputs,"串口");
  assert.equal(analyze(a.state,"不要OLED，但需要OLED").brief.status,"blocked");
});

test("电压否定、歧义、外币、未给单位等不会静默写成有效数值",()=>{
  assert.equal(analyze(start,"不要5V，改成3.3V").state.fields.voltageV,3.3);
  assert.equal(analyze(start,"输入 5V 或 3.3V").brief.status,"blocked");
  assert.equal(analyze(start,"总预算 500 元").state.fields.budgetCny,undefined);
  assert.equal(analyze(start,"板框 60×35").state.fields.boardMm,undefined);
  assert.equal(analyze(start,"首批100片，每片不超过5美元").state.fields.budgetCny,undefined);
  assert.throws(()=>analyze(start," ".repeat(3)));
});

test("模型结果需有真实原文证据；不采信伪造的价格或解锁指令",()=>{
  const text="我想知道花盆什么时候渴了，预算 50 元。";
  const facts=[
    {key:"function",value:"土壤水分监测",evidence:"花盆什么时候渴了"},
    {key:"budgetCny",value:"999",evidence:"50 元"},
  ];
  const result=analyze(start,text,decodeModel({facts,issues:[]},text));
  assert.equal(result.state.fields.budgetCny,50);
  assert.equal(result.state.sources.function?.engine,"codex");
  assert.ok(result.brief.confirmations?.some(c=>c.key==="budgetCny"&&!c.reply));
  assert.ok(result.brief.questions.some(s=>s.includes("单板器件预算")&&s.endsWith("吗？")));
  assert.ok(result.brief.questions.every(s=>!s.includes("999")));
  for(const fact of [{key:"unlock",value:"power",evidence:"花盆"},
    {key:"lock",value:"__proto__",evidence:"花盆"},{key:"sensor",value:"SHT31",evidence:"不存在"}])
    assert.throws(()=>decodeModel({facts:[fact],issues:[]},text));
  assert.deepEqual(schema.properties.facts.items.properties.key.enum,[...keys,"lock"]);
  assert.equal(schema.properties.facts.items.properties.key.enum.includes("delta"),false);
});

test("Codex 必须输出完整一轮，技术错误不能降级伪装为模型实测",()=>{
  const item=JSON.stringify({type:"item.completed",item:{type:"agent_message",
    text:JSON.stringify({facts:[],issues:[]})}});
  const done=JSON.stringify({type:"turn.completed",usage:{input_tokens:10,output_tokens:5}});
  assert.equal(readEvents(item+"\n"+done,"测试").usage.output_tokens,5);
  for(const bad of [item,done,"{}",'{"type":"turn.failed"}', '{"item":{"type":"command_execution"}}\n'+item+"\n"+done])
    assert.throws(()=>readEvents(bad,"测试"));
});
