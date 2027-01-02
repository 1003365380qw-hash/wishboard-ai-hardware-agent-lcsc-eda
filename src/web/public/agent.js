import {icon as i} from "./icons.js"
import {button,h,opt} from "./views.js"
import {flowAt} from "./studio.js"

const $=id=>document.getElementById(id)
export const desktop=!!globalThis.window?.chrome?.webview?.postMessage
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
 if(s.draft)return s.reason||"核对需求后即可生成方案"
 if(s.run?.brief.plan)return s.drawing?.channel?"可生成分区原理图、支路仿真与 PCB":s.drawing?"可以生成可编辑的模块原理图草稿":"请补充主要功能与接口"
 const c=opt(s)
 if(!c)return s.result?"暂无匹配方案，请调整选型条件":"等待补充需求"
 if(s.result.engineeringBlocks[s.option])return s.result.engineeringBlocks[s.option]
 if(c.totalMicros===null||c.missing.length)return "有器件缺价，请先核对物料"
 if(c.short.length)return "器件库存不足，请先更换方案"
 if(c.marginMicros<0)return "元件超出预算，请调整方案"
 return ""
}
export function drawingPrompt(s){
 const offer=s.drawing
 if(!offer||s.demo||s.readOnly||s.blocked||s.reason||s.problem||!s.run)return ""
 if(!s.draft&&offer.kind==="board"&&!opt(s))return ""
 const flow=flowAt(s)
 if(flow?.live)return ""
 if(s.product&&s.draft&&(s.run.partDesign||s.run.brief.changes?.some(c=>["enclosure","mounting"].includes(c.key))))
   return i("cube",16)+'<span>在对话里修改外观，满意后在 3D 视图确认</span>'
 if(flow?.result){
   if(flow.result.info.engineering)return ""
   if(flow.graph){
     const failed=flow.graph.measurements.filter(r=>r.status==="fail").length
     return i(failed?"alert":"list",16)+"<span>"+(failed?failed+" 项测试未达标":"原理图已生成，实物与制板条件待核对")+"</span>"+
       button("phase","","查看复验","bare",'data-value="check"')
   }
    if(flow.result.info.modules)return i("ok",16)+'<span>模块原理图草稿已生成，器件封装和引脚仍待核对，不能直接制板</span>'+button("showSheet","","查看图纸","bare")
   return i("ok",16)+'<span>原理图'+(flow.result.info.nativeVerified?"":"草稿")+'已生成</span>'+
     button("showSheet","","查看图纸","bare")+
     (!nextStep(s)?button("schematic","","生成完整工程","bare",'data-value="engineering"'):"")
 }
 if(s.refining)return '<span>继续补充需求，或随时生成</span>'+button("drawSheet","","生成原理图","bare")
 if(!offer.ready)return ""
 const voltage=s.run.state.fields.voltageV||offer.suggested
 const detail=[s.draft?"确认 V"+(s.versions.length+1):"使用 V"+s.run.state.revision,
   voltage?(offer.suggested?"暂按 ":"输入 ")+voltage+" V":"",
   offer.channel?"接口板仿真与布线":offer.kind==="modules"?"可编辑模块草稿":"按选定器件绘制草稿","按功能分区"].filter(Boolean).join(" · ")
 return '<section class="draw-prompt" aria-label="生成原理图">'+
   '<strong>'+i("branch",17)+(flow?.failure?"原理图生成中断，是否重试？":"是否生成原理图？")+'</strong>'+
   '<p>'+h(detail)+'</p><div>'+button("refine","","继续完善","bare")+
   button("drawSheet","bolt","一键生成原理图","primary")+'</div></section>'
}
export function renderAgent(s) {
 $("files").hidden=!desktop
 $("mode").innerHTML=i(s.mode==="agent"?"bolt":"chat",16)+label(s.mode)+" "+(s.agentVersion?"v"+h(s.agentVersion):"旧服务")+i("down",14)
 $("mode").classList.toggle("on",s.mode==="agent")
 if(!s.run&&desktop&&s.provider?.provider!=="openai-compatible")$("status").innerHTML="<i></i>"+connectionText[connection]
 $("intro").textContent=s.mode==="agent"?"一起梳理产品需求。确认后再生成首版方案，支持的板型可继续生成工程。":
   "和 AI 一起明确功能、预算和尺寸，再决定何时生成工程。"
 const next=$("nextAction")
 next.innerHTML=""
 if(!s.run||s.readOnly)return
 const prompt=drawingPrompt(s)
 if(prompt){next.innerHTML=prompt;return}
 if(s.draft&&!s.blocked){
   const ver=s.versions.length
   next.innerHTML=s.reason?i("edit",16)+'<span title="'+h(s.reason)+'">'+h(s.reason)+'</span>'+button("spec","","查看需求","bare"):
     '<span>'+(s.run.brief.questions.length?"未答项保留待定":"需求草稿已保存")+'</span>'+button("confirm","check",ver?"确认修改，生成 V"+(ver+1):"确认需求，生成首版","bare")
   return
 }
 if(s.mode!=="agent")return
 const flow=flowAt(s),generated=flow?.result
 const reason=nextStep(s)
 if(flow?.live)next.innerHTML='<i class="spin"></i><span>'+h(flow.status)+'</span>'
 else if(generated&&!s.blocked) next.innerHTML=i("ok",17)+"<span>"+h(flow.status)+"</span>"+button("inspect","list","检查记录","bare")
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
 $("steps").textContent=message
 const feed=$("feed")
 if(current.steps.length===1||feed.scrollHeight-feed.scrollTop-feed.clientHeight<80)feed.scrollTop=feed.scrollHeight
}
export function finish(s,failed) {
 if(!current)return
 clearInterval(timer)
 $("taskPanel").hidden=true
 lastJob={...current,failed,duration:Math.ceil((Date.now()-current.start)/1000)}
 current=null
 renderAgent(s)
}
export async function buildWithProgress(options,notify) {
 step(options.engineering?"准备完整工程":"准备原理图")
 $("taskPanel").hidden=true
 return events("schematic",{...options,job:crypto.randomUUID()},notify)
}
export async function events(endpoint,options,notify=()=>{}) {
 const response=await fetch("/api/"+endpoint,{method:"POST",
   headers:{"Content-Type":"application/json","Accept":"application/x-ndjson"},
   body:JSON.stringify(options)})
 if(!response.ok){const data=await response.json();const error=Error(data.error||"生成请求未被接受");if(data.scopeExpansion)error.scopeExpansion=data.scopeExpansion;throw error}
 if(!response.headers.get("content-type")?.startsWith("application/x-ndjson"))return response.json()
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader()
 let rest="",result
 try {
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   const lines=(rest+value).split("\n")
   rest=lines.pop()
   for(const line of lines){
     if(!line)continue
     const event=JSON.parse(line)
     if(event.error){const error=Error(event.error);if(event.scopeExpansion)error.scopeExpansion=event.scopeExpansion;throw error}
     if(event.stage)step(event.stage)
     if(event.result)result=event.result
     else notify(event)
   }
  }
 }finally{reader.releaseLock()}
 if(!result)throw Error(endpoint==="chat"?"对话连接中断，请重新打开项目确认保存状态。":"工程数据流中断。已保留需求和选型，请检查本机服务。")
 return result
}

