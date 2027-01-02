import {icon as i} from "./icons.js"
import {h} from "./views.js"

export const depth={none:"无",minimal:"最小",low:"低",medium:"中",high:"高",xhigh:"很高",max:"最大",ultra:"超高",persistent:"持续"}
const readable=id=>id.replace(/^gpt-/,"GPT-").replace(/-(astra|codex|mini|max|nano|pro|neon)\b/gi,(_,v)=>" "+v[0].toUpperCase()+v.slice(1))
const levels=(s,id)=>s.provider?.provider==="openai-compatible"?[]:s.models.find(m=>m.id===id)?.efforts||(!s.models.length&&id?["low","medium","high","xhigh"]:[])
export function choosePreference(s,model,effort){
 const valid=levels(s,model),preferred=s.models.find(m=>m.id===model)?.preferred
 return {engine:s.provider?.provider||"codex",model,effort:effort===""||valid.includes(effort)?effort:valid.includes(preferred)?preferred:""}
}

export function modelMenu(s,anchor,apply){
 const menu=document.createElement("div")
 menu.className="model-menu"
 menu.id="modelMenu"
 menu.hidden=true
 menu.setAttribute("role","menu")
 menu.setAttribute("aria-label","模型与思考深度")
 document.body.append(menu)
 anchor.setAttribute("aria-haspopup","menu")
 anchor.setAttribute("aria-controls",menu.id)
 anchor.setAttribute("aria-expanded","false")
 let detail
 const items=()=>[...menu.querySelectorAll("button:not(:disabled)")]
 function position(){
  if(menu.hidden)return
  const r=anchor.getBoundingClientRect()
  menu.style.left=Math.max(12,Math.min(innerWidth-menu.offsetWidth-12,r.left-7))+"px"
  menu.style.bottom=Math.max(12,innerHeight-r.top+8)+"px"
  menu.style.maxHeight=Math.max(96,r.top-22)+"px"
 }
 function close(restore=true){
  if(menu.hidden)return
  menu.hidden=true
  anchor.setAttribute("aria-expanded","false")
  if(restore)anchor.focus({preventScroll:true})
 }
 function save(model,effort){
  const pref=choosePreference(s,model,effort)
  if(pref.engine==="codex")localStorage.setItem("wb.agent",JSON.stringify(pref))
  Object.assign(s,pref)
  close()
  apply()
 }
 const row=(type,id,label,on,title="")=>'<button class="bare" type="button" role="menuitemradio" aria-checked="'+on+'" data-pick="'+type+'" data-id="'+h(id)+'" title="'+h(title||id)+'"><span>'+h(label)+'</span>'+(on?i("check",17):"")+'</button>'
 function show(isDetail,focusBack=false){
  detail=isDetail
  const active=s.model||"",efforts=levels(s,active)
  const modelRows=s.models.map(m=>row("model",m.id,readable(m.id),active===m.id)).join("")
  const compatible=s.provider?.provider==="openai-compatible"
  menu.innerHTML=detail?
    '<button type="button" class="bare menu-back" data-pick="back">'+i("back",15)+'思考深度</button><div class="menu-choice">'+
      row("depth","","跟随模型默认",!s.effort)+efforts.map(e=>row("depth",e,depth[e]||e,s.effort===e)).join("")+'</div>':
    '<div class="model-caption">选择模型</div><div class="menu-choice">'+row("model","",compatible?(s.provider.model||"兼容模型默认"):"Codex 默认",!active)+modelRows+
     ((compatible||!s.models.length)?'<form><input name="model" aria-label="自定义模型 ID" placeholder="输入模型 ID，按回车确认" required maxlength="200" value="'+h(active)+'"></form>':"")+
     '</div>'+(compatible?'':'<div class="model-divider"></div><button type="button" role="menuitem" class="bare effort-row" data-pick="levels" '+(efforts.length?"":"disabled")+'>'+i("think",16)+'思考深度<small>'+h(depth[s.effort]||"默认")+'</small>'+i("right",14)+'</button>')
  menu.hidden=false;anchor.setAttribute("aria-expanded","true")
  position()
  menu.querySelector(focusBack?".effort-row":"[aria-checked=true]")?.focus({preventScroll:true})
  menu.querySelector("[aria-checked=true]")?.scrollIntoView({block:"nearest"})
 }
 menu.addEventListener("submit",e=>{e.preventDefault();save(e.target.elements.model.value.trim(),s.effort)})
 menu.addEventListener("click",e=>{
  const el=e.target.closest("button")
  if(!el||el.disabled)return
  const {pick,id}=el.dataset
  if(pick==="levels")show(true)
  if(pick==="back")show(false,true)
  if(pick==="model")save(id,s.effort)
  if(pick==="depth")save(s.model,id)
 })
 menu.addEventListener("keydown",e=>{
  if(e.key==="Escape"){e.stopPropagation();e.preventDefault();close();return}
  if(e.key==="Tab"){close(false);return}
  if(e.target.tagName==="INPUT")return
  if(detail&&e.key==="ArrowLeft"){e.preventDefault();show(false,true);return}
  if(!detail&&e.key==="ArrowRight"&&levels(s,s.model).length){e.preventDefault();show(true);return}
  const opts=items(),pos=opts.indexOf(e.target)
  const index={ArrowUp:pos-1,ArrowDown:pos+1,Home:0,End:opts.length-1}[e.key]
  if(typeof index==="number"){e.preventDefault();opts[(index+opts.length)%opts.length].focus()}
 })
 document.addEventListener("pointerdown",e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))close(false)},true)
 document.addEventListener("focusin",e=>{if(!menu.contains(e.target)&&!anchor.contains(e.target))close(false)})
 window.addEventListener("resize",position)
 return {toggle(){if(menu.hidden)show(false);else close()},close}
}
export function modelLabel(s){
 return '<span>'+h(s.provider?.provider==="openai-compatible"?(s.model||s.provider.model||"选择模型"):s.model?readable(s.model):"Codex 默认")+'</span>'+(s.effort?'<small>'+h(depth[s.effort])+'</small>':"")+i("down",14)
}
