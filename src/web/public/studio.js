import {icon as i} from "./icons.js"
import {h,button,square,preview} from "./views.js"
import {sheet,plots,pcb} from "./drawings.js"
import {boardNets} from "./pcb-art.js"
import {productPage} from "./product.js"
import {scopeDrawing,sampleStudy,drawSample} from "./scope.js"
import {graphConcept,layoutReview,testReview,checkReview} from "./design-review.js"

const stages=[["concept","概念"],["schematic","原理图"],["sim","仿真"],["pcb","PCB 布线"],["shell","外壳"],["check","复验"]]
export const flowAt=s=>s.run?.brief.plan?s.moduleFlow:s.result?.flows?.[s.option]
const time=()=>performance.now()
const viewOf=f=>f?.pin||f?.stage||"concept"
const reduced=()=>matchMedia("(prefers-reduced-motion: reduce)").matches
const length=(f,k)=>({schematic:f.parts.length?f.parts.length*185+430:(f.plan?.parts.length||0)*85+160,sim:f.scope?6400:2130,pcb:f.copper.length*45+350})[k]||0
const span=(f)=>length(f,viewOf(f))
const played=(f,now=time())=>f.paused??(f.start===null?span(f):Math.min(span(f),Math.max(0,now-f.start)))
const setting=(act,key,label,active)=>button(act,"",label,"bare",'data-value="'+key+'" aria-pressed="'+active+'"')
const link=(url,title,icon="link")=>url?' <a href="'+h(url)+'" target="_blank" rel="noopener">'+h(title)+i(icon,14)+'</a>':""
const download=(url,draft=false)=>url?'<a class="project-download" href="'+h(url)+'" download>'+i("export",16)+(draft?"下载原理图包":"下载工程包")+'</a>':""

// Retain operations per selection, never in global UI state. Clock pacing only controls drawing.
// The worker can advance independently, and the status line always reports its latest message.
export function sequence(kind,refresh){
 const f={kind,stage:"concept",pin:"",parts:[],copper:[],gates:new Set(),layer:0,after:false,live:true,start:null,paused:null,
   status:"正在准备工程",began:time(),seen:new Set(["concept"]),events:[],result:null,failure:""}
 let next=0,drawId=0,stop=false
 const queue=[]
 function refreshSoon(){
  if(!drawId)drawId=requestAnimationFrame(()=>{drawId=0;if(!stop)refresh()})
 }
 function advance(){
  if(stop)return
  const at=time()
  while(queue.length&&queue[0].at<=at){
   const e=queue.shift()
   f.stage=e.key;f.seen.add(e.key)
   if(!f.pin){f.start=reduced()?null:at;f.paused=null}
   refreshSoon()
  }
  if(queue.length)next=setTimeout(advance,Math.max(1,queue[0].at-time()+1))
 }
 function schedule(key,again=false){
  if(f.seen.has(key)&&!again)return
  if(queue.some(q=>q.key===key))return
  const last=queue.at(-1)
  const at=last?last.at+length(f,last.key)+(!reduced()&&last.key==="shell"?2600:480):time()
  let delay=at
  if(!last&&key!==f.stage&&f.start!==null&&!f.pin){
    delay=Math.max(delay,f.start+length(f,f.stage)+480)
  }
  queue.push({key,at:reduced()?time():delay})
  clearTimeout(next);advance()
 }
 f.push=({stage,frame})=>{
  if(stage){f.status=stage;f.events.push(stage);refreshSoon()}
  if(!frame)return
  switch(frame.kind){
   case "plan": f.plan=frame;schedule("schematic");break
   case "lessons": f.lessons=frame.prior;break
   case "part":
    f.parts.push(frame)
    if(f.parts.length===1)schedule("schematic",true)
    if(f.stage==="schematic")refreshSoon()
    break
   case "estimate": f.estimate=frame;schedule("sim");break
   case "layout": f.layout=frame;schedule("pcb");break
   case "artwork": f.artwork=frame;refreshSoon();break
   case "track": case "via":
    f.copper.push(frame);if(f.stage==="pcb")refreshSoon()
    break
   case "simulation": f.simulation=frame;break
   case "shell": f.shell=frame;schedule("shell");break
   case "checking": f.checking=frame;schedule("check");break
   case "gate": f.gates.add(frame.key);break
  }
 }
 f.select=(key,manual=true)=>{
  if(!f.seen.has(key))return
  f.pin=manual?key:"";f.paused=null;f.start=key==="sim"&&f.scope&&!reduced()?time():null
  f.after=key==="sim"&&!!f.simulation&&f.seen.has("pcb")
  f.native=false
  refresh()
 }
 f.play=()=>{
   f.native=false
   const elapsed=played(f)
   if(f.paused===null&&elapsed<span(f))f.paused=elapsed
   else {f.start=time()-(elapsed>=span(f)?0:elapsed);f.paused=null}
   f.pin=viewOf(f)
   refresh()
 }
 f.seek=ratio=>{
   f.pin=viewOf(f)
   f.paused=Math.max(0,Math.min(1,ratio))*span(f)
 }
 f.settle=(result,error)=>{
   clearTimeout(next);queue.length=0
   f.live=false;f.ended=time();f.result=result;f.failure=error||""
   f.graph=result?.info.graph
   const study=!f.graph&&result?.study
   if(f.graph){
     f.seen.add("sim");f.seen.add("pcb")
     f.layout=f.graph.routing.layout
     f.copper=f.graph.routing.tracks.map(track=>({kind:"track",track}))
   }
   if(study&&!f.layout){
     f.level=3;f.scope=sampleStudy(study.nets,f.level)
     f.layout=study.layout
     f.copper=[...study.tracks.map(track=>({kind:"track",track})),...study.vias.map(via=>({kind:"via",via}))]
   }
   f.status=error?"生成中断":result.info.engineering||result.info.channelBoard?"工程已生成":result.info.nativeVerified?"原理图已生成":"离线草稿已生成"
   for(const [k,v] of Object.entries({schematic:f.plan,sim:f.scope||f.estimate,pcb:f.layout,shell:f.shell,check:result||f.checking}))if(v)f.seen.add(k)
   const drawing=result&&!result.info.engineering&&!result.info.nativeVerified&&f.plan
   f.stage=error?[...f.seen].at(-1):drawing?"schematic":"check"
   if(!f.pin){f.start=drawing&&!reduced()?f.start??time():null;f.paused=null}
   if(result)f.gates.add("archive")
   refresh()
 }
 f.dispose=()=>{stop=true;clearTimeout(next);cancelAnimationFrame(drawId)}
 return f
}

