import * as T from "./three.module.min.js"
import {printAssembly} from "./print-assembly.js"

function studioEnvironment(){
 const c=document.createElement("canvas")
 c.width=512;c.height=256
 const ctx=c.getContext("2d")
 ctx.fillStyle="#969995";ctx.fillRect(0,0,512,256)
 ctx.fillStyle="#454b4d";ctx.fillRect(0,110,512,36)
 for(const [x,y,w,h] of [[23,6,120,100],[270,40,63,90],[438,59,21,99],[169,74,15,108]]){
   ctx.fillStyle="#fff";ctx.fillRect(x,y,w,h)
 }
 const map=new T.CanvasTexture(c)
 map.colorSpace=T.SRGBColorSpace;map.mapping=T.EquirectangularReflectionMapping
 return map
}

export function buildScene(root,s,previous){
 const canvas=root.querySelector("canvas")
 const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:"low-power"})
 renderer.setPixelRatio(Math.min(devicePixelRatio,2))
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFSoftShadowMap
 renderer.toneMapping=T.ACESFilmicToneMapping
 renderer.toneMappingExposure=1.03
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-5,5,5,-5,.01,100)
 const env=studioEnvironment()
 scene.environment=env;scene.environmentIntensity=.78
 const object=printAssembly(s)
 const ray=new T.Raycaster(),pickables=[]
 object.traverse(node=>{
   if(node.userData.part){
     node.userData.baseColor=node.material.color.clone()
     pickables.push(node)
   }
 })
 function highlight(ids,extra=[]){
   for(const node of pickables){
     const active=ids.includes(node.userData.part)
     const dependency=extra.includes(node.userData.part)
     node.material.color.copy(node.userData.baseColor)
     if(active)node.material.color.lerp(new T.Color("#00836d"),.85)
     else if(dependency)node.material.color.lerp(new T.Color("#d12f39"),.82)
     node.material.emissive.set(active?"#00a889":dependency?"#e42d3b":"#000000")
     node.material.emissiveIntensity=active?.64:dependency?.55:0
   }
   request()
 }
 const pivots=object.children.filter(g=>g.userData.pivot)
 const sweep=s.model.features.find(f=>f.type==="pivot")?.sweep||0
 const hinges=object.children.map(g=>g.userData.hinge).filter(Boolean)
 let swinging=false,tilting=false,phase=0
 for(const pivot of pivots)pivot.position.copy(pivot.userData.pivot)
 const outer=new T.Group()
 outer.add(object);scene.add(outer)
 const bounds=new T.Box3().setFromObject(object),center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
 const scale=5/Math.max(size.x,size.y,size.z)
 object.position.copy(center).multiplyScalar(-scale)
 object.scale.setScalar(scale)
 const key=new T.DirectionalLight(0xfff8ec,2.21)
 key.position.set(-5,8,5);key.castShadow=true
 key.shadow.mapSize.set(1024,1024)
 Object.assign(key.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:.5,far:30})
 key.shadow.camera.updateProjectionMatrix()
 key.shadow.bias=-.00032;key.shadow.normalBias=.012;key.shadow.radius=5
 const rim=new T.DirectionalLight(0xe2f9ff,1.74);rim.position.set(4,5,-5)
 scene.add(key,rim,new T.HemisphereLight(0xe5f6ff,0xabc0ba,.78))
 const floor=new T.Mesh(new T.PlaneGeometry(28,28),new T.ShadowMaterial({opacity:.12,color:0x102d29}))
 floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor)
 const surf=document.createElement("canvas")
 surf.width=surf.height=128
 const ctx=surf.getContext("2d"),grad=ctx.createRadialGradient(64,64,1,64,64,64)
 grad.addColorStop(0,"#10282558");grad.addColorStop(.59,"#10282526");grad.addColorStop(1,"#10282500")
 ctx.fillStyle=grad;ctx.fillRect(0,0,128,128)
 const contact=new T.Mesh(new T.PlaneGeometry(1.42*size.x*scale,1.65*size.z*scale),
   new T.MeshBasicMaterial({transparent:true,map:new T.CanvasTexture(surf),depthWrite:false}))
 contact.rotation.x=-Math.PI/2;scene.add(contact)
 const pi=Math.PI,reduce=matchMedia("(prefers-reduced-motion: reduce)").matches
 const initial={yaw:s.kind==="ovoid"?-.16:s.kind==="feeder"?.44:.52,pitch:s.kind==="ovoid"?.09:s.kind==="engineering"||s.kind==="case"?.57:s.kind==="feeder"?.21:s.kind==="station"?.48:.38}
 let {yaw,pitch}=initial,zoom=1,spin=false,drag=null,frame=0,last=0,split=0,target=0,dead=false
 let w=0,h=0
 const ctl=name=>root.querySelector('[data-value="'+name+'"]')
 const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
 const distance=Math.max(...object.children.map(g=>g.userData.rise))-Math.min(...object.children.map(g=>g.userData.rise))
 function request(){
   if(!dead&&!frame)frame=requestAnimationFrame(draw)
 }
 function draw(now){
   frame=0
   if(dead||!w||!h)return
   const elapsed=clamp((now-last)*.001,0,.055);last=now
   if(spin)yaw+=elapsed*.49
   if(split!==target){
     split+=clamp(target-split,-elapsed*2.15,elapsed*2.15)
     if(reduce)split=target
   }
   const t=split*split*(3-2*split)
   if(swinging){phase+=elapsed*1.35;for(const pivot of pivots)pivot.rotation.y=Math.sin(phase)*sweep*pi/360}
   if(tilting){
     phase+=elapsed*1.35
     const delta=(68.5+13.5*Math.sin(phase)-s.model.parameters.angle)*pi/180
     for(const hinge of hinges)hinge.rotation.x=delta
   }
   const rise=object.children.map(g=>{
     const delta=g.userData.rise*t
     g.position.y=(g.userData.pivot?.y||0)+delta
     g.position.z=(g.userData.pivot?.z||0)+(g.userData.pull||0)*t
     if(g.userData.cord)g.visible=t<.04
     return delta
   })
   const offset=(Math.max(...rise)+Math.min(...rise))/2*scale
   outer.position.y=-offset
   floor.position.y=-size.y*scale/2+Math.min(...rise)*scale-offset-.018
   contact.position.y=floor.position.y+.002
   contact.material.opacity=1-.64*t
   floor.visible=contact.visible=pitch>.015
   const bh=size.y*scale+distance*scale*t,bw=size.x*scale,bd=size.z*scale
   const depth=Math.abs(Math.sin(yaw))*bw+Math.abs(Math.cos(yaw))*bd
   const across=Math.abs(Math.cos(yaw))*bw+Math.abs(Math.sin(yaw))*bd
   const high=bh*Math.cos(pitch)+depth*Math.abs(Math.sin(pitch))
   const aspect=w/h
   const padding=2*Math.min(66,h*.157)
   const height=Math.max(high*h/(h-padding),across*1.25/aspect,3.4)/zoom
   Object.assign(camera,{left:-height*aspect/2,right:height*aspect/2,top:height/2,bottom:-height/2})
   camera.position.set(20*Math.sin(yaw)*Math.cos(pitch),20*Math.sin(pitch),20*Math.cos(yaw)*Math.cos(pitch))
   camera.lookAt(0,0,0);camera.updateProjectionMatrix()
   renderer.render(scene,camera)
   ctl("reset").textContent=Math.round(zoom*100)+"%"
   if(spin||swinging||tilting||split!==target)request()
 }
 function resize(){
   w=root.clientWidth;h=root.clientHeight
   if(!w||!h)return
   renderer.setSize(w,h,false)
   draw(performance.now())
 }
 const observer=new ResizeObserver(resize)
 observer.observe(root)
 const auto=on=>{spin=on;ctl("spin").setAttribute("aria-pressed",String(on))}
 function control(name){
   if(name!=="spin")auto(false)
   if(name==="home"||name==="reset"){yaw=initial.yaw;pitch=initial.pitch;zoom=1}
   if(name==="front"||name==="side"){pitch=.025;yaw=name==="front"?0:pi/2;zoom=1}
   if(name==="spin")auto(!spin)
   if(pivots.length&&name!=="spin"){
     swinging=name==="swivel"&&!swinging
     if(!swinging){for(const pivot of pivots)pivot.rotation.y=0;phase=0}
     ctl("swivel")?.setAttribute("aria-pressed",String(swinging))
   }
   if(hinges.length&&name!=="spin"){
     tilting=name==="pitch"&&!tilting
     if(tilting){
       phase=Math.asin((s.model.parameters.angle-68.5)/13.5)
       if(target){
         target=0;root.dataset.split="false";s.onSplit?.(false)
         ctl("explode").setAttribute("aria-pressed","false")
         ctl("full").setAttribute("aria-pressed","true")
       }
     }else for(const hinge of hinges)hinge.rotation.x=0
     ctl("pitch")?.setAttribute("aria-pressed",String(tilting))
   }
   if(name==="plus"||name==="minus")zoom=clamp(zoom+(name==="plus"?.1:-.1),.45,3)
   if(name==="explode"||name==="full"){
     target=Number(name==="explode")
     root.dataset.split=String(!!target)
     s.onSplit?.(!!target)
     for(const k of ["explode","full"])ctl(k).setAttribute("aria-pressed",String(k===name))
   }
   request()
 }
 canvas.onpointerdown=e=>{
   if(e.button!==0)return
   auto(false)
   canvas.setPointerCapture(e.pointerId)
   drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch}
 }
 canvas.onpointermove=e=>{
   if(drag?.id!==e.pointerId)return
   if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return
   drag.moved=true
   yaw=drag.yaw-(e.clientX-drag.x)*.008;pitch=clamp(drag.pitch+(e.clientY-drag.y)*.008,-1.53,1.53)
   request()
 }
 canvas.onpointerup=e=>{
   if(target&&drag?.id===e.pointerId&&!drag.moved){
     const r=canvas.getBoundingClientRect()
     ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera)
     const hit=ray.intersectObjects(pickables,false)[0]
     if(hit)s.onPick?.(hit.object.userData.part)
   }
   drag=null
 }
 canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null}
 canvas.onwheel=e=>{if(!e.ctrlKey){e.preventDefault();control(e.deltaY<0?"plus":"minus")}}
 canvas.ondblclick=()=>control("home")
 canvas.onkeydown=e=>{
   if(!["ArrowLeft","ArrowRight","ArrowDown","ArrowUp","Home","+","=","-"].includes(e.key))return
   e.preventDefault();auto(false)
   if(e.key.startsWith("Arrow")){
    yaw+=(Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft"))*.15
    pitch=clamp(pitch+(Number(e.key==="ArrowUp")-Number(e.key==="ArrowDown"))*.15,-1.53,1.53)
    request()
   }else control(e.key==="Home"?"home":e.key==="-"?"minus":"plus")
 }
 if(previous){
   yaw=previous.yaw;pitch=previous.pitch;zoom=previous.zoom
   control(previous.target?"explode":"full")
   auto(previous.spin)
 }
 resize()
 return {control,highlight,camera:()=>({yaw,pitch,zoom,target,spin}),dispose(release=true){
   dead=true;cancelAnimationFrame(frame);observer.disconnect()
   scene.traverse(obj=>{
     obj.geometry?.dispose()
     obj.material?.map?.dispose()
     obj.material?.dispose()
     if(obj.isInstancedMesh)obj.dispose()
   })
   key.shadow.dispose();env.dispose();renderer.dispose();if(release)renderer.forceContextLoss()
 }}
}
