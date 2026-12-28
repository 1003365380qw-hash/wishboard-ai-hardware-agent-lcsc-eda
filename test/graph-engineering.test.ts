import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {validateDesign,type AiDesign} from "../src/wish/design.ts";
import {terminals} from "../src/wish/terminals.ts";
import {library} from "../src/engineering/graph-parts.ts";
import {measure} from "../src/engineering/graph-simulation.ts";
import {routeGraph} from "../src/engineering/graph-layout.ts";
import {graphStudy} from "../src/engineering/graph-study.ts";
import {analyze,emptyState} from "../src/wish/analyze.ts";
import {available,buildModuleSheet} from "../src/schematic/build.ts";
import {sheetKey,saveSheet,loadSheet,engineeringReview} from "../src/web/saved-sheet.ts";
import {graphModules,libraryMatch} from "../src/wish/ideas.ts";
import {requireLiveDesign} from "../src/wish/codex.ts";
import {aiDesignModuleSheet} from "../src/schematic/modules.ts";
import {graphConcept,layoutReview,testReview,checkReview} from "../src/web/public/design-review.js";
import {discoveryInput} from "../src/parts/discovery.ts";
import {prepareEditor} from "../src/engineering/editor.ts";

function filter(cap=true){
  const blocks=[
    {id:"io",key:"terminal",title:"信号与电源接口",interfaces:["IN","OUT","GND"]},
    {id:"series",key:"resistor",title:"输入限流",interfaces:["A","B"]},
    {id:"load",key:cap?"capacitor":"resistor",title:cap?"输出滤波":"输出分压",interfaces:["P","N"]}
  ];
  const components=["C2932698","C21190",cap?"C14663":"C21190"].map((code,i)=>{
    const {pins,...item}=library.find(p=>p.lcsc===code)!;
    return {...item,id:["J1","R1",cap?"C1":"R2"][i],block:blocks[i].id,role:blocks[i].title,status:"selected",
      pinMap:pins.map((pin,j)=>({pin,port:blocks[i].interfaces[j]}))};
  });
  return validateDesign({version:1,title:cap?"滤波板":"分压板",purpose:"输入调理",blocks,components,
    rails:[{name:"REF",kind:"ground"}],nets:[
      {name:"DRIVE",purpose:"输入",endpoints:["io.IN","series.A"]},
      {name:"SENSE",purpose:"测量",endpoints:["io.OUT","series.B","load.P"]},
      {name:"GND",purpose:"参考地",rail:"REF",endpoints:["io.GND","load.N"]}],
    tests:[{id:"step",name:"节点电压",stimulus:"5 V",observe:"SENSE",criterion:cap?"0.1ms 后 3.16V":"直流 2.5V",
      probe:{drive:"DRIVE",sense:"SENSE",volts:5,atMs:cap?.1:0,minV:cap?3.15:2.49,maxV:cap?3.17:2.51}}],
    board:{widthMm:26,heightMm:17,layers:2,placements:[{ref:"J1",xMm:5,yMm:8,rotationDeg:90,side:"top"}]}
  },true)!;
}
const nets={DRIVE:["J1.1","R1.1"],SENSE:["J1.2","R1.2","C1.1"],GND:["J1.3","C1.2"]};

test("繁简体无屏幕与亮灯可以同时成立，正向屏幕需求仍保留",()=>{
  for(const phrase of ["低於 30％ 亮紅燈，超過 40％ 熄滅，無屏幕","只亮红灯，没有显示屏"]){
    const {fields}=analyze(emptyState("提示器"),phrase).state;
    assert.equal(fields.outputs,"灯光提示");
    assert.equal(fields.excludeOutputs,"本地显示");
  }
  assert.equal(analyze(emptyState("提示器"),"需要屏幕").state.fields.outputs,"本地显示");
});

test("独立器件不得在投影到图纸时丢失，无归属和共享同一符号的位号要点名",()=>{
  const d=filter();
  d.components!.push({id:"U9",kind:"sensor",role:"采样负载",status:"selected"});
  assert.throws(()=>graphStudy(d,nets),/U9.*功能块/);
  d.components!.at(-1)!.block="load";
  assert.throws(()=>graphStudy(d,nets),/C1.*U9/);
  d.components!.at(-1)!.status="excluded";
  assert.equal(graphStudy(d,nets).measurements[0].status,"pass");
});

