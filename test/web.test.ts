import assert from "node:assert/strict";
import {EventEmitter,once} from "node:events";
import childProcess,{spawn} from "node:child_process";
import {syncBuiltinESMExports} from "node:module";
import {PassThrough} from "node:stream";
import {fileURLToPath} from "node:url";
import {createServer as tcpServer} from "node:net";
import {mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,writeFileSync} from "node:fs";
import {get as httpGet} from "node:http";
import {tmpdir} from "node:os";
import {basename, dirname, join} from "node:path";
import test, {type TestContext} from "node:test";
import {createServer} from "../src/web/server.ts";
import {answer,checkRuntimeVersion} from "../src/web/api.ts";
import {policy} from "../skills/wishboard-hardware/scripts/protocol.ts";
import {available} from "../src/schematic/build.ts";
import {bill} from "../src/parts/csv.ts";
import {dialog,context,saveAnswer,savePartAnswer,wantsSheet} from "../src/wish/dialog.ts";
import {decodeModel} from "../src/wish/codex.ts";
import {quotaSnapshot} from "../src/web/codex-client.ts";
import quote from "../examples/parts/tiers-demo.json" with {type:"json"};

async function workbench(t:TestContext) {
  const cwd=process.cwd(), temp=realpathSync(tmpdir());
  const root=mkdtempSync(join(temp,"wishboard-web-"));
  const server=createServer();
  t.after(async()=>{
    if(server.listening) {
      const closed=once(server,"close");
      server.close();
      server.closeAllConnections();
      await closed;
    }
    process.chdir(cwd);
    assert.equal(dirname(realpathSync(root)),temp);
    assert.ok(basename(root).startsWith("wishboard-web-"));
    rmSync(root,{recursive:true,maxRetries:3});
  });
  process.chdir(root);
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();
  assert.ok(address && typeof address!=="string");
  const base="http://127.0.0.1:"+address.port;
  const request=(path:string,init?:RequestInit)=>fetch(base+path,init);
  async function json(path:string,data?:object,status=200) {
    const res=await request(path,data?{method:"POST",headers:{"Content-Type":"application/json",Origin:base},
      body:JSON.stringify(data)}:undefined);
    const result=await res.json();
    assert.equal(res.status,status,path+" "+(result.error||""));
    if(status>=400) assert.equal(typeof result.error,"string");
    return result;
  }
  return {base,request,json};
}

test("参考图与零件选择随同一条聊天保存，项目重开保留局部修改，商城查询拒绝空词",async t=>{
  const {json,request}=await workbench(t);
  const project="桌面夜灯",d=dialog(project);
  const saved=saveAnswer(d,context(d,project).prior,project,[],{
    facts:[{key:"product",value:project,evidence:project}],issues:[],
    advice:{intent:"design",shape:"wide",summary:"已记录。",blocks:["led"],question:""}
  });
  assert.ok(saved.saved);
  const bytes=Buffer.from([255,216,255,...Array(40).fill(0),255,217]);
  const images=["data:image/jpeg;base64,"+bytes.toString("base64")];
  const patch={profile:"case",edits:{base:{color:"#006655"}}};
  const result=savePartAnswer(dialog(project),"按图改色","已修改。",{images,targets:["底壳"]},patch);
  assert.equal(result.versions.length,0);
  assert.deepEqual(dialog(project).run?.partDesign,patch);
  const turn=result.chat.at(-1)!;
  assert.deepEqual(turn.targets,["底壳"]);
  assert.equal(turn.images?.length,1);
  const url=turn.images![0],res=await request(url);
  assert.equal(res.headers.get("content-type"),"image/jpeg");
  assert.deepEqual(Buffer.from(await res.arrayBuffer()),bytes);
  assert.equal((await request(url.replace("n=0","n=1"))).status,404);
  await json("/api/candidates",{term:" "},400);
});

