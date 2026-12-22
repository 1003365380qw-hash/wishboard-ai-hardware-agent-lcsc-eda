import * as T from "./three.module.min.js"

const pi=Math.PI,V=T.Vector3
const plastic=(color,roughness=.4,metalness=.05)=>new T.MeshStandardMaterial({color,roughness,metalness})
function add(parent,geometry,material,x=0,y=0,z=0){
 const obj=new T.Mesh(geometry,material)
 obj.position.set(x,y,z)
 obj.castShadow=!material.transparent
 obj.receiveShadow=true
 parent.add(obj)
 return obj
}
// Parameterize each bevel on a box so the large panels stay planar.
function rounded(w,h,d,r){
 if(!r)return new T.BoxGeometry(w,h,d)
 r=Math.min(r,w/2,h/2,d/2)
 const g=new T.BoxGeometry(2,2,2,10,10,10),a=g.attributes.position,n=g.attributes.normal
 const bevel=v=>Math.sign(v)*Math.max(0,(Math.abs(v)-.2)/.8)
 const point=(v,extent,dir)=>Math.max(-1,Math.min(1,5*v))*(extent/2-r)+r*dir
 const l=new V()
 for(let j=0;j<a.count;j++){
   const x=a.getX(j),y=a.getY(j),z=a.getZ(j)
   l.set(bevel(x),bevel(y),bevel(z)).normalize()
   n.setXYZ(j,l.x,l.y,l.z)
   a.setXYZ(j,point(x,w,l.x),point(y,h,l.y),point(z,d,l.z))
 }
 return g
}
const box=(p,m,x,y,z,w,h,d,r=.04)=>add(p,rounded(w,h,d,r),m,x,y,z)
const cyl=(p,m,x,y,z,r,h,base=r)=>add(p,new T.CylinderGeometry(r,base,h,64),m,x,y,z)
const ring=(p,m,x,y,z,r,w)=>{const a=add(p,new T.TorusGeometry(r,w,10,72),m,x,y,z);a.rotation.x=pi/2;return a}
function cable(p,m,points,r){
 const curve=new T.CatmullRomCurve3(points.map(v=>new V(...v)))
 return add(p,new T.TubeGeometry(curve,48,r,10,false),m)
}
function decal(p,x,y,z,w,h,draw,top=false){
 const surface=document.createElement("canvas")
 surface.width=768;surface.height=Math.round(768*h/w)
 const ctx=surface.getContext("2d")
 ctx.scale(768/w,768/w)
 ctx.textAlign="center";ctx.textBaseline="middle"
 const write=(text,cx,cy,size,color,weight=600)=>{
   ctx.fillStyle=color
   ctx.font=weight+" "+(size*100)+"px Arial"
   ctx.save();ctx.scale(.01,.01);ctx.fillText(text,100*cx,100*cy);ctx.restore()
 }
 draw(write,ctx)
 const map=new T.CanvasTexture(surface)
 map.colorSpace=T.SRGBColorSpace
 const a=add(p,new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}),x,y,z)
 if(top)a.rotation.x=-pi/2
 return a
}
function label(p,x,y,z,w,h,text,color="#37625c",top=false){
 decal(p,x,y,z,w,h,t=>t(text,w/2,h/2,Math.min(h*.84,w/(text.length*.62)),color),top)
}
function sub(group,dy){
 const s=new T.Group()
 s.userData.rise=dy
 group.add(s)
 return s
}
function screen(p,x,y,z,w,h,a,b=""){
 box(p,plastic(0x203639,.26),x,y,z,w+.075,h+.075,.098,.048)
 box(p,plastic(0x091c1e,.15,.18),x,y,z+.042,w,h,.07,.035)
 decal(p,x,y,z+.08,w,h,(t,c)=>{
   if(b){
    t("TEMP",w*.26,h*.25,h*.15,"#b6c9c8");t("O₂   mg/L",w*.74,h*.25,h*.15,"#aacfc8")
    t(a,w*.26,h*.63,h*.34,"#efffff");t(b,w*.74,h*.63,h*.34,"#6bffce")
    c.fillStyle="#426563";c.fillRect(w/2,h*.18,.009,h*.64)
   }else t(a,w*.5,h*.52,Math.min(.61*h,w/(a.length*.7)),"#baffed",500)
 })
}
function feeder(root,s,m){
 const head=sub(root,1.1),body=sub(root,0),cap=sub(root,1.9),lower=sub(root,-.82)
 const {white,teal,edge,dark,metal,black,green}=m
 // Drive housing, soft-gasket seam and front controls.
 box(body,teal,0,-.42,0,4.65,.53,2.28,.24)
 box(body,edge,0,-.259,0,4.64,.19,2.29,.094)
 box(body,white,0,.382,0,4.72,1.32,2.34,.26)
 box(body,white,0,-.118,0,4.71,.25,2.335,.12)
 if(s.screen)screen(body,-.73,.40,1.171,2.44,.91,s.probe?"25.6°":"AUTO",s.oxygen?"6.8":"")
 else label(body,-.69,.35,1.172,2.2,.29,"WishBoard")
 if(s.keys||!s.screen){
   for(let k=0;k<3;k++){
     const x=.91+.46*k
     cyl(body,edge,x,.32,1.171,.195,.042).rotation.x=pi/2
     cyl(body,k===1?teal:white,x,.32,1.21,.173,.074).rotation.x=pi/2
     label(body,x,.32,1.251,.259,.17,["−","OK","+"][k],k===1?"#e2f8f5":"#244443")
   }
 }
 label(body,1.37,.778,1.172,1.24,.178,"WishBoard")
 box(body,green,1.37,-.017,1.168,.29,.049,.024,.012)
 for(let j=0;j<7;j++)box(body,edge,2.36,.38,(j-3)*.14,.012,.46,.043,.006)
 // Hopper, smoked acrylic sleeve, two visible seals and a removable cap.
 const x=-.8
 cyl(body,edge,x,1.041,0,1.062,.084)
 cyl(body,teal,x,1.103,0,1.016,.107)
 cyl(head,metal,x,1.234,0,.91,.225,.74)
 const tint=plastic(0x92cccb,.11,.1)
 Object.assign(tint,{transparent:true,opacity:.3,depthWrite:false,side:T.DoubleSide})
 cyl(head,tint,x,2.046,0,1.015,1.56,.926)
 ring(head,metal,x,1.279,0,.925,.026)
 ring(head,edge,x,2.794,0,1.006,.033)
 const pellets=new T.InstancedMesh(new T.IcosahedronGeometry(.062,0),plastic(0xffffff,.83),3200)
 let seed=572
 const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647}
 for(let n=0;n<pellets.count;n++){
   const a=rand()*2*pi,r=n<1400?.863+.016*rand():Math.sqrt(rand())*.866,d=new T.Object3D()
   d.position.set(x+r*Math.cos(a),1.335+rand()*(.78+.21*(1-r)),r*Math.sin(a))
   d.rotation.set(a,rand()*pi,rand()*pi);d.scale.set(.88+rand()*.56,.7+rand()*.36,.9)
   d.updateMatrix()
   pellets.setMatrixAt(n,d.matrix)
   pellets.setColorAt(n,new T.Color([0xaf6633,0x854524,0xd48140,0x6d3921,0xe39a56][Math.floor(rand()*5)]))
 }
 head.add(pellets)
 cyl(head,plastic(0x824820,.88),x,1.665,0,.801,.702,.801)
 cyl(cap,teal,x,2.862,0,1.053,.12)
 cyl(cap,white,x,2.951,0,1.058,.125)
 ring(cap,white,x,3.001,0,1.023,.035)
 cyl(cap,white,x,3.018,0,1.019,.035)
 label(cap,x,3.037,0,1.34,.24,"WishBoard","#2a625b",true)
 // Feeding chute and tank-rim clamp.
 cyl(lower,teal,x,-.8,0,.85,.37,.55)
 cyl(lower,dark,x,-1.083,0,.558,.25)
 ring(lower,teal,x,-1.202,0,.54,.048)
 cyl(lower,black,x,-1.211,0,.47,.015)
 box(lower,teal,1.123,-.74,-.05,1.27,.28,1.76,.096)
 for(const z of [-.795,.694]){
   box(lower,teal,1.123,-1.519,z,1.27,1.63,.263,.089)
   box(lower,dark,1.123,-1.61,z+(z>0?-.14:.14),1.08,1.18,.062,.028)
 }
 cyl(lower,metal,1.123,-1.74,.464,.117,1.12).rotation.x=pi/2
 cyl(lower,dark,1.123,-1.74,-.125,.4,.1).rotation.x=pi/2
 cyl(lower,edge,1.123,-1.74,1.097,.39,.235).rotation.x=pi/2
 cyl(lower,teal,1.123,-1.74,1.218,.318,.04).rotation.x=pi/2
 for(let j=0;j<23;j++){
   const a=2*pi*j/23
   cyl(lower,teal,1.123+Math.cos(a)*.39,-1.74+Math.sin(a)*.39,1.103,.029,.19).rotation.x=pi/2
 }
 label(lower,1.123,-1.74,1.241,.52,.17,"LOCK","#b3ddce")
 for(let n=0;n<Number(s.probe)+Number(s.oxygen);n++){
   const ox=!!s.oxygen&&(!s.probe||n===1),r=ox?.164:.092
   const u=2.778+n*.555,v=-1.91-n*.224,z=.52-n*.8
   cable(body,dark,[[1.99+n*.16,-.436,-.76],[2.505,-.2,-1],[u,-.235,z-.126],[u,v+.83,z]],.048)
   cyl(body,dark,u,v+.815,z,r*.6,.44)
   cyl(body,teal,u,v+.46,z,r*1.18,.425)
   cyl(body,metal,u,v-.135,z,r,.822)
   cyl(body,ox?dark:metal,u,v-.567,z,r*1.04,.148)
   if(ox)ring(body,green,u,v-.402,z,r,.016)
 }
}

