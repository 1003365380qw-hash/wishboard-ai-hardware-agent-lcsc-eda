import {icon as i} from "./icons.js"
import {sampleStudy,studyNets,spiceDeck,sampleCSV} from "./scope.js"
import {conceptParts,pinTable,sourceDetails} from "./views.js"
import {desktop,native,initialMode,checkConnection,recentProjects,renderAgent,modeDialog,nextStep,step,finish,buildWithProgress,events} from "./agent.js"
import {quotaControl} from "./quota.js"
import {h,button,square,labels,strategies,sources,demos,tabs,feed,spec,bom,cost,empty,opt,codeName,partInfo,money,list,fmt,version,moduleFor} from "./views.js"
const $=id=>document.getElementById(id)
import {modelMenu,modelLabel,depth} from "./model-menu.js"
import {studio,sequence,flowAt,animate,report} from "./studio.js"
import {mountProduct} from "./product.js"
import {openPrintQuote} from "./jlc-print.js"
import {population} from "./populated.js"
import {attachments} from "./attachments.js"
function agentSettings(){
 if(modal.open)modal.close()
 picker.toggle()
}
const modal=$("modal"), input=$("text"), scene=$("scene")
const s={demo:"dual",project:"",run:null,result:null,option:0,tab:"preview",view:"iso",engine:"codex",mode:initialMode(),
  source:"snapshot",strategy:"cost",sparePct:0,strict:false,head:0,unlock:[],zoom:100,rotation:0,x:0,y:0,labels:true,scopeApproval:null}
let working=false,toastTimer,upload=null,pendingWish=false
const refs=attachments(s,()=>working||input.disabled,toast)
const picker=modelMenu(s,$("engine"),renderChat)
const rev=()=>s.run?.state.revision||0
s.printQuote=opts=>openPrintQuote({...opts,api,modal,show,context:{project:s.project,anchor:s.anchor,revision:rev(),shell:opts.shell}})
const name=()=>s.demo?demos[s.demo]:s.project||"新设计"
const last=()=>!s.readOnly
const quota=quotaControl($("quota"),api,show)
const remember=()=>localStorage.setItem("wb.last",JSON.stringify({project:s.project,demo:s.demo}))
const attr=v=>'data-value="'+h(v)+'"'
function toast(t) {
 clearTimeout(toastTimer)
 $("toast").textContent=t
 $("toast").hidden=false
 toastTimer=setTimeout(()=>$("toast").hidden=true,4200)
}
async function api(url,body) {
 const response=await fetch("/api/"+url,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})
 const data=await response.json()
 if(!response.ok) throw Error(data.error||"请求未完成，请重新打开工作台。")
 return data
}
function show(title,content,wide=false) {
 modal.className=wide?"wide":""
 modal.innerHTML='<header class="row"><h2 id="modalTitle">'+h(title)+'</h2>'+square("close","close","关闭")+
   '</header><div class="dialog-content">'+content+'<p class="notice" hidden id="dialogError" role="alert"></p></div>'
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
 modal.querySelector("[autofocus]")?.focus()
}
function reportError(e) {
 const error=e instanceof TypeError&&e.message==="Failed to fetch"?"本地工作台未连接，请重新启动愿板。":e.message
 if(modal.open) {
  $("dialogError").textContent=error
  $("dialogError").hidden=false
  $("dialogError").scrollIntoView({block:"nearest"})
 } else show("未能完成",'<p>'+h(error)+'</p>'+button("close","","返回工作台","primary"))
}
function showScopeApproval(info){
 const names=[...(info.names||[])];
 show("需要同时修改关联零件",'<p>这项修改会影响当前选定范围之外的零件。相关零件已在 3D 视图中标红。</p>'+
   '<p><strong>'+h(names.join("、")||"未命名零件")+'</strong></p>'+
   (info.reason?'<p>'+h(info.reason)+'</p>':"")+
   '<p class="muted">只有你同意后，系统才会把这些零件加入本次修改范围。拒绝后将保留原设计。</p>'+
   '<div class="end">'+button("rejectScope","close","保留原设计")+button("approveScope","check","允许修改标红零件","primary")+'</div>')
}
async function task(title,fn,chat=false) {
 if(working)return
 picker.close(false)
 working=true
 native("busy")
 let failed=false
 $("taskTitle").textContent="WishBoard"
 $("busy").hidden=chat
 $("chatError").hidden=true
 $("busy").textContent=title
 $("workspace").inert=!chat
 $("send").disabled=true
 if(chat)step(title)
 document.querySelector(".topbar").inert=true
 if(modal.open)modal.close()
 try {await fn()}
 catch(e){
  failed=true
  if(chat&&!s.building){
    if(e?.scopeExpansion){
      const text=$("pending").textContent||input.value
      s.scopeApproval={...e.scopeExpansion,text}
      s.renderSelection();showScopeApproval(e.scopeExpansion)
    }else{
      $("chatError").textContent=e.message||"对话中断，请重试。"
      $("chatError").hidden=false
    }
    if($("pending").textContent&&!input.value)input.value=$("pending").textContent
  }else reportError(e)
 }
 finally {
  working=false
  fitText()
  native("idle")
  $("workspace").inert=false
  document.querySelector("#workspace aside").inert=false
  $("tabs").inert=false
  $("workspace").classList.remove("building")
  document.querySelector(".topbar").inert=false
  $("busy").hidden=true
  $("send").disabled=!last()
  $("pending").hidden=true
  $("pending").textContent=""
  s.building=false
  finish(s,failed)
  if(chat){
    const box=$("feed")
    if(failed||box.scrollHeight-box.scrollTop-box.clientHeight<90)box.scrollTop=box.scrollHeight
    if(!modal.open)input.focus({preventScroll:true})
  }
 }
}
function resetView() {
 Object.assign(s,{zoom:100,x:0,y:0,rotation:0})
}
function resetProject() {
 refs.clear()
 $("chatError").hidden=true
 $("workspace").classList.remove("expanded")
 Object.assign(s,{result:null,option:0,unlock:[],view:"iso",blocked:null,source:"snapshot",problem:"",
   strategy:"cost",strict:false,sparePct:0,tab:"preview",chat:[],versions:[],anchor:"",draft:false,readOnly:false,reason:"",product:false,
   drawing:null,population:null,refining:false,moduleFlow:null,previousCandidates:null,scopeApproval:null})
 upload=null
 input.value=""
 resetView()
}
async function calculate(settings={},fileData=null) {
 const cfg={source:s.source,strategy:s.strategy,sparePct:s.sparePct,strict:s.strict,...settings}
 const target=s.demo?{demo:s.demo}:{project:s.project,anchor:s.anchor}
 const result=await api("parts",{...target,revision:rev(),...cfg,...fileData})
 if(result.report.revision!==rev())throw Error("当前版本已变化，请重新打开项目。")
 Object.assign(s,cfg,{result,option:0,problem:""})
 upload=fileData
}
async function activate(run,sheet,keepProduct=false,sourced=null) {
 $("workspace").classList.remove("expanded")
 s.moduleFlow?.dispose()
 s.moduleFlow=null
 s.graphNet=""
 s.refining=false
 s.run=run
 s.product=keepProduct
 s.moduleQuote=null
 s.sourced=sourced
 s.gapsOnly=false
 s.compareCount=null
 s.rtcBoard=null
 s.tab="preview"
 s.result=null
 s.unlock=[]
 s.blocked=null
 s.problem=""
 s.option=0
 upload=null
 s.source="snapshot"
 resetView()
 if(run.brief.plan){
   s.tab="preview"
   if(sheet){
     const f=makeFlow("modules")
     f.plan=sheet.plan;f.parts=sheet.parts
     for(const frame of sheet.frames||[])f.push({frame})
     f.settle(sheet.result)
     f.start=null
     s.moduleFlow=f
   }
 }
 else if(!s.draft&&run.brief.status==="ready_for_review") {
  step("筛选器件并核算批量成本")
  try {await calculate()}
  catch(e){s.problem=e.message;s.tab="spec"}
 }else s.tab="spec"
 render()
}
function editsStructure(run){
 return !!run.brief.plan&&(!!run.partDesign||run.brief.changes?.some(c=>["enclosure","mounting"].includes(c.key)))
}
async function openProject({demo="",project=""},revision) {
 const uri=demo?"demo?name="+demo:"dialog?project="+encodeURIComponent(project)
 const data=await api(uri+(revision?"&revision="+revision:""))
 if(revision)refs.clear()
 if(!revision) {
  resetProject()
  s.demo=demo
  s.project=project
  s.head=data.run.state.revision
 }
 if(!demo){
   const versions=revision?s.versions:data.versions
   Object.assign(s,data,{versions,readOnly:!!revision,previousCandidates:data.previousCandidates})
 }else s.readOnly=!!revision&&revision!==s.head
 await activate(data.run,data.sheet,!!(!demo&&!revision&&data.draft&&editsStructure(data.run)),data.sourced)
 remember()
}
function changeTab(tab) {
 s.tab=tab
 $("workspace").classList.remove("expanded")
 renderStage()
}
let productView
function renderStage() {
 productView?.dispose()
 productView=null
 const c=opt(s)
 $("tabs").innerHTML=tabs.map(([key,icon,t])=>button("tab",icon,t+(key==="bom"&&c?' <span class="badge">'+c.rows.length+'</span>':""),
   "bare tab",attr(key)+' aria-pressed="'+(s.tab===key)+'"')).join("")+
   '<span class="grow"></span>'+(s.run?.brief.plan||!s.run||s.draft?"":button("settings","sliders","选型设置","bare settings",'title="选型设置" '+(s.run?.brief.status==="ready_for_review"?"":"disabled")))
 scene.className="scene "+s.tab
 scene.innerHTML=!s.run?"":s.tab==="spec"?spec(s):s.run.brief.plan?(s.tab==="preview"?studio(s):conceptParts(s)):!c?empty("尚未生成器件方案",s.problem||"请先补充完整的硬件需求。","spec","查看需求清单"):
   s.tab==="preview"?studio(s):s.tab==="bom"?bom(s):cost(s)
 scene.scrollTop=0
 if($("productStage"))productView=mountProduct($("productStage"),s,flowAt(s),download)
 if($("boardwrap")) {
  $("boardwrap").querySelectorAll("[data-code]").forEach(node=>node.dataset.act="part")
  transform()
  animate(flowAt(s))
 }
}
function renderChat() {
 renderAgent(s)
 const engine=(s.model||s.provider?.model||"选择模型")+(s.effort?" · "+depth[s.effort]:"")
 $("engine").innerHTML=modelLabel(s)
 $("engine").title=engine+(s.provider?.provider==="openai-compatible"?" · 切换模型":" · 切换模型和思考深度")
 $("history").innerHTML=i("history",16)+(s.head?"方案版本 "+s.head:"方案版本")
 $("history").disabled=!s.head
 $("locks").innerHTML=i("lock",15)+(s.unlock.length?"解锁 "+s.unlock.length:"约束 "+(s.run?.state.locks.length||0))
 $("locks").disabled=!s.run?.state.locks.length||(!last()&&!s.demo)
 const box=$("feed"),messages=$("messages"),markup=feed(s)
 if(messages.innerHTML!==markup){
   messages.innerHTML=markup
   box.scrollTop=s.demo?0:box.scrollHeight
 }
 $("quick").innerHTML=!last()&&!s.demo?button("latest","history","返回最新版本","bare"):
   !s.demo&&s.run?.brief.engine==="local"&&s.run.brief.plan?button("reanalyze","spark","用模型重新分析"):
   s.run?.brief.plan||!s.run||s.draft?"":
   s.run?.brief.status==="ready_for_review"?
   button("quick","edit","调整预算","",attr("单板元件预算改为 45 元"))+button("quick","layers","修改批量","",attr("首批改为 50 块")):
   ""
 const readOnly=!last()&&!s.demo
 input.disabled=readOnly
 $("send").disabled=readOnly||working
 document.querySelector('[data-act="exports"]').disabled=!s.run
 input.placeholder=!s.run?"描述你想做的产品，以及它能帮你做什么…":readOnly?"历史版本仅供查看，返回最新版后继续修改。":s.draft?"一次回答多项，或继续补充需求…":"继续提问，或描述要修改的需求…"
}
function render() {
 document.body.classList.toggle("welcome",!s.run)
 if(!s.run)recentProjects(api)
 $("projectName").innerHTML='<span>'+h(name())+'</span>'+i("down",15)
 document.title=name()+" · WishBoard 愿板"
 $("kind").textContent=s.demo?"示例项目":s.draft?(rev()?"V"+rev()+" · 修改中":"需求草稿"):rev()?"V"+rev():"新项目"
 const chat=s.provider?.provider==="openai-compatible"?"兼容模型 · 设计对话":"Codex 设计对话"
 $("status").innerHTML="<i></i>"+(s.demo||!s.run?chat:last()?"已保存到本地":"本地存档")
 renderChat()
 renderStage()
}
const menu=(act,icon,label,detail="",value="",trailing="right")=>`<button type="button" class="menu-item bare" data-act="${act}" ${attr(value)}>
 ${i(icon,19)}<span>${h(label)}${detail?'<small>'+h(detail)+'</small>':""}</span>${i(trailing,15)}</button>`