test("洗菜机长答复持续生成时不截断，停滞时中断原轮，重复提交不再调用模型",async t=>{
  await workbench(t);
  const payload={project:"自动洗菜机",anchor:"",text:"家用小型洗菜機，由你推薦，一鍵進水、清洗、排水"};
  const calls:string[]=[],progress:string[]=[];
  let post:(method:string,data:object)=>void;
  let killed=0;
  let connect=true;
  const stub=t.mock.method(childProcess,"spawn",()=>{
    const stdin=new PassThrough(),stdout=new PassThrough(),stderr=new PassThrough();
    const write=(data:object)=>stdout.write(JSON.stringify(data)+"\n");
    post=(method,data)=>{write({method,params:{threadId:"washer",...data}})};
    stdin.on("data",chunk=>{
      const p=JSON.parse(chunk.toString());
      if(p.id===1&&connect)write({id:1,result:{}});
      if(p.id===2)write({id:2,result:{thread:{id:"washer"}}});
      if(p.method==="turn/start"){
        calls.push(p.method);
        write({id:p.id,result:{turn:{id:"active"}}});
      }
      if(p.method==="turn/interrupt"){
        assert.deepEqual(p.params,{threadId:"washer",turnId:"active"});
        calls.push(p.method);
      }
    });
    return Object.assign(new EventEmitter(),{stdin,stdout,stderr,pid:1,exitCode:0,kill(){killed++;stdout.end()}});
  });
  syncBuiltinESMExports();
  t.after(()=>{stub.mock.restore();syncBuiltinESMExports()});
  t.mock.timers.enable({apis:["setTimeout"]});
  const tick=async(ms:number)=>{t.mock.timers.tick(ms);await new Promise<void>(done=>setImmediate(done))};
  const slow=answer(payload,s=>progress.push(s));
  await tick(0);
  await assert.rejects(answer(payload),/重复提交/);
  await tick(200000);
  post!("item/agentMessage/delta",{delta:"{"});
  await tick(0);
  await tick(200000);
  assert.equal(killed,0);
  post!("item/completed",{item:{type:"agentMessage",text:JSON.stringify({facts:[],issues:[],advice:{
    intent:"consult",summary:"建议先确认水源。",questions:[],decisions:[],blocks:[],shape:"wide",schematicReady:false
  }})}});
  post!("turn/completed",{turn:{status:"completed"}});
  await slow;
  assert.deepEqual(calls,["turn/start"]);
  const stalled=assert.rejects(answer({...payload,project:"排水控制"},s=>progress.push(s)),/超时.*42 tokens.*未自动重发/);
  await tick(0);
  post!("thread/tokenUsage/updated",{tokenUsage:{last:{inputTokens:30,outputTokens:12,cachedInputTokens:8}}});
  await tick(0);
  assert.ok(progress.some(s=>s.includes("42 tokens")));
  await tick(299000);
  post!("account/rateLimits/updated",{});
  await tick(0);
  await tick(1000);
  await tick(1500);
  await stalled;
  assert.equal(killed,1);
  assert.deepEqual(calls,["turn/start","turn/start","turn/interrupt"]);
  const limit=assert.rejects(answer({...payload,project:"长时间生成"}),/15 分钟.*尚未收到用量/);
  await tick(0);
  for(let i=0;i<4;i++){
    await tick(200000);
    post!("item/agent_message/delta",{delta:" "});
    await tick(0);
  }
  await tick(100000);
  await tick(1500);
  await limit;
  connect=false;
  const disconnected=assert.rejects(answer({...payload,project:"未连接"}),/尚未发送模型请求/);
  await tick(180000);
  await disconnected;
  assert.deepEqual(calls.slice(3),["turn/start","turn/interrupt"]);
});

