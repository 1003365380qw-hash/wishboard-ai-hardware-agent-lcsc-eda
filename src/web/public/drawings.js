import {h} from "./views.js"

// Animation time follows the order of actual operations. No random wires or simulated task counters.
const show=(at,duration=160)=>`data-reveal="${at} ${duration}"`
const ink=(at,duration)=>`pathLength="1" stroke-dasharray="1" data-draw="${at} ${duration}"`
const path=(d,attr="")=>`<path d="${d}" ${attr}/>`
const text=(x,y,name,attr="")=>`<text x="${x}" y="${y}" ${attr}>${h(name)}</text>`
const svg=(vb,body,cls)=>`<svg class="${cls}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`
const label=(name,x,y,anchor="middle")=>text(x,y,name,`text-anchor="${anchor}"`)
const range=(a)=>[Math.min(...a),Math.max(...a)]
const num=(n,d=1)=>Number(n).toFixed(d)

// Coordinates come directly from the symbol geometry and wireSheet. The drawing uses simplified bodies.
// Both the editor and the board use positive Y upwards.
function symbol(part,frame,at,moduleDraft){
 const {id,value,at:[cx,cy]}=part
 const pins=frame?.pins||[],leads=frame?.leads||[]
 const point=([x,y])=>[x-cx,cy-y]
 const pinXY=pins.map(p=>point(p.sheetAt))
 const discrete=/^[RCD]/.test(id)
 const [left,right]=range(pinXY.map(p=>p[0])),[top,bottom]=range(pinXY.map(p=>p[1]))
 const w=pinXY.length&&!discrete?Math.max(30,Math.max(Math.abs(left),Math.abs(right))-10):moduleDraft?60:42
 const height=pinXY.length&&!discrete?Math.max(moduleDraft?25:22,Math.max(Math.abs(top),Math.abs(bottom))+10):24
 let body="",tags=""
 if(discrete){
   const [x1,x2]=pinXY.length?[left,right]:[-20,20]
   if(id[0]==="R")body=path(`M${x1} 0H-12M12 0H${x2}M-12 -5h24v10h-24Z`)
   if(id[0]==="C")body=path(`M${x1} 0H-3M3 0H${x2}M-3 -9v18M3 -9v18`)
   if(id[0]==="D")body=path(`M${x1} 0H-7M7 0H${x2}M-7 -8L7 0L-7 8ZM7 -8V8M0 -9l6 -6m0 3v-3h-3m5 7l6 -6m0 3v-3h-3`)
   tags=label(id,0,-14)+label(value,0,22)
 }else{
   body=`<rect x="${-w}" y="${-height}" width="${w*2}" height="${height*2}" rx="3" fill="#f1faf7"/>`
   tags=label(id,0,-height-7)+text(0,5,value.length>18?value.slice(0,15)+"…":value,`text-anchor="middle" font-size="${Math.min(11,1.65*w/Math.max(1,value.length)*1.65)}"`)
   if(moduleDraft){
     tags=text(0,-6,id,'font-size="13" text-anchor="middle" fill="#477481"')+
       text(0,13,value,'font-size="15" text-anchor="middle"')
   }
   pins.forEach((pin,k)=>{
    const [x,y]=pinXY[k],side=x<0?-1:1
    body+=path(`M${x} ${y}H${side*w}`)
    tags+=moduleDraft?text(x+side*8,y-4,pin.num,'font-size="10" fill="#687a84" text-anchor="middle"'):
      text(side*(w-3),y+2.7,pin.num,`font-size="7" text-anchor="${side<0?"start":"end"}"`)
    if(pin.net==="NC")body+=path(`M${x-2} ${y-2}l4 4m-4 0l4 -4`,'stroke="#99a9ad"')
   })
 }
 const traces=leads.map(({net,points},j)=>{
   const [a,b]=points.map(point),s=Math.sign(b[0]-a[0])||1
   const color=net==="GND"?"#667d85":net.startsWith("V")?"#bd6028":"#008365"
   const t=at+86+j*13
   const compact=moduleDraft&&id[0]==="R"
   const x=compact?(a[0]+b[0])/2:b[0]+s*(moduleDraft?6:4)
   const anchor=compact?"middle":s<0?"end":"start"
   return `<g stroke="${color}">${path("M"+a+"L"+b,ink(t,180))}
    <g ${show(t+120,95)}><circle cx="${b[0]}" cy="${b[1]}" r="1.9" fill="${color}"/>
    ${text(x,b[1]+(compact?-7:moduleDraft?4:3),net,`stroke="none" fill="${color}" font-size="${moduleDraft?compact?12:14:8.7}" text-anchor="${anchor}"`)}</g></g>`
 }).join("")
 return `<g transform="translate(${cx} ${-cy})" ${show(at)}><g stroke="#17556a">${body}</g><g stroke="none" fill="#1d4356" font-weight="550" font-size="${moduleDraft?14:11}">${tags}</g>${traces}</g>`
}