test("霍尔器件按库中非顺序焊盘放置，缺少行为模型时不生成电压，错脚阻止试布线",()=>{
  const d=filter();
  const chip=library.find(x=>x.lcsc==="C18221460")!;
  assert.deepEqual(chip.pinNames,{"1":"VSUP","2":"GND","3":"VOUT"});
  d.blocks[2]={id:"hall",key:"hall",title:"霍尔检测",interfaces:["VSUP","GND","VOUT"]};
  d.components![2]={id:"U1",kind:"hall",role:"磁感应",block:"hall",status:"selected",model:chip.model,
    package:chip.package,lcsc:chip.lcsc,pinMap:Object.entries(chip.pinNames!).map(([pin,port])=>({pin,port}))};
  d.nets[0].endpoints.push("hall.VSUP");
  d.nets[1].endpoints[2]="hall.VOUT";
  d.nets[2].endpoints[1]="hall.GND";
  const links={DRIVE:["J1.1","R1.1","U1.1"],SENSE:["J1.2","R1.2","U1.3"],GND:["J1.3","U1.2"]};
  const {routing,measurements}=graphStudy(d,links);
  assert.equal(routing.bound,3);
  assert.equal(measurements[0].status,"pending");
  assert.equal(measurements[0].trace,undefined);
  const pins=routing.layout!.pads.find(p=>p.ref==="U1")!.pads;
  assert.deepEqual(Object.fromEntries(pins.map(p=>[p.num,p.net])),{1:"DRIVE",2:"GND",3:"SENSE"});
  assert.ok(graphModules(d,{}).find(m=>m.code===chip.lcsc)?.brand);
  const [a,b]=d.components![2].pinMap!;
  [a.port,b.port]=[b.port,a.port];
  const blocked=routeGraph(d,terminals(d));
  assert.equal(blocked.layout,undefined);
  assert.match(blocked.issues.join(),/U1.*1=VSUP/);
});

function graphRun(design:AiDesign){
  const text="做一个输入调理板";
  const extraction={facts:[{key:"function" as const,value:text,evidence:text}],issues:[],
    advice:{intent:"design" as const,summary:text,questions:[],question:"",shape:"wide",blocks:[],schematicReady:true,design}};
  return {...analyze(emptyState("接口"),text,extraction),unlocked:[]};
}

test("元件清单、报价槽位和导出逐个保留同类位号，未选定、排除或不匹配的器件不能计价",()=>{
  const d=filter(false),run=graphRun(d),{picks}=discoveryInput(run);
  assert.deepEqual(picks.map(m=>m.code),["C2932698","C21190","C21190"]);
  assert.equal(new Set(picks.map(m=>m.key)).size,3);
  assert.ok(picks.every(libraryMatch));
  assert.deepEqual(picks,run.brief.plan?.modules);
  const {bom,design}=aiDesignModuleSheet(run,d);
  assert.equal(bom.match(/C21190/g)?.length,2);
  assert.equal(design.parts[1].value,"1 kΩ");
  assert.equal(aiDesignModuleSheet(run,filter()).design.parts[2].value,"100 nF");
  assert.deepEqual(graphModules(d,{excludeParts:"C21190"}).map(m=>m.code),["C2932698",undefined,undefined]);
  d.components![1].status="candidate";d.components![2].valueSI=3000;
  assert.equal(graphModules(d,{}).filter(libraryMatch).length,1);
  assert.throws(()=>requireLiveDesign({facts:[],issues:[],advice:{...run.brief.advice!,design:undefined}}),/缺少/);
});

test("概念显示本版端口和器件，未达标允许发起复核，缺模型或焊盘时不显示样板结果",()=>{
  const d=filter();
  d.blocks[0].title="01 输入接口";
  d.blocks[1].parameters=[{key:"负载",value:"<外接>"}];
  const run=graphRun(d);
  const concept=graphConcept({run,graphNet:"DRIVE"});
  assert.match(concept,/series\.A/);assert.match(concept,/&lt;外接&gt;/);
  assert.match(concept,/connected/);assert.match(concept,/muted-block/);
  const {sections}=aiDesignModuleSheet(run,d);
  assert.equal(sections[0].title,"01   输入接口");
  const resistor=d.components![1];
  Object.assign(resistor,library.find(x=>x.lcsc==="C25804"));
  const graph=graphStudy(d,nets);
  const result=testReview(graph,true);
  assert.match(result,/0\.47578 V/);assert.match(result,/条件未满足/);
  assert.match(result,/reviewDesign/);assert.doesNotMatch(testReview(graph),/reviewDesign/);
  assert.match(checkReview({graph,sections,nets:3},true),/1 项未满足/);
  delete d.tests[0].probe;
  d.components![2].status="candidate";
  const unverified=graphStudy(d,nets);
  assert.match(testReview(unverified),/待验证/);
  assert.doesNotMatch(testReview(unverified),/<svg|PWM|0\.47578/);
  assert.match(layoutReview(unverified),/尚未生成布线/);
  assert.doesNotMatch(layoutReview(unverified),/试验板|<svg/);
});

