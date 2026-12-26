import test from "node:test";
import assert from "node:assert/strict";
import type {Run} from "../src/wish/store.ts";
import {editParts,imageInputs,ScopeExpansionError} from "../src/web/part-edit.ts";

const load=(file:string)=>import(new URL("../src/web/public/"+file+".js",import.meta.url).href);
const {productSpec}=await load("product");
const {printIntent}=await load("product-intent");
const {generateModel}=await load("print-kernel");
const {assemblyId}=await load("product-contract");
const {fabricate}=await load("print-check");
const sample=(product:string,features="")=>({state:{fields:{product,features},locks:[]},brief:{plan:{modules:[]}}} as unknown as Run);
const dock=sample("手机无线充电站","平板支架 左右水平旋转180度 高立柱，手机无线充平放");
const intent=(r:Run)=>printIntent(r,productSpec(r));
const before=await generateModel(intent(dock)),token=await assemblyId(before);
const stub=(...changes:object[])=>async()=>({model:"test",raw:{reply:"按要求调整",changes}});
const tint={id:"cradle",key:"color",value:"#00DCAA"};

test("多选仅修改指定件，装配重建与确认后打印回读一致",async()=>{
 const result=await editParts(dock,{ids:["column","cradle"],token},"更改立柱和托架",[],{},undefined,
   stub(tint,{id:"column",key:"stem",value:"30"},{id:"column",key:"post",value:"142"}));
 assert.equal(result.targets.length,2);
 assert.equal(result.partDesign?.edits.cradle.color,"#00dcaa");
 const i=intent({...dock,partDesign:result.partDesign});
 const after=await generateModel(i);
 assert.equal(after.parameters.post,142);
 for(const p of before.parts){
   const updated=after.parts.find((q:{id:string})=>q.id===p.id);
   if(["column","cradle"].includes(p.id))assert.notDeepEqual(updated.vertices,p.vertices);
   else assert.deepEqual(updated,p);
 }
 await assert.rejects(fabricate(i,after,token),/变化/);
 const {output}=await fabricate(i,after,await assemblyId(after));
 assert.ok(output.glb.length&&output.zip.length&&output["3mf"].length);
 assert.match(Buffer.from(output["3mf"]).toString("utf8"),/#00dcaa/i);
});

test("过期模型、重复选择、越界、隐式联动、未选零件和锁定项都不得写入",async()=>{
 const edit=(ids:string[],patch:object,tag=token,r=dock)=>editParts(r,{ids,token:tag},"改一下",[],{},undefined,stub(patch));
 await assert.rejects(edit(["column"],tint),/超出所选/);
 await assert.rejects(edit(["column","column"],tint),/重新选择/);
 await assert.rejects(edit(["column"],{id:"column",key:"post",value:"130"}),/超出所选/);
 await assert.rejects(edit(["column"],{id:"column",key:"stem",value:"60"}),/超出范围/);
 await assert.rejects(edit(["cradle"],tint,"0".repeat(64)),/不一致/);
 await assert.rejects(edit(["cradle"],tint,token,{...dock,state:{...dock.state,locks:["mounting"]}}),/已锁定/);
 const enclosure={...dock,state:{...dock.state,locks:["enclosure"]}};
 const shell=await editParts(enclosure,{ids:["base"],token},"调整外壳圆角",[],{},undefined,
   stub({id:"base",key:"corner",value:"4"}));
 assert.equal(shell.partDesign?.edits.base?.corner,4);
 const consult=await editParts(dock,{ids:["column"],token},"有什么建议",[],{},undefined,stub());
 assert.equal(consult.partDesign,undefined);
 assert.equal(dock.partDesign,undefined);
});

test("不同产品支持单件改色与恢复，拒绝畸形附件",async()=>{
 assert.throws(()=>imageInputs(["data:image/jpeg;base64,/9j/"]),/损坏/);
 assert.throws(()=>imageInputs(["https://example.invalid/a.png"]),/格式/);
 assert.throws(()=>imageInputs(Array(5).fill("")),/最多/);
 const run=sample("桌面闹钟"),model=await generateModel(intent(run)),id=model.parts[0].id;
 const change=await editParts(run,{ids:[id],token:await assemblyId(model)},"改颜色",[],{},undefined,stub({...tint,id}));
 const edited={...run,partDesign:change.partDesign},preview=await generateModel(intent(edited));
 assert.equal(preview.parts[0].finish,"#00dcaa");
 const reset=await editParts(edited,{ids:[id],token:await assemblyId(preview)},"恢复",[],{},undefined,stub({id,key:"reset",value:""}));
 assert.equal(await assemblyId(await generateModel(intent({...run,partDesign:reset.partDesign}))),await assemblyId(model));
});

test("实体 CAD 步骤可新增独立零件，并在导出前重新回读",async()=>{
 const run=sample("桌面闹钟"),model=await generateModel(intent(run)),id=model.parts[0].id;
 const operation={op:"new",id,shape:"box",at:[0,0,120],rotate:[0,0,0],size:[12,12,4],ref:"cad-cap",name:"新增固定盖"};
 const result=await editParts(run,{ids:[id],token:await assemblyId(model)},"在顶部增加一个独立固定盖",[],{},undefined,
   async()=>({model:"test",raw:{reply:"已新增固定盖",changes:[],operations:[operation]}}));
 assert.ok(result.partDesign?.operations?.some(s=>s.ref==="cad-cap"));
 const next=await generateModel(intent({...run,partDesign:result.partDesign}));
 assert.ok(next.parts.some((p:{id:string})=>p.id==="cad-cap"));
 const files=await fabricate(intent({...run,partDesign:result.partDesign}),next,await assemblyId(next));
 assert.ok(files.output["3mf"].length>0);
});

test("两段立柱的定位榫是独立可选打印件，超范围修改返回关联件清单",async()=>{
 const run={...dock,partDesign:{profile:"station",edits:{column:{segments:2}},operations:[]}} as Run;
 const model=await generateModel(intent(run));
 assert.ok(model.parts.some((p:{id:string,name:string})=>p.id==="locating-key"&&p.name==="定位榫"));
 const keyToken=await assemblyId(model);
 await assert.rejects(editParts(run,{ids:["locating-key"],token:keyToken},"同时调整上段立柱",[],{},undefined,
   async()=>({model:"test",raw:{reply:"需要关联件",changes:[{id:"mast-upper",key:"color",value:"#00DCAA"}],operations:[]}})),error=>{
     assert.ok(error instanceof ScopeExpansionError);
     assert.deepEqual(error.scopeExpansion.ids,["mast-upper"]);
     assert.deepEqual(error.scopeExpansion.selectedIds,["locating-key"]);
     return true;
   });
});

test("申请扩大范围只列现有件，批准后原选件和关联件一起加工",async()=>{
 const run=sample("桌面计分器"),before=await generateModel(intent(run)),token=await assemblyId(before);
 const scope={ids:["base"],token};
 const request=(raw:object,selection=scope)=>editParts(run,selection,"底壳和上盖一起改圆角",[],{},undefined,
   async()=>({model:"test",raw:{reply:"需要上盖",changes:[],operations:[],...raw}}));
 let approved:string[]=[];
 await assert.rejects(request({related:["deck","deck"]}),e=>{
   assert.ok(e instanceof ScopeExpansionError);
   assert.deepEqual(e.scopeExpansion.ids,["deck"]);
   assert.deepEqual(e.scopeExpansion.names,["可拆上盖"]);
   approved=[...e.scopeExpansion.selectedIds,...e.scopeExpansion.ids];
   return true;
 });
 assert.equal(run.partDesign,undefined);
 const changes=approved.map(id=>({id,key:"corner",value:"4"}));
 const result=await request({changes},{ids:approved,token});
 const after=await generateModel(intent({...run,partDesign:result.partDesign}));
 assert.notEqual(await assemblyId(after),token);
 assert.deepEqual(after.features,before.features);
 assert.ok(after.parts[0].volume<after.parameters.width*after.parameters.depth*(after.parameters.height-6)*.5);
 assert.notDeepEqual(after.parts[1].vertices,before.parts[1].vertices);
 await assert.rejects(request({related:["cad-not-yet"]}),/不存在/);
 await assert.rejects(request({operations:[{op:"replace",id:"base",ref:"",name:"",at:[0,0,11],rotate:[0,0,0],shape:"fillet",size:[86,56,22,4]}]}),/内腔/);
});

test("新增、切分和后续开孔不要求选择未来零件，越权、逆序和复用编号均拒绝",async()=>{
 const run=sample("壁挂灯牌"),initial=await generateModel(intent(run)),token=await assemblyId(initial);
 const make={op:"new",id:"base",shape:"box",at:[0,0,120],rotate:[0,0,0],size:[30,12,4],ref:"cad-rail",name:"滑轨"};
 const split={...make,op:"split",id:make.ref,shape:"none",size:[0,0,.4],ref:"cad-right",name:"右导轨"};
 const drill={...make,op:"cut",shape:"cylinder",at:[7,0,120],size:[2,2,8],id:split.ref,ref:"",name:""};
 const edit=(operations:object[],changes:object[]=[])=>editParts(run,{ids:["base"],token},"新增带孔滑轨",[],{},undefined,
   async()=>({model:"test",raw:{reply:"滑轨分件开孔",changes,operations}}));
 const result=await edit([make,split,drill],[{...tint,id:split.ref}]);
 const spec=intent({...run,partDesign:result.partDesign}),model=await generateModel(spec);
 const right=model.parts.find((p:{id:string})=>p.id===split.ref);
 assert.equal(right.finish,"#00dcaa");
 assert.ok(right.volume<14.8*12*4-48);
 await fabricate(spec,model,await assemblyId(model));
 await assert.rejects(edit([make,drill,split]),/建模/);
 await assert.rejects(edit([{...make,ref:"deck"}]),/独立编号/);
 await assert.rejects(edit([{...make,id:"deck"},split,drill]),e=>{
   assert.ok(e instanceof ScopeExpansionError);
   assert.deepEqual(e.scopeExpansion.ids,["deck"]);
   return true;
 });
});
