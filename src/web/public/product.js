import {button,h,square} from "./views.js"
import {icon as i} from "./icons.js"
import {chargingIntent} from "./product-intent.js"
import {mountStudio} from "./print-studio.js"
import {classifyProduct,productSource} from "./product-profile.js"

export function productSpec(run,flow){
 const f=run.state.fields,p=run.brief.plan
 const source=productSource(run)
 const generic=/^(?:智能硬件原型|硬件样机|新产品)$/i.test(String(f.product||""))
 const name=String(generic?(run.state.project||p?.title||f.function):f.product||p?.title||f.function||run.state.project||"硬件样机")
 const text=source+" "+name
 const detected=classifyProduct(run)
 const genericPlan=!!p?.modules?.length&&p.modules.every(m=>["mcu","power","display","led"].includes(m.key))
 const inferred={
  cup:["probe","display","timer"],sensor:["hall","buzzer","led"],clock:["display","clock","button"],
  light:["hall","led","light"],plant:["soil","drive","level","led"],feeder:["ir","motor","scale","display"]
 }[detected]??["mcu","power","display","led"]
 const has=key=>genericPlan?inferred.includes(key):!!p?.modules?.some(m=>m.key===key)
 const shell=flow?.shell?.tray&&flow?.shell?.lid?flow.shell:null
 const dimensions=shell?.metrics?.sizeMm
 const form=[text,f.enclosure,f.features].join(" ")
 const controls=String(f.controls||form)
 const wired=/[线線]控|有[线線]|外接按[鍵键]/.test(controls)&&!/(?:不要|[无無]需|取消|不[用含])(?:有[线線]|[线線]控)/.test(controls)
 const oval=/跳[蛋彈弹]|[震振][动動]蛋|[卵蛋][形型]|[椭橢][圆圓]球|[鸽鴿]子蛋/.test(form)||has("motor")&&/(?:[雞鸡]蛋|[椭橢][圆圓]形)/.test(form)
 const dock=chargingIntent(f)
 const kind=dock.enabled?"station":shell?"engineering":oval?"ovoid":detected!=="case"?detected:has("hid")?"pad":p?.shape==="disc"?"disc":"case"
 const size=String(f.boardMm||"").split("x").map(Number)
 const aspect=size[0]&&size[1]?Math.min(3.8,Math.max(.65,size[0]/size[1])):({square:1,long:2.5,wide:1.7}[p?.shape]||1.74)
 const oxygen=/溶[解]?氧|溶解[态態]氧/.test(text+f.features)
 const screen=/OLED|LCD|屏幕|显示|顯示|数码管|數碼管/i.test(text)||has("display")&&["cup","clock","feeder"].includes(kind)
 const probe=has("probe")||/水温|水溫/.test(text)
 const keys=has("button")||/按键|按鍵/.test(f.features)
 const parts={
  station:["底座",dock.phone&&"手机充电位",dock.watch&&"手表充电位",dock.buds&&"耳机充电位",dock.outlet&&"有线输出口",dock.tablet&&"平板支架",dock.time&&"时钟面板"].filter(Boolean),
  ovoid:["卵形包胶外壳",...(has("motor")?["偏心电机"]:[]),...(has("battery")?["电池"]:[]),...(wired?["引线护套","线控按键"]:[]),...(has("wireless")?["无线控制"]:[])],
  feeder:["储料仓",has("scale")?"称重出料机构":"定量出料口",...(screen?["显示面板"]:[]),...(keys?["机身按键"]:[]),...(probe?["水温探头"]:[]),...(oxygen?["溶氧探头"]:[])],
  engineering:["盖板","电路板","底座"],cup:["保温杯身",screen?"数显杯盖":"密封盖"],
  plant:["控制器","水泵接口","土壤探针"],clock:[screen?"显示面板":"状态光带","控制旋钮","底座"],
  scale:["秤盘","读数面板","称重底座"],light:["导光罩","固定支架","状态灯窗"],sensor:["磁簧感应仓","报警蜂鸣器","状态灯窗"],pad:["控制按键","外壳"],
  disc:["圆形外壳","指示环"],case:["上下盖",screen?"显示面板":"指示灯",...(has("button")?["控制键"]:[]),"接口"]
 }[kind]
 return {name,kind,aspect,parts,shell,layout:flow?.layout,dimensions,screen,probe,oxygen,keys,
   wired,motor:has("motor"),battery:has("battery"),levels:Math.min(10,Number(form.match(/(\d+)\s*[檔档]/)?.[1])||0),
   shape:p?.shape,air:!p||has("humidity"),rgb:has("led")||/三色/.test(text+f.outputs),
   width:size[0],height:size[1],points:Number(f.points||1)}
}

export function productPage(s,flow){
 const spec=productSpec(s.run,flow)
 const hinge=spec.kind==="station"&&s.run.partDesign?.profile===spec.kind&&s.run.partDesign.edits.column?.joint==="hinge"
 const act=(value,icon,label,content="",state="")=>button("orbit",icon,content,"bare",
   'data-value="'+value+'" aria-label="'+label+'" title="'+label+'" '+state)
 const note=spec.shell?"外壳取自本次 STL 网格 · 元件为示意":spec.kind==="ovoid"?"外观概念 · 尺寸、内部装配与防水性能待验证":"根据功能绘制 · 外形与装配待验证"+(spec.screen?" · 屏显为示例":"")
 return `<div id="productStage" class="product-stage">
   <canvas id="productCanvas" tabindex="0" aria-label="${h(spec.name)} 3D 预览，可拖动或使用方向键旋转"></canvas>
   <span class="product-loader" role="status">正在装配模型…</span>
   <div class="well print-actions"><button data-print="approve" disabled>${i("check",16)} 确认外观，生成打印件</button></div>
   <div class="print-panel" hidden></div>
   <div class="well product-modes">${act("full","cube","整机","整机",'aria-pressed="true"')}${act("explode","layers","分解","分解",'aria-pressed="false"')}${chargingIntent(s.run.state.fields).rotate?act("swivel","rotate","演示支架行程","转动",'aria-pressed="false"'):""}${hinge?act("pitch","","演示中间俯仰 55°–82°","俯仰",'aria-pressed="false"'):""}</div>
   <div class="well product-corner">${act("spin","rotate","自动旋转","自动旋转",'aria-pressed="false"')}${square("expand",document.getElementById("workspace").classList.contains("expanded")?"shrink":"expand","展开或收起画布")}</div>
   <div class="product-tip">${i("rotate",15)} 拖动旋转　滚轮缩放</div>
   <div class="well product-zoom">${act("front","","正面","正面")}${act("side","","侧面","侧面")}<em></em>${act("minus","minus","缩小")}${act("reset","","重置视角","100%")}${act("plus","plus","放大")}${act("home","fit","适应画布")}</div>
 </div>
 <section class="overview product-info"><div class="row"><h2>${h(spec.name)} <span class="badge">${spec.shell?"试装样壳":"外观概念"}</span></h2>
 <div><button type="button" data-edit-all hidden class="plain-link">编辑整机</button>
 ${button("spec","file","需求清单","plain-link")}</div></div>
 <p>${spec.parts.map(h).join("<em></em>")}</p>
 <div class="summary-foot"><span>${h(note)}</span><b>${spec.shell?h(spec.dimensions.join(" × "))+" mm":spec.width&&spec.height?"板框 "+h(spec.width)+" × "+h(spec.height)+" mm":"比例示意"}</b></div></section>`
}

export function mountProduct(root,s,flow,download){
 return mountStudio(root,s,productSpec(s.run,flow),download)
}