test("阻容阶跃和分压直流分别求解，变更数值使原判据失败，未绑定的有源负载不冒充开路",()=>{
  const d=filter(),dc=filter(false);
  const [r]=measure(d,terminals(d));
  assert.equal(r.status,"pass");assert.equal(r.trace?.length,100);
  assert.ok(Math.abs(r.voltage!-5*(1-Math.exp(-1)))<.002);
  assert.equal(measure(dc,terminals(dc))[0].voltage,2.5);
  dc.components![2].lcsc=undefined;dc.components![2].valueSI=3000;
  const [changed]=measure(dc,terminals(dc));
  assert.equal(changed.status,"fail");assert.ok(Math.abs(changed.voltage!-3.75)<1e-10);
  d.components![2].status="candidate";
  assert.equal(measure(d,terminals(d))[0].status,"pending");
  d.components![2].status="selected";d.components![2].kind="mcu";
  assert.equal(measure(d,terminals(d))[0].voltage,undefined);
  delete d.tests[0].probe;
  assert.equal(measure(d,terminals(d))[0].status,"pending");
});

test("已核对的焊盘按本版坐标布线，拒绝网络错配、重叠、漏脚、未知安装孔和型号冲突",()=>{
  const d=filter(),a=graphStudy(d,nets).routing;
  assert.deepEqual(a.issues,[]);assert.deepEqual(a.open,[]);
  assert.equal(a.bound,3);assert.equal(a.tracks.length,4);
  assert.equal(a.layout!.place.J1[2],90);
  for(const p of a.layout!.pads)for(const pad of p.pads){
    const [x,y,angle]=a.layout!.place[p.ref];
    const [u,v]=pad.at;
    const cx=x+(angle===90?-v:u),cy=y+(angle===90?u:v);
    assert.ok(a.tracks.some(t=>t.net===pad.net&&t.points.some(([tx,ty])=>Math.hypot(tx-cx,ty-cy)<6)),p.ref+"."+pad.num);
  }
  assert.throws(()=>graphStudy(d,{...nets,GND:["J1.3","R1.1"]}),/网表/);
  assert.equal(routeGraph(d,terminals(d),2).layout,undefined);
  d.board!.placements![0].xMm=10;
  assert.notDeepEqual(routeGraph(d,terminals(d)).tracks,a.tracks);
  d.board!.placements!.push({ref:"R1",side:"top",rotationDeg:0,xMm:10,yMm:8});
  assert.match(routeGraph(d,terminals(d)).issues.join(),/重叠/);
  d.components![1].pinMap!.pop();
  assert.equal(routeGraph(d,terminals(d)).bound,2);
  d.components![0].model="wrong";
  assert.equal(routeGraph(d,terminals(d)).bound,1);
});

test("真实绘图、回读分区与网表后才能展示计算，重开复核结果，禁止转为旧排针板",{skip:!available()},t=>{
  const root=mkdtempSync(join(tmpdir(),"wishboard-graph-")),cwd=process.cwd();
  process.chdir(root);
  t.after(()=>{process.chdir(cwd);rmSync(root,{recursive:true,force:true})});
  const run=graphRun(filter());
  const frames:unknown[]=[];
  const {dir,info}=buildModuleSheet(run,undefined,(_,f)=>{if(["plan","part"].includes(f?.kind))frames.push(f)});
  assert.equal(info.graph?.measurements[0].status,"pass");
  assert.equal(info.sections.length,3);assert.equal(info.netMatch,true);
  assert.equal(info.manufacturingReady,false);
  assert.throws(()=>prepareEditor(dir,"pcb"),/布局研究/);
  saveSheet(sheetKey(run),dir,frames);
  assert.equal(loadSheet(run)?.info.graph.routing.tracks.length,4);
  const feedback=engineeringReview(run)!;
  assert.equal(feedback.tests[0].status,"pass");
  assert.equal(feedback.tests[0].voltageV,info.graph?.measurements[0].voltage);
  assert.doesNotMatch(JSON.stringify(feedback),/trace|path|account|directory/);
  assert.equal(engineeringReview({...run,state:{...run.state,revision:run.state.revision+1}}),undefined);
  const file=join(dir,"summary.json"),summary=JSON.parse(readFileSync(file,"utf8"));
  summary.info.graph.measurements[0].voltage=90;
  writeFileSync(file,JSON.stringify(summary));
  assert.equal(loadSheet(run),undefined);
  assert.equal(engineeringReview(run),undefined);
});
