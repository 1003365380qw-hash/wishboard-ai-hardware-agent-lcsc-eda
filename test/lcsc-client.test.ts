import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import {EventEmitter} from "node:events";
import {existsSync,readdirSync} from "node:fs";
import {PassThrough} from "node:stream";
import {checkLcscSearch,queryLcsc} from "../src/parts/lcsc-client.ts";

const tool="get_component_details_list";
const status={data:[{name:"lcsc-mcp",httpUrl:"https://agent.szlcsc.com/mcp",
  tools:{[tool]:{inputSchema:{properties:{product_codes:{type:"array"}},required:["product_codes"]}}}}]};
const details={ok:true,code:"查询成功",result:{items:[],missingProductCodes:[],failedProductCodes:[]}};

function fake(t:TestContext, customize?:(req:any,reply:any,child:any)=>void) {
  const stdin=new PassThrough(), stdout=new PassThrough(), calls:any[]=[];
  const child=Object.assign(new EventEmitter(),{stdin,stdout,kill:t.mock.fn(),unref:t.mock.fn()});
  stdin.on("end",()=>{stdout.end(); child.emit("close");});
  stdin.on("data",chunk=>{
    const req=JSON.parse(chunk);
    calls.push(req);
    if(req.id==null || !req.method) return;
    const result=req.method==="initialize"?{}:req.method==="mcpServerStatus/list"?structuredClone(status):
      req.method==="thread/start"?{thread:{id:"test-id"}}:{content:[{type:"text",text:JSON.stringify(details)}]};
    const reply={jsonrpc:"2.0",id:req.id,result};
    customize?.(req,reply,child);
    if(reply.result===undefined) return;
    const line=Buffer.from(JSON.stringify(reply)+"\r\n");
    const cut=line.indexOf("查")+1 || 4;
    stdout.write(line.subarray(0,cut));
    setImmediate(()=>stdout.write(line.subarray(cut)));
  });
  let cwd="";
  const spawn=t.mock.method(childProcess,"spawn",(_bin:string,_args:string[],options:any)=>{
    cwd=options.cwd;
    assert.deepEqual(readdirSync(cwd),[]);
    return child;
  });
  return {calls,spawn,child,get cwd(){return cwd;}};
}

test("仅向指定工具分批传递 C 编号，拒绝服务端请求，正确拼接 UTF-8 并清理临时目录",async t=>{
  const codes=Array.from({length:11},(_,i)=>"C"+(i+1));
  const stub=fake(t,(req,reply,child)=>{
    if(req.method==="initialize") {
      child.stdout.write('{"method":"notice"}\n{"id":99,"method":"approval"}\n');
    }
    if(req.method==="mcpServer/tool/call" && req.params.arguments.product_codes.length===1)
      reply.result={structuredContent:{...details,code:"第二批"}};
  });
  const pending=queryLcsc(codes);
  codes[0]="不应发送";
  assert.deepEqual(await pending,[details,{...details,code:"第二批"}]);
  assert.equal(stub.spawn.mock.callCount(),1);
  const [,args,options]=stub.spawn.mock.calls[0].arguments;
  assert.deepEqual(args,["app-server"]);
  assert.deepEqual(options,{cwd:stub.cwd,shell:false,windowsHide:true,stdio:["pipe","pipe","ignore"]});
  assert.equal(existsSync(stub.cwd),false);
  assert.equal(stub.child.kill.mock.callCount(),0);
  const calls=stub.calls;
  assert.ok(calls.every(c=>c.jsonrpc==="2.0"));
  assert.deepEqual(calls.map(c=>c.method),["initialize",undefined,"initialized","mcpServerStatus/list",
    "thread/start","mcpServer/tool/call","mcpServer/tool/call"]);
  assert.equal(calls[1].id,99);
  assert.equal(calls[1].error.code,-32601);
  assert.equal(calls[0].params.capabilities.experimentalApi,true);
  assert.equal(calls[2].id,undefined);
  assert.deepEqual(calls[3].params,{serverName:"lcsc-mcp",detail:"toolsAndAuthOnly"});
  assert.deepEqual(calls[4].params,{cwd:stub.cwd,ephemeral:true,approvalPolicy:"never",sandbox:"read-only"});
  for(const [i,product_codes] of [["C1","C2","C3","C4","C5","C6","C7","C8","C9","C10"],["C11"]].entries()) {
    assert.deepEqual(calls[i+5].params,{threadId:"test-id",server:"lcsc-mcp",tool,arguments:{product_codes}});
  }
});

