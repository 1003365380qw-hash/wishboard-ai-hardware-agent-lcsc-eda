import type {Listing} from "./catalog.ts";
import type {costLine,Offer} from "./cost.ts";

export type Row = ReturnType<typeof costLine> & {
  part: Listing, role:string, refs:string[], offer:Offer, source:string, at:string,
};
export type Delta = {
  revision:number, title:string, beforeMicros:number, changeMicros:number,
  lines:{code:string,mpn:string,before:number,after:number,changeMicros:number}[],
};
export type Choice = {
  sensor:string, mcu:string, usb:string, // 立创 C 编号
  title:string, notes:string[], rows:Row[], issues:string[],
  missing:string[], short:string[], unknown:string[],
  basis:"tier"|"reference"|"missing",
  subtotalMicros:number, totalMicros:number|null, marginMicros:number|null,
  unpricedCapMicros?:number,
  delta?:Delta,
};
export type Selection = {
  project:string, revision:number, createdAt:string, strategy:"cost"|"accuracy"|"memory",
  batch:number, points:number, sparePct:number, budgetCny:number,
  constraints:string[], warnings:string[], reasons:string[], options:Choice[],
};
