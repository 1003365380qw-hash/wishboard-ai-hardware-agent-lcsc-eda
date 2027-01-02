import {execFile,spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync, lstatSync, readFileSync} from "node:fs";
import {createServer as httpServer, type IncomingMessage, type ServerResponse} from "node:http";
import {dirname, extname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {RevisionConflict} from "../wish/store.ts";
import {checkDialog,drawingOffer} from "../wish/dialog.ts";
import {Worker} from "node:worker_threads";
import type {buildSchematic} from "../schematic/build.ts";
import type {Choice} from "../parts/types.ts";
import type {BoardSpec} from "../engineering/layout.ts";
import {placement} from "../engineering/layout.ts";
import {defineSchematic} from "../schematic/design.ts";
import {fork, parts, readApi, RequestError, wish,route,inquire,source,approve,answer} from "./api.ts";
import {readQuota} from "./codex-client.ts";
import {modelProvider} from "./model-provider.ts";
import {searchLcsc} from "../parts/lcsc-client.ts";
import {readSearch} from "../parts/discovery.ts";
import {smtSearch} from "../parts/smt.ts";
import {materials} from "../parts/jlc-print.ts";
import {printQuote} from "./api.ts";
import {directory} from "../wish/store.ts";
import {loadSheet,saveSheet,sheetKey} from "./saved-sheet.ts";
import {historySnapshot} from "../agent/history.ts";
import {studyFor} from "../engineering/interconnect.ts";

const host="127.0.0.1";
const publicDir=fileURLToPath(new URL("./public/",import.meta.url));
const assets=/^\/(?:index\.html|[\w-][\w.-]*\.(?:css|js|wasm|woff2|svg))$/;
const mime:Record<string,string>={
  ".wasm":"application/wasm",
  ".png":"image/png",".pdf":"application/pdf",
  ".zip":"application/zip",
  ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".html":"text/html; charset=utf-8", ".woff2":"font/woff2", ".svg":"image/svg+xml",
  ".csv":"text/csv; charset=utf-8", ".json":"application/json; charset=utf-8",
};
const downloads=["report.html","bom.csv","review.csv","comparison.csv","selection.json",
  "quote-used.json","quote-template.json","changes.csv"];
const maxBytes=1024*1024;

function sendJson(res:ServerResponse,value:unknown,status=200) {
  res.writeHead(status,{"Content-Type":mime[".json"]});
  res.end(JSON.stringify(value));
}

function localUrl(req:IncomingMessage) {
  const {origin,host:authority,"sec-fetch-site":site}=req.headers;
  const suffix=req.socket.localPort===80?"":":"+req.socket.localPort;
  if((authority!==host+suffix && authority!=="localhost"+suffix) ||
     (origin!==undefined && origin!=="http://"+authority) ||
     (site!==undefined && site!=="same-origin" && site!=="none"))
    throw new RequestError(403,"工作台仅接受本机同源请求");
  const base="http://"+authority;
  if(!req.url?.startsWith("/") || req.url.startsWith("//")) throw Error("无效的请求地址");
  const url=new URL(req.url,base);
  if(url.origin!==base) throw new RequestError(403,"无效的请求来源");
  return url;
}

async function body(req:IncomingMessage):Promise<Record<string,unknown>> {
  if(req.headers["content-type"]?.split(";")[0].trim().toLowerCase()!=="application/json")
    throw new RequestError(415,"请使用 application/json 提交");
  const limit=req.url==="/api/chat"?6*maxBytes:maxBytes;
  const tooLarge=new RequestError(413,"提交内容超过 "+limit/maxBytes+" MiB");
  if(Number(req.headers["content-length"])>limit) throw tooLarge;
  let size=0;
  const chunks:Buffer[]=[];
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    size+=chunk.length;
    if(size>limit) throw tooLarge;
    chunks.push(chunk);
  }
  let data;
  try { data=JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Error("无法解析 JSON"); }
  if(!data || typeof data!=="object" || Array.isArray(data)) throw Error("请提交 JSON 对象");
  return data;
}

