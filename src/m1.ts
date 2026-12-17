import { createHash } from "node:crypto";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectBoard } from "./eda.ts";
import base from "../examples/m1/base.json" with { type: "json" };
import revision from "../examples/m1/revision.json" with { type: "json" };

const fixture = fileURLToPath(new URL("../examples/m1/", import.meta.url));
const project = "WishBoard-M1";
const source = join(fixture, project);
const edits = new Map([["pcb/PCB1.epcb2","add-pcb.txt"],["sch/Schematic1/P1.esch2","add-sch.txt"]]);

export function fingerprint(root: string) {
  const hash = createHash("sha256");
  const paths = readdirSync(root, {recursive:true, withFileTypes:true})
    .filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name).slice(root.length+1).replaceAll("\\","/")).sort();
  for (const file of paths) {
    const bytes = readFileSync(join(root,file));
    hash.update(JSON.stringify([file,bytes.length])).update(bytes);
  }
  return hash.digest("hex");
}

type Part = {ref:string,x:number,y:number,layer:number,angle:number,locked:boolean};
type Trace = {net:string,layer:number,width:number,start:number[],end:number[],locked:boolean};
type Board = {parts:Part[], traces:Trace[], schPass:boolean, pcbPass:boolean};
const rounded = (v:number) => Math.round(v*10000)/10000;
const point = (p:number[]) => p.map(rounded).join(",");
function traceKey(t:Trace) {
  const ends = [point(t.start),point(t.end)].sort();
  return [t.layer,t.net,rounded(t.width),...ends,t.locked].join("/");
}

// M1 只允许增加一个测试点和一条支路。逐项匹配，不能只比较线段总数。
export function checkBoard(board:Board, phase:"base"|"revision") {
  const spec = phase==="base" ? base : revision;
  const errors:string[] = [];
  if (board.schPass!==true) errors.push("原理图严格检查未通过");
  if (board.pcbPass!==true) errors.push("PCB 严格检查未通过");
  if (board.parts.length!==spec.parts.length) errors.push("器件数量不符");
  for (const [ref,[x,y,angle]] of Object.entries(spec.pcb.place)) {
    const part = board.parts.find(p=>p.ref===ref);
    if (!part || rounded(part.x)!==x || rounded(part.y)!==y || part.angle!==angle ||
        part.layer!==1 || part.locked!==(ref==="TP1")) errors.push(ref+" 位置、方向、层或锁定状态不符");
  }
  const actual=board.traces.map(traceKey);
  for(const t of spec.pcb.tracks) {
    const key=traceKey({...t,start:t.points[0],end:t.points[1],locked:t.net==="VIN"});
    const index=actual.indexOf(key);
    if(index<0) errors.push("缺失或改动走线 "+key);
    else actual.splice(index,1);
  }
  if(actual.length) errors.push("出现未授权走线 "+actual.join("; "));
  return errors;
}

export function runM1() {
  const before=fingerprint(source);
  mkdirSync("runs",{recursive:true});
  const dir=mkdtempSync("runs/m1-");
  const save=(name:string,data:unknown)=>writeFileSync(join(dir,name),JSON.stringify(data,null,2)+"\n");
  const errors:string[]=[];
  try {
    for(const phase of ["base","revision"] as const) {
      const folder=join(dir,phase), root=join(folder,project);
      cpSync(source,root,{recursive:true});
      if(fingerprint(root)!==before) throw Error("基线复制不一致");
      if(phase==="revision") for(const [path,delta] of edits) {
        appendFileSync(join(root,path), readFileSync(join(fixture,delta)));
      }
      const expected=fingerprint(root);
      const result=inspectBoard(root,folder);
      save(phase+"/inspection.json",result);
      if(fingerprint(root)!==expected) errors.push("重开后文件被意外改写");
      errors.push(...checkBoard(result,phase));
      if(errors.length) break;
    }
  } catch(e) { errors.push((e as Error).message); }
  const unchanged=fingerprint(source)===before;
  if(!unchanged) errors.push("原工程发生变化");
  const report={ok:errors.length===0,dir,sourceSha256:before,unchanged,errors};
  save("report.json",report);
  return report;
}
