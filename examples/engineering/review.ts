// Run from the WishBoard root. Creates an offline, portable review of a completed challenge.
import {readFileSync,writeFileSync,existsSync,readdirSync,mkdirSync,copyFileSync} from "node:fs";
import {join} from "node:path";
import {archive,probeArchive} from "../../src/schematic/build.ts";
import {compareNative} from "../../src/schematic/check.ts";
import {compareBoard} from "../../src/agent/native-board.ts";
import {evidence} from "../../skills/wishboard-hardware/scripts/evidence.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {sht3x} from "../../skills/wishboard-hardware/scripts/limits.ts";
import {simulate} from "../../src/engineering/simulate.ts";
import {journal} from "../../skills/wishboard-hardware/scripts/experience.ts";

const root=process.argv[2];
if(!/^runs[\\/]challenge[\\/]run-[\d\w-]+$/.test(root))throw Error("请指定已完成的试验目录");
const out=join(root,"review"),files=new Set<string>();
const json=(f:string)=>JSON.parse(readFileSync(f,"utf8"));
const write=(name:string,body:string)=>{
  writeFileSync(join(out,name),body,"utf8");
  files.add(name);
};
const h=(s:unknown)=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function requireIt(ok:unknown,id:string,reason:string):asserts ok{
 if(!ok)throw Error(id+" "+reason);
}
const taskList=json(join(root,"tasks.json"));
const tasks=taskList.items as {id:string,title:string,text:string,family:string}[];
const entries:{id:string,href:string,title:string,comment:string,status:string,details:string,info?:any}[]=[];
const layers:{n:number,segments:number[],mutations:string[],href:string}[]=[];
const csv=["題號,產品,結果,銅層,功能區,元件,網路,走線段,過孔,飛線,離線警告,原生ERC,原生PCB_DRC,故障攔截數"];
const sweeps=["題號,附加電容pF,SDA最慢ns,SCL最慢ns,上升限值ns,電源最低V,判定"];
const assumptions=["附加電容只用於測試餘量，未假設成實板負載。","電阻加 5%，電容加 30%。電源以 8 → 48 mA 階躍及 60% 有效電容驗算。"];
const link=(url:string,label:string)=>'<a href="'+h(url)+'">'+h(label)+'</a>';
const counts={boards:0,drafts:0,blocked:0,negative:0,stackNegative:0};
mkdirSync(out,{recursive:true});
function recheck(id:string,src:string,variant=false){
 requireIt(/^(?:[EPNX]\d|L\d\d?)$/.test(id)&&/^runs[\\/]schematics[\\/]design-[\w-]+$/.test(src),id,"工作目录无效");
 const file=(f:string)=>join(src,f),data=(f:string)=>json(file(f));
 const {info,nets}=data("summary.json"),design=data("design.json"),native=data("native.json");
 const checks=evidence(src);
 const read=compareNative(readFileSync(file("native.net"),"utf8"),native.refs,nets,design.parts.map((p:{id:string})=>p.id));
 const board=info.engineering??info.channelBoard;
 const physical=board?compareBoard(file("WishBoard-M4/pcb/PCB1.epcb2"),design,design):null;
 const extra=board?probeArchive(readFileSync(file("WishBoard-M4.zip")),board.layers):[];
 requireIt(board?native.passed&&checks.passed.includes("fabrication"):!native.passed&&native.problems.length===info.parts&&
     native.problems.every((p:{rule:string})=>p.rule==="MISSFOOTPRINT"),id,"客户端状态或可交付范围变化，需要人工复阅");
 const folder=join(out,id);
 mkdirSync(folder,{recursive:true});
 const names=["WishBoard-M4.zip","BOM.csv","native.net","native.json","native.png","native.pdf","design.json","summary.json","checks.json"];
 if(board)names.push("pcb.png","top.svg","bottom.svg","waveforms.svg","waveforms.csv","simulation.json","Gerber.zip",
   "routed-drc.json","board-readback.json","fabrication.json","pads.json",...Array.from({length:board.layers-2},(_,k)=>"inner-"+(k+1)+".svg"));
 if(info.engineering)names.push("assembly.svg","drawing.txt","placement.csv","bus.cir","enclosure.json");
 for(const name of variant?["WishBoard-M4.zip"]:names){
   requireIt(existsSync(file(name)),id,"文件缺失 "+name);
   const relative=id+"/"+name;copyFileSync(file(name),join(out,relative));files.add(relative);
 }
 let waveform=null;
 if(board){
   const values=readFileSync(file("waveforms.csv"),"utf8").trim().split(/\r?\n/).slice(1).map(line=>line.split(",").map(Number));
   requireIt(values.length>100&&values.every(row=>row.every(Number.isFinite)),id,"CSV 数值不完整");
   const cross=(k:number,target:number)=>{
     const j=values.findIndex(row=>row[k]>=target);
     requireIt(j>0,id,"波形没有穿越检验阈值");
     const a=values[j-1],b=values[j];
     return a[0]+(target-a[k])*(b[0]-a[0])/(b[k]-a[k]);
   };
   if(info.engineering){
     const times=[1,2].map(i=>cross(i,3.3*.7)-cross(i,3.3*.3)),minimum=Math.min(...values.map(v=>v[5]));
     requireIt(times.every((v,i)=>Math.abs(v-board.simulation.lines[i].riseNs)<.1)&&
       Math.abs(minimum-board.simulation.worstV)<.002,id,"从采样点重算的时序或电压不符");
     waveform={fromCSV:{riseNs:times,minV:minimum}};
   }else{
     const {kind,spec,limits}=board.simulation;
     if(kind==="lowpass"||kind==="contact"){
       const tau=cross(1,spec.v*(1-1/Math.E));
       requireIt(Math.abs(tau-limits.tauMs)<.002*limits.tauMs,id,"RC 时间常数不符");
       waveform={fromCSV:{tauMs:tau}};
     }else{
       const last=values.at(-1)![1];
       requireIt(Math.abs(last-(kind==="led"?limits.currentMA:limits.outputV))<1e-5,id,"直流终点不符");
       waveform={fromCSV:{endpoint:last}};
     }
   }
 }
 const audit={verifiedWith:policy,generatedWith:info.policy,checks,nativeSheet:read,physical,waveform,
    nativeErrors:native.problems,negativeControls:extra,manufacturingReady:false};
 write(id+"/recheck.json",JSON.stringify(audit,null,2));
 return {info,design,checks,extra,board,read};
}
for(const task of tasks){
 const {id,title,text}=task,original=json(join(root,id+".json")),result=json(join(root,id+"-build.json"));
 requireIt(!result.error&&original.run?.brief?.text===text&&result.replay?.text===text,id,"原题与复验记录不一致或复验中断");
 if(task.family==="conflict"){
   requireIt(result.blocked&&!result.dir&&result.conflicts?.some((c:string)=>c.includes("地址")),id,"总线冲突题应禁止绘图");
   counts.blocked++;
   write(id+".json",JSON.stringify({id,text,conflicts:result.conflicts},null,2));
   entries.push({id,href:id+".json",title,status:"正確攔截",comment:result.conflicts.join(" "),details:""});
   csv.push([id,title,"正確攔截",...Array(11).fill("")].join(","));
   continue;
 }
 const {info,design,extra,board}=recheck(id,result.dir);
 const state=board?"工程複核":"模組草稿";
 const href=id+"/WishBoard-M4.zip";
 const comments:string[]=[];
 if(board)counts.boards++;else counts.drafts++;
 counts.negative+=extra.length;
 if(original.run.brief.status==="needs_input"&&result.replay.status==="ready_for_review")
   comments.push("首次解析數量不一致。已用原始模型答卷重跑。");
 let more="";
 if(info.engineering){
   const stress=[0,25,50,100,200].map(pf=>simulate(design,design,pf).report);
   requireIt(stress[0].passed&&stress.every((s,j)=>JSON.stringify(s)===JSON.stringify(result.stress[j])),id,"仿真重放结果不符");
   write(id+"/stress.json",JSON.stringify(stress,null,2));
   const max=stress.map(s=>Math.max(...s.lines.map(l=>l.worstNs)));
   for(const s of stress)sweeps.push([id,s.assumptions.extraPf,...s.lines.map(l=>l.worstNs),s.timing.limitNs,s.worstV,s.passed?"符合":"超限"].join(","));
   comments.push("基準最慢上升 "+max[0].toFixed(1)+" ns。供電估算最低 "+stress[0].worstV.toFixed(3)+" V。");
   comments.push("離線檢查保留 "+board.warnings+" 個 USB-C 槽孔環寬警告，按槽孔方向複算最小值 "+board.copper.slotMinMil+" mil，仍需向板廠確認。");
   const before=join(root,id+"-v110.json");
   const prior=existsSync(before)?json(before).stress:undefined;
   if(prior)write(id+"/before.json",JSON.stringify(prior,null,2));
   more='<div class="samples">'+stress.map((s,j)=>'<span class="'+(s.passed?"":"bad")+'">+'+s.assumptions.extraPf+
     ' pF<b>'+max[j].toFixed(1)+' ns</b>'+(s.passed?"符合":"超限")+'</span>').join("")+'</div><p>'+link(id+"/stress.json","負載掃描")+
     (prior?"　"+link(id+"/before.json","舊判定，僅供比較"):"")+'　'+link(id+"/assembly.svg","外殼分解圖")+'</p>';
 }else if(info.channelBoard){
   comments.push(board.simulation.summary+"。"+board.simulation.note);
   comments.push("支路共地，通用 0603 封裝待核料，未做負載實測。");
 }else{
   comments.push("原生檢查發現 "+result.errors.length+" 個未綁定封裝的邏輯符號。已比對模組網表。尚未仿真或佈線。");
   comments.push(...info.modules.notes.filter((x:string)=>/停机/.test(x)));
 }
 const status=state;
 csv.push([id,title,status,board?.layers??"",info.sections.length,info.parts,info.nets,board?.traces??"",board?.vias??"",
   board?.rats??"",board?.warnings??"",board?"通過":"缺封裝",board?"通過":"未執行",extra.length].join(","));
 const show=(name:string,label:string)=>link(id+"/"+name,label);
 const group=info.sections.map((s:{title:string,refs:string[]})=>'<li>'+h(s.title)+' <small>'+h(s.refs.join(" · "))+'</small></li>').join("");
 const views=[["native.png","分區原理圖"],...(board?[["pcb.png","原生 PCB"],["waveforms.svg","等效曲線"]]:[])];
 const details='<div class="gallery">'+views.map(([file,t])=>'<a href="'+id+'/'+file+'"><img loading="lazy" alt="'+t+'" src="'+id+'/'+file+'"><span>'+t+' ↗</span></a>').join("")+'</div>'+
    '<p class="links">'+show("native.pdf","原理圖 PDF")+show("native.net","網表")+show("BOM.csv","物料表")+show("recheck.json","複核記錄")+
    show("native.json","原生電氣檢查")+(board?show("board-readback.json","PCB 回讀")+show("routed-drc.json","離線 DRC")+
    show("waveforms.csv","波形 CSV")+show("Gerber.zip","光繪與鑽孔"):"")+'</p>'+
    (board?'<p class="links">'+show("top.svg","頂層")+Array.from({length:board.layers-2},(_,i)=>show("inner-"+(i+1)+".svg","內層 "+(i+1))).join("")+show("bottom.svg","底層")+'</p>':"")+
    more+'<details><summary>原題與功能分區</summary><p>'+h(text)+'</p><ul>'+group+'</ul></details>';
 entries.push({id,href,title,comment:comments.join(" "),status,details,info});
}
for(const file of readdirSync(join(root,"layers")).filter(f=>/^\d+\.json$/.test(f)).sort((a,b)=>parseInt(a)-parseInt(b))){
 const {layers:n,dir}=json(join(root,"layers",file));
 const id="L"+n,{board,checks,extra}=recheck(id,dir,true);
 requireIt(board?.layers===n&&checks.segments&&checks.segments.length===n&&board.simulation.spec?.count===5,id,"叠层未完整验证");
 layers.push({n,segments:checks.segments,mutations:extra,href:id+"/WishBoard-M4.zip"});
 counts.stackNegative+=extra.length;
}
requireIt(layers.length===16&&layers.every((L,i)=>L.n===2*(i+1)),"层叠","层数覆盖不足");
const rows=entries.map(({id,title,href,comment,details,info,status})=>{
 const b=info?.channelBoard??info?.engineering;
 return '<article id="'+id+'"><div class="row"><span class="code">'+id+'</span><h2>'+h(title)+'</h2><strong class="'+(b?"good":"warn")+'">'+status+
  '</strong><a class="file" href="'+href+'">'+(!info?"衝突記錄":b?"工程包":"草稿包")+' ↓</a></div>'+
  (info?'<p class="meta">'+[info.sections.length+" 區",info.parts+" 個元件",info.nets+" 組網路",...(b?[b.layers+" 層",b.traces+" 段走線",b.vias+" 個過孔",b.rats+" 條飛線"]:[])].join("　·　")+'</p>':"")+'<p>'+h(comment)+'</p>'+details+'</article>';
}).join("");
const model=json(join(root,tasks[0].id+".json")).run.metrics.model;
write("metrics.csv","\uFEFF"+csv.join("\r\n")+"\r\n");
write("stress.csv","\uFEFF"+sweeps.join("\r\n")+"\r\n");
write("layers.json",JSON.stringify(layers,null,2));
write("results.json",JSON.stringify({policy,seed:taskList.seed,model,counts,items:entries.map(({id,status,title,comment})=>({id,status,title,comment}))},null,2));
write("experience.json",JSON.stringify(journal.recall(["intake","parts","schematic","simulation","pcb","export","enclosure"]),null,2));
const html=`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>願板 WishBoard · 工程複審</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f1f5f4;color:#152f34;font:16px/1.66 "Segoe UI","Microsoft JhengHei",sans-serif}
main,header>div{max-width:1180px;margin:auto;padding:36px 34px}header{background:#0a3637;color:white;border-bottom:4px solid #69c9ab}
header p{max-width:900px;color:#d4e5e2}h1{font-size:40px;line-height:1.26;margin:.45em 0}h2{font-size:23px;line-height:1.34;margin:0}p{margin:.7em 0}
small,.meta{color:#526d72}header small{font-weight:600;color:#90e2c6;letter-spacing:2px}
nav,.row,.links{display:flex;align-items:center;gap:12px;flex-wrap:wrap}nav{margin-top:22px}
nav a{color:white;padding:5px 13px;border:1px solid #577979;border-radius:6px;text-decoration:none}
article,.lead{background:#fff;padding:27px 32px;margin-bottom:24px;border:1px solid #d7e3e0;border-radius:14px;box-shadow:0 4px 18px #10373704;break-inside:avoid}
a{color:#00705b;text-decoration-thickness:1px;text-underline-offset:4px}a:hover{color:#057f97}
.row strong{margin-left:auto;font-size:14px}.file{background:#006f5d;color:white;border-radius:7px;padding:7px 15px;text-decoration:none;font-weight:600}
.file:hover,nav a:hover{background:#04504b;color:#e4fff9}
.code{font:bold 16px Consolas,monospace;color:#02745e;background:#e4f6ef;border-radius:6px;padding:7px 11px}
.good{color:#087c63}.warn,.bad{color:#a04415}.meta{font-size:15px}
.gallery{display:flex;gap:14px;margin:19px 0;flex-wrap:wrap}.gallery a{flex:1 1 230px;max-width:570px;overflow:hidden;border:1px solid #dae5e2;border-radius:9px;text-decoration:none}
.gallery img{width:100%;display:block;height:181px;object-fit:contain;background:#f7f9f9}.gallery span{display:block;padding:8px 14px;font-size:14px;font-weight:600}
.links a{font-size:14px}.samples{display:grid;grid-template-columns:repeat(5,1fr);gap:7px;margin-top:22px}.samples span{padding:12px 14px;background:#eff7f4;color:#075849;border-radius:7px;font-size:14px}
.samples span.bad{background:#fff2e9;color:#963913}.samples b{display:block;font-size:19px}summary{cursor:pointer;font-weight:600}
details{border-top:1px solid #e2ece9;padding-top:15px;margin-top:18px}
.layers{display:grid;grid-template-columns:repeat(8,1fr);gap:10px;margin:19px 0}.layers a,.layers a:hover{padding:10px 6px;font-weight:600;text-align:center;border-radius:7px;background:#e4f5ee;text-decoration:none}
li{margin:6px 0}li small{margin-left:10px}.lead ul{padding-left:24px}
@media(max-width:820px){.layers{grid-template-columns:repeat(4,1fr)}.samples{grid-template-columns:repeat(2,1fr)}main,header>div{padding:23px 15px}article,.lead{padding:19px}h1{font-size:29px}}
</style><header><div>
<small>WISHBOARD　/　工程複審　·　${h(policy.version)}</small>
<h1>10 道硬體題，逐項查看原始證據</h1>
<p>${counts.boards} 份完成原理圖、等效計算及佈線，${counts.drafts} 份停在模組草稿，${counts.blocked} 題按要求攔截。另用同一張五路濾波板測試 16 種銅層配置。所有工程都尚未打樣。</p>
<nav>${entries.map(e=>link("#"+e.id,e.id)).join("")}${link("#layers","疊層測試")}${link("#methods","驗收方式")}</nav></div></header>
<main><section class="lead"><h2>建議先看這三處</h2>
<ul><li>在 E1 至 E3 比較加載曲線。SHT3x-DIS 的時序要求比舊版設定嚴格。對照 300 ns 上限時，額外電容最先讓哪些線超限？</li>
<li>核對 X1 與 X2 的模組責任。沒有綁定封裝的邏輯端口不能直接用來製板。</li>
<li>檢查 P4 的按鍵彈跳和 P3 的驅動餘量。等效計算僅描述設定的條件，還需接上實際器件測試。</li></ul>
<div class="links">${link("metrics.csv","逐題結果 CSV")}${link("stress.csv","負載掃描 CSV")}${link("experience.json","錯誤與復驗統計")}${link("results.json","結果 JSON")}</div></section>
${rows}
<article id="layers"><h2>同一電路，16 種銅層配置</h2>
<p>固定 5 路、22 kΩ、47 nF、3.3 V 和排針接口。每種層數獨立生成工程，核對啟用的銅層、鋪銅、網表、原生 DRC 和製板檔。點層數下載對應工程包。這項測試覆蓋軟體配置，未驗證板廠材料、工藝、成本或接單資格。</p>
<div class="layers">${layers.map(l=>link(l.href,l.n+" 層 ↓")).join("")}</div>
<p>${link("layers.json","逐層線段數與故障測試")}　線段按頂層、底層、各內層排列。沒有走線的地銅層也要有對應光繪資料。</p></article>
<article id="methods"><h2>驗收方式與限制</h2>
<p>抽題種子 ${h(taskList.seed)}。以 ${h(model)} 的原始答卷重新執行本機工程流程。模型答卷使用 v${h(taskList.policy.version)}，本次複審使用 v${h(policy.version)}。每份複核記錄另列生成時的版本。測試沒有用新答卷替換失敗案例。</p>
<p>7 份已佈線工程合計攔截 ${counts.negative} 次副本故障。另 16 份疊層試驗攔截 ${counts.stackNegative} 次。測項含缺少底層、移動走線、改動過孔、錯誤飛針網路和多餘層，多層板另測漏內層和挖掉鋪銅。光繪比對沒有檢查每個填銅多邊形、阻焊和鋼網。</p>
<p>${assumptions.join("")} 時序依據為 ${link(sht3x.sheet,"Sensirion SHT3x-DIS §3.2")} 與 ${link(sht3x.timing,"TI SLVA689 表 1")}。仿真採一階集中參數或直流支路計算，沒有晶片級模型、韌體、EMC、溫升或實物量測。</p>
<p>請先完整解壓工程包，保留資料夾結構，再以嘉立創 EDA 專業版開啟 WishBoard-M4/WishBoard-M4.eprj3。複審時請使用原生圖紙，板層 SVG 為俯視，隱藏鋪銅方便看線。</p></article></main></html>`;
write("index.html",html);
writeFileSync(join(root,"WishBoard-review.zip"),archive(out,[...files]));
console.log({out,files:files.size,counts,layers:layers.length});
