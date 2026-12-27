import {isDeepStrictEqual} from "node:util";
import {terminals} from "../wish/terminals.ts";
import {validateDesign,type AiDesign} from "../wish/design.ts";
import {measure} from "./graph-simulation.ts";
import {routeGraph} from "./graph-layout.ts";

// Compare graph -> drawn pin numbers -> audited netlist before presenting
// any computed value. Repeat on restore so a stale report cannot be reused.
export function graphStudy(raw:AiDesign,nets:Record<string,string[]>,holes?:number){
  const graph=validateDesign(raw,true)!,parts=terminals(graph);
  const canonical=(pins:string[])=>pins.slice().sort();
  const expected=Object.fromEntries(graph.nets.map(n=>[n.name,canonical(parts.flatMap(p=>
    p.pins.filter(pin=>pin.net===n.name).map(pin=>p.ref+"."+pin.pin)))]));
  const actual=Object.fromEntries(Object.entries(nets).map(([name,pins])=>[name,canonical(pins)]));
  if(!isDeepStrictEqual(expected,actual))throw Error("工程网表与当前设计端点不一致，已停止计算和布线");
  return {title:graph.title,purpose:graph.purpose,units:"mil",outline:graph.board,nets:graph.nets,
    parts:parts.map(({ref,block,pins,component})=>({ref,id:block.id,title:block.title,pins,component})),
    measurements:measure(graph,parts),routing:routeGraph(graph,parts,holes)};
}
