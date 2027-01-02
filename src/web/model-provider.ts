import {readFileSync} from "node:fs";
import type {AgentOptions} from "../wish/codex.ts";

type ChatInput={system:string,user:string,images?:string[],notify?:(message:string)=>void};
const env=(name:string)=>process.env[name]?.trim()||undefined;
const official="https://api.openai.com/v1";
export const settingsFile=new URL("../../.local/model.json",import.meta.url);

function savedConfig(){
  try{
    const v=JSON.parse(readFileSync(settingsFile,"utf8").replace(/^\uFEFF/,""));
    if(typeof v?.model==="string"&&typeof v.baseUrl==="string")return {model:v.model,baseUrl:v.baseUrl};
  }catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return}
  throw Error("请检查 .local/model.json 的 model 和 baseUrl");
}

// Resolve a single profile. Never mix a saved gateway with an unrelated ambient API key.
export function modelConfig(options:AgentOptions={}){
  const provider=env("WISHBOARD_MODEL_PROVIDER")?.toLowerCase();
  if(provider&&provider!=="codex"&&provider!=="openai-compatible")throw Error("WISHBOARD_MODEL_PROVIDER 应为 codex 或 openai-compatible");
  const base=env("WISHBOARD_OPENAI_BASE_URL"),name=env("WISHBOARD_MODEL");
  const saved=provider||base||name?undefined:savedConfig();
  if(provider==="codex"||(!provider&&!base&&!name&&!saved))
    return {provider:"codex" as const,model:options.model||env("WISHBOARD_CODEX_MODEL")||null};
  const model=options.model??saved?.model??name??(base?undefined:env("OPENAI_MODEL"));
  if(options.effort!==undefined)throw Error("兼容接口不接受 Codex 思考深度，请刷新工作站");
  if(model!==undefined&&(typeof model!=="string"||!/^[\p{L}\p{N}_][\p{L}\p{N}._:/@+-]{0,199}$/u.test(model)))
    throw Error("无效的模型 ID");
  let url:URL;
  try{url=new URL(saved?.baseUrl??base??env("OPENAI_BASE_URL")??official)}
  catch{throw Error("模型接口根地址无效")}
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  if(url.username||url.password||url.search||url.hash||
     !(url.protocol==="https:"||local&&url.protocol==="http:"))
    throw Error("请使用 HTTPS 或本机回环 HTTP 地址，不含凭据、查询和片段");
  const baseUrl=url.href.replace(/\/+$/,"").replace(/\/chat\/completions$/,"");
  return {provider:"openai-compatible" as const,model:model||null,baseUrl};
}
export const modelProvider=()=>modelConfig().provider;
export function providerDescription(){
  const {provider,model}=modelConfig();
  return {provider,model};
}

type Config=Extract<ReturnType<typeof modelConfig>,{provider:"openai-compatible"}>;
async function request(cfg:Config,body?:object){
  const key=env("WISHBOARD_OPENAI_API_KEY")||(cfg.baseUrl===official?env("OPENAI_API_KEY"):undefined);
  if(!key&&cfg.baseUrl===official)throw Error("请在启动环境中配置 OPENAI_API_KEY");
  const timeout=Number(env("WISHBOARD_OPENAI_TIMEOUT_MS")||300000);
  if(!Number.isSafeInteger(timeout)||timeout<10000||timeout>900000)throw Error("模型超时必须为 10000 至 900000 毫秒");
  const signal=AbortSignal.timeout(body?timeout:10000);
  let res:Response,raw:string;
  try{
    res=await fetch(cfg.baseUrl+(body?"/chat/completions":"/models"),{
      method:body?"POST":"GET",signal,redirect:"error",
      headers:{...(body?{"content-type":"application/json"}:{}),...(key?{authorization:"Bearer "+key}:{})},
      body:body?JSON.stringify(body):undefined
    });
    const chunks:Buffer[]=[];
    let size=0;
    if(res.ok&&res.body)for await(const chunk of res.body){
      if((size+=chunk.length)>4*1024*1024)throw Error();
      chunks.push(Buffer.from(chunk));
    }
    else await res.body?.cancel();
    raw=Buffer.concat(chunks).toString();
  }catch{
    throw Error("模型接口"+(signal.aborted?"超时":"连接中断或响应过大")+(body?"，可能已消耗 token，未自动重发。":"，请指定 --model。"));
  }
  if(!res.ok){
    const reason=[401,403].includes(res.status)?"请检查密钥与访问权限":res.status===429?"请检查额度和频率限制":
      body?"请检查接口根地址、模型名和输入类型":"请直接指定 --model";
    throw Error("模型接口 HTTP "+res.status+"，"+reason);
  }
  try{return JSON.parse(raw)}catch{throw Error("模型服务没有返回 JSON，请检查接口根地址")}
}

export async function singleModel(cfg:Config){
  const list=(await request(cfg)).data;
  if(!Array.isArray(list)||list.length!==1||typeof list[0]?.id!=="string")
    throw Error("服务未提供唯一模型，请用 --model 指定模型名");
  return list[0].id as string;
}

export async function compatibleChat(input:ChatInput,options:AgentOptions={}){
  const cfg=modelConfig(options);
  if(cfg.provider!=="openai-compatible"||!cfg.model)throw Error("请设置 WISHBOARD_MODEL 或在模型菜单输入模型 ID");
  const content=input.images?.length?[{type:"text",text:input.user},...input.images.map(url=>({type:"image_url",image_url:{url}}))]:input.user;
  input.notify?.("正在请求模型 "+cfg.model);
  const data=await request(cfg,{model:cfg.model,messages:[
    {role:"system",content:input.system+"\n只输出一个合法 JSON 对象。"},
    {role:"user",content}
  ]});
  const choice=data?.choices?.[0],msg=choice?.message;
  if(msg?.tool_calls?.length||msg?.function_call)throw Error("模型请求调用工具，已停止处理");
  if(choice?.finish_reason&&choice.finish_reason!=="stop")throw Error("模型输出中断，请检查模型输出长度或服务限制");
  const value=msg?.content;
  const text=(typeof value==="string"?value:Array.isArray(value)?value.map(v=>typeof v?.text==="string"?v.text:"").join(""):"").trim();
  if(!text)throw Error("模型没有返回文本答复");
  const usage=data.usage;
  const count=(v:number)=>Number.isSafeInteger(v)&&v>0?v:0;
  input.notify?.("已收到模型答复，正在执行工程校验");
  let raw:unknown;
  try{raw=JSON.parse(text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)?.[1]??text)}
  catch{throw Error("兼容模型答复不是完整 JSON，未应用本次修改。")}
  return {raw,model:cfg.model,usage:{input_tokens:count(usage?.prompt_tokens),
    cached_input_tokens:count(usage?.prompt_tokens_details?.cached_tokens),output_tokens:count(usage?.completion_tokens)}};
}
