import {randomBytes} from "node:crypto";
import {spawnSync} from "node:child_process";
import {cpSync,existsSync,lstatSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,renameSync,writeFileSync} from "node:fs";
import {basename,join} from "node:path";
import {fileURLToPath} from "node:url";
import {checkSectionFile} from "../schematic/sections.ts";
import {call} from "../eda.ts";
import {writeFixture} from "./interconnect.ts";

const json=(f:string)=>JSON.parse(readFileSync(f,"utf8"));
const clean=(path:string)=>realpathSync(path).replaceAll("\\","/");
const id=()=>randomBytes(8).toString("hex");
const filename="WishBoard-M4.eprj3";
export type Stage="schematic"|"pcb"|"sim";

// Build a native NGspice page from the divided drawing without changing the
// release project. The drawing is a starting point for component model binding.
function simulationPage(project:string,sheet:string){
 const cfg=join(project,filename),p=json(cfg),group=id(),page=id(),now=Date.now(),version=String(now);
 const target=join(project,"sch","Simulation1");
 mkdirSync(target);
 const base={client:id(),updateTime:now,version,editVersion:"2.3.0",user:{}};
 const title="Simulation1",meta={title:"NGspice1",docType:8,source:"",zIndex:1,simSchematic:group};
 const row=(type:string,data:object)=>JSON.stringify({type})+"||"+JSON.stringify(data)+"|";
 writeFileSync(join(target,title+".ecfg"),row("DOCHEAD",{...base,docType:"SIMULATION_SCH",uuid:group})+
   '\n{"type":"META","ticket":1,"id":"META"}||'+JSON.stringify({title,source:"",zIndex:null}));
 let active=false,found=false;
 const out=readFileSync(sheet,"utf8").trimEnd().split(/\r?\n/).map(line=>{
   const cut=line.indexOf("||"),header=JSON.parse(line.slice(0,cut));
   if(header.type==="DOCHEAD"){
     active=JSON.parse(line.slice(cut+2,-1)).docType==="SCH_PAGE";
     if(active)return row("DOCHEAD",{...base,docType:"SIMULATION",uuid:page});
   }
   if(active&&header.type==="META"){
     found=true;return JSON.stringify(header)+"||"+JSON.stringify(meta)+"|";
   }
   return line;
 });
 if(!found)throw Error("未找到原理图页，不能创建仿真文档");
 writeFileSync(join(target,meta.title+".esch2"),out.join("\n")+"\n");
 p.profile.simSchematics={[group]:{uuid:group,title,source:"",version,updateTime:now}};
 p.profile.simulations={[page]:{uuid:page,...meta,version}};
 writeFileSync(cfg,JSON.stringify(p,null,2));
}

export function prepareEditor(dir:string,stage:Stage){
 const {info}=json(join(dir,"summary.json")),d=json(join(dir,"design.json"));
 const name=d.sheetNames[0]+".esch2";
 if(basename(name)!==name||!/^[\w-]+\.esch2$/.test(name))throw Error("原理图名称无效");
 const sheet=join("sch","Schematic1",name);
 if(stage==="pcb"&&info.graph)throw Error("当前 AI 设计只有布局研究，尚未生成原生 PCB。");
 const fixture=stage==="pcb"&&!!info.modules;
 if(stage==="pcb"&&!fixture&&!info.engineering&&!info.channelBoard)throw Error("该方案尚未生成 PCB");
 const label=fixture?"review-interconnect-v2":"review-drawing";
 const work=join(dir,label),project=join(work,"WishBoard-M4");
 const verify=(root:string)=>{
   checkSectionFile(join(root,sheet),info.sections,d);
   if(!fixture)checkSectionFile(join(root,"sch","Simulation1","NGspice1.esch2"),info.sections,d,"SIMULATION");
 };
 const original=join(dir,"WishBoard-M4");
 checkSectionFile(join(original,sheet),info.sections,d);
 if(!existsSync(work)){
   const tmp=mkdtempSync(join(dir,"studio-")),target=join(tmp,"WishBoard-M4");
   if(fixture)writeFixture(dir,tmp,info.sections);
   else{
     cpSync(original,target,{recursive:true,filter:path=>{
       if(lstatSync(path).isSymbolicLink())throw Error("工程含外部链接");
       return true;
     }});
     simulationPage(target,join(target,sheet));
   }
   verify(target);
   renameSync(tmp,work);
 }
 if(!lstatSync(work).isDirectory()||!lstatSync(project).isDirectory()||!lstatSync(join(project,filename)).isFile())
   throw Error("嘉立创工作副本路径异常");
 // Reuse the editable project on later visits, never overwrite the user's changes.
 const path=clean(join(project,filename)),profile=json(path).profile;
 const set=stage==="sim"?profile.simulations:stage==="pcb"?profile.pcbs:profile.sheets;
 const docs=Object.keys(set??{});
 const expected=stage==="sim"?"NGspice1":stage==="pcb"?"PCB1":d.sheetNames[0];
 const uuid=docs.length===1?docs[0]:docs.find(key=>set[key].title===expected);
 if(!uuid)throw Error("找不到目标图页，请在嘉立创检查工程");
 const report=fixture?json(join(work,"review.json")):null;
 return {path,uuid,stage,fixture,warnings:report?report.drc.warnings+report.pad.warnings.length:0};
}

