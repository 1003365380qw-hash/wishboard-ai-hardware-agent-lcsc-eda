import * as T from "./three.module.min.js"
import {finishes,materialId} from "./print-export.js"
const rad=Math.PI/180
function mesh(g,geometry,color,x,y,z,metalness=.06,roughness=.48){
 const node=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness,metalness}))
 node.position.set(x,z,-y);node.castShadow=node.receiveShadow=true
 g.add(node)
 return node
}
// Split normals at sharp edges. Smooth shading changes no surface positions.
export function surface(p){
 const g=new T.BufferGeometry(),v=p.vertices,t=p.triangles
 g.setAttribute("position",new T.BufferAttribute(v,3));g.setIndex(new T.BufferAttribute(t,1))
 const flat=g.toNonIndexed()
 g.dispose();flat.computeVertexNormals()
 const norm=flat.attributes.normal,adjacent=[],faces=[]
 for(let j=0;j<t.length;j+=3){
   const n=new T.Vector3().fromBufferAttribute(norm,j)
   faces.push(n)
   for(let k=0;k<3;k++)(adjacent[t[j+k]]??=[]).push(n)
 }
 const sum=new T.Vector3()
 for(let j=0;j<t.length;j++){
   const face=faces[Math.floor(j/3)]
   sum.set(0,0,0)
   for(const n of adjacent[t[j]])if(face.dot(n)>.82)sum.add(n)
   sum.normalize();norm.setXYZ(j,sum.x,sum.y,sum.z)
 }
 return flat
}
function panel(g,f,i){
 const c=document.createElement("canvas");c.width=888;c.height=264
 const ctx=c.getContext("2d")
 ctx.fillStyle="#10171d";ctx.fillRect(0,0,c.width,c.height)
 ctx.fillStyle=i.night?"#ffe2b3":"#d8fff4";ctx.textBaseline="middle";ctx.textAlign="center"
 ctx.font="500 173px Consolas,monospace"
 const time=i.time||i.profile==="clock"
 const reading=f.readout||(time?"10:28":i.profile==="scale"?"128 g":i.profile==="plant"?"64 %":i.oxygen?"25°  6.8":"— —")
 ctx.fillText(reading,time&&i.date?300:444,137,800)
 if(time&&i.date){
   ctx.fillStyle="#efdcc2";ctx.font="bold 62px Consolas";ctx.fillText("12/22",707,101)
   ctx.font="36px Segoe UI";ctx.fillText(i.alarm?"ALARM  07:30":"TUE",707,169)
 }
 const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace
 const flat=f.type==="panelTop"
 const screen=new T.Mesh(new T.PlaneGeometry((f.sw||66)+2,(f.sh||22)+2),new T.MeshBasicMaterial({map:texture,toneMapped:false}))
 screen.position.set(f.x,f.z-(flat?.65:0),-f.y-(flat?0:.7));if(flat)screen.rotation.x=-Math.PI/2
 g.add(screen)
}
function wire(g,pts,r,color){
 const path=new T.CatmullRomCurve3(pts.map(([a,b,c])=>new T.Vector3(a,c,-b)))
 mesh(g,new T.TubeGeometry(path,72,r,24),color,0,0,0,0,.56)
}
export function printAssembly(s){
 const {model,intent}=s
 const colors=finishes(model),root=new T.Group()
 const layer=(rise=0,pull=0)=>{const g=new T.Group();g.userData={rise,pull};root.add(g);return g}
 function motion(g,p){
   if(p.pivot){
     const [x,y,z]=p.pivot
     g.userData.pivot=new T.Vector3(x,z,-y)
     for(const child of g.children)child.position.sub(g.userData.pivot)
   }
   if(p.pitchAxis){
     const [x,y,z]=p.pitchAxis,hinge=new T.Group()
     hinge.position.set(x,z,-y)
     if(g.userData.pivot)hinge.position.sub(g.userData.pivot)
     for(const child of [...g.children]){
       child.position.sub(hinge.position)
       hinge.add(child)
     }
     g.add(hinge)
     g.userData.hinge=hinge
   }
 }
 for(const p of model.parts){
   const g=layer(p.rise,p.pull),metal=p.material==="metal"
   const node=mesh(g,surface(p),colors[materialId(p)],0,0,0,metal?.66:.035,metal?.28:s.kind==="ovoid"?.54:.39)
   node.rotation.x=-Math.PI/2
   node.userData.part=p.id
   motion(g,p)
   if(p.material==="glass")Object.assign(node.material,{opacity:.53,transparent:true,depthWrite:false,side:T.DoubleSide})
 }
 for(const f of model.features){
   const {type,x,y,z,a=0,r}=f
   const g=layer(f.rise??(type==="screw"?20:type==="panel"||type==="key"?-32:type==="buds"||f.flush?54:a?73:type==="pivot"?83:0),f.pull)
   function disc(radius,thickness,color,angle=0,offset=0,metal=.27){
     const d=mesh(g,new T.CylinderGeometry(radius,radius,thickness,96),color,x,y,z,metal,.35)
     d.rotation.x=angle*rad;d.translateY(offset)
     return d
   }
   const box=(x,y,z,w,d,h,color)=>mesh(g,new T.BoxGeometry(w,h,d),color,x,y,z)
   if(["watch","phone","buds"].includes(type)){
     const height=f.flush?2.98:type==="buds"?4:6.85
     disc(r-.1,height-.4,"#aca79c",a,height/2-.2,.5)
     disc(r-.65,.42,model.parameters.color==="graphite"?"#3b3e43":"#faf8f3",a,height-.2)
     const ring=mesh(g,new T.TorusGeometry(r*.72,.38,10,80),colors[3],x,y,z,.52)
     ring.rotation.x=(a-90)*rad;ring.translateZ(height+.05)
     disc(1.65,.22,colors[2],a,height+.07)
   }else if(type==="panel"||type==="panelTop")panel(g,f,intent)
   else if(type==="screw")disc(2.86,1.9,"#878b89",0,.96,.65)
   else if(type==="key"||type==="keyTop")disc(2.81,5.6,colors[3],type==="key"?90:0,-1,.63)
   else if(type==="pivot"||type==="topBolt"){
     disc(f.bottom?7.6:3.9,1.6,colors[3],a,f.bottom?-.8:.8,.72)
     motion(g,f)
   }else if(type==="pitchBolt"){
     disc(2,f.span,colors[3],0,0,.7).rotation.z=Math.PI/2
     for(const sign of [-1,1]){
       const cap=disc(3.7,2.8,colors[3],0,0,.7)
       cap.rotation.z=Math.PI/2
       cap.position.x+=sign*(f.span/2+1.4)
     }
     motion(g,f)
   }
   else if(type==="crossBolt"){
     disc(1.42,f.span,colors[3],90,0,.7)
     for(const sign of [-1,1])disc(2.6,1.3,colors[3],90,sign*(f.span/2+.6),.7)
     motion(g,f)
   }
   else if(type==="motor"||type==="cell"){
     disc(r,f.height,type==="motor"?"#a1a6ad":"#467476",0,0,.58)
     disc(.92*r,1.1,"#333840",0,f.height/2)
     if(type==="motor")disc(.48*r,1.7,colors[3],0,f.height/2+1.3).position.x+=r*.32
   }else if(type==="board"){
     box(0,0,0,r*1.68,r,1.1,"#245552")
     box(-r*.25,0,.9,r*.55,r*.54,.8,"#202425")
     for(let j=-2;j<=2;j++)box(.58*r,j*1.55,.66,2,.85,.25,"#c69853")
   }else if(type==="lightpipe"){
     const led=disc(r,1.6,f.lit?"#fff5e0":colors[2],90,-.74)
     if(f.lit)led.material.emissive.set("#fbe7bb")
   }else if(type==="cord"){
     const b=f.end
     wire(g,[[0,0,z+1],[0,0,z-2],[b*.1,-1,z-9],[b*.46,-2,z-12],[b*.88,-1,z-9],[b,0,z-3],[b,0,z+1]],r,colors[2])
     g.userData.cord=true
   }else if(["soil","temperature","oxygen"].includes(type)){
     const dx=type==="oxygen"?53:27
     wire(g,[[x-1,y,z],[x+9,y,z],[x+dx,y,z-6],[x+dx,y,z-26]],1.55,colors[2])
     if(type==="soil"){
       box(x+dx,y,z-37,15,5,22,colors[2])
       for(const dir of [-1,1])box(x+dx+dir*4,y,z-64,3.5,1.6,32,"#899889")
     }else{
       mesh(g,new T.CylinderGeometry(4,4,13,48),colors[2],x+dx,y,z-32)
       mesh(g,new T.CylinderGeometry(3,3,27,48),"#abb3bd",x+dx,y,z-52,.6)
     }
   }else if(type==="pcb"){
     const [w,d,t]=intent.engineering.metrics.boardMm
     box(w/2,d/2,z+t/2,w,d,t,"#19594f")
     for(const [id,[px,py]] of Object.entries(s.layout?.place||{})){
       const x=px*.0254,y=py*.0254
       if(id==="J1")box(x,y,z+t+1.63,9.4,7,3.26,"#acb4b1")
       else if(id==="J2"){
         box(x,y,z+t+1.2,7.5,2.75,2.4,"#223334")
         for(const dx of [-2.54,0,2.54])box(x+dx,y,z+t+3.1,.64,.64,6.2,"#b5925a")
       }else if(/^U/.test(id))box(x,y,z+t+.65,id==="U3"?6.6:3,id==="U3"?4.7:3,1.3,"#233")
       else box(x,y,z+t+.41,1.6,.82,.8,"#b5ae95")
     }
   }
 }
 return root
}