export function stageBar(flow,product=false,graph=!!flow?.graph){
 const active=product?"product":viewOf(flow),short=flow&&flow.kind!=="engineering"
 const order=stages.filter(([key])=>(graph||flow?.plan?.channel||flow?.scope||flow?.result?.studyError)?key!=="shell":!short||["concept","schematic","check"].includes(key))
 order.push(["product","3D 成品"])
 return '<nav class="process-rail" aria-label="工程阶段">'+order.map(([key,label],j)=>{
   const current=key===active,enabled=key==="product"?!flow?.live:key==="concept"||flow?.seen.has(key)
   const visited=enabled&&!current&&!flow?.failure&&(!product||!!flow)&&!(flow?.scope&&["sim","pcb"].includes(key))&&!(graph&&["sim","pcb","check"].includes(key))
   const reason=flow?.result?.studyError||"完成对应工程步骤后可查看"
   return (j?'<em></em>':"")+'<button data-act="phase" data-value="'+key+'" class="bare" aria-pressed="'+current+'" '+(enabled?"":'disabled title="'+h(reason)+'"')+'><b>'+(key==="product"?i("cube",14):visited?i("check",14):String(j+1))+'</b>'+label+'</button>'
 }).join("")+"</nav>"
}
function verification(f){
 const stats=f.result?.info.engineering??f.result?.info.channelBoard
 const items=[["files","工程写入"],["copper","底层铺铜"],["netlist","网表与引脚"],["board","原生 DRC"],["archive","工程打包"]]
 const next=items.find(([k])=>!f.gates.has(k))?.[0]
 return '<div class="gates"><strong>工程复验</strong>'+items.map(([k,label])=>{
   const ok=f.gates.has(k),active=k===next
   return '<div class="'+(ok?"passed":active?"doing":"")+'">'+(ok?i("ok",15):active?(f.live?'<i class="spin"></i>':i("alert",15)):'<i></i>')+label+'</div>'
 }).join("")+(stats?'<small class="'+(stats.gerber?.verified?"":"notice")+'">'+(stats.gerber?.verified?"Gerber 已核对":"Gerber 未收录")+'</small>':"")+'</div>'
}
function player(f){
 const k=viewOf(f),final=f.result
 let content="",options="",key="",source="",detail=""
 if(k==="schematic"||k==="check"&&(!f.layout||f.scope||f.graph)){
   const real=final?.png&&(k==="check"||f.native)
   content=real?'<img class="artifact" src="'+h(final.png)+'" alt="嘉立创原理图">':f.plan?sheet(f):""
   if(final?.png&&k!=="check")options=setting("symbol","simple","绘制",!real)+setting("symbol","native","原图",!!real)
   key=real?"嘉立创原图":f.parts.length?"引脚与网络":"符号放置"
   detail=real?"原生导出":f.parts.length?"简化符号 · 工程坐标":"正在读取封装与引脚"
   if(f.plan?.modules){key="模块原理图草稿";detail="逻辑端口 · 引脚与封装待核对"}
   if(f.plan?.sections?.length)key+=" · "+f.plan.sections.length+" 个功能区"
   source=link(final?.pdf||final?.png,final?.pdf?"PDF":"原图")
 }else if(k==="sim"&&f.scope){
   key=f.scope.motor?"PWM · 电机 RL 等效仿真":"阶跃 · RC 等效仿真"
   detail=f.scope.detail
   content=scopeDrawing(f.scope)
   options=[1,2,3,4,5].map(j=>setting("duty",j,f.scope.motor?j+" 档":j*20+"%",j===f.level)).join("")+
     button("scopeSettings","sliders","参数","bare",'title="切换网络、调整激励和负载、导出波形"')
 }else if(k==="sim"){
   const both=f.seen.has("pcb")&&f.simulation,after=both&&f.after
   content=plots(after?f.simulation:f.estimate)
   if(both)options=setting("simulation","before","布线前",!after)+setting("simulation","after","布线后",!!after)
   key="等效 RC";detail=after?"已计走线与过孔电容":"未计走线与过孔电容";source=link(final?.wave,"波形图")
   if(f.estimate.channel){key="独立支路 · 标称计算";detail="未计板级寄生与实测偏差"}
 }else if(k==="pcb"||k==="check"){
   content=pcb(f)
   const n=f.layout.board.layers||2
   if(!f.graph)options=["全部","顶层","底层"].map((label,j)=>setting("layer",j,label,f.layer===j)).join("")
   options+=setting("markings","","标注",f.markings!==false)+'<select id="board-net" aria-label="高亮网络"><option value="">全部网络</option>'+
     boardNets(f).map(net=>'<option '+(f.focusNet===net?"selected":"")+'>'+h(net)+'</option>').join("")+'</select>'
   if(n>2&&!f.graph)options+='<select id="inner-layer" aria-label="选择内层" style="background:transparent;color:inherit;border:0;padding:6px">'+
    '<option value="0">内层</option>'+Array.from({length:n-2},(_,i)=>'<option style="color:#16435d" value="'+(15+i)+'" '+(f.layer===15+i?"selected":"")+'>L'+(i+2)+' · 内层 '+(i+1)+'</option>').join("")+'</select>'
   key=f.layer===1?"L1 · 顶层":f.layer===2?"L"+n+" · 底层":f.layer?"L"+(f.layer-13)+" · 内层 "+(f.layer-14):n+" 层 · 全部走线"
   const poured=f.artwork?.fills.some(p=>p.layer===(f.layer||2))
   detail=f.scope?"排针互连试验板 · 未铺地铜 · 非产品 PCB":"顶红 · 底蓝 · "+(poured?"地铜已回读":f.layer===1?"顶层无铺铜":"未显示地铜")+" · "+f.layout.pads.length+" 个位号"+(f.markings===false?"":" · 框线与网名为辅助标注")
   if(f.focusNet)key=h(f.focusNet)+" · "+f.layout.pads.flatMap(p=>p.pads).filter(v=>v.net===f.focusNet).length+" 个焊盘　·　"+key
   if(f.graph){
     key=f.graph.routing.open.length?"顶层试布线 · 未布通 "+h(f.graph.routing.open.join("、")):"顶层试布线 · 未运行原生 DRC"
     detail="缓存焊盘 · 线宽与净距 8 mil · 未铺铜 · 不可制板"
   }
   source=f.layer?link(f.layer===1?final?.top:f.layer===2?final?.bottom:final?.inners?.[f.layer-15],"原图"):link(final?.routing,"原图")
   if(!f.scope&&final?.populated)options+=setting("phase","concept","装配",false)
 }else if(k==="shell"){
   const url=final?.assembly||"data:image/svg+xml;charset=utf-8,"+encodeURIComponent(f.shell.assembly)
   content='<img class="artifact" src="'+h(url)+'" alt="样壳装配分解图">'
   key="试装样壳";detail="上盖 · 电路板 · 底座"
   source=link(final?.assembly,"打开原图")
 }
 const play=span(f)&&!f.native?'<div class="play-tray"><button type="button" class="bare playback" data-act="play">'+i("refresh",15)+'回放</button><input type="range" id="timeline" aria-label="绘制进度" min="0" max="1000" value="0" step="1"></div>':""
 const dark=k==="pcb"||k==="check"&&f.layout&&!f.scope&&!f.graph||k==="sim"&&f.scope
 const edaLabel={schematic:"原理图",sim:"仿真图页",pcb:f.scope?"试验板":"PCB"}[k]
 const open=final?.url&&edaLabel&&!(f.graph&&k==="pcb")?button("openEDA","link","嘉立创 · "+edaLabel,"bare open-eda",'data-value="'+k+'" title="在嘉立创 EDA 专业版打开工作副本"'):""
 return `<div id="canvas" class="canvas drafting ${dark?"night":""} page-${k}">
  <div id="boardwrap" class="boardwrap">${content}</div>
  <div class="view-controls">${options?'<div class="well">'+options+'</div>':""}${play}${source}</div>
  <div class="corner well">${open}${square("expand","expand","展开或收起画布")}</div>
  ${k==="check"&&f.layout&&!f.scope&&!f.graph?verification(f):""}
  <div class="drawing-key"><strong>${key}</strong><small>${detail}</small></div>
  <div class="zoom well">${square("minus","minus","缩小")}<button class="bare zoom-value" title="重置缩放" data-act="fit">100%</button>${square("plus","plus","放大")}<em></em>${square("rotate","rotate","旋转 90°")}${square("fit","fit","适应画布")}</div>
  </div>`
}
const metric=(title,num,unit="",klass="")=>`<div class="measure ${klass}"><small>${h(title)}</small><strong>${h(num)}<span>${h(unit)}</span></strong></div>`
function inspector(f){
 const k=viewOf(f),result=f.result,info=result?.info,eng=info?.engineering??info?.channelBoard
 const sim=(f.after?f.simulation:f.estimate)?.report
 const review=f.graph&&["sim","pcb","check"].includes(k)
 const reviewStatus=k==="sim"?"标称计算 · 未经实测":k==="pcb"?"布局研究 · 待原生复核":"本版核对 · 尚不可制板"
 let body=""
 if(k==="sim"&&f.graph){
   const tests=f.graph.measurements,count=s=>tests.filter(r=>r.status===s).length
   body=metric("已计算",count("pass")+count("fail"),"项")+metric("满足判据",count("pass"),"项")+
     metric("未满足",count("fail"),"项",count("fail")?"warn":"")+metric("待验证",count("pending"),"项",count("pending")?"warn":"")
 }else if(k==="pcb"&&f.graph){
   const r=f.graph.routing
   body=metric("焊盘匹配",r.bound+" / "+f.graph.parts.length,"")+metric("未布通",r.open.length,"组",r.open.length?"warn":"")+
    metric("试布线",r.tracks.reduce((n,t)=>n+t.points.length-1,0),"段")+metric("原生 DRC","未运行","","warn")
 }else if(k==="sim"&&f.scope){
   const m=f.scope
   body=metric("激励频率",m.frequency,"Hz")+metric("PWM 占空比",f.level*20,"%")+metric("时间常数",Number((m.tau*1e6).toPrecision(4)),"μs")+
     metric(m.motor?"峰值电流":"峰值电压",m.peak.toFixed(m.motor?1:2),m.unit)
 }else if(k==="sim"&&f.estimate?.channel){
   const {spec,limits}=f.estimate.channel
   body=metric("独立支路",spec.count,"路")+metric("外接电压",spec.v,"V")+metric("电阻",spec.r,"Ω")+
     (limits.cutoffHz?metric("截止频率",limits.cutoffHz,"Hz"):limits.outputV?metric("高阻输出",limits.outputV,"V"):
       limits.totalMA?metric("全亮电流",limits.totalMA,"mA"):metric("升至 70%",limits.riseTo70Ms,"ms"))
 }else if(k==="sim"&&sim)body=sim.lines.map(l=>metric(l.net+" 最慢上升",l.worstNs.toFixed(1),"ns")).join("")+metric("估算最低电压",sim.worstV.toFixed(3),"V")+
  metric(sim.timing?"上限 "+sim.timing.limitNs+" ns":"100 kHz 目标",sim.passed?"满足":"待复核","",sim.passed?"pass":"warn")
 else if(k==="shell"){
  const m=f.shell.metrics
  body=metric("外形尺寸",m.sizeMm.join(" × "),"mm")+metric("壁厚",m.wallMm,"mm")+metric("预留间隙",m.gapMm,"mm")
 }else if(k==="pcb"&&f.scope){
   const selected=v=>!f.focusNet||v.net===f.focusNet
   const pins=f.layout.pads.flatMap(p=>p.pads.filter(selected).map(t=>p.ref+"."+t.num))
   body=(f.focusNet?'<div class="measure net-pins"><small>连接端点</small><strong>'+h(pins.join(" · "))+'</strong></div>':
     metric("逻辑网络",info.nets,"组"))+metric("端口 / 过孔",pins.length,"个")+
     metric("走线",result.study.tracks.filter(selected).length,"段")+metric("产品封装","待绑定","","warn")
 }else if(k==="pcb"||k==="check"&&f.layout&&!f.graph){
   const count=f.copper.reduce((a,v)=>a+(v.track?v.track.points.length-1:0),0)
   body=metric("走线",eng?.traces??count,"段")+metric("过孔",eng?.vias??f.copper.filter(v=>v.via).length,"个")+
   metric("未连接",eng?.rats??"—",eng?"条":"")+
   metric("原生 DRC",eng?.nativeDrc?"通过":f.failure?"未完成":"待复验","",eng?.nativeDrc?"pass":"")+
   (eng?metric("布线与焊盘警告",eng.warnings+eng.padWarnings,"项",eng.warnings+eng.padWarnings?"warn":""):"")
 }else{
   body=metric("元件",info?.parts??f.plan?.parts.length??"—","个")+metric("网络",info?.nets??new Set(f.parts.flatMap(p=>p.leads.map(l=>l.net))).size,"组")+
   metric("引线",info?.wires??f.parts.reduce((a,p)=>a+p.leads.length,0),"段")+
   (info?.modules?metric("待绑定封装",info.parts,"项","warn"):
     metric("电气规则",info?info.ercErrors+" 错误":"待复验","",info&&!info.ercErrors?"pass":""))
 }
 return `<section class="studio-summary">
  <div class="work-state">${f.live?'<i class="spin"></i>':i(f.failure||review?"alert":"ok",17)}<strong role="status">${h(review?reviewStatus:k==="sim"&&f.scope?"等效计算 · 未绑定芯片模型":k==="pcb"&&f.scope?"独立试验板 · 仅核对端口连接":f.status)}</strong><time id="buildTime"></time>
    <span id="drawingStatus"></span><div class="grow"></div>
    ${f.live?button("follow","arrow","跟随进度","bare",f.pin?"":"hidden"):""}${result?button("inspect","list","检查记录","bare")+download(result.url,info.modules):""}
  </div>
  <div class="measures">${body}</div>
 </section>`
}
export function studio(s){
 const f=flowAt(s)
 if(s.product)return stageBar(f,true,!!s.run.brief.design)+productPage(s,f)
 if(s.run.brief.design&&viewOf(f)==="concept")return stageBar(f,false,true)+graphConcept(s,f)
 const editable=!s.readOnly&&!s.draft&&!s.blocked&&!s.demo
 if(f?.graph&&viewOf(f)==="sim")return stageBar(f)+testReview(f.graph,editable)+inspector(f)
 if(f?.graph&&viewOf(f)==="pcb"&&!f.layout)return stageBar(f)+layoutReview(f.graph,editable)+inspector(f)
 if(f?.graph&&viewOf(f)==="check")return stageBar(f)+checkReview(f.result.info,editable)+inspector(f)
 if(!f||viewOf(f)==="concept")return stageBar(f)+preview(s,f)+(f?.live&&f.pin?'<div class="resume-live">'+button("follow","arrow","跟随工程进度","primary")+'</div>':"")
 return stageBar(f)+player(f)+inspector(f)
}
export function animate(f){
 const root=document.getElementById("canvas"),clock=document.getElementById("buildTime")
 if(!clock||!f||!root)return
 const geometry=[...root.querySelectorAll("[data-reveal],[data-draw]")].map(el=>{
  const draw=!!el.dataset.draw,[at,duration]=(el.dataset.reveal||el.dataset.draw).split(" ").map(Number)
  return {el,draw,at,duration}
 })
 const control=root.querySelector(".playback"),status=document.getElementById("drawingStatus"),seek=document.getElementById("timeline")
 let wake
 if(seek)seek.oninput=()=>{
   f.seek(Number(seek.value)/1000)
   const follow=root.parentElement.querySelector("[data-act=follow]")
   if(follow)follow.hidden=false
   cancelAnimationFrame(wake);last=-1;tick()
 }
 let prior="",last=-1
 function tick(){
   if(!root.isConnected)return
   const now=time()
   const scope=viewOf(f)==="sim"&&f.scope
   if(scope&&f.paused===null&&f.start!==null&&now-f.start>=span(f))f.start=now
   const ms=played(f,now),running=ms<span(f)&&f.paused===null
   if(ms!==last){
    if(scope)drawSample(root,scope,ms/span(f))
    for(const {el,draw,at,duration} of geometry){
      if(last>=at+duration)continue
      const a=span(f)?Math.min(1,Math.max(0,(ms-at)/duration)):1
      if(draw)el.style.strokeDashoffset=String(1-a)
      else el.style.opacity=String(a)
    }
    last=ms
   }
   if(control){
     const name=running?"暂停":ms<span(f)?"继续":"回放"
     if(name!==prior){control.innerHTML=i(running?"pause":name==="继续"?"play":"refresh",14)+name;prior=name}
     const ratio=ms/span(f)
     seek.value=String(Math.round(ratio*1000))
     seek.style.setProperty("--fill",(ratio*100)+"%")
     status.textContent=ms<span(f)?(scope?"慢放":"绘制")+(running?"回放":"已暂停")+" · "+Math.round(100*ms/span(f))+"%":""
   }
   clock.textContent=Math.floor(((f.ended??now)-f.began)/1000)+" s"
   if(running)wake=requestAnimationFrame(tick)
 }
 tick()
 if(f.live){
   const elapsed=setInterval(()=>{
    if(!root.isConnected||!f.live){clearInterval(elapsed);return}
    clock.textContent=Math.floor((time()-f.began)/1000)+" s"
   },1000)
 }
}