function projectDialog(copy=false,send=false) {
 pendingWish=send
 const val=copy?name()+"-"+Date.now().toString(36).slice(-4):""
 show(copy?"另存为我的项目":"新建项目",`<form id="create">
   <p class="muted">${copy?"示例会保持原样。复制到自己的项目后，可以继续修改。":"先给项目取个名字。发送第一条需求后，将自动保存在本机。"}</p>
   <label for="project">项目名称</label><input required id="project" maxlength="48" value="${h(val)}" placeholder="例如，桌面温湿度计" autofocus autocomplete="off">
   <p class="muted">支持中英文、数字、短横线和下划线。</p>
   <div class="end">${button("close","","取消")}<button class="primary">${send?"创建并发送":copy?"创建副本":"开始设计"}</button></div></form>`)
 $("create").onsubmit=async e=>{
  e.preventDefault()
  const project=$("project").value.trim()
  if(!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,47}$/u.test(project)||/^(?:con|prn|aux|nul|com\d|lpt\d)$/i.test(project))
    return reportError(Error("请以文字或数字开头，使用有效的项目名。"))
  try {
   if(working)return
   if((await api("projects")).projects.some(p=>p.project.toLowerCase()===project.toLowerCase()))
     throw Error("项目已存在，请改名或从项目库中打开。")
   await task("正在创建项目…",async()=>{
    const run=copy?(await api("fork",{demo:s.demo,project,revision:rev()})).run:null
    const text=input.value,unlock=s.unlock,images=s.images
    if(!copy)resetProject()
    Object.assign(s,{demo:"",project,run,head:run?.state.revision||0,blocked:null})
    if(run){
     await openProject({project})
    }else render()
    if(pendingWish){refs.clear(images);await submitText(text,unlock)}
    else input.value=""
   })
   if(!modal.open)input.focus()
  }catch(err){reportError(err)}
 }
}
async function submitText(text,unlock,fresh,scopeOverride) {
 if(!s.agentVersion)throw Error("旧服务仍在运行，本次未发送。请复制输入内容，完全关闭 WishBoard 后重新打开。")
 const images=s.images.slice(),scope=scopeOverride??(s.selection?{ids:[...s.selection.ids],token:s.selection.token}:undefined)
 if(!text.trim()&&images.length)text="请分析参考图，说明你理解的设计需求和需要确认的细节。"
 if(!text.trim())return
 $("pending").hidden=false
 $("pending").textContent=text
 $("feed").scrollTop=$("feed").scrollHeight
 input.value=""
 fitText()
 const data=await events("chat",{project:fresh||s.project,anchor:fresh?"":s.anchor||"",text,unlock:fresh?[]:unlock,
   images,scope,model:s.model||undefined,effort:s.effort||undefined}).finally(()=>{quota.refresh(true)})
 if(fresh&&data.saved){
   const next=input.value
   resetProject()
   input.value=next
   Object.assign(s,{project:fresh,demo:"",head:0})
 }
 if(!data.saved) {
  if(!s.run||fresh)throw Error([...data.run.brief.conflicts,...data.run.brief.suggestions].join(" "))
  $("pending").hidden=true
  s.blocked=data.run.brief
  renderChat()
  if(s.product)renderStage()
  return
 }
 $("pending").hidden=true
 const keepSelection=scope&&!data.modelChanged?s.selection:null
 const showSplit=!!scope&&!s.selection?.all
 refs.clear()
 if(keepSelection){s.selection=keepSelection;s.renderSelection()}
 s.explodeNext=showSplit
 const continuing=!scope&&!fresh&&!s.draft&&!data.draft&&data.run.state.revision===rev()
 Object.assign(s,data,{head:data.versions.length,refining:false,previousCandidates:null})
 s.scopeApproval=null
 if(continuing){
   s.blocked=null
   renderChat()
   if(s.product)renderStage()
 }else await activate(data.run,undefined,!fresh&&(!!scope||s.product||!!editsStructure(data.run)))
 remember()
}
async function confirm(draw=false){
 if((!s.draft&&!draw)||!last()||s.blocked||s.reason||draw&&!s.drawing)return
 if(input.value.trim()||s.unlock.length||s.images.length||s.loadingImages){
  $("chatError").textContent="先把尚未发送的修改发给我，再确认方案。"
  $("chatError").hidden=false
  $("feed").scrollTop=$("feed").scrollHeight
  input.focus()
  return
 }
 await task("正在整理已确认的需求",async()=>{
   if(s.draft){
     const data=await api("confirm",{project:s.project,anchor:s.anchor})
     Object.assign(s,data,{head:data.versions.length})
     await activate(data.run)
   }
   remember()
   if(draw){
     if(!s.run.brief.plan&&!opt(s))throw Error(s.problem||"选型未完成，请先核对需求。")
     s.refining=false
     return produce(s.run.brief.plan?"modules":"draft")
   }
   if(s.run.brief.plan){s.product=!s.run.brief.design;renderStage()}
   if(s.mode==="agent") {
     const reason=nextStep(s)
     if(!reason){s.building=true;return produce("engineering")}
     step(reason)
   }
 },true)
}
async function showProjects() {
 const {projects}=await api("projects")
 show("项目库",`<div class="row">${button("new","plus","新建项目","primary")}${s.demo?button("fork","branch","复制当前示例"):""}</div>
   <h3>我的项目</h3>${projects.length?projects.map(p=>menu("project","folder",p.project,(p.designVersion?"V"+p.designVersion+(p.draft?" · 修改中":""):"需求草稿")+" · "+(p.title||"需求待补充")+" · "+new Date(p.updatedAt).toLocaleDateString("zh-CN"),p.project)).join(""):'<p>还没有保存的项目。用一句话描述你的硬件想法，或从下方示例开始。</p>'}
   <h3>示例项目</h3>${Object.entries(demos).map(([key,title])=>menu("demo","board",title,
    ({atelier:"双测点 · 串口和指示灯 · 可生成完整工程",archive:"单测点 · 串口 · 可生成完整工程",
      dual:"双测点 · 100 块 · 保留指示灯位置",single:"单测点 · 100 块",auto:"自由选型 · 10 块"})[key],key)).join("")}`)
}
async function history() {
 if(!s.demo){
   show("方案版本",'<p>'+h(name())+'</p>'+(!last()?menu("latest","arrow","返回当前对话"):"")+
     [...s.versions].reverse().map(v=>menu("revision","history","V"+v.version+(v.version===rev()&&!s.draft?" · 当前查看":""),v.title,v.version)).join(""))
   return
 }
 const end=s.head, start=Math.max(1,end-29)
 const url=s.demo?"demo?name="+s.demo:"project?project="+encodeURIComponent(s.project)
 const records=await Promise.all(Array.from({length:end-start+1},(_,j)=>api(url+"&revision="+(end-j))))
 show("版本记录",`<p>${h(name())} · 最近 ${records.length} 版</p>`+records.map(({run})=>{
   const v=run.state.revision
   return menu("revision","history",version(v)+(v===rev()?" · 当前查看":v===end?" · 最新":""),run.brief.text,v,v===rev()?"check":"right")
 }).join(""))
}
function showLocks(){
 const {fields,locks}=s.run.state
 show("设计约束",`<p>下列项目在改版时保持不变。勾选要解除锁定的项目，并在下一条消息中给出新值。</p>
 <form id="unlock">${locks.map(k=>`<label class="check"><input type="checkbox" value="${k}" ${s.unlock.includes(k)?"checked":""}>${labels[k]}<small>${fmt(k,fields[k])}</small></label>`).join("")}
 <div class="end">${button("close","","取消")}<button class="primary">应用到下次修改</button></div></form>`)
 $("unlock").onsubmit=e=>{
   e.preventDefault()
   s.unlock=Array.from(e.target.querySelectorAll(":checked"),el=>el.value)
   modal.close();renderChat();input.focus()
 }
}
function compare(){
 const r=s.result.report
 show("对比器件方案",`<p class="muted">${r.batch} 块 · ${strategies[s.strategy]} · ${sources[s.source]}。选择一行查看相应方案。</p>
 <table class="compare"><thead><tr><th>方案</th><th>传感器 / 主控</th><th>Type-C</th><th class="num">每板</th><th>核对状态</th></tr></thead><tbody>
 ${r.options.map((c,j)=>`<tr class="${j===s.option?"chosen":""}" data-act="choose" data-value="${j}">
 <td><button class="bare" data-act="choose" data-value="${j}">${j===s.option?i("ok",15):""}${String(j+1).padStart(2,"0")}</button></td>
 <td>${h(codeName(c,c.sensor))}<small>${h(codeName(c,c.mcu))}</small></td><td>${h(codeName(c,c.usb))}</td>
 <td class="num">${money(c.totalMicros,r.batch,4)}</td>
 <td>${[c.short.length?"缺货":"",c.unknown.length?"库存待核":"",c.missing.length?"缺价":"",c.marginMicros<0?"超预算":""].filter(Boolean).join("、")||"预算内"}</td></tr>`).join("")}
 </tbody></table>${list(r.reasons)}`,true)
}
function settings(prices) {
 const selected=prices?"lcsc":s.source
 const options=(data,key)=>Object.entries(data).map(([k,v])=>`<option value="${k}" ${k===key?"selected":""}>${v}</option>`).join("")
 show(prices?"更新报价":"选型设置",`<form id="configure">
   <div class="settings-grid"><label>选型策略<select id="strategy">${options(strategies,s.strategy)}</select></label>
   <label>额外备料（%）<input id="spare" type="number" min="0" max="100" required value="${s.sparePct}"></label></div>
   <label>报价来源<select id="source">${options(sources,selected)}</select></label>
   <p id="sourceInfo" class="muted"></p><input id="imported" type="file" hidden>
   <label class="check" id="strictRow"><input type="checkbox" id="strict" ${s.strict?"checked":""}>严格核价，只接受与实购量匹配的数量档</label>
   <p class="muted">重新选型将切换到排序首项。后续修改需求时默认用本地快照，避免重复联网。</p>
   <div class="end">${button("close","","取消")}<button class="primary">应用并重新选型</button></div>
 </form>`)
 const source=$("source"), imp=$("imported")
 function explain(){
   const k=source.value
   $("sourceInfo").textContent={
    lcsc:"通过本机 Codex 的立创商城授权查询。只向商城提交候选 C 编号。库存数量、未覆盖的数量价需另行核实。",
    public:"联网查询候选商品的公开展示价及库存，仅供估算。",
    snapshot:"使用仓库内置的公开展示价与库存快照，不联网。",
    review:"选择已填写的 UTF-8 采购复核表。可从导出菜单下载模板，单价仅用于表中对应的采购量。",
    quote:"选择人民币数量档 JSON 文件。可使用之前导出的 quote-used.json。"
   }[k]
   imp.value=""
   imp.hidden=!["review","quote"].includes(k)
   imp.accept=k==="review"?".csv":".json"
   imp.required=!imp.hidden&&!(k===s.source&&upload)
   if(!imp.hidden&&!imp.required)$("sourceInfo").textContent+=" 留空将沿用刚刚导入的数据。"
   $("strictRow").hidden=k==="lcsc"||k==="review"
 }
 source.onchange=explain;explain()
 $("configure").onsubmit=async e=>{
  e.preventDefault()
  const cfg={source:source.value,sparePct:Number($("spare").value),strategy:$("strategy").value,strict:!$("strictRow").hidden&&$("strict").checked}
  let data=null
  if(!imp.hidden) {
   if(imp.files.length) {
    if(imp.files[0].size>900000)return reportError(Error("文件太大，请使用小于 900 KB 的报价表。"))
    try {
      const text=(await imp.files[0].text()).replace(/^\uFEFF/,"")
      data=cfg.source==="review"?{review:text}:{quote:JSON.parse(text)}
    }catch {return reportError(Error("读取失败，请检查文件格式或编码。"))}
   }else data=upload
  }
  await task(cfg.source==="lcsc"?"正在查询立创商城报价…":"正在重新选型…",async()=>{
   await calculate(cfg,data)
   if(s.tab==="spec")s.tab="preview"
   resetView();render();toast("已更新方案 · "+sources[s.source])
  })
 }
}
function download(name,content) {
 const a=document.createElement("a")
 a.href=URL.createObjectURL(new Blob([content],{type:"application/octet-stream"}))
 a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function scopeSettings(){
 const f=flowAt(s),nets=f.result.study.nets,active=f.scope
 const select=studyNets(nets)
 show("等效仿真参数",'<form id="bench"><label>观察网络<select id="observation">'+
   (select.length?select:[active.net]).map(n=>'<option '+(n===active.net?'selected':'')+'>'+h(n)+'</option>').join("")+
   '</select></label><div class="settings-grid" id="stimulus"></div>'+
   '<p class="muted">在当前视图试算，不会改动原理图、设计约束或已保存的版本。导出文件对应已应用的参数。</p>'+
   '<div class="end">'+button("waveCSV","export","波形 CSV")+button("netlist","export","SPICE 网表")+
   '<button class="primary">应用参数</button></div></form>')
 const field=(key,label,value,min,max)=>'<label>'+label+'<input required type="number" step="any" name="'+key+'" min="'+min+'" max="'+max+'" value="'+value+'"></label>'
 function fill(){
   const net=$("observation").value
   const m=net===active.net?active:sampleStudy(nets,f.level,{net})
   $("stimulus").innerHTML=field("supply","激励电压 (V)",m.supply,.01,60)+field("frequency","激励频率 (Hz)",m.frequency,10,10000)+
     field("r",m.motor?"绕组电阻 (Ω)":"串联电阻 (Ω)",m.r,.1,1e6)+field("reactive",m.motor?"绕组电感 (mH)":"负载电容 (nF)",m.reactive,.001,1e5)
 }
 fill()
 $("observation").onchange=fill
 $("bench").onsubmit=e=>{
   e.preventDefault()
   const settings=Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,Number(v)]))
   f.scope=sampleStudy(nets,f.level,{...settings,net:$("observation").value})
   modal.close()
   f.select("sim")
 }
}
function exportsDialog() {
 const files=s.result?.files||{}
 const links=[["report.html","完整选型报告"],["review.csv","采购复核表"],["comparison.csv","全部方案对比"],["changes.csv","改版价差"],["quote-used.json","本次核价数据"],["quote-template.json","空白报价模板"],["selection.json","全部选型数据"]]
 show("导出文件",(s.run?menu("requirements","file","当前版本需求单","requirements.json"):"")+
   (s.run?menu("printStudio","cube","3D 成品与打印","先确认外观，再生成打印文件"):"")+
   (flowAt(s)?.scope?menu("waveCSV","file","当前波形数据","CSV · 801 个采样点")+menu("netlist","file","等效仿真网表","SPICE · 独立测试激励与负载"):"")+
   (flowAt(s)?.result?'<a class="menu-item" href="'+h(flowAt(s).result.url)+'" download>'+i("export",19)+'<span>'+(flowAt(s).result.info.modules?"下载原理图包<small>原理图草稿和记录，不含仿真副本及试验板":"下载当前工程包<small>嘉立创可编辑工程和检查记录")+'</small></span></a>':"")+
   (s.drawing?.kind==="modules"&&!s.readOnly&&!s.blocked?menu("drawSheet","branch",s.drawing.channel?"生成接口板工程":"生成原理图草稿",s.draft?"同时确认当前需求并建立方案版本":"按当前方案的功能模块绘制"):"")+
   (s.result?menu("bill","list","当前方案 BOM","方案 "+(s.option+1)+" · CSV")+
    menu("schematic","board","生成完整工程","嘉立创原理图、双层布线、仿真波形和外壳 STL · 需要联网","engineering")+
    menu("schematic","file","生成嘉立创原理图","使用系统库和桌面客户端复验 · 需要联网","official")+
    menu("schematic","file","导出离线原理图草稿","逻辑符号 · 芯片与接口未绑定完整封装","draft")+
    links.filter(([file])=>files[file]).map(([file,title])=>`<a class="menu-item" href="${files[file]}" ${file==="report.html"?'target="_blank" rel="noreferrer"':"download"}>${i("file",18)}<span>${title}<small>${file}</small></span>${i(file==="report.html"?"link":"export",15)}</a>`).join("")+
    '<p class="muted">完整报告按原排序打开，含所有候选方案。账户报价仅供本地使用。</p>':
    '<p>需求完整且符合选型范围后，可以下载物料清单和选型报告。</p>'))
}

