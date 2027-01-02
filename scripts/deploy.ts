import {once} from "node:events";
import {existsSync,lstatSync,mkdirSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {checkModel} from "../src/cli/model-doctor.ts";
import {settingsFile} from "../src/web/model-provider.ts";
import {createServer,openBrowser} from "../src/web/server.ts";

async function deploy(){
  process.chdir(fileURLToPath(new URL("../",import.meta.url)));
  const {values:args}=parseArgs({options:{
    "base-url":{type:"string"},model:{type:"string"},check:{type:"boolean"},
    save:{type:"boolean"},"no-open":{type:"boolean"},codex:{type:"boolean"}
  }});
  if(args.model===""||args["base-url"]==="")throw Error("请提供完整的模型名或接口地址");
  if(args.codex&&(args.model||args["base-url"]||args.save))throw Error("--codex 与兼容接口选项不能同时使用");
  if(args.codex)process.env.WISHBOARD_MODEL_PROVIDER="codex";
  if(args["base-url"]||args.model){
    process.env.WISHBOARD_MODEL_PROVIDER="openai-compatible";
    if(args["base-url"])process.env.WISHBOARD_OPENAI_BASE_URL=args["base-url"];
    if(args.model)process.env.WISHBOARD_MODEL=args.model;
  }
  if(!existsSync("src/web/public/manifold.wasm"))throw Error("缺少 3D 运行文件，请检查下载是否完整");
  if(args.save&&(existsSync(settingsFile)||existsSync(".local")&&!lstatSync(".local").isDirectory()))
    throw Error("已有本机设置或目录异常，请检查 .local/model.json。原文件未改动。");
  const cfg=await checkModel();
  if(cfg.provider==="openai-compatible"){
    process.env.WISHBOARD_MODEL_PROVIDER=cfg.provider;
    process.env.WISHBOARD_OPENAI_BASE_URL=cfg.baseUrl;
    process.env.WISHBOARD_MODEL=cfg.model;
  }
  const server=createServer();
  server.listen(args.check?0:4177,"127.0.0.1");
  try{await once(server,"listening")}
  catch(e){
    if((e as NodeJS.ErrnoException).code!=="EADDRINUSE")throw e;
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
  }
  try{
    const addr=server.address();
    if(!addr||typeof addr==="string")throw Error("本机服务未启动");
    const url="http://127.0.0.1:"+addr.port+"/";
    const setup=await (await fetch(url+"api/setup")).json();
    if(!setup.agentVersion||setup.provider?.provider!==cfg.provider||setup.provider.model!==cfg.model||
      !(await (await fetch(url)).text()).includes("WishBoard"))throw Error("工作站自检失败");
    console.log("WishBoard Agent "+setup.agentVersion+" | HTTP OK | "+process.cwd());
    if(args.save&&cfg.provider==="openai-compatible"){
      mkdirSync(".local",{recursive:true});
      writeFileSync(settingsFile,JSON.stringify({model:cfg.model,baseUrl:cfg.baseUrl},null,2),{flag:"wx",mode:0o600});
      console.log("模型名及地址已保存至 .local/model.json，不保存密钥");
    }
    if(args.check)return;
    console.log(url+"  按 Ctrl+C 停止服务");
    if(!args["no-open"])openBrowser(url);
  }catch(e){server.close();throw e}
  finally{if(args.check&&server.listening)server.close()}
}

deploy().catch(e=>{console.error(e.message);process.exitCode=1});