test("一条短答确认两项，模型格式错误原线程只修正一次，不重问、不多存聊天或版本",async t=>{
  const {json}=await workbench(t);
  const project="舞台提示灯",first="舞台提示燈，藍牙和有線控制亮度，防水，成本50塊";
  const d=dialog(project);
  const wire="有線控制希望採用外接線控按鍵，還是串口？";
  const budget="50元成本上限尚未明確是單板還是整機成本。";
  const before=saveAnswer(d,context(d,project).prior,first,[],{
    facts:[{key:"product",value:"舞台提示燈",evidence:"舞台提示燈"},
      {key:"function",value:"藍牙和有線控制亮度",evidence:"藍牙和有線控制亮度"},
      {key:"features",value:"防水，成本上限50元，費用範圍待確認",evidence:first},
      {key:"budgetCny",value:50,evidence:"50塊"}],
    issues:["有線控制的具體實現方式尚未確定，影響防水。",budget],
    advice:{intent:"design",shape:"wide",summary:"需要确认控制和成本。",blocks:["led","wireless"],
      questions:[wire],question:wire,schematicReady:false}
  });
  assert.ok("chat" in before);
  assert.deepEqual(before.chat.at(-1)?.questions,[wire,budget]);
  assert.equal(dialog(project).chat.at(-1)?.questions.length,3);
  const text="1. 採用外接線控按鍵，50塊包含所有成本";
  const payload={text,project,anchor:before.anchor};
  const calls:number[]=[];
  let retryValid=false;
  const stub=t.mock.method(childProcess,"spawn",()=>{
    const stdin=new PassThrough(),stdout=new PassThrough(),stderr=new PassThrough();
    const proc=Object.assign(new EventEmitter(),{stdin,stdout,stderr,pid:1,exitCode:0,kill(){}});
    const post=(data:unknown)=>stdout.write(JSON.stringify(data)+"\n");
    stdin.on("data",chunk=>{
      const p=JSON.parse(chunk.toString());
      if(p.id===1)post({id:1,result:{}});
      if(p.id===2)post({id:2,result:{model:"test-double",thread:{id:"test"}}});
      if(p.method!=="turn/start")return;
      calls.push(p.id);
      assert.equal(p.params.threadId,"test");
      assert.equal(p.params.outputSchema.properties.facts.items.properties.key.enum.includes("delta"),false);
      if(p.id===3){
        const input=JSON.parse(p.params.input[0].text);
        assert.equal(input.request,text);
        assert.deepEqual(input.history.at(-1).questions,[wire,budget]);
      }else assert.match(p.params.input[0].text,/格式修正/);
      const facts=p.id===4&&retryValid?
        [{key:"controls",value:"外接線控按鍵",evidence:"採用外接線控按鍵"},
         {key:"productBudgetCny",value:"50",evidence:"50塊包含所有成本"}]:
        [{key:"delta",value:"外接線控按鍵",evidence:"外接線控按鍵"}];
      const reply={facts,issues:[],advice:{intent:"design",shape:"wide",summary:"藍牙保留，加外接線控。整機上限50元，成本待核算。",
        blocks:["button","wireless","led"],questions:[],decisions:[],schematicReady:true,
        design:{version:1,title:"藍牙燈",purpose:"線控與藍牙點燈",rails:[],blocks:[
          {id:"button",key:"button",title:"線控輸入",interfaces:["OUT"]},
          {id:"radio",key:"wireless",title:"藍牙控制",interfaces:["KEY","LED"]},
          {id:"light",key:"led",title:"燈光輸出",interfaces:["IN"]}],
          nets:[{name:"KEY",purpose:"按鍵",endpoints:["button.OUT","radio.KEY"]},
            {name:"LED",purpose:"亮燈",endpoints:["radio.LED","light.IN"]}],
          tests:[{id:"press",name:"點亮",stimulus:"按下",observe:"燈",criterion:"亮起"}]}}};
      post({id:p.id,result:{}});
      post({method:"thread/tokenUsage/updated",params:{threadId:"test",tokenUsage:{last:{inputTokens:20,cachedInputTokens:0,outputTokens:5}}}});
      post({method:"item/completed",params:{threadId:"test",item:{type:"agentMessage",text:JSON.stringify(reply)}}});
      post({method:"turn/completed",params:{threadId:"test",turn:{status:"completed"}}});
    });
    return proc;
  });
  syncBuiltinESMExports();
  t.after(()=>{stub.mock.restore();syncBuiltinESMExports()});
  const bad=await json("/api/chat",payload,400);
  assert.match(bad.error,/输入已保留/);
  assert.doesNotMatch(bad.error,/delta/);
  assert.deepEqual(calls,[3,4]);
  assert.equal(dialog(project).anchor,before.anchor);
  assert.ok((await json("/api/experience")).open);
  retryValid=true;
  const saved=await json("/api/chat",payload);
  assert.deepEqual(calls,[3,4,3,4]);
  assert.ok(saved.saved&&saved.draft&&saved.drawing?.ready);
  assert.equal(saved.chat.length,2);
  assert.equal(saved.versions.length,0);
  assert.deepEqual(saved.chat.at(-1).questions,[]);
  const {state,metrics}=saved.run;
  assert.equal(metrics.timing.corrections,1);
  assert.equal(metrics.usage.output_tokens,10);
  assert.equal(state.fields.productBudgetCny,50);
  assert.equal(state.fields.budgetCny,undefined);
  assert.equal(state.fields.batch,undefined);
  assert.equal(state.fields.controls,"外接線控按鍵");
  assert.match(state.fields.function,/藍牙/);
  assert.equal(state.fields.features,"防水");
  const log=await json("/api/experience");
  assert.equal(log.open,0);
  assert.ok(log.retested);
});

