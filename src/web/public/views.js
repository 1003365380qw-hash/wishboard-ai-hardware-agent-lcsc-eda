import {icon as i} from "./icons.js"
import {boardSvg} from "./board.js"
import {population,populationSvg} from "./populated.js"
import {conceptSvg} from "./concept.js"
import {classifyProduct,profileModules} from "./product-profile.js"

export const labels={product:"应用场景",function:"核心功能",mcu:"主控",sensor:"传感器",points:"测点数量",bus:"传感器总线",outputs:"数据输出",excludeOutputs:"排除的输出",features:"附加要求",power:"供电方式",voltageV:"输入电压",boardMm:"板框尺寸",layers:"PCB 层数",holes:"安装孔",mounting:"孔位与安装",batch:"首批数量",budgetCny:"单板器件预算",productBudgetCny:"单台整机成本上限",controls:"控制方式",enclosure:"外壳",connector:"接口位置",indicator:"指示灯位置",traces:"指定走线",rhErrorPct:"湿度误差上限",minFlashKB:"最低 Flash",requireParts:"指定料号",excludeParts:"排除的料件"}
export const strategies={cost:"成本优先",accuracy:"精度优先",memory:"存储优先"}
export const sources={snapshot:"本地快照",lcsc:"商城授权查询",public:"公开商品页",review:"采购复核表",quote:"导入报价"}
export const demos={atelier:"刺绣工坊丝线柜",archive:"文物运输箱",dual:"干燥盒温湿度监测板",single:"单测点温湿度采集板",auto:"温湿度传感器选型"}
export const tabs=[["preview","cube","方案预览"],["spec","file","需求清单"],["bom","list","物料清单"],["cost","bars","成本分析"]]
const units={points:" 个",voltageV:" V",boardMm:" mm",layers:" 层",holes:" 个",batch:" 块",budgetCny:" 元 / 板",productBudgetCny:" 元 / 台",rhErrorPct:" %RH",minFlashKB:" KB"}
export const h=x=>String(x??"").replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[t]))
export const qty=n=>n==null?"—":n.toLocaleString("zh-CN")
export const fmt=(k,v)=>v==null?"沿用原设计":h(k==="boardMm"?String(v).replace("x"," × "):v)+(units[k]||"")
export const list=items=>items?.length?'<ul>'+items.map(t=>'<li>'+h(t)+'</li>').join("")+'</ul>':""
export function money(value,div=1,precision=2) {
 if(value==null)return "—"
 const base=BigInt(div)*10n**BigInt(6-precision)
 const scaled=(BigInt(Math.abs(value))+base/2n)/base
 const scale=10n**BigInt(precision)
 return (value<0?"−":"")+"¥"+qty(scaled/scale)+"."+String(scaled%scale).padStart(precision,"0")
}
export const opt=s=>s.result?.report.options[s.option]
const planTitle=s=>{
 const title=String(s.run?.brief?.plan?.title||"")
 return /^(?:智能硬件原型|硬件样机|新产品)$/.test(title)?String(s.run?.state?.project||title):title
}
// Module rows are addressed by an array index in the concept view, while
// saved discovery results may be addressed by their stable functional key or
// part number. Keep the lookup in one place so the candidate dialog cannot
// silently do nothing when a saved result is present.
export function moduleFor(rows,value){
 if(!Array.isArray(rows)||!rows.length)return undefined
 const raw=String(value??"")
 if(/^\d+$/.test(raw)){
  const row=rows[Number(raw)]
  if(row)return row
 }
 return rows.find(row=>row&&[row.key,row.code,row.mpn,row.label].some(v=>String(v??"")===raw))
}
export const codeName=(c,code)=>c.rows.find(r=>r.part.code===code).part.mpn
export const version=v=>"V"+v
export const button=(act,ico,label,cls="",attrs="")=>`<button type="button" class="${cls}" data-act="${act}" ${attrs}>${ico?i(ico,16):""}${label}</button>`
export const square=(act,ico,title)=>`<button type="button" data-act="${act}" class="square bare" title="${title}" aria-label="${title}">${i(ico)}</button>`
const tag=label=>'<span class="badge">'+h(label)+'</span>'
const assistant=content=>`<div class="answer"><h3><img src="/mark.svg" width="24" alt="">WishBoard</h3>${content}</div>`
const user=text=>'<div class="request">'+h(text)+'</div>'
export function transcript(chat){
 return chat.map(t=>{
   if(t.version)return '<div class="design-mark">'+i("branch",15)+'<b>V'+h(t.version)+'</b> 已生成方案 · '+h(t.reply)+'</div>'
   const q=t.questions||[]
   const questions=q.length>1?'<ol class="questions">'+q.slice(0,5).map(t=>'<li>'+h(t)+'</li>').join("")+'</ol>':
     q.length?'<p class="next-q">'+h(q[0])+'</p>':""
   const refs=(t.images||[]).map(url=>'<button type="button" data-act="reference" data-value="'+h(url)+'"><img loading="lazy" src="'+h(url)+'" alt="参考图"></button>').join("")
   const targets=t.targets?.length?'<small>仅修改 · '+t.targets.map(h).join("、")+'</small>':""
   return '<div class="request">'+(refs?'<div class="chat-images">'+refs+'</div>':"")+targets+h(t.user)+'</div>'+assistant('<p>'+h(t.reply)+'</p>'+questions)
 }).join("")
}
const hint=(t,icon="alert")=>'<div class="hint">'+i(icon,16)+'<div>'+t+'</div></div>'
const inStock=r=>r.offer.stock==null?({sufficient:"充足 · 数量待核",in_stock:"有货 · 数量待核"}[r.offer.stockStatus]||"数量待核"):r.stock==="short"?"缺 "+qty(r.buy-r.offer.stock)+" 件":qty(r.offer.stock)+" 件"
const field=(k,value,icon,lock)=>`<div class="fact">${i(icon,16)}<span>${k}</span><strong>${value}</strong>${lock?i("lock",13):""}</div>`
function specSummary(s) {
 const {fields:f,locks}=s.run.state,c=opt(s)
 const parts=[]
 if(c||f.mcu)parts.push(field("主控芯片",h(c?codeName(c,c.mcu):f.mcu),"chip",locks.includes("mcu")))
 if(c||f.sensor)parts.push(field("传感器",h(f.sensor||codeName(c,c.sensor).split("-")[0])+(f.points?" × "+f.points:""),"thermo",locks.includes("sensor")))
 if(f.power)parts.push(field("供电方式",h(f.power)+" "+(f.voltageV?fmt("voltageV",f.voltageV):""),"plug",locks.includes("power")))
 if(f.boardMm)parts.push(field("板框尺寸",fmt("boardMm",f.boardMm),"size",locks.includes("boardMm")))
 if(f.layers)parts.push(field("PCB 层数",fmt("layers",f.layers),"layers",locks.includes("layers")))
 return parts.length?`<div class="facts">${parts.join("")}</div>`:""
}
export function feed(s) {
 const {run,blocked,demo}=s
 if(!run)return ""
 const {brief:b,state:{fields:f}}=run,c=opt(s)
 let text=b.text
 if(demo==="dual"&&b.revision===3) text="我想做一块干燥盒温湿度监测板，用 Type-C 供电，两个测点，串口输出。先做 100 块，每块元件预算 50 元以内。"
 const complete=b.status==="ready_for_review"
 let content=""
 if(c) {
  const n=s.result.report.options.length
  content=`<p>已筛选出 <b>${n} 套方案</b>，${c.issues.length?"当前方案有待核对项。":"当前按"+strategies[s.strategy]+"配置。"}</p>${specSummary(s)}`
  if(f.points===2)content+='<p>建议共用 I²C，地址设为 <code>0x44</code> 和 <code>0x45</code>。</p>'
  if(c.totalMicros!==null) content+=`<p>每板元件估算 <b class="green">${money(c.totalMicros,s.result.report.batch)}</b>，${c.marginMicros>=0?"在预算内。":"超出预算，请调整方案。"}</p>`
  else content+=`<p>还有 ${c.missing.length} 种物料需要核价，补齐价格后可计算总成本。</p>`
  content+=button("compare","compare","对比方案 "+i("right",14),"plain-link")
 }else if(b.plan){
  const p=b.plan
  const first=b.advice?p.todo:p.todo.length?p.todo.slice(0,2):b.questions.slice(0,1)
  content=`<p class="plan-title">${h(planTitle(s))} · 初步构想</p><p>${h(p.summary)}</p>
    ${first.length?'<p class="next-q">'+h(first[0])+'</p>':""}
    ${(first[1]?'<p>'+h(first[1])+'</p>':"")+button("spec","file","查看需求与待确认项","plain-link")}
    ${b.restored?'<p class="muted">已隔离示例板的旧参数，原始版本仍保存在本机。</p>':""}`
 }else{
  content=complete?"<p>需求已整理完成，可在右侧逐项复核。</p>":"<p>已经记下你的想法。请再补充以下信息，可以一次回答多项。</p>"+list(b.questions)
  content+=list(b.suggestions)
  if(s.problem)content+=hint(h(s.problem))
 }
 if(b.advice&&!b.plan&&!s.chat?.length){
   const question=b.advice.question&&!c?'<p class="next-q">'+h(b.advice.question)+'</p>':""
   content='<p>'+h(b.advice.summary)+'</p>'+question+(c?content:button("spec","file","查看需求与待确认项","plain-link")+list(b.suggestions)+(s.problem?hint(h(s.problem)):""))
 }
 const updated=!demo&&!b.restored&&!b.advice&&b.revision>1?'<p class="edits">'+b.changes.map(t=>h(labels[t.key])+"　"+(t.before!=null?fmt(t.key,t.before)+" → ":"")+fmt(t.key,t.after)).join("<br>")+'</p>':""
 let result=user(text)+assistant(updated+content)
 if(s.chat?.length){
   result=transcript(s.chat)
   if(c&&!s.draft&&s.chat.at(-1).version) result+=assistant(content)
   else if(b.plan&&!s.draft&&s.chat.at(-1).version)result+=s.moduleFlow?.result?
     (s.moduleFlow.result.info.graph?'<p>已按本版网表生成原理图。仿真页列出计算结果和待验工况，PCB 页可查看试布线或缺少的条件。</p>':
       s.moduleFlow.result.study?'<p>原理图草稿已保存。右侧可以调节等效仿真参数，在互连试验板上逐条核对网络。成品板还需要确认实际引脚和封装。</p>':
       '<p>原理图草稿已保存到本版。右侧可以回放绘制过程、查看检查记录或下载原理图包。</p>'):
     (b.design?'<p>已整理 '+b.design.blocks.length+' 个功能块和 '+b.design.nets.length+' 组网络。可在右侧点选端口，查看同一网络的连接。</p>':
       '<p>已整理 '+b.plan.modules.length+' 个候选模块。可在右侧查看结构和成品外观。</p>')
   const reply=b.confirmations?.length===1&&b.confirmations[0].reply
   if(s.draft)result+='<div class="conversation-links">'+
     (reply?button("acceptMeaning","check","是的，按这个","plain-link")+button("quick","edit","修改","plain-link",'data-value="'+h(reply)+'"'):"")+
     button("spec","file","查看需求","plain-link")+
     (s.chat.at(-1)?.questions?.length>1?button("batch","edit","一起回答","plain-link"):"")+'</div>'
 }
 return result+(blocked?user(blocked.text)+assistant('<p><b>本次修改未保存</b></p>'+list(blocked.conflicts)+list(blocked.suggestions)+button("retry","edit","修改后重试","plain-link")):"")
}