test("料号非法或重复时不启动进程",async t=>{
  const stub=fake(t);
  for(const bad of [[],["C1","C1"],["c2"],[" C3"],["C4\n"],["C0"],["C5","地址"],Array(1)])
    await assert.rejects(queryLcsc(bad),/C 编号/);
  assert.equal(stub.spawn.mock.callCount(),0);
});

test("智能选型预检只读取工具列表，工具初始化失败不回显外部错误",async t=>{
  const stub=fake(t,(req,reply)=>{
    if(req.method!=="mcpServerStatus/list")return;
    const entry=reply.result.data[0];
    entry.tools.search_components={inputSchema:{properties:{keyword:{}},required:["keyword"]}};
  });
  await checkLcscSearch();
  assert.ok(stub.calls.every(c=>["initialize","initialized","mcpServerStatus/list"].includes(c.method)));
  const failed=fake(t,(req,reply)=>{
    if(req.method==="mcpServerStatus/list")reply.result.data[0].toolsError="private-data";
  });
  await assert.rejects(checkLcscSearch(),/^Error: 立创商城工具加载失败，请检查商城连接后重试。$/);
  assert.equal(failed.calls.at(-1).method,"mcpServerStatus/list");
});

test("拒绝不匹配的服务、地址及工具字段",async t=>{
  for(const change of [
    (s:any)=>s.name="other",
    (s:any)=>s.httpUrl+=".example",
    (s:any)=>s.tools={},
    (s:any)=>s.tools[tool].inputSchema.properties={},
    (s:any)=>s.tools[tool].inputSchema.required=[]
  ]) {
    const stub=fake(t,(req,reply)=>{
      if(req.method==="mcpServerStatus/list") change(reply.result.data[0]);
    });
    await assert.rejects(queryLcsc(["C1"]),/地址或批量/);
    assert.equal(stub.calls.at(-1).method,"mcpServerStatus/list");
    assert.equal(existsSync(stub.cwd),false);
  }
});

test("工具或协议出错时停止后续批次，不回显响应原文",async t=>{
  for(const change of [
    (reply:any)=>reply.error={message:"private-data"},
    (reply:any)=>reply.result={isError:true,structuredContent:details},
    (reply:any)=>reply.result={structuredContent:{ok:false,error:"private-data"}},
    (reply:any)=>reply.result.content[0].text="private-data"
  ]) {
    const stub=fake(t,(req,reply)=>{
      if(req.method==="mcpServer/tool/call") change(reply);
    });
    await assert.rejects(queryLcsc(Array.from({length:11},(_,i)=>"C"+(i+1))),
      (err:Error)=>err.message.includes("立创") && !err.message.includes("private-data"));
    assert.equal(stub.calls.filter(c=>c.method==="mcpServer/tool/call").length,1);
    assert.equal(existsSync(stub.cwd),false);
  }
});

test("进程异常、未换行的超大输出和超时均安全退出",async t=>{
  const realTimer=setTimeout;
  t.mock.method(globalThis,"setTimeout",(fn:()=>void)=>realTimer(fn,100));
  for(const mode of ["error","oversize","timeout"]) {
    const stub=fake(t,(_,reply,child)=>{
      delete reply.result;
      if(mode==="error") child.emit("error",Error("private-data"));
      if(mode==="oversize") child.stdout.write("x".repeat(8*1024*1024+1));
      if(mode==="timeout") child.stdin.removeAllListeners("end");
    });
    await assert.rejects(queryLcsc(["C1"]),mode==="error"?/^Error: 立创查询失败，.*可用$/:
      mode==="oversize"?/数据过大/:/超时/);
    assert.equal(existsSync(stub.cwd),false);
    if(mode==="timeout") {
      assert.deepEqual(stub.child.kill.mock.calls[0].arguments,["SIGKILL"]);
      assert.equal(stub.child.stdout.destroyed,true);
    }
  }
});
