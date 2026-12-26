// Millimetres, right handed, +Z is up. Never tessellate the decorative scene.
import init from "./manifold.js"
import {dimensionValues} from "./product-intent.js"
import {handheld} from "./form-handheld.js"
import {flushDock,swivelStand} from "./form-dock.js"
import {modules,vessel,engineeringModel} from "./form-modules.js"
import {inspectAssembly} from "./product-contract.js"
import {applySolids} from "./solid-edit.js"
let ready
async function kernel(){
 if(!ready)ready=init().then(m=>{m.setup();return m.Manifold})
 return ready
}
export function checkMesh(positions,indices){
 const edges=new Map()
 let volume=0
 if(!indices.length||indices.length%3||positions.length%3||!positions.every(Number.isFinite))throw Error("网格数据不完整")
 for(let j=0;j<indices.length;j+=3){
   const A=indices[j],B=indices[j+1],C=indices[j+2]
   for(const [u,v] of [[A,B],[B,C],[C,A]]){
     if(u===v||u*3>=positions.length)throw Error("存在无效三角面")
     const key=Math.min(u,v)*positions.length+Math.max(u,v)
     const e=edges.get(key)||0
     if(e===2||e===(u<v?1:-1))throw Error("网格存在重面或方向错误")
     edges.set(key,e===0?(u<v?1:-1):2)
   }
   const [a,b,c]=[A*3,B*3,C*3],p=positions
   const ab=[0,1,2].map(k=>p[b+k]-p[a+k]),ac=[0,1,2].map(k=>p[c+k]-p[a+k])
   const nx=ab[1]*ac[2]-ab[2]*ac[1],ny=ab[2]*ac[0]-ab[0]*ac[2],nz=ab[0]*ac[1]-ab[1]*ac[0]
   if(!(nx*nx+ny*ny+nz*nz>1e-18))throw Error("存在零面积三角面")
   volume+=(p[a]*nx+p[a+1]*ny+p[a+2]*nz)/6
 }
 if(!Number.isFinite(volume)||volume<=0||[...edges.values()].some(e=>e!==2))throw Error("网格未闭合或法向错误")
 return volume
}
export async function generateModel(intent,edits={}){
 if(intent.engineering)return inspectAssembly(intent,engineeringModel(intent.engineering,checkMesh))
 const p=dimensionValues(intent,edits),M=await kernel(),pool=[]
 const keep=o=>{pool.push(o);return o}
 const move=(o,x,y,z)=>keep(o.translate([x,y,z]))
 const rotate=(o,angle)=>keep(o.rotate(angle))
 const block=(x,y,z,w,d,h)=>move(keep(M.cube([w,d,h],true)),x,y,z+h/2)
 const disk=(x,y,z,r,h,n=56)=>move(keep(M.cylinder(h,r,r,n)),x,y,z)
 const join=(...shapes)=>keep(M.union(shapes))
 const cut=(shape,...tools)=>keep(M.difference([shape,...tools]))
 const rounded=(x,y,z,w,d,h,r)=>{
   r=Math.min(r,w/2,d/2)
   return keep(M.hull([-1,1].flatMap(a=>[-1,1].map(b=>disk(x+a*(w/2-r),y+b*(d/2-r),z,r,h,32)))))
 }
 const flipY=(o,y,z)=>move(rotate(o,[90,0,0]),0,y,z)
 const flipX=(o,x,z)=>move(rotate(o,[0,90,0]),x,0,z)
 const {width:w,depth:d,height:h,clearance:g,wall:t}=p
 const deck=6,H=h-deck,holes=[],items=[],features=[]
 const part=(id,name,solid,material,rise,printAxis="z",meta={})=>items.push({id,name,solid,material,rise,printAxis,...meta})
 const feature=(type,x,y,z,extra={})=>features.push({type,x,y,z,...extra})
 const fillet=(x,y,z,w,d,h,r)=>{
   r=Math.min(w/2,d/2,h/2,r)
   const corner=keep(M.sphere(r,24)),offset=l=>[...new Set([l/2-r,r-l/2])]
   return keep(M.hull(offset(w).flatMap(dx=>offset(d).flatMap(dy=>offset(h).map(dz=>move(corner,x+dx,y+dy,z+dz))))))
 }
 const c={i:intent,p,M,keep,move,rotate,block,disk,join,cut,part,feature,rounded,fillet,holes}
 const rr=Math.min(14,w*.14,d*.17)
 function radius(id){
   const r=intent.local?.[id]?.corner??rr
   if(!Number.isFinite(r)||r<2||r>Math.min(14,w/2,d/2))throw Error("外壳圆角超出可用范围")
   return r
 }
 function body(){
  const disc=intent.kind==="disc"
  if(disc&&(w<Math.hypot(...intent.board)+20||w<(intent.screen?100:62)))throw Error("直径不足，需给板角和面板留出间隙")
  const surface=(z,height,inset=0)=>{
    if(disc)return disk(0,0,z,w/2-inset,height,96)
    const cornerRadius=radius(inset?"deck":"base")
    const r=cornerRadius-inset,b=Math.min(1.65,t*.68,height*.29)
    const profile=[[0,z],[r-b,z]]
    for(let k=1;k<=5;k++)profile.push([r-b+b*Math.sin(k*Math.PI/10),z+b-b*Math.cos(k*Math.PI/10)])
    for(let k=5;k>=0;k--)profile.push([r-b+b*Math.sin(k*Math.PI/10),z+height-b+b*Math.cos(k*Math.PI/10)])
    profile.push([0,z+height])
    const corner=keep(M.revolve([profile],56))
    return keep(M.hull([-1,1].flatMap(a=>[-1,1].map(b=>move(corner,a*(w/2-cornerRadius),b*(d/2-cornerRadius),0)))))
  }
  // Change the outline upstream of hollowing, bosses and all port cuts.
  const inner=disc?disk(0,0,t,w/2-t,H,96):radius("base")<=t?
    block(0,0,t,w-2*t,d-2*t,H):rounded(0,0,t,w-2*t,d-2*t,H,radius("base")-t)
  let tray=cut(surface(0,H),inner)
  const tools=[]
  const screws=[-1,1].flatMap(a=>[-1,1].map(b=>[a*(disc?(w/2-7)*.707:w/2-8),b*(disc?(d/2-7)*.707:d/2-8)]))
  for(const [x,y] of screws){
   tray=join(tray,disk(x,y,t-.5,4.6,H-t+.5,28))
   tools.push(disk(x,y,H-12,1.3,14,28))
   holes.push(disk(x,y,H-1,1.7,deck+2,28),disk(x,y,h-2,3.2,3,32))
   feature("screw",x,y,h-2)
  }
  if(intent.usb){
   tools.push(flipY(rounded(0,0,-8,12,6,16,2.4),d/2,H*.49))
   feature("input",0,d/2,H*.49)
  }
  if(intent.outlet){
   tools.push(flipX(rounded(0,0,-7,6.8,13,14,2.8),w/2,H*.48))
   feature("output",w/2,0,H*.48)
  }
  if(intent.screen){
   if(disc){
     holes.push(rounded(0,0,H-1,66,22,deck+2,3))
     feature("panelTop",0,0,h)
   }else{
     const sw=Math.min(78,w-32),sh=Math.min(H-2*t-1,21)
     tools.push(flipY(rounded(0,0,-8,sw,sh,16,3),-d/2,H/2))
     feature("panel",0,-d/2,H/2,{sw,sh})
   }
  }
  if(intent.ctl&&intent.profile!=="pad"){
   const count=intent.controlCount??3
   const side=w>=166&&56+5*(count-1)<=w/2-15&&(!intent.screen||56-5*(count-1)>=44)
   const span=side?(count-1)*10:(count-1)*11
   if(!Number.isSafeInteger(count)||count<1||count>24||!side&&span>(disc?w*.68:w-34))
     throw Error("按键开孔空间不足，请调整外壳宽度或按键布局")
   for(let j=0;j<count;j++){
     const at=(side?56:0)+j*(side?10:11)-span/2
     if(side){
       tools.push(flipY(disk(at,0,-7,3.15,14,28),-d/2,H/2))
       feature("key",at,-d/2,H/2)
     }else{
       const y=disc?-d*.24:-d/2+10
       holes.push(disk(at,y,H-1,3.15,deck+2,28));feature("keyTop",at,y,h)
     }
   }
  }
  if(intent.ventilation&&!disc){
   for(let j=-3;j<=3;j++)tools.push(flipX(rounded(0,j*4,-8,Math.min(13,H-9),1.8,16,.8),-w/2,H/2))
  }
  modules(c,tools)
  tray=cut(tray,...tools)
  part("base","底壳",tray,"body",-32)
  if(intent.enabled)docking()
  const lid=surface(H,deck,.18)
  part("deck","可拆上盖",holes.length?cut(lid,...holes):lid,"lid",0)
 }
 function docking(){
   const {phone,buds,watch,tablet}=intent
   const row=(phone?78:0)+(buds?72:0)+(watch?50:0)
   let left=-row/2
   const y=tablet?-d/2+46:0
   function mount(x,y,o,slot=false){
     // Rectangular locator and 2 x M3 pilot holes. Support feet bolt up from below.
     const tongue=rounded(x,y,h-3,18,10,4,2)
     holes.push(rounded(x,y,h-3.15,18+g*2,10+g*2,4,2+g))
     const drill=[]
     for(const dx of [-5.5,5.5]){
       holes.push(disk(x+dx,y,H-1,1.7,deck+2,24))
       drill.push(disk(x+dx,y,h-4,1.25,7.7,24))
     }
     if(slot)holes.push(rounded(x,y-15,H-1,15,7,deck+2,2))
     return cut(join(o,tongue),...drill)
   }
   function puck(x,r,small){
     if(intent.flat)return flushDock(c,x,y,r,small?"wrist":"handset",small?"平放手表托":"平放手机托",small?"watch":"phone")
     const z=h+(small?46:76),a=small?37:67
     const turn=o=>move(rotate(o,[a,0,0]),x,y,z)
     const foot=rounded(x,y,h,small?32:40,21,5,5)
     const arm=rounded(x,y+5,h+3,small?14:19,9,z-h-3,4)
     const face=turn(disk(0,0,-6,r+4.6,12,80))
     const seat=turn(disk(0,0,.15,r+g,10,80))
     const thru=turn(disk(0,0,-26,6.4,30,48))
     const port=cut(join(arm,foot,face),seat,thru)
     part(small?"wrist":"handset",small?"手表充电托":"手机磁吸托",mount(x,y,port,true), "trim",42)
     feature(small?"watch":"phone",x,y,z,{r,a})
   }
   if(phone){puck(left+39,p.phoneD/2,false);left+=78}
   if(buds&&intent.flat){flushDock(c,left+36,y,19,"earbuds","平放耳机托","buds");left+=72}
   else if(buds){
     const x=left+36
     const foot=rounded(x,y,h,67,54,9,14)
     const recess=rounded(x,y,h+4,60+2*g,46+2*g,7,11)
     const port=rounded(x,y+13,h-1,13,7,12,2)
     holes.push(rounded(x,y+13,H-1,13,7,deck+2,2))
     part("earbuds","耳机充电托",mount(x,y,cut(foot,recess,port)),"trim",28)
     feature("buds",x,y,h+4);left+=72
   }
   if(watch)puck(left+25,p.watchD/2,true)
   if(tablet){
     const oy=row?d/2-33:0
     if(intent.high)return swivelStand(c,oy)
     // A replaceable angled comb, two independent feet with a clear cable path between them.
     const tilt=(90-p.angle)*Math.PI/180,rise=65,dy=Math.tan(tilt)
     const gap=(p.slot+g*2)/Math.cos(tilt),lead=1-gap
     const toe=Math.min(-27,lead-7)
     const profile=[[toe,0],[23,0],[23,5],[9+dy*(rise-5),rise],[1+dy*(rise-5),rise],
       [1,5],[lead,5],[lead+dy*10,15],[lead-5+dy*10,15],[lead-5,5],[toe,5]]
     for(const dir of [-1,1]){
       const x=dir*Math.min(w*.24,48)
       const stand=move(rotate(keep(M.extrude([profile],30)),[90,0,90]),x-15,oy,h)
       part(dir<0?"stand-l":"stand-r",dir<0?"平板左支架":"平板右支架",mount(x,oy,stand),"lid",55,"x")
     }
     feature("tablet",0,oy+1,h+5,{angle:p.angle,slot:p.slot})
   }
 }
 try{
   if(intent.kind==="ovoid")handheld(c);else if(intent.kind==="cup")vessel(c);else body()
   applySolids(c,items,intent.operations)
   for(const item of items){
     const patch=intent.local?.[item.id]
     if(!patch)continue
     if(patch.color){
       if(!/^#[a-f\d]{6}$/i.test(patch.color))throw Error("零件颜色无效")
       item.finish=patch.color
     }
     const scale=["x","y","z"].map(k=>patch[k]??1)
     if(scale.some(v=>v!==1)){
       if(!scale.every(v=>Number.isFinite(v)&&v>=.8&&v<=1.2))throw Error("局部尺寸超出可调整范围")
       const {min,max}=item.solid.boundingBox()
       const offset=scale.map((v,k)=>(1-v)*(k===2?min[k]:(min[k]+max[k])/2))
       item.solid=move(keep(item.solid.scale(scale)),...offset)
     }
   }
   const parts=items.map(({solid,...meta})=>{
     if(solid.status()!=="NoError"||solid.isEmpty())throw Error(meta.name+"实体生成失败")
     const pieces=solid.decompose();pieces.forEach(keep)
     if(pieces.length!==1)throw Error(meta.name+"存在脱离主体的结构")
     const mesh=solid.getMesh()
     const vertices=mesh.vertProperties.slice(),triangles=mesh.triVerts.slice()
     const volume=checkMesh(vertices,triangles)
     if(Math.abs(volume-solid.volume())>Math.max(.02,volume*.0001))throw Error("回读体积不符")
     const {min,max}=solid.boundingBox()
     return {...meta,vertices,triangles,volume,min,max}
   })
   for(let k=0;k<items.length;k++)for(let l=0;l<k;l++){
     const a=parts[k],b=parts[l]
     if(a.min.some((v,j)=>v>=b.max[j]-1e-5||b.min[j]>=a.max[j]-1e-5))continue
     const intersection=keep(items[k].solid.intersect(items[l].solid))
     if(intersection.status()!=="NoError"||intersection.volume()>.001)throw Error(a.name+"与"+b.name+"有干涉，请调整尺寸")
   }
   // Sample pitch independently from base yaw, including both travel ends.
   // Check the final edited solids, including attached CAD parts.
   for(const moving of items.filter(v=>v.pitchAxis)){
     const [x,y,z]=moving.pitchAxis
     const centered=move(moving.solid,-x,-y,-z)
     for(let angle=55;angle<=82;angle+=3){
       if(angle===p.angle)continue
       const pos=move(rotate(centered,[angle-p.angle,0,0]),x,y,z)
       const b=pos.boundingBox()
       for(const [j,other] of items.entries()){
         if(other.pitchAxis||b.min.some((v,k)=>v>=parts[j].max[k]||b.max[k]<=parts[j].min[k]))continue
         const overlap=keep(pos.intersect(other.solid))
         if(overlap.status()!=="NoError"||overlap.volume()>.001)throw Error(moving.name+"俯仰至 "+angle+"° 时与"+other.name+"干涉，请调整接头或间隙")
       }
     }
   }
   if(intent.rotate)for(const moving of items.filter(v=>v.pivot)){
     const [x,y]=moving.pivot
     const centered=move(moving.solid,-x,-y,0)
     const b=moving.solid.boundingBox()
     const obstacles=items.filter((v,j)=>!v.pivot&&parts[j].max[2]>b.min[2]+1e-5&&parts[j].min[2]<b.max[2]-1e-5)
     if(!obstacles.length)continue
     for(let k=-9;k<=9;k++){
       if(!k)continue
       const pos=move(rotate(centered,[0,0,p.sweep*k/18]),x,y,0)
       for(const other of obstacles){
         const overlap=keep(pos.intersect(other.solid))
         if(overlap.status()!=="NoError"||overlap.volume()>.001)throw Error(moving.name+"转动时与"+other.name+"干涉，请检查转轴和限位槽")
       }
     }
   }
   const dimensions=[0,1,2].map(i=>Math.round(10*(Math.max(...parts.map(r=>r.max[i]))-Math.min(...parts.map(r=>r.min[i]))))/10)
   return inspectAssembly(intent,{parts,features,dimensions,parameters:p,version:2})
 }finally{for(const o of pool.reverse())o.delete()}
}