function transform() {
 const board=$("boardwrap")
 if(!board)return
 const scale=s.zoom/100
 board.style.transform="translate("+s.x+"px,"+s.y+"px) rotate("+s.rotation+"deg) scale("+scale+")"
 document.querySelector(".zoom-value").textContent=s.zoom+"%"
 const exp=$("workspace").classList.contains("expanded")
 document.querySelector('[data-act="expand"]').innerHTML=i(exp?"shrink":"expand")
 document.querySelector('[data-act="labels"]')?.setAttribute("aria-pressed",String(s.labels))
 requestAnimationFrame(callouts)
}
function callouts() {
 const root=$("callouts")
 if(!root)return
 root.innerHTML=""
 if($("boardwrap")?.querySelector(".populated"))return
 if(!s.labels||s.zoom!==100||s.x||s.y||s.rotation%360||!opt(s))return
 const c=opt(s)
 const box=root.getBoundingClientRect(),w=box.width,ht=box.height
 if(w<590||ht<305)return
 const f=s.run.state.fields
 const tags=[
  ["U3",false,.25,"STM32"+(c.mcu==="C32908"?"F030":"G030")],
  ["U1",true,.22,codeName(c,c.sensor).split("-")[0]+" × "+f.points],
  ["J1",false,ht<390 ? .75 : .8,"USB Type-C"]
 ]
 const labels=[],paths=[]
 for(const [ref,right,y,label] of tags){
  const group=$("boardwrap").querySelector('[data-ref="'+ref+'"]')
  if(!group)continue
  const rect=group.getBoundingClientRect(),tx=rect.left-box.left+rect.width/2,ty=rect.top-box.top+rect.height*.48
  const ax=right?w*.89:w*.105,ay=ht*y
  if(Math.abs(ax-tx)<52)continue
  const elbow=tx+(right?1:-1)*Math.min(Math.abs(ax-tx)*.68,Math.abs(ay-ty)*.94)
  paths.push(`<path d="M${tx} ${ty}L${elbow} ${ay}H${ax}"/><circle cx="${tx}" cy="${ty}" r="4.5"/>`)
  labels.push(`<button data-act="part" class="annotation" data-code="${h(group.dataset.code)}" style="left:${ax}px;top:${ay}px">${h(label)}</button>`)
 }
 root.innerHTML='<svg width="100%" height="100%">'+paths.join("")+'</svg>'+labels.join("")
}
function changeZoom(delta) {
 s.zoom=Math.max(40,Math.min(flowAt(s)?600:260,s.zoom+delta))
 transform()
}
function drag(event,move) {
 event.preventDefault()
 const ox=event.clientX,oy=event.clientY
 let moved=false
 const update=e=>{
   const x=e.clientX-ox,y=e.clientY-oy
   if(Math.hypot(x,y)>4)moved=true
   if(moved)move(x,y)
 }
 function done(){
  window.removeEventListener("pointermove",update)
  window.removeEventListener("pointerup",done)
  window.removeEventListener("pointercancel",done)
  if(moved)window.addEventListener("click",e=>e.stopImmediatePropagation(),{capture:true,once:true,signal:AbortSignal.timeout(180)})
  document.body.classList.remove("dragging")
 }
 document.body.classList.add("dragging")
 window.addEventListener("pointermove",update)
 window.addEventListener("pointerup",done)
 window.addEventListener("pointercancel",done)
}
scene.addEventListener("pointerdown",event=>{
 if(event.button!==0||!event.target.closest(".canvas")||event.target.closest("button,.well,.play-tray"))return
 const {x,y}=s
 const w=$("canvas").clientWidth*.38,ht=$("canvas").clientHeight*.4
 drag(event,(dx,dy)=>{
   s.x=Math.min(w,Math.max(-w,x+dx));s.y=Math.min(ht,Math.max(-ht,y+dy))
   transform()
 })
})
scene.addEventListener("wheel",e=>{
 if(e.target.closest(".canvas")&&!e.ctrlKey){e.preventDefault();changeZoom(e.deltaY>0?-10:10)}
},{passive:false})
const resize=width=>{
 const min=326,max=Math.max(min,Math.min(560,window.innerWidth*.43))
 const val=Math.max(min,Math.min(max,width))
 $("workspace").style.setProperty("--chat",val+"px")
 $("resize").setAttribute("aria-valuenow",Math.round(val))
 localStorage.setItem("wb.width",Math.round(val))
}
$("resize").onpointerdown=e=>drag(e,dx=>resize(e.clientX+dx-20))
$("resize").onkeydown=e=>{if(["ArrowLeft","ArrowRight"].includes(e.key))resize($("feed").clientWidth+(e.key==="ArrowLeft"?-18:18))}
$("resize").ondblclick=()=>{$("workspace").style.removeProperty("--chat");localStorage.removeItem("wb.width")}
new ResizeObserver(callouts).observe(scene)
const submit=scopeOverride=>task("正在读取本项目对话",async()=>{
 const text=input.value.trim()||(s.images.length?"请分析参考图，说明你理解的设计需求和需要确认的细节。":"")
 $("pending").textContent=text
 $("pending").hidden=false
 $("feed").scrollTop=$("feed").scrollHeight
 if((s.run||!s.project)&&!(s.run&&!s.demo&&(s.selection||s.images.length))) {
  const result=await api("route",{demo:s.demo,project:s.project,revision:rev(),anchor:s.anchor,text})
  if(result.fresh)return submitText(text,[],result.project,scopeOverride)
  if(s.demo)return projectDialog(true,true)
 }
 return submitText(text,s.unlock,undefined,scopeOverride)
},true)
const actions={
 graphNet:name=>{s.graphNet=s.graphNet===name?"":name;renderStage()},
 reviewDesign:mode=>{
   if(working||!last()||s.draft||!flowAt(s)?.graph)return
   if(input.value.trim()||s.images.length||s.selection)return toast("已保留尚未发送的内容，请先处理当前输入。")
   input.value=mode==="sim"?"根据本版计算结果调整电路，解决未满足的测试。保留验收条件、板框和接口，说明修改理由。":
     mode==="pcb"?"请根据本版布局检查列出的缺项调整器件与位置。保留已确认的功能、板框和接口，无法核实的引脚继续标为待核对。":
     "请分析本版测试和布局检查记录。哪些条件没有满足，哪些还没验证？给出改进建议，暂时不要修改方案。"
   fitText();input.focus()
   toast("已填入对话框，可编辑后发送。")
 },
 reference:url=>show("参考图",'<img class="ref-full" alt="参考图" src="'+h(url)+'">',true),
 acceptMeaning:()=>{
   const text=s.run?.brief.confirmations?.[0]?.reply
   if(!text||!s.draft)return
   if(input.value.trim()||s.selection||s.images.length||s.loadingImages){input.focus();return toast("请先发送或清空正在编辑的内容")}
   input.value=text
   submit()
 },
 openEDA:async(stage,el)=>{
   const f=flowAt(s)
   if(!f?.result?.url||el.disabled)return
   const content=el.innerHTML
   el.disabled=true;el.textContent="正在打开…"
   try{
     const {fixture,warnings,fixtureDrc}=await api("eda",{url:f.result.url,stage})
     if(fixture)f.fixtureDrc=fixtureDrc
     toast(fixture?"互连试验板已打开 · 原生 DRC 通过，离线 "+warnings+" 项警告，非成品板":
       stage==="sim"?"NGspice1 图页已打开，运行前请绑定器件模型":"已在嘉立创打开工作副本")
   }catch(e){if(stage==="pcb"&&f.scope)f.fixtureDrc=false;toast(e.message)}
   finally{el.disabled=false;el.innerHTML=content}
 },
 scopeSettings,
 printStudio:()=>{modal.close();s.tab="preview";s.product=true;renderStage()},
 waveCSV:()=>download("WishBoard-waveform.csv",sampleCSV(flowAt(s).scope)),
 netlist:()=>download("WishBoard-equivalent.cir",spiceDeck(flowAt(s).scope)),
 duty:n=>{
   const f=flowAt(s)
   f.level=Number(n);f.scope=sampleStudy(f.result.study.nets,f.level,f.scope)
   f.select("sim")
 },
 close:()=>modal.close(),
 approveScope:()=>{
   const pending=s.scopeApproval
   if(!pending||!s.selection||pending.token!==s.selection.token)return reportError(Error("预览已变化，请重新选择零件。"))
   // The server returns the exact selection used for the rejected attempt.
   // Use it as the base instead of whatever the canvas currently reports.
   const baseIds=Array.isArray(pending.selectedIds)&&pending.selectedIds.length?pending.selectedIds:s.selection.ids
   const ids=[...new Set([...baseIds,...pending.ids])]
   const names=ids.map(id=>pending.ids.includes(id)?pending.names[pending.ids.indexOf(id)]:
    (Array.isArray(pending.selectedIds)&&pending.selectedIds.includes(id)?pending.selected[pending.selectedIds.indexOf(id)]:s.selection.names[s.selection.ids.indexOf(id)]||id))
   s.selection={token:pending.token,ids,names,all:false}
   // Keep an immutable retry payload. The 3D scene can be rebuilt while the
   // approval dialog is open, so deriving the scope again from mutable UI
   // selection can otherwise send the old token or omit the red parts.
   const approvedScope={ids:[...ids],token:pending.token}
   s.scopeApproval=null;s.renderSelection();modal.close();input.value=pending.text;submit(approvedScope)
 },
 rejectScope:()=>{modal.close();toast("已保留原设计，未修改标红零件")},
 quota:quota.open,
 refreshQuota:()=>quota.refresh(true),
 confirm:()=>confirm(),
 drawSheet:()=>{modal.close();return confirm(true)},
 refine:()=>{s.refining=true;renderAgent(s);input.focus()},
 showSheet:()=>{
   const flow=flowAt(s)
   if(!flow?.result)return
   s.product=false;s.tab="preview";resetView()
   flow.select("schematic")
 },
 batch:()=>{
   if(!input.value.trim()){
     input.value=s.chat.at(-1).questions.slice(0,5).map((_,j)=>(j+1)+". ").join("\n")
     input.setSelectionRange(3,3)
   }
   input.focus()
   fitText()
 },
 files:()=>native("files"),
 mode:()=>show("AI 工作站",modeDialog(s,menu)),
 lessons:async()=>{
   try{
     const log=await api("experience")
     if(!modal.open)return
     const stat=(num,label)=>'<div><strong>'+h(num)+'</strong><small>'+h(label)+'</small></div>'
     const rows=log.categories.map(r=>{
       const date=new Date(r.last).toLocaleString("zh-CN",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})
       const events=r.timeline.map(e=>'<tr><td>'+h(new Date(e.at).toLocaleString("zh-CN",{hour12:false}))+'</td>'+
        '<td>'+h(e.stage)+'</td><td><code>'+h(e.task)+'</code></td><td><code>'+h(e.issue)+'</code></td><td><code>'+h(e.rule)+'</code></td>'+
        '<td>'+(e.event==="failed"?"发现问题":"复验通过")+'</td></tr>').join("")
       return '<details class="lesson-log"><summary class="lesson"><div><b>'+h(r.label)+'</b><small>'+h(date)+'</small></div>'+
        '<p>'+h(r.action)+'</p><div><b class="'+(r.open?"open":"done")+'">'+(r.open?h(r.open)+" 项待验":"已复验")+'</b>'+
        '<small>'+h(r.failures)+' 次记录 '+i("down",12)+'</small></div></summary>'+
        '<div class="lesson-events"><table><thead><tr><th>本机时间</th><th>阶段</th><th>任务</th><th>问题</th><th>规则</th><th>事件</th></tr></thead><tbody>'+events+'</tbody></table></div></details>'
     }).join("")
     show("经验与复验",'<div class="lesson-head"><span>工程规则 v'+h(log.version)+'</span>本机记录 · 跨模型共用</div>'+
       '<div class="lesson-counts">'+stat(log.failed,"历史错误次数")+stat(log.categories.length,"检查类别")+stat(log.retested,"复验记录")+stat(log.open,"待验问题")+'</div>'+
       (rows||'<p>暂无历史错误。新工程仍会执行基础检查。</p>')+
       '<p class="muted">点击类别可查看最近 50 条记录。任务、问题和规则显示匿名摘要。同一问题复发会重新标为待验，只有同一任务通过对应检查才关闭。</p>',true)
   }catch(error){reportError(error)}
 },
 switchMode:value=>{
  s.mode=value
  localStorage.setItem("wb.mode",value)
  modal.close()
  renderChat()
  input.focus()
 },
 projects:()=>task("正在读取项目库…",showProjects),
 project:value=>task("正在打开项目…",()=>openProject({project:value})),
 demo:value=>task("正在读取示例…",()=>openProject({demo:value})),
 history:()=>task("正在读取历史记录…",history),
 revision:value=>task("正在读取版本…",()=>openProject(s,Number(value))),
 latest:()=>task("正在读取最新版…",()=>openProject(s)),
 new:()=>{modal.close();resetProject();Object.assign(s,{project:"",demo:"",head:0,run:null});localStorage.removeItem("wb.last");render();input.focus()},fork:()=>projectDialog(true),
 locks:showLocks,
 engine:agentSettings,
 reanalyze:()=>task("模型正在重新核对已回答的问题…",async()=>{
   if(s.selection||s.images.length||s.loadingImages)return toast("请先发送或清空已选零件和参考图")
   const draft=input.value
   try{await submitText("重新分析已保存的回答，按最新要求更新设计。",[])}finally{input.value=draft}
 }),
 position:id=>{
   const f=flowAt(s),a=population(s,f),p=a?.parts.find(p=>p.id===id)
   if(!p)return
   const pins=p.pads||p.pins||f?.parts?.find(m=>m.ref===id)?.pins||[]
   const table=pins.length?'<table><thead><tr><th>'+(a.placed?"焊盘":"逻辑端口")+'</th><th>网络</th></tr></thead><tbody>'+
      pins.map(v=>'<tr><td>'+h(v.num)+'</td><td>'+h(v.net||"—")+'</td></tr>').join("")+'</tbody></table>':""
   show(id+" · "+p.value,'<h3>'+h(p.section)+'</h3><p>'+h(a.placed?"板上坐标 "+p.at.slice(0,2).map(v=>(v*.0254).toFixed(2)).join(" × ")+" mm · 旋转 "+p.at[2]+"°":"模块草稿，封装和参数待核对。图中位置仅示意分区。")+'</p>'+table)
 },
 module:value=>{
  const m=moduleFor(s.sourced?.rows||s.run?.brief?.plan?.modules,value)
  if(!m)return show("候选器件",'<p class="hint">当前功能的候选记录已过期，请返回物料清单后重新查询。</p>')
  show(m.label,'<h3>'+h(m.mpn||"尚未找到适配件")+'</h3><p>'+h(m.note)+'</p><p class="muted">'+[m.code,m.brand,m.package].filter(Boolean).map(h).join(" · ")+'</p>'+sourceDetails(m)+pinTable(m)+'<div class="end">'+button("candidates","list","查看候选器件","primary",attr(value))+'</div>')
 },
 candidates:value=>{
  const m=moduleFor(s.sourced?.rows||s.run?.brief?.plan?.modules,value)
  if(!m)return show("候选器件",'<p class="hint">当前功能的候选记录已过期，请返回物料清单后重新查询。</p>')
  const prior=!s.sourced&&s.previousCandidates?.find(p=>p.key===m.key)
  const term=m.keywords?.[0]||m.mpn||prior?.term||m.label
  const search=!s.demo&&!s.readOnly?button("source","spark",s.sourced?"重新选型":"智能选型","",attr("")):""
  show(m.label+" · 候选器件",'<form id="lookup"><input maxlength="48" required aria-label="检索词" value="'+h(term)+'"><button class="primary">查询商城</button><button value="smt">查询 SMT</button></form>'+
    '<p class="muted">商城与嘉立创 SMT 分开查询。只发送检索词和对应料号，不自动替换清单。</p><div id="hits" aria-live="polite"></div>'+
    '<div class="end">'+button("module","","返回依据","",attr(value))+search+'</div>')
  const hits=$("hits"),form=$("lookup")
  function display(rows,empty){
    hits.innerHTML=rows.length?rows.map(p=>'<article><b>'+h(p.mpn||p.title)+'</b>　'+h(p.code)+'<small>'+[p.brand,p.package,p.title].filter(Boolean).map(h).join(" · ")+'</small></article>').join(""):'<p class="hint">'+h(empty)+'</p>'
  }
  const cached=[...(m.item?[m.item]:m.code?[m]:[]),...(m.related||[]),...(prior?.rows||[])]
  display([...new Map(cached.map(p=>[p.code,p])).values()],m.reason||"目前没有已匹配的候选，可调整关键词查询商城。")
  if(prior?.rows.length)hits.insertAdjacentHTML("afterbegin",'<small>含本项目上次检索结果 · 仅供参考，需重新核验</small>')
  form.onsubmit=async e=>{
    e.preventDefault()
    const smt=e.submitter?.value==="smt",buttons=form.querySelectorAll("button")
    buttons.forEach(b=>b.disabled=true)
    hits.textContent=smt?"正在查询嘉立创 SMT 库存和阶梯价…":"正在查询立创商城…"
    try{
      const {rows}=await api("candidates",{term:form.querySelector("input").value,channel:smt?"smt":"lcsc"})
      if(smt&&rows.length){
        hits.innerHTML='<strong>嘉立创 SMT · 贴片参考价</strong>'+rows.map(p=>
          '<article><b>'+h(p.mpn)+'</b>　'+h(p.code)+'<small>'+[p.brand,p.package,p.title].filter(Boolean).map(h).join(" · ")+'</small>'+
          '<small>库存 '+(p.stock==null?"待核":h(p.stock)+" 件")+'</small>'+
          '<small>'+(p.tiers.map(t=>h(t.min)+(t.max?"–"+h(t.max):"+")+" 件 ¥"+h(t.price)).join("　")||"暂无有效价格")+'</small>'+
          (p.parameters?'<details><summary>技术参数</summary>'+h(p.parameters)+'</details>':"")+'</article>').join("")
      }else display(rows,smt?"SMT 库未返回匹配的元件详情，可尝试立创 C 编号或查询商城。":"未找到匹配商品，请换用型号或更短的关键词。")
    }
    catch(error){hits.textContent=error.message}
    finally{buttons.forEach(b=>b.disabled=false)}
  }
 },
 gaps:()=>{s.gapsOnly=!s.gapsOnly;renderStage()},
 source:value=>task("根据产品需求查找器件…",async()=>{
   const result=await events("source",{project:s.project,revision:rev(),anchor:s.anchor,
      searchId:value==="retry"?s.sourced.id:undefined,
      model:s.model||undefined,effort:s.effort||undefined},e=>{if(e.stage)$("busy").textContent=e.stage})
   s.sourced=result.sourced
   s.gapsOnly=false
   s.moduleQuote=result.quote
   s.compareCount=null
   renderStage()
 }),
 saveSource:()=>download("WishBoard-selection.json",JSON.stringify({revision:rev(),...s.sourced},null,2)),
 bulk:()=>{changeTab("cost");if(!s.moduleQuote)return actions.inquire()},
 rtc:()=>task("准备独立计时子板…",async()=>{
   if(!s.rtcBoard){
     s.rtcBoard=await buildWithProgress({kind:"rtc",project:s.project,revision:rev(),anchor:s.anchor},
       e=>{if(e.stage)$("busy").textContent=e.stage})
     renderStage()
   }
   const {url,png,pdf,top,bottom,wave,info}=s.rtcBoard
   const r=info.rtcBoard
   const links=[[s.rtcBoard.populated,"装配示意"],[s.rtcBoard.routing,"布线与标注"],[png,"原理图"],[top,"顶层"],[bottom,"底层"],[wave,"总线上升时间"]]
   show("独立计时子板 · 已完成复验",'<p>'+h(info.scope)+'</p><div class="rtc-checks">'+
     links.filter(([href])=>href).map(([href,label])=>'<a target="_blank" rel="noreferrer" href="'+h(href)+'"><img src="'+h(href)+'" alt="'+label+'">'+label+' ↗</a>').join("")+
     '</div><p>已核对 '+info.parts+' 个元件 · '+info.nets+' 个网络 · '+r.traces+' 段走线 · '+r.vias+' 个过孔 · '+r.rats+' 条飞线</p>'+
     '<p class="muted">'+h(r.simulation.note)+' 制板文件已回读。仍需试样和装配检查。</p><div class="end">'+
     (pdf?'<a target="_blank" rel="noreferrer" href="'+h(pdf)+'">原理图 PDF</a>':"")+
     '<a download="WishBoard-RTC.zip" class="primary" href="'+h(url)+'">下载子板工程</a></div>',true)
 }),
 tier:value=>{s.compareCount=Number(value);renderStage()},
 inquire:channel=>task("正在核对候选料号与数量档…",async()=>{
   s.moduleQuote=null
   renderStage()
   s.moduleQuote=await api("modules",{project:s.project,revision:rev(),anchor:s.anchor,searchId:s.sourced?.id,channel})
   renderStage()
 }),
 help:()=>show("愿板使用指南",`
   <h3>修改 3D 零件</h3><p>进入「3D 成品 → 分解」，点选零件再描述修改。联动件会标红，允许后才修改。高支架可说「把两段立柱中间改成可以上下调角」，用「俯仰」查看动作。要保存倾角，选中上段和托架后说「调到 70 度」。核对外观后再生成打印件。</p>
   <h3>从需求到原理图</h3><p>可一次回答多项，聊天自动保存。看到「是否生成原理图？」后，点击「一键生成原理图」确认草稿并开始绘制。点击「继续完善」可接着聊，保留当前版本。也可以直接说「开始做原理图吧」。</p>
   <h3>从一句想法开始</h3><p>用自己的话描述产品，按 Enter 发送，Shift + Enter 换行。点击输入框下方的模型名可以选择模型与思考深度。项目保存在本机，发送后将由所选模型结合近期对话分析。</p>
   <h3>查看元件和报价</h3><p>使用滚轮缩放电路板，拖动画布平移。点击元件可查看型号、封装和规格书。在“选型设置”中切换偏好和备料比例，或通过“更新报价”查询商城、读取复核表。</p>
   <h3>生成可编辑工程</h3><p>从项目库打开「刺绣工坊丝线柜」或「文物运输箱」，点「导出 → 生成完整工程」。完成后可在画布查看顶底层、外壳、仿真和原理图。</p>
   <h3>工作范围</h3><p>支持指定器件的空气温湿度采集板及独立低通、分压、红光 LED、干接点接口板。可配置 2 至 32 个偶数铜层，具体工艺需另行确认。未覆盖的电路只生成模块草稿。估算不含 PCB、贴片和运费。默认用本地价格快照。</p>
   <p class="muted">Ctrl + N 新建，Ctrl + O 打开项目库，Ctrl + , 选择模型。需求在 runs/wishes，报价在 runs/parts，工程包在 runs/schematics。桌面版可从顶栏打开项目文件夹。</p>`),
 tab:key=>{modal.close();changeTab(key)},spec:()=>changeTab("spec"),cost:()=>changeTab("cost"),
 compare,choose:value=>{
  s.option=Number(value);modal.close();render();toast("已切换至方案 "+(s.option+1))
 },
 part:(value,el)=>{
  const r=opt(s)?.rows.find(row=>row.part.code===el.dataset.code)
  if(r)show(r.part.mpn,partInfo(r))
 },
 settings:()=>settings(false),prices:()=>settings(true),
 iso:()=>{s.view="iso";resetView();renderStage()},top:()=>{s.view="top";resetView();renderStage()},
 phase:key=>{
   resetView()
   s.product=key==="product"
   renderChat()
   if(s.product||!flowAt(s))renderStage()
   else flowAt(s).select(key)
 },
 orbit:key=>productView?.control(key),
 follow:()=>{const f=flowAt(s);resetView();f.select(f.stage,false)},
 layer:n=>{flowAt(s).layer=Number(n);renderStage()},
 markings:()=>{const f=flowAt(s);f.markings=f.markings===false;renderStage()},
 simulation:key=>{const f=flowAt(s);f.after=key==="after";f.start=null;f.paused=null;renderStage()},
 symbol:key=>{const f=flowAt(s);f.native=key==="native";f.start=null;f.paused=null;resetView();renderStage()},
 play:()=>flowAt(s).play(),
 inspect:()=>show("工程检查记录",report(flowAt(s))),
 fit:()=>{resetView();transform()},
 plus:()=>changeZoom(10),minus:()=>changeZoom(-10),
 labels:()=>{s.labels=!s.labels;document.querySelector(".design-svg")?.classList.toggle("quiet",!s.labels);transform()},
 rotate:()=>{s.rotation=(s.rotation+90)%360;s.x=s.y=0;s.zoom=s.rotation%180?Math.max(45,Math.min(100,Math.round(100*$("canvas").clientHeight/$("boardwrap").clientWidth))):100;transform()},
 expand:()=>{const full=$("workspace").classList.toggle("expanded");resetView()
   if(productView)document.querySelector('[data-act="expand"]').innerHTML=i(full?"shrink":"expand")
   else transform()},
 quick:value=>{input.value=value;input.focus();const m=value.match(/\d+/);if(m)input.setSelectionRange(m.index,m.index+m[0].length)},
 retry:()=>{input.value=s.blocked.text;input.focus()},
 exports:exportsDialog,
 schematic:value=>task("正在准备工程…",()=>produce(value)),
 bill:()=>download("WishBoard-V"+rev()+"-"+(s.option+1)+"-BOM.csv",s.result.bills[s.option]),
 requirements:()=>download("requirements.json",JSON.stringify(s.run,null,2))
}
function makeFlow(value){
 let currentStage
 const flow=sequence(value,()=>{
  if(flowAt(s)!==flow||s.tab!=="preview")return
  const next=flow.pin||flow.stage
  if(currentStage!==next){currentStage=next;resetView()}
  renderStage()
  renderAgent(s)
 })
 return flow
}
async function produce(value) {
 s.product=false
 const {result,option}=s
 const modules=value==="modules"
 if(!modules&&!result?.files?.["selection.json"])
   throw Error("当前方案是模块原理图草稿，尚无可用于整机布线的选型快照。请先完成真实器件、封装和引脚核对，再生成工程。");
 const request=modules?{kind:"modules",project:s.project,revision:rev(),anchor:s.anchor}:
   {selection:result.files["selection.json"],index:option,official:value!=="draft",engineering:value==="engineering"}
 if(!modules)result.flows??={}
 const previous=flowAt(s)
 const setFlow=f=>{if(modules)s.moduleFlow=f;else result.flows[option]=f}
 const flow=makeFlow(value)
 setFlow(flow)
 $("workspace").inert=false
 $("workspace").classList.add("building")
 document.querySelector("#workspace aside").inert=true
 $("tabs").inert=true
 changeTab("preview")
 renderAgent(s)
 try{
  const out=await buildWithProgress(request,flow.push)
  previous?.dispose()
  step(out.info.engineering||out.info.channelBoard?"工程包已保存到项目文件夹":"原理图与检查结果已保存")
  flow.settle(out)
  if(modules)renderChat()
 }catch(e){
  if(previous?.result){
   flow.dispose()
   setFlow(previous)
   resetView()
   renderStage()
   renderAgent(s)
  }else flow.settle(null,e.message)
  throw e
 }
}
document.addEventListener("change",e=>{
 if(e.target.id==="board-net"&&flowAt(s)?.layout){
   const f=flowAt(s)
   f.focusNet=e.target.value
   f.start=null;f.paused=null
   renderStage()
 }
 if(e.target.id==="inner-layer"&&flowAt(s)?.layout)actions.layer(e.target.value)
})
document.addEventListener("click",e=>{
 const el=e.target.closest("[data-act]")
 if(!el||el.disabled)return
 if(working&&!["quota","refreshQuota","close"].includes(el.dataset.act)&&!(flowAt(s)?.live&&["phase","follow","layer","simulation","play","fit","minus","plus","rotate","expand","labels","iso","top"].includes(el.dataset.act)))return
 try {actions[el.dataset.act]?.(el.dataset.value,el)}
 catch(error){reportError(error)}
})
scene.addEventListener("submit",e=>{
 if(e.target.id!=="suggest")return
 e.preventDefault()
 const f=Object.fromEntries(new FormData(e.target))
 const supplement=[f.points,f.outputs,f.power,f.voltage&&f.voltage+" V",f.layers,f.w&&"板框 "+f.w+"×"+f.h+" mm",
   f.holes,f.bus,f.batch&&"首批 "+f.batch+" 片",f.budget&&"单板元件预算 "+f.budget+" 元"].filter(Boolean).join("，")
 input.value=supplement+"。"
 input.focus()
 toast("已填入，核对后按 Enter 发送。")
})
scene.addEventListener("input",e=>{
 if(e.target.id!=="filter")return
 const q=e.target.value.toUpperCase().trim()
 let count=0
 for(const row of scene.querySelectorAll("[data-search]")){
   row.hidden=!row.dataset.search.toUpperCase().includes(q)
   if(!row.hidden)count++
 }
 $("noresults").hidden=!!count
})
document.addEventListener("keydown",e=>{
 if(desktop&&e.ctrlKey&&!e.altKey&&!e.isComposing&&!modal.open&&!working){
  const action=e.shiftKey?(e.code==="KeyO"?"files":""):({KeyN:"new",KeyO:"projects",Comma:"engine"})[e.code]
  if(action){e.preventDefault();actions[action]();return}
 }
 if(e.key==="Escape"&&!modal.open&&$("workspace").classList.contains("expanded"))actions.expand()
})
modal.addEventListener("close",()=>{
 if(!modal.open&&s.scopeApproval){s.scopeApproval=null;s.renderSelection()}
})
modal.addEventListener("click",e=>{
 if(e.target!==modal)return
 const r=modal.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close()
})
function fitText(){
 input.style.height=""
 if(input.value.includes("\n")||input.scrollHeight>input.clientHeight+4)input.style.height=Math.min(166,input.scrollHeight+3)+"px"
}
input.addEventListener("input",()=>{
 // A previous failed request must not remain visible while the user is
 // composing its correction in the desktop client.
 $("chatError").hidden=true
 fitText()
})
input.addEventListener("keydown",e=>{
 if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();$("wish").requestSubmit()}
})
$("wish").onsubmit=e=>{
 e.preventDefault()
 if(working||!last()||!input.value.trim()&&!s.images.length)return
 if(s.loadingImages)return toast("请等待图片读取完成")
 if(s.images.length||s.selection)return submit()
 if(s.draft&&!s.reason&&!s.blocked&&/^(?:(?:确认|確認)(?:需求|修改)?[，, ]*)?(?:生成|开始|開始|做)(?:做|生成)?(?:第[一二两12]|首|新|下一)版(?:方案)?[。！! ]*$/.test(input.value.trim())){
   input.value="";fitText();confirm();return
 }
 if(/^(?:\s*\d+\.\s*)+$/.test(input.value))return
 submit()
}
document.querySelectorAll("[data-ico]").forEach(el=>el.outerHTML=i(el.dataset.ico,el.dataset.size))
if(Number(localStorage.getItem("wb.width")))resize(Number(localStorage.getItem("wb.width")))
task("正在打开工作台…",async()=>{
 Object.assign(s,await api("setup"))
 const compatible=s.provider?.provider==="openai-compatible"
 if(compatible){$("quota").hidden=true;Object.assign(s,{model:"",effort:""})}
 else {quota.refresh();checkConnection(api)}
 const first=s.models[0]
 if(first&&!compatible)Object.assign(s,{model:first.id,effort:first.efforts.includes("medium")?"medium":first.preferred})
 try {
   const pref=JSON.parse(localStorage.getItem("wb.agent"))
   const chosen=s.models.find(m=>m.id===pref?.model)
   if(!compatible&&pref?.engine==="codex"&&(!pref.model||!s.models.length||chosen))
     Object.assign(s,{model:pref.model,effort:pref.model&&(!chosen||chosen.efforts.includes(pref.effort))?pref.effort:""})
 }catch{}
 const lastProject=localStorage.getItem("wb.last")
 if(lastProject)try {await openProject(JSON.parse(lastProject));return}catch{toast("最近的项目不可用，已打开新设计。")}
 Object.assign(s,{demo:"",project:""})
 render()
}).finally(()=>{native("ready");if(!s.run)input.focus()})
