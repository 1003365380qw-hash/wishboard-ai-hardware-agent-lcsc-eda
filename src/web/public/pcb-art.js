// Shared by the workstation player and the offline SVG drawings. Native
// coordinates stay in mil, +Y up. Text is unmirrored inside the board transform.
const esc=v=>String(v??"").replace(/[<>&"']/g,c=>"&#"+c.charCodeAt(0)+";")
const red="#f21c33",blue="#2948f5",yellow="#ffcd36"
const ink=layer=>layer===1?red:layer===2?blue:"#20ceaa"
const txt=(x,y,s,size,fill,angle=0,anchor="middle",outline=0)=>
 '<text transform="translate('+x+' '+y+') rotate('+angle+') scale(1 -1)" text-anchor="'+anchor+'" font-size="'+size+'" fill="'+fill+'" stroke="#151221" stroke-width="'+outline+'" paint-order="stroke">'+esc(s)+'</text>'
export function connectorRole(value,pads){
 const nets=new Set(pads.map(p=>p.net))
 return /(?:USB|TYPE)[ -]?C\b/i.test(value)?"USB-C":/USB/i.test(value)?"USB":nets.has("TX")&&nets.has("RX")?"UART":nets.has("SCL")&&nets.has("SDA")?"I2C":nets.has("INT_N")?"INT":nets.has("VBAT")?"BAT":""
}
export function boardNets(f){
 return [...new Set([...f.layout.pads.flatMap(p=>p.pads.map(t=>t.net)),...f.copper.map(o=>(o.track||o.via).net)].filter(Boolean))].sort()
}
export function renderPcb(f,live=true){
 const {board:{width:w,height:h},place,pads}=f.layout
 const side=+f.layer||0,focus=f.focusNet,labels=f.markings!==false,art=f.artwork
 const dim=(net,s)=>focus&&focus!==net?'<g opacity=".14">'+s+'</g>':s
 const body=[],silk=[],copper=[],vias=[],names=[]
 const parts=new Map((f.plan?.parts||[]).map(p=>[p.id,p.value]))
 const fills=(art?.fills||[]).filter(p=>p.layer===(side||2))
 for(const p of fills){
   const color=p.layer===2?"#101e8a":"#075744"
   body.push(dim("GND",'<g fill="'+color+'" fill-rule="evenodd">'+p.paths.map(d=>'<path d="'+d+'"/>').join("")+
     p.spokes.map(t=>'<path d="'+t.d+'" stroke="'+color+'" stroke-linecap="round" stroke-width="'+t.width+'" fill="none"/>').join("")+'</g>'))
 }
 const named=new Set()
 for(const [j,op] of f.copper.entries()){
   const t=op.track,start=j*45
   if(!t){
     const v=op.via
     vias.push(dim(v.net,'<g transform="translate('+v.at+')" '+(live?'data-reveal="'+start+' 120"':'')+'><title>'+esc(v.net)+' · Ø'+v.drill+' mil</title><circle r="'+v.diameter/2+'" fill="#aa839a"/><circle r="'+v.drill/2+'" fill="#0b0b15"/></g>'))
     continue
   }
   if(side&&side!==t.layer)continue
   const attr=live?'pathLength="1" stroke-dasharray="1" data-draw="'+start+' 310"':''
   copper.push([t.layer,dim(t.net,'<path d="M'+t.points.join("L")+'" stroke="'+ink(t.layer)+'" stroke-width="'+t.width+'" '+attr+'><title>'+esc(t.net)+' · '+t.width+' mil</title></path>')])
   if(!labels||!t.net||named.has(t.net)||focus&&focus!==t.net)continue
   for(let k=1;k<t.points.length;k++){
     const [x,y]=t.points[k-1],[u,v]=t.points[k],len=Math.hypot(u-x,v-y)
     if(len<Math.max(135,12*t.net.length+65))continue
     const a=Math.atan2(v-y,u-x)*180/Math.PI
     names.push('<g '+(live?'data-reveal="'+(start+245)+' 100"':'')+'>'+txt((x+u)/2,(y+v)/2-4,t.net,Math.min(15,t.width+4),"#ffe0d7",a>90?a-180:a< -90?a+180:a,"middle",1.3)+'</g>')
     named.add(t.net);break
   }
 }
 const lands=[]
 for(const {ref,pads:list} of pads){
   const [x,y,a=0]=place[ref],value=parts.get(ref)||""
   const drill=p=>art?.drills?.[ref]?.find(v=>v.num===p.num&&Math.hypot(p.at[0]-v.x,p.at[1]-v.y)<.02)
   const visible=list.filter(p=>side<=1||p.layer===12||f.scope||drill(p))
   if(!visible.length)continue
   const trans='transform="translate('+x+' '+y+') rotate('+a+')"'
   const selected=!focus||visible.some(p=>p.net===focus)
   const box=[],mark=[]
   let l=Infinity,r=-Infinity,d=Infinity,u=-Infinity
   for(const p of visible){
     const hv=drill(p),[cx,cy]=p.at,b=p.width,e=p.height,through=f.scope||p.layer===12||!!hv
     l=Math.min(l,cx-b/2);r=Math.max(r,cx+b/2);d=Math.min(d,cy-e/2);u=Math.max(u,cy+e/2)
     const net=p.net||"",pin=String(p.num??""),size=Math.min(b,e)
     const pad='<rect x="'+(cx-b/2)+'" y="'+(cy-e/2)+'" width="'+b+'" height="'+e+'" rx="'+(through?size/2:2)+'" fill="'+(through?"#c58065":ink(side||1))+'"/>'
     const hole=p.hole?.diameter||(f.scope?36:0)
     const title=ref+"."+pin+"  "+net+"  "+value
     let content=pad+(hv?'<rect transform="translate('+cx+' '+cy+') rotate('+hv.angle+')" x="'+(-hv.width/2)+'" y="'+(-hv.height/2)+'" width="'+hv.width+'" height="'+hv.height+'" rx="'+Math.min(hv.width,hv.height)/2+'" fill="#0b0b13"/>':hole?'<circle cx="'+cx+'" cy="'+cy+'" r="'+hole/2+'" fill="#0b0b13"/>':'')
     if(labels){
       const vertical=(a%180!==0),space=vertical?e:b,high=vertical?b:e
       const fs=Math.min(16,space/(Math.max(pin.length,net.length,1)*.66),high*.42)
       content+='<g transform="translate('+cx+' '+cy+') rotate('+(-a)+')">'+txt(0,net?fs*.1:-fs*.32,pin,fs,"white")+
         (net?txt(0,-fs*.96,net,fs,"#ffede0"):"")+'</g>'
     }
     box.push(dim(net,'<g data-net="'+esc(net)+'"><title>'+esc(title)+'</title>'+content+'</g>'))
   }
   lands.push('<g '+trans+'>'+box.join("")+'</g>')
   if(!labels)continue
   const original=art?.silk?.[ref],yTop=a%180?(r-l)/2:u
   if(side<=1||f.scope){
     const edge=8
     const first=visible.find(p=>p.num==="1")
     mark.push('<g '+trans+' fill="none" stroke="'+yellow+'" stroke-width="4.5" stroke-linejoin="round"><rect x="'+(l-edge)+'" y="'+(d-edge)+'" width="'+(r-l+2*edge)+'" height="'+(u-d+2*edge)+'" rx="6"/>'+
       (first&&/^(U|D|LED|J)/.test(ref)?'<circle cx="'+(first.at[0]<(l+r)/2?l-edge:r+edge)+'" cy="'+(first.at[1]<(d+u)/2?d-edge:u+edge)+'" r="6" fill="'+yellow+'"/>':"")+'</g>')
   }
   const role=connectorRole(value,list),native=art?.roles?.[ref]
   const caption=original&&side<=1&&!f.scope&&ref.startsWith("J")&&role?
      (native?txt(native.x,native.y,native.value,native.fontSize,yellow,0,"start",3):
       txt(original.x,original.y-(original.fontSize*.91),role,original.fontSize*.64,yellow,0,"start",3)):""
   const label=original&&side<=1?txt(original.x,original.y,ref,original.fontSize,yellow,original.angle,"start",3)+caption:
     txt(x,f.scope?y+(y>h/2?60:-85):y+(y+yTop+52<h?yTop+19:-yTop-44),ref,f.scope?36:31,yellow,0,"middle",4)
   silk.push('<g data-ref="'+esc(ref)+'" opacity="'+(selected?1:.22)+'"><title>'+esc(ref+" · "+value)+'</title>'+mark.join("")+label+'</g>')
 }
 const tracks=copper.sort((a,b)=>b[0]-a[0]).map(v=>v[1]).join("")
 const margin=live?23:58
 const footer=live?"":'<text x="0" y="'+(h+46)+'" font-size="26" fill="white">'+esc((side===1?"TOP":side===2?"BOTTOM":side?"INNER "+(side-14):"ALL LAYERS")+"   /   "+(w*.0254).toFixed(2)+" × "+(h*.0254).toFixed(2)+" mm   /   TOP VIEW")+'</text>'
 return '<svg xmlns="http://www.w3.org/2000/svg" class="live-pcb" viewBox="-'+margin+' -'+margin+' '+(w+margin*2)+' '+(h+margin*2)+'" font-family="Consolas,monospace" font-weight="bold">'+
   (live?"":'<rect x="-58" y="-58" width="'+(w+116)+'" height="'+(h+116)+'" fill="#090812"/>')+
   '<g transform="translate(0 '+h+') scale(1 -1)"><rect width="'+w+'" height="'+h+'" fill="#080813" stroke="#b141cf" stroke-width="5"/>'+body.join("")+
   '<g fill="none" stroke-linecap="round" stroke-linejoin="round">'+tracks+'</g>'+names.join("")+lands.join("")+vias.join("")+silk.join("")+'</g>'+footer+'</svg>'
}
