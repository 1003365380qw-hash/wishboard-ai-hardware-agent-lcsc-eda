import type { planAddresses } from "../address.ts";
import type {Intent} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import type {AiDesign} from "./design.ts";

export const labels = {
  product: "应用场景", function: "核心功能", mcu: "主控", sensor: "传感器",
  points: "测点数量", bus: "传感器总线", outputs: "数据输出", excludeOutputs:"排除的输出", features: "附加要求",
  power: "供电方式", voltageV: "输入电压", boardMm: "板框尺寸", layers: "PCB 层数",
  holes: "安装孔数量", mounting: "孔位与安装", batch: "预计采购数量",
  budgetCny: "单板器件预算", productBudgetCny: "单台整机成本上限", controls: "控制方式", enclosure: "外壳", connector: "接口位置",
  indicator: "指示灯位置", traces: "指定走线",
  rhErrorPct: "湿度典型误差上限", minFlashKB: "最低 Flash 容量",
  requireParts: "指定立创料号", excludeParts: "排除的型号或料号",
};
export type Field = keyof typeof labels;
export type Fields = Partial<Record<Field, string | number>>;
export type Fact = { key: Field | "delta" | "lock", value: number | string, evidence: string };
export type Advice={intent?:Intent,summary:string,question:string,questions?:string[],blocks:string[],shape:string,decisions?:string[],schematicReady?:boolean,design?:AiDesign};
export type Extraction = { facts:Fact[], issues:string[], advice?:Advice };
export type Brief = {
  confirmations?:{key:Fact["key"],question:string,reply?:string}[];
  advice?:Advice;
  /** Canonical model-owned electrical design for all engineering stages. */
  design?:AiDesign;
  proposedInputV?:number;
  plan?:ReturnType<typeof import("./ideas.ts").concept>;
  restored?:boolean;
  project: string;
  revision: number;
  text: string;
  status: "needs_input" | "ready_for_review" | "blocked";
  engine: "local" | "codex";
  fields: Fields;
  locks: Field[];
  changes: { key: Field, before: string | number | null, after: string | number | null }[];
  questions: string[];
  conflicts: string[];
  suggestions: string[];
  addresses?: ReturnType<typeof planAddresses>;
};
export type Trace = {engine: Brief["engine"], revision: number, evidence: string};
export type State = {
  schema: "wishboard-intake/v1";
  project: string;
  revision: number;
  fields: Fields;
  locks: Field[];
  sources: Partial<Record<Field, Trace>>;
  /** Latest model-owned design graph supplied to the next AI turn. */
  design?: AiDesign;
};
export const keys = Object.keys(labels) as Field[];
export const isField = (s:unknown): s is Field => typeof s === "string" && Object.hasOwn(labels,s);
export const numbers = new Set(["points","delta","voltageV","holes","layers","batch","budgetCny","productBudgetCny","rhErrorPct","minFlashKB"]);
