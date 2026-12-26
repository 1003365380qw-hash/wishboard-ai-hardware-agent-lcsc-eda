import assert from "node:assert/strict";
import test from "node:test";
import {materials,printService} from "../src/parts/jlc-print.ts";
import {smtDetails,smtQuote,smtSearch} from "../src/parts/smt.ts";
import type {Gateway} from "../src/parts/jlc-open.ts";

const component={
  componentCode:"C32908",componentId:32908,componentModel:"STM32F030F4P6",
  componentSpecification:"TSSOP-20",componentBrand:"ST",componentName:"主控芯片",
  componentType:"MCU",paramTextAll:"Flash: 16KB, Package: TSSOP-20",stockNum:6670,
  smtComponentPriceInfoVOList:[
    {componentCode:"C32908",startNumber:1,endNumber:9,productPrice:"1.20"},
    {componentCode:"C32908",startNumber:10,endNumber:-1,productPrice:"1.00"},
  ],
};
const material={
  materialTypeId:1,materialAccessId:"mat-1",materialName:"标准树脂",
  materialType:"SLA",materialDeliveryList:[{deliveryType:2,materialDeliveryAccessId:"del-1"}],
  materialContrastColorList:[{contrastColorAccessId:"col-1",colorName:"白色"}],
};

function gateway():Gateway {
  return async(action,params={})=>{
    if(action==="search")return {list:[{componentCode:"C32908",componentModel:"STM32F030F4P6",componentSpecification:"TSSOP-20"}]};
    if(action==="components")return [component];
    if(action==="materials")return [material];
    if(action==="upload")return {modelAccessId:"model-1"};
    if(action==="analysis")return true;
    if(action==="size")return (params as any).checkMaterialSizeRequestList.map((r:any)=>
      ({modelAccessId:r.modelAccessId,materialAccessId:r.materialAccessId,checkFlag:true,checkResult:0}));
    if(action==="price")return {deliveryPriceList:[{
      deliveryName:"标准交期",deliveryType:2,expectedDeliveryTimeStr:"3-5 天",price:8.22,
      modelDeliveryPriceDetailList:[{modelAccessId:"model-1",unitPrice:8.22}],
    }]};
    throw Error("unexpected gateway action "+action);
  };
}

test("SMT 检索先查型号再回读嘉立创详情",async()=>{
  const call=gateway();
  const rows=await smtSearch("STM32F030F4P6",call);
  assert.equal(rows.length,1);
  assert.deepEqual(rows[0],await smtDetails(["C32908"],call).then(m=>m.get("C32908")));
  assert.equal(rows[0].stock,6670);
  assert.equal(rows[0].tiers[1].price,"1.00");
});

test("SMT 询价只采用型号和封装都匹配的库记录",async()=>{
  const result=await smtQuote([{
    code:"C32908",mpn:"STM32F030F4P6",package:"TSSOP-20",quantity:2,
    device:{mpn:"STM32F030F4P6",package:"TSSOP-20"},
  }],1,gateway());
  assert.equal(result.channel,"smt");
  assert.equal(result.stocks.C32908,6670);
  assert.equal(result.items.C32908.stock,"enough");
  assert.equal(result.items.C32908.unit,"1.20");
});

test("3D 打印询价先校验尺寸，再返回交期和每件价格",async()=>{
  const call=gateway();
  const list=await materials(call);
  assert.deepEqual(list,[{id:"mat-1",typeId:1,name:"标准树脂",type:"SLA",colors:[{id:"col-1",name:"白色"}],delivery:"del-1"}]);
  const quote=await printService(call,async()=>{})([
    {id:"base",name:"底壳",stl:new Uint8Array([1,2,3])},
  ],{material:"mat-1",color:"col-1",count:2},()=>{});
  assert.equal(quote.options.length,1);
  assert.equal(quote.options[0].price,"8.22");
  assert.deepEqual(quote.options[0].lines,[{id:"base",unit:"8.22"}]);
  assert.equal(quote.count,2);
});
