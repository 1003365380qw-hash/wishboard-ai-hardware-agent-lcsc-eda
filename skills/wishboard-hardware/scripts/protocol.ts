import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {journal} from "./experience.ts";
import catalog from "../references/catalog.json" with {type:"json"};
import schema from "../references/intake.schema.json" with {type:"json"};
import {validateDesign, type AiDesign} from "../../../src/wish/design.ts";
import {library} from "../../../src/engineering/graph-parts.ts";

export {schema};
export const schemaURL=new URL("../references/intake.schema.json",import.meta.url);
export type Turn={user:string,reply?:string,questions:string[],decisions?:string[]};
export type Input={existing:Record<string,string|number>,locks:string[],history:Turn[],request:string,design?:AiDesign};
const read=(name:string)=>readFileSync(new URL(name,import.meta.url),"utf8").replaceAll("\r\n","\n").trim();
const guide=read("../SKILL.md");
const version=guide.match(/^  version: "([0-9]+\.[0-9]+\.[0-9]+)"$/m)?.[1];
if(!version)throw Error("硬件规则缺少版本号");
const instructions=[
  "你是愿板硬件设计顾问，当前执行需求提取和 AI 设计状态输出。按下列规则审阅用户资料，禁止调用工具。",
  guide.slice(guide.indexOf("# WishBoard"),guide.indexOf("## 调用方式")).trim(),
  read("../references/regression.md").split("## 本机记录")[0].trim(),
  read("../references/intake.md"),read("../references/product-design.md").split("## 工作站执行")[0],
  read("../references/design-contract.md"),JSON.stringify(catalog),
  "以下为可供布局研究的已缓存焊盘和标称参数。仅在符合当前需求时使用，允许选用表外器件。明确选用时填写 selected、block、位号、model、lcsc、package、pinMap，阻容填 valueSI。selected 仅表示方案选用，尚待原生验证。"+JSON.stringify(library),
].join("\n\n")+"\n\n自由度优先。这些检查服务于防止输出伪造和执行阶段误导，产品创意仍由模型决定。模型可以自由选择电路架构、功能分区、器件候选、测试方法和暂定参数。只有缺口会阻止理解主要功能或造成危险歧义时才追问，其余内容写入假设和待验证项，在原理图、仿真、布线或复验输出中检查。不要重复问已在原话、历史或当前设计状态回答过的主题。";
// Keep a reproducible identifier for the exact instructions, schema and gates.
// Normalize line endings so the same checkout works on Windows and Unix.
export const policy={name:"wishboard-hardware",version,digest:createHash("sha256")
  .update(JSON.stringify([instructions,schema,read("./protocol.ts"),read("./sections.ts"),read("./experience.ts"),
    read("./evidence.ts"),read("./limits.ts"),read("../references/regression.md"),read("./sourcing.ts"),
    read("../references/sourcing.md"),read("../references/product-design.md")])).digest("hex")};

function requireTrue(condition:unknown,message:string):asserts condition {
  if(!condition)throw Error(message);
}
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const line=(v:unknown,size:number):v is string=>typeof v==="string"&&!!v.trim()&&v.length<=size&&!/[\x00-\x1f\x7f]/.test(v);
// Only quotations can span several answers. A model's own fields stay single-line.
export const validQuote=(v:unknown,size:number):v is string=>typeof v==="string"&&!!v.trim()&&v.length<=size&&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|\r(?!\n)/.test(v);
export function sourceQuote(value:unknown,sources:string[],limit:number):string{
  if(!validQuote(value,limit))throw Error("模型引用的原文为空、过长或含无效字符，请重试。");
  // Restore the exact source slice, including its original line endings. Never
  // collapse spaces, remove numbering, join separate fragments or change words.
  if(sources.some(s=>s.includes(value)))return value;
  if(value.includes("\n")){
    const lf=value.replaceAll("\r\n","\n");
    for(const original of [lf,lf.replaceAll("\n","\r\n")]){
      if(original.length<=limit&&sources.some(s=>s.includes(original)))return original;
    }
  }
  throw Error("模型引用的内容与原话不一致，本轮未采用，请重试。");
}
const field=(key:unknown)=>typeof key==="string"&&Object.hasOwn(catalog.fields,key);
export function requestFor(input:Input) {
  requireTrue(plain(input)&&typeof input.request==="string"&&input.request.trim()&&input.request.length<=2000,"请提供 1 至 2000 个字符的硬件需求");
  const {request,existing,locks,history,design}=input;
  requireTrue(plain(existing)&&Object.entries(existing).every(([k,v])=>field(k)&&(typeof v==="string"||Number.isFinite(v))),"项目字段无效");
  requireTrue(Array.isArray(locks)&&locks.every(field),"锁定字段无效");
  requireTrue(Array.isArray(history)&&history.every(t=>plain(t)&&typeof t.user==="string"&&Array.isArray(t.questions)&&
    (t.decisions===undefined||Array.isArray(t.decisions)&&t.decisions.every(s=>typeof s==="string"))),"对话记录无效");
  if(design)validateDesign(design);
  const reminders=journal.recall(["intake"]).filter(r=>r.check!=="unknown").map(r=>r.action);
  const notice=reminders.length?"\n根据本机历史失误，优先复核以下事项。\n"+reminders.join("\n"):"";
  return {policy,instructions:instructions+notice,input:{existing,locks,history,request,...(design?{design}:{})},schema:outputSchema};
}

