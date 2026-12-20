import {createHash,randomUUID} from "node:crypto";
import {lstatSync,readFileSync,renameSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import type {Run} from "../wish/store.ts";
import {checkSections,checkSectionFile} from "../schematic/sections.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";

// A drawing belongs to one confirmed module design. Follow-up questions leave
// that identity intact. Drafts and other revisions never inherit a drawing.
const root=join("runs","schematics");
export const sheetKey=(run:Run,suggested?:number)=>createHash("sha256").update(
  JSON.stringify([run.state,run.brief.plan,suggested])
).digest("hex");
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
  const path=index(sheetKey(run,suggested));
  try{
    if(!directory("runs")||!directory(root)||!file(path))return;
    const {name,digest,archive}=JSON.parse(readFileSync(path,"utf8"));
    if(typeof name!=="string"||!/^design-[A-Za-z0-9]{6}$/.test(name))return;
    const dir=join(root,name);
    if(!directory(dir)||!["frames.json","summary.json","design.json","WishBoard-M4.zip"].every(f=>file(join(dir,f))))return;
    const bytes=readFileSync(join(dir,"frames.json"));
    if(createHash("sha256").update(bytes).digest("hex")!==digest)return;
    const [plan,...parts]=JSON.parse(bytes.toString("utf8"));
    const {info}=JSON.parse(readFileSync(join(dir,"summary.json"),"utf8"));
    if(plan?.kind!=="plan"||!plan.modules||info?.modules?.revision!==run.state.revision||
       !info.netMatch||info.ercErrors!==0||parts.length!==info.parts||plan.parts.length!==parts.length)return;
    // Only local geometry goes into the renderer. No saved HTML, URLs or file paths.
    const xy=(v:unknown)=>Array.isArray(v)&&v.length===2&&v.every(Number.isFinite);
    if(!plan.parts.every((p:{at:number[]})=>xy(p.at.slice(0,2))))return;
    // Leave legacy archives in place. A drawing without native zones needs a fresh export.
    if(!Array.isArray(plan.sections)||JSON.stringify(plan.sections)!==JSON.stringify(info.sections))return;
    if(info.policy?.digest!==policy.digest||archiveDigest(dir)!==archive)return;
    checkSections(plan.sections,plan.parts);
    const sheet=join(dir,"WishBoard-M4","sch","Schematic1","P1.esch2");
    if(!file(sheet))return;
    checkSectionFile(sheet,info.sections,JSON.parse(readFileSync(join(dir,"design.json"),"utf8")));
    for(const item of parts){
      if(item.kind!=="part"||!item.pins.every((pin:{sheetAt:unknown})=>xy(pin.sheetAt)))return;
      for(const wire of item.leads)if(wire.points.length!==2||!wire.points.every(xy))return;
    }
    return {dir,info,plan,parts};
  }catch{return;} // A missing or incomplete preview must never prevent opening the conversation.
}
