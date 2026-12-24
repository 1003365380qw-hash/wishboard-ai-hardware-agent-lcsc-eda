// The same component records drive the angled and overhead views. A draft
// groups by schematic section, never borrows the header fixture's coordinates.
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>"&#"+c.charCodeAt(0)+";")
const repeat=(n,fn)=>Array.from({length:n},(_,k)=>fn(k)).join("")
const r=(x,y,w,h,fill,rx=1)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'" rx="'+rx+'"/>'
const disk=(x,y,d,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+d+'" fill="'+c+'"/>'
const label=(x,y,t,s,c="#f5f2e9",extra="")=>'<text x="'+x+'" y="'+y+'" font-size="'+s+'" fill="'+c+'" text-anchor="middle" '+extra+'>'+esc(t)+'</text>'
const silver="url(#tin)",chip="url(#mould)",gold="url(#alloy)"
export function population(s,f){
 const plan=f?.plan?.parts?.length?f.plan:s.population
 if(!plan?.parts?.length)return
 const parts=plan.parts.map(p=>({...p,section:plan.sections?.find(v=>v.refs.includes(p.id))?.title||""}))
 const placed=!!(f?.layout&&!f.scope&&!f.live&&!f.failure)
 if(!placed)return {parts,placed:false}
 const {board,pads,place}=f.layout
 if(!parts.every(p=>place[p.id]&&pads.find(q=>q.ref===p.id))||parts.length!==pads.length)return
 return {placed,board,parts:parts.map(p=>({...p,at:place[p.id],pads:pads.find(q=>q.ref===p.id).pads})),copper:f.copper,silk:f.artwork?.silk}
}
function type(p){
 const v=p.value||""
 if(/^LED|^D\d/.test(p.id)||/指示灯/.test(v))return "led"
 if(/^R/.test(p.id))return "res"
 if(/^C/.test(p.id))return "cap"
 if(/USB|TYPE.?C/i.test(v))return "usb"
 if(/^J|接口$/.test(p.id)||/探头|电机接口|电池接口/.test(v))return "connector"
 if(/按键|SWITCH/.test(v))return "button"
 if(/蜂鸣/.test(v))return "buzzer"
 if(/显示/.test(v))return "display"
 return "ic"
}
function body(kind,p,top,w,d){
 const x=-w/2,y=-d/2
 const height=top?0:kind==="connector"?14:kind==="usb"?11:kind==="ic"?6:4
 const rise=(z,art)=>'<g transform="translate('+(z*.56)+' '+(-z)+')">'+art+'</g>'
 const solid=(paint,side="#11141a",rad=2)=>repeat(top?0:5,k=>rise(height*k/5,r(x,y,w,d,side,rad)))+rise(height,r(x,y,w,d,paint,rad))
 if(["res","cap","led"].includes(kind)){
   const color=kind==="cap"?"#c39457":kind==="led"?"#f8f0d4":"#282831"
   return solid(color,kind==="cap"?"#71522f":"#30343b",1)+rise(height,
     r(x,y,w*.21,d,silver)+r(.29*w,y,w*.21,d,silver)+
     (kind==="led"?r(-w*.2,-d*.31,w*.4,d*.62,"#ffc55a"):kind==="res"?label(0,d*.14,"R",d*.42):""))
 }
 if(kind==="usb")return solid(silver,"#626973",5)+rise(height,
   r(x+7,y+6,6,6,"#6d7379")+r(-x-13,y+6,6,6,"#6d7379"))+
   r(x+.9,-y-height*.63,w-2,height*.94+1,"#303139",5)+r(x+4,-y-height*.53,w-8,height*.68+1,"#080910",4)+r(x+.26*w,-y,w*.55,1.2,gold)
 if(kind==="connector"){
   const n=p.pads?.length||3
   return solid("#e3ddca","#aca99d",2)+rise(height,r(x+3,y+3,w-6,d-6,"#797571")+repeat(n,k=>{
     const cx=x+w*(k+.5)/n
     return r(cx-2,-5,4,10,"#70501e")+r(cx-2,-6,4,4,gold)
   }))
 }
 if(kind==="display")return solid("#182f32")+rise(height,r(x+2,y+2,w-4,d-4,"#0a131d")+label(0,4,"10:28",13,"#d6fffa"))
 if(kind==="button"||kind==="buzzer")return solid(kind==="button"?silver:chip,"#161619",kind==="button"?4:w/2)+rise(height,disk(0,0,d*.37,"#080913")+disk(1,-2,d*.29,kind==="button"?"#d1a05e":"#37343b")+(kind==="buzzer"?disk(1,-2,d*.11,"#111116"):""))
 const code=/^[\w.-]/.test(p.value)?p.value.slice(0,9):/发射|充电模组/.test(p.value)?"TX":/主控/.test(p.value)?"MCU":/驱动/.test(p.value)?"DRV":/时钟/.test(p.value)?"RTC":/稳压/.test(p.value)?"PWR":/无线/.test(p.value)?"RF":"IC"
 return solid(chip)+rise(height,disk(x+4,-y-4,1.55,"#969597")+label(0,2.2,code,Math.min(7,w/(code.length*.76)),"#dad8d8"))
}
export function populationSvg(data,view,labels){
 const {placed,parts}=data,top=view==="top",scale=placed?.39:1
 const dense=parts.filter(p=>!/^[RC]/.test(p.id))
 const cols=Math.max(2,Math.round(Math.sqrt(dense.length*1.46)))
 const count=Math.ceil(dense.length/cols)
 const w=placed?data.board.width*scale:cols*162+44,h=placed?data.board.height*scale:count*113+111
 const defs=[["tin","#82838c","#f6f5f0","#898c91"],["alloy","#c08232","#ffdfa5","#af6524"],["mould","#414049","#272932","#13141b"],["pcb","#35343d","#24232c","#111119"]].map(([id,a,b,c])=>'<linearGradient id="'+id+'" x2=".7" y2="1"><stop stop-color="'+a+'"/><stop offset=".46" stop-color="'+b+'"/><stop offset="1" stop-color="'+c+'"/></linearGradient>').join("")
 const dots=[],sites=[],tracks=[]
 if(placed){
   for(const {via,track:t} of data.copper){
     if(via)dots.push(disk(via.at[0]*scale,h-via.at[1]*scale,via.diameter*scale/2,"#be9159")+disk(via.at[0]*scale,h-via.at[1]*scale,via.drill*scale/2,"#14131c"))
     else if(t.layer===1)tracks.push('<path d="M'+t.points.map(([x,y])=>x*scale+","+(h-y*scale)).join("L")+'" fill="none" stroke="#16151c" stroke-linejoin="round" stroke-width="'+t.width*scale+'"/>')
   }
   for(const p of parts)sites.push({p,x:p.at[0]*scale,y:h-p.at[1]*scale,a:-p.at[2]})
 }else{
   const group=new Map(),ledger=[]
   for(const p of [...dense].sort((a,b)=>a.section.localeCompare(b.section))){
     const j=sites.length
     const site={p,x:78+j%cols*162,y:65+Math.floor(j/cols)*113,a:0,aux:0}
     sites.push(site)
     if(!group.has(p.section))group.set(p.section,[])
     group.get(p.section).push(site)
   }
   for(const p of parts.filter(p=>/^[RC]/.test(p.id))){
     const site=group.get(p.section)?.find(t=>t.aux<2)
     if(site)sites.push({p,x:site.x+67,y:site.y-20+site.aux++*37,a:0})
     else ledger.push(p)
   }
   ledger.forEach((p,j)=>sites.push({p,x:w-41-56*j,y:h-39,a:0}))
 }
 const art=sites.sort((a,b)=>a.y-b.y).map(({p,x,y,a})=>{
   const kind=type(p),small=["cap","res","led"].includes(kind)
   let [bw,bd]=({cap:[28,15],res:[27,14],led:[28,17],usb:[71,51],button:[39,39],buzzer:[42,42],connector:[61,31],display:[76,39]})[kind]||[52,37]
   let pins=""
   if(placed){
     const pads=p.pads
     const bounds=k=>Math.max(...pads.map(t=>Math.abs(t.at[k])+t[k?"height":"width"]/2))*2*scale
     bw=bounds(0)*(small?.8:kind==="ic"?.83:.98)
     bd=bounds(1)*(kind==="ic"?.62:.94)
     pins=pads.map(({at:[u,v],width:b,height:e})=>r((u-b/2)*scale,(-v-e/2)*scale,b*scale,e*scale,gold)+r((u-b*.33)*scale,(-v-e*.4)*scale,b*.66*scale,e*.8*scale,silver)).join("")
   }else if(kind==="ic"||kind==="usb")pins=repeat(6,j=>[-1,1].map(k=>r(-24+j*9,k*21-7,5,14,gold)+r(-23.5+j*9,k*20-7,4,13,silver)).join(""))
   else if(small)pins=r(-bw*.6,-bd*.56,bw*1.2,bd*1.12,gold)
   const pos=data.silk?.[p.id],size=placed?(pos?.fontSize||30)*scale:small?10:12
   const hidden=pos&&Math.abs(pos.x*scale-x)<bw/2&&Math.abs(h-pos.y*scale-y)<bd/2
   const silk=pos&&!hidden?label(pos.x*scale,h-pos.y*scale,p.id,size,"white",'style="text-anchor:start"'):label(hidden?x+bw/2+18:x,hidden?y:y+bd/2+(small?11:20),p.id,size)
   return '<g data-ref="'+esc(p.id)+'" class="module-shape" data-act="position" data-value="'+esc(p.id)+'"><title>'+esc(p.id+" · "+p.value+" · "+p.section)+'</title>'+silk+
    '<g transform="translate('+x+' '+y+') rotate('+a+')"><rect x="'+(-bw/2-4)+'" y="'+(-bd/2-3)+'" width="'+(bw+8)+'" height="'+(bd+6)+'" rx="2" fill="none" stroke="#e0dcd0" stroke-width="1.3"/>'+pins+body(kind,p,top,bw,bd)+'</g></g>'
 }).join("")
 const matrix=top?"":"matrix(.94 -.28 .47 .71 0 0)",width=top?w+50:.94*w+.47*h+54,height=top?h+55:.28*w+.71*h+66
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+[-width/2,-height/2,width,height].join(" ")+'" class="design-svg populated '+(labels?"":"quiet")+'" font-family="IBM Plex Mono,monospace" font-weight="600" aria-label="元件装配示意"><defs>'+defs+'</defs><g transform="'+matrix+' translate('+(-w/2)+' '+(-h/2)+')">'+
 (top?"":repeat(13,k=>r(-(13-k)*.5,13-k,w,h,k<2?"#966632":"#17151d",placed?1:22)))+r(0,0,w,h,"url(#pcb)",placed?1:22)+tracks.join("")+dots.join("")+art+
 (placed?"":label(104,h-33,"WISHBOARD",21)+label(105,h-17,"DESIGN STUDY",9,"#ceb993"))+'</g></svg>'
}
