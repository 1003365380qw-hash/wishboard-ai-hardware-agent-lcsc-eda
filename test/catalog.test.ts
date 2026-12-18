import test from "node:test";
import assert from "node:assert/strict";
import {ids,itemUrl,parseProduct,refresh} from "../src/parts/catalog.ts";
import stock from "../src/parts/snapshot.json" with {type:"json"};
import {validateQuote} from "../src/parts/quote.ts";

const sensor=stock.C80862;
function html(currency="CNY", price=17.58, code="C80862") {
  const data={props:{pageProps:{webData:{
    productRecord:{productCode:code,productId:"82012",productModel:sensor.mpn,
      encapsulationModel:sensor.package,minBuyNumber:1},
    brandVO:{brandName:sensor.brand},pdfFileDetailVO:{fileUrl:"https://example.org/fake.pdf"},
    paramList:[{parameterName:"接口类型",parameterDetailValue:"I2C"}],
  }}}};
  const json={"@graph":[{"@type":"Product",sku:code,mpn:sensor.mpn,
    offers:{priceCurrency:currency,price,inventoryLevel:{value:0}}}]};
  return '<script type="application/ld+json">'+JSON.stringify(json)+'</script>'+
    '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify(data)+'</script>';
}

test("商城快照每个商品都可追溯，有不同的 C 编号与商品页编号",()=>{
  assert.deepEqual(Object.keys(stock),Object.keys(ids));
  for(const [code,item] of Object.entries(stock)) {
    assert.equal(item.code,code);
    assert.equal(item.url,itemUrl(code));
    assert.ok(item.mpn && item.brand && item.package);
    assert.ok(Number.isFinite(Date.parse(item.fetchedAt)));
  }
  assert.throws(()=>itemUrl("https://example.org"));
});

test("页面必须料号相符，展示价不接受外币或零元，零库存保留",()=>{
  const read=(s:string)=>parseProduct(s,"C80862","2026-12-18T00:00:00Z");
  const p=read(html());
  assert.equal(p.reference,"17.58");
  assert.equal(p.specs["接口类型"],"I2C");
  assert.equal(p.stock,0);
  assert.equal(p.datasheet,null);
  assert.equal(read(html("USD")).reference,null);
  assert.equal(read(html("CNY",0)).reference,null);
  assert.throws(()=>read(html("CNY",1,"C77361")),/编号/);
  assert.throws(()=>read("<html>未返回商品</html>"),/公开商品/);
});

test("刷新去重，部分失败或规格变化时不把旧价格和库存充作新数据",async()=>{
  const calls:string[]=[];
  const r=await refresh(["C80862","C80862","C77361"],stock,async url=>{
    calls.push(String(url));
    return String(url)===sensor.url?new Response(html("CNY",19.4)):new Response(null,{status:503});
  });
  assert.deepEqual(calls,[sensor.url,stock.C77361.url]);
  assert.equal(r.catalog.C80862.reference,"19.4");
  assert.equal(r.catalog.C77361.reference,null);
  assert.equal(r.catalog.C77361.stock,null);
  assert.equal(r.errors.length,1);
  assert.equal(stock.C77361.reference,"10.14");
  const mismatch=await refresh(["C80862"],stock,async()=>new Response(html().replace(sensor.package,"OTHER")));
  assert.equal(mismatch.catalog.C80862.reference,null);
  assert.match(mismatch.errors[0],/封装/);
});

test("导入报价校验币种、料号与厂家型号、来源和日期以及单价",()=>{
  const row={mpn:sensor.mpn,moq:1,step:1,stock:0,tiers:[{min:1,price:"20.0001"}]};
  const q={currency:"CNY",source:"测试报价",quotedAt:"2026-12-18",items:{C80862:row}};
  assert.deepEqual(validateQuote(q,stock),q);
  for(const diff of [{currency:"USD"},{source:""},{quotedAt:"2026-02-30"},{items:{C777:row}},
    {items:{C80862:{...row,mpn:"不匹配"}}},{items:{C80862:{...row,tiers:[{min:1,price:0}]}}}])
    assert.throws(()=>validateQuote({...q,...diff},stock));
});
