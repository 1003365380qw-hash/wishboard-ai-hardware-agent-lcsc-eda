import test from "node:test";
import assert from "node:assert/strict";
import {lcscQuote} from "../src/parts/lcsc.ts";
import {select,defaults} from "../src/parts/select.ts";
import {example} from "../src/parts/command.ts";
import {summary} from "../src/parts/export.ts";
import {renderHtml} from "../src/parts/html.ts";
import {pricing,validateQuote} from "../src/parts/quote.ts";
import {costLine} from "../src/parts/cost.ts";
import {type Catalog} from "../src/parts/catalog.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};

const catalog:Catalog=snapshot;
const time=new Date("2026-12-18T17:00:00Z");
function detail(code:string, min=1000, price=10) {
  const record=catalog[code];
  return {stockStatus:"充足",brandVO:{brandName:record.brand},isGuidePrice:false,ignored:"私人备注",
    productRecord:{productCode:code,productModel:record.mpn,encapsulationModel:record.package,
      productUnit:"个",theRatio:1,minBuyNumber:1,isShowPrice:true,
      productPriceList:[{startPurchasedNumber:min,endPurchasedNumber:-1,productPrice:price}]}};
}
const batch=(items:unknown[],missing:string[]=[],failed:string[]=[])=>({ok:true,code:200,
  result:{items,missingProductCodes:missing,failedProductCodes:failed}});

test("商城批量响应按料号关联，单档价不能用于较小采购量，库存状态没有隐含件数",()=>{
  const codes=Object.keys(snapshot);
  const rows=codes.map(code=>detail(code,code==="C32908"?100:1000,code==="C32908"?3.50:10));
  const usb=rows.find(i=>i.productRecord.productCode==="C7507407")!;
  usb.stockStatus="有货";
  const result=lcscQuote(codes,[batch(rows.slice(0,10).reverse()),batch(rows.slice(10))],catalog,time);
  const {quote}=result;
  assert.equal(quote.quotedAt,"2026-12-19");
  assert.equal(quote.strict,true);
  assert.equal(result.warnings.length,0);
  assert.equal(Object.keys(quote.items).length,18);
  assert.doesNotMatch(JSON.stringify(result),/私人备注|productRecord/);
  const saved=validateQuote(JSON.parse(JSON.stringify(quote)),catalog);
  const report=select(example("dual"),catalog,{...defaults,quote:saved});
  const first=report.options[0], sensor=first.rows[0];
  assert.equal(first.usb,"C7507408");
  assert.equal(first.mcu,"C32908");
  assert.equal(sensor.buy,200);
  assert.equal(sensor.offer.moq,1);
  assert.equal(sensor.unit,null);
  assert.equal(sensor.stock,"unknown");
  assert.equal(sensor.part.stock,null);
  assert.equal(sensor.part.reference,null);
  assert.equal(costLine(sensor.offer,2,500,0).unit,"10");
  assert.equal(first.totalMicros,null);
  assert.equal(first.subtotalMicros,350000000);
  assert.equal(first.unpricedCapMicros,4650000000);
  assert.equal(first.marginMicros,null);
  assert.match(summary(report),/剩余 13 种物料.*4650\.00/);
  assert.match(renderHtml(report),/剩余 13 种料.*4650\.00/);
  const run=example("dual");
  run.state.fields.budgetCny=3;
  const low=select(run,catalog,{...defaults,quote:saved});
  const f030=low.options.find(o=>o.mcu==="C32908")!;
  assert.equal(f030.unpricedCapMicros,0);
  assert.match(f030.issues.join(),/将超预算/);
});

test("倍数与数量档分别核算，缺货、漏项和失败不沿用快照，闭区间不越界",()=>{
  const a=detail("C23162",200,0.015);
  a.stockStatus="无货";
  a.productRecord.theRatio=100;
  a.productRecord.productPriceList[0].endPurchasedNumber=299;
  const codes=["C23162","C80862","C32908"];
  const {quote,warnings}=lcscQuote(codes,[batch([a],["C80862"],["C32908"])],catalog);
  const price=pricing(catalog.C23162,quote);
  assert.equal(price.offer.step,100);
  assert.equal(price.offer.moq,100);
  assert.equal(price.offer.stock,0);
  assert.equal(costLine(price.offer,1,101,0).unit,"0.015");
  assert.equal(costLine(price.offer,1,201,0).unit,null);
  assert.equal(costLine(price.offer,1,1,0).stock,"short");
  assert.equal(warnings.length,2);
  for(const code of codes.slice(1)) {
    const row=pricing(catalog[code],quote);
    assert.equal(row.offer.reference,null);
    assert.equal(row.offer.stock,null);
  }
});

test("型号封装变更、隐藏价、指导价、非法单价均不能参与本批核算",()=>{
  const valid=detail("C32908",1);
  const invalid=detail("C80862",1);
  for(const changes of [{productModel:"型号变化"},{encapsulationModel:"封装变化"},{theRatio:0},
      {productUnit:"盒"},{currency:"USD"},{productId:123}]) {
    const broken={...invalid,productRecord:{...invalid.productRecord,...changes}};
    const result=lcscQuote(["C32908","C80862"],[batch([valid,broken])],catalog);
    assert.equal(result.quote.items.C80862,undefined);
    assert.equal(result.warnings.length,1);
  }
  for(const bad of [{...valid,isGuidePrice:true},detail("C32908",1,0),
      {...valid,productRecord:{...valid.productRecord,isShowPrice:false}}]) {
    const result=lcscQuote(["C32908"],[batch([bad])],catalog);
    assert.deepEqual(result.quote.items.C32908.tiers,[]);
  }
});

test("畸形业务响应或错误批次不会静默生成采购报价或泄漏服务端原文",()=>{
  for(const b of [batch([]),batch([detail("C80862")]),batch([detail("C32908"),detail("C32908")]),
    {ok:false,code:403,msg:"私人备注"},{ok:true,code:200,result:null}]) {
    assert.throws(()=>lcscQuote(["C32908"],[b],catalog),e=>e instanceof Error && !e.message.includes("私人备注"));
  }
  assert.throws(()=>lcscQuote(["C32908"],[],catalog),/批次/);
});
