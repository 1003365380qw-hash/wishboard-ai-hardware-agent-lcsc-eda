import test from "node:test";
import assert from "node:assert/strict";
import {createServer as http} from "node:http";
import {once} from "node:events";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {compatibleChat,modelConfig,providerDescription} from "../src/web/model-provider.ts";
import {discuss,structuredTurn,readQuota} from "../src/web/codex-client.ts";
import {emptyState} from "../src/wish/analyze.ts";
import {createServer} from "../src/web/server.ts";
import {choosePreference,modelLabel} from "../src/web/public/model-menu.js";

const env=process.env;
function restore(backup:NodeJS.ProcessEnv){
  for(const k of Object.keys(env))if(!(k in backup))delete env[k];
  Object.assign(env,backup);
}
const model="org/qwen:14b";
const note={facts:[],issues:[],advice:{intent:"consult",summary:"请先核对输入范围。",
  questions:[],blocks:[],shape:"wide",decisions:[],schematicReady:false}};
const root=fileURLToPath(new URL("../",import.meta.url));

test("配置不串用 Codex 缓存、远程凭据与模型参数",async t=>{
  const backup={...env};
  t.after(()=>{restore(backup)});
  env.WISHBOARD_MODEL_PROVIDER="openai-compatible";
  env.WISHBOARD_MODEL=model;
  env.WISHBOARD_OPENAI_BASE_URL="http://localhost:4444/v1/chat/completions/";
  assert.deepEqual(modelConfig(),{provider:"openai-compatible",model,baseUrl:"http://localhost:4444/v1"});
  assert.throws(()=>modelConfig({model:{} as string}));
  assert.throws(()=>modelConfig({effort:"low"}));
  const state={provider:providerDescription(),models:[]};
  assert.match(modelLabel(state),/org\/qwen:14b/);
  assert.equal(choosePreference(state,model,"high").effort,"");
  for(const unsafe of ["http://localhost.example/v1","http://127.0.0.1@remote.example","https://user:key@example.org","https://example.org/v1?key=abc"]){
    env.WISHBOARD_OPENAI_BASE_URL=unsafe;
    assert.throws(()=>modelConfig(),/HTTPS/);
  }
  env.WISHBOARD_MODEL_PROVIDER="typo";
  assert.throws(()=>modelConfig(),/WISHBOARD_MODEL_PROVIDER/);
  env.WISHBOARD_MODEL_PROVIDER="codex";
  assert.equal(modelConfig().provider,"codex");
});

test("一键部署、工作站和命令行使用兼容模型，错误不重发、不回显密钥",async t=>{
  const backup={...process.env};
  t.after(()=>{restore(backup)});
  const requests:any[]=[];
  let answer:any=note,status=200;
  const endpoint=http(async(req,res)=>{
    if(req.url==="/v1/models")return res.end(JSON.stringify({data:[{id:model}]}));
    let raw="";
    for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    requests.push({body,url:req.url,auth:req.headers.authorization});
    if(status!==200){
      res.writeHead(status);
      return res.end(JSON.stringify({error:{message:"sensitive-value"}}));
    }
    const content=body.messages[1].content==='{"ok":true}'?{ok:true}:answer;
    res.end(JSON.stringify({choices:[{finish_reason:"stop",message:{content:JSON.stringify(content)}}],
      usage:{prompt_tokens:10,completion_tokens:7,prompt_tokens_details:{cached_tokens:2}}}));
  });
  const web=createServer();
  const listen=async(server:typeof web)=>{
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    t.after(()=>{server.close()});
    return "http://127.0.0.1:"+(server.address() as {port:number}).port;
  };
  const base=await listen(endpoint)+"/v1";
  const site=await listen(web);
  const vars=process.env;
  vars.WISHBOARD_MODEL_PROVIDER="openai-compatible";
  vars.WISHBOARD_OPENAI_BASE_URL=base;
  vars.OPENAI_API_KEY="other-service";
  vars.WISHBOARD_CODEX_BIN="no-such-cli";
  for(const key of ["WISHBOARD_MODEL","WISHBOARD_OPENAI_API_KEY","OPENAI_MODEL","WISHBOARD_OPENAI_TIMEOUT_MS"])delete vars[key];
  const run=(...args:string[])=>promisify(execFile)(process.execPath,args,{cwd:root,env:{...vars},timeout:30000,windowsHide:true});
  const probe=await run("scripts/deploy.ts","--check","--base-url",base);
  assert.match(probe.stdout,/HTTP OK/);
  assert.equal(requests.length,1);
  assert.equal(requests[0].auth,undefined);
  assert.equal(requests[0].body.model,model);
  assert.equal(requests[0].url,"/v1/chat/completions");
  vars.WISHBOARD_MODEL=model;
  vars.WISHBOARD_OPENAI_API_KEY="sensitive-value";
  const setup=await (await fetch(site+"/api/setup")).json();
  assert.deepEqual(setup.models,[]);
  assert.deepEqual(setup.provider,{provider:"openai-compatible",model});
  assert.doesNotMatch(JSON.stringify(setup),/sensitive-value|127\.0\.0\.1/);
  assert.deepEqual((await readQuota()).windows,[]);
  const query="请问改用 12V 供电有什么影响？";
  const result=await discuss(query,emptyState("测试"),{},[]);
  assert.equal(result.extraction.advice?.summary,note.advice.summary);
  assert.equal(result.usage.cached_input_tokens,2);
  assert.equal(requests.at(-1).auth,"Bearer sensitive-value");
  assert.ok(requests.at(-1).body.messages[0].content.includes("原理图必须按功能分区"));
  assert.equal(JSON.parse(requests.at(-1).body.messages[1].content).request,query);
  assert.match((await run("src/cli.ts","wish","--ai","--json",query)).stdout,/请先核对输入范围/);
  const pic="data:image/png;base64,AAAA";
  await structuredTurn({query},{model:"other/name"},"规则",{type:"object"},[pic]);
  assert.equal(requests.at(-1).body.model,"other/name");
  assert.equal(requests.at(-1).body.messages[1].content[1].image_url.url,pic);
  answer={...note,extra:true};
  await assert.rejects(discuss(query,emptyState("测试"),{},[]),/校验/);
  status=401;
  const before=requests.length;
  await assert.rejects(compatibleChat({system:"",user:""}),e=>/401/.test(String(e))&&!String(e).includes("sensitive-value"));
  assert.equal(requests.length,before+1);
});
