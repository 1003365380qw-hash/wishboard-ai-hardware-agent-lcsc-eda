import test from "node:test";
import assert from "node:assert/strict";
import {assemblyPlan,auditAssembly,inspectAssembly} from "../src/web/public/product-contract.js";

const vertices=[0,0,0, 1,0,0, 0,1,0, 0,0,1];
const triangles=[0,2,1, 0,1,3, 0,3,2, 1,2,3];
const part=(id:string)=>({id,name:id,volume:1/6,min:[0,0,0],max:[1,1,1],vertices:Float32Array.from(vertices),triangles:Uint32Array.from(triangles)});
const sample=()=>({kind:"generic",operations:[],unsupported:[]});
const model=()=>({parts:[part("base"),part("deck")],features:[{type:"screw"},{type:"screw"},{type:"screw"},{type:"screw"}],dimensions:[1,1,1],parameters:{},version:1});

test("3D 合约逐件回读独立封闭网格并生成分件文件名",()=>{
 const i=sample(),m=model(),audit=auditAssembly(i,m);
 assert.deepEqual(assemblyPlan(i).ids,["base","deck"]);
 assert.equal(audit.complete,true);
 assert.equal(audit.printable,true);
 assert.equal(audit.independent,true);
 assert.equal(audit.watertight,true);
 assert.deepEqual(audit.printableParts.map(p=>p.file),["base.stl","deck.stl"]);
 const checked=inspectAssembly(i,m);
 assert.equal(checked.audit.printable,true);
 assert.equal(checked.parts.every(p=>p.printable&&p.separable),true);
});

test("重复零件或共享网格不能通过独立性检查",()=>{
 const i=sample(),m=model();
 m.parts[1].vertices=m.parts[0].vertices;
 m.parts[1].triangles=m.parts[0].triangles;
 const audit=auditAssembly(i,m);
 assert.equal(audit.independent,false);
 assert.match(audit.errors.join("、"),/独立网格/);
});

test("缺件、开口和无效索引会被列入审计结果",()=>{
 const i=sample(),m=model();
 m.parts=m.parts.slice(0,1);
 m.parts[0].triangles=Uint32Array.from([0,1,2]);
 const audit=auditAssembly(i,m);
 assert.deepEqual(audit.missingParts,["deck"]);
 assert.equal(audit.watertight,false);
 assert.equal(audit.printable,false);
 assert.ok(audit.errors.some(e=>e.includes("缺少 deck")));
 assert.throws(()=>inspectAssembly(i,m),/打印件与设计清单不一致/);
});
