import test from "node:test";
import assert from "node:assert/strict";
import {example} from "../src/parts/command.ts";
import {select} from "../src/parts/select.ts";
import {batchQuotes} from "../src/parts/batches.ts";
import {verifyDevice} from "../src/parts/pad-check.ts";
import {physicalModules,libraryMatch,concept} from "../src/wish/ideas.ts";
import {checkBindings} from "../src/parts/bind.ts";
import {rtcPlan,rtcStudy} from "../src/engineering/rtc.ts";
import snapshot from "../src/parts/snapshot.json" with {type:"json"};
import padMap from "../src/parts/pad-map.json" with {type:"json"};

test("试样数量仅在核价时默认一块。明示批量优先且不能被比价写回",()=>{
 const run=example("single");
 delete run.state.fields.batch;
 delete run.brief.fields.batch;
 const report=select(run,snapshot);
 assert.equal(report.batch,1);
 assert.equal(run.state.fields.batch,undefined);
 const q=batchQuotes({currency:"CNY",source:"fixture",quotedAt:"2026-12-19",items:{
   C1:{mpn:"A",moq:3,step:5,stock:null,tiers:[{min:10,max:40,price:"1.25"}]},
   C2:{mpn:"B",moq:1,step:1,stock:0,tiers:[{min:1,price:"0.23"}]},
 }},{C1:2,C2:1},7);
 assert.equal(q.batch,7);assert.equal(q.items.C1.buy,15);
 assert.equal(q.subtotal,15*1250000+7*230000);
 assert.equal(q.rows[0].items.C1.buy,5);
 assert.equal(q.rows[0].items.C1.unit,null);
 assert.equal(q.rows[0].complete,false);
 assert.equal(q.short,1);
 assert.equal(q.rows.at(-1)!.items.C1.totalMicros,null);
});
test("库料号串错、多焊盘脚、缺失焊盘及封装变化",()=>{
 const part={mpn:"Demo",package:"TH"};
 const pad={padNumber:"A",padId:"1",x:0,y:1,width:12,height:6};
 const raw={key:"C7",name:"Demo",supplierId:"C8",footprintName:"TH_TEST",
    symbol:{pins:[{pinNumber:"A",pinName:"SHIELD"}]},footprint:{pads:[pad,{...pad,padId:"2",x:1}]}};
 assert.throws(()=>verifyDevice("C7",part,raw),/身份/);
 raw.supplierId="C7";
 assert.equal(verifyDevice("C7",part,raw).pinout[0].pads,2);
 raw.footprint.pads[1].padNumber="X";
 assert.throws(()=>verifyDevice("C7",part,raw),/未匹配/);
 for(const p of Object.values(padMap)){
   assert.equal(p.padCount,p.geometry.length);
   assert.equal(p.pinout.reduce((n,t)=>n+t.pads,0),p.padCount);
 }
 assert.ok(!Object.hasOwn(padMap,"C7507407"));
 const {design}=rtcPlan();
 const geo={parts:design.parts.map(p=>({ref:p.id,pins:padMap[p.lcsc as keyof typeof padMap].pinout.map(t=>
   ({name:t.name,num:t.number,net:p.pins[t.number],rotation:0,sheetAt:[0,0] as [number,number]}))})),
   footprints:design.parts.map(p=>({ref:p.id,pads:padMap[p.lcsc as keyof typeof padMap].geometry.map(([num,x,y,w,h])=>
    ({num:String(num),net:p.pins[num],at:[Number(x),Number(y)] as [number,number],width:Number(w),height:Number(h)}))}))};
 assert.equal(checkBindings(design,geo,true).length,7);
 geo.footprints[0].pads[0].at[0]+=.02;
 assert.throws(()=>checkBindings(design,geo,true),/焊盘/);
});
test("旧充电座方案按产品用途拆分发射与输出，保留旧记录，主电源不套电芯充电",()=>{
 const f={product:"桌上充電座",function:"手機、手錶、耳機無線充電，平板有線輸出並顯示時間",power:"USB-C 快充供電"};
 const plan=concept(f,{shape:"wide",blocks:["power","charge","usb","mcu"],summary:"",question:""})!;
 const modules=physicalModules(f,[...plan.modules.filter(m=>m.key!=="usb"),
   {key:"usb",label:"旧插座",note:"",code:"C7507407"},{key:"charge",label:"旧电池",note:""}]);
 const keys=modules.map(m=>m.key);
 for(const k of ["phoneTx","budsTx","watchTx","tabletOut","clock","display"])assert.ok(keys.includes(k));
 assert.ok(!keys.includes("charge"));
 const usb=modules.find(m=>m.key==="usb")!;
 assert.equal(usb.code,"C7507408");assert.equal(libraryMatch(usb)?.padCount,10);
 assert.equal(libraryMatch({...usb,package:"DIP"}),null);
 const battery=physicalModules({product:"手持电动设备",power:"充电锂电池"},[{key:"charge",label:"充电",note:""}]);
 assert.equal(battery[0].code,"C16581");
});
test("RTC 独立时钟板，N.C. 和未使用的后备电源按原厂要求接地",()=>{
 const {design,sections}=rtcPlan(),u=design.parts.find(p=>p.id==="U1")!;
 assert.equal(u.lcsc,"C722469");
 for(let i=5;i<=14;i++)assert.equal(u.pins[i],"GND");
 assert.equal(u.pins[15],"SDA");assert.equal(u.pins[16],"SCL");
 assert.deepEqual(sections.flatMap(s=>s.refs).sort(),design.parts.map(p=>p.id).sort());
 assert.ok(rtcStudy().report.lines.every(l=>l.worstNs>500&&l.worstNs<1000));
});
