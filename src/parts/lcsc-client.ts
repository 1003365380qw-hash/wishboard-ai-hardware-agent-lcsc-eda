import childProcess from "node:child_process";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join,resolve} from "node:path";
import type {Readable} from "node:stream";
import {validTerm} from "../../skills/wishboard-hardware/scripts/sourcing.ts";

const server="lcsc-mcp", tool="get_component_details_list";
class QueryError extends Error {}

// 限制整个会话的输出，包含通知和未换行的片段。跨块的 UTF-8 交给流解码。
async function* messages(stdout:Readable) {
  let buffer="", bytes=0;
  for await(const chunk of stdout.setEncoding("utf8")) {
    bytes+=Buffer.byteLength(chunk);
    if(bytes>8*1024*1024) throw new QueryError("Codex 返回数据过大");
    buffer+=chunk;
    let end;
    while((end=buffer.indexOf("\n"))>=0) {
      const line=buffer.slice(0,end);
      buffer=buffer.slice(end+1);
      if(line.trim()) yield JSON.parse(line);
    }
  }
}

async function query(cwd:string, codes:string[], searching:boolean) {
  const child=childProcess.spawn(process.env.WISHBOARD_CODEX_BIN||"codex",["app-server"],{
    cwd, shell:false, windowsHide:true, stdio:["pipe","pipe","ignore"]
  });
  const closed=Promise.withResolvers<boolean>();
  child.once("close",()=>closed.resolve(true));
  const failed=new Promise<never>((_,reject)=>{
    child.on("error",reject);
    child.stdin.on("error",reject);
    child.stdout.on("error",reject);
  });
  const replies=messages(child.stdout);
  const send=(message:object)=>child.stdin.write(JSON.stringify({jsonrpc:"2.0",...message})+"\n");
  let nextId=0;
  async function receive(id:number) {
    while(true) {
      const {value:msg,done}=await replies.next();
      if(done || !msg || typeof msg!=="object") throw new QueryError("Codex 连接中断");
      if(typeof msg.method==="string") {
        if(msg.id!=null) send({id:msg.id,error:{code:-32601,message:"Method not found"}});
        continue;
      }
      if(msg.id!==id || msg.error!=null || msg.result==null)
        throw new QueryError("Codex 或立创 MCP 请求失败");
      return msg.result;
    }
  }
  async function call(method:string, params:object) {
    const id=++nextId;
    const timeout=Promise.withResolvers<never>();
    const timer=setTimeout(()=>timeout.reject(new QueryError("立创查询超时")),45000);
    try {
      send({id,method,params});
      return await Promise.race([receive(id),failed,timeout.promise]);
    } finally { clearTimeout(timer); }
  }

  try {
    await call("initialize",{clientInfo:{name:"wishboard",title:"WishBoard",version:"0.1.0"},
      capabilities:{experimentalApi:true}});
    send({method:"initialized",params:{}});
    const status=await call("mcpServerStatus/list",{serverName:server,detail:"toolsAndAuthOnly"});
    const entry=status.data?.find((s:{name:string})=>s.name===server);
    if(entry?.toolsError)throw new QueryError("立创商城工具加载失败，请检查商城连接后重试。");
    const method=searching?"search_components":tool,field=searching?"keyword":"product_codes";
    const schema=entry?.tools?.[method]?.inputSchema;
    if(entry?.httpUrl!=="https://agent.szlcsc.com/mcp" || !schema?.properties?.[field] ||
       !Array.isArray(schema.required) || !schema.required.includes(field))
      throw new QueryError(searching?"未找到匹配的立创商城地址或检索工具":"未找到匹配的立创 MCP 地址或批量详情工具");

    if(!codes.length)return [];
    const start=await call("thread/start",{cwd,ephemeral:true,approvalPolicy:"never",sandbox:"read-only"});
    const threadId=start.thread?.id;
    if(typeof threadId!=="string" || !threadId) throw new QueryError("无法建立 Codex 临时会话");
    const batches:unknown[]=[];
    const started=Date.now();
    for(let i=0;i<codes.length;i+=searching?1:10) {
      if(Date.now()-started>90000)throw new QueryError("商城查询超时，未合并不完整结果。");
      const args=searching?{keyword:codes[i],page_size:8,on_sale_only:true}:{product_codes:codes.slice(i,i+10)};
      const result=await call("mcpServer/tool/call",{threadId,server,tool:method,arguments:args});
      if(searching&&result.isError){batches.push(null);continue}
      if(result.isError) throw new QueryError("立创批量详情工具调用失败");
      const data=result.structuredContent??JSON.parse(result.content[0].text);
      if(searching){batches.push(data);continue}
      if(data?.ok!==true) throw new QueryError("立创批量详情查询失败");
      batches.push(data);
    }
    return batches;
  } finally {
    child.stdin.end();
    // 子进程或其继承的管道未关闭时，也要结束等待。
    const timer=setTimeout(()=>closed.resolve(false),1000);
    if(!await closed.promise) {
      child.stdin.destroy();
      child.stdout.destroy();
      child.kill("SIGKILL");
      child.unref();
    }
    clearTimeout(timer);
  }
}

export async function queryLcsc(codes:string[]):Promise<unknown[]> {
  const input=Array.isArray(codes)?[...codes]:[];
  if(!input.length || new Set(input).size!==input.length ||
     input.some(code=>typeof code!=="string" || !/^C[1-9]\d{0,11}$/.test(code)))
    throw new QueryError("请提供非空、无重复的立创 C 编号列表");
  return isolated(input,false);
}

// Check tool availability before paying for a model-generated search plan.
// No keywords, project data, model threads or product requests are needed.
export async function checkLcscSearch(){
  await isolated([],true);
}
export async function searchLcsc(terms:string[]){
  if(!Array.isArray(terms)||terms.length>48||!terms.every(validTerm))throw new QueryError("商城检索词无效");
  return terms.length?isolated([...terms],true):[];
}
async function isolated(input:string[],searching:boolean){
  try {
    const temp=resolve(tmpdir());
    const cwd=await mkdtemp(join(temp,"wishboard-lcsc-"));
    if(dirname(resolve(cwd))!==temp) throw new QueryError("临时目录路径异常");
    try { return await query(cwd,input,searching); }
    finally { await rm(cwd,{recursive:true,force:true,maxRetries:3}); }
  } catch(error) {
    // 外部异常可能含配置、进程路径、工具原文或 JSON 片段。
    if(error instanceof QueryError) throw error;
    throw new QueryError("立创查询失败，请检查 Codex 和立创 MCP 是否可用");
  }
}
