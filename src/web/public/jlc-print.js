import {partBounds} from "./print-plates.js"
import {h} from "./views.js"

export async function openPrintQuote({api,show,modal,context,model,token,current}){
 show("嘉立创 3D 打印询价",'<div class="jlc-review" aria-live="polite">正在获取材料和颜色…</div>')
 const root=modal.querySelector(".jlc-review")
 const valid=()=>current()&&root.isConnected&&modal.open
 try{
   const {materials}=await api("jlc-materials",{})
   if(!valid())return
   root.innerHTML='<form><fieldset><legend>打印件 · 毫米</legend><div class="jlc-parts">'+model.parts.map((p,i)=>
     '<label><input type="checkbox" name="piece" checked value="'+i+'">'+h(p.name)+'<small>'+partBounds(p).map(n=>+n.toFixed(2)).join(" × ")+'</small></label>'
   ).join("")+'</div><div class="jlc-options"><label>材料<select name="material"></select></label>'+
     '<label>颜色<select name="color"></select></label><label>每件数量<input name="sets" type="number" min="1" max="1000" required value="1"></label></div>'+
     '<p>只上传勾选的 STL 至嘉立创核对尺寸和交期。按原色、无附加工艺询价，不含外购件，不会下单。</p>'+
     '<div class="end"><button type="submit" class="primary">上传并询价</button></div></fieldset></form>'+
     '<div role="status"></div>'
   const form=root.querySelector("form"),fields=form.elements,info=root.querySelector('[role="status"]')
   const material=fields.namedItem("material"),color=fields.namedItem("color"),sets=fields.namedItem("sets")
   for(const [i,m] of materials.entries())material.add(new Option(m.type+" · "+m.name,String(i)))
   function colors(){
     const m=materials[material.selectedIndex]
     color.replaceChildren(...m.colors.map(c=>new Option(c.name,c.id)))
   }
   colors()
   material.onchange=colors
   form.oninput=()=>info.replaceChildren()
   form.onsubmit=async e=>{
     e.preventDefault()
     const group=form.querySelector("fieldset")
     if(!valid()||group.disabled)return
     const parts=[...form.querySelectorAll("input[name=piece]:checked")].map(b=>model.parts[Number(b.value)])
     if(!parts.length){info.textContent="请至少选择一个打印件";return}
     const ids=parts.map(p=>p.id),count=sets.valueAsNumber
     const names=new Map(parts.map(p=>[p.id,p.name]))
     const m=materials[material.selectedIndex]
     group.disabled=true
     info.textContent="正在回读 "+ids.length+" 件 STL，并向嘉立创查询解析结果、尺寸和价格…"
     try{
       const r=await api("jlc-print",{...context,token,ids,count,material:m.id,color:color.value,confirmUpload:true})
       if(!valid())return
       info.innerHTML='<h3>尺寸通过 · '+ids.length+' 件 × '+count+' 套</h3>'+r.options.map(o=>
         '<details><summary><strong>'+h(o.name)+'</strong> <b>¥'+h(o.price)+'</b></summary>'+
         '<small>预计发货 '+h(o.expected||"待确认")+'</small>'+o.lines.map(l=>
           '<div class="row"><span>'+h(names.get(l.id))+'</span><span>¥'+h(l.unit)+' / 件</span></div>').join("")+
         '</details>').join("")+r.warnings.map(w=>'<p>'+h(w)+'</p>').join("")+
         '<small>平台报价 · '+h(new Date(r.checkedAt).toLocaleString("zh-CN"))+' · 运费及最终费用以平台为准。尺寸通过仍需试装。</small>'
       info.scrollIntoView({block:"nearest"})
     }catch(err){if(valid())info.textContent=err.message}
     finally{group.disabled=false}
   }
 }catch(err){if(valid())root.textContent=err.message}
}
