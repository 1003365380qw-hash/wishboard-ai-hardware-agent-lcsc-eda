import * as T from "./three.module.min.js"
import {palettes,materialId} from "./print-export.js"
const rad=Math.PI/180
function mesh(g,geometry,color,x,y,z,metalness=.12){
 const node=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.44,metalness}))
 node.position.set(x,z,-y);node.castShadow=node.receiveShadow=true
 g.add(node)
 return node
}
function label(g,f,i){
 const c=document.createElement("canvas");c.width=768;c.height=212
 const ctx=c.getContext("2d")
 ctx.fillStyle="#0b1718";ctx.fillRect(0,0,768,212)
 ctx.fillStyle=i.night?"#b4dbbd":"#e9ffea";ctx.textBaseline="middle";ctx.textAlign="center"
 ctx.font="600 164px Consolas,monospace"
 ctx.fillText(i.time?"10:28":i.profile==="scale"?"128 g":"— —",i.date?275:384,113)
 if(i.date){
   ctx.font="bold 52px Consolas";ctx.fillText("12/22",622,82)
   ctx.font="31px Segoe UI";ctx.fillText(i.alarm?"ALARM  07:30":"TUE",625,145)
 }
 const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace
 const flat=f.type==="panelTop"
 const panel=new T.Mesh(new T.PlaneGeometry((f.sw||66)+1,(f.sh||22)+1),new T.MeshBasicMaterial({map:texture,toneMapped:false}))
 panel.position.set(f.x,f.z-(flat?.5:0),-f.y-(flat?0:.5));if(flat)panel.rotation.x=-Math.PI/2
 g.add(panel)
}
export function printAssembly(s){
 const {model,showParts,intent}=s
 const colors=palettes[model.parameters.color],root=new T.Group()
 const layer=rise=>{const g=new T.Group();g.userData.rise=rise;root.add(g);return g}
 for(const p of model.parts){
   const geo=new T.BufferGeometry()
   geo.setAttribute("position",new T.BufferAttribute(p.vertices,3));geo.setIndex(new T.BufferAttribute(p.triangles,1))
   const flat=geo.toNonIndexed();flat.rotateX(-Math.PI/2);flat.computeVertexNormals();geo.dispose()
   mesh(layer(p.rise),flat,colors[materialId(p)],0,0,0,p.material==="trim"?.39:.08)
 }
 if(!showParts)return root
 for(const f of model.features){
   const {type,x,y,z,a,r}=f
   const g=layer(type==="screw"?20:type==="panel"||type==="key"?-30:type==="buds"?50:a?75:0)
   function disc(radius,thickness,color,angle=0,offset=0,metal=.3){
     const d=mesh(g,new T.CylinderGeometry(radius,radius,thickness,72),color,x,y,z,metal)
     d.rotation.x=angle*rad;d.translateY(offset)
   }
   if(type==="watch"||type==="phone"){
     disc(r-.15,6,"#adb5ad",a,3.2,.65);disc(r-1,1,"#f8f6ed",a,6.45)
     const ring=mesh(g,new T.TorusGeometry(r*.71,.52,8,80),"#a2b1a7",x,y,z)
     ring.rotation.x=(a-90)*rad;ring.translateZ(6.94)
     disc(2.4,1,"#4b8571",a,6.6)
   }else if(type==="buds"){
     disc(19,3.6,"#dfdfda",0,1.85);disc(16.2,1,"#fffef6",0,3.4)
     disc(2,1,"#5f927d",0,3.62)
   }else if(type==="panel"||type==="panelTop")label(g,f,intent)
   else if(type==="screw")disc(2.86,1.9,"#889590",0,.96,.65)
   else if(type==="key"||type==="keyTop")disc(2.81,5.6,"#acbbb3",type==="key"?90:0,-1,.72)
 }
 return root
}
