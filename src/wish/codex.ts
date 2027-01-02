import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmdirSync, writeFileSync, unlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isField, numbers, type Extraction, type Fact, type State } from "./types.ts";
import {policy,requestFor,schema,outputSchema,sourceQuote,validQuote,validateReply,type Intent,type Turn} from "../../skills/wishboard-hardware/scripts/protocol.ts";
export type {Turn} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {blockLabels} from "./ideas.ts";
import {visibleQuestions} from "./brief.ts";
import {validateDesign} from "./design.ts";

const allowed = schema.properties.facts.items.properties.key.enum;
export type AgentOptions={model?:string,effort?:string};
// Scoped to these child processes. Leave other Codex projects and account defaults alone.
export const transportArgs=["-c",'model_provider="wishboard_http"',
  "-c",'model_providers.wishboard_http={name="OpenAI HTTPS",wire_api="responses",requires_openai_auth=true,supports_websockets=false}'];
const known=new Set(["none","minimal","low","medium","high","xhigh","max","ultra","persistent"]);
const modelId=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
export function modelList() {
  const list:{id:string,efforts:string[],preferred:string}[]=[];
  try {
    const home=process.env.CODEX_HOME||join(homedir(),".codex");
    const data=JSON.parse(readFileSync(join(home,"models_cache.json"),"utf8"));
    for(const entry of data.models) {
      if(entry.visibility!=="list"||!modelId.test(entry.slug)||typeof entry.slug!=="string")continue;
      const efforts:string[]=(entry.supported_reasoning_levels??[]).map((x:{effort:string})=>x.effort)
        .filter((v:string)=>known.has(v));
      list.push({id:entry.slug,efforts,preferred:efforts.includes(entry.default_reasoning_level)?entry.default_reasoning_level:""});
    }
  }catch{ /* 没有缓存时允许输入账号可用的模型 ID，由 CLI 校验。 */ }
  return list;
}
export function agentArgs(options:AgentOptions) {
  const {model,effort}=options, args:string[]=[];
  if(model!==undefined && (typeof model!=="string"||!modelId.test(model)))throw Error("无效的模型 ID");
  if(effort!==undefined && (!known.has(effort)||!model))throw Error("请先选择模型，再选择有效的思考深度");
  if(model){
    const models=modelList(),entry=models.find(m=>m.id===model);
    if(models.length&&!entry)throw Error("模型列表已变化，请重新选择本机可用模型");
    if(entry&&effort&&!entry.efforts.includes(effort))throw Error("所选模型不支持此思考深度");
    args.push("--model",model);
    if(effort)args.push("-c",'model_reasoning_effort="'+effort+'"');
  }
  return args;
}

export function intakeRequest(text:string, prior:State, history:Turn[]=[]) {
  // Numbered replies must refer to the same list the user saw in chat.
  const turns=history.map(t=>({...t,questions:visibleQuestions(t.questions)}));
  return requestFor({existing:prior.fields,locks:prior.locks,history:turns,request:text,design:prior.design});
}
export function modelPrompt(text:string, prior:State, history:Turn[]=[]) {
  const {instructions,input}=intakeRequest(text,prior,history);
  return instructions+"\n"+JSON.stringify(input);
}

function clean(v: unknown, size:number): v is string {
  return typeof v==="string" && v.length>0 && v.length<=size && v.trim()!=="" && !/[\u0000-\u001f\u007f]/.test(v);
}

// 模型返回值始终当作不可信输入。不能用它指定文件路径、执行命令或移除锁。
export function decodeModel(raw:unknown, text:string):Extraction {
  if (!raw || typeof raw!=="object") throw Error("模型输出不是需求对象");
  const {facts,issues}=raw as Record<string,unknown>;
  if (!Array.isArray(facts) || facts.length>60 || !Array.isArray(issues) || issues.length>12 ||
      issues.some(v=>!clean(v,240))) throw Error("模型输出格式异常");
  const parsed:Fact[]=[];
  for (const f of facts) {
    if (!f || !allowed.includes(f.key) || !clean(f.value,240)) throw Error("模型事实字段无效，请重试");
    const evidence=sourceQuote(f.evidence,[text],500);
    let value=f.value.trim();
    if(f.key==="lock" && !isField(value)) throw Error("模型返回了未知锁定字段");
    if(numbers.has(f.key)) {
      if (!/^-?\d+(?:\.\d+)?$/.test(value)) throw Error("模型数值格式错误");
      value=Number(value);
    }
    parsed.push({key:f.key,value,evidence});
  }
  const advice=(raw as {advice?:unknown}).advice;
  if(advice===undefined)return {facts:parsed,issues};
  if(!advice||typeof advice!=="object")throw Error("模型建议格式异常");
  const {summary,questions,shape,blocks,decisions,schematicReady,intent,design:rawDesign}=advice as Record<string,unknown>;
  if(intent!==undefined&&(typeof intent!=="string"||!schema.properties.advice.properties.intent.enum.includes(intent)))throw Error("未知任务类型");
  if(schematicReady!==undefined&&typeof schematicReady!=="boolean")throw Error("原理图准备状态格式异常");
  if(questions!==undefined&&(!Array.isArray(questions)||questions.length>10||questions.some(q=>!clean(q,220))))
    throw Error("模型问题格式异常，请重试");
  const batch=Array.isArray(questions)?[...new Set<string>(questions)].slice(0,5):undefined;
  const question=batch?batch[0]??"":(advice as Record<string,unknown>).question;
  if(decisions!==undefined&&(!Array.isArray(decisions)||decisions.length>12||decisions.some(d=>!validQuote(d,300))))
    throw Error("模型决策格式异常，请重试");
  if(!clean(summary,480)||(question!==""&&!clean(question,220))||
      typeof shape!=="string"||!["disc","square","wide","long"].includes(shape)||
      !Array.isArray(blocks)||blocks.length>16||blocks.some(k=>typeof k!=="string"))
    throw Error("模型方案格式异常，请重试");
  // Decode the model's graph as a draft first. A single dangling terminal is
  // useful design information and must not discard the whole turn. Promote it
  // to ready only after the graph has at least two endpoints per net.
  const design=validateDesign(rawDesign,false);
  const openNets=design?.nets.filter(net=>net.endpoints.length<2)??[];
  const incompleteNet=openNets.length>0;
  const acceptedReady=Boolean(schematicReady)&&!incompleteNet;
  const decodedIssues=[...issues];
  if(Boolean(schematicReady)&&incompleteNet)
    decodedIssues.push("已保留草稿。未连接网络 "+openNets.slice(0,3).map(net=>net.name).join("、")+
      (openNets.length>3?" 等":"")+" 缺少另一端。可以直接回复「帮我把没接好的地方补齐再画图」。");
  return {facts:parsed,issues:decodedIssues,advice:{summary,question,...(batch?{questions:batch}:{}),shape,blocks:blocks.filter(k=>Object.hasOwn(blockLabels,k)),
    ...(intent?{intent:intent as Intent}:{}),
    ...(typeof schematicReady==="boolean"?{schematicReady:acceptedReady}:{}),...(Array.isArray(decisions)?{decisions}:{}),...(design?{design}:{} )}};
}

