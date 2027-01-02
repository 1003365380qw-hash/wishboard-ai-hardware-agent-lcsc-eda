// Only the validated shell meshes are exported. Illustrative devices stay in the viewer.
const enc=s=>new TextEncoder().encode(s)
function concat(arrays){
 const out=new Uint8Array(arrays.reduce((n,a)=>n+a.byteLength,0))
 let pos=0
 for(const a of arrays){out.set(a,pos);pos+=a.byteLength}
 return out
}
function header(...values){
 const a=new Uint8Array(values.length*4),d=new DataView(a.buffer)
 values.forEach((n,i)=>d.setUint32(4*i,n,true))
 return a
}
const crcTable=Array.from({length:256},(_,i)=>{
 for(let b=0;b<8;b++)i=(i>>>1)^((i&1)?0xedb88320:0)
 return i
})
function archive(files){
 const local=[],central=[]
 let offset=0
 for(const [name,data] of Object.entries(files)){
   const n=enc(name),l=data.length
   let crc=-1
   for(const b of data)crc=(crc>>>8)^crcTable[(crc^b)&255]
   const common=concat([header(20,0),new Uint8Array([33,0]),header((crc^-1)>>>0,l,l,n.length)])
   // Combine 16-bit fields with their neighbours. DOS date 1980-01-01.
   const f=concat([header(0x04034b50),common,n])
   local.push(f,data)
   central.push(concat([header(0x02014b50),new Uint8Array([20,0]),common,new Uint8Array(2),header(0,0,offset),n]))
   offset+=f.length+l
 }
 const cd=concat(central)
 return concat([...local,cd,header(0x06054b50,0,central.length*65537,cd.length,offset),new Uint8Array(2)])
}
import {platePlan,partBounds} from "./print-plates.js"
export function bed(p){
 const v=p.vertices,axis=p.printAxis,data=new Float32Array(v.length)
 for(let k=0;k<v.length;k+=3){
   const [x,y,z]=[v[k],v[k+1],v[k+2]]
   data.set(axis==="x"?[-z,y,x]:axis==="-z"?[x,-y,-z]:axis==="y"?[x,-z,y]:axis==="-y"?[x,z,-y]:[x,y,z],k)
 }
 const min=[Infinity,Infinity,Infinity],max=min.map(a=>-a)
 data.forEach((v,k)=>{min[k%3]=Math.min(min[k%3],v);max[k%3]=Math.max(max[k%3],v)})
 data.forEach((v,k)=>data[k]=v-min[k%3])
 return {data,width:max[0]-min[0],depth:max[1]-min[1]}
}
export function stl(p){
 const {data:v}=bed(p),count=p.triangles.length/3
 const out=new Uint8Array(84+count*50),d=new DataView(out.buffer)
 out.set(enc("WishBoard mm "+p.id))
 d.setUint32(80,count,true)
 for(let j=0;j<count;j++){
   const [a,b,c]=p.triangles.slice(j*3,j*3+3).map(x=>x*3)
   const [u,s,t]=[0,1,2].map(k=>v[b+k]-v[a+k]),[x,y,z]=[0,1,2].map(k=>v[c+k]-v[a+k])
   const n=[s*z-t*y,t*x-u*z,u*y-s*x],l=Math.hypot(...n)
   if(!l)throw Error("打印朝向变换后存在无效面")
   let at=84+50*j
   for(const f of [...n.map(t=>t/l),...v.slice(a,a+3),...v.slice(b,b+3),...v.slice(c,c+3)]){
     d.setFloat32(at,f,true);at+=4
   }
 }
 return out
}
export function threeMF(model,placements){
 const objects=[],build=[]
 let x=0,y=0,row=0
 for(const [i,p] of model.parts.entries()){
   const {data:v,width,depth}=bed(p),t=p.triangles,b=[],f=[]
   const pos=placements?.[i]
   if(pos?.rotate)for(let k=0;k<v.length;k+=3){
     const x0=v[k]
     v[k]=Math.max(0,depth-v[k+1]);v[k+1]=x0
   }
   for(let k=0;k<v.length;k+=3)b.push('<vertex x="'+v[k]+'" y="'+v[k+1]+'" z="'+v[k+2]+'"/>')
   for(let k=0;k<t.length;k+=3)f.push('<triangle v1="'+t[k]+'" v2="'+t[k+1]+'" v3="'+t[k+2]+'"/>')
   objects.push('<object id="'+(i+1)+'" name="'+p.id+'" type="model" pid="99" pindex="'+materialId(p)+'"><mesh><vertices>'+b.join("")+'</vertices><triangles>'+f.join("")+'</triangles></mesh></object>')
   if(pos){x=pos.x;y=pos.y}
   else if(x&&x+width>280){x=0;y+=row+8;row=0}
   build.push('<item objectid="'+(i+1)+'" transform="1 0 0 0 1 0 0 0 1 '+x+' '+y+' 0"/>')
   x+=Math.ceil(width)+8;row=Math.max(row,Math.ceil(depth))
 }
 const colors=finishes(model).map((hex,j)=>'<base name="finish-'+j+'" displaycolor="'+hex.toUpperCase()+'"/>').join("")
 return archive({
  "[Content_Types].xml":enc('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
  "_rels/.rels":enc('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
  "3D/3dmodel.model":enc('<model unit="millimeter" xml:lang="zh-CN" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="99">'+colors+'</basematerials>'+objects.join("")+'</resources><build>'+build.join("")+'</build></model>')
 })
}
export const palettes={pearl:["#eeeae1","#cdc8bd","#454f54","#c2a275"],graphite:["#474951","#22252d","#191c22","#adaaa5"],
 rose:["#c78397","#bc7c90","#85435b","#deb381"],marine:["#89afc4","#325772","#202f46","#b1bcc1"],sage:["#b2c7b9","#80a097","#274e48","#cba276"]}
for(const palette of Object.values(palettes))palette.push("#8ab4bc","#de493e")
export const finishes=model=>[...palettes[model.parameters.color],...(model.finishes||[])]
export const materialId=p=>p.finishIndex??["lid","body","trim","metal","glass","signal"].indexOf(p.material)
export function glb(model){
 const binary=[],doc={asset:{version:"2.0",generator:"WishBoard"},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],bufferViews:[],accessors:[],buffers:[],materials:[]}
 let offset=0
 for(const hex of finishes(model)){
   const rgb=hex.slice(1).match(/../g).map(x=>Math.pow(parseInt(x,16)/255,2.2))
   doc.materials.push({pbrMetallicRoughness:{baseColorFactor:[...rgb,1],metallicFactor:.14,roughnessFactor:.52}})
 }
 function write(data,isPos,extra={}){
   const id=doc.bufferViews.length
   doc.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.byteLength,target:isPos?34962:34963})
   doc.accessors.push({bufferView:id,componentType:isPos?5126:5125,type:isPos?"VEC3":"SCALAR",count:data.length/(isPos?3:1),...extra})
   offset+=data.byteLength
   binary.push(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
   return id
 }
 for(const [i,p] of model.parts.entries()){
   const v=p.vertices,data=new Float32Array(v.length),min=[Infinity,Infinity,Infinity],max=min.map(a=>-a)
   for(let j=0;j<v.length;j+=3)data.set([v[j]/1000,v[j+2]/1000,-v[j+1]/1000],j)
   data.forEach((v,j)=>{min[j%3]=Math.min(min[j%3],v);max[j%3]=Math.max(max[j%3],v)})
   doc.scenes[0].nodes.push(i);doc.nodes.push({name:p.name,mesh:i})
   doc.meshes.push({name:p.id,primitives:[{attributes:{POSITION:write(data,true,{min,max})},indices:write(p.triangles,false),material:materialId(p)}]})
 }
 doc.buffers.push({byteLength:offset})
 const json=enc(JSON.stringify(doc)),pad=new Uint8Array((4-json.length%4)%4).fill(32),n=json.length+pad.length
 return concat([header(0x46546c67,2,28+n+offset,n,0x4e4f534a),json,pad,header(offset,0x004e4942),...binary])
}
export function plateFiles(model,dimensions){
 const plan=platePlan(model.parts,dimensions)
 if(plan.oversize.length)throw Error(plan.oversize.map(p=>p.name).join("、")+"超出可用成型空间")
 const files={"plates.json":enc(JSON.stringify({...plan,units:"mm"},null,2))}
 plan.plates.forEach((plate,j)=>{
   const parts=plate.map(pos=>model.parts.find(p=>p.id===pos.id))
   files["plate-"+(j+1)+".3mf"]=threeMF({...model,parts},plate)
 })
 return archive(files)
}
export function printFiles(model,format){
 if(format==="glb")return glb(model)
 if(format==="3mf")return threeMF(model)
 const {version,parameters,dimensions,parts}=model
 const metadata={version,units:"mm",parameters,dimensions,external:model.external,audit:model.audit,parts:parts.map(p=>({id:p.id,name:p.name,volume:p.volume,
   assemblyMin:p.min,assemblyMax:p.max,printAxis:p.printAxis,printDimensions:partBounds(p)}))}
 const files={"dimensions.json":enc(JSON.stringify(metadata,null,2)),
   "README.txt":enc("WishBoard 结构试样 · 毫米\n按设备幅面分别排版并检查支撑、配合、紧固与稳定性。请先试印接口。展示配件、电子件和紧固件不含在打印件中。未做强度、防水、安全或功能验证。\n")}
 for(const p of parts)files[p.id+".stl"]=stl(p)
 return archive(files)
}
