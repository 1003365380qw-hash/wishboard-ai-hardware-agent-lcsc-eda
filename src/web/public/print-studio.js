import {printIntent} from "./product-intent.js"
import {assemblyId} from "./product-contract.js"
import {icon} from "./icons.js"

export function mountStudio(root,s,spec,download){
 const intent=printIntent(s.run,spec),info=root.nextElementSibling
 const loader=root.querySelector(".product-loader"),panel=root.querySelector(".print-panel")
 const bar=root.querySelector(".print-actions"),action=bar.querySelector("button")
 const status=info.querySelector(".summary-foot"),badge=info.querySelector(".badge"),list=info.querySelector("p")
 const key=[s.project,s.anchor,s.run,s.demo],input=document.getElementById("text")
 const current=()=>root.isConnected&&!disposed&&key.every((x,j)=>x===[s.project,s.anchor,s.run,s.demo][j])
 let worker,model,token,view,disposed=false,output,printing=false
 const picking=!s.demo&&!s.readOnly&&!intent.engineering
 const tip=root.querySelector(".product-tip")
 const all=info.querySelector("[data-edit-all]")
 function sync(){
   const ids=s.selection?.token===token?s.selection.ids:[]
   const extra=s.scopeApproval?.token===token?s.scopeApproval.ids:[]
   if(all)all.textContent=ids.length===model.parts.length?"取消全选":"编辑整机"
   for(const b of list.querySelectorAll("[data-piece]")){
     b.setAttribute("aria-pressed",String(ids.includes(b.dataset.piece)))
     if(extra.includes(b.dataset.piece))b.dataset.scopeExtra="true"
     else delete b.dataset.scopeExtra
   }
   root.dataset.scopeWarning=String(extra.length>0)
   view?.highlight(ids,extra)
   if(picking)tip.textContent=root.dataset.split==="true"?
     (ids.length?"已选 "+ids.length+" 件 · 在对话中描述修改":"点击零件可多选 · 再点取消"):"拖动旋转　滚轮缩放　分解后可选零件"
 }
 function pick(id){
   if(!picking||!current()||printing||document.querySelector(".topbar")?.inert)return
   if(root.dataset.split!=="true")view.control("explode")
   const ids=[...(s.selection?.ids||[])]
   if(ids.includes(id))ids.splice(ids.indexOf(id),1)
   else ids.push(id)
   s.selection=ids.length?{token,ids,names:ids.map(k=>model.parts.find(p=>p.id===k).name)}:null
   s.renderSelection()
 }
 const btn=(text,prop,value)=>{
   const b=document.createElement("button");b.type="button";b.dataset[prop]=value;b.textContent=text;return b
 }
 function error(text){
   if(!current())return
   output=null;action.disabled=true;panel.hidden=true
   status.firstElementChild.textContent=text
   loader.hidden=!!view;loader.textContent=text
   action.textContent="需修改设计"
   root.dataset.ready="false"
 }
 function ready(){
   const pending=[...model.plan.pending]
   if(s.run.brief.advice?.questions?.some(q=>/支架|旋[转轉]|[壳殼]|尺寸|外[观觀]|造型|[结結][构構]|配色/.test(q)))pending.push("请先回答结构问题")
   if(s.blocked||s.run.brief.conflicts?.length||s.run.brief.confirmations?.length)pending.push("待确认的需求")
   const p=model.parameters
   const summary=intent.kind==="ovoid"?"主体 Ø"+p.width+" × "+p.height+" mm":
     intent.kind==="station"?(intent.flat?"充电位平放 · ":"")+(intent.high?(intent.local.column?.segments===2?"两段立柱 ":"立柱 ")+p.post+" mm · ":"")+(intent.rotate?(intent.local.column?.axis==="base"?"底部旋转 ":"水平旋转 ")+p.sweep+"° · ":"")+"底座 "+p.width+" × "+p.depth+" mm":
     model.dimensions.join(" × ")+" mm"
   status.lastElementChild.textContent=(intent.high?(intent.local.column?.joint==="hinge"?"中间俯仰 ":"托架倾角 ")+p.angle+"° · ":"")+summary
   const audit=model.audit
   const auditText=audit?.complete?
     `已核对 ${audit.printableParts.length}/${audit.expectedParts.length} 件 · 每件独立封闭网格 · 可分件输出`:
     "3D 网格审计待完成"
   status.firstElementChild.textContent=pending.length?"尚未落实 · "+pending.join("、")+"。请在对话中调整":
      auditText+" · 外购件另配"+(model.external.length?" · "+model.external.join("、"):"")
   badge.textContent=model.parts.length+" 个可分离结构件"
   list.replaceChildren()
   for(const p of model.parts){
     if(list.childElementCount)list.append(document.createElement("em"))
     if(picking){
       const b=btn(p.name,"piece",p.id)
       b.onclick=()=>pick(p.id);b.title="选择或取消选择，可多选";list.append(b)
     }else{
       const t=document.createElement("span");t.textContent=p.name;list.append(t)
     }
   }
   list.title=model.external.length?"另配 · "+model.external.join("、"):""
   action.disabled=!!pending.length
   if(pending.length)action.textContent="待补齐结构"
   root.dataset.ready="true";root.dataset.parts=String(model.parts.length)
   loader.hidden=true
 }
 function showFiles(plan){
   panel.replaceChildren()
   const title=document.createElement("strong"),outside=document.createElement("p"),formats=document.createElement("div")
   title.textContent=model.parts.length+" 件已核对 · 毫米"
   formats.className="print-formats"
   for(const [fmt,label] of [["3mf","3MF"],["zip","分件 STL"],["glb","GLB"]])formats.append(btn(label,"format",fmt))
   const audit=model.audit
   outside.textContent=(audit?.printable?
     `已回读 ${audit.printableParts.length} 件独立封闭网格。`:
     "网格审计未完成，未生成打印件。")+
     (model.external.length?"另配（不打印） · "+model.external.join("、")+"。":"")+
     "打印文件仅含结构件。请先切片核对配合与支撑。"
   panel.append(title,formats,outside)
   if(!s.demo&&!s.readOnly&&s.printQuote)panel.append(btn("嘉立创 3D 打印询价","quote","print"))
   if(output.plates)panel.append(btn("分盘 3MF · "+plan.plates.length+" 盘 · "+plan.bed.join(" × ")+" mm","format","plates"))
   else panel.append("以下零件超出假设平台，未分盘 · "+plan.oversize.map(p=>p.name).join("、"))
   action.innerHTML=icon("export",16)+" 下载打印文件"
   action.disabled=false;action.dataset.print="files";panel.hidden=false
   status.firstElementChild.textContent="已按确认的装配回读打印文件 · 外购件另配"
 }
 async function message({data}){
   if(!current())return
   try{
     if(data.error)throw Error(data.error)
     if(data.output){
       if(!printing||await assemblyId(model)!==token)throw Error("预览已变化，请重新确认")
       if(!current())return
       printing=false;output=data.output;showFiles(data.plan)
       worker.terminate()
       return
     }
     model=data.model;token=data.token
     const {buildScene}=await import("./product-scene.js")
     if(token!==await assemblyId(model))throw Error("装配与预览不同步")
     if(!current())return
     view=buildScene(root,{...spec,model,intent,onPick:pick,onSplit:on=>{
       if(!on&&s.selection){s.selection=null;s.renderSelection()}
       sync()
     }})
     ready()
     if(picking){
       s.syncSelected=sync
       if(all){
         all.hidden=false
         all.onclick=()=>{
           if(!current()||printing||document.querySelector(".topbar")?.inert)return
           const ids=model.parts.map(p=>p.id)
           s.selection=s.selection?.ids.length===ids.length?null:{token,ids,names:model.parts.map(p=>p.name),all:true}
           s.renderSelection()
           input.focus()
         }
       }
       if(s.selection&&s.selection.token!==token){s.selection=null;s.renderSelection()}
       if(s.explodeNext||s.selection)view.control("explode")
       s.explodeNext=false;sync()
     }
   }catch(e){error(e.message)}
 }
 function click(e){
   const b=e.target.closest("button")
   if(!b||!current()||document.querySelector(".topbar")?.inert)return
   if(b.dataset.quote==="print"&&output){
     panel.hidden=true
     s.printQuote({model,token,current,shell:!!intent.engineering})
     return
   }
   if(b===action&&output){panel.hidden=!panel.hidden;return}
   if(b===action&&model&&!printing&&!action.disabled){
     if(root.querySelector('[data-value="pitch"][aria-pressed="true"],[data-value="swivel"][aria-pressed="true"]')){
       view.control("full")
       status.firstElementChild.textContent="已停止演示，请核对当前装配姿态后再确认"
       return
     }
     if(input?.value.trim()||s.images?.length||s.loadingImages){input.focus();status.firstElementChild.textContent="有未发送的修改，请先发送或清空后再确认";return}
     if(s.selection){s.selection=null;s.renderSelection();status.firstElementChild.textContent="已取消高亮，请核对原色后再确认";return}
     printing=true;action.disabled=true;action.textContent="正在生成并回读…"
     worker.postMessage({action:"print",token})
   }else if(b.dataset.format&&output?.[b.dataset.format]){
     const f=b.dataset.format
     download("WishBoard-"+intent.kind+"-"+token.slice(0,8)+(f==="plates"?"-plates.zip":"."+f),output[f])
   }else if(!panel.contains(b))panel.hidden=true
 }
 function close(e){if(e.key==="Escape"||!root.contains(e.target)||e.target.tagName==="CANVAS")panel.hidden=true}
 root.addEventListener("click",click)
 document.addEventListener("pointerdown",close);document.addEventListener("keydown",close)
 try{
   worker=new Worker(new URL("./print-worker.js",import.meta.url),{type:"module"})
   worker.onmessage=message;worker.onerror=()=>error("结构计算中断，请重新打开预览")
   worker.postMessage({intent})
 }catch(e){error(e.message)}
 return {control:k=>view?.control(k),dispose(){
   if(s.syncSelected===sync)s.syncSelected=null
   if(all)all.onclick=null
   disposed=true;worker?.terminate();view?.dispose()
   document.removeEventListener("pointerdown",close);document.removeEventListener("keydown",close)
   root.removeEventListener("click",click)
 }}
}
