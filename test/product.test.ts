import test from "node:test";
import assert from "node:assert/strict";
import {startsProduct} from "../src/wish/ideas.ts";
import {example} from "../src/parts/command.ts";
const web=(n:string)=>import(new URL("../src/web/public/"+n+".js",import.meta.url).href);
const {generateModel}=await web("print-kernel");
const {surface}=await web("print-assembly");
const {productSpec}=await web("product");
const {printIntent}=await web("product-intent");
const {assemblyId,approveAssembly}=await web("product-contract");
const {fabricate,verifyFiles}=await web("print-check");
function shape(product:string,enclosure:string,controls=""){
 const r={state:{fields:{product,enclosure,controls}},brief:{}};
 return printIntent(r,productSpec(r));
}
test("对话中提出局部重做保留项目，显式新建仍可用",()=>{
 const prior=example("dual").state;
 for(const text of ["你把模型改成平放，平板的支架做一個可以180度轉的高支架","幫我做一個線控器","在这套上面做一个料仓","不新建项目"])
   assert.equal(startsProduct(prior,text,true),false);
 assert.equal(startsProduct(prior,"新建一个项目做门铃",true),true);
});
test("外观、分件、分盘逐顶点回读，拒绝旧确认、丢件与文件损坏",async()=>{
 const intent=shape("卵形报警器","霧粉，直徑 36 mm，總長 55 mm","外接線控按鍵");
 const a=await generateModel(intent),key=await assemblyId(a);
 assert.equal(a.parts.length,10);
 assert.equal(a.parameters.width,36);
 assert.ok(a.external.includes("线缆"));
 for(const p of a.parts){
   const g=surface(p),coords=g.attributes.position.array;
   assert.equal(coords.length,p.triangles.length*3);
   assert.ok(coords.every((n:number,j:number)=>n===p.vertices[p.triangles[Math.floor(j/3)]*3+j%3]));
   g.dispose();
 }
 await assert.rejects(fabricate(intent,a,null),/确认/);
 await assert.rejects(approveAssembly(intent,{...a,parts:a.parts.slice(1)},key),/清单/);
 const {output,plan}=await fabricate(intent,a,key);
 assert.equal(plan.plates.flat().length,10);
 output.glb[output.glb.length-1]^=1;
 assert.throws(()=>verifyFiles(a,output,plan.bed),/回读/);
 a.parts[0].vertices[0]+=.1;
 await assert.rejects(approveAssembly(intent,a,key),/重新确认/);
});
test("平放、左右转角、立柱、打印床分开，缺轴向不能确认",async()=>{
 const dock=(x:string)=>shape("手机手表耳机充电站","充电位水平放置，平板高支架"+x);
 const i=dock("左右旋转 120 度，立柱高 130 mm，打印床 220×220×250 mm");
 const m=await generateModel(i);
 assert.deepEqual(i.machine,[220,220,250]);
 assert.equal(m.parameters.post,130);
 assert.equal(m.parameters.sweep,120);
 assert.equal(m.features.filter((p:any)=>p.flush).length,3);
 assert.equal(dock("").rotate,false);
 const unclear=dock("旋转180度"),draft=await generateModel(unclear);
 await assert.rejects(approveAssembly(unclear,draft,await assemblyId(draft)),/旋转/);
});
