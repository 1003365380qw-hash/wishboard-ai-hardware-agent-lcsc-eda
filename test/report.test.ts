import test from "node:test";
import assert from "node:assert/strict";
import {example} from "../src/parts/command.ts";
import type {Tier} from "../src/parts/cost.ts";
import {bill,compare} from "../src/parts/csv.ts";
import {renderHtml} from "../src/parts/html.ts";
import {validateQuote} from "../src/parts/quote.ts";
import {select,defaults} from "../src/parts/select.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};

function reportFor(tiers:Tier[],source="供应商测试报价") {
  const quote=validateQuote({currency:"CNY",source,quotedAt:"2026-12-15",items:{
    C80862:{mpn:snapshot.C80862.mpn,moq:1,step:10,stepEstimated:true,stock:null,stockStatus:"sufficient",tiers},
  }},snapshot);
  const report=select(example("dual"),snapshot,{...defaults,sparePct:2,quote});
  report.options.length=1;
  return report;
}

test("采购量落在上限时显示闭区间和全部原价，供应商标注不充当库存数",()=>{
  const report=reportFor([{min:1000,max:1500,price:"1.25"},{min:100,max:210,price:"1.500100"},{min:1,price:"2.5000"}]);
  const original=structuredClone(report);
  const html=renderHtml(report);
  assert.match(html,/阶梯价 · 100–210 件/);
  assert.match(html,/1–99 件.*¥2\.5000.*100–210 件.*¥1\.500100.*1000–1500 件.*¥1\.25/);
  assert.match(html,/步长 10（估算）/);
  assert.match(html,/数量待核\s*<small>供应商标注充足/);
  assert.match(html,/供应商测试报价<br>2026-12-15/);
  assert.doesNotMatch(html,/导入阶梯价/);
  const sensor=bill(report.options[0]).split("\r\n")[1];
  assert.ok(sensor.includes('"","数量待核","数量阶梯价","100","1.500100","315.021000"'));
  assert.ok(sensor.includes('"充足","是","100–210 件","1–99 件 ¥2.5000 | 100–210 件 ¥1.500100 | 1000–1500 件 ¥1.25"'));
  const output=compare(report);
  assert.ok(output.includes('"阶梯价行数","参考价行数","缺价行数"'));
  assert.ok(output.includes('"1","13","0","0","1"'));
  assert.ok(output.includes("供应商测试报价 · 2026-12-15"));
  assert.deepEqual(report,original);
});

test("按板数重算采购步长与用量，未到首档或超过最高档时不外推价格",()=>{
  const report=reportFor([{min:1000,max:1500,price:"1.25"},{min:30,max:210,price:"2.5"}]);
  const html=renderHtml(report);
  assert.match(html,/10<\/td><td>30 件 × ¥2\.5/);
  assert.match(html,/100（本批）<\/td><td>210 件 × ¥2\.5/);
  assert.match(html,/2,040 件 × 待询价<\/td>\s*<td>0 \/ 13 \/ 1<\/td><td>—<\/td>\s*<td><b>—/);
  const partial=reportFor([{min:1000,price:"1.25"}]);
  assert.match(renderHtml(partial),/本次报价从 1000 件起/);
  assert.ok(bill(partial.options[0]).includes('"采购量未覆盖","≥ 1000 件 ¥1.25"'));
  assert.ok(compare(partial).includes('"","","50",""'));
});

test("异常来源文本被转义，试算批量金额溢出不影响本批报价",()=>{
  const report=reportFor([{min:1,price:"1"},{min:1000,price:"9007199254.740991"}],"\u200b=1+1</small><script>");
  const html=renderHtml(report);
  assert.match(html,/超出安全核算范围/);
  assert.match(html,/210 件 × ¥1/);
  assert.match(html,/&lt;\/small&gt;&lt;script&gt;/);
  assert.ok(bill(report.options[0]).includes('"\' =1+1</small><script>"'));
  assert.ok(compare(report).includes('"\' =1+1</small><script> · 2026-12-15'));
});