// The schema intentionally uses only this subset for compatibility with model APIs.
type Rule={type:string,enum?:string[],properties?:Record<string,Rule>,required?:string[],items?:Rule,additionalProperties?:boolean|Rule};
// The wire format is closed and all properties are required. Keep the storage
// format sparse so archived replies and prompts do not acquire null fields.
function strict(rule:Rule):object {
  if(rule.type==="array")return {type:"array",items:strict(rule.items!)};
  if(rule.type!=="object")return rule;
  if(rule.additionalProperties===true)return {type:"array",items:{
    type:"object",additionalProperties:false,required:["key","value"],
    properties:{key:{type:"string"},value:{type:["string","number","boolean"]}}}};
  const properties=Object.fromEntries(Object.entries(rule.properties!).map(([key,child])=>
    [key,rule.required?.includes(key)?strict(child):{anyOf:[strict(child),{type:"null"}]}]));
  return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};
}
export const outputSchema=strict(schema);
function sparse(rule:Rule,value:unknown):unknown{
  if(rule.type==="array"&&Array.isArray(value))return value.map(v=>sparse(rule.items!,v));
  if(rule.additionalProperties===true&&Array.isArray(value)){
    const entries=new Map<string,unknown>();
    for(const item of value){
      requireTrue(plain(item)&&Object.keys(item).length===2&&typeof item.key==="string"&&!entries.has(item.key),"模型扩展项无效或重复");
      entries.set(item.key,item.value);
    }
    return Object.fromEntries(entries);
  }
  if(!rule.properties||!plain(value))return value;
  return Object.fromEntries(Object.entries(value).flatMap(([k,v])=>{
    if(!Object.hasOwn(rule.properties!,k))return [[k,v]];
    if(v===null&&!rule.required?.includes(k))return [];
    return [[k,sparse(rule.properties![k],v)]];
  }));
}
function check(rule:Rule,value:unknown,path:string) {
  const message="模型输出格式错误，字段 "+path;
  if(rule.type==="object"){
    requireTrue(plain(value)&&(rule.required??[]).every(key=>Object.hasOwn(value,key)),message);
    const properties=rule.properties??{};
    for(const [key,v] of Object.entries(value)){
      if(Object.hasOwn(properties,key))check(properties[key],v,path+"."+key);
      else if(rule.additionalProperties===true)continue;
      else if(rule.additionalProperties&&typeof rule.additionalProperties==="object")check(rule.additionalProperties,v,path+"."+key);
      else throw Error(message+" 含额外字段");
    }
  }else if(rule.type==="array"){
    requireTrue(Array.isArray(value)&&value.length<=(path.startsWith("response.advice.design.")?256:60),message);
    value.forEach(v=>check(rule.items!,v,path+"[]"));
  }else if(rule===schema.properties.facts.items.properties.evidence||rule===schema.properties.advice.properties.decisions.items){
    // sourceQuote checks length, characters and provenance once the shape is known.
    requireTrue(typeof value==="string","模型没有提供有效的原文引用，请重试。");
  }else if(rule.type==="boolean")requireTrue(typeof value==="boolean",message);
  else if(rule.type==="number")requireTrue(typeof value==="number"&&Number.isFinite(value),message);
  else requireTrue(rule.type==="string"&&line(value,500)&&(!rule.enum||rule.enum.includes(value)),message);
}

