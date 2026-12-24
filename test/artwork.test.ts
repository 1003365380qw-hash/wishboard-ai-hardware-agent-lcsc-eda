import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {moduleDesign} from "../src/schematic/modules.ts";
import {checkSections} from "../src/schematic/sections.ts";
import {example} from "../src/parts/command.ts";
import {concept} from "../src/wish/ideas.ts";
import {markPorts,readBoardArt} from "../src/engineering/board-art.ts";
import {rtcPlan} from "../src/engineering/rtc.ts";
import type {Footprint} from "../src/engineering/layout.ts";

const web=(name:string)=>import(new URL("../src/web/public/"+name+".js",import.meta.url).href);
test("装配图沿用分区位号，驱动储能留在对应负载电源域",async()=>{
 const run=example("auto");
 run.brief.fields={function:"定时电机驱动与显示"};
 run.brief.plan=concept(run.brief.fields,{blocks:["motor","clock","display","button"],shape:"wide",question:"",summary:""});
 const {design,sections}=moduleDesign(run);
 checkSections(sections,design.parts.map(p=>({id:p.id,at:design.sch.place[p.id]})));
 const bulk=design.parts.find(p=>p.value==="CBULK_TBD")!;
 assert.deepEqual(Object.values(bulk.pins),["VACT","GND"]);
 assert.ok(sections.find(s=>s.title.includes("电机"))?.refs.includes(bulk.id));
 const {population,populationSvg}=await web("populated");
 const plan={parts:design.parts,sections};
 const preview=population({population:plan});
 assert.equal(preview.placed,false);
 assert.equal(population({}, {plan,layout:{place:{},pads:[]}}),undefined);
 assert.equal(population({}),undefined);
 for(const mode of ["iso","top"]){
   const svg=populationSvg(preview,mode,true);
   const refs=Array.from(svg.matchAll(/data-ref="([^"]+)"/g),(m:any)=>m[1]);
   assert.deepEqual(refs.sort(),design.parts.map(p=>p.id).sort());
   assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
 }
});

const board={width:300,height:200,layers:2};
const pads:Footprint[]=[{ref:"J1",pads:[{num:"1",at:[0,0],width:32,height:20,net:"VBUS"}]}];
test("合层分色，网名可高亮，辅助标注可隐藏，层号无负值",async()=>{
 const {renderPcb,boardNets,connectorRole}=await web("pcb-art");
 assert.equal(connectorRole("USB-A",[]),"USB");
 const f={layout:{board,place:{J1:[85,90,0]},pads},
   plan:{parts:[{id:"J1",value:"USB-C <test>"}]},layer:0,
   artwork:{silk:{J1:{x:10,y:90,fontSize:12,angle:0}},fills:[]},
   copper:[{track:{net:"VBUS",layer:1,width:10,points:[[85,90],[260,90]]}},
     {track:{net:"SDA",layer:2,width:8,points:[[50,160],[265,160]]}}]};
 assert.deepEqual(boardNets(f),["SDA","VBUS"]);
 const svg=renderPcb(f,false);
 for(const s of ["#f21c33","#2948f5","#ffcd36","USB-C","ALL LAYERS",'data-ref="J1"'])assert.ok(svg.includes(s));
 assert.doesNotMatch(svg,/INNER -|<test>|NaN/);
 assert.doesNotMatch(renderPcb({...f,layer:1},false),/#2948f5|SDA/);
 const hidden=renderPcb({...f,markings:false},false);
 assert.doesNotMatch(hidden,/data-ref|<text[^>]*>USB-C/);
 assert.match(hidden,/<title>J1\.1  VBUS  USB-C &#60;test&#62;<\/title>/);
 assert.match(renderPcb({...f,focusNet:"SDA"}),/opacity=".14"/);
});

test("原生接口标注不改位号，避开板边，未知铺铜不显示为实铺",()=>{
 const temp=mkdtempSync(join(tmpdir(),"wb-silk-")),file=join(temp,"PCB1.epcb2");
 try{
   const planes=[{layer:2,id:"zone"}];
   const row=(type:string,id:string,v:object)=>JSON.stringify({type,id,ticket:1})+"||"+JSON.stringify(v)+"|\n";
   const setup=(end:number,x=10)=>writeFileSync(file,
     row("DOCHEAD","doc",{docType:"PCB"})+
     row("ATTR","ref",{key:"Designator",value:"J1",layerId:3,valueVisible:true,parentId:"p",x,y:90,fontSize:12,angle:0})+
     row("POURED",JSON.stringify(["POURED","zone"]),{pourFill:[{fill:true,path:[[1,1,"L",end,1,29,19,1,19]]}]}));
   const {layout}=rtcPlan();
   layout.board=board;layout.pcb.place={J1:[85,90,0]};
   const put=()=>markPorts(file,layout,pads,[{id:"J1",value:"TYPE-C 6PIN DT"}]);
   setup(29,125);
   assert.equal(put().get("J1"),"USB-C");
   assert.equal(put().size,0);
   const art=readBoardArt(file,board,planes,["J1"]);
   assert.equal(art.silk.J1.x,125);
   assert.equal(art.roles.J1.value,"USB-C");
   assert.deepEqual(art.missing,[]);
   assert.equal(art.fills.length,1);
   setup(310);
   assert.equal(put().size,0);
   assert.deepEqual(readBoardArt(file,board,planes,["J1"]).missing,[2]);
 }finally{rmSync(temp,{recursive:true,force:true})}
});