export function decisionQuotes(candidates:string[],text:string,history:Turn[]){
  const sources=[text,...history.map(t=>t.user),...(history.at(-1)?.decisions??[])];
  return [...new Set(candidates.filter(d=>sources.some(s=>s.includes(d))))].slice(0,12);
}

export function readEvents(stream:string,text:string,input?:ReturnType<typeof intakeRequest>["input"]) {
  let data, usage;
  for (const line of stream.trim().split(/\r?\n/)) {
    if(!line.trim()) continue;
    const e=JSON.parse(line);
    if (e.type==="turn.failed") throw Error("Codex 本轮分析失败");
    if(["command_execution","mcp_tool_call","web_search","file_change"].includes(e.item?.type))
      throw Error("需求分析不应调用工具，已停止采用本次输出");
    if(e.type==="item.completed" && e.item?.type==="agent_message") data=e.item.text;
    if(e.type==="turn.completed" && e.usage) {
      const {input_tokens, cached_input_tokens, output_tokens}=e.usage;
      usage={input_tokens,cached_input_tokens,output_tokens};
    }
  }
  if (!data || !usage) throw Error("没有收到 Codex 的完整需求，请检查登录和网络");
  const raw=JSON.parse(data);
  return { extraction:decodeModel(input?validateReply(input,raw):raw,text),usage };
}

// Legacy records can still be inspected with validateReply. A new model
// response must never silently select the old product template pipeline.
export function requireLiveDesign(extraction:Extraction){
  const a=extraction.advice;
  if(a&&!a.design&&(a.intent==="design"||a.intent==="revise"||a.intent==="draw"))
    throw Error("AI 设计缺少本轮完整功能块、网络与测试，请返回 design。信息不足时保留待确认项。");
  return extraction;
}

export function withCodex(text:string, prior:State, options:AgentOptions={},history:Turn[]=[]) {
  const requested=agentArgs(options);
  const cwd=mkdtempSync(join(tmpdir(),"wishboard-intake-"));
  const format=join(cwd,"format.json");
  try {
    writeFileSync(format,JSON.stringify(outputSchema),{flag:"wx"});
    const started=Date.now();
    const args=[
      "exec","--ephemeral","--skip-git-repo-check","--sandbox","read-only","--ignore-user-config",...transportArgs,
      "--no-subagents","--disable","shell_tool","--disable","apps","--disable","plugins",
      "-c",'web_search="disabled"',"-c",'approval_policy="never"',
      "--json","--output-schema",format,"-",
    ];
    const selected=options.model||process.env.WISHBOARD_CODEX_MODEL;
    if(requested.length)args.splice(1,0,...requested);
    else if(selected) args.splice(1,0,"--model",selected);
    const r=spawnSync(process.env.WISHBOARD_CODEX_BIN || "codex",args,{
      cwd, input:modelPrompt(text,prior,history), encoding:"utf8", shell:false,windowsHide:true,
      timeout:240000,maxBuffer:4*1024*1024,
    });
    if(r.error) throw Error("Codex CLI 无法运行或已超时，请检查 codex --version 与 PATH");
    if(r.status!==0) {
      const reason=r.stderr.match(/(?:error:|ERROR:|unexpected argument)[^\r\n]{0,160}/i)?.[0];
      throw Error("Codex 分析未完成，请检查 codex login status、CLI 版本和网络。"+(reason||""));
    }
    const result=readEvents(r.stdout,text,intakeRequest(text,prior,history).input);
    requireLiveDesign(result.extraction);
    if(!result.extraction.advice)throw Error("模型没有返回本轮设计答复，需求未保存，请重试。");
    const advice=result.extraction.advice;
    advice.decisions=decisionQuotes(advice.decisions??[],text,history);
    const model=r.stderr.match(/^model:\s*([\w.\-]+)/mi)?.[1] ?? selected ?? null;
    return {...result, policy, elapsedMs:Date.now()-started,model,requestedEffort:options.effort??null};
  } finally {
    try { unlinkSync(format);rmdirSync(cwd); } catch { /* 不递归清除 CLI 产生的其他内容。 */ }
  }
}