export function modeDialog(s,menu) {
 const choose=(id,icon,detail)=>menu("switchMode",icon,label(id),detail,id,s.mode===id?"ok":"right")
 const next=s.run?(flowAt(s)?.result&&!s.blocked?flowAt(s).status:nextStep(s)||"当前方案可运行工程。"):""
 return choose("agent","bolt","确认方案后自动选型，符合条件时调用嘉立创生成工程并复验。需要联网，不会下单。")+
   choose("chat","chat","整理需求、跟进修改与选型，工程由你手动生成。")+
   (next?"<h3>当前项目</h3><p>"+h(next)+"</p>":"")+
   '<p class="muted">支持温湿度采集、低通、分压、指示灯与触点接口板。按实际电路检查封装、层数与布线条件。</p>'+
   menu("engine","spark",s.model||s.provider?.model||"选择模型",s.provider?.provider==="openai-compatible"?"兼容接口 · 切换模型":(connectionText[connection]||"Codex")+" · 设置模型与思考深度")+
   menu("lessons","history","经验与复验","查看本机历史问题、复验结果与下次检查项")+
   (lastJob?'<h3>上次任务 · '+lastJob.duration+' 秒</h3><ol class="trail">'+rows(lastJob.steps,false,lastJob.failed)+"</ol>":"")
}
