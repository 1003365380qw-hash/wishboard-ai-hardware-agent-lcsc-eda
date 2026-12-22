import test from "node:test";
import assert from "node:assert/strict";
const web=(path:string)=>import(new URL("../src/web/public/"+path+".js",import.meta.url).href);
const {generateModel,checkMesh}=await web("print-kernel");
const {productSpec}=await web("product");
const {printIntent}=await web("product-intent");
const {printFiles,stl}=await web("print-export");

function shape(fields:Record<string,string>,locked=false) {
  const run={state:{fields,locks:locked?["enclosure"]:[]},brief:{}};
  return printIntent(run,productSpec(run));
}
const f={product:"桌上多用途充電座",function:"手機、手錶與耳機無線充電，平板有線輸出",outputs:"顯示時間與日期",enclosure:"平板支架角度 68 度"};
test("装配跟随需求，实体验证后才导出三种交换格式",async()=>{
 const intent=shape(f);
 const a=await generateModel(intent);
 assert.equal(intent.time,true);
 assert.equal(a.parts.length,7);
 assert.equal(a.parts.filter((p:any)=>p.id.startsWith("stand-")).length,2);
 assert.ok(a.features.some((p:any)=>p.type==="output"));
 for(const p of a.parts){
   const st=Buffer.from(stl(p));
   assert.equal(st.readUInt32LE(80),p.triangles.length/3);
   assert.equal(st.length,84+50*st.readUInt32LE(80));
   assert.ok(checkMesh(p.vertices,p.triangles)>0);
 }
 const glb=Buffer.from(printFiles(a,"glb"));
 assert.equal(glb.readUInt32LE(8),glb.length);
 assert.equal(JSON.parse(glb.subarray(20,20+glb.readUInt32LE(12)).toString()).nodes.length,7);
 for(const fmt of ["zip","3mf"]){
   const b=Buffer.from(printFiles(a,fmt));
   assert.equal(b.readUInt32LE(b.length-22),0x06054b50);
   assert.equal(b.readUInt16LE(b.length-12),fmt==="zip"?9:3);
 }
 const b=await generateModel(intent,{slot:18,angle:55});
 assert.notEqual(b.dimensions[1],a.dimensions[1]);
 const without=shape({...f,enclosure:"取消平板支架"});
 assert.equal((await generateModel(without)).parts.length,5);
 assert.equal((await generateModel(shape(f,true),{angle:70})).parameters.angle,68);
 await assert.rejects(generateModel(intent,{width:60}),/宽度/);
 assert.throws(()=>checkMesh([0,0,0,1,0,0,0,1,0],[0,1,2]),/闭合/);
});
test("卵形、圆形与长方形试样，板框限制、接口和无效几何",async()=>{
 const oval=shape({product:"卵形报警器",controls:"线控"});
 assert.equal((await generateModel(oval)).parts[0].id,"shell-a");
 await assert.rejects(generateModel(oval,{width:44,height:40}),/内腔/);
 const box=shape({product:"室内传感器",boardMm:"75x45",power:"USB-C"});
 assert.ok((await generateModel(box)).features.some((p:any)=>p.type==="input"));
 await assert.rejects(generateModel(box,{width:80}),/宽度/);
 const disc=await generateModel({...box,kind:"disc"},{width:118});
 assert.equal(disc.dimensions[0],disc.dimensions[1]);
});