test("桌面宿主自动避开被占用的端口，宿主退出时释放自己的监听", {timeout:20000},async t=>{
  const blocker=tcpServer();
  // 用户可能已打开工作站，此时保留原服务，不关闭它。
  try {
    blocker.listen(4177,"127.0.0.1");
    await once(blocker,"listening");
    t.after(()=>{blocker.close()});
  }catch(e){assert.equal((e as NodeJS.ErrnoException).code,"EADDRINUSE")}
  const child=spawn(process.execPath,[fileURLToPath(new URL("../src/web/server.ts",import.meta.url))],{
    env:{...process.env,WISHBOARD_DESKTOP:"1"},windowsHide:true,stdio:"pipe"
  });
  const exit=once(child,"exit");
  t.after(()=>{child.stdin.end()});
  const [line]=await Promise.race([once(child.stdout,"data"),exit.then(()=>{throw Error("工作站未启动")})]);
  const url=String(line).trim().split(" ")[1];
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.notEqual(new URL(url).port,"4177");
  assert.equal((await fetch(url+"agent.js")).status,200);
  const setup=await (await fetch(url+"api/setup")).json();
  assert.ok(Array.isArray(setup.models));
  assert.equal(setup.agentVersion,policy.version);
  assert.doesNotThrow(()=>checkRuntimeVersion(setup.agentVersion));
  assert.throws(()=>checkRuntimeVersion("0.0.0"),/本次未发送/);
  child.stdin.end();
  assert.equal((await exit)[0],0);
  await assert.rejects(fetch(url));
});

test("工程 Agent 区分当前可生成的方案与锁定位置的设计，进度按任务隔离",async t=>{
  const {json}=await workbench(t);
  const ready=await json("/api/parts",{demo:"atelier"});
  assert.equal(ready.engineeringBlocks.length,ready.report.options.length);
  assert.equal(ready.engineeringBlocks[0],"");
  const locked=await json("/api/parts",{demo:"dual"});
  assert.match(locked.engineeringBlocks[0],/保留约束/);
  assert.deepEqual(await json("/api/progress?id=other"),{steps:[]});
});

test("原理图流按选型输出真实引线，最终报告与事件可核对，失败不提供工程下载", {skip:!available()},async t=>{
  const {request,json}=await workbench(t);
  async function stream(demo:string,engineering:boolean) {
    const selected=await json("/api/parts",{demo});
    const res=await request("/api/schematic",{method:"POST",
      headers:{"Content-Type":"application/json",Accept:"application/x-ndjson"},
      body:JSON.stringify({selection:selected.files["selection.json"],index:0,engineering,official:engineering})
    });
    assert.match(res.headers.get("Content-Type")!,/^application\/x-ndjson/);
    return (await res.text()).trim().split("\n").map(line=>JSON.parse(line));
  }
  const output=await stream("atelier",false);
  const frames=output.filter(e=>e.frame?.kind==="part").map(e=>e.frame);
  const reply=output.at(-1).result;
  assert.equal(frames.length,reply.info.parts);
  assert.deepEqual(output.find(e=>e.frame?.kind==="plan").frame.sections,reply.info.sections);
  assert.equal(frames.flatMap(f=>f.leads).length,reply.info.wires);
  assert.equal(new Set(frames.flatMap(f=>f.leads).map(l=>l.net)).size,reply.info.nets);
  assert.ok(output.every(e=>!e.error));
  const failed=await stream("dual",true);
  assert.match(failed.at(-1).error,/保留约束/);
  assert.ok(failed.every(e=>!e.result));
});

test("工作台仅响应本机同源的合法请求，不公开磁盘路径",async t=>{
  const {base,request,json}=await workbench(t);
  const js=await request("/board.js");
  assert.equal(js.status,200);
  assert.match(js.headers.get("content-type")!,/javascript/);
  assert.match(js.headers.get("content-security-policy")!,/frame-ancestors 'none'/);
  assert.equal(js.headers.get("access-control-allow-origin"),null);
  await js.text();
  for(const path of ["/server.ts","/.local/settings.json","/api/files/unknown/report.html","/docs/m2/drybox-ai-3.json"])
    await json(path,undefined,404);
  const hostStatus=await new Promise<number|undefined>((resolve,reject)=>{
    httpGet(base+"/api/projects",{headers:{Host:"external.test"}},res=>{
      res.resume();
      resolve(res.statusCode);
    }).once("error",reject);
  });
  assert.equal(hostStatus,403);
  const post=(body:string,headers:Record<string,string>={})=>request("/api/wish",{
    method:"POST",headers:{"Content-Type":"application/json",...headers},body,
  });
  assert.equal((await post("{}",{Origin:"http://external.test"})).status,403);
  assert.equal((await post("{}",{"Content-Type":"text/plain"})).status,415);
  assert.equal((await post("{")).status,400);
  assert.equal((await post("[]")).status,400);
  assert.equal((await post("a".repeat(1024*1024+1))).status,413);
  await json("/api/wish",{project:"../other",revision:0,text:"双层"},400);
  await json("/api/fork",{project:"CON",demo:"dual"},400);
  await json("/api/project?project=missing",undefined,404);
  await json("/api/project?project=missing&revision=0",undefined,400);
  assert.deepEqual(readdirSync("."),[]);
});

