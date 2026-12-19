import {h,button} from "./views.js"
const format=n=>n===10080?"周":n===1440?"日":n&&n%1440===0?n/1440+" 天":n&&n%60===0?n/60+" 小时":n?n+" 分钟":"当前周期"
const pct=n=>n.toLocaleString("zh-CN",{maximumFractionDigits:1})+"%"
const date=t=>new Date(t).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})
export function quotaControl(anchor,api,show){
 let limits=[],checked=0,busy=false
 const details=()=>'<div id="quotaDetails">'+(limits.length?limits.map(w=>
   '<section><div class="row"><strong>'+format(w.minutes)+'额度</strong><b>剩余 '+pct(w.remaining)+'</b></div>'+
   '<meter min="0" max="100" value="'+w.remaining+'"></meter><small>'+(w.reset?"预计 "+h(date(w.reset*1000))+" 重置":"未提供重置时间")+'</small></section>').join(""):
   '<p>'+(busy?"正在读取 Codex 额度…":"Codex 未返回用量窗口。请检查登录或稍后刷新。")+'</p>')+
   '<div class="row"><small>'+(checked?"更新于 "+h(date(checked)):"按 Codex 账户返回的使用周期显示")+'</small>'+
   button("refreshQuota","refresh",busy?"刷新中":"刷新","bare",busy?"disabled":"")+'</div></div>'
 function draw(){
   const label=limits.map(w=>format(w.minutes)+" "+pct(w.remaining)).join(" · ")
   anchor.textContent=label?"剩余 "+label:busy?"额度读取中":"额度暂不可用"
   anchor.title="Codex 账户额度 · "+(label||"点击查看")
   const pane=document.querySelector("#modal[open] #quotaDetails")
   if(pane)pane.outerHTML=details()
 }
 async function refresh(force=false){
   if(busy||!force&&Date.now()-checked<60000)return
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
 return {open(){show("Codex 剩余额度",details());refresh()},refresh}
}
