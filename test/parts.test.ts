import test from "node:test";
import assert from "node:assert/strict";
import {example} from "../src/parts/command.ts";
import {analyze} from "../src/wish/analyze.ts";
import {select,defaults} from "../src/parts/select.ts";
import {validateQuote} from "../src/parts/quote.ts";
import {renderHtml} from "../src/parts/html.ts";
import {bill,summary} from "../src/parts/export.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};

test("实测需求的单/双测点成本可复算，预留灯具和去耦，位号唯一",()=>{
  const base=select(example("single"),snapshot).options[0];
  const run=example("dual");
  const original=structuredClone(run);
  const dual=select(run,snapshot);
  const o=dual.options[0];
  assert.equal(base.totalMicros,2214010000);
  assert.equal(o.totalMicros,3975790000);
  assert.equal(o.marginMicros,1024210000);
  assert.equal(o.basis,"reference");
  assert.equal(o.usb,"C7507408");
  assert.deepEqual(o.rows.find(r=>r.part.code==="C80862")?.refs,["U1","U2"]);
  assert.equal(o.rows.find(r=>r.part.code==="C14663")?.buy,400);
  assert.equal(o.rows.find(r=>r.part.code==="C2286")?.buy,100);
  assert.ok(dual.options.some(v=>v.short.includes("C7507407")));
  for(const c of dual.options) {
    assert.equal(c.sensor,"C80862");
    const refs=c.rows.flatMap(r=>r.refs);
    assert.equal(new Set(refs).size,refs.length);
    assert.equal(new Set(c.rows.map(r=>r.part.code)).size,c.rows.length);
  }
  assert.deepEqual(run,original);
});

test("自由选型按偏好排序，精度和容量硬条件先于价格，缺货不静默替换",()=>{
  const run=example("auto");
  const cheap=select(run,snapshot);
  assert.equal(cheap.options.length,12);
  assert.equal(cheap.options[0].sensor,"C77361");
  assert.equal(select(run,snapshot,{...defaults,strategy:"accuracy"}).options[0].sensor,"C90161");
  assert.equal(select(run,snapshot,{...defaults,strategy:"memory"}).options[0].mcu,"C724040");
  const next={...analyze(run.state,"濕度精度 ±1.5%RH，Flash 至少 32KB"),unlocked:[]};
  assert.equal(next.state.fields.function,"温湿度监测");
  assert.equal(next.state.fields.rhErrorPct,1.5);
  assert.equal(next.state.fields.minFlashKB,32);
  const chosen=select(next,snapshot);
  assert.equal(chosen.options.length,2);
  for(const o of chosen.options) {
    assert.equal(o.sensor,"C90161");
    assert.equal(o.mcu,"C724040");
  }
  next.state.fields.batch=100;
  const short=select(next,snapshot);
  assert.ok(short.options.every(o=>o.short.includes("C90161")));
  assert.throws(()=>select({...analyze(example("single").state,"濕度精度 ±1.5%RH"),unlocked:[]},snapshot),/传感器/);
  assert.equal(analyze(run.state,"湿度达到 65%RH 提醒").state.fields.rhErrorPct,undefined);
});

test("拒绝未核对的需求，不擅改 MCU、总线、供电、传感器和输出",()=>{
  for(const fields of [{mcu:"ESP32"},{voltageV:12},{sensor:"DHT11"},{bus:"I2C2"},{points:3},{outputs:"OLED"}]) {
    const run=example("dual");
    Object.assign(run.state.fields,fields);
    assert.throws(()=>select(run,snapshot));
  }
  const partial={...analyze(example("auto").state,"预算 50 美元"),unlocked:[]};
  assert.throws(()=>select(partial,snapshot));
  const low=example("dual");
  low.state.fields.budgetCny=10;
  assert.match(summary(select(low,snapshot)),/超预算/);
});

test("导入阶梯价覆盖展示价，用备料后采购量选档并判断库存，缺档不降级",()=>{
  const run=example("dual");
  const q=validateQuote({currency:"CNY",source:"仅测试",quotedAt:"2026-12-18",items:{
    C80862:{mpn:snapshot.C80862.mpn,moq:1,step:10,stock:205,tiers:[{min:1,price:"20"},{min:210,price:"16"}]},
  }},snapshot);
  const cfg={...defaults,quote:q,sparePct:2};
  const first=select(run,snapshot,cfg).options[0];
  const row=first.rows[0];
  assert.equal(row.buy,210);
  assert.equal(row.unit,"16");
  assert.equal(row.totalMicros,3360000000);
  assert.equal(row.stock,"short");
  assert.equal(first.basis,"reference");
  assert.deepEqual(first.short,["C80862"]);
  q.items.C80862.tiers=[];
  const missing=select(run,snapshot,cfg).options[0];
  assert.equal(missing.totalMicros,null);
  assert.equal(missing.marginMicros,null);
  assert.deepEqual(missing.missing,["C80862"]);
  assert.ok(missing.subtotalMicros>0);
});

test("严格核价时仅完整的阶梯行参与合计，零覆盖留空",()=>{
  const run=example("dual");
  const cfg={...defaults,strict:true};
  const report=select(run,snapshot,cfg);
  assert.equal(report.options[0].totalMicros,null);
  assert.doesNotMatch(summary(report),/0\.00 元/);
  assert.doesNotMatch(renderHtml(report),/¥0\.0000/);
  const items=Object.fromEntries(report.options[0].rows.map(r=>[r.part.code,
    {mpn:r.part.mpn,moq:1,step:1,stock:10000,tiers:[{min:1,price:"1"}]}]));
  const quote=validateQuote({currency:"CNY",source:"测试报价",quotedAt:"2026-12-18",items},snapshot);
  const priced=select(run,snapshot,{...cfg,quote}).options[0];
  assert.equal(priced.basis,"tier");
  assert.equal(priced.totalMicros,priced.rows.reduce((sum,r)=>sum+r.buy,0)*1000000);
});

test("HTML 方案与 BOM 行一一匹配，用户输入不改变页面和 CSV 结构",()=>{
  const report=select(example("auto"),snapshot);
  report.project="<script>alert(1)</script>";
  const first=report.options[0];
  first.rows[0].source="=1+1";
  const html=renderHtml(report);
  assert.doesNotMatch(html,/<script>alert/);
  assert.match(html,/&lt;script&gt;/);
  const rows=[...html.matchAll(/<tr data-options="([\d ]+)"/g)];
  report.options.forEach((c,i)=>assert.equal(rows.filter(r=>r[1].split(" ").includes(String(i))).length,c.rows.length));
  assert.equal(bill(first).split("\r\n").length,first.rows.length+2);
  assert.ok(bill(first).includes('"\'=1+1"'));
});
