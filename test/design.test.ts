import test from "node:test";
import assert from "node:assert/strict";
import {decodeModel,intakeRequest} from "../src/wish/codex.ts";
import {analyze,emptyState} from "../src/wish/analyze.ts";
import {validateDesign} from "../src/wish/design.ts";
import {designViews} from "../src/wish/design-pipeline.ts";
import {validateReply,outputSchema} from "../skills/wishboard-hardware/scripts/protocol.ts";
import {aiDesignModuleSheet} from "../src/schematic/modules.ts";
import {checkSections} from "../src/schematic/sections.ts";
import {drawingOffer,dialog,saveAnswer,confirmDesign,acceptDesignValue} from "../src/wish/dialog.ts";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {extractQuantities} from "../src/wish/quantities.ts";

test("测量窗口和阶跃激励不作为供电范围，紧接 mm 的双层板仍取到层数",()=>{
  const a=extractQuantities("0到5V阶跃，26x17mm双层板，0.1ms时测量电压应在3.1V至3.2V");
  assert.deepEqual(a.issues,[]);
  assert.deepEqual(a.facts.map(f=>f.key),["boardMm","layers"]);
  assert.equal(extractQuantities("0 V 至 5 V 階躍，26x17mm雙層板").facts.at(-1)?.value,2);
  assert.ok(extractQuantities("3.3V至5V供电").issues.length);
  assert.equal(extractQuantities("5V供电，0到3V阶跃").facts[0].value,5);
  assert.deepEqual(extractQuantities("仍以0.1ms的3.1V至3.2V驗收"),{facts:[],issues:[]});
  assert.ok(extractQuantities("0.1ms后电源按3.1V至3.2V验收").issues.length);
});

const design=(title:string,key:string,net:string)=>validateDesign({version:1,title,purpose:title+"用途",
  blocks:[{id:"mcu",key:"mcu",title:"控制核心",interfaces:["BUS"]},{id:"input1",key,title:"输入功能",interfaces:["BUS"]}],
  rails:[{name:"VCC3V3",kind:"logic",voltageV:3.3}],
  nets:[{name:net,purpose:title+"信号",endpoints:["mcu.BUS","input1.BUS"],rail:"VCC3V3"}],
  tests:[{id:"t1",name:title+"边界",stimulus:"输入达到阈值",observe:net,criterion:"输出在允许误差内"}]},true)!;

test("AI 设计状态拒绝悬空端点和奇数层",()=>{
  const d=design("光照提醒","light","LIGHT_BUS");
  assert.equal(d.blocks[1].key,"light");
  assert.throws(()=>validateDesign({...d,nets:[{...d.nets[0],endpoints:["mcu.BUS","missing.BUS"]}]}));
  assert.throws(()=>validateDesign({...d,board:{widthMm:60,heightMm:35,layers:3}}));
});

test("四个工程阶段都从当前 AI 设计状态读取",()=>{
  const light=design("光照提醒","light","LIGHT_BUS");
  const plant=design("土壤浇水","soil","PUMP_EN");
  const a=designViews(light),b=designViews(plant);
  assert.equal(a.concept.blocks[1].key,"light");
  assert.equal(a.schematic.nets[0].name,"LIGHT_BUS");
  assert.match(a.simulation.tests[0].name,/光照/);
  assert.equal(a.pcb.nets[0].name,"LIGHT_BUS");
  assert.notDeepEqual(a,b);
});

test("AI 设计状态允许保留器件候选、工程决策、约束和待审批动作",()=>{
  const d=validateDesign({version:1,title:"智能泵控",purpose:"按土壤湿度控制水泵",
    blocks:[{id:"soil",key:"soil_probe",title:"土壤探头",interfaces:["ADC"]},{id:"pump",key:"pump_driver",title:"水泵驱动",interfaces:["EN"]}],
    rails:[{name:"VIN",kind:"input",voltageV:5},{name:"GND",kind:"ground"}],
    nets:[{name:"SOIL_ADC",purpose:"土壤模拟量",endpoints:["soil.ADC","pump.EN"]}],
    tests:[{id:"load",name:"水泵启动",stimulus:"5 V 供电并启动水泵",observe:"驱动端电压和电流",criterion:"不触发欠压保护"}],
    components:[{id:"Q1",role:"低边开关",kind:"nmos",model:"待选逻辑电平 MOSFET",status:"candidate",interfaces:["EN"],reason:"按负载电流复核"}],
    decisions:[{id:"d1",choice:"保留独立负载电源域",reason:"降低水泵启动压降对逻辑电源的影响",basis:["水泵启动"],confidence:"medium",needsApproval:true}],
    assumptions:["水泵额定电压和堵转电流尚未提供"],
    constraints:[{id:"c1",kind:"electrical",expression:"MCU 与水泵回路共地，负载回流不得经过 ADC 采样线",severity:"blocking"}],
    actions:[{id:"a1",kind:"choose_component",target:"Q1",payload:"按电压、电流和封装检索",requiresApproval:true}],
    extensions:{designMode:"open_graph",priority:1}},true)!;
  assert.equal(d.components?.[0].id,"Q1");
  assert.equal(d.decisions?.[0].needsApproval,true);
  assert.equal(d.constraints?.[0].severity,"blocking");
  assert.equal(d.actions?.[0].kind,"choose_component");
  assert.equal(d.extensions?.designMode,"open_graph");
});