function engineering(root,s,m){
 const {tray,lid,metrics}=s.shell
 const [w,d,t]=metrics.boardMm
 const base=sub(root,-d*.38),cover=sub(root,d*.38),board=sub(root,0)
 for(const [parent,faces,material] of [[base,tray,m.teal],[cover,lid,m.white]]){
   const coords=[]
   for(const p of faces)for(const k of [0,3,6,0,6,9])coords.push(p[k]-w/2,p[k+2],d/2-p[k+1])
   const g=new T.BufferGeometry()
   g.setAttribute("position",new T.Float32BufferAttribute(coords,3))
   g.computeVertexNormals()
   add(parent,g,material)
 }
 // Component bodies are proxies. Origin, lid apertures and seat follow the same mm model as the STL.
 const y=metrics.seatMm+t
 box(board,plastic(0x00694d),0,y-t/2,0,w,t,d,.01)
 for(const [id,[px,py]] of Object.entries(s.layout?.place||{})){
   const x=px*.0254-w/2,z=d/2-py*.0254
   if(id==="J1"){
     box(board,m.metal,x,y+1.63,z,9.4,3.26,7,.48)
     box(board,m.black,x,y+1.63,z+3.51,7.98,2.37,.1,.05)
   }else if(id==="J2"){
     box(board,m.dark,x,y+1.2,z,7.5,2.4,2.75)
     for(const dx of [-2.54,0,2.54])box(board,m.metal,x+dx,y+3.1,z,.64,6.2,.64)
   }else if(/^U/.test(id))box(board,m.dark,x,y+.65,z,id==="U3"?6.6:3,1.3,id==="U3"?4.7:3,.16)
   else box(board,id==="D1"?m.green:m.metal,x,y+.41,z,1.6,.82,.8)
 }
}