export type Intent="consult"|"design"|"revise"|"draw"|"review"|"export";
export const isReadOnly=(intent?:Intent)=>intent==="consult"||intent==="review"||intent==="export";
type Reply={facts:{key:string,value:string,evidence:string}[],issues:string[],
  advice:{intent:Intent,summary:string,blocks:string[],questions:string[],decisions:string[],shape:string,schematicReady:boolean,design?:AiDesign}};
// Models cannot grant approval. A successful structural check is still only intake.
export function validateReply(input:Input,raw:unknown) {
  requestFor(input);
  raw=sparse(schema,raw);
  check(schema,raw,"response");
  const {facts:reported,issues,advice:a}=raw as Reply;
  // Keep a graph with a dangling terminal as a draft. The model's answer is
  // still useful and the output checker can ask for the missing connection.
  const design=validateDesign(a.design,false);
  const incompleteNet=Boolean(design?.nets.some(net=>net.endpoints.length<2));
  const ready=a.schematicReady&&!incompleteNet;
  const normalizedIssues=[...issues];
  if(a.schematicReady&&incompleteNet)
    normalizedIssues.push("设计仍有未连接网络，已保留为草稿，请在输出检查中补齐端点。");
  const facts=reported.map(f=>({...f,evidence:sourceQuote(f.evidence,[input.request],500)}));
  if(isReadOnly(a.intent))requireTrue(!facts.length&&!a.questions.length&&!ready,"只读请求不能改动需求、追问或批准绘图");
  requireTrue(normalizedIssues.length<=12&&normalizedIssues.every(s=>line(s,240))&&line(a.summary,480),"答复或问题过长");
  const changed=new Set<string>();
  for(const f of facts){
    requireTrue(line(f.value,240),"模型给出的需求值过长或格式无效");
    if(f.key==="lock")requireTrue(field(f.value),"模型返回了未知锁定字段");
    if(["points","voltageV","holes","layers","batch","budgetCny","productBudgetCny","rhErrorPct","minFlashKB"].includes(f.key))
      requireTrue(/^-?\d+(?:\.\d+)?$/.test(f.value)&&Number.isFinite(Number(f.value)),"模型数值格式错误，字段 "+f.key);
    if(f.key==="boardMm")requireTrue(/^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/.test(f.value)&&f.value.split("x").every(n=>Number(n)>0),"板框尺寸格式错误");
    changed.add(f.key);
  }
  requireTrue(a.blocks.length<=12&&new Set(a.blocks).size===a.blocks.length,"功能模块重复或超限");
  requireTrue(a.questions.length<=(input.history.length?3:5)&&a.questions.every(q=>line(q,220)),"追问过多，请合并关键问题");
  const sources=[input.request,...input.history.map(t=>t.user),...(input.history.at(-1)?.decisions??[])];
  requireTrue(a.decisions.length<=12,"设计决定数量超限");
  const decisions=a.decisions.map(d=>sourceQuote(d,sources,300));
  if(input.design&&!isReadOnly(a.intent))requireTrue(design,"模型改版缺少当前完整设计图，已保留原方案");
  if(ready){
    requireTrue(!a.questions.length&&!normalizedIssues.length,"仍有未决问题，不能声明可以绘图");
    requireTrue((input.existing.function||input.existing.features||changed.has("function")||changed.has("features"))&&
      (design||a.blocks.some(k=>!["mcu","power","usb","battery","charge"].includes(k))),"用途或输入输出模块尚未明确");
  }
  return {facts,issues:normalizedIssues,advice:{...a,schematicReady:ready,decisions,...(design?{design}:{})}};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const data=JSON.parse(readFileSync(0,"utf8").replace(/^\uFEFF/,""));
    const input=requestFor({existing:{},locks:[],history:[],...data.input}).input;
    if(process.argv[2]==="request")console.log(JSON.stringify(requestFor(input)));
    else if(process.argv[2]==="verify"){
      const response=validateReply(input,data.response);
      const locked=response.facts.filter(f=>input.locks.includes(f.key)&&String(input.existing[f.key])!==f.value);
      requireTrue(!locked.length,"涉及已锁定字段，保留原设计并交由宿主核对");
      console.log(JSON.stringify({policy,check:"intake-only",response}));
    }else throw Error("请选择 request 或 verify");
  }catch(e){
    console.error(e instanceof Error?e.message:"需求校验失败");
    process.exitCode=1;
  }
}
