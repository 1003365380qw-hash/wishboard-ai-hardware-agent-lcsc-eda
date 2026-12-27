import {spawnSync} from "node:child_process";
import {createRequire} from "node:module";
import {mkdirSync, mkdtempSync,readFileSync,writeFileSync,lstatSync,existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {crc32,deflateRawSync} from "node:zlib";
import {defineSchematic,wireSheet,type Diagram} from "./design.ts";
import {moduleDesign} from "./modules.ts";
import {graphStudy} from "../engineering/graph-study.ts";
import type {Run} from "../wish/store.ts";
import type {Choice} from "../parts/types.ts";
import {bill} from "../parts/csv.ts";
import {inspectSchematic} from "../eda.ts";
import {compareNative} from "./check.ts";
import {checkSectionFile,checkSections,environmentSections,type Section} from "./sections.ts";
import {checkDrawing} from "../inspection.ts";
import {randomBytes} from "node:crypto";
import {legend,placement,type BoardSpec,copperIds} from "../engineering/layout.ts";
import {generate,verify,verifyRouting,readCopper,renderLayers,type Progress} from "../engineering/generate.ts";
import {channelPlan,channelSpec,connectChannels} from "../engineering/channels.ts";
import {channelSimulation} from "../engineering/channel-simulation.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {journal,digestOf,noteFailure,type Stage} from "../../skills/wishboard-hardware/scripts/experience.ts";
import {evidence} from "../../skills/wishboard-hardware/scripts/evidence.ts";
import {compareBoard} from "../agent/native-board.ts";
import {rtcPlan,rtcScope,connectRTC,rtcStudy,supportsRTC} from "../engineering/rtc.ts";
import {checkBindings} from "../parts/bind.ts";
import {markPorts,readBoardArt} from "../engineering/board-art.ts";
import {renderPcb} from "../web/public/pcb-art.js";
import {population,populationSvg} from "../web/public/populated.js";

const scripts=fileURLToPath(new URL("../../.agents/skills/easyeda-eprj3/scripts/",import.meta.url));
export const available=()=>existsSync(join(scripts,"build.js"));
const entry="WishBoard-M4.eprj3";
const json=(file:string)=>JSON.parse(readFileSync(file,"utf8"));
export function run(script:string,...args:string[]){
 const result=spawnSync(process.execPath,[join(scripts,script+".js"),...args],{encoding:"utf8",windowsHide:true,
   timeout:300000,maxBuffer:8*1024*1024});
 if(result.status!==0||result.error)throw Error("原理图生成或校验未通过。"+(result.stderr||"请检查 easyeda-eprj3 依赖。").trim().slice(-170));
 return result.stdout;
}

// 仅适用于新建工程，修整 2.2.13 模板的空图框和兼容字段。
export function normalize(file:string,sections?:Section[],leftPorts=new Set<string>(),labels?:ReturnType<typeof legend>,
    draft?:{title:string,revision:number,notes:string[]}){
 const rows=readFileSync(file,"utf8").trimEnd().split(/\r?\n/),out:string[]=[];
 const wires=new Set<string>();
 const wireNets=new Map<string,string>();
 const reversed=new Map<string,number>();
 const width=Math.max(draft?1680:0,...(sections??[]).map(s=>s.right+35));
 const height=Math.max(draft?1170:0,...(sections??[]).map(s=>s.top+35));
 let page=false,ticket=0;
 const records=rows.map(line=>{
   const cut=line.indexOf("||");
   return {head:JSON.parse(line.slice(0,cut)),data:JSON.parse(line.slice(cut+2).replace(/\|$/,"")||"null")};
 });
 // Certain supplier symbols contain a literal MPN over the library's live
 // value field. Preserve the device, restore its expression, re-run native DRC.
 const expressions=new Map<string,string>();
 for(const {head,data} of records){
   if(head.type==="META"&&data?.attributes?.Name==="={Value}"&&data.attributes.Value&&
      data.attributes["Manufacturer Part"]===data.title)expressions.set(data.title,data.attributes.Name);
   if(head.type==="DOCHEAD")page=data.docType==="SCH_PAGE";
   if(!page||!data)continue;
   ticket=Math.max(ticket,head.ticket||0);
   if(head.type==="WIRE")wires.add(head.id);
   if(head.type==="COMPONENT"&&leftPorts.has(data.x+","+data.y))reversed.set(head.id,data.x);
   if(head.type==="ATTR"&&data.key==="NET")wireNets.set(data.parentId,data.value);
 }
 page=false;
 for(const [j,{head,data}] of records.entries()){
   if(head.type==="DOCHEAD")page=data.docType==="SCH_PAGE";
   if(head.type==="COMPONENT"&&expressions.has(data?.attrs?.Name))
     data.attrs.Name=expressions.get(data.attrs.Name);
   // Local power symbols already use the native three-bar ground geometry.
   // Match the EDA library name without changing the GND network or labels.
   if(sections&&head.type==="META"&&data?.title==="GND"&&(data.docType===18||data.attributes?.["Global Net Name"]==="GND")){
     data.title="Ground-GND";
     if(data.attributes?.SymbolName){
       const symbol=JSON.parse(data.attributes.SymbolName);
       data.attributes.SymbolName=JSON.stringify({...symbol,name:data.title});
     }
   }
   // The toolkit sizes the page from wire endpoints, excluding the section
   // headings and margins. Extend both the frame definition and its instance.
   if(sections){
     const attrs=head.type==="META"&&data?.attributes;
     if(attrs?.Border){
       if(Number(attrs.Width)<width)attrs.Width=String(width);
       if(Number(attrs.Height)<height)attrs.Height=String(height);
     }
     if(page&&head.type==="ATTR"&&data?.key==="Width"&&Number(data.value)<width)data.value=String(width);
     if(page&&head.type==="ATTR"&&data?.key==="Height"&&Number(data.value)<height)data.value=String(height);
   }
   if(page&&sections&&data){
     if(head.type==="ATTR"&&data.key==="Name"&&expressions.has(data.value))data.value=expressions.get(data.value);
     if(head.type==="COMPONENT"&&reversed.has(head.id))data.rotation=180;
     if(head.type==="ATTR"&&reversed.has(data.parentId)&&["Name","Global Net Name"].includes(data.key)){
       data.x=reversed.get(data.parentId)!-45;
       data.align="RIGHT_MIDDLE";
     }
     // 每段引线已有独立的网络端口或电源符号，避免叠画第二个网络名。
     if(head.type==="ATTR"&&wires.has(data.parentId)&&data.key==="NET")continue;
     if(head.type==="LINE"&&/^(?:VBUS|VCC3V3|GND|VIN[0-9P]*|VIO|VACT|VBAT)$/.test(wireNets.get(data.lineGroup)||""))
       Object.assign(data,{strokeColor:"#D90000",strokeWidth:2});
   }
   if(head.type==="OBJ"&&data?.content==="blob:56eab000776c877d1322f55b5cf782d47e0f458623dfd2bbcc2fb4c34ddd8233")continue;
   if(head.type==="PREFERENCE")data.preferenceConfig??="";
   if(labels&&head.type==="ATTR"&&data?.key==="Designator"&&data.layerId===3&&Object.hasOwn(labels,data.value))
     Object.assign(data,labels[data.value]);
   if(head.type==="ATTR"&&data?.key==="NO_CONNECT")
     Object.assign(data,{keyVisible:false,valueVisible:false,rotation:null,color:null,fillColor:null,
       fontFamily:null,fontSize:null,strikeout:null,underline:null,italic:null,fontWeight:null,align:null,...data});
   if(head.type==="PRIMITIVE"&&data)data.display??=true;
   out.push(JSON.stringify(head)+"||"+(data?JSON.stringify(data):"")+"|");
   if(head.type==="DOCHEAD"&&data.docType==="SCH_PAGE"&&records[j+1]?.head.type!=="CANVAS")
     out.push('{"type":"CANVAS","ticket":2,"id":"CANVAS"}||{"originX":0,"originY":0,"yAxisDirection":"up"}|');
 }
 if(page&&sections){
   const put=(type:string,body:object)=>{
     const head={type,ticket:++ticket,id:randomBytes(8).toString("hex")};
     out.push(JSON.stringify(head)+"||"+JSON.stringify({groupId:"",locked:false,zIndex:ticket,rotation:0,yAxisDirection:"up",fillColor:null,...body})+"|");
   };
   for(const {title:value,left:dotX1,bottom:dotY1,right:dotX2,top:dotY2} of sections){
     put("RECT",{dotX1,dotY1,dotX2,dotY2,radiusX:6,radiusY:6,strokeColor:"#4A7EBB",strokeStyle:"SHORT_DASH",strokeWidth:1,fillStyle:"NONE"});
     put("TEXT",{value,x:dotX1+12,y:dotY2-18,color:"#1F4E79",fontFamily:null,fontSize:12,fontWeight:true,
       italic:null,underline:null,strikeout:null,align:"LEFT_MIDDLE"});
   }
   if(draft){
     // Keep the section index and limitations legible in a standalone PDF.
     const note=(value:string,x:number,y:number)=>put("TEXT",{value,x,y,color:"#1F4E79",fontFamily:null,
       fontSize:12,fontWeight:true,italic:null,underline:null,strikeout:null,align:"LEFT_MIDDLE"});
     const name=Array.from(draft.title.replace(/[\p{Cc}|]/gu," ")).slice(0,23).join("");
     note("WishBoard    /    "+name+"    /    V"+draft.revision,82,182);
     note("模块原理图草稿    ·    "+sections.length+" 个功能区    ·    "+sections.flatMap(s=>s.refs).length+" 个符号",82,152);
     note("端口编号仅表示逻辑连接，封装和实际引脚待核对。",82,110);
     note("选型、接口和供电参数确认前，请勿用于制板。",82,82);
     const rows=Math.ceil(sections.length/2);
     sections.forEach(({title,refs},k)=>note(title+"     /     "+refs.join("  "),610+Math.floor(k/rows)*505,182-k%rows*24));
   }
 }
 writeFileSync(file,out.join("\n")+"\n");
}

// 固定的 ASCII 文件清单，保留原生文件夹工程的相对路径，不接收用户路径。
export function archive(dir:string,names:string[]){
 const bodies:Buffer[]=[],entries:Buffer[]=[];
 let offset=0;
 for(const name of names){
   const bytes=readFileSync(join(dir,name)),data=deflateRawSync(bytes),key=Buffer.from(name);
   const local=Buffer.alloc(30);
   local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);
   local.writeUInt16LE(33,12);local.writeUInt32LE(crc32(bytes),14);
   local.writeUInt32LE(data.length,18);local.writeUInt32LE(bytes.length,22);local.writeUInt16LE(key.length,26);
   const index=Buffer.alloc(46);
   index.writeUInt32LE(0x02014b50,0);index.writeUInt16LE(20,4);local.copy(index,6,4);index.writeUInt32LE(offset,42);
   bodies.push(local,key,data);entries.push(index,key);
   offset+=local.length+key.length+data.length;
 }
 const footer=Buffer.alloc(22),table=Buffer.concat(entries);
 footer.writeUInt32LE(0x06054b50);footer.writeUInt16LE(names.length,8);footer.writeUInt16LE(names.length,10);
 footer.writeUInt32LE(table.length,12);footer.writeUInt32LE(offset,16);
 return Buffer.concat([...bodies,table,footer]);
}
export const boardTask=(choice:Choice,official:boolean,spec?:BoardSpec)=>digestOf(["board",choice.rows.map(r=>[r.refs,r.part.code]),official,spec?.fields,spec?.locks]);
export const moduleTask=(run:Run,suggested?:number)=>digestOf(["modules",run.state.fields,run.state.locks,run.brief.text,run.brief.design,suggested]);
function monitored<T>(task:string,progress:Progress,build:(notify:Progress,task:string)=>T){
 let stage:Stage="schematic";
 const notify:Progress=(message,data)=>{
   if(data?.kind==="estimate"||message.includes("仿真"))stage="simulation";
   if(data?.kind==="layout"||message.includes("铺地"))stage="pcb";
   if(data?.kind==="shell")stage="enclosure";
   if(data?.kind==="checking")stage="schematic";
   if(message.includes("制板文件")||message.includes("工程包"))stage="export";
   progress(message,data);
 };
 try{
   const prior=journal.recall(["schematic","simulation","pcb","export","enclosure"],task);
   if(prior.length)progress("复查历史问题 · "+prior.length+" 类",{kind:"lessons",prior});
   return build(notify,task);
 }catch(error){
   const action=noteFailure(stage,error,task,policy.digest);
   progress("复查建议 · "+action);
   throw error;
 }
}
export function buildSchematic(choice:Choice,official=false,spec?:BoardSpec,progress:Progress=()=>{}) {
 return monitored(boardTask(choice,official,spec),progress,(notify,task)=>{
   const design=defineSchematic(choice,official);
   return buildProject(task,design,bill(choice),environmentSections(design.parts.map(p=>p.id),official),official,spec,notify);
 });
}
export function buildModuleSheet(run:Run,suggested?:number,notify:Progress=()=>{}) {
 return monitored(moduleTask(run,suggested),notify,(progress,task)=>{
 const aiGraph=run.brief.design;
 if(aiGraph){
   const {design,bom,notes,sections}=moduleDesign(run,suggested);
   return buildProject(task,design,bom,sections,false,undefined,progress,{revision:run.state.revision,title:aiGraph.title,notes},undefined,undefined,run);
 }
 const spec=channelSpec(run);
 if(spec){
   const plan=channelPlan(spec);
   return buildProject(task,plan.design,plan.bom,plan.sections,true,undefined,progress,undefined,plan);
 }
 const {design,bom,notes,sections}=moduleDesign(run,suggested);
 return buildProject(task,design,bom,sections,false,undefined,progress,{revision:run.state.revision,title:run.brief.plan!.title,notes});
 });
}
export function buildRTC(run:Run,notify:Progress=()=>{}){
 if(!supportsRTC(run))throw Error("工程与独立计时子板的器件或锁定约束不符");
 return monitored(digestOf(["rtc",run.state.fields,run.state.locks]),notify,(progress,task)=>{
   const rtc=rtcPlan();
   return buildProject(task,rtc.design,rtc.bom,rtc.sections,true,undefined,progress,undefined,undefined,rtc);
 });
}
function buildProject(task:string,design:Diagram,bom:string,sections:Section[],official:boolean,spec:BoardSpec|undefined,progress:Progress,
 modules?:{revision:number,title:string,notes:string[]},channel?:ReturnType<typeof channelPlan>,rtc?:ReturnType<typeof rtcPlan>,aiRun?:Run) {
 progress("核对器件与原理图连接");
 if(spec&&!official)throw Error("工程布线需要嘉立创专业版系统库");
 if(!available())throw Error("未发现 easyeda-eprj3 工程技能，请按工作台指南安装。");
 for(const path of ["runs",join("runs","schematics")]){
  if(!existsSync(path))mkdirSync(path);
  if(!lstatSync(path).isDirectory())throw Error("工程目录异常");
 }
 const dir=mkdtempSync(join("runs","schematics","design-")), project=join(dir,"WishBoard-M4");
 const source=join(dir,"design.json"),report=join(dir,"build.json"),audit=join(dir,"audit.json");
 const layout=rtc?.layout??channel?.layout??(spec?placement(design,spec):null);
 const args=["--design",source,"--dir",project,...(layout?[]:["--schematic-only"])];
 const parts=design.parts.map(({id,value})=>({id,value,at:design.sch.place[id]}));
 checkSections(sections,parts);
 progress("按功能分区放置原理图符号",{kind:"plan",parts,official,modules,sections,channel:channel?.spec});
 const sheet="sch/Schematic1/"+design.sheetNames[0]+".esch2";
 const ids=design.parts.map(p=>p.id);
 const save=()=>writeFileSync(source,JSON.stringify({...design,...layout},null,2)+"\n");
 save();
 const geo=JSON.parse(run("build",...args,"--geometry"));
 const bindings=official&&layout?checkBindings(design,geo,!!rtc):[];
 progress("连接引脚与网络");
 const nets=wireSheet(design,geo,(ref,pins,leads)=>progress("",{kind:"part",ref,leads,
   pins:pins.map(({num,net,rotation,sheetAt})=>({num,net,rotation,sheetAt}))}));
 const outputs=spec&&layout?generate(dir,design,spec,layout,geo.footprints,progress):null;
 const files=outputs?.files??[];
 if(bindings.length){
   writeFileSync(join(dir,"pinout.json"),JSON.stringify(bindings,null,2)+"\n");
   files.push("pinout.json");
 }
 const timing=rtc?rtcStudy():null;
 if(rtc&&layout&&timing){
   progress("仿真复核 3.3 V 总线上升时间");
   progress("按实际引脚和焊盘布线",{kind:"layout",board:layout.board,place:layout.pcb.place,pads:geo.footprints});
   connectRTC(layout,geo.footprints);
   for(const track of layout.pcb.tracks)progress("",{kind:"track",track});
   for(const via of layout.pcb.vias)progress("",{kind:"via",via});
   const cpl=["Designator,Mid X,Mid Y,Layer,Rotation",...Object.entries(layout.pcb.place).map(([ref,[x,y,a]])=>
     [ref,(x*.0254).toFixed(4)+"mm",(y*.0254).toFixed(4)+"mm","Top",a].join(","))].join("\r\n");
   const diagrams={...renderLayers(layout,geo.footprints),"waveforms.svg":timing.svg,"waveforms.csv":timing.csv,
     "simulation.json":JSON.stringify(timing.report,null,2),"CPL.csv":cpl,"scope.txt":rtcScope};
   for(const [name,body] of Object.entries(diagrams)){writeFileSync(join(dir,name),body);files.push(name)}
 }
 const sweep=channel?channelSimulation(channel.spec):null;
 if(channel&&sweep&&layout){
   progress(sweep.report.summary,{kind:"estimate",channel:sweep.report,sweep:sweep.sweep});
   progress("按实际焊盘布线 · "+layout.board.layers+" 层",{kind:"layout",board:layout.board,place:layout.pcb.place,pads:geo.footprints});
   connectChannels(channel,geo.footprints,progress);
   const diagrams={...renderLayers(layout,geo.footprints),"waveforms.svg":sweep.svg,"waveforms.csv":sweep.csv,
     "simulation.json":JSON.stringify(sweep.report,null,2)};
   for(const [name,body] of Object.entries(diagrams)){writeFileSync(join(dir,name),body);files.push(name)}
 }
 save();
 progress("写入嘉立创可编辑工程",{kind:"checking",parts:ids.length,nets:Object.keys(nets).length,wires:design.sch.wires.length});
 run("build",...args,"--plan");
 try{run("build",...args,"--report",report)}
 catch(error){
   if(layout&&existsSync(report)){
     const result=json(report);
     if(result.drc?.errors)throw Error("工程布线未通过检查，共 "+result.drc.errors+" 个错误。请查看 "+report+"，未导出制造文件。");
     if(result.netcheck?.match===false)throw Error("工程原理图和 PCB 网表不一致，已停止导出。");
   }
   throw error;
 }
 const left=new Set(design.sch.ports.filter(t=>t.dir?.x===-1).map(t=>t.at.join(",")));
 normalize(join(project,sheet),sections,left,undefined,modules);
 progress("核对功能分区、标题、元件和引线");
 checkSectionFile(join(project,sheet),sections,design);
 const pcbFile=join(project,"pcb","PCB1.epcb2");
 progress("检查工程文件",{kind:"gate",key:"files"});
 let copper,planes;
 if(layout){
   progress("按实际铜层铺地与网络回读");
   normalize(pcbFile);
   planes=fillLayers(project,layout.board);
   const silk=rtc?rtc.silk:channel?Object.fromEntries(Object.entries(layout.pcb.place).map(([ref,[x,y]])=>[ref,
     {x:x+(ref[0]==="J"?-115:65),y:y-14,fontSize:28,strokeWidth:5,angle:0,origin:"LEFT_BOTTOM"}])):legend(layout);
   normalize(pcbFile,undefined,new Set(),silk);
   const ports=markPorts(pcbFile,layout,geo.footprints,parts);
   const physical=compareBoard(pcbFile,design,layout);
   const artwork=readBoardArt(pcbFile,layout.board,planes,ids);
   if(artwork.missing.length)throw Error("无法还原地铜图层 "+artwork.missing.join("、"));
   for(const [id,name] of ports)if(artwork.roles[id]?.value!==name)throw Error("接口丝印回读不一致 "+id);
   const unmarked=ids.filter(id=>!artwork.silk[id]);
   if(unmarked.length)throw Error("PCB 丝印缺少可见位号 "+unmarked.join("、"));
   progress("读取实铺铜和位号",artwork);
   const base={layout:{board:layout.board,place:layout.pcb.place,pads:geo.footprints},
     copper:[...layout.pcb.tracks.map(track=>({track})),...layout.pcb.vias.map(via=>({via}))],
     plan:{parts},artwork};
   const assembled=population({},{...base,layer:0});
   if(!assembled?.placed||assembled.parts.length!==ids.length)throw Error("装配位号或封装缺失，暂停导出");
   writeFileSync(join(dir,"populated.svg"),populationSvg(assembled,"iso",true));
   files.push("populated.svg","routing.svg");
   for(const layer of [0,...copperIds(layout.board.layers)]){
     const name=!layer?"routing.svg":layer===1?"top.svg":layer===2?"bottom.svg":"inner-"+(layer-14)+".svg";
     writeFileSync(join(dir,name),renderPcb({...base,layer},false));
   }
   writeFileSync(join(dir,"native-pcb.json"),JSON.stringify({...physical,portSilk:artwork.roles},null,2)+"\n");
   files.push("native-pcb.json");
   if(!channel&&!rtc)copper={...readCopper(pcbFile,planes[0].id),planes};
   progress("地铜回读完成",{kind:"gate",key:"copper"});
 }
 progress(official?"复验图面、网表与电气规则":"复核草稿网表");
 const drawing=official&&!channel?checkDrawing(join(project,sheet),dir):null;
 run("netlist","--dir",project,"--design",source,"--audit",audit);
 const result=json(report),check=json(audit).mechanical;
 if(official&&result.schDrc?.total){
   const lib=createRequire(import.meta.url)(join(scripts,"lib","cli-lib.js"));
   const final=lib.schDrc(project);
   writeFileSync(join(dir,"final-sch-drc.json"),JSON.stringify(final,null,2));
   if(final.passed!==true||!Array.isArray(final.violations)||final.violations.length)
     throw Error("客户端电气检查未通过，请查看 final-sch-drc.json");
   result.schDrc={...final,total:final.violations.length};
 }
 // 无极性器件的方案没有 intent 报告，存在极性标记时必须检查。
 const polarity=design.parts.some(p=>p.polarity);
 if(!check.ok||!check.netcheck.match||result.erc.errors.length||result.intent?.errors.length||
    (polarity&&!result.intent)||result.validate.errors.length)
   throw Error("原理图未通过离线检查，已停止导出。");
 const native=official?inspectSchematic(project,sheet):null;
 const readback=native?compareNative(readFileSync(join(dir,"native.net"),"utf8"),native.refs,nets,ids):null;
 if(native&&(!native.passed||result.schDrc?.total!==0))
   throw Error("客户端电气检查未通过，已停止导出。请查看本机 runs/schematics 下的检查报告。");
 progress("引脚与网表复核完成",{kind:"gate",key:"netlist"});
 if(aiRun)progress("按本版网表核对测试、器件和布局");
 const graph=aiRun?.brief.design?graphStudy(aiRun.brief.design,nets,aiRun.state.fields.holes):undefined;
 if(layout){
   progress("复核 PCB、制板文件与装配");
   const drc=run("drc","--dir",project,"--routed","--design",source,"--json");
   writeFileSync(join(dir,"routed-drc.json"),drc);
   result.drc=JSON.parse(drc);
   files.push("routed-drc.json");
 }
 const engineering=layout&&outputs&&copper?{...verify(dir,project,layout,outputs,result,run("padcheck","--dir",project,"--json")),copper}:null;
 const channelBoard=channel&&layout&&sweep?{...verifyRouting(dir,project,layout,files,result,
   run("padcheck","--dir",project,"--json"),design.sheetNames[0]),simulation:sweep.report,planes}:null;
 const rtcBoard=rtc&&layout&&timing?{...verifyRouting(dir,project,layout,files,result,
   run("padcheck","--dir",project,"--json"),design.sheetNames[0]),simulation:timing.report,planes}:null;
 if(rtcBoard&&!rtcBoard.gerber.verified)throw Error("工程计时子板制板文件缺少回读验证，暂停交付");
 const info={policy,parts:design.parts.length,nets:Object.keys(nets).length,wires:design.sch.wires.length,modules,sections,
   ercErrors:result.erc.errors.length,ercWarnings:result.erc.warnings.length,layoutScore:result.lint.score,netMatch:check.ok,
   nativeVerified:!!native?.passed,readback,drawing,
   engineering,channelBoard,rtcBoard,...(graph?{graph}:{}),
   pending:rtcBoard?["供电与总线实测","排针装配与坐标角度","外部主控固件","整机集成与实样测试"]:channelBoard?[...(channelBoard.gerber.verified?[]:["Gerber 与钻孔比对"]),"物料与封装实物匹配","额定值及容差","负载和实测波形","可制造性复审"]:
     engineering?[...(engineering.gerber?.verified?[]:["Gerber 与钻孔比对"]),"完整器件模型与实测波形","外壳实物试装","回流与可制造性复审"]:
     [...(modules?["器件选型与真实引脚核对","封装匹配"]:[]),"电路仿真","PCB 布局布线与连通性","PCB DRC","Gerber 与钻孔比对","外壳配合","实物测试"],
   manufacturingReady:false,scope:rtcBoard?rtcScope:channelBoard?"独立通道共地，通用 0603 与 2.54 mm 排针封装，未绑定下单料号。"+channelBoard.simulation.note:
     engineering?"所有测点均在板上，底层及内层已铺地。走线图按原生铜区回读，焊盘外框为辅助标注。坐标表按顶层封装原点生成，需复核贴装旋转。"+engineering.enclosure.scope:
     official?"已通过本机原理图检查。未生成 PCB 或制造文件，未做实物验证。":
     modules?"模块级原理图草稿。"+modules.notes.join("")+"尚未绑定封装，无 PCB 或制造文件。":
     "离线原理图草稿，芯片和接口为逻辑符号，未绑定完整封装。无 PCB 或制造文件。"};
 progress("整理工程包与检查记录",{kind:"gate",key:"board"});
 writeFileSync(join(dir,"summary.json"),JSON.stringify({info,nets},null,2)+"\n");
 writeFileSync(join(dir,"BOM.csv"),bom);
 const reviewed=evidence(dir);
 writeFileSync(join(dir,"checks.json"),JSON.stringify({policy,...reviewed},null,2)+"\n");
 const names=[entry,sheet,"sch/Schematic1/Schematic1.ecfg","sch/Schematic1/Schematic1.evar"].map(n=>"WishBoard-M4/"+n);
 if(layout)names.push("WishBoard-M4/pcb/PCB1.epcb2",...files);
 const bundle=[...names,"design.json","summary.json","checks.json","BOM.csv",...(drawing?["drawing.txt"]:[]),
   ...(native?["native.json","native.net","native.png",...(existsSync(join(dir,"native.pdf"))?["native.pdf"]:[])]:[])];
 const archiveBytes=archive(dir,bundle);
 const triggers=journal.recall(["pcb","export"],task).filter(r=>["copper","pinout","route","fabrication","netlist"].includes(r.check));
 if(reviewed.passed.includes("fabrication")&&triggers.length){
   progress("历史故障复查 · 对副本注入缺层、错线和钻孔错误");
   const rejected=probeArchive(archiveBytes,layout!.board.layers);
   writeFileSync(join(dir,"regression.json"),JSON.stringify({checks:triggers.map(t=>t.check),rejected},null,2));
   writeFileSync(join(dir,"WishBoard-M4.zip"),archive(dir,[...bundle,"regression.json"]));
 }else writeFileSync(join(dir,"WishBoard-M4.zip"),archiveBytes);
 journal.retested(task,policy.digest,reviewed.passed);
 return {dir,project,info,nets};
}