test("模型答复把设计图保留到需求草稿和概念计划",()=>{
  const d=design("光照提醒","light","LIGHT_BUS");
  const text="做一个光照提醒器，光照低时点灯";
  const extraction=decodeModel({facts:[{key:"function",value:"光照低时点灯",evidence:"光照提醒器"}],issues:[],advice:{
    intent:"design",summary:"按光照输入和灯光提示设计",questions:[],decisions:[],blocks:["mcu","light","led"],shape:"wide",schematicReady:true,design:d,
  }},text);
  const result=analyze(emptyState("光照提醒器"),text,extraction);
  assert.equal(result.brief.design?.nets[0].name,"LIGHT_BUS");
  assert.equal(result.brief.plan?.designBlocks?.[1].key,"light");
  assert.equal(result.brief.plan?.modules.some(m=>m.key==="soil"),false);
  assert.equal(intakeRequest("把提醒改成夜间闪烁",result.state).input.design?.title,"光照提醒");
});

test("模型返回悬空网络时保留设计草稿并降级为待补全",()=>{
  const complete=design("桌游计分台","score","SCORE_BUS");
  const draft={...complete,nets:[{...complete.nets[0],endpoints:["mcu.BUS"]}]};
  const text="做一个桌游翻牌计分台，按键控制自动翻牌";
  const extraction=decodeModel({facts:[{key:"function",value:"桌游计分计分",evidence:"桌游翻牌计分台"}],issues:[],advice:{
    intent:"design",summary:"按键控制翻牌并记录分数",questions:[],decisions:[],blocks:["mcu","button"],shape:"wide",schematicReady:true,design:draft,
  }},text);
  assert.equal(extraction.advice?.schematicReady,false);
  assert.equal(extraction.advice?.design?.nets[0].endpoints.length,1);
  assert.match(extraction.issues.join(""),/未连接网络 SCORE_BUS/);
  const input=intakeRequest(text,emptyState("桌游计分台")).input;
  const raw={facts:[{key:"function",value:"桌游计分计分",evidence:"桌游翻牌计分台"}],issues:[],advice:{
    intent:"design",summary:"按键控制翻牌并记录分数",questions:[],decisions:[],blocks:["mcu","button"],shape:"wide",schematicReady:true,design:draft,
  }};
  assert.doesNotThrow(()=>validateReply(input,raw));
  assert.equal(validateReply(input,raw).advice.schematicReady,false);
});

test("结构化输出关闭任意属性，只有可选字段可以从 null 恢复，支持中文参数与开放功能块",()=>{
  function inspect(rule:any){
    if(rule.type==="object"){
      assert.equal(rule.additionalProperties,false);
      assert.deepEqual(rule.required,Object.keys(rule.properties));
      Object.values(rule.properties).forEach(inspect);
    }
    if(rule.items)inspect(rule.items);
    rule.anyOf?.forEach(inspect);
  }
  inspect(outputSchema);
  const request="做个光强转频率接口",input=intakeRequest(request,emptyState("光频")).input;
  const d=design("光频转换","optical_converter","LIGHT_BUS");
  d.blocks[0].parameters=[{key:"采样频率",value:"200 Hz"}];
  const raw={facts:[{key:"function",value:request,evidence:request}],issues:[],advice:{intent:"design",summary:request,
    questions:[],blocks:[],shape:"wide",decisions:[],schematicReady:true,design:{...d,board:null,components:null,extensions:[{key:"rate",value:200}]}}};
  const response=validateReply(input,raw);
  assert.deepEqual(response.advice.design,{...d,extensions:{rate:200}});
  assert.throws(()=>validateReply(input,{...raw,issues:null}));
  assert.throws(()=>validateReply({...input,design:d},{...raw,advice:{...raw.advice,design:null}}),/缺少/);
});