test("从空白项目开始，拦截冲突和过期提交，显式解锁后可继续",async t=>{
  const {json}=await workbench(t);
  const project="干燥盒-01";
  const path="/api/project?project="+encodeURIComponent(project);
  const text="干燥盒监测温湿度，板框 60×35 mm，锁定板框";
  const first=await json("/api/wish",{project,text,engine:"local",revision:0,unlock:[]});
  assert.equal(first.saved,true);
  assert.equal(first.run.brief.status,"needs_input");
  const edit={project,revision:1,text:"板框改为 70×40 mm"};
  const blocked=await json("/api/wish",edit);
  assert.equal(blocked.saved,false);
  assert.equal(blocked.run.brief.status,"blocked");
  assert.deepEqual((await json(path)).run,first.run);
  await json("/api/wish",{project,text},400);
  await json("/api/wish",{project,text,revision:0},409);
  await json("/api/wish",{...edit,unlock:["__proto__"]},400);
  const saved=await json("/api/wish",{...edit,unlock:["boardMm"]});
  assert.equal(saved.saved,true);
  assert.equal(saved.run.state.revision,2);
  assert.equal(saved.run.state.fields.boardMm,"70x40");
  assert.deepEqual((await json(path+"&revision=1")).run,first.run);
  const {projects}=await json("/api/projects");
  assert.equal(projects.length,1);
  assert.equal(projects[0].project,project);
  assert.equal(projects[0].revision,2);
  assert.ok(Date.parse(projects[0].updatedAt));
  assert.deepEqual(readdirSync(join("runs","wishes",project)),["000001","000002"]);
});

test("多轮问答保存在草稿，确认才有 V1。仅咨询、并发确认和重复提交都不增加方案版本",async t=>{
  const {json}=await workbench(t);
  const project="喂鱼装置",path="/api/dialog?project="+encodeURIComponent(project);
  const reply=(text:string,values:Record<string,string>,questions:string[]=[])=>{
    const d=dialog(project);
    const extraction=decodeModel({facts:Object.entries(values).map(([key,value])=>({key,value,evidence:text})),issues:[],
      advice:{blocks:["motor","display","probe"],shape:"wide",summary:"记录本次要求。",questions,decisions:[text]}},text);
    return saveAnswer(d,context(d,project).prior,text,[],extraction);
  };
  const qs=["如何投喂？","是否要显示？","如何供电？","如何固定？"];
  reply("自动喂鱼并显示水温",{product:"鱼缸自动喂食器",function:"自动喂鱼并显示水温"},qs);
  const a=await json(path);
  assert.deepEqual(a.chat[0].questions,qs);
  assert.equal(a.run.state.revision,0);
  assert.equal(a.draft,true);
  reply("固定时间，机身按键，夹在鱼缸上",{features:"定时投喂、机身按键、夹紧固定"});
  const b=await json(path);
  assert.equal(b.versions.length,0);
  assert.equal(b.chat.length,2);
  assert.notEqual(a.anchor,b.anchor);
  await json("/api/confirm",{project,anchor:a.anchor},409);
  const v1=await json("/api/confirm",{project,anchor:b.anchor});
  assert.equal(v1.draft,false);
  assert.equal(v1.run.state.revision,1);
  assert.equal(v1.chat.at(-1).version,1);
  await json("/api/confirm",{project,anchor:b.anchor},409);
  await json("/api/confirm",{project,anchor:v1.anchor},400);
  reply("能解释一下吗",{},[]);
  const q=await json(path);
  assert.equal(q.draft,false);
  assert.equal(q.run.state.revision,1);
  assert.equal(q.chat.at(-1).user,"能解释一下吗");
  reply("再加蜂鸣器",{features:"蜂鸣器"});
  const c=await json(path);
  assert.equal(c.draft,true);
  assert.equal(c.versions.length,1);
  const v2=await json("/api/confirm",{project,anchor:c.anchor});
  assert.equal(v2.run.state.revision,2);
  assert.equal(v2.chat.filter((t:{user:string})=>t.user).length,4);
  assert.equal(context(dialog(project),project).history.length,4);
  assert.deepEqual((await json(path+"&revision=1")).run,v1.run);
  assert.deepEqual((await json(path)).versions,v2.versions);
  await json(path+"&revision=3",undefined,404);
});