function other(root,s,m){
 const {white,teal,dark,metal,edge,green}=m
 const top=sub(root,1.25),base=sub(root,-.48),body=sub(root,0)
 if(s.kind==="cup"){
   cyl(body,white,0,0,0,1.2,4.75,1.04)
   cyl(base,teal,0,-2.423,0,1.048,.21,1.025)
   cyl(body,metal,0,2.395,0,1.191,.145)
   cyl(top,teal,0,2.78,0,1.236,.66)
   ring(top,teal,0,3.091,0,1.172,.062)
   cyl(top,dark,0,3.117,0,1.041,.062)
   if(s.screen)label(top,0,3.15,0,1.66,.6,"36°","#cafff4",true)
   label(body,0,.92,1.201,.82,.145,"WishBoard")
 }else if(s.kind==="clock"){
   box(body,white,0,0,0,4.73,2.69,1.95,.391)
   if(s.screen)screen(body,0,.055,.979,3.98,1.96,"07:30")
   else{
     for(let n=0;n<3;n++)box(body,plastic([0x16ba89,0xf9b44e,0xe15b3d][n],.18),1.08*(n-1),.15,.981,.896,.34,.14,.07)
     label(body,0,-.53,.978,1.8,.234,"WishBoard")
   }
   cyl(top,teal,.95,1.476,0,.62,.31)
   cyl(top,dark,.95,1.649,0,.512,.055)
   box(top,white,.95,1.68,.34,.065,.03,.19)
   box(top,metal,-1.15,1.36,0,1.13,.16,.48,.078)
   box(base,teal,0,-1.366,0,4.09,.29,1.57,.136)
 }else if(s.kind==="plant"){
   box(body,white,0,0,0,3.63,2.266,1.842,.25)
   box(top,teal,0,1.125,0,3.692,.32,1.894,.119)
   if(s.screen)screen(body,0,.03,.932,2,1.24,"61 %")
   else{label(body,0,.12,.924,1.68,.27,"WishBoard");box(body,green,0,-.38,.925,.5,.06,.02)}
   for(const x of [-1.087,-.26])cyl(base,metal,x,-1.33,0,.171,.67)
   cable(body,dark,[[1.43,-.74,-.1],[2.57,-.66,0],[2.89,1.25,.15],[3.6,.78,.29],[3.57,.143,.23]],.066)
   box(base,teal,3.57,-.359,.23,.86,1.32,.43,.121)
   for(const x of [3.316,3.824])box(base,dark,x,-2.16,.23,.238,2.43,.14,.068)
 }else if(s.kind==="scale"){
   box(body,white,0,0,0,4.615,.859,4.88,.253)
   cyl(top,teal,0,.512,-.313,2.1,.17)
   cyl(top,metal,0,.66,-.313,2.18,.18)
   screen(body,0,.002,2.451,2.606,.59,"0.0 g")
   box(base,dark,0,-.478,0,4.23,.182,4.52,.08)
 }else if(s.kind==="light"||s.kind==="disc"){
   cyl(body,dark,0,0,0,1.7,.81)
   cyl(top,white,0,.43,0,1.687,.349)
   ring(top,plastic(s.kind==="light"?0xeb3e28:0x21c89b,.23),0,.606,0,1.499,.145)
   if(s.screen)label(top,0,.606,0,1.835,.444,"24°","#126454",true)
   box(base,teal,0,-.683,0,1.622,.698,1.832,.26)
 }else{
   const w=5,d=Math.min(5,w/s.aspect),pad=s.kind==="pad",y=s.screen?1.41:.81
   box(base,teal,0,-.238,0,w,.61,d,.207)
   box(body,edge,0,.012,0,w-.07,.2,d-.07,.095)
   box(body,white,0,y/2+.067,0,w,y,d,.19)
   box(top,white,0,y+.153,0,w,.274,d,.129)
   if(pad){
    for(let n=0;n<4;n++)box(top,n===3?teal:dark,(n-1.5)*1.074,y+.43,0,.95,.45,1.037,.132)
   }else{
    label(top,-1.1,y+.292,0,1.724,.264,"WishBoard","#24625c",true)
    for(let j=0;j<8;j++)box(top,edge,.65+j*.171,y+.293,0,.063,.02,Math.min(.809,d*.59),.01)
   }
   if(s.screen)screen(body,0,.769,d/2,3.06,.95,"24.8°")
   else{
     box(base,dark,-1.473,-.209,d/2,.86,.31,.042)
     box(base,metal,-1.473,-.21,d/2+.025,.555,.07,.026)
     for(let j=0;j<s.points&&j<4;j++)box(body,green,1.588+j*.198,.418,d/2,.094,.095,.011)
   }
   if(s.keys)cyl(top,teal,0,y+.332,0,.267,.128)
 }
}