export function sheet(flow){
 const {plan,parts}=flow,connected=new Map(parts.map((p,j)=>[p.ref,[p,j]]))
 const boxes=plan.sections
 const zones=boxes.map(({left,bottom,right,top,title,refs})=>
   `<g class="sheet-section"><title>${h(title+" · "+refs.join(" / "))}</title>
    <rect x="${left}" y="${-top}" width="${right-left}" height="${top-bottom}" rx="7" stroke="#84aeaf" stroke-width="1.5" stroke-dasharray="6 5" fill="#fff" fill-opacity=".92"/>
    ${text(left+14,-top+25,title,'fill="#165768" font-size="'+(plan.official?14:18)+'" font-weight="650" stroke="none"')}</g>`).join("")
 const symbols=plan.parts.map((part,j)=>{
   const [frame,k]=connected.get(part.id)||[]
   return symbol(part,frame,frame?k*185:j*85,plan.modules)
 }).join("")
 const [left,right]=range(boxes.flatMap(s=>[s.left,s.right])),[low,high]=range(boxes.flatMap(s=>[s.bottom,s.top]))
 const bounds=[left-10,-high-10,right-left+20,high-low+20].join(" ")
 return svg(bounds,`<g stroke-linecap="round" stroke-linejoin="round" fill="none" stroke-width="1.55">${zones}${symbols}</g>`,"live-sheet")
}

const color=(t,side)=>t.net==="GND"?"#7aa3d8":t.net==="VBUS"?"#ff9262":t.net==="VCC3V3"?"#f0bb68":
 t.net==="SDA"?"#52ece0":t.net==="SCL"?"#beaaff":side===2?"#74baff":"#5cdbb3"

export function pcb(flow){
 const {layout:{board:{width:w,height:ht},place,pads},layer,copper}=flow
 const side=Number(layer)||0
 const focus=flow.focusNet
 const dim=(net,shape)=>focus&&net!==focus?'<g opacity=".13">'+shape+'</g>':shape
 const labels=[],solder=pads.map(({ref,pads:lands})=>{
  const [x,y,a]=place[ref]
  const channel=!!flow.plan?.channel
  const dx=flow.scope?0:channel?(ref[0]==="J"?-84:88):ref==="R6"||ref==="D1"?70:0
  const dy=flow.scope?(y>ht/2?62:-62):channel?0:({J1:-108,J2:76,U3:0,R4:-45,C7:-48,R6:0,D1:0})[ref]??(ref[0]==="U"?90:47)
  const match=lands.filter(p=>p.net===focus)
  if(side<=1||flow.scope)labels.push(dim(match.length?focus:null,label(ref+(focus&&match.length?" · "+match.map(p=>p.num).join("/"):""),x+dx,ht-y-dy+9)))
  return `<g transform="translate(${x} ${y}) rotate(${a})">`+lands.filter(p=>side<=1||p.layer===12||(channel?ref[0]==="J":ref==="J2"||ref==="J1"&&p.num==="7")).map(({at:[u,v],width:b,height:d,net})=>
     flow.scope?dim(net,`<circle cx="${u}" cy="${v}" r="30"/><circle cx="${u}" cy="${v}" r="18" fill="#0b2634"/>`):
     `<rect x="${u-b/2}" y="${v-d/2}" width="${b}" height="${d}" rx="3"/>`).join("")+"</g>"
 }).join("")
 const paths=[],holes=[]
 for(const [j,op] of copper.entries()){
   const start=j*45
   if(op.kind==="via"){
     const {at,diameter,drill}=op.via
     holes.push(dim(op.via.net,`<g transform="translate(${at})" ${show(start,120)}><circle r="${diameter/2}" fill="#e8c184"/><circle r="${drill/2}" fill="#091e2c"/></g>`))
     continue
   }
   const t=op.track
   if(side&&side!==t.layer)continue
   const stroke=focus?(t.layer===1?"#59edc1":"#73bfff"):color(t,t.layer)
   paths.push(dim(t.net,path("M"+t.points.join("L"),`stroke="${stroke}" stroke-width="${t.width}" opacity="${!focus&&!side&&t.layer===2?.62:1}" ${ink(start,310)}`)))
 }
 return svg(`-30 -30 ${w+60} ${ht+60}`,`<defs>
 <linearGradient id="substrate" x1="0" x2=".9" y2="1"><stop stop-color="#184554"/><stop offset="1" stop-color="#0b293c"/></linearGradient>
 <linearGradient id="contact" x1="0" x2=".3" y2="1"><stop stop-color="#fff0bb"/><stop offset="1" stop-color="#d7a461"/></linearGradient>
 </defs><rect width="${w}" height="${ht}" fill="url(#substrate)" stroke="#598a98" stroke-width="3"/>
 <g transform="translate(0 ${ht}) scale(1 -1)"><g fill="none" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</g>
 <g fill="url(#contact)" stroke="#edce95" stroke-width="1">${solder}</g>${holes.join("")}</g>
 <g font-weight="500" font-size="27" fill="#edf9ff" stroke="#123846" stroke-width="6" paint-order="stroke">${labels.join("")}</g>`,"live-pcb")
}

