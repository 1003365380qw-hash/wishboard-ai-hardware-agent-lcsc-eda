import type {renderPcb} from "./pcb-art.js";
export function population(s:object,flow:Parameters<typeof renderPcb>[0]):{placed:boolean,parts:unknown[]}|undefined;
export function populationSvg(board:NonNullable<ReturnType<typeof population>>,view:"iso"|"top",labels:boolean):string;