function ovoid(root,s,m){
 const upper=sub(root,1.42),core=sub(root,0),base=sub(root,-1.42)
 const skin=plastic(0xb57789,.58,.015),trim=plastic(0x81495c,.46),accent=plastic(0xe7b68d,.27,.6)
 const x=s.wired?-.88:0
 // Revolve the same asymmetric profile for both halves; return along the
 // inside surface so the shell is hollow in the exploded view.
 const profile=(a,b)=>{
   const points=[]
   for(const inner of [false,true])for(let i=0;i<=54;i++){
     const t=a+(b-a)*(inner?54-i:i)/54
     const y=1.38*Math.sin(t)
     const radius=(.965+.14*Math.sin(t))*Math.cos(t)
     points.push(new T.Vector2(Math.max(0,radius-(inner?.074:0)),inner?y*.94:y))
   }
   return new T.LatheGeometry([...points,points[0]],96)
 }
 add(upper,profile(0,pi/2),skin,x)
 add(base,profile(-pi/2,0),skin,x)
 ring(base,trim,x,0,0,.952,.019)
 ring(base,accent,x,-.026,0,.959,.009)
 if(s.motor){
   cyl(core,m.metal,x,.49,0,.375,.67)
   cyl(core,m.dark,x,.155,0,.39,.08)
   cyl(core,accent,x,.924,.123,.223,.185)
   cyl(core,m.metal,x,.91,0,.066,.25)
 }
 if(s.battery){
   cyl(core,plastic(0x477a78),x,-.56,0,.34,.78)
   cyl(core,m.metal,x,-.956,0,.304,.024)
 }
 box(core,m.teal,x,-.07,0,1.23,.065,.75)
 box(core,m.black,x+.49,-.009,.05,.16,.068,.28,.01)
 for(let i=0;i<5;i++)box(core,accent,x-.5,-.032,-.26+.13*i,.124,.02,.059,.008)
 if(!s.wired)return
 cyl(base,trim,x,-1.407,0,.143,.226,.071)
 ring(base,accent,x,-1.355,0,.132,.013)
 const rx=1.41
 cable(base,trim,[[x,-1.49,0],[x+.12,-1.81,.03],[-.38,-1.994,.12],[.48,-2,.15],[1.21,-1.79,.12],[rx,-1.42,.06],[rx,-1.05,.06]],.05)
 const remote=new T.Group()
 base.add(remote);remote.position.set(rx,-.036,.06)
 box(remote,trim,0,0,0,.786,2.19,.457,.227)
 box(remote,skin,0,0,.068,.795,2.16,.405,.2)
 cyl(remote,trim,0,-1.121,0,.111,.166,.064)
 for(const [j,y] of [.435,-.054,-.54].entries()){
   cyl(remote,j===1?accent:trim,0,y,.273,.189,.043).rotation.x=pi/2
   if(j===1){
     ring(remote,m.white,0,y,.301,.07,.012).rotation.x=0
   }else{
     box(remote,m.white,0,y,.301,.168,.019,.014,.006)
     if(j===0)box(remote,m.white,0,y,.301,.019,.168,.014,.006)
   }
 }
 for(let j=0;j<s.levels;j++){
   const px=(j-(s.levels-1)/2)*Math.min(.094,.49/s.levels)
   cyl(remote,j<3?m.white:trim,px,.828,.268,.022,.012).rotation.x=pi/2
 }
}

export function assemble(s){
 const root=new T.Group()
 const m={white:plastic(0xe9eeeb,.38),teal:plastic(0x15524e,.36),edge:plastic(0x1f3435,.39),
   green:plastic(0x26e6a8,.25),metal:plastic(0xabb9ba,.29,.7),dark:plastic(0x1a272a,.43),black:plastic(0x0c1519,.38)}
 if(s.kind==="feeder")feeder(root,s,m)
 else if(s.kind==="ovoid")ovoid(root,s,m)
 else if(s.kind==="engineering")engineering(root,s,m)
 else other(root,s,m)
 return root
}
