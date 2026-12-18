import test from "node:test";
import assert from "node:assert/strict";
import {reviewSheet,readReview} from "../src/parts/review.ts";
import {select,defaults} from "../src/parts/select.ts";
import {example} from "../src/parts/command.ts";
import {attachDeltas} from "../src/parts/delta.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};

const setup=()=>{
  const current=select(example("dual"),snapshot);
  const previous=select(example("single"),snapshot);
  const csv=reviewSheet(current,previous);
  return {current,previous,csv};
};

test("采购复核按料号、采购量去重，展示价不预填。补价后按确切件数重算当前和上版",()=>{
  const {current,previous,csv}=setup();
  const lines=csv.trimEnd().split("\r\n");
  assert.match(lines[1],/^"C80862","SHT31-DIS-B2.5kS","200","",""/);
  assert.equal(lines.filter(l=>l.includes('"C80862"')).length,2);
  const keys=new Set([...current.options,...previous.options].flatMap(c=>c.rows.map(r=>r.part.code+"-"+r.buy)));
  assert.equal(lines.length,keys.size+1);
  const filled=csv.replace(/^("C\d+","[^"]+","\d+"),"",""/gm,'$1,"0.12","800"');
  const quote=readReview(filled,snapshot);
  const settings={...defaults,quote};
  assert.equal(quote.strict,true);
  assert.equal(quote.items.C80862.stepEstimated,true);
  assert.deepEqual(quote.items.C80862.tiers,[{min:200,max:200,price:"0.12"},{min:100,max:100,price:"0.12"}]);
  const after=select(example("dual"),snapshot,settings);
  const before=select(example("single"),snapshot,settings);
  const saved=readReview(reviewSheet(after,before),snapshot);
  assert.equal(saved.items.C80862.stock,800);
  assert.deepEqual(saved.items.C80862.tiers,quote.items.C80862.tiers);
  attachDeltas(after,before);
  const top=after.options[0];
  assert.deepEqual(top.issues,[]);
  assert.equal(top.totalMicros,top.rows.reduce((a,b)=>a+b.buy*120000,0));
  assert.equal(top.delta?.changeMicros,48000000);
  const extra=select(example("dual"),snapshot,{...settings,sparePct:1});
  assert.equal(extra.options[0].totalMicros,null);
  assert.equal(extra.options[0].rows[0].unit,null);
});

test("同料号一个库存数可覆盖多个用量。冲突、重复、型号变化、零价和损坏的表格被拒绝",()=>{
  const {csv}=setup();
  const single=csv.replace('"200","",""','"200","13.00","105"');
  const item=readReview(single,snapshot).items.C80862;
  assert.equal(item.stock,105);
  assert.throws(()=>readReview(single.replace('"100","","","1","1","上版","温湿度传感器"',
    '"100","","106","1","1","上版","温湿度传感器"'),snapshot),/可用库存/);
  assert.throws(()=>readReview(csv+csv.split("\r\n")[1],snapshot),/重复/);
  assert.throws(()=>readReview(csv.replace("SHT31-DIS-B2.5kS","x"),snapshot),/厂家型号/);
  assert.throws(()=>readReview(single.replace('"13.00"','"0"'),snapshot),/第 2 行.*缺价/);
  assert.throws(()=>readReview(single.replace('"13.00"','"=10+3"'),snapshot),/单价/);
  assert.throws(()=>readReview(csv.replace("立创编号","料号"),snapshot),/表头/);
  assert.throws(()=>readReview(csv.replace('"C80862"','"C80862'),snapshot),/引号/);
  assert.throws(()=>readReview(csv.replace('"200","","","1","1"','"200","","","1","3"'),snapshot),/步长/);
});

test("原始库存标注和明确缺货不因复核留空丢失，手填件数可替代标注",()=>{
  const {current}=setup();
  const row=current.options[0].rows[0];
  row.offer.stockStatus="out_of_stock";
  row.offer.stock=0;
  row.source='报价表 "A", 第一次';
  const sheet=reviewSheet(current);
  const unchanged=readReview(sheet,snapshot);
  assert.equal(unchanged.items.C80862.stock,0);
  assert.equal(unchanged.items.C80862.stockStatus,"out_of_stock");
  const edit=sheet.replace('"200","",""','200,19.99,312').replaceAll("\r\n","\n");
  const item=readReview(edit,snapshot).items.C80862;
  assert.equal(item.stock,312);
  assert.equal(item.stockStatus,undefined);
});
