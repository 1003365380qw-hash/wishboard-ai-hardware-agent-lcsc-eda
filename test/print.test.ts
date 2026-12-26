import test from "node:test";
import assert from "node:assert/strict";
const web=(path:string)=>import(new URL("../src/web/public/"+path+".js",import.meta.url).href);
const {generateModel,checkMesh}=await web("print-kernel");
const {productSpec}=await web("product");
const {printIntent}=await web("product-intent");
const {printFiles,plateFiles,stl}=await web("print-export");
const {platePlan,partBounds}=await web("print-plates");

function shape(fields:Record<string,string>,locked=false) {
  const run={state:{fields,locks:locked?["enclosure"]:[]},brief:{}};
  return printIntent(run,productSpec(run));
}
const f={product:"桌上多用途充電座",function:"手機、手錶與耳機無線充電，平板有線輸出",outputs:"顯示時間與日期",enclosure:"平板支架角度 68 度"};
test("外壳依据明确按键总数开孔，不能把分组数或按压次数当成总数",async()=>{
 for(const [controls,n] of [
   ["兩隊各設 1 個實體加分鍵及 1 個實體減分鍵，共 4 鍵，支援長按歸零",4],
   ["兩個實體按鍵",2],["1 个按钮",1],["使用按键，连按 5 次",3],
 ] as const){
   const intent=shape({product:"桌面计分器",controls});
   const a=await generateModel(intent);
   const holes=a.features.filter((p:{type:string})=>p.type==="keyTop");
   assert.equal(holes.length,n);
   assert.equal(new Set(holes.map((p:{x:number})=>p.x)).size,n);
   assert.equal(a.plan.features.filter((v:string)=>v==="controls").length,n);
 }
 await assert.rejects(generateModel(shape({product:"桌面计分器",controls:"30 个按键"})),/按键开孔空间不足/);
});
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
test("分盘使用实际打印方向，校验平台余量、间隔、旋转和高度",async()=>{
 const a=await generateModel(shape(f),{width:214.25});
 assert.equal(a.parameters.width,214.25);
 const original=Buffer.from(printFiles(a,"glb"));
 const {plates,oversize}=platePlan(a.parts,[256,256,256]);
 assert.deepEqual(oversize,[]);
 assert.equal(plates.length,2);
 assert.deepEqual(plates.flat().map((p:any)=>p.id).sort(),a.parts.map((p:any)=>p.id).sort());
 for(const plate of plates)for(const p of plate){
   assert.ok(p.x>=5&&p.y>=5&&p.x+p.width<=251.00001&&p.y+p.depth<=251.00001&&p.height<=256);
   for(const q of plate)if(q!==p)
     assert.ok(Math.max(p.x-q.x-q.width,q.x-p.x-p.width,p.y-q.y-q.depth,q.y-p.y-p.depth)>=5.99999);
 }
 const zip=Buffer.from(plateFiles(a,[256,256,256]));
 assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
 assert.equal(zip.readUInt16LE(zip.length-12),3);
 assert.deepEqual(Buffer.from(printFiles(a,"glb")),original);
 assert.throws(()=>plateFiles(a,[150,256,256]),/底壳、可拆上盖超出可用成型空间/);
 const p={id:"a",min:[0,0,0],max:[5,30,70],printAxis:"x"};
 assert.deepEqual(partBounds(p),[70,30,5]);
 assert.equal(platePlan([p],[45,100,20]).plates[0][0].rotate,true);
 assert.equal(platePlan([{...p,printAxis:"-z"}],[100,100,60]).oversize.length,1);
 assert.throws(()=>platePlan([p],[NaN,90,90]),/尺寸/);
 assert.throws(()=>platePlan([p,p],[100,100,90]),/重复/);
});
