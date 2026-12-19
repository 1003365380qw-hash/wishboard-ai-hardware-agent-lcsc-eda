import {icon as i} from "./icons.js"
import {button,h,opt} from "./views.js"

const $=id=>document.getElementById(id)
export const desktop=!!window.chrome?.webview?.postMessage
export const native=message=>{if(desktop)window.chrome.webview.postMessage(message)}
export const initialMode=()=>localStorage.getItem("wb.mode")|| (desktop?"agent":"chat")
const label=mode=>mode==="agent"?"工程 Agent":"设计对话"
const connectionText={"signed-in":"Codex 已登录",missing:"未找到 Codex",unchecked:"请检查 Codex 登录",pending:"正在检查 Codex"}
let connection=desktop?"pending":""
export async function checkConnection(api) {
 if(!desktop)return
 try{connection=(await api("connection")).codex}catch{connection="unchecked"}
 $("status").dataset.login=connection
 $("status").title=connectionText[connection]
 if(document.body.classList.contains("welcome"))$("status").innerHTML="<i></i>"+connectionText[connection]
}
export async function recentProjects(api) {
 if(!desktop)return
 try{
  const {projects}=await api("projects")
  $("recent").innerHTML=projects.length?'<span>最近项目</span>'+projects.slice(0,3).map(p=>
    button("project","history",'<span>'+h(p.project)+'</span>',"bare",'data-value="'+h(p.project)+'"')).join(""):""
 }catch{ $("recent").textContent="" }
}

// 只在选型结果、价格和位置约束都允许时自动往下执行。
export function nextStep(s) {
 if(s.blocked)return "还有冲突，请先确认锁定的要求"
 if(s.problem)return "选型未完成，请核对需求"
 if(s.run?.brief.plan)return "目前可做概念设计与候选器件核对"
 const c=opt(s)
 if(!c)return s.result?"暂无匹配方案，请调整选型条件":"等待补充需求"
 if(s.result.engineeringBlocks[s.option])return s.result.engineeringBlocks[s.option]
 if(c.totalMicros===null||c.missing.length)return "有器件缺价，请先核对物料"
 if(c.short.length)return "器件库存不足，请先更换方案"
 if(c.marginMicros<0)return "元件超出预算，请调整方案"
 return ""
}
export function renderAgent(s) {
 $("files").hidden=!desktop
 $("mode").innerHTML=i(s.mode==="agent"?"bolt":"chat",16)+label(s.mode)+i("down",14)
 $("mode").classList.toggle("on",s.mode==="agent")
 if(!s.run&&desktop)$("status").innerHTML="<i></i>"+connectionText[connection]
 $("intro").textContent=s.mode==="agent"?"描述你的想法，Agent 会整理需求、筛选器件，并为支持的电路生成工程。":
   "和 Codex 一起明确功能、预算和尺寸，再决定何时生成工程。"
 const next=$("nextAction")
 next.innerHTML=""
 if(!s.run||s.mode!=="agent"||(!s.demo&&s.head!==s.run.state.revision))return
 const generated=s.result?.views?.[s.option]
 const reason=nextStep(s)
 if(generated&&!s.blocked) next.innerHTML=i("ok",17)+"<span>已生成工程</span>"+'<a href="'+h(generated.url)+'" download>下载工程包</a>'
 else if(reason) next.innerHTML=i("spark",16)+'<span title="'+h(reason)+'">'+h(reason)+'</span>'+button("mode","","详情","bare")
 else next.innerHTML=i("chip",17)+"<span>可生成嘉立创工程</span>"+button("schematic","bolt","运行工程","bare",'data-value="engineering"')
}

let current=null,timer,lastJob
const rows=(steps,running,failed=false)=>steps.map((step,j)=>{
 const active=j===steps.length-1
 const mark=active&&running?'<i class="spin"></i>':i(active&&failed?"close":"check",15)
 return '<li class="'+(active?"now":"")+'">'+mark+h(step)+'</li>'
}).join("")
export function step(message) {
 if(!current){
  current={steps:[],start:Date.now()}
  $("busy").hidden=true
  $("taskPanel").hidden=false
  $("elapsed").textContent="0 s"
  timer=setInterval(()=>$("elapsed").textContent=Math.floor((Date.now()-current.start)/1000)+" s",1000)
 }
 if(current.steps.at(-1)===message)return
 current.steps.push(message)
 $("steps").innerHTML=rows(current.steps,true)
}
export function finish(s,failed) {
 if(!current)return
 clearInterval(timer)
 $("taskPanel").hidden=true
 lastJob={...current,failed,duration:Math.ceil((Date.now()-current.start)/1000)}
 current=null
 renderAgent(s)
}
export async function buildWithProgress(api,options) {
 const id=crypto.randomUUID()
 let ended=false,seen=0,timeout
 step(options.engineering?"准备完整工程":"准备原理图")
 async function tick(){
  try{
    const {steps}=await api("progress?id="+id)
    if(!ended)while(seen<steps.length)step(steps[seen++])
  }catch{ /* 单次进度查询失败不影响实际工程 */ }
  if(!ended)timeout=setTimeout(tick,750)
 }
 timeout=setTimeout(tick,300)
 try{
  const result=await api("schematic",{...options,job:id})
  for(const message of result.steps.slice(seen))step(message)
  return result
 }
 finally{ended=true;clearTimeout(timeout)}
}

export function modeDialog(s,menu) {
 const choose=(id,icon,detail)=>menu("switchMode",icon,label(id),detail,id,s.mode===id?"ok":"right")
 const next=s.run?(s.result?.views?.[s.option]&&!s.blocked?"本方案已生成工程。":nextStep(s)||"当前方案可运行工程。"):""
 return choose("agent","bolt","发送需求后自动选型，符合条件时调用嘉立创生成工程并复验。需要联网，不会下单。")+
   choose("chat","chat","整理需求、跟进修改与选型，工程由你手动生成。")+
   (next?"<h3>当前项目</h3><p>"+h(next)+"</p>":"")+
   '<p class="muted">完整工程支持 STM32F030F4P6、SHT3x-DIS 和 Type-C 供电的双层空气温湿度板。</p>'+
   menu("engine","spark",s.model||"Codex 默认模型",(connectionText[connection]||"Codex")+" · 设置模型与思考深度")+
   (lastJob?'<h3>上次任务 · '+lastJob.duration+' 秒</h3><ol class="trail">'+rows(lastJob.steps,false,lastJob.failed)+"</ol>":"")
}
