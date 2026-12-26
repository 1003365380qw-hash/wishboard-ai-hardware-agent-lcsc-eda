import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {loadSelection,saveSelection,selectionKey,selectionRecord} from "../src/web/saved-selection.ts";
import {example} from "../src/parts/command.ts";
import {concept} from "../src/wish/ideas.ts";
import {discover,discoveryInput,readSearch,compareNeed,retryInput,quotePicks} from "../src/parts/discovery.ts";
import {parseNeeds,reviewCodes,reviewByKey} from "../skills/wishboard-hardware/scripts/sourcing.ts";

function exampleRun(){
 const run=example("single");
 run.state.fields={product:"实验夹具",function:"独立偏振检测",outputs:"本地显示"};
 run.state.locks=[];
 run.state.sources={outputs:{revision:1,engine:"codex",evidence:"七段数码管"}};
 run.brief.plan=concept(run.state.fields,{shape:"wide",blocks:["display"],summary:"",question:""});
 run.brief.conflicts=[];
 return run;
}
const need={slot:"",label:"偏振探测",quantity:2,keywords:["偏振探测器"],match:["偏振"],reject:["配件"],review:"核对光谱响应"};
const display={...need,slot:"display",label:"读数",quantity:1,keywords:["数码管"],match:["数码管"]};
const part={productId:"888001",productCode:"C888001",productModel:"XYZ-9",productName:"偏振探测器",
 productType:"探测器",productGradePlateName:"Demo",encapsulationModel:"SMD",stockStatus:"充足"};
const result=(...parts:object[])=>({ok:true,code:200,result:{searchResult:{productRecordList:parts.map(productVO=>({productVO}))}}});
const details=(productId:string)=>[{code:200,ok:true,result:{items:[{productRecord:{...part,productId,productUnit:"个",theRatio:1,
 minBuyNumber:1,isShowPrice:true,productPriceList:[{startPurchasedNumber:1,endPurchasedNumber:-1,productPrice:"1.00"}]},
 brandVO:{brandName:"Demo"},stockStatus:"充足"}],missingProductCodes:[],failedProductCodes:[]}}];
