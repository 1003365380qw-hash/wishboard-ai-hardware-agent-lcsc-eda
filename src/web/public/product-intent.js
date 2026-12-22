// Only use the merged fields of the current revision. Previous turns and
// model suggestions may describe a feature that the user explicitly removed.
function positive(text){
 return String(text||"").normalize("NFKC").replaceAll("綫","線").split(/[,，;；。！？\n]/)
   .filter(t=>!/(?:不需|不用|取消|去掉|移除|不要|不含|不[带帶]|[无無]需|不再|删掉|刪除)/.test(t)).join(" ")
}
export function chargingIntent(f){
 const t=[f.product,f.function,f.features,f.enclosure,f.connector,f.mounting,f.outputs,f.controls].map(positive).join(" ")
 const stand=/(?:平板|iPad).{0,14}(?:支架|[托底]座|立架|架子|[竖豎]放)|(?:架|托|支[撐撑]|放置|放).{0,12}(?:平板|iPad)/i.test(t)
 const dock=/充[电電](?:[底基台臺座站架盘盤墊垫]|全家|套装)|magsafe|charging (?:dock|stand|pad)|Qi2/i.test(t)||
  /[无無][线線]充|磁吸充|充[电電]器/.test(t)&&/手机|手機|iphone|watch|手[錶表]|airpods|耳[機机]|[发發]射/i.test(t)
 const enabled=dock||stand
 return {enabled,dock,tablet:stand,phone:dock&&/iphone|手机|手機|magsafe|qi2/i.test(t),
   watch:dock&&/watch|手[錶表]|腕[表錶]/i.test(t),buds:dock&&/airpods|耳[机機]|[耳充][仓倉]|[耳机機]盒/i.test(t),
   outlet:dock&&(/(?:iPad|平板).{0,18}(?:有[线線]|[输輸]出|供[电電])|(?:充[电電]口|有[线線]|[输輸]出).{0,20}(?:ipad|平板)|USB.{0,8}[输輸]出/i.test(t)),
   time:/[时時][间間]|[时時鬧闹][钟鐘]|clock|[计計][时時]|[显顯]示[时時]刻/i.test(t),
   date:/日期|[日月]历|日曆/.test(t),alarm:/[鬧闹][钟鐘]|鬧鈴|闹铃|alarm/i.test(t),night:/[调調]光|夜[间間]|[亮暗]度|[昏遮]暗/.test(t)}
}
const num=(s,re)=>{const m=s.match(re);return m?+m[1]:undefined}
export function printIntent(run,spec){
 const f=run.state.fields,keys=new Set(run.brief.plan?.modules?.map(m=>m.key)||[])
 const a=chargingIntent(f)
 const body=[f.enclosure,f.mounting,f.features,f.connector].map(positive).join(" ")
 const dims=body.match(/(\d+(?:\.\d+)?)\s*[×x*]\s*(\d+(?:\.\d+)?)\s*[×x*]\s*(\d+(?:\.\d+)?)\s*(mm|cm|毫米|厘米)/i)
 const size=dims?[1,2,3].map(n=>+dims[n]*(/cm|厘米/i.test(dims[4])?10:1)):[]
 const board=[+spec.width||0,+spec.height||0]
 const n=Number(a.phone)+Number(a.watch)+Number(a.buds)
 const screen=a.time||spec.screen
 const minWidth=a.enabled?Math.max(a.tablet?146:0,(a.phone?78:0)+(a.buds?72:0)+(a.watch?50:0)+14,screen?112:82):screen?100:54
 const minDepth=a.enabled?((n?94:26)+(a.tablet?62:0)):44
 const kind=a.enabled?"station":spec.kind==="ovoid"?"ovoid":spec.kind==="disc"?"disc":"housing"
 const baseW=Math.max(board[0]+24,minWidth),baseD=Math.max(board[1]+24,minDepth)
 const diameter=Math.ceil(Math.max(74,Math.hypot(...board)+22,screen?104:0))
 const usb=keys.has("usb")||a.dock||/(USB|TYPE.?C)/i.test([f.power,f.connector].map(positive).join(" "))
 const ctl=keys.has("button")||/手[动動]|[按触觸][鍵键]/.test([f.controls,f.features].map(positive).join(" "))
 const ventilation=/散[热熱]|透[气氣]|通[風风]/.test(body)||keys.has("env")
 const color=/黑色|石墨|深灰|黑灰/.test(body)?"graphite":/粉色|[玫樱櫻]瑰|浅粉/.test(body)||kind==="ovoid"?"rose":/蓝色|藍色/.test(body)?"marine":"pearl"
 const hole=(re,fallback)=>num(body,re)??fallback
 const defaults={width:size[0]??(kind==="ovoid"?34:kind==="disc"?diameter:Math.max(a.enabled?0:86,baseW)),
  depth:size[1]??(kind==="ovoid"?34:kind==="disc"?diameter:Math.max(56,baseD)),
  height:size[2]??(kind==="ovoid"?54:screen?38:28),
  wall:hole(/壁厚\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,2.4),
  clearance:hole(/(?:配合|单边|單邊)[间間][隙距]\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,.3),
  phoneD:hole(/(?:手机|手機|磁吸|充电盘|充電盤|magsafe).{0,10}?(?:直[径徑]|[Φφ])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,56),
  watchD:hole(/(?:手[錶表]|watch).{0,10}?(?:直[径徑]|[Φφ])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,28),
  slot:hole(/(?:平板|ipad).{0,10}?(?:厚度?|槽[寬宽])\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i,12),
  angle:hole(/(?:平板|支架|傾角|倾角|仰角).{0,10}?(\d+(?:\.\d+)?)\s*(?:°|度)/i,68),color}
 const locked=run.state.locks||[]
 const fixed=locked.includes("enclosure")||locked.includes("mounting")
 return {kind,...a,usb,screen,ctl,ventilation,board,baseW,baseD,wired:spec.wired,defaults,fixed,
   profile:spec.kind,shapeKnown:a.enabled||["ovoid","clock","disc","case","pad"].includes(spec.kind)}
}
export function dimensionControls(i){
 const limits=i.kind==="ovoid"?{width:["直径",26,75,.5],height:["总长",40,140,1]}:
  {width:[i.kind==="disc"?"直径":"宽度",i.kind==="disc"?74:i.baseW,Math.max(320,i.baseW),1],
   ...(i.kind==="disc"?{}:{depth:["深度",i.baseD,Math.max(260,i.baseD),1]}),
   height:["壳高",i.screen?34:24,95,1]}
 return {...limits,wall:["壁厚",1.8,4,.1],clearance:["单边间隙",.15,.6,.05],
  ...(i.tablet?{angle:["支架角度",55,82,1],slot:["平板厚度",6,18,.5]}:{}),
  ...(i.phone?{phoneD:["手机充电盘直径",46,62,.5]}:{}),...(i.watch?{watchD:["手表充电盘直径",23,34,.5]}:{})}
}
export function dimensionValues(i,edits={}){
 const values={...i.defaults}
 for(const [key,[label,min,max]] of Object.entries(dimensionControls(i))){
   const v=i.fixed?values[key]:edits[key]??values[key]
   if(typeof v!=="number"||!Number.isFinite(v)||v<min||v>max||v>500)throw Error(label+"需在 "+min+" 到 "+max+" 之间，请核对结构尺寸")
   values[key]=v
 }
 if(i.kind==="disc"||i.kind==="ovoid")values.depth=values.width
 if(!i.fixed&&["pearl","graphite","rose","marine"].includes(edits.color))values.color=edits.color
 return values
}