function file(res:ServerResponse,dir:string,name:string,report=false) {
  const path=join(dir,name);
  if(!lstatSync(dir,{throwIfNoEntry:false})?.isDirectory() ||
     !lstatSync(path,{throwIfNoEntry:false})?.isFile())
    throw new RequestError(404,"找不到文件");
  if(report && name==="report.html") {
    // 独立报告自带方案切换脚本，在隔离的来源中运行，允许下载 BOM 和打开供应商资料。
    res.setHeader("Content-Security-Policy","sandbox allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox; "+
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  } else if(report) {
    res.setHeader("Content-Disposition",'attachment; filename="'+name+'"');
  }
  res.setHeader("Content-Type",mime[extname(name)]);
  res.end(readFileSync(path));
}

// 复用真实工程的物料和布局约束，保持用户指定的位置与预算。
export function engineeringBlock(choice:Choice,spec:BoardSpec) {
  try { placement(defineSchematic(choice,true),spec); }
  catch(e) { return e instanceof Error ? e.message : "请复核器件与板框"; }
  return "";
}

function connection() {
  return new Promise<string>(resolve=>{
    execFile(process.env.WISHBOARD_CODEX_BIN||"codex",["login","status"],
      {timeout:6500,windowsHide:true,maxBuffer:16384},error=>
        resolve(!error?"signed-in":error.code==="ENOENT"?"missing":"unchecked"));
  });
}

export function createServer() {
  let generating=false;
  let quota:ReturnType<typeof readQuota>|undefined,checked=0;
  let job:{id:string,steps:string[]}|undefined;
  // 只记录本次启动后实际生成的报告。请求永远不能提供磁盘路径。
  const reports=new Map<string,{dir:string,name:string}>();
  let openingEditor=false;
  let sourcing=false;
  function archiveUrl(dir:string){
    const name="WishBoard-M4.zip",url="/api/files/"+randomUUID()+"/"+name;
    reports.set(url,{dir,name});
    return url;
  }
  function artifacts(dir:string,info:ReturnType<typeof buildSchematic>["info"]){
    const preview=(name:string)=>{
      if(!info.nativeVerified||!existsSync(join(dir,name)))return;
      const link="/api/files/"+randomUUID()+"/"+name;
      reports.set(link,{dir,name});
      return link;
    };
    const layers=info.engineering?.layers??info.channelBoard?.layers??2;
    let study,studyError;
    if(info.modules&&!info.graph){
      try{study=studyFor(dir)}
      catch(e){studyError=e instanceof Error?e.message:"互连试验板未生成"}
    }
    return {info,study,studyError,url:archiveUrl(dir),png:preview("native.png"),pdf:preview("native.pdf"),
      populated:preview("populated.svg"),routing:preview("routing.svg"),
      top:preview("top.svg"),bottom:preview("bottom.svg"),assembly:preview(info.engineering?.rendered?"assembly.png":"assembly.svg"),
      wave:preview("waveforms.svg"),inners:Array.from({length:Math.min(30,layers-2)},(_,i)=>preview("inner-"+(i+1)+".svg"))};
  }
  const choices=new Map<string,{options:Choice[],spec:BoardSpec}>();
  return httpServer(async (req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy","same-origin");
    res.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; "+
      "img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    try {
      const url=localUrl(req);
      const path=url.pathname;
      if(req.method==="GET" || req.method==="HEAD") {
        if(path==="/") return file(res,publicDir,"index.html");
        if(path==="/api/reference"){
          const project=directory(url.searchParams.get("project")||"");
          const seq=url.searchParams.get("seq")||"",n=url.searchParams.get("n")||"";
          if(!/^\d{8}$/.test(seq)||!/^([0-3])$/.test(n))throw new RequestError(404,"找不到图片");
          let dir=project;
          for(const k of ["dialog",seq]){
            dir=join(dir,k);
            if(!lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())throw new RequestError(404,"找不到图片");
          }
          const pic=join(dir,"ref-"+n+".jpg");
          if(!lstatSync(pic,{throwIfNoEntry:false})?.isFile())throw new RequestError(404,"找不到图片");
          res.setHeader("Content-Type","image/jpeg");
          return res.end(readFileSync(pic));
        }
        if(path==="/print-worker.js") res.setHeader("Content-Security-Policy",
          "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
        if(assets.test(path)) return file(res,publicDir,path.slice(1));
        if(path==="/api/connection" && process.env.WISHBOARD_DESKTOP==="1"&&modelProvider()==="codex")
          return sendJson(res,{codex:await connection()});
        if(path==="/api/experience")return sendJson(res,historySnapshot());
        if(path==="/api/quota"){
          if(!quota||Date.now()-checked>30000||url.searchParams.has("refresh")&&Date.now()-checked>2000){
            checked=Date.now();quota=readQuota();
          }
          return sendJson(res,await quota);
        }
        if(path==="/api/progress")
          return sendJson(res,{steps:job && job.id===url.searchParams.get("id") ? job.steps : []});
        if(path.startsWith("/api/files/")) {
          const entry=reports.get(path);
          if(!entry ||
              !lstatSync("runs",{throwIfNoEntry:false})?.isDirectory() ||
              !lstatSync(dirname(entry.dir),{throwIfNoEntry:false})?.isDirectory())
            throw new RequestError(404,"找不到报告，请重新选型");
          return file(res,entry.dir,entry.name,!/^inner-\d{1,2}\.svg$/.test(entry.name)&&
            !["native.png","native.pdf","top.svg","bottom.svg","populated.svg","routing.svg","assembly.svg","assembly.png","waveforms.svg"].includes(entry.name));
        }
        const data=readApi(url);
        if("drawing" in data&&data.drawing?.kind==="modules"&&!data.draft&&data.run){
          const saved=loadSheet(data.run,data.drawing.suggested);
          if(saved)return sendJson(res,{...data,sheet:{plan:saved.plan,parts:saved.parts,
              frames:saved.frames,result:artifacts(saved.dir,saved.info)}});
        }
        return sendJson(res,data);
      }
      if(req.method!=="POST") throw new RequestError(405,"请求方法不支持");
      const data=await body(req);
      if(path==="/api/route") return sendJson(res,route(data));
      if(path==="/api/jlc-materials")return sendJson(res,{materials:(await materials()).map(({id,name,type,colors})=>({id,name,type,colors}))});
      if(path==="/api/jlc-print")return sendJson(res,await printQuote(data,()=>res.destroyed));
      if(path==="/api/candidates"){
        const term=typeof data.term==="string"?data.term.trim():"";
        if(!term||term.length>48)throw new RequestError(400,"请输入 1 至 48 字的器件检索词");
        if(data.channel==="smt")return sendJson(res,{rows:await smtSearch(term),channel:"smt"});
        const rows=readSearch((await searchLcsc([term]))[0]);
        if(!rows)throw new RequestError(502,"未收到有效的商城结果，请检查立创授权后重试。");
        return sendJson(res,{rows});
      }
      if(path==="/api/eda"){
        const entry=typeof data.url==="string"&&reports.get(data.url);
        const stage=data.stage;
        if(!entry||entry.name!=="WishBoard-M4.zip"||!["schematic","sim","pcb"].includes(String(stage))||typeof stage!=="string")
          throw new RequestError(400,"请从当前工程选择要打开的图页。");
        if(openingEditor||sourcing)throw new RequestError(409,"正在使用嘉立创，请稍候。");
        openingEditor=true;
        try {
          const out=await new Promise((resolve,reject)=>{
            const worker=new Worker(new URL("./editor.ts",import.meta.url),{workerData:{dir:entry.dir,stage}});
            worker.once("message",v=>v.error?reject(Error(v.error)):resolve(v.result));
            worker.once("error",reject);
            worker.once("exit",()=>reject(Error("嘉立创连接已中断")));
          });
          return sendJson(res,out);
        }finally{openingEditor=false}
      }
      if(path==="/api/modules") return sendJson(res,await inquire(data));
      if(path==="/api/source"){
        if(generating||sourcing||openingEditor)throw new RequestError(409,"正在使用器件库，请稍后重试。");
        sourcing=true;
        try{
          if(!req.headers.accept?.includes("application/x-ndjson"))return sendJson(res,await source(data));
          res.writeHead(200,{"Content-Type":"application/x-ndjson; charset=utf-8"});
          const result=await source(data,stage=>res.write(JSON.stringify({stage})+"\n"));
          return res.end(JSON.stringify({result})+"\n");
        }finally{sourcing=false}
      }
      if(path==="/api/wish") return sendJson(res,await wish(data));
      if(path==="/api/confirm")return sendJson(res,approve(data));
      if(path==="/api/chat"){
        if(!req.headers.accept?.includes("application/x-ndjson"))return sendJson(res,await answer(data));
        res.writeHead(200,{"Content-Type":"application/x-ndjson; charset=utf-8"});
        const result=await answer(data,stage=>res.write(JSON.stringify({stage})+"\n"));
        return res.end(JSON.stringify({result})+"\n");
      }
      if(path==="/api/fork") return sendJson(res,fork(data));
      if(path==="/api/schematic") {
        const selection=typeof data.selection==="string"?choices.get(data.selection):undefined;
        let payload;
        let key="";
        const frames:unknown[]=[];
        if(data.kind==="modules"||data.kind==="rtc"){
          if(typeof data.project!=="string"||data.official||data.engineering||data.selection)
            throw new RequestError(400,"模块草稿只能从已确认的项目生成。");
          const d=checkDialog(data.project,data.anchor);
          const offer=drawingOffer(d);
          if(!d.run||d.draft||offer?.kind!=="modules"||d.run.state.revision!==data.revision)
            throw new RequestError(400,"请先确认当前方案，再生成模块原理图。");
          if(data.kind==="rtc"){
            if(!offer.rtc)throw new RequestError(400,"当前方案不支持独立计时板");
            payload={rtc:d.run};
          }else{
            payload={modules:d.run,suggested:offer.suggested};
            key=sheetKey(d.run,offer.suggested);
          }
        }else{
          const options=selection?.options;
          if(!options||typeof data.index!=="number"||!Number.isInteger(data.index)||!options[data.index])
            throw new RequestError(400,"找不到刚刚选定的物料，重新选型后再试。");
          payload={choice:options[data.index],official:data.official===true,spec:data.engineering===true?selection?.spec:undefined};
        }
        if(generating||sourcing)throw new RequestError(409,"正在核对器件或生成工程，请稍后重试。");
        const id=typeof data.job==="string"&&/^[a-zA-Z0-9-]{12,64}$/.test(data.job)?data.job:"";
        job=id?{id,steps:[]}:undefined;
        const streaming=req.headers.accept==="application/x-ndjson";
        if(streaming){
          res.setHeader("Content-Type","application/x-ndjson; charset=utf-8");
          res.flushHeaders();
        }
        generating=true;
        const {dir,info}=await new Promise<ReturnType<typeof buildSchematic>>((resolve,reject)=>{
          const worker=new Worker(new URL("./schematic.ts",import.meta.url),{workerData:payload});
          worker.on("message",v=>{
            if(typeof v.stage==="string") {
              if(key&&["plan","part","estimate","layout","track","via"].includes(v.frame?.kind))frames.push(v.frame);
              if(v.stage&&job?.id===id)job.steps.push(v.stage);
              if(streaming&&!res.destroyed)res.write(JSON.stringify({stage:v.stage,frame:v.frame})+"\n");
              return;
            }
            v.error?reject(Error(v.error)):resolve(v);
          });
          worker.once("error",reject);
          worker.once("exit",()=>reject(Error("原理图生成未完成。")));
        }).finally(()=>{generating=false});
        if(key)saveSheet(key,dir,frames);
        const result={...artifacts(dir,info),steps:job?.steps};
        if(streaming)return res.end(JSON.stringify({result})+"\n");
        return sendJson(res,result);
      }
      if(path==="/api/parts") {
        const {dir,report,bills,spec}=await parts(data);
        const id=randomUUID();
        const files:Record<string,string>={};
        for(const name of downloads) {
          if(!existsSync(join(dir,name))) continue;
          files[name]="/api/files/"+id+"/"+name;
          reports.set(files[name],{dir,name});
        }
        if(choices.size>=24)choices.delete(choices.keys().next().value!);
        choices.set(files["selection.json"],{options:report.options,spec});
        return sendJson(res,{report,files,bills,engineeringBlocks:report.options.map(c=>engineeringBlock(c,spec))});
      }
      throw new RequestError(404,"没有该接口");
    } catch(error) {
      req.resume();
      if(res.destroyed) return;
      if(res.headersSent){
        if(!res.writableEnded && String(res.getHeader("Content-Type")||"").startsWith("application/x-ndjson"))
          res.end(JSON.stringify({error:error instanceof Error && !("code" in error)?error.message:"工程生成中断，请检查客户端状态。",
            ...((error as any).scopeExpansion?{scopeExpansion:(error as any).scopeExpansion}:{})})+"\n");
        else if(!res.writableEnded)res.end();
        return;
      }
      if(!(error instanceof Error) || "code" in error || error instanceof SyntaxError || error instanceof TypeError)
        return sendJson(res,{error:"处理失败，请检查本机存档和工作目录"},500);
      const status=error instanceof RequestError?error.status:error instanceof RevisionConflict?409:400;
      sendJson(res,{error:error.message,...((error as any).scopeExpansion?{scopeExpansion:(error as any).scopeExpansion}:{})},status);
    }
  });
}

export function openBrowser(url:string) {
  const command=process.platform==="win32"?join(process.env.SystemRoot??"C:\\Windows","explorer.exe"):
    process.platform==="darwin"?"open":"xdg-open";
  const child=spawn(command,[url],{windowsHide:true,stdio:"ignore",shell:false});
  child.on("error",()=>console.warn("请在浏览器中手动打开 "+url));
  child.unref();
}

function start(args:string[]) {
  let port:number|undefined, open=false;
  while(args.length) {
    const arg=args.shift();
    if(arg==="--open") open=true;
    else if(arg==="--port" && port===undefined && /^\d{1,5}$/.test(args[0]) && Number(args[0])<=65535)
      port=Number(args.shift());
    else throw Error("用法 node src/web/server.ts [--port 4177] [--open]");
  }
  const server=createServer();
  server.on("error",(error:NodeJS.ErrnoException)=>{
    if(port===undefined && error.code==="EADDRINUSE") {
      port=0;
      server.listen(port,host);
      return;
    }
    console.error("工作台无法启动："+error.message);
    process.exitCode=1;
  });
  server.once("listening",()=>{
    const address=server.address();
    if(!address || typeof address==="string") return;
    const url="http://"+host+":"+address.port+"/";
    if(process.env.WISHBOARD_DESKTOP==="1") {
      // 只有桌面宿主持有这个写端。正常退出或意外终止都会关闭它。
      const exit=()=>{server.close();process.exit(0)};
      process.stdin.once("end",exit).once("error",exit).resume();
      console.log("WISHBOARD_READY "+url);
    } else console.log("愿板 WishBoard　"+url+"\n按 Ctrl+C 关闭工作台");
    if(open) openBrowser(url);
  });
  server.listen(port??4177,host);
}

if(import.meta.main) {
  try { start(process.argv.slice(2)); }
  catch(error) { console.error((error as Error).message); process.exitCode=1; }
}