test("旧版需求文件原样保留，确认过的物料按设计版本而非消息序号对比",async t=>{
  const {json}=await workbench(t);
  const project="旧工程";
  await json("/api/fork",{demo:"dual",project});
  const path=join("runs","wishes",project,"000003","requirements.json");
  const original=readFileSync(path,"utf8");
  const d=dialog(project);
  assert.equal(d.versions.length,2);
  assert.equal(d.chat.filter(t=>!t.version).length,3);
  const first=await json("/api/parts",{project,revision:2,anchor:d.anchor});
  assert.equal(first.report.options[0].delta.revision,1);
  const text="单板元件预算改为 65 元";
  const answer=saveAnswer(d,context(d,project).prior,text,[],{facts:[],issues:[],advice:{blocks:["mcu"],shape:"wide",summary:"已记录修改。",question:""}});
  assert.equal(answer.saved,true);
  const pending=dialog(project);
  assert.equal(pending.draft,true);
  const confirmed=await json("/api/confirm",{project,anchor:pending.anchor});
  assert.equal(confirmed.run.state.revision,3);
  const v3=await json("/api/parts",{project,revision:3,anchor:confirmed.anchor});
  assert.equal(v3.report.options[0].delta.revision,2);
  assert.equal(readFileSync(path,"utf8"),original);
});

test("开始画图只展示入口，委托选电压仍是建议，点击后才确认并生成当前项目原理图",async t=>{
 const {json,request}=await workbench(t);
 const project="喂食器草稿",path="/api/dialog?project="+encodeURIComponent(project);
 const first="鱼缸喂食器按重量投喂，监测水温和溶氧，输入电压你看着选吧";
 const initial=dialog(project);
 saveAnswer(initial,context(initial,project).prior,first,[],{
   facts:[{key:"product",value:"鱼缸喂食器",evidence:"鱼缸喂食器"},{key:"function",value:"称重投喂并监测水温和溶氧",evidence:first}],
   advice:{summary:"建议使用直流 12 V 外接电源。",shape:"wide",blocks:["mcu","power","scale","probe","motor","display"],
     question:"外壳颜色？",questions:["外壳颜色？"],schematicReady:true},issues:[]});
 const a=await json(path);
 assert.equal(a.drawing.ready,true);
 assert.equal(a.drawing.suggested,12);
 assert.equal(a.run.state.fields.voltageV,undefined);
 const text="開始做原理圖吧";
 assert.equal(wantsSheet("先不做原理图"),false);
 assert.equal(wantsSheet("先加个按键再画原理图"),false);
 assert.equal(wantsSheet("帮我画一张原理图"),true);
 assert.equal(wantsSheet(text),true);
 const cmd={project,anchor:a.anchor,text,revision:0};
 assert.deepEqual(await json("/api/route",cmd),{fresh:false});
 const b=await json("/api/chat",cmd);
 assert.equal(b.versions.length,0);
 assert.equal(b.drawing.suggested,12);
 assert.deepEqual(b.chat.at(-1).questions,[]);
 assert.equal(b.chat.at(-1).user,text);
 const data={kind:"modules",project,revision:1};
 await json("/api/schematic",{...data,anchor:b.anchor},400);
 const v=await json("/api/confirm",{project,anchor:b.anchor});
 await json("/api/schematic",{...data,anchor:b.anchor},409);
 await json("/api/schematic",{...data,anchor:v.anchor,engineering:true},400);
 await json("/api/schematic",{...data,anchor:v.anchor,revision:2},400);
 if(!available())return;
 const out=await json("/api/schematic",{...data,anchor:v.anchor});
 assert.equal(out.info.modules.revision,1);
 assert.ok(out.info.modules.notes.some((n:string)=>n.includes("暂按建议输入 12 V")));
 assert.equal(out.info.nativeVerified,false);
 assert.equal(out.info.engineering,null);
 assert.equal(out.info.netMatch,true);
 assert.equal(out.info.ercErrors,0);
 assert.equal((await json(path)).versions.length,1);
 const zip=Buffer.from(await (await request(out.url)).arrayBuffer());
 assert.ok(zip.includes("P1.esch2")&&zip.includes("WishBoard-M4.eprj3")&&!zip.includes("PCB1.epcb2"));
 const restored=await json(path);
 assert.deepEqual(restored.sheet.plan.sections,out.info.sections);
 assert.ok(out.info.sections.length>=3);
 assert.equal(restored.sheet.parts.length,out.info.parts);
 assert.equal(restored.sheet.result.info.nets,out.info.nets);
 assert.equal((await request(restored.sheet.result.url)).status,200);
 assert.equal(restored.sheet.result.info.policy.name,"wishboard-hardware");
 assert.equal(out.study.nets.length,out.info.nets);
 assert.deepEqual(restored.sheet.result.study,out.study);
 await json("/api/eda",{stage:"delete",url:out.url},400);
 await json("/api/eda",{stage:"pcb",url:"file:///tmp/out.eprj3"},400);
 const root=join("runs","schematics");
 const index=readdirSync(root).find(n=>n.startsWith("sheet-"))!;
 const folder=join(root,JSON.parse(readFileSync(join(root,index),"utf8")).name);
 const page=join(folder,"WishBoard-M4","sch","Schematic1","P1.esch2");
 const original=readFileSync(page,"utf8");
 writeFileSync(page,original.replace(out.info.sections[0].title,""));
 assert.equal((await json(path)).sheet,undefined);
 writeFileSync(page,original);
 const archive=join(folder,"WishBoard-M4.zip");
 const originalZip=readFileSync(archive);
 writeFileSync(archive,originalZip.subarray(1));
 assert.equal((await json(path)).sheet,undefined);
 writeFileSync(archive,originalZip);
 const d=dialog(project);
 saveAnswer(d,context(d,project).prior,"再加蜂鸣器",[],{facts:[{key:"features",value:"蜂鸣报警",evidence:"蜂鸣器"}],
   advice:{summary:"增加声音提醒。",blocks:["display","motor","buzzer"],shape:"wide",question:""},issues:[]});
 assert.equal((await json(path)).sheet,undefined);
 assert.equal((await json(path+"&revision=1")).sheet.result.info.nets,out.info.nets);
});

