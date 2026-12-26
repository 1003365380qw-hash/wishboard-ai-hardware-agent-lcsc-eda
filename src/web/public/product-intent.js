// Only use the merged fields of the current revision. Previous turns and
// model suggestions may describe a feature that the user explicitly removed.
function positive(text){
 return String(text||"").normalize("NFKC").replaceAll("綫","線").split(/[,，;；。！？\n]/)
   .filter(t=>!/(?:不需|不用|取消|去掉|移除|不要|不含|不[带帶]|[无無]需|不再|删掉|刪除)/.test(t)).join(" ")
}
export function chargingIntent(f){
 const t=[f.product,f.function,f.features,f.enclosure,f.connector,f.mounting,f.outputs,f.controls].map(positive).join(" ")
 const stand=/(?:平板|iPad).{0,34}(?:支架|[托底]座|立架|架子|[竖豎]放)|(?:架|托|支[撐撑]|放置|放).{0,18}(?:平板|iPad)/i.test(t)
 const pivot=/回[转轉]|旋[转轉]|[转轉][动動]|[转轉]向|[转轉]轴|[转轉]軸|\d+\s*(?:度|°)\s*[转轉]|[转轉]\s*\d+\s*(?:度|°)/.test(t)
 const tilt=/俯仰|前后翻|前後翻/.test(t)
 const rotate=stand&&pivot&&!tilt&&/左右|水平(?:方向|面)?(?:回|旋|[转轉])|[绕繞](?:垂直|[豎竖]直)轴/.test(t)
 const flat=/平躺|平放|平[鋪铺]|水平(?:放置|放|摆放|擺放)|嵌入(?:式)?平台|[卧臥]式|[齐齊]平/.test(t)
 const supportOnly=/(?:只|仅|僅|純|纯)(?:需|提供|用[於于])?(?:機械|机械)?支[撑撐]/.test(t)
 const dock=/充[电電](?:[底基台臺座站架盘盤墊垫]|全家|套装)|magsafe|charging (?:dock|stand|pad)|Qi2/i.test(t)||
  /[无無][线線]充|磁吸充|充[电電]器/.test(t)&&/手机|手機|iphone|watch|手[錶表]|airpods|耳[機机]|[发發]射/i.test(t)
 const enabled=dock||stand
 return {enabled,dock,tablet:stand,rotate,axisPending:stand&&pivot&&!rotate,flat,supportOnly,high:stand&&(rotate||/高支架|高立柱|高[位架]|升高/.test(t)),phone:dock&&/iphone|手机|手機|magsafe|qi2/i.test(t),
   watch:dock&&/watch|手[錶表]|腕[表錶]/i.test(t),buds:dock&&/airpods|耳[机機]|[耳充][仓倉]|[耳机機]盒/i.test(t),
   outlet:dock&&!/(?:ipad|平板).{0,10}(?:供[电電]|充[电電]|[输輸]出)/i.test(f.excludeOutputs||"")&&(/(?:iPad|平板).{0,18}(?:有[线線]|[输輸]出|供[电電])|(?:充[电電]口|有[线線]|[输輸]出).{0,20}(?:ipad|平板)|USB.{0,8}[输輸]出/i.test(t)),
   time:/[时時][间間]|[时時鬧闹][钟鐘]|clock|[计計][时時]|[显顯]示[时時]刻/i.test(t),
   date:/日期|[日月]历|日曆/.test(t),alarm:/[鬧闹][钟鐘]|鬧鈴|闹铃|alarm/i.test(t),night:/[调調]光|夜[间間]|[亮暗]度|[昏遮]暗/.test(t)}
}
const num=(s,re)=>{const m=s.match(re);return m?+m[1]:undefined}
// Prefer an explicit total to the number of buttons in an individual group.
function buttonCount(fields){
 for(const text of [fields.controls,fields.features,fields.function].map(positive)){
   const numbers=[...text.matchAll(/(共|合[計计]|[總总][計计]|[各每])?\s*(\d+|十二|十一|[一二两兩三四五六七八九十])\s*(?:[個个顆颗枚只]\s*)?(?:[實实][體体]|物理|机械|機械)?\s*(按[鍵键]|按[鈕钮]|[鍵键](?![盤盘]))/g)]
   const total=numbers.find(m=>m[1]&&!/[各每]/.test(m[1]))
   const entry=total??(numbers.length===1&&!numbers[0][1]&&!/每.{0,6}|各/.test(text.slice(0,numbers[0].index))?numbers[0]:null)
   if(entry){
     const n=entry[2].replace(/[两兩]/,"二")
     return /^\d+$/.test(n)?Number(n):["","一","二","三","四","五","六","七","八","九","十","十一","十二"].indexOf(n)
   }
 }
}
export function printIntent(run,spec){
 const f=run.state.fields,keys=new Set(run.brief.plan?.modules?.map(m=>m.key)||[])
 const a=chargingIntent(f)
 const body=[f.enclosure,f.mounting,f.features,f.connector].map(positive).join(" ")
 const bedRe=/(?:打印[机機床]|成型空[间間]|[热熱]床|打印平台)\D{0,8}(\d+)\s*[×x*]\s*(\d+)\s*[×x*]\s*(\d+)\s*(?:mm|毫米)/i
 const bed=body.match(bedRe)
 const machine=bed?bed.slice(1).map(Number):undefined
 const dims=body.replace(bedRe,"").match(/(\d+(?:\.\d+)?)\s*[×x*]\s*(\d+(?:\.\d+)?)\s*[×x*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
 const size=dims?[1,2,3].map(n=>+dims[n]*(/cm|厘米/i.test(dims[4])?10:1)):[]
 const board=[+spec.width||0,+spec.height||0]
 const n=Number(a.phone)+Number(a.watch)+Number(a.buds)
 const screen=a.time||spec.screen||spec.kind==="scale"
 const minWidth=a.enabled?Math.max(a.tablet?146:0,(a.phone?78:0)+(a.buds?72:0)+(a.watch?50:0)+14,screen?112:82):screen?100:54
 const minDepth=a.enabled?((n?94:26)+(a.tablet?62:0)):44
 const kind=spec.shell?"engineering":a.enabled?"station":spec.kind==="ovoid"?"ovoid":spec.kind==="cup"?"cup":
   ["disc","light"].includes(spec.kind)?"disc":"housing"
 const [fw,fd]=({feeder:[162,84],plant:[106,62],scale:[132,152],pad:[112,58],clock:[134,62]})[spec.kind]||[0,0]
 const baseW=Math.max(board[0]+24,minWidth,fw),baseD=Math.max(board[1]+24,minDepth,fd)
 const diameter=Math.ceil(Math.max(74,Math.hypot(...board)+22,screen?104:0))
 const usb=keys.has("usb")||a.dock||/(USB|TYPE.?C)/i.test([f.power,f.connector].map(positive).join(" "))
 const count=buttonCount(f)
 const ctl=count===undefined?keys.has("button")||/手[动動]|[按触觸][鍵键]/.test([f.controls,f.features].map(positive).join(" ")):count>0
 const ventilation=/散[热熱]|透[气氣]|通[風风]/.test(body)||keys.has("env")
 const color=/黑色|石墨|深灰|黑灰|曜石|哑黑|霧黑/.test(body)?"graphite":/白色|珍珠白|奶白|象牙白|纯白|純白/.test(body)?"pearl":
   /蓝色|藍色|海[藍蓝]|深[藍蓝]|[藍蓝]灰/.test(body)?"marine":/绿|綠|松石/.test(body)?"sage":/粉色|玫瑰|浅粉|霧粉/.test(body)||kind==="ovoid"?"rose":"pearl"
 const hole=(re,fallback)=>num(body,re)??fallback
 const radial=kind==="ovoid"||kind==="disc"||kind==="cup"
 const main=positive(f.enclosure).replace(/(?:平板|支架|立柱|[手耳][機机表錶]|充[电電][盘盤]).{0,12}?(?:[高厚]|直[徑径])(?:度)?\s*[\d.]+\s*(?:mm|毫米)/gi,"")
 const dimension=(re,def)=>num(main,re)??def
 const defaults={width:size[0]??dimension(radial?/(?:直[径徑]|[Φφ])\s*([\d.]+)\s*(?:mm|毫米)/i:/(?<!槽|孔|缝|縫)(?:宽度?|寬度?)\s*([\d.]+)\s*(?:mm|毫米)/i,kind==="ovoid"?34:kind==="cup"?78:kind==="disc"?diameter:Math.max(a.enabled?0:86,baseW)),
  depth:size[1]??dimension(/(?:深度?|[底基]座[長长])\s*([\d.]+)\s*(?:mm|毫米)/i,kind==="ovoid"?34:kind==="disc"?diameter:Math.max(56,baseD)),
  height:size[2]??dimension(/(?:[总總][长長]|高度?|[壳殼]高)\s*([\d.]+)\s*(?:mm|毫米)/i,kind==="ovoid"?54:kind==="cup"?164:spec.kind==="clock"?56:screen?38:28),
  wall:hole(/壁厚\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,2.4),
  clearance:hole(/(?:配合|单边|單邊)[间間][隙距]\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,.3),
  phoneD:hole(/(?:手机|手機|磁吸|magsafe|iphone).{0,10}?(?:直[径徑]|[Φφ])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,56),
  watchD:hole(/(?:手[錶表]|watch).{0,10}?(?:直[径徑]|[Φφ])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,28),
  slot:hole(/(?:平板|ipad).{0,10}?(?:厚度?|槽[寬宽])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,12),
  angle:hole(/(?:倾角|傾角|仰角|[倾傾]斜|支架角度).{0,5}?(\d+(?:\.\d+)?)\s*(?:°|度)/i,68),
  post:hole(/(?:支架|立柱|托架|托座)(?:离平台|離平台|距平台|高度?)\s*(?:[為为約约])?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,118),
  sweep:hole(/(?:左右|水平|旋[转轉]|[转轉][动動]).{0,8}?(\d+(?:\.\d+)?)\s*(?:°|度)/,180),color}
 const locked=run.state.locks||[]
 const fixed=locked.includes("enclosure")||locked.includes("mounting")
 const unsupported=body.match(/伸[缩縮]臂|升降[机機]构|万向[球节]|萬向[球節]|折[疊叠]铰链|折[疊叠]鉸鏈|俯仰翻[转轉]|柔性[铰鉸][链鏈]|螺[纹紋][盖蓋]/g)||[]
 if(a.axisPending)unsupported.push("请明确左右水平旋转角度，暂不支持俯仰翻转")
 if(radial&&size.length&&size[0]!==size[1])unsupported.push("非等径截面")
 const local=run.partDesign?.profile===spec.kind?run.partDesign.edits:{}
 const operations=run.partDesign?.profile===spec.kind?run.partDesign.operations??[]:[]
 if(a.high&&local.column?.post!=null)defaults.post=local.column.post
 if(a.high&&local.cradle?.angle!=null)defaults.angle=local.cradle.angle
 return {kind,...a,machine,usb,screen,ctl,controlCount:count??3,ventilation,board,baseW,baseD,wired:spec.wired,defaults,fixed,local,operations,
   profile:spec.kind,unsupported,levels:spec.levels,motor:spec.motor,battery:spec.battery,probe:spec.probe,oxygen:spec.oxygen,
   engineering:spec.shell||undefined}
}
export function dimensionControls(i){
 const limits=i.kind==="cup"?{width:["直径",56,120,.5],height:["杯高",90,270,1]}:i.kind==="ovoid"?{width:["直径",26,75,.5],height:["总长",40,140,1]}:
  {width:[i.kind==="disc"?"直径":"宽度",i.kind==="disc"?74:i.baseW,Math.max(320,i.baseW),1],
   ...(i.kind==="disc"?{}:{depth:["深度",i.baseD,Math.max(260,i.baseD),1]}),
   height:["壳高",i.screen?34:24,95,1]}
 return {...limits,wall:["壁厚",1.8,4,.1],clearance:["单边间隙",.15,.6,.05],
  ...(i.tablet?{angle:["支架角度",55,82,1],slot:["平板厚度",6,18,.5]}:{}),
  ...(i.high?{post:["支架高度",75,210,1],sweep:["水平转角",30,180,1]}:{}),
  ...(i.phone?{phoneD:["手机充电盘直径",46,62,.5]}:{}),...(i.watch?{watchD:["手表充电盘直径",23,34,.5]}:{})}
}
export function dimensionValues(i,edits={}){
 const values={...i.defaults}
 for(const [key,[label,min,max]] of Object.entries(dimensionControls(i))){
   const v=i.fixed?values[key]:edits[key]??values[key]
   if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max||v>500)throw Error(label+"需在 "+min+" 到 "+max+" 之间，请核对结构尺寸")
   values[key]=v
 }
 if(["disc","ovoid","cup"].includes(i.kind))values.depth=values.width
 if(!i.fixed&&["pearl","graphite","rose","marine"].includes(edits.color))values.color=edits.color
 return values
}