export function plots(data){
 if(data.channel){
   const {sweep,channel:r}=data
   const [xmax,ymax]=sweep.at(-1)
   const grid=Array.from({length:5},(_,i)=>{
     const x=86+182*i,y=82+64*i
     return path(`M${x} 82V338 M86 ${y}H814`,'stroke="#cde2df" stroke-width="1"')+
       label(num(xmax*i/4,3),x,360)+label(num(ymax*(1-i/4),3),72,y+5,"end")
   }).join("")
   const d=sweep.map(([x,y],j)=>(j?"L":"M")+num(86+x*728/xmax,2)+" "+num(338-y*256/ymax,2)).join("")
   return svg("0 0 900 420",text(86,38,r.summary,'font-size="21" font-weight="600" fill="#103b39"')+
     '<g font-size="14" fill="#57716e">'+grid+label(r.yAxis,87,68,"start")+label(r.xAxis,814,388,"end")+'</g>'+
     path(d,`fill="none" stroke="#00856e" stroke-width="3.5" ${ink(100,1600)}`),"live-plots")
 }
 const {report:r,wave}=data
 const draw=(y,title,col,limits,series,unit)=>{
   const [min,max]=limits
   const end=wave.at(-1)[col]
   const grid=Array.from({length:5},(_,j)=>{
    const x=70+j*196,yy=37+j*33
    return path(`M${x} 37v132M70 ${yy}H854`,'stroke="#d8e5e8" stroke-width="1"')+
      label(+(end*j/4).toFixed(2)+" "+unit,x,188)+label(num(max-(max-min)*j/4,2),59,yy+4,"end")
   }).join("")
   const curves=series.map(([name,color],j)=>{
    const d=wave.map((w,index)=>(index?"L":"M")+num(70+784*w[col]/end,2)+" "+num(37+(max-w[col+j+1])*132/(max-min),2)).join("")
    return path(d,`stroke="${color}" fill="none" stroke-width="2.5" ${ink(100+j*200,1570)}`)+
      `<circle cx="${580+j*142}" cy="12" r="4" fill="${color}"/>`+label(name,591+j*142,16,"start")
   }).join("")
   return `<g transform="translate(0 ${y})"><g fill="#5e747f" font-size="12.8">${grid}${curves}</g>${text(24,18,title,'font-size="16" font-weight="600" fill="#163743"')}</g>`
 }
 return svg("0 -6 900 437",draw(0,"I²C 上拉响应  /  V",0,[0,3.4],[["SDA","#00836b"],["SCL","#8655c7"]],"ns")+
   draw(224,"3.3 V 负载阶跃  /  8 → 48 mA",3,[Math.floor(r.worstV*10)/10,3.32],[["标称电容","#00836b"],["60% 电容","#d56d29"]],"μs"),"live-plots")
}
