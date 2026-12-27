import {classifyProduct} from "./product-profile.js"

// 只绘制功能块。形状由应用、输入输出和用户给出的长宽共同决定，不生成焊盘或布线数据。
const rep=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join("")
const R=(x,y,w,h,r,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`
const C=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`
const T=(x,y,t,s=13,c="#deeeef")=>`<text font-family="IBM Plex Mono,monospace" text-anchor="middle" font-size="${s}" x="${x}" y="${y}" fill="${c}">${t}</text>`
const gold="url(#cg)",metal="url(#cm)",black="url(#cb)"
const codes={mcu:"MCU",power:"PWR",button:"KEY",clock:"RTC",led:"LED",display:"DISP",scale:"ADC",motion:"IMU",drive:"DRV",motor:"MOTOR",probe:"TEMP",soil:"SOIL",level:"LEVEL",hid:"USB",wireless:"RF",light:"LUX",hall:"HALL",slot:"SD",memory:"MEM",env:"T/RH",gas:"CO2",charge:"CHG",timer:"555",dial:"ENC",touch:"TOUCH",buzzer:"BUZ",vibration:"VIB",baro:"BARO",mic:"MIC",audio:"AMP",range:"TOF",rfid:"RFID",adc:"ADC",ir:"IR",uart:"TX RX",usb:"5V",battery:"BAT"}
const button=(key,n,body,x,y,k=1)=>`<g transform="translate(${x} ${y}) scale(${k})" data-act="module" data-value="${n}" data-block="${key}" class="module-shape">
 ${R(-47,-34,94,74,8,"transparent")}${body}${T(0,51,codes[key]||"I/O",13)}</g>`
Object.assign(codes,{scanner:"SCAN",sound:"VOICE",pressure:"FORCE",servo:"PWM",signal:"DSP",comm:"BUS",oxygen:"O2"})
Object.assign(codes,{phoneTx:"TX-P",watchTx:"TX-W",budsTx:"TX-B",tabletOut:"OUT"})
function block(key) {
 const pad=rep(6,n=>R(-34+n*12,24,8,12,1,metal)+R(-34+n*12,-36,8,12,1,metal))
 const led=R(-31,-14,62,31,5,metal)+R(-23,-11,46,25,3,"#85390b")+R(-20,-11,40,21,4,"#fca518")+R(-14,-8,28,13,4,"#fff0bd")
 switch(key){
  case "led":return led
  case "touch":return C(0,0,34,gold)+C(0,0,31,"#126673")+C(0,0,26,gold)
  case "display":return pad+R(-56,-31,112,63,6,"#061215")+R(-55,-35,110,61,5,metal)+R(-52,-32,104,55,4,"#142c39")+T(0,7,"88:88",30,"#71e3e4")
  case "wireless":case "slot":case "usb":return pad+R(-43,-32,86,61,4,"#303735")+R(-43,-36,86,60,4,metal)+R(-36,-27,12,9,2,"#637275")+R(24,-27,12,9,2,"#637275")+R(-36,14,72,10,5,"#18262a")+R(-26,18,52,2,1,gold)
  case "buzzer":case "vibration":case "dial":case "button":case "mic":case "light":case "baro":
   return R(-31,-25,62,54,6,metal)+C(0,0,33,"#0f151a")+C(0,-6,31,black)+C(0,-6,24,key==="button"?"#e89132":metal)+C(0,-6,10,key==="button"?"#ffb03a":"#142732")
  case "uart":case "battery":case "motor":case "probe":case "soil":case "level":case "drive":
   return R(-46,-20,92,49,6,"#0c2329")+R(-46,-28,92,49,6,key==="battery"?"#c2cacf":black)+rep(3,j=>C(30*j-30,-4,12,"#101819")+R(j*30-36,-15,12,16,1,gold)+R(j*30-36,-18,12,11,2,"#ffdc94"))
  case "rfid":return rep(6,j=>R(-51+j*4,-33+j*4,102-j*8,66-j*8,6,gold)+R(-49+j*4,-31+j*4,98-j*8,62-j*8,4,"#183744"))
  case "motion":case "env":case "gas":case "range":case "ir":
   return pad+R(-39,-27,78,56,5,"#102131")+R(-39,-31,78,55,4,metal)+R(-30,-25,60,41,3,"#203040")+C(-13,-5,10,"#040e15")+C(13,-5,10,"#040e15")+C(-16,-8,3,"#70c2cd")
  default:return pad+R(-42,-27,84,59,3,"#091519")+R(-42,-31,84,57,4,black)+C(-34,-23,3,"#929ea2")+T(0,1,"W "+codes[key],12,"#c3d1de")
 }
}
function profileModules(kind,modules){
 const generic=modules.length&&modules.every(m=>["mcu","power","display","led"].includes(m.key))
 if(!generic)return modules
 const keys={
  cup:["mcu","probe","display","timer","power"],
  sensor:["mcu","hall","buzzer","led","wireless","power"],
  clock:["mcu","ir","display","clock","button","power"],
  light:["mcu","hall","led","light","power"],
  plant:["mcu","soil","drive","level","led","power"],
  feeder:["mcu","ir","motor","scale","display","power"]
 }[kind]
 return keys?keys.map(key=>({key,label:key})):modules
}
export function conceptSvg(f,plan,view="iso",labels=true,run){
 const kind=run?classifyProduct(run):"case"
 const shape=({cup:"disc",sensor:"long",clock:"square",light:"long",plant:"long",feeder:"wide"}[kind])||plan.shape
 const modules=profileModules(kind,plan.modules)
 const [a,b]=String(f.boardMm||"").split("x").map(Number)
 const round=shape==="disc"&&!a
 const ratio=a&&b?Math.min(2.6,Math.max(.62,a/b)):shape==="long"?2.45:shape==="wide"?1.72:1
 const height=460,width=height*ratio, cx=width/2,cy=height/2, radius=round?cy:28
 const fill=(y,c)=>R(0,y,width,height,radius,c)
 const iso=view==="iso"
 const colors={disc:["#286d8f","#0c425f","#0e303e"],wide:["#257c70","#075448","#073a36"],square:["#3f567d","#243b61","#112344"],long:["#326580","#173649","#142938"]}
 const [light,dark,side]=colors[shape]||colors.wide
 const defs=`<defs>${[["cg","#a76b2b","#ffe6ac","#be7b24"],["cm","#849099","#eff1ee","#8899a0"],["cb","#3f4b56","#252f39","#121e26"],["cc",light,dark,side]].map(([id,a,b,c])=>`<linearGradient id="${id}" x2="90%" y2="85%"><stop stop-color="${a}"/><stop stop-color="${b}" offset=".55"/><stop stop-color="${c}" offset="1"/></linearGradient>`).join("")}
 <filter id="csoft" x="-50%" width="200%" y="-100%" height="300%"><feGaussianBlur stdDeviation="15"/></filter></defs>`
 const n=modules.length,cols=n<=2?2:Math.max(2,Math.min(5,Math.ceil(Math.sqrt(n*ratio))))
 const rows=Math.ceil(n/cols), gap=width*(round ? .72 : .82)/cols, pitch=height*(round ? .59 : .63)/rows
 const scale=Math.min(1.35,gap/130,pitch/103)
 const chips=modules.map(({key},i)=>{
  const row=Math.floor(i/cols),len=Math.min(cols,n-row*cols)
  const x=cx+gap*(i%cols-(len-1)/2),y=cy+pitch*(row-(rows-1)/2)
  return button(key,i,block(key),x,y,scale)
 }).join("")
 const holes=rep(Math.min(f.holes||0,4),j=>{
    const x=j%2?width-28:28,y=j>1?height-28:28
    return C(x,y,17,gold)+C(x,y,12,"#133a3e")+C(x,y+2,10,"#f1f5f6")
 })
 const pins=rep(round?36:10,j=>{
  const t=j*Math.PI/18, x=round?cx+202*Math.cos(t):cx+(j-4.5)*18, y=round?cy+202*Math.sin(t):height-32
  return C(x,y,round?5:6,gold)+C(x,y,3,side)
 })
 const outline=`<rect x="10" y="10" width="${width-20}" height="440" rx="${radius-10}" fill="none" stroke="#d3ece5" stroke-opacity=".56" stroke-width="2"/>`
 const viewW=iso?width*.94+height*.47+64:width+64,viewH=iso?width*.24+height*.69+125:height+70
 const matrix=iso?"matrix(.94 -.24 .47 .69 0 0)":""
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-viewW/2} ${-viewH/2} ${viewW} ${viewH}" class="design-svg ${labels?"":"quiet"}" role="img" aria-label="按功能生成的概念板">
  ${defs}<g transform="${matrix} translate(${-cx} ${-cy})">
  <g opacity=".22" filter="url(#csoft)">${fill(iso?30:12,"#0b2739")}</g>
  ${iso?rep(14,j=>fill(14-j,side)):""}${fill(0,"url(#cc)")}${outline}${holes}${pins}
  ${T(cx,round?64:48,"WISHBOARD  /  CONCEPT",14)}
  ${rep(2,j=>rep(6,q=>{
    const x=cx+(j?1:-1)*(round?108:width*.31)+(q-3)*13,y=round?382:410
    return R(x-5,y-8,10,16,1,metal)+R(x-5,y-5,10,10,2,"#b88e59")
  }))}
  ${chips}</g></svg>`
}