test("只有单一明确的供电建议与明确同意才能恢复电压，多个选项、锁定和冲突不放行",async t=>{
 const {json}=await workbench(t);
 for(const [index,suggestion] of ["建议使用直流 12V 外接电源。","外接供电选 5 V 或 12 V？","建议采用直流 5V 外接电源。","建议使用直流 12V 外接电源。"].entries()){
   const project="委托"+index;
   const reply=(text:string,summary:string,extra:boolean)=>{
     const d=dialog(project);
     return saveAnswer(d,context(d,project).prior,text,[],{issues:[],
       facts:extra?[{key:"voltageV",value:12,evidence:text}]:
         [{key:"function",value:"鱼缸喂食器定时给鱼喂食",evidence:text},...(index===3?[{key:"lock" as const,value:"voltageV",evidence:text}]:[])],
       advice:{summary,shape:"wide",blocks:["motor","clock"],question:""}});
   };
   reply("鱼缸喂食器定时给鱼喂食",suggestion,false);
   reply("可以","已确定外接电源输入 12 V。",true);
   const result=await json("/api/dialog?project="+encodeURIComponent(project));
   if(index===0){
     assert.equal(result.run.state.fields.voltageV,12);
     assert.equal(result.drawing.ready,true);
     assert.equal(result.reason,"");
   }else{
     assert.equal(result.run.state.fields.voltageV,undefined);
     assert.equal(result.drawing,null);
   }
 }
});

test("额度只显示 Codex 真实用量窗口，缺失时不编造余额，不返回账户资料",()=>{
 const raw={accountId:"private",rateLimits:{primary:{usedPercent:99}},rateLimitsByLimitId:{codex:{
   primary:{usedPercent:16,windowDurationMins:300,resetsAt:1797488205},secondary:{usedPercent:100,windowDurationMins:10080}}}};
 const q=quotaSnapshot(raw);
 assert.deepEqual(q.windows,[{remaining:84,minutes:300,reset:1797488205},{remaining:0,minutes:10080,reset:null}]);
 assert.ok(!JSON.stringify(q).includes("private"));
 assert.deepEqual(quotaSnapshot().windows,[]);
 assert.deepEqual(quotaSnapshot({rateLimits:{primary:{usedPercent:NaN}}}).windows,[]);
});

test("本机未安装 Codex 时，外部查询失败不保存需求或替换成快照",async t=>{
  const {json}=await workbench(t);
  // 限定到测试目录内不存在的可执行文件，确保不接触真实账户。
  const previous=process.env.WISHBOARD_CODEX_BIN;
  process.env.WISHBOARD_CODEX_BIN=join(process.cwd(),"missing-codex.exe");
  t.after(()=>{
    if(previous===undefined) delete process.env.WISHBOARD_CODEX_BIN;
    else process.env.WISHBOARD_CODEX_BIN=previous;
  });
  const request={project:"未保存",engine:"codex",text:"首批 100 片",revision:0};
  assert.deepEqual((await json("/api/quota")).windows,[]);
  await json("/api/chat",{...request,anchor:""},400);
  assert.deepEqual((await json("/api/projects")).projects,[]);
  await json("/api/wish",{...request,revision:1},409);
  assert.match((await json("/api/wish",request,400)).error,/Codex/);
  assert.match((await json("/api/parts",{demo:"dual",source:"lcsc"},400)).error,/Codex|立创/);
  assert.deepEqual(readdirSync("."),["runs"]);
  assert.deepEqual(readdirSync("runs"),["agent"]);
  const journal=readFileSync(join("runs","agent","incidents.jsonl"),"utf8");
  assert.match(journal,/"check":"connection"/);
  assert.doesNotMatch(journal,/首批|未保存|missing-codex/);
});