export function openEditor(dir:string,stage:Stage){
 const target=prepareEditor(dir,stage);
 const existing=call("session","list").find((v:{path?:string,headless?:boolean,status:string})=>v.status==="alive"&&!v.headless&&v.path?.replaceAll("\\","/")===target.path);
 const session=existing??call("open","--path",target.path,"--headless","false");
 if(!session?.sessionId||session.headless||session.path?.replaceAll("\\","/")!==target.path)
   throw Error("嘉立创未打开此工作副本，请检查专业版和 CLI 连接");
 const script=clean(fileURLToPath(new URL("./focus-editor.js",import.meta.url)));
 const focus=(probe=false)=>call("invoke","--session",String(session.sessionId),"--code-file",script,
   "--timeout","30000","--args",JSON.stringify({...target,probe}));
 function showWindow(activateTree:boolean){
   if(process.platform!=="win32")return;
   const helper=fileURLToPath(new URL("./focus-window.ps1",import.meta.url));
   const bundled=join(process.env.USERPROFILE??"",".cache","codex-runtimes","codex-primary-runtime","dependencies","native","powershell","pwsh.exe");
   for(const host of ["pwsh.exe",...(existsSync(bundled)?[bundled]:[]),"powershell.exe"]){
     const opened=spawnSync(host,["-NoProfile","-NonInteractive","-File",helper],{
       windowsHide:true,timeout:16000,env:{...process.env,WB_REVIEW_PROJECT:target.path,WB_REVIEW_ACTION:activateTree?"sim":"show"}});
     if(!opened.error)return opened.status;
   }
 }
 // Wait for the native project before inspecting the tree. A warm session can
 // reactivate the exact UUID via the editor API without touching the tree.
 let result=focus(true);
 if(!result?.needsTree)showWindow(false);
 else{
   for(let attempt=0;attempt<2&&result?.needsTree;attempt++){
     const code=showWindow(true);
     result=focus();
     if(result?.needsTree)console.warn("仿真页未就绪，窗口状态",code);
   }
   if(result?.needsTree)throw Object.assign(Error("请在嘉立创左侧展开 Simulation1，打开 NGspice1。此页尚需绑定器件模型。"),{check:"connection"});
 }
 if(result?.uuid!==target.uuid)throw Object.assign(Error("已打开工程，未能确认指定图页，请在工程树选择对应文档。"),{check:"connection"});
 if(target.fixture&&result.passed!==true){
   if(result.netMismatch)throw Object.assign(Error("试验板已打开，嘉立创提示网表不同步，请在工作副本核对器件和连线。"),{check:"netlist"});
   throw Object.assign(Error("试验板已打开，尚未通过原生 DRC，请在嘉立创查看检查记录。"),{check:"route"});
 }
 return {stage,fixture:target.fixture,warnings:target.warnings,fixtureDrc:target.fixture&&result.passed===true};
}