function suggestions(f){
 if(!/温度|湿度|温湿度|溫度|濕度|溫濕度/.test(f.function||""))return ""
 const numeric=(k,label,placeholder,unit)=>`<label>${label}（${unit}）<input name="${k}" type="number" min="1" max="99999" value="${placeholder}" required></label>`
 const choice=(k,label,names)=>`<label>${label}<select name="${k}">${names.map(n=>'<option>'+n+'</option>').join("")}</select></label>`
 const fields=[
  !f.points&&choice("points","测点数量",["1 个测点","2 个测点"]),
  !f.outputs&&choice("outputs","数据输出",["串口输出","指示灯提示","无需输出"]),
  !f.power&&choice("power","供电方式",["Type-C 5V 供电"]),
  f.power&&!f.voltageV&&numeric("voltage","输入电压",5,"V"),
  !f.layers&&choice("layers","PCB 层数",["双层板"]),
  !f.boardMm&&numeric("w","板框长度",60,"mm"),
  !f.boardMm&&numeric("h","板框宽度",35,"mm"),
  f.holes==null&&choice("holes","固定方式",["无安装孔","2 个安装孔","4 个安装孔"]),
  !f.bus&&choice("bus","传感器总线",["I2C1"]),
  !f.budgetCny&&numeric("budget","单板元件预算",50,"元")
 ].filter(Boolean)
 if(!fields.length)return ""
 return `<div class="suggestions"><h3>补充设计参数</h3><p class="muted">这些是建议值。核对后填入对话框，也可以在左侧直接回答。</p>
 <form id="suggest"><div class="settings-grid">${fields.join("")}</div>
 <div class="end"><button class="primary">${i("edit",16)} 填入对话框</button></div></form></div>`
}
export function spec(s) {
 if(!s.run)return ""
 const {state:{fields,locks,sources:origins},brief:b}=s.run
 const groups=[["使用场景",["product","function","controls","points","outputs","excludeOutputs","features"]],["器件与电源",["sensor","mcu","bus","power","voltageV","rhErrorPct","minFlashKB","requireParts","excludeParts"]],["结构与约束",["boardMm","layers","holes","mounting","enclosure","connector","indicator","traces"]],["批量与预算",["batch","budgetCny","productBudgetCny"]]]
 const sections=groups.map(([title,keys])=>{
  const rows=keys.filter(k=>fields[k]!=null||locks.includes(k)).map(k=>`<tr><td>${labels[k]}</td><td><strong>${fmt(k,fields[k])}</strong> ${locks.includes(k)?i("lock",13):""}</td><td title="${h(origins[k]?.evidence)}">${h(origins[k]?.evidence)||"保留原约束"}</td></tr>`).join("")
  return rows?`<h3>${title}</h3><table class="fields"><tbody>${rows}</tbody></table>`:""
 }).join("")
 const form=!b.plan&&b.questions.length&&(s.demo||s.head===b.revision)?suggestions(fields):""
 return `<div class="scrollpage"><div class="row"><h2>需求清单 ${tag(s.draft?"草稿":version(b.revision))}</h2>${locks.length?button("locks","lock","管理约束","",s.readOnly?"disabled":""):""}</div>
 ${form||(b.questions.length?hint("还需要补充"+list(b.questions)):"")}${s.problem?hint(h(s.problem)):""}
   ${b.advice?.decisions?.length?"<h3>已确认的设计要求</h3>"+list(b.advice.decisions):""}
   ${sections}
 ${b.addresses?.ok?'<h3>静态地址规划</h3>'+b.addresses.assignments.map(a=>'<p><code>'+h(a.id)+'　'+h(a.bus)+'　0x'+a.address.toString(16)+'　ADDR '+h(a.addrPin)+'</code></p>').join("")+'<p class="muted">'+h(b.addresses.message)+'</p>':""}
 <h3>本次输入</h3><p>${h(b.text)}</p></div>`
}
export function empty(title,info,act,label) {
 return `<div class="empty">${i("board",40)}<h2>${title}</h2><p>${h(info)}</p>${button(act,"arrow",label)}</div>`
}
const metric=(label,value,style="")=>`<div class="metric ${style}"><span>${label}</span><strong>${value}</strong></div>`
const stats=(c,r)=>`<div class="metrics">
 ${metric("单板元件估算",c.totalMicros===null?"待核价":money(c.totalMicros,r.batch),"feature")}
 ${metric("整批估算 · "+qty(r.batch)+" 块",money(c.totalMicros))}
 ${metric("物料种类",c.rows.length+' <small>种</small>')}
 ${metric("单板预算余量",money(c.marginMicros,r.batch),c.marginMicros<0?"warn":"")}
</div>`
export function preview(s,flow) {
 const {option}=s, c=opt(s),r=s.result?.report,f=s.run.state.fields,p=s.run.brief.plan
 const view=s.view==="top"?s.view:"iso"
 const [width,height]=String(f.boardMm).split("x").map(Number)
 const assembly=population(s,flow)
 const note=assembly?assembly.parts.length+" 个位号 · "+(assembly.placed?"实际布局 · 封装外形示意":flow?.plan?"原理图分区示意 · 未绑定封装":"预计分区 · 未绑定封装"):p?"功能示意 · 器件待验证":"布局示意，非实际 PCB"
 const board=assembly?populationSvg(assembly,view,s.labels):p?conceptSvg(f,p,view,s.labels,s.run):boardSvg({choice:c,points:f.points,width,height,holes:f.holes,view})
 return `<div class="canvas ${view==="top"?"top-view":""}" id="canvas">
   <div class="boardwrap" id="boardwrap">${board}</div>
   <div class="modes well">
     ${button("iso","cube","立体","bare",'aria-pressed="'+(view==="iso")+'"')}
     ${button("top","layers","俯视","bare",'aria-pressed="'+(view==="top")+'"')}
   </div>
    <div class="corner well">${square("labels","tags","显示或隐藏器件标注")}${square("expand","expand","展开或收起画布")}</div>
   <div class="callouts" id="callouts"></div>
   <div class="canvas-note"><svg width="41" height="38" viewBox="0 0 44 40" aria-hidden="true"><path d="M16 26V5" stroke="#4783ca" stroke-width="1.6"/><path d="M16 26 3 34" stroke="#bc594d" stroke-width="1.6"/><path d="M16 26 38 31" stroke="#159776" stroke-width="1.6"/><circle cx="16" cy="26" r="2.5" fill="#627773"/><circle cx="16" cy="5" r="2.5" fill="#4783ca"/><circle cx="3" cy="34" r="2.5" fill="#bc594d"/><circle cx="38" cy="31" r="2.5" fill="#159776"/></svg>
      <span>${f.boardMm?fmt("boardMm",f.boardMm):"尺寸待定"}${f.layers?" · "+h(f.layers)+" 层板":""}<small>${note}</small></span>
   </div>
   <div class="zoom well">${square("minus","minus","缩小")}<button class="bare zoom-value" title="重置缩放" data-act="fit">${s.zoom}%</button>${square("plus","plus","放大")}<em></em>${square("rotate","rotate","旋转 90°")}${square("fit","fit","适应画布")}</div>
  </div>
  <section class="overview">
   ${p?`<div class="row"><h2>${h(planTitle(s))} ${tag("概念板")}</h2>${button("tab","list","候选器件","plain-link",'data-value="bom"')}</div>
    <div class="plan-chips">${(s.sourced?.rows||profileModules(classifyProduct(s.run),p.modules)).map((m,j)=>button("module","","<em>"+String(j+1).padStart(2,"0")+"</em>"+h(m.label),"",'data-value="'+j+'"')).join("")}</div>
    <div class="summary-foot"><span>${p.needsPurpose?"先确认主要功能，再细化板上模块":"候选模块待核对，暂不估算整板价格"}</span>${button("spec","arrow","需求清单","plain-link")}</div>`:`
   <div class="row"><div class="row current"><h2>方案概览</h2>${button("compare","","方案 "+String(option+1).padStart(2,"0")+" · "+strategies[s.strategy]+i("down",13),"bare plan-select")}</div>${button("cost","","查看成本明细"+i("arrow",15),"plain-link")}</div>
   ${stats(c,r)}
   <div class="summary-foot"><span>${i("history",14)}${sources[s.source]} · ${c.basis==="reference"?"展示价仅供估算":c.basis==="missing"?"缺价 "+c.missing.length+" 项":"按采购量核价"}${c.short.length?" · 缺货 "+c.short.length+" 项":c.unknown.length?" · 库存数量待核":""}</span>
    ${button("prices","refresh","更新报价","bare")}</div>`}
  </section>`
}
export function conceptParts(s) {
 const p=s.run.brief.plan,quoted=s.moduleQuote,comparing=s.tab==="cost"
 const smt=quoted?.channel==="smt"
 const plan=s.sourced,rows=plan?.rows??(s.run.brief.design?p.modules:profileModules(classifyProduct(s.run),p.modules)),verified=rows.filter(m=>m.device)
 const external=rows.filter(m=>m.source==="external").length
 const missing=rows.length-verified.length-external
 const discovery=!comparing?'<div class="source-panel"><div><strong>'+(plan?'板上封装已核对 '+verified.length+' / '+(rows.length-external)+' 项'+(external?' · 外购件 '+external+' 项':''):'按产品需求查找器件')+
   '</strong><small>'+(plan?h(plan.model||"当前模型")+' · '+h(new Date(plan.checkedAt).toLocaleString("zh-CN"))+' · 本轮检索 '+plan.terms+' 个关键词':
   '用当前模型检查遗漏功能，向商城发送器件关键词，再读回嘉立创引脚和焊盘。')+'</small></div><div class="row">'+
   (plan?button("saveSource","export","选型记录","bare"):"")+
   (plan?.rows.some(r=>r.retryable)?button("source","refresh","补选缺项","primary",'data-value="retry"'):"")+
   button("source","spark",plan?"重新选型":"智能选型",plan?"":"primary")+'</div></div>':""
 const count=new Set(verified.map(m=>m.code)).size
 const batch=s.run.state.fields.batch??1
 const priced=comparing?quoted?.rows.find(r=>r.batch===s.compareCount)??quoted:quoted
 const sample=s.run.state.fields.batch?"本批 "+qty(batch)+" 块":"默认试样 1 块"
 const detail=quoted&&comparing?'<table class="tier-sheet"><thead><tr><th>板数</th><th>已核价料号</th><th>已核价小计</th><th>候选件均摊 / 板</th><th>库存不足</th></tr></thead><tbody>'+
   quoted.rows.map(row=>'<tr '+(row.batch===priced.batch?'class="tier-on"':'')+'><td>'+button("tier","",qty(row.batch)+" 块","plain-link",'data-value="'+row.batch+'"')+
   '</td><td>'+row.priced+' / '+count+'</td><td>'+(row.priced?money(row.subtotal,1,4):"缺价")+'</td><td>'+(row.complete?money(row.subtotal,row.batch,4):"—")+'</td><td>'+row.short+' 项</td></tr>').join("")+
   '</tbody></table><h3>'+qty(priced.batch)+' 块采购明细</h3>':""
 const estimate=comparing&&!quoted?'<p class="hint">点击「商城询价」比较 1、5、10、50、100、500、1,000 块的采购价，切换数量不会修改方案。</p>':""
 const detailRow=(m,j)=>{
   if(plan&&!comparing&&s.gapsOnly&&missing&&m.source!=="gap")return ""
   const off=m.source==="external",q=off?null:priced?.items?.[m.code],d=m.device
   return '<tr><td>'+button("module","",h(m.label),"bare",'data-value="'+j+'"')+
    (plan?'<small>'+h(m.quantity)+' 件 / 台 · '+(off?"外购件":m.source==="catalog"?"库内候选":m.device?"商城匹配":"需复核")+'</small>':"")+
    '</td><td>'+(m.reason?button("module","",h(m.reason),"source-gap",'data-value="'+j+'"'):h(m.mpn||"待选型"))+'<small>'+h(m.code)+'</small></td><td>'+(off?'非焊接件<small>包装 · '+h(m.package)+'</small>':h(m.package||"—"))+
    (d?'<small>'+button("module","",d.pinout.length+' 脚 · '+d.padCount+' 焊盘 ↗',"plain-link",'data-value="'+j+'"')+'</small>':"")+
    '</td><td>'+(off?"单独采购":q?qty(q.buy)+(q.spare?'<small>需 '+qty(q.need)+' 件</small>':""):m.code?qty((priced?.batch??batch)*(m.quantity??1))+' 件待核':"—")+
    '</td><td>'+(q?.unit?'¥'+h(q.unit):q?"缺价":"—")+(q?.tierMin?'<small>'+qty(q.tierMin)+' 件起</small>':"")+
    (smt&&q?'<small>库存 '+qty(quoted.stocks[m.code])+(q.stock==="short"?" · 不足":"")+'</small>':"")+'</td></tr>'
 }
 return '<section class="scrollpage procurement"><div class="row"><h2>'+(comparing?"批量采购比价":"器件与封装")+' '+tag(h(planTitle(s)))+'</h2><div class="row">'+
   (comparing?button("tab","list","物料清单","",'data-value="bom"'):button("bulk","bars","批量比价","",count?"":"disabled"))+
   button("inquire","refresh",smt?"刷新 SMT":"SMT 查价","",'data-value="smt" '+(count?"":"disabled"))+
   button("inquire","refresh",quoted&&!smt?"刷新报价":"商城询价",comparing?"primary":"",count?"":"disabled")+'</div></div>'+
   discovery+list(plan?.notices)+
   (!comparing&&plan&&missing?'<div class="row"><strong>'+missing+' 项待核对</strong>'+button("gaps","list",s.gapsOnly?"查看全部":"只看缺项","plain-link",'aria-pressed="'+!!s.gapsOnly+'"')+'</div>':"")+
   '<p class="muted">'+sample+' · '+(plan?'候选清单按建议用量试算，未写入工程。':'嘉立创库已匹配 '+verified.length+' / '+rows.length+' 个模块，暂按 1 件 / 板。')+
   '同料号合并计算。'+(missing?'未匹配的 '+missing+' 项未计价。':'')+(external?'外购件单独核价。':'')+(plan&&!quoted?'报价需重新查询。':'')+'点击功能查看依据。</p>'+
   (s.drawing?.rtc&&!comparing?'<div class="row rtc-entry"><span><strong>独立计时子板</strong><small>3.3 V · I²C · 25.4 × 25.4 mm · 不含主控、显示和充电</small></span>'+
   button("rtc","board",s.rtcBoard?"查看子板":"生成子板并复验","")+'</div>':"")+
   (smt?'<p class="muted">嘉立创 SMT 贴片参考价 · 按净用量试算，未含贴装、损耗及运费。库存随时间变化。</p>':"")+
   estimate+detail+'<table class="bill"><thead><tr><th>功能</th><th>型号 / 立创编号</th><th>封装与引脚</th><th>采购量</th><th>'+(smt?"SMT 单价":"商城单价")+'</th></tr></thead><tbody>'+
   rows.map(detailRow).join("")+'</tbody></table>'+
   (priced?'<p>'+h(new Date(quoted.queriedAt).toLocaleString("zh-CN"))+' · '+(priced.priced?'已核价 '+priced.priced+' 项，小计 '+money(priced.subtotal,1,4):'本数量没有可用报价')+
   '。缺价不计入小计，不套用其他数量的价格。</p>'+list(quoted.warnings):"")+
   '<p class="hint">核库只确认料号、符号引脚和封装焊盘的对应关系。整板还需核对供电、外围、网络和布线。此处只询价，不下单。</p></section>'
}
export function sourceDetails(m){
 if(!m.keywords)return ""
 const notes=m.item?'<p>'+h(m.item.title)+'</p>'+list(Object.entries(m.item.specs).map(([k,v])=>k+" · "+v)):""
 return '<div class="source-info"><strong>'+h(m.reason||"匹配依据")+'</strong>'+
  (m.proof?.length?'<p>'+m.proof.map(h).join(" · ")+'</p>':"")+
  (m.review&&m.review!==m.reason?'<p>'+h(m.review)+'</p>':"")+
  (m.previous?.length?'<h3>此前未通过的原因</h3>'+list(m.previous.map(r=>r.keywords.join(" / ")+" · "+r.reason)):"")+
  '<p class="muted">检索词 '+(m.keywords.map(h).join(" / ")||"未提供")+' · 查到 '+(m.seen||0)+' 个可比较料号</p>'+notes+
  (!m.item&&m.related?.length?'<h3>检索到的相关商品 · 未采用</h3>'+list(m.related.map(r=>r.code+" · "+r.mpn+" · "+r.title)):"")+'</div>'
}
export function pinTable(m){
 if(m.source==="external")return '<p class="hint">嘉立创库标记为非焊接件。包装规格不计作板上封装，请单独核对采购单位与装配方式。</p>'
 const d=m.device
 if(!d)return '<p class="hint">尚无匹配的实际封装，保留为功能需求。</p>'
 return '<h3>嘉立创 EDA 库核对</h3><p>'+h(d.footprint)+' · '+d.pinout.length+' 个引脚 · '+d.padCount+' 个焊盘</p>'+
 '<table><thead><tr><th>引脚</th><th>库内名称</th><th>对应焊盘</th></tr></thead><tbody>'+
 d.pinout.map(t=>'<tr><td>'+h(t.number)+'</td><td>'+h(t.name)+'</td><td>'+h(t.number)+(t.pads>1?' × '+t.pads:'')+'</td></tr>').join("")+
 '</tbody></table><p class="muted">已核对库内引脚与焊盘。模块原理图中的端口编号不能当作芯片脚号。</p>'
}
export function bom(s) {
 const c=opt(s)
 return `<section class="scrollpage"><div class="row"><h2>物料清单 ${tag(c.rows.length+" 种")}</h2>${button("bill","export","导出 BOM")}</div>
 <div class="row tools"><label class="search">${i("search")}<input id="filter" placeholder="搜索型号、用途、位号或料号" aria-label="搜索物料"></label><a href="${s.result.files["report.html"]}" target="_blank" rel="noreferrer">批量比价 ${i("link",14)}</a>${button("prices","refresh","更新报价")}</div>
 <p class="muted">${qty(s.result.report.batch)} 块板 · 备料 ${s.sparePct}% · ${sources[s.source]}　点击物料查看规格及报价依据。</p>
 <table class="bill"><thead><tr><th>器件 / 型号</th><th>位号</th><th class="num">采购量</th><th class="num">单价</th><th class="num">小计</th><th>库存</th></tr></thead>
 <tbody>${c.rows.map(r=>`<tr data-search="${h([r.part.mpn,r.part.code,r.role,...r.refs].join(" "))}">
 <td><button data-act="part" class="bare" data-code="${h(r.part.code)}">${h(r.part.mpn)}</button><small>${h(r.role)} · ${h(r.part.code)}</small></td><td>${h(r.refs.join(", "))}</td><td class="num">${qty(r.buy)}</td>
 <td class="num">${r.unit===null?"待询":"¥"+h(r.unit)}</td><td class="num">${money(r.totalMicros)}</td><td class="${r.stock==="short"?"warn":""}">${inStock(r)}</td></tr>`).join("")}</tbody></table>
 <p id="noresults" hidden>未找到对应的物料。</p></section>`
}
export function partInfo(r) {
 const p=r.part
 const attrs=[["位号",r.refs.join(", ")],["立创编号",p.code],["品牌",p.brand],["封装",p.package],["实购量",r.buy+" 件"],["库存",inStock(r)],["起订 / 步长",r.offer.moq+" / "+r.offer.step+(r.offer.stepEstimated?"（估算）":"")],["本批单价",r.unit?"¥"+r.unit:"待核价"],...Object.entries(p.specs)]
 return `<p>${h(r.role)}</p><dl class="props">${attrs.map(([k,v])=>'<dt>'+h(k)+'</dt><dd>'+h(v)+'</dd>').join("")}</dl>
 ${list(r.offer.tiers.map(t=>t.min+(t.max===undefined?" 件起":t.min===t.max?" 件":"–"+t.max+" 件")+"　¥"+t.price))}
 <p class="muted">${h(r.source)} · ${h(r.at)}</p><div class="row">${[["商品详情",p.url,"item"],["规格书",p.datasheet,"atta"]].map(([k,url,domain])=>url?.startsWith("https://"+domain+".szlcsc.com/")?`<a href="${h(url)}" target="_blank" rel="noreferrer">${k} ${i("link",14)}</a>`:"").join("")}</div>`
}
export function cost(s) {
 const c=opt(s),r=s.result.report, d=c.delta
 const groups=[["传感器",c.sensor],["主控",c.mcu],["Type-C",c.usb],["其他元件",null]]
 const sums=groups.map(([label,code])=>{
  const rows=c.rows.filter(row=>code?row.part.code===code:!groups.some(g=>g[1]===row.part.code))
  return {label,amount:rows.reduce((a,t)=>a+(t.totalMicros??0),0),missing:rows.filter(t=>t.unit===null).length}
 })
 return `<section class="scrollpage"><div class="row"><h2>成本分析</h2>${button("prices","refresh","更新报价")}</div>
 ${stats(c,r)}<p class="muted">${h(c.title)} · ${sources[s.source]} · 备料 ${s.sparePct}% · ${c.basis==="reference"?"含展示价，实际采购需复核":"按实购量核价"}</p>
 ${c.issues.length?hint(list(c.issues)):""}
 ${c.totalMicros===null?`<p>已知采购小计 ${c.subtotalMicros?money(c.subtotalMicros):"—"}${c.unpricedCapMicros!=null?"，其余物料最多可用 "+money(c.unpricedCapMicros):""}。</p>`:""}
 <h3>整批已知成本构成</h3>
 ${sums.map(g=>`<div class="cost-line"><span>${g.label}</span><div><i style="width:${c.subtotalMicros?g.amount/c.subtotalMicros*100:0}%"></i></div><strong>${g.amount?money(g.amount):"—"}${g.missing?"（缺 "+g.missing+" 项）":""}</strong></div>`).join("")}
 ${d?`<h3>与 V${d.revision} 对比</h3><p>保持本批数量与报价，整批成本变化 ${d.changeMicros>0?"+":""}${money(d.changeMicros)}。</p>
 <table><thead><tr><th>器件</th><th>上版 → 本版</th><th class="num">整批差额</th></tr></thead><tbody>${d.lines.map(t=>'<tr><td>'+h(t.mpn)+'</td><td>'+qty(t.before)+' → '+qty(t.after)+'</td><td class="num">'+money(t.changeMicros,1,4)+'</td></tr>').join("")}</tbody></table>`:""}
 <h3>报价依据与限制</h3>${list(r.warnings)}
 <div class="row">${button("compare","compare","对比方案")}<a href="${s.result.files["report.html"]}" target="_blank" rel="noreferrer">查看完整报告和批量试算 ${i("link",14)}</a></div></section>`
}