test("示例可查看历史或整套复制，副本按版本重算且不覆盖原项目",async t=>{
  const {json}=await workbench(t);
  const project="复制项目";
  const current=await json("/api/demo?name=dual");
  assert.equal(current.run.state.revision,3);
  assert.equal((await json("/api/demo?name=dual&revision=1")).run.brief.status,"needs_input");
  await json("/api/demo?name=single&revision=3",undefined,400);
  assert.deepEqual((await json("/api/projects")).projects,[]);
  const {run}=await json("/api/fork",{demo:"dual",project});
  assert.equal(run.state.project,project);
  assert.equal(run.brief.project,project);
  assert.deepEqual(run.state.sources,current.run.state.sources);
  assert.deepEqual(readdirSync(join("runs","wishes",project)),["000001","000002","000003"]);
  assert.match(readFileSync(join("runs","wishes",project,"000001","brief.md"),"utf8"),/复制项目/);
  await json("/api/fork",{demo:"auto",project},409);
  const blocked=await json("/api/wish",{project,revision:3,text:"再加一个测点"});
  assert.equal(blocked.saved,false);
  assert.equal(blocked.run.brief.addresses.code,"BUS_FULL");
  const first=await json("/api/parts",{project,revision:2,source:"snapshot"});
  assert.equal(first.report.points,1);
  const next=await json("/api/parts",{project,revision:3,source:"snapshot"});
  assert.equal(next.report.points,2);
  assert.equal(next.report.options[0].delta.revision,2);
  assert.ok(next.files["changes.csv"]);
  await json("/api/parts",{project,revision:1},400);
  const forked=await json("/api/fork",{demo:"dual",project:"旧版",revision:2});
  assert.equal(forked.run.state.revision,2);
  assert.deepEqual((await json("/api/demo?name=dual")).run,current.run);
});

test("各方案 BOM、报告、复核表和阶梯报价使用同一套报价规则",async t=>{
  const {json,request}=await workbench(t);
  const auto=await json("/api/parts",{demo:"auto",strategy:"memory",sparePct:2});
  assert.equal(auto.report.options.length,12);
  assert.equal(auto.report.options[0].mcu,"C724040");
  assert.equal(auto.report.sparePct,2);
  assert.deepEqual(auto.bills,auto.report.options.map(bill));
  assert.equal(auto.files["quote-used.json"],undefined);
  for(const [name,url] of Object.entries(auto.files) as [string,string][]) {
    const res=await request(url);
    assert.equal(res.status,200);
    if(name==="report.html") {
      assert.match(res.headers.get("content-security-policy")!,/allow-scripts/);
      assert.match(await res.text(),/data-option="11"/);
    } else {
      assert.match(res.headers.get("content-disposition")!,/attachment/);
      if(name==="selection.json") assert.deepEqual(await res.json(),auto.report);
      else if(name==="bom.csv") assert.equal(Buffer.from(await res.arrayBuffer()).toString(),auto.bills[0]);
      else await res.text();
    }
  }
  await json(auto.files["bom.csv"].replace("bom.csv","requirements.json"),undefined,404);
  const review=await (await request(auto.files["review.csv"])).text();
  const checked=await json("/api/parts",{demo:"auto",source:"review",review,sparePct:2});
  assert.equal(checked.report.options[0].totalMicros,null);
  assert.equal(checked.report.options[0].subtotalMicros,0);
  const priced=await json("/api/parts",{demo:"dual",source:"quote",quote,strict:true,sparePct:2});
  const row=priced.report.options[0].rows[0];
  assert.equal(row.unit,"16.00");
  assert.equal(row.buy,210);
  assert.equal(row.stock,"short");
  assert.equal(priced.report.options[0].totalMicros,null);
  assert.deepEqual(await (await request(priced.files["quote-used.json"])).json(),{...quote,strict:true});
  for(const invalid of [{project:"other"},{source:"review",review:"C:/fake.csv"},{source:"quote",quote:{}},
    {strategy:"other"},{strict:"false"},{sparePct:101},{source:"unknown"},{quote}])
    await json("/api/parts",{demo:"dual",...invalid},400);
});
