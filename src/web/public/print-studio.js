import {dimensionControls,printIntent} from "./product-intent.js"
import {printFiles,palettes} from "./print-export.js"
import {icon} from "./icons.js"

export function mountStudio(root,s,spec,download){
 const intent=printIntent(s.run,spec)
 const key="wishboard:cad:1:"+JSON.stringify([s.project,s.run.state.revision,intent])
 const loader=root.querySelector(".product-loader"),panel=root.querySelector(".print-panel")
 const info=root.nextElementSibling
 const status=info.querySelector(".summary-foot"),badge=info.querySelector(".badge")
 const original=[status.innerHTML,badge.textContent]
 let edits={},view,worker,timer,disposed=false,model,epoch=0,showParts=true
 let active=intent.enabled||s.openPrint,open=!!s.openPrint
 s.openPrint=false
 try{edits=JSON.parse(localStorage.getItem(key)||"{}")||{}}catch{}
 const resolved=k=>intent.fixed?intent.defaults[k]:edits[k]??intent.defaults[k]
 function showPanel(on){
   open=on;panel.hidden=!on
   root.classList.toggle("adjusting",open)
   root.querySelector("[data-print=edit]").setAttribute("aria-expanded",String(open))
 }
 const exportButtons=()=>panel.querySelectorAll("[data-format]")
 function form(){
   panel.innerHTML='<div class="row"><strong>结构与打印</strong><button type="button" data-print="close" aria-label="收起">'+icon("close",15)+'</button></div>'+
    '<div class="print-scroll"><div class="row print-swatches">'+
    Object.keys(palettes).map((color,i)=>'<button type="button" data-color="'+color+'" title="'+["珍珠白","石墨黑","雾粉","海蓝"][i]+'" style="background:'+palettes[color][0]+'" aria-pressed="'+(resolved("color")===color)+'" '+(intent.fixed?"disabled":"")+'></button>').join("")+
    '<label><input type="checkbox" data-extras '+(showParts?"checked":"")+'>展示配件</label></div>'+
    (intent.fixed?'<p>已锁定结构尺寸</p>':'')+
    Object.entries(dimensionControls(intent)).map(([k,[name,min,max,step]])=>
     '<label class="dim"><span>'+name+'</span><output>'+Number(resolved(k))+(k==="angle"?"°":" mm")+'</output>'+
     '<input type="range" data-param="'+k+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+Number(resolved(k))+'" '+(intent.fixed?'disabled':'')+'></label>').join("")+
    '<button type="button" data-print="reset" class="plain-link">恢复需求尺寸</button>'+
    '<p>未指定的尺寸采用试样值。请实测配件与接口后再切片，按打印机幅面分盘并检查支撑。</p></div>'+
    '<div class="print-save"><span role="status"></span><div>'+["3mf","zip","glb"].map((f,i)=>'<button type="button" data-format="'+f+'" disabled>'+["3MF","分件 STL","GLB"][i]+'</button>').join("")+'</div></div>'
   showPanel(open)
 }
 function state(text){
   panel.querySelector(".print-save span").textContent=text
   for(const b of exportButtons())b.disabled=!model
 }
 function error(text){
   model=null;root.dataset.ready="false"
   loader.hidden=false;loader.textContent=text;state(text)
   status.firstElementChild.textContent="本组参数未通过，暂停导出"
   status.lastElementChild.textContent=""
   if(active)showPanel(true)
 }
 async function display(ticket){
   try{
     const {buildScene}=await import("./product-scene.js")
     if(disposed||ticket!==epoch||!root.isConnected)return
     const previous=view?.camera()
     view?.dispose(false)
     view=buildScene(root,model?{...spec,model,intent,showParts}:spec,previous)
     root.querySelector("canvas").style.opacity="1"
     loader.hidden=true;root.dataset.ready="true"
     if(model){
       const text=model.parts.length+" 件 · 网格闭合 · 无实体干涉"
       state(text)
       status.firstElementChild.textContent=(intent.shapeKnown?"结构试样":"控制盒试样")+" · "+(showParts?"展示配件不打印 · ":"")+"装配与强度待实测"
       status.lastElementChild.textContent=model.dimensions.join(" × ")+" mm"
       badge.textContent=model.parts.length+" 个打印件"
       try{localStorage.setItem(key,JSON.stringify(edits))}catch{}
     }else{
       status.innerHTML=original[0];badge.textContent=original[1]
     }
   }catch(e){console.error(e);error("3D 视图加载失败，请检查硬件加速")}
 }
 function rebuild(delay=0){
   worker?.terminate();clearTimeout(timer)
   const ticket=++epoch
   model=null;root.dataset.ready="false"
   state("计算尺寸并检查实体…")
   loader.hidden=false;loader.textContent=active?"正在重建结构…":"正在装配模型…"
   if(!active)return display(ticket)
   if(view)root.querySelector("canvas").style.opacity=".35"
   status.firstElementChild.textContent="正在检查结构";status.lastElementChild.textContent=""
   timer=setTimeout(()=>{
     try{
       const w=worker=new Worker(new URL("./print-worker.js",import.meta.url),{type:"module"})
       w.onmessage=({data})=>{
        w.terminate()
        if(disposed||ticket!==epoch)return
        if(data.error)return error(data.error)
        model=data.model;display(ticket)
       }
       w.onerror=()=>{w.terminate();if(!disposed&&ticket===epoch)error("无法启动结构计算，请重新载入工作站")}
       w.postMessage({intent,edits})
     }catch(e){error(e.message)}
   },delay)
 }
 function click(e){
   const b=e.target.closest("button")
   if(!b)return
   const {print,color,format}=b.dataset
   if(print==="edit"){
     showPanel(!open)
     if(!active){active=true;rebuild()}
   }
   if(print==="close")showPanel(false)
   if(print==="concept"){active=false;showPanel(false);rebuild()}
   if(print==="reset"||color){
     edits=color?{...edits,color}:{}
     form();rebuild()
   }
   if(format&&model){
     try{download("WishBoard-"+intent.kind+"."+format,printFiles(model,format))}
     catch(e){error(e.message)}
   }
 }
 function input(e){
   const el=e.target,k=el.dataset.param
   if(k){
     edits[k]=el.valueAsNumber
     el.previousElementSibling.textContent=edits[k]+(k==="angle"?"°":" mm")
     rebuild(110)
   }
   if(el.hasAttribute("data-extras")){
     showParts=el.checked
     if(model)display(epoch)
   }
 }
 root.addEventListener("click",click);panel.addEventListener("input",input)
 form();rebuild()
 return {control:k=>view?.control(k),dispose(){
   disposed=true;worker?.terminate();clearTimeout(timer)
   root.removeEventListener("click",click);panel.removeEventListener("input",input)
   view?.dispose()
 }}
}