export function probeArchive(bytes:Buffer,layers:number):string[]{
 const script=fileURLToPath(new URL("../engineering/package_check.py",import.meta.url));
 const result=spawnSync("python",["-B","-I","-X","utf8",script],{input:bytes,encoding:"utf8",timeout:45000,windowsHide:true});
 if(result.status!==0)throw Error("工程光绘故障复查未完成，停止打包");
 const test=JSON.parse(result.stdout);
 const marked=Object.keys(test.clean?.portSilkStrokeEnds??{}).length>0;
 if(!test.clean?.passed||test.rejected?.length!==(layers>2?7:5)+Number(marked)||
    (marked&&!test.rejected.includes("blankPorts")))throw Error("工程光绘故障漏检，停止打包");
 return test.rejected;
}

export function fillLayers(project:string,board:{layers:number,width:number,height:number}){
 const layers=copperIds(board.layers).slice(1);
 const script=fileURLToPath(new URL("../engineering/pour.js",import.meta.url));
 const result=JSON.parse(run("eda","run","--dir",project,"--pcb","--file",script,"--args",JSON.stringify(board),"--timeout","180000"));
 const planes:{layer:number,id:string}[]=result.value?.pours;
 if(!result.ok||!planes||planes.length!==layers.length)throw Error("工程未完成指定层铺铜");
 const regions=new Map<string,number>(),filled=new Set<string>();
 for(const row of readFileSync(join(project,"pcb","PCB1.epcb2"),"utf8").trim().split(/\r?\n/)){
   const cut=row.indexOf("||"),h=JSON.parse(row.slice(0,cut));
   if(!["POUR","POURED"].includes(h.type))continue;
   const v=JSON.parse(row.slice(cut+2).replace(/\|$/,"")||"null");
   if(h.type==="POUR"&&v.netName==="GND")regions.set(h.id,v.layerId);
   if(h.type==="POURED"&&v.pourFill?.some((p:{fill:boolean,path:unknown[][]})=>p.fill&&p.path?.[0]?.length>=8))
     filled.add(h.id);
 }
 for(const layer of layers){
   const p=planes.find(t=>t.layer===layer);
   if(!p||regions.get(p.id)!==layer||!filled.has(JSON.stringify(["POURED",p.id])))throw Error("工程未读到图层 "+layer+" 的有效地铜");
 }
 return planes;
}
