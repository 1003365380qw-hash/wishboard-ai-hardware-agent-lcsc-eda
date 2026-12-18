import assert from "node:assert/strict";
import test from "node:test";
import {costLine, tierRanges, type Offer} from "../src/parts/cost.ts";
import {pricing, validateQuote} from "../src/parts/quote.ts";
import catalog from "../src/parts/snapshot.json" with {type:"json"};

const sensor=catalog.C80862;
const row={mpn:sensor.mpn,moq:1,step:1,stock:null,tiers:[{min:10,max:19,price:"2"}]};
const quote={currency:"CNY",source:"离线报价测试",quotedAt:"2026-12-18",items:{C80862:row}};
function readRow(fields:object) {
  return validateQuote({...quote,items:{C80862:{...row,...fields}}},catalog);
}

test("上下限均含端点，未填上限时延伸到下档之前，排序不修改原报价",()=>{
  const offer:Offer={moq:1,step:1,stock:null,reference:null,tiers:[
    {min:30,price:"1"},{min:20,max:20,price:"2"},{min:5,price:"3"},
  ]};
  const original=structuredClone(offer);
  assert.deepEqual(tierRanges(offer.tiers),[
    {min:5,max:19,price:"3"},{min:20,max:20,price:"2"},{min:30,price:"1"},
  ]);
  const unit=(qty:number)=>costLine(offer,1,qty,0).unit;
  assert.deepEqual([4,5,19,20,21,29,30,500].map(unit),[null,"3","3","2",null,null,"1","1"]);
  assert.deepEqual(offer,original);
});

test("按实购量核价，落入空档或超过末档时不回退到参考价",()=>{
  const offer:Offer={moq:1,step:5,stock:100,reference:"0.9",tiers:[
    {min:5,max:10,price:"2"},{min:20,max:25,price:"1"},
  ]};
  assert.equal(costLine(offer,1,9,0).totalMicros,20000000);
  assert.equal(costLine(offer,1,16,0).tierMin,20);
  assert.equal(costLine(offer,1,25,0).totalMicros,25000000);
  for(const qty of [10,25]) {
    const line=costLine(offer,1,qty,1);
    assert.equal(line.buy,qty+5);
    assert.equal(line.basis,"missing");
    assert.equal(line.tierMin,null);
    assert.equal(line.unit,null);
    assert.equal(line.totalMicros,null);
  }
});

test("未选中的数量档也须校验上限、重复与重叠",()=>{
  for(const max of [null,0,9,10.1,"20",NaN,Infinity,2**53])
    assert.throws(()=>readRow({tiers:[{min:10,max,price:"1"}]}),/上限/);
  for(const min of [11,19])
    assert.throws(()=>readRow({tiers:[{min,price:"1"},...row.tiers]}),/重叠/);
  assert.throws(()=>readRow({tiers:[...row.tiers,{min:10,price:"1"}]}),/重复/);
});

test("旧报价行保留原字段，未到首档或超出末档均不借用商城价",()=>{
  const q=validateQuote(quote,catalog);
  const {offer}=pricing(sensor,q);
  assert.deepEqual(offer,{moq:1,step:1,stock:null,tiers:row.tiers,reference:null});
  assert.equal(costLine(offer,1,9,0).unit,null);
  assert.equal(costLine(offer,1,19,0).unit,"2");
  assert.equal(costLine(offer,1,20,0).unit,null);
});

test("供货描述不推算库存件数，明确无货按零库存处理，保留步长估算标记",()=>{
  for(const stockStatus of ["in_stock","sufficient","unknown","out_of_stock"]) {
    const stock=stockStatus==="out_of_stock"?0:null;
    const stepEstimated=stock===null;
    const {offer}=pricing(sensor,readRow({stockStatus,stock,stepEstimated}));
    assert.equal(offer.stockStatus,stockStatus);
    assert.equal(offer.stock,stock);
    assert.equal(offer.stepEstimated,stepEstimated);
    assert.equal(costLine(offer,1,10,0).stock,stock===0?"short":"unknown");
  }
});

test("严格回放缺失料号时价格和库存均留空，普通报价保留公开页估算",()=>{
  const part=catalog.C77361;
  const strict=validateQuote({...quote,strict:true},catalog);
  const {offer,source,at}=pricing(part,strict);
  assert.equal(source,quote.source);
  assert.equal(at,quote.quotedAt);
  assert.equal(offer.reference,null);
  assert.equal(offer.stock,null);
  assert.equal(offer.stockStatus,"unknown");
  assert.equal(offer.stepEstimated,true);
  assert.equal(costLine(offer,1,1,0).basis,"missing");
  const fallback=pricing(part,validateQuote({...quote,strict:false},catalog));
  assert.deepEqual(fallback,pricing(part));
  assert.equal(fallback.offer.stepEstimated,true);
  assert.equal(fallback.offer.reference,part.reference);
  assert.equal(fallback.offer.stock,part.stock);
});

test("可选字段须有合法值，额外字段和库存冲突均拒绝",()=>{
  for(const fields of [{strict:"true"},{strict:null},{other:true}])
    assert.throws(()=>validateQuote({...quote,...fields},catalog));
  for(const fields of [
    {stepEstimated:1},{stockStatus:"available"},{stockStatus:null},{stockStatus:"out_of_stock"},
    {stockStatus:"out_of_stock",stock:1},{stockStatus:"sufficient",stock:100},
    {stockStatus:"in_stock",stock:0},{stockStatus:"unknown",stock:2},
    {reference:"1"},{tiers:[{min:1,price:"1",upper:2}]},
  ]) assert.throws(()=>readRow(fields));
});