const drivers={
 search:async(terms:string[])=>terms.map(t=>t.includes("偏振")?result(part):result()),
 devices:async(codes:string[])=>codes.map(key=>({key,supplierId:key,name:"XYZ-9",footprintName:"TEST-1",
    symbol:{pins:[{pinNumber:"1",pinName:"OUT"}]},footprint:{pads:[{padId:"1",padNumber:"1",x:0,y:0,width:2,height:1}]}})),
 details:async()=>details("888001")
};
const accept=async()=>({rows:[{key:"extra-1",codes:["C888001"],reason:"型号和用途符合"}]});
test("跨类别补件、用量与商城标识三方核对，不写原工程",async()=>{
 const run=exampleRun(),initial=JSON.stringify(run);
 assert.equal(discoveryInput(run).input.evidence.outputs,"七段数码管");
 const s=await discover(run,{needs:[display,need]},accept,drivers);
 assert.equal(JSON.stringify(run),initial);
 assert.equal(s.manufacturingReady,false);
 assert.deepEqual(s.rows.map(p=>p.source),["gap","search"]);
 assert.equal(s.rows[1].device?.pinout[0].name,"OUT");
 assert.equal(s.quote?.batch,1);
 assert.equal(s.quote?.items.C888001.need,2);
 assert.equal(s.quote?.rows.find(r=>r.batch===10)?.items.C888001.need,20);
 await assert.rejects(quotePicks(s.rows,1,async()=>details("888009")),/匹配的商城商品/);
 const {unresolved}=retryInput(run,s.rows);
 assert.deepEqual(unresolved,["display"]);
 const retry={...display,keywords:["七段显示器"],match:["偏振"],quantity:99};
 const fail=async():Promise<never>=>{throw Error("不应调用复核")};
 const t=await discover(run,{needs:[retry]},fail,{...drivers,search:async terms=>{
   assert.deepEqual(terms,["七段显示器"]);return [result(part)];
 }},undefined,s.rows);
 assert.match(t.rows[0].reason!,/数码管/);
 assert.equal(t.rows[0].quantity,1);
 assert.equal(t.rows[0].previous?.length,1);
 assert.deepEqual(t.rows[1],s.rows[1]);
 await assert.rejects(discover(run,{needs:[need]},fail,drivers,undefined,s.rows),/补选/);
});
test("模型不得增加未检索的 SKU、跳过库回读、重用已排除料号或改变锁定项",async()=>{
 const run=exampleRun();
 for(const invalid of [{slot:"ghost"},{keywords:["https://example.com"]},{quantity:0},{match:[]}]){
   assert.throws(()=>parseNeeds({needs:[{...need,...invalid}]},["display"]));
 }
 assert.throws(()=>reviewCodes({rows:[{key:"k",codes:["C999999"],reason:"猜测"}]},new Map([["k",["C888001"]]])));
 const raw={needs:[display,need]};
 const no=await discover(run,raw,async()=>({rows:[{key:"extra-1",codes:[],reason:"缺少光谱信息"}]}),drivers);
 assert.equal(no.rows[1].reason,"缺少光谱信息");assert.equal(no.quote,null);
 const bad=await discover(run,raw,accept,{...drivers,devices:async codes=>(await drivers.devices(codes)).map(d=>({...d,supplierId:"C123"}))});
 assert.equal(bad.quote,null);assert.match(bad.rows[1].reason!,/焊盘/);
 run.state.fields.excludeParts="C888001";
 const excluded=await discover(run,raw,accept,drivers);
 assert.ok(excluded.rows.every(m=>!m.device));
 run.state.fields.requireParts="C7507407";
 run.state.locks=["requireParts"];
 const locked=await discover(run,raw,accept,drivers);
 assert.ok(locked.notices.some(s=>s.includes("C7507407")));
});
test("商城有候选但 EDA 库未连接时明确阻止选型和报价",async()=>{
 const run=exampleRun();
 const result=await discover(run,{needs:[display,need]},accept,{...drivers,
   devices:async()=>{throw Error("CLI offline")}
 });
 assert.ok(result.notices.some(s=>s.includes("未能核对实际符号、引脚和封装")));
 assert.equal(result.quote,null);
 assert.ok(result.rows.every(row=>!row.device));
});
test("不把内置功能当作分立器件，不把 13 V 当作 3 V，允许系列后缀",()=>{
 const item=readSearch(result(part))![0];
 const match=(term:string)=>({...need,match:[term]});
 assert.match(compareNeed(match("续流二极管"),{...item,title:"内置续流二极管驱动器"}).reason,/内置/);
 assert.match(compareNeed(match("3V"),{...item,title:"13 V"}).reason,/证据/);
 assert.equal(compareNeed(match("MAX31855K"),{...item,mpn:"MAX31855KASA+T"}).reason,"");
 assert.match(compareNeed(match("Apple Watch"),{...item,title:"无线充电线圈"}).reason,/证据/);
 assert.match(compareNeed(need,{...item,stock:"无货"}).reason,/无货/);
 assert.deepEqual(readSearch(result({...part,productCode:"not-a-code"})),[]);
 assert.equal(compareNeed(match("母座"),{...item,specs:{"公母":"母"}}).reason,"");
 assert.match(compareNeed(match("母座"),{...item,specs:{"公母":"公"}}).reason,/证据/);
});
test("补选只能更换由模型自选的无货系列，保留用户型号和锁定主控",async()=>{
 const run=exampleRun();
 const raw={needs:[{...display,keywords:["ABC123"],match:["ABC123"]}]};
 const s=await discover(run,raw,accept,{...drivers,search:async()=>[result({...part,productModel:"ABC123A",stockStatus:"无货"})]});
 const reply=async()=>({rows:[{key:"display",codes:["C888001"],reason:"符合替代条件"}]});
 const retry={needs:[{...display,keywords:["偏振显示器"],match:["XYZ-9"]}]};
 const ok=await discover(run,retry,reply,drivers,undefined,s.rows);
 assert.equal(ok.rows[0].mpn,"XYZ-9");
 run.state.sources.outputs!.evidence="必须使用 ABC123";
 const wrong=await discover(run,retry,reply,drivers,undefined,s.rows);
 assert.match(wrong.rows[0].reason!,/ABC123/);
 run.state.locks=["mcu"];run.state.fields.mcu="TEST800";
 run.brief.plan=concept(run.state.fields,{shape:"wide",blocks:["mcu"],summary:"",question:""});
 const other=await discover(run,{needs:[{...need,slot:"mcu"}]},accept,drivers);
 assert.match(other.rows[0].reason!,/锁定型号 TEST800/);
});
test("库中缺失首选封装时复核第二候选，不合并失配料号",async()=>{
 const run=exampleRun();
 const reply=async(input:object)=>{
   const {candidates}=input as {candidates:{candidates:{code:string,pins:string[][]}[]}[]};
   assert.deepEqual(candidates[0].candidates.map(c=>c.code),["C888001"]);
   assert.deepEqual(candidates[0].candidates[0].pins,[["1","OUT"]]);
   return {rows:[{key:"display",codes:["C888001"],reason:"第二候选符合"}]};
 };
 const s=await discover(run,{needs:[{...need,slot:"display"}]},reply,{
   ...drivers,search:async()=>[result({...part,productCode:"C888009",productId:"888009"},part)],
   details:async(codes:string[])=>{
     const batches=details("888001"),other=details("888009")[0].result.items[0];
     other.productRecord.productCode="C888009";
     if(codes.includes("C888009"))batches[0].result.items.push(other);
     return batches;
   },
   devices:async codes=>drivers.devices(codes.filter(k=>k!=="C888009"))
 });
 assert.equal(s.rows[0].code,"C888001");
 assert.deepEqual(Object.keys(s.quote!.items),["C888001"]);
 assert.equal(s.notices.length,1);
});
test("按商品身份补充额定参数，模型只收到技术字段，不透传原始详情和价格",async()=>{
 const raw={needs:[{...need,slot:"display",match:["偏振","3A"]}]};
 const run=exampleRun();
 const response=details("888001");
 Object.assign(response[0].result.items[0],{paramList:[{parameterName:"额定电流",parameterValue:"3A"}]});
 const check=async(input:object)=>{
   const json=JSON.stringify(input);
   assert.match(json,/额定电流/);
   assert.doesNotMatch(json,/productPrice|paramList|priceList|productRecord/);
   return {rows:[{key:"display",codes:["C888001"],reason:"满足要求"}]};
 };
 const a=await discover(run,raw,check,{...drivers,details:async()=>response});
 assert.equal(a.rows[0].item?.specs["额定电流"],"3A");
 response[0].result.items[0].productRecord.productId="888009";
 const b=await discover(run,raw,check,{...drivers,details:async()=>response});
 assert.equal(b.rows[0].source,"gap");
 assert.match(b.rows[0].reason!,/身份/);
});
test("复核漏行、多行、重复和跨行串号分别隔离",()=>{
 const expected=new Map(["a","b","c","d"].map((key,i)=>[key,["C"+(i+1)]]));
 const notices:string[]=[];
 const picks=reviewByKey({rows:[["c","C3"],["d","C1"],["a","C1"],["c","C3"],["z","C2"]]
   .map(([key,code])=>({key,codes:[code],reason:"已核对"}))},expected,notices);
 assert.deepEqual(picks.get("a")!.codes,["C1"]);
 for(const k of ["b","c","d"])assert.deepEqual(picks.get(k)!.codes,[]);
 assert.equal(picks.has("z"),false);
 assert.equal(notices.length,2);
});
test("选型随版本恢复，拒绝篡改记录、旧要求及价格落盘",async t=>{
 const root=mkdtempSync(join(tmpdir(),"wishboard-selection-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const run=exampleRun(),key=selectionKey(run,"1.3");
 const result=await discover(run,{needs:[display,need]},accept,drivers);
 const record=selectionRecord(key,"example-model",result);
 saveSelection(key,record,root);
 const file=join(root,"selections",key+".json");
 assert.doesNotMatch(readFileSync(file,"utf8"),/quote|productPrice|subtotal|totalMicros/);
 assert.equal(loadSelection(key,root)?.id,record.id);
 assert.equal(loadSelection(selectionKey(run,"1.4"),root),undefined);
 run.state.fields.outputs="串口";
 assert.equal(loadSelection(selectionKey(run,"1.3"),root),undefined);
 record.rows[1].quantity=9;
 writeFileSync(file,JSON.stringify(record));
 assert.equal(loadSelection(key,root),undefined);
 assert.throws(()=>saveSelection(key,record,root),/选型记录/);
});
test("两个检索词平等参与，按类名检索不挤掉具体型号",async()=>{
 const run=exampleRun();
 const raw={needs:[{...need,slot:"display",keywords:["偏振","XYZ-9"]}]};
 const broad=result(...Array.from({length:8},(_,i)=>({...part,productCode:"C88900"+i,productId:"88900"+i})));
 const reply=async()=>({rows:[{key:"display",codes:["C888001"],reason:"型号吻合"}]});
 const s=await discover(run,raw,reply,{...drivers,search:async()=>[broad,result(part)]});
 assert.equal(s.rows[0].code,"C888001");
});
test("内置候选也须复核具体项目的额定参数，不能凭有封装就通过",async()=>{
 const run=exampleRun();
 run.brief.plan=concept(run.state.fields,{shape:"wide",blocks:["usb"],summary:"",question:""});
 const fallback=discoveryInput(run).picks[0];
 const data=details("8598430");
 Object.assign(data[0].result.items[0].productRecord,{productCode:fallback.code,productModel:fallback.mpn,encapsulationModel:fallback.package});
 data[0].result.items[0].brandVO.brandName=fallback.brand!;
 const s=await discover(run,{needs:[]},async()=>({rows:[{key:"usb",codes:[],reason:"额定电压不足"}]}),{
   ...drivers,details:async()=>data,devices:async codes=>(await drivers.devices(codes)).map(d=>({...d,name:fallback.mpn!}))
 });
 assert.equal(s.rows[0].reason,"额定电压不足");
 assert.equal(s.rows[0].retryable,true);
 assert.equal(s.quote,null);
});
test("非焊接件即使有占位焊盘也不计为板级器件，重开后保留外购身份",async t=>{
 const root=mkdtempSync(join(tmpdir(),"wishboard-external-"));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const run=exampleRun(),key=selectionKey(run,"2");
 const s=await discover(run,{needs:[display,need]},accept,{...drivers,
   devices:async codes=>(await drivers.devices(codes)).map(d=>({...d,symbol:{pins:[{pinNumber:"1",pinName:"非焊接件"}]}}))
 });
 assert.equal(s.rows[1].source,"external");
 assert.equal(s.rows[1].device,null);
 assert.equal(s.quote,null);
 saveSelection(key,selectionRecord(key,"test-model",s),root);
 assert.equal(loadSelection(key,root)?.rows[1].source,"external");
});
test("只有连接器允许以更高的额定电压满足所需电压，不能推断芯片工作范围",()=>{
 const item=readSearch(result(part))![0],match={...need,match:["20V"]};
 const usb={...item,type:"USB连接器",specs:{"额定电压":"48V"}};
 assert.equal(compareNeed(match,usb).reason,"");
 assert.match(compareNeed(match,{...usb,type:"电源管理芯片"}).reason,/证据/);
 assert.match(compareNeed(match,{...usb,specs:{"额定电压":"5V"}}).reason,/证据/);
});
