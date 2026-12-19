import {icon as i} from "./icons.js"
import {conceptParts} from "./views.js"
import {desktop,native,initialMode,checkConnection,recentProjects,renderAgent,modeDialog,nextStep,step,finish,buildWithProgress} from "./agent.js"
import {h,button,square,labels,strategies,sources,demos,tabs,feed,spec,bom,cost,preview,empty,opt,codeName,partInfo,money,list,fmt,version} from "./views.js"
const $=id=>document.getElementById(id)
const depth={none:"无",minimal:"最小",low:"低",medium:"中",high:"高",xhigh:"很高",max:"最大",ultra:"超高",persistent:"持续"}
function agentSettings(){
 const option=(val,label)=>'<option value="'+h(val)+'">'+h(label)+'</option>'
 show("Codex 模型与思考深度",`<form id="agentForm">
   <div id="agentOptions">
   <label>模型${s.models.length?'<select id="model">'+option("","跟随 Codex 默认模型")+s.models.map(m=>option(m.id,m.id)).join("")+'</select>':'<input id="model" placeholder="填写本机可用的模型 ID，留空使用默认模型">'}</label>
   <label>思考深度<select id="effort"></select></label>
   <p class="muted">发送时，Codex 会读取本次输入、本项目最近 16 轮对话和已保存的需求与约束。可用模型与额度取决于你的账号。</p></div>
   <div class="end">${button("close","","取消")}<button class="primary">应用设置</button></div></form>`)
 const form=$("agentForm"),model=$("model"),effort=$("effort")
 model.value=s.model||""
 function listDepth(){
   const row=s.models.find(m=>m.id===model.value)
   const items=row?.efforts||(!s.models.length?["low","medium","high","xhigh"]:[])
   effort.innerHTML=option("","默认"+(row?.preferred?" · "+depth[row.preferred]:""))+
     items.map(id=>option(id,depth[id]+" · "+id)).join("")
   effort.disabled=!model.value.trim()||!items.length
   if(model.value===s.model&&items.includes(s.effort))effort.value=s.effort
 }
 model.oninput=listDepth
 listDepth()
 form.onsubmit=e=>{
  e.preventDefault()
  const pref={engine:"codex",model:model.value.trim(),effort:effort.disabled?"":effort.value}
  localStorage.setItem("wb.agent",JSON.stringify(pref))
  Object.assign(s,pref);modal.close();renderChat();toast("已应用，将用于下一条需求")
 }
}
const modal=$("modal"), input=$("text"), scene=$("scene")
const s={demo:"dual",project:"",run:null,result:null,option:0,tab:"preview",view:"iso",engine:"codex",mode:initialMode(),
  source:"snapshot",strategy:"cost",sparePct:0,strict:false,head:0,unlock:[],zoom:100,rotation:0,x:0,y:0,labels:true}