test("网络只由端点决定，分隔符别名、同名端口、点号 ID 和未接脚不产生假网络",()=>{
  const d=design("光频转换","optical_converter","LIGHT_BUS");
  d.blocks[1].id="adc.one";d.blocks[1].interfaces.push("AUX");
  d.nets[0].endpoints=["mcu:BUS","adc.one/BUS"];
  const run={...analyze(emptyState("光频"),"做个光频转换器"),unlocked:[]};
  const {design:sheet,sections}=aiDesignModuleSheet(run,d);
  assert.deepEqual(sheet.parts.map(p=>p.pins),[{"1":"LIGHT_BUS"},{"1":"LIGHT_BUS","2":"NC"}]);
  checkSections(sections,sheet.parts.map(p=>({id:p.id,at:sheet.sch.place[p.id]})));
  assert.throws(()=>validateDesign({...d,nets:[...d.nets,{name:"SHORT",purpose:"冲突",endpoints:["mcu.BUS","adc.one.AUX"]}]}),/重复/);
  assert.throws(()=>validateDesign({...d,board:{widthMm:20,heightMm:15,layers:2,placements:[{ref:"U1",side:"top",xMm:30,yMm:10,rotationDeg:0}]}}),/板框/);
});

test("草稿重开时恢复零件误判，单一明确确认复用原图，其他改动仍交给模型",t=>{
  const cwd=process.cwd(),root=mkdtempSync(join(tmpdir(),"graph-accept-"));
  process.chdir(root);
  t.after(()=>{process.chdir(cwd);rmSync(root,{recursive:true,force:true})});
  const text="我不懂零件，请帮我测量光强，按你推荐的办";
  const d=design("光照提醒","light","LIGHT_BUS");
  d.rails[0]={name:"VCC3V3",kind:"input",voltageV:3.3};
  const advice={intent:"design" as const,summary:text,question:"",questions:[],blocks:[],shape:"wide",schematicReady:true,design:d};
  for(const key of ["points","voltageV"] as const){
    const project="light-"+key,value=key==="points"?3:3.3;
    saveAnswer(dialog(project),emptyState(project),text,[],{facts:[
      {key:"function",value:"测量光强",evidence:"测量光强"},
      {key,value,evidence:"按你推荐的办"}],issues:["请确认「零件」的具体数值和单位。"],advice});
    const waiting=dialog(project);
    assert.equal(waiting.run!.brief.questions.length,1);
    assert.equal(acceptDesignValue(waiting,"好的，改用电池"),undefined);
    const locked=structuredClone(waiting);
    locked.run!.state.locks.push(key);
    assert.equal(acceptDesignValue(locked,"好的"),undefined);
    const changed=structuredClone(waiting);
    changed.chat.at(-1)!.questions.push("另一项？");
    assert.equal(acceptDesignValue(changed,"好的"),undefined);
    if(key==="voltageV"){
      const mismatch=structuredClone(waiting);
      mismatch.run!.brief.design!.rails[0].voltageV=5;
      assert.equal(acceptDesignValue(mismatch,"好的"),undefined);
    }
    assert.ok(acceptDesignValue(waiting,"好的")?.saved);
    const reopened=dialog(project);
    assert.equal(reopened.run!.state.fields[key],value);
    assert.deepEqual(reopened.run!.brief.design,waiting.run!.brief.design);
    assert.equal(drawingOffer(reopened)?.kind,"modules");
    assert.equal(acceptDesignValue(reopened,"好的"),undefined);
  }
});

test("仅改网络与测试也生成新草稿，重开、旧版和锁定板框保持独立",t=>{
  const cwd=process.cwd(),root=mkdtempSync(join(tmpdir(),"graph-dialog-"));
  process.chdir(root);
  t.after(()=>{process.chdir(cwd);rmSync(root,{recursive:true,force:true})});
  const project="光频",text="光频转换器，测量光强",d=design("光频转换","optical_converter","LIGHT_BUS");
  const advice={intent:"design" as const,summary:text,question:"",questions:[],blocks:[],shape:"wide",schematicReady:true,design:d};
  saveAnswer(dialog(project),emptyState(project),text,[],{facts:[{key:"function",value:"测量光强",evidence:"测量光强"}],issues:[],advice});
  const before=dialog(project);
  assert.equal(drawingOffer(before)?.kind,"modules");
  confirmDesign(project,before.anchor);
  const confirmed=dialog(project);
  const changed=design("光频转换","optical_converter","LIGHT_ADC");
  saveAnswer(confirmed,confirmed.run!.state,"调整网络名",[],{facts:[],issues:[],advice:{...advice,intent:"revise",design:changed}});
  assert.equal(dialog(project).draft,true);
  assert.equal(dialog(project).run?.brief.design?.nets[0].name,"LIGHT_ADC");
  assert.equal(dialog(project,1).run?.brief.design?.nets[0].name,"LIGHT_BUS");
  const prior=structuredClone(confirmed.run!.state);
  prior.fields.boardMm="40x20";prior.locks=["boardMm"];
  const r=analyze(prior,"只改测试",{facts:[],issues:[],advice:{...advice,design:{...d,board:{widthMm:55,heightMm:20,layers:2}}}});
  assert.equal(r.brief.status,"blocked");
  assert.deepEqual(r.state,prior);
});