export function report(f){
 const {info,url,pdf,png,top,bottom,assembly,wave}=f.result,e=info.engineering,c=info.channelBoard,b=e??c
 const row=(title,text,warn=false)=>`<div class="audit-row"><dt>${h(title)}</dt><dd class="${warn?"warn":""}">${h(text)}</dd></div>`
 return `<div class="audit">
 <h3>原理图</h3><dl>
 ${f.scope?row("等效仿真",f.scope.detail+"。嘉立创 NGspice1 为待绑定模型的分区图页。")+
 row("互连试验板","独立两层排针板，未铺地铜，不可通电或用于成品打样。",true)+
 row("试验板原生 DRC",f.fixtureDrc===true?"上次打开时通过，仅适用于当时的试验板副本":f.fixtureDrc===false?"尚未确认通过，请在嘉立创查看检查记录":"打开嘉立创 PCB 时检查",f.fixtureDrc===false):""}
 ${f.result.studyError?row("试验板未生成",f.result.studyError,true):""}
 ${f.graph?row("测试与计算",f.graph.measurements.map(r=>r.test.name+" · "+({pending:"待验证",pass:"满足",fail:"未满足"})[r.status]).join("，"))+
   row("布线范围",f.graph.routing.note,true)+f.graph.routing.issues.map(x=>row("未完成",x,true)).join("")+
   f.graph.routing.pending.map(x=>row("待核对",x,true)).join(""):""}
 ${info.policy?row("工程 Agent 规则",info.policy.name+" · v"+info.policy.version+" · "+info.policy.digest.slice(0,10)):""}
 ${row("网络与引脚",info.nets+" 个网络 · "+info.wires+" 段引线"+(info.readback?" · 回读 "+info.readback.pins+" 个引脚":""))}
 ${row(info.modules?"离线电气检查":"电气检查",info.ercErrors+" 个错误 · "+info.ercWarnings+" 个警告",info.ercWarnings)}
 ${info.modules?row("器件封装",info.parts+" 个逻辑符号待绑定封装，暂不能制板。",true):""}
 ${info.sections?row("功能分区检查",info.sections.length+" 个区 · "+info.parts+" 个元件均已归属"):""}
 ${row("A4 图面检查",info.drawing?info.drawing.errors+" 个错误 · "+info.drawing.warnings+" 个警告":info.nativeVerified?"未运行":"宽幅草稿不适用",info.drawing?.warnings)}
 </dl>${link(png,"原理图") + link(pdf,"PDF")}
 ${info.sections?.length?`<h3>功能分区 · ${info.sections.length} 区</h3><dl class="section-index">${info.sections.map(s=>row(s.title,s.refs.join("、"))).join("")}</dl>`:""}
 ${e?`<h3>布线与制造</h3><dl>${row("布线复验",e.traces+" 段 · "+e.vias+" 个过孔 · "+e.rats+" 条飞线")}
 ${row("警告","布线 "+e.warnings+" 项 · 焊盘 "+e.padWarnings+" 项",e.warnings+e.padWarnings)}
 ${row("底层地铜",e.copper.filled?"已回读":"待确认")}${row("USB-C 槽孔","按实际方向复算最小环宽 "+e.copper.slotMinMil+" mil，保留圆孔算法警告")}
 ${row("Gerber",e.gerber?.verified?"走线、线宽、过孔、位号和飞针网络已核对":"未完成比对，未收入工程包",!e.gerber?.verified)}
 </dl>${link(top,"顶层")+link(bottom,"底层")}
 <h3>仿真与装配</h3><dl>${row("最慢上升",e.simulation.lines.map(l=>l.net+" "+l.worstNs.toFixed(1)+" ns").join(" · "))}
 ${row("最低电压",e.simulation.worstV.toFixed(3)+" V 估算")}${row("样壳",e.enclosure.sizeMm.join(" × ")+" mm · 底座和上盖网格已闭合")}</dl>
 ${link(wave,"等效波形")+link(assembly,"装配图")}<p>${h(e.simulation.scope)}</p>`:""}
 ${c?`<h3>支路与布线</h3><dl>${row("标称计算",c.simulation.summary)}${row("布线复验",c.traces+" 段 · "+c.vias+" 个过孔 · "+c.rats+" 条飞线")}${row("原生 DRC",c.nativeDrc?"通过":"待验")}${row("光绘与钻孔",c.gerber?.verified?"已核对":"待验",!c.gerber?.verified)}</dl>${link(wave,"支路曲线")+link(top,"顶层")+link(bottom,"底层")}`:""}
 ${b?`<h3>铜层 · ${h(b.layers)} 层</h3><dl>${row("地铜回读",(b.planes??b.copper?.planes??[]).length+" 层")}</dl>${(f.result.inners||[]).map((url,i)=>link(url,"内层 "+(i+1))).join("")}`:""}
 ${f.lessons?.length?`<h3>历史问题复查</h3><dl>${f.lessons.map(r=>row("历史 "+r.failures+" 次",r.action)).join("")}</dl>`:""}
 <h3>仍需确认</h3><p>${h(info.pending.join("、"))}</p><p>${h(info.scope)}</p>
 <div class="end">${download(url,info.modules)}</div><p>完整解压后，保留目录结构并打开 WishBoard-M4.eprj3。${info.modules?"包内仅含原理图草稿及相关记录，不含仿真工作副本和互连试验板。":""}</p></div>`
}
