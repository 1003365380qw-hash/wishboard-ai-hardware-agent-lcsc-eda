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
import {sheetKey,saveSheet,loadSheet} from "../src/web/saved-sheet.ts";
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
  const design=filter(),text="做一个输入滤波器";
  const run={...analyze(emptyState("接口"),text,{facts:[{key:"function",value:text,evidence:text}],issues:[],
    advice:{intent:"design",summary:text,questions:[],question:"",shape:"wide",blocks:[],schematicReady:true,design}}),unlocked:[]};
  const frames:unknown[]=[];
  const {dir,info}=buildModuleSheet(run,undefined,(_,f)=>{if(["plan","part"].includes(f?.kind))frames.push(f)});
  assert.equal(info.graph?.measurements[0].status,"pass");
  assert.equal(info.sections.length,3);assert.equal(info.netMatch,true);
  assert.equal(info.manufacturingReady,false);
  assert.throws(()=>prepareEditor(dir,"pcb"),/布局研究/);
  saveSheet(sheetKey(run),dir,frames);
  assert.equal(loadSheet(run)?.info.graph.routing.tracks.length,4);
  const file=join(dir,"summary.json"),summary=JSON.parse(readFileSync(file,"utf8"));
  summary.info.graph.measurements[0].voltage=90;
  writeFileSync(file,JSON.stringify(summary));
  assert.equal(loadSheet(run),undefined);
});