let working=false,toastTimer,upload=null,pendingWish=false
const rev=()=>s.run?.state.revision||0
const name=()=>s.demo?demos[s.demo]:s.project||"新设计"
const last=()=>rev()===s.head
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
async function task(title,fn) {
 if(working)return
 working=true
 native("busy")
 let failed=false
 $("taskTitle").textContent=s.mode==="agent"?"工程 Agent":"设计对话"
 $("busy").hidden=false
 $("busy").textContent=title
 $("workspace").inert=true
 document.querySelector(".topbar").inert=true
 if(modal.open)modal.close()
 try {await fn()}
 catch(e){failed=true;reportError(e)}
 finally {
  working=false
  native("idle")
  $("workspace").inert=false
  document.querySelector(".topbar").inert=false
  $("busy").hidden=true
  finish(s,failed)
 }
}
function resetView() {
 Object.assign(s,{zoom:100,x:0,y:0,rotation:0})
}
function resetProject() {
 $("workspace").classList.remove("expanded")
 Object.assign(s,{result:null,option:0,unlock:[],view:"iso",blocked:null,source:"snapshot",problem:"",
   strategy:"cost",strict:false,sparePct:0,tab:"preview"})
 upload=null
 input.value=""
 resetView()
}
async function calculate(settings={},fileData=null) {
 const cfg={source:s.source,strategy:s.strategy,sparePct:s.sparePct,strict:s.strict,...settings}
 const target=s.demo?{demo:s.demo}:{project:s.project}
 const result=await api("parts",{...target,revision:rev(),...cfg,...fileData})
 if(result.report.revision!==rev())throw Error("当前版本已变化，请重新打开项目。")
 Object.assign(s,cfg,{result,option:0,problem:""})
 upload=fileData
}
async function activate(run) {
 $("workspace").classList.remove("expanded")
 s.run=run
 s.moduleQuote=null
 s.tab="preview"
 s.result=null
 s.unlock=[]
 s.blocked=null
 s.problem=""
 s.option=0
 upload=null
 s.source="snapshot"
 resetView()
 if(run.brief.plan)s.tab="preview"
 else if(run.brief.status==="ready_for_review") {
  step("筛选器件并核算批量成本")
  try {await calculate()}
  catch(e){s.problem=e.message;s.tab="spec"}
 }else s.tab="spec"
 render()
}
async function openProject({demo="",project=""},revision) {
 const uri=demo?"demo?name="+demo:"project?project="+encodeURIComponent(project)
 const data=await api(uri+(revision?"&revision="+revision:""))
 if(!revision) {
  resetProject()
  s.demo=demo
  s.project=project
  s.head=data.run.state.revision
 }
 await activate(data.run)
 remember()
}
function changeTab(tab) {
 s.tab=tab
 $("workspace").classList.remove("expanded")
 renderStage()
}
function renderStage() {
 const c=opt(s)
 $("tabs").innerHTML=tabs.map(([key,icon,t])=>button("tab",icon,t+(key==="bom"&&c?' <span class="badge">'+c.rows.length+'</span>':""),
   "bare tab",attr(key)+' aria-pressed="'+(s.tab===key)+'"')).join("")+
   '<span class="grow"></span>'+(s.run?.brief.plan||!s.run?"":button("settings","sliders","选型设置","bare settings",'title="选型设置" '+(s.run?.brief.status==="ready_for_review"?"":"disabled")))
 scene.className="scene "+s.tab
 scene.innerHTML=!s.run?"":s.tab==="spec"?spec(s):s.run.brief.plan?(s.tab==="preview"?preview(s):conceptParts(s)):!c?empty("尚未生成器件方案",s.problem||"请先补充完整的硬件需求。","spec","查看需求清单"):
   s.tab==="preview"?preview(s):s.tab==="bom"?bom(s):cost(s)
 scene.scrollTop=0
 if($("boardwrap")) {
  $("boardwrap").querySelectorAll("[data-code]").forEach(node=>node.dataset.act="part")
  transform()
 }
}
function renderChat() {
 renderAgent(s)
 const engine=(s.model||"Codex 自动")+(s.effort?" · "+depth[s.effort]:"")
 $("engine").innerHTML=i("spark",16)+"<span>"+h(engine)+"</span>"+i("down",13)
 $("engine").title=engine+" · 切换模型和思考深度"
 $("history").innerHTML=i("history",16)+(rev()?"版本 "+rev():"版本记录")
 $("history").disabled=!rev()
 $("locks").innerHTML=i("lock",15)+(s.unlock.length?"解锁 "+s.unlock.length:"约束 "+(s.run?.state.locks.length||0))
 $("locks").disabled=!s.run?.state.locks.length||(!last()&&!s.demo)
 $("feed").innerHTML=feed(s)
 $("feed").scrollTop=s.blocked?$("feed").scrollHeight:0
 $("quick").innerHTML=!last()&&!s.demo?button("latest","history","返回最新版本","bare"):
   !s.demo&&s.run?.brief.engine==="local"&&s.run.brief.plan?button("reanalyze","spark","用 Codex 重新分析"):
   s.run?.brief.plan||!s.run?"":
   s.run?.brief.status==="ready_for_review"?
   button("quick","edit","调整预算","",attr("单板元件预算改为 45 元"))+button("quick","layers","修改批量","",attr("首批改为 50 块")):
   ""
 const readOnly=!last()&&!s.demo
 input.disabled=readOnly
 $("send").disabled=readOnly
 document.querySelector('[data-act="exports"]').disabled=!s.run
 input.placeholder=!s.run?"描述你想做的产品，以及它能帮你做什么…":readOnly?"历史版本仅供查看，返回最新版后继续修改。":"描述你的硬件想法，或继续修改需求…"
}
function render() {
 document.body.classList.toggle("welcome",!s.run)
 if(!s.run)recentProjects(api)
 $("projectName").innerHTML='<span>'+h(name())+'</span>'+i("down",15)
 document.title=name()+" · WishBoard 愿板"
 $("kind").textContent=s.demo?"示例项目":!last()?"历史版本":rev()?"V"+rev():"新项目"
 $("status").innerHTML="<i></i>"+(s.demo||!rev()?"Codex 设计对话":last()?"已保存到本地":"本地存档")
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
    const text=input.value,unlock=s.unlock
    if(!copy)resetProject()
    Object.assign(s,{demo:"",project,run,head:run?.state.revision||0,blocked:null})
    if(run){
     remember()
     await activate(run)
    }else render()
    if(pendingWish)await submitText(text,unlock)
    else input.value=""
   })
   if(!modal.open)input.focus()
  }catch(err){reportError(err)}
 }
}
async function submitText(text,unlock,fresh) {
 step("Codex 分析需求与已锁定的约束")
 const data=await api("wish",{project:fresh||s.project,revision:fresh?0:rev(),text,engine:"codex",unlock:fresh?[]:unlock,
   model:s.model||undefined,effort:s.effort||undefined})
 if(fresh&&data.saved){
   resetProject()
   Object.assign(s,{project:fresh,demo:"",head:0})
 }
 if(!data.saved) {
  step("暂停改版，等待确认冲突")
  if(!s.run||fresh){
   show("请确认这条需求",list(data.run.brief.conflicts)+list(data.run.brief.suggestions)+button("close","edit","返回修改","primary"))
   return
  }
  input.value=""
  s.blocked=data.run.brief
  renderChat()
  return
 }
 input.value=""
 s.head=data.run.state.revision
 step("已保存需求版本 V"+s.head)
 await activate(data.run)
 remember()
 if(s.mode==="agent") {
  const reason=nextStep(s)
  if(!reason)return produce("engineering")
  step(reason)
 }
 if(s.problem)toast("需求已保存，选型条件需要复核。")
 else toast((fresh?"新项目 · "+s.project+"　":"")+"已保存 "+version(rev())+(s.result?" · 已用本地快照重新选型":""))
}
async function showProjects() {
 const {projects}=await api("projects")
 show("项目库",`<div class="row">${button("new","plus","新建项目","primary")}${s.demo?button("fork","branch","复制当前示例"):""}</div>
   <h3>我的项目</h3>${projects.length?projects.map(p=>menu("project","folder",p.project,"V"+p.revision+" · "+(p.title||"需求待补充")+" · "+new Date(p.updatedAt).toLocaleDateString("zh-CN"),p.project)).join(""):'<p>还没有保存的项目。用一句话描述你的硬件想法，或从下方示例开始。</p>'}
   <h3>示例项目</h3>${Object.entries(demos).map(([key,title])=>menu("demo","board",title,
    ({atelier:"双测点 · 串口和指示灯 · 可生成完整工程",archive:"单测点 · 串口 · 可生成完整工程",
      dual:"双测点 · 100 块 · 保留指示灯位置",single:"单测点 · 100 块",auto:"自由选型 · 10 块"})[key],key)).join("")}`)
}
async function history() {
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
function exportsDialog() {
 const files=s.result?.files||{}
 const links=[["report.html","完整选型报告"],["review.csv","采购复核表"],["comparison.csv","全部方案对比"],["changes.csv","改版价差"],["quote-used.json","本次核价数据"],["quote-template.json","空白报价模板"],["selection.json","全部选型数据"]]
 show("导出文件",(s.run?menu("requirements","file","当前版本需求单","requirements.json"):"")+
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
 s.zoom=Math.max(40,Math.min(260,s.zoom+delta))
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
 if(event.button!==0||!event.target.closest(".canvas")||event.target.closest("button,.well"))return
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
const submit=()=>task("Codex 正在结合对话更新设计…",async()=>{
 const text=input.value.trim()
 if(s.run||!s.project) {
  const result=await api("route",{demo:s.demo,project:s.project,revision:rev(),text})
  if(result.fresh)return submitText(text,[],result.project)
  if(s.demo)return projectDialog(true,true)
 }
 return submitText(text,s.unlock)
})
const actions={
 close:()=>modal.close(),
 files:()=>native("files"),
 mode:()=>show("AI 工作站",modeDialog(s,menu)),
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
 reanalyze:()=>task("Codex 正在重新核对已回答的问题…",async()=>{
   const draft=input.value
   try{await submitText("重新分析已保存的回答，按最新要求更新设计。",[])}finally{input.value=draft}
 }),
 module:value=>{
  const m=s.run.brief.plan.modules[value]
  show(m.label,'<h3>'+h(m.mpn||"器件待选")+'</h3><p>'+h(m.note)+'</p><p class="muted">'+[m.code,m.brand,m.package].filter(Boolean).map(h).join(" · ")+'</p><div class="end">'+button("tab","list","查看候选器件","primary",'data-value="bom"')+'</div>')
 },
 inquire:()=>task("正在核对候选料号与数量档…",async()=>{
   s.moduleQuote=await api("modules",{project:s.project,revision:rev()})
   renderStage()
 }),
 help:()=>show("愿板使用指南",`
   <h3>工程 Agent</h3><p>从顶栏切换工作模式或查看最近的执行记录。Agent 会按当前选型策略检查首选方案，符合范围且未超预算时继续生成工程。遇到约束冲突、条件缺失或工程限制时暂停。设计对话模式保留手动导出。</p>
   <h3>从一句想法开始</h3><p>用自己的话描述产品，按 Enter 发送，Shift + Enter 换行。点击输入框下方的模型名可以选择模型与思考深度。项目保存在本机，发送后将由 Codex 结合近期对话分析。</p>
   <h3>查看元件和报价</h3><p>使用滚轮缩放电路板，拖动画布平移。点击元件可查看型号、封装和规格书。在“选型设置”中切换偏好和备料比例，或通过“更新报价”查询商城、读取复核表。</p>
   <h3>生成可编辑工程</h3><p>从项目库打开「刺绣工坊丝线柜」或「文物运输箱」，点「导出 → 生成完整工程」。完成后可在画布查看顶底层、外壳、仿真和原理图。</p>
   <h3>工作范围</h3><p>当前完整工程适用于 STM32F030F4P6、SHT3x-DIS、Type-C 5 V 的无安装孔双层空气温湿度板。其他品类可核对模块和候选器件。估算不含 PCB、贴片和运费。默认用本地价格快照。</p>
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
 artifact:value=>{s.view=value;resetView();renderStage()},
 fit:()=>{resetView();transform()},
 plus:()=>changeZoom(10),minus:()=>changeZoom(-10),
 labels:()=>{s.labels=!s.labels;document.querySelector(".design-svg")?.classList.toggle("quiet",!s.labels);transform()},
 rotate:()=>{s.rotation=(s.rotation+90)%360;s.x=s.y=0;s.zoom=s.rotation%180?Math.max(45,Math.min(100,Math.round(100*$("canvas").clientHeight/$("boardwrap").clientWidth))):100;transform()},
 expand:()=>{$("workspace").classList.toggle("expanded");resetView();transform()},
 quick:value=>{input.value=value;input.focus();const m=value.match(/\d+/);if(m)input.setSelectionRange(m.index,m.index+m[0].length)},
 retry:()=>{input.value=s.blocked.text;input.focus()},
 exports:exportsDialog,
 schematic:value=>task("正在准备工程…",()=>produce(value)),
 bill:()=>download("WishBoard-V"+rev()+"-"+(s.option+1)+"-BOM.csv",s.result.bills[s.option]),
 requirements:()=>download("requirements.json",JSON.stringify(s.run,null,2))
}
async function produce(value) {
   const {info,url,png,pdf,top,bottom,assembly,wave}=await buildWithProgress(api,{selection:s.result.files["selection.json"],index:s.option,official:value!=="draft",engineering:value==="engineering"})
   const eng=info.engineering
   step(eng?"工程包已保存到项目文件夹":"原理图与检查结果已保存")
   if(eng){
     s.result.views??={}
     s.result.views[s.option]={layer1:top,layer2:bottom,assembly,wave,schematic:png,url}
     s.view="layer1"
     resetView()
     changeTab("preview")
   }
   const view=(link,label)=>`<a href="${h(link)}" target="_blank" rel="noopener"><img src="${h(link)}" alt="${label}"><span>${label} ↗</span></a>`
   show(eng?"工程已生成":"原理图已生成",`<p>方案 ${s.option+1} · ${info.parts} 个元件 · ${info.nets} 个网络 · ${info.wires} 段引线</p>
    ${eng?`<div class="eng-gallery">${view(top,"顶层走线")}${view(bottom,"底层走线 · 顶视")}${view(assembly,"外壳分解示意")}${view(wave,"等效仿真波形")}</div>
    <p class="green">PCB 原生 DRC 通过 · ${eng.traces} 段走线 · ${eng.vias} 个过孔 · ${eng.rats} 条飞线</p>
    <p>布线检查 ${eng.warnings} 个警告，焊盘检查 ${eng.padWarnings} 个警告。制板文件${eng.gerber?.verified?"已逐段核对走线和线宽，并核对过孔、位号和飞针网络":"未完成比对，未收入下载包"}。</p>
    <p>底层地铜已回读。USB-C 长圆槽按实际方向复算的最小环宽为 ${eng.copper.slotMinMil} mil，保留圆孔算法的警告供复核。</p>
    <p>100 kHz 上升时间 · ${eng.simulation.lines.map(l=>l.net+" "+l.worstNs.toFixed(1)+" ns").join(" / ")} · 估算最低电压 ${eng.simulation.worstV.toFixed(3)} V</p>
    <p class="muted">${h(eng.simulation.scope)}</p>
    <p>试装样壳 ${eng.enclosure.sizeMm.join(" × ")} mm · 底座和上盖网格已闭合</p>`:""}
    <p class="green">离线网表比对通过，ERC 有 ${info.ercErrors} 个错误，${info.ercWarnings} 个警告。</p>
    ${info.nativeVerified?'<p>嘉立创复验通过，已比对 '+info.readback.pins+' 个引脚连接。</p>':""}
    ${png?'<a href="'+h(png)+'" target="_blank" rel="noopener"><img class="sheet-export" src="'+h(png)+'" alt="点击查看高清原理图"></a>':""}
    <p>${info.drawing?"图面规范检查　"+info.drawing.errors+" 个错误，"+info.drawing.warnings+" 个警告":"图面规范检查未运行"}</p>
    <p class="muted">未验证　${info.pending.map(h).join("、")}</p>
    <p>请完整解压，保留工程目录结构，再打开 WishBoard-M4.eprj3。</p><p class="muted">${h(info.scope)}</p>
    <div class="end">${pdf?'<a href="'+h(pdf)+'" target="_blank" rel="noopener">打开原理图 PDF</a>':""}<a href="${h(url)}" download>${i("export")} 下载工程与检查摘要</a></div>`,!!png)
}
document.addEventListener("click",e=>{
 const el=e.target.closest("[data-act]")
 if(!el||working||el.disabled)return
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
modal.addEventListener("click",e=>{
 if(e.target!==modal)return
 const r=modal.getBoundingClientRect()
 if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)modal.close()
})
input.addEventListener("keydown",e=>{
 if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();$("wish").requestSubmit()}
})
$("wish").onsubmit=e=>{
 e.preventDefault()
 if(!input.value.trim()||working)return
 submit()
}
document.querySelectorAll("[data-ico]").forEach(el=>el.outerHTML=i(el.dataset.ico,el.dataset.size))
if(Number(localStorage.getItem("wb.width")))resize(Number(localStorage.getItem("wb.width")))
task("正在打开工作台…",async()=>{
 Object.assign(s,await api("setup"))
 checkConnection(api)
 const first=s.models[0]
 if(first)Object.assign(s,{model:first.id,effort:first.efforts.includes("medium")?"medium":first.preferred})
 try {
   const pref=JSON.parse(localStorage.getItem("wb.agent"))
   const chosen=s.models.find(m=>m.id===pref?.model)
   if(pref?.engine==="codex"&&(!pref.model||!s.models.length||chosen))
     Object.assign(s,{model:pref.model,effort:pref.model&&(!chosen||chosen.efforts.includes(pref.effort))?pref.effort:""})
 }catch{}
 const lastProject=localStorage.getItem("wb.last")
 if(lastProject)try {await openProject(JSON.parse(lastProject));return}catch{toast("最近的项目不可用，已打开新设计。")}
 Object.assign(s,{demo:"",project:""})
 render()
}).finally(()=>{native("ready");if(!s.run)input.focus()})
