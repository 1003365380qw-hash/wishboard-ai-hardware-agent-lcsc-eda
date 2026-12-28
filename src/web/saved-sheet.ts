import {createHash,randomUUID} from "node:crypto";
import {lstatSync,readFileSync,renameSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import type {Run} from "../wish/store.ts";
import {checkSections,checkSectionFile} from "../schematic/sections.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {evidence} from "../../skills/wishboard-hardware/scripts/evidence.ts";
import {digestOf,journal,noteFailure,type Check} from "../../skills/wishboard-hardware/scripts/experience.ts";
import {channelSpec} from "../engineering/channels.ts";
import {readBoardArt} from "../engineering/board-art.ts";
import {planModules} from "../wish/ideas.ts";
import {graphStudy} from "../engineering/graph-study.ts";
import {isDeepStrictEqual} from "node:util";

// A drawing belongs to one confirmed module design. Follow-up questions leave
// that identity intact. Drafts and other revisions never inherit a drawing.
const root=join("runs","schematics");
// Only a verified snapshot of this exact version may inform the next AI turn.
// Omit file names, raw traces, account information and the rest of the archive.
export function engineeringReview(run:Run,suggested?:number){
  if(!run.brief.design||!run.state.design||!run.state.revision)return;
  const sheet=loadSheet(run,suggested);
  const graph:ReturnType<typeof graphStudy>|undefined=sheet?.info.graph;
  if(!graph)return;
  const r=graph.routing;
  return {
    revision:run.state.revision,
    scope:"工作站已回读本版原理图与网表。计算仅覆盖标称模型，顶层试布线未做原生 DRC。待验证项没有实测结果。",
    tests:graph.measurements.map(({test,status,voltage,note,refs})=>({id:test.id,status,voltageV:voltage,refs,note})),
    routing:{bound:r.bound,parts:graph.parts.length,open:r.open,issues:r.issues,
      segments:r.tracks.reduce((count,t)=>count+t.points.length-1,0),pending:r.pending.slice(0,12)}
  };
}

export function sheetKey(run:Run,suggested?:number){
  const p=run.brief.plan;
  // UI-only pin tables are not part of the drawing. A changed set of functional
  // blocks, however, must never reuse a previously generated schematic.
  const plan=p&&{...p,modules:planModules(run.state.fields,p,run.brief.design)};
  return createHash("sha256").update(JSON.stringify([run.state,plan,suggested])).digest("hex");
}
const index=(key:string)=>join(root,"sheet-"+key+".json");
const directory=(p:string)=>lstatSync(p,{throwIfNoEntry:false})?.isDirectory();
const file=(p:string)=>lstatSync(p,{throwIfNoEntry:false})?.isFile();
const archiveDigest=(dir:string)=>createHash("sha256").update(readFileSync(join(dir,"WishBoard-M4.zip"))).digest("hex");

export function saveSheet(key:string,dir:string,frames:unknown[]) {
  const bytes=JSON.stringify(frames);
  writeFileSync(join(dir,"frames.json"),bytes,{flag:"wx"});
  const temp=join(dir,"index-"+randomUUID()+".tmp");
  writeFileSync(temp,JSON.stringify({name:basename(dir),digest:createHash("sha256").update(bytes).digest("hex"),
    archive:archiveDigest(dir)}),{flag:"wx"});
  renameSync(temp,index(key));
}

export function loadSheet(run:Run,suggested?:number){
  const key=sheetKey(run,suggested),path=index(key);
  // A restore is a different operation from generating a new board. Only a
  // successful readback of this exact revision can clear its recovery issues.
  const task=digestOf(["restore",key]);
  let check:Check="fabrication";
  function invalid(reason:string):never{throw Error(reason)}
  try{
    if(!directory("runs")||!directory(root)||!file(path))return;
    const {name,digest,archive}=JSON.parse(readFileSync(path,"utf8"));
    if(typeof name!=="string"||!/^design-[A-Za-z0-9]{6}$/.test(name))invalid("恢复索引异常");
    const dir=join(root,name);
    if(!directory(dir)||!["frames.json","summary.json","design.json","WishBoard-M4.zip"].every(f=>file(join(dir,f))))invalid("恢复工程缺少文件");
    const {info,nets}=JSON.parse(readFileSync(join(dir,"summary.json"),"utf8"));
    // Superseded formats require regeneration and are not new failures.
    // The last module-only format has the same sections and geometry. Preserve
    // the original policy label and apply every readback gate below. This
    // exception never accepts a PCB, a manufacturing release or an unknown hash.
    const legacyModule=((info.policy?.version==="1.2.0"&&
      info.policy.digest==="32b721874ddebcd89ae415654f2aada3a2d3681707b49b6f20df2527c41f9a8d")||
      (info.policy?.version==="1.3.0"&&info.policy.digest==="c93e5bec7c2405d34211a81287a4e1eda3d9b593735c25827412cff1b57fea1f")||
      (info.policy?.version==="1.4.0"&&info.policy.digest==="19fef7ddcc48c03c426ecc12885e71b98c78b159734cf1f4f95b421e5530d5fb")||
      (info.policy?.version==="1.5.0"&&info.policy.digest==="9bde4e33b8eb331b37b6904d92ef60dc2ada95e740d86907f9fc7574006718f3")||
      (info.policy?.version==="1.6.0"&&info.policy.digest==="ec3c4235604e811e4318bc0195b7441d5fff144033608ee2c938e5f94cb4e007"))&&
      info.modules&&!info.channelBoard&&!info.engineering&&!info.manufacturingReady;
    if(info.policy?.digest!==policy.digest&&!legacyModule)return;
    if(run.brief.design||info.graph){
      check="netlist";
      if(!run.brief.design||!info.graph)return;
      const study=graphStudy(run.brief.design,nets,run.state.fields.holes);
      if(!isDeepStrictEqual(JSON.parse(JSON.stringify(study)),info.graph))invalid("恢复设计、测试或布线结果不符");
    }
    const bytes=readFileSync(join(dir,"frames.json"));
    if(createHash("sha256").update(bytes).digest("hex")!==digest)invalid("恢复图纸帧校验失败");
    if(archiveDigest(dir)!==archive)invalid("恢复工程包校验失败");
    check="netlist";
    const [plan,...rest]=JSON.parse(bytes.toString("utf8"));
    const parts=rest.filter((r:{kind:string})=>r.kind==="part"),frames=rest.filter((r:{kind:string})=>r.kind!=="part");
    const channel=!!info.channelBoard;
    if(plan?.kind!=="plan"||(!channel&&(!plan.modules||info?.modules?.revision!==run.state.revision))||
       !info.netMatch||info.ercErrors!==0||parts.length!==info.parts||plan.parts.length!==parts.length)invalid("恢复图纸网表或元件数量不符");
    // Only local geometry goes into the renderer. No saved HTML, URLs or file paths.
    const xy=(v:unknown)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite);
    check="sections";
    if(!plan.parts.every((p:{at:number[]})=>xy(p.at.slice(0,2))))invalid("恢复图纸元件位置无效");
    if(!Array.isArray(plan.sections)||JSON.stringify(plan.sections)!==JSON.stringify(info.sections))invalid("恢复图纸分区不一致");
    checkSections(plan.sections,plan.parts);
    const sheet=join(dir,"WishBoard-M4","sch","Schematic1",channel?"01_CHANNELS.esch2":"P1.esch2");
    if(!file(sheet))invalid("恢复图纸缺失");
    checkSectionFile(sheet,info.sections,JSON.parse(readFileSync(join(dir,"design.json"),"utf8")));
    for(const item of parts){
      if(item.kind!=="part"||!item.pins.every((pin:{sheetAt:unknown})=>xy(pin.sheetAt)))invalid("恢复图纸引脚位置无效");
      for(const wire of item.leads)if(wire.points.length!==2||!wire.points.every(xy))invalid("恢复图纸引线无效");
    }
    const passed:Check[]=["fabrication","netlist","sections"];
    if(channel){
      check="constraints";
      if(!plan.channel||JSON.stringify(plan.channel)!==JSON.stringify(channelSpec(run)))invalid("恢复支路参数不符");
      check="fabrication";
      const report=evidence(dir);
      if(report.level!=="board-review")invalid("恢复工程证据不全");
      const [estimate,layout,...tracks]=frames;
      const d=JSON.parse(readFileSync(join(dir,"design.json"),"utf8"));
      check="simulation";
      if(estimate?.kind!=="estimate"||!estimate.sweep?.length||!estimate.sweep.every(xy)||
         JSON.stringify(estimate.channel)!==JSON.stringify(info.channelBoard.simulation))invalid("恢复仿真记录不符");
      check="route";
      if(layout?.kind!=="layout"||
         JSON.stringify(layout.place)!==JSON.stringify(d.pcb.place)||JSON.stringify(layout.board)!==JSON.stringify(d.board)||
         !layout.pads.every((f:{ref:string,pads:{at:number[],width:number,height:number}[]})=>Object.hasOwn(layout.place,f.ref)&&
           f.pads.every(p=>xy(p.at)&&Number.isFinite(p.width)&&Number.isFinite(p.height)))||
         tracks.some((t:{kind:string})=>t.kind!=="track")||JSON.stringify(tracks.map((t:{track:unknown})=>t.track))!==JSON.stringify(d.pcb.tracks))invalid("恢复板框或走线不符");
      check="copper";
      const boardFile=join(dir,"WishBoard-M4","pcb","PCB1.epcb2");
      const refs=Object.keys(d.pcb.place);
      if(!file(boardFile)||!Array.isArray(info.channelBoard.planes))invalid("恢复工程缺少铜层记录");
      const art=readBoardArt(boardFile,d.board,info.channelBoard.planes,refs);
      if(art.missing.length||refs.some(id=>!art.silk[id]))invalid("恢复工程缺少地铜或位号");
      frames.push(art);
      passed.push("constraints",...report.passed);
      for(const key of ["files","copper","netlist","board"])frames.push({kind:"gate",key});
    }else if(frames.length)invalid("恢复图纸含未知绘制步骤");
    try{journal.retested(task,policy.digest,passed)}catch{console.warn("恢复通过，本机复验结果未能写入。")}
    return {dir,info,plan,parts,frames};
  }catch(error){
    noteFailure("export",Object.assign(Error(error instanceof Error?error.message:"恢复失败"),{check}),task,policy.digest);
    return; // A rejected preview must not prevent opening the conversation.
  }
}
