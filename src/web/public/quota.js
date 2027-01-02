import {h,button} from "./views.js"
const format=n=>n===10080?"周":n===1440?"日":n&&n%1440===0?n/1440+" 天":n&&n%60===0?n/60+" 小时":n?n+" 分钟":"当前周期"
const pct=n=>n.toLocaleString("zh-CN",{maximumFractionDigits:1})+"%"
const date=t=>new Date(t).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})
// Each arc has its own 0–100 scale. A single account window uses the whole circle.
export function quotaRing(limits){
 const paths=limits.length===1?["M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18"]:
   ["M5.1 6.2a9 9 0 0 1 13.8 0","M3.12 10.5a9 9 0 1 0 17.76 0"]
 const arcs=paths.map((d,j)=>{
   const n=limits[j]?.remaining
   return '<path d="'+d+'" stroke="#d8dcdb"/>'+
     (n>0?'<path d="'+d+'" pathLength="100" stroke-dasharray="'+Math.min(n,100)+' 100"/>':"")
 }).join("")
 return '<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none">'+
   '<g stroke="currentColor" stroke-width="1.45" stroke-linecap="round">'+arcs+'</g>'+
   '<rect x="9" y="9" width="6" height="6" rx="1.35" fill="currentColor" opacity=".32" transform="rotate(45 12 12)"/></svg>'
}
export function quotaControl(anchor,api,show){
 let limits=[],checked=0,busy=false
 const details=()=>'<div id="quotaDetails">'+(limits.length?limits.map(w=>
   '<section><div class="row"><strong>'+format(w.minutes)+'额度</strong><b>剩余 '+pct(w.remaining)+'</b></div>'+
   '<meter min="0" max="100" value="'+w.remaining+'"></meter><small>'+(w.reset?"预计 "+h(date(w.reset*1000))+" 重置":"未提供重置时间")+'</small></section>').join(""):
   '<p>'+(busy?"正在读取 Codex 额度…":"Codex 未返回用量窗口。请检查登录或稍后刷新。")+'</p>')+
   '<div class="row"><small>'+(checked?"更新于 "+h(date(checked)):"按 Codex 账户返回的使用周期显示")+'</small>'+
   button("refreshQuota","refresh",busy?"刷新中":"刷新","bare",busy?"disabled":"")+'</div></div>'
 function draw(){
   const label=limits.map(w=>format(w.minutes)+"剩余 "+pct(w.remaining)).join("\n")
   anchor.innerHTML=quotaRing(limits)
   anchor.dataset.tip=label||(busy?"正在读取额度":"额度暂不可用")
   anchor.setAttribute("aria-label","Codex 剩余额度 · "+anchor.dataset.tip.replace("\n"," · "))
   const pane=document.querySelector("#modal[open] #quotaDetails")
   if(pane)pane.outerHTML=details()
 }
 async function refresh(force=false){
   if(anchor.hidden||busy||!force&&Date.now()-checked<60000)return
   busy=true;draw()
   try{
     const value=await api("quota"+(force?"?refresh=1":""))
     limits=value.windows
     checked=value.checkedAt
   }catch{limits=[];checked=0}
   finally{busy=false;draw()}
 }
 window.addEventListener("focus",()=>refresh())
 setInterval(()=>{if(!document.hidden)refresh()},180000)
 draw()
 return {open(){show("Codex 剩余额度",details());refresh()},refresh}
}
