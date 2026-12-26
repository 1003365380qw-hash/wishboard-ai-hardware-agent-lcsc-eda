import {bed,printFiles,plateFiles,materialId} from "./print-export.js"
import {approveAssembly} from "./product-contract.js"
import {platePlan} from "./print-plates.js"
const text=b=>new TextDecoder().decode(b)
const view=b=>new DataView(b.buffer,b.byteOffset,b.byteLength)
function check(ok){if(!ok)throw Error("文件回读与已确认的 3D 装配不一致，暂停导出")}
// Read only our own uncompressed archives, never accept uploads here.
function files(bytes){
 const v=view(bytes),out=new Map()
 let p=0
 while(v.getUint32(p,true)===0x04034b50){
   const n=v.getUint16(p+26,true),size=v.getUint32(p+18,true)
   const name=text(bytes.subarray(p+30,p+30+n))
   check(!out.has(name)&&!v.getUint16(p+8,true))
   p+=30+n+v.getUint16(p+28,true)
   out.set(name,bytes.subarray(p,p+size));p+=size
 }
 check(v.getUint32(p,true)===0x02014b50&&v.getUint32(bytes.length-22,true)===0x06054b50&&v.getUint16(bytes.length-12,true)===out.size)
 return out
}
function mf(bytes,parts,positions){
 const xml=text(files(bytes).get("3D/3dmodel.model"))
 check(xml.includes('unit="millimeter"'))
 const objects=[...xml.matchAll(/<object id="(\d+)" name="([^"]+)" type="model" pid="99" pindex="(\d+)">([\s\S]*?)<\/object>/g)]
 const placements=[...xml.matchAll(/<item objectid="(\d+)" transform="1 0 0 0 1 0 0 0 1 ([^"]+) ([^"]+) 0"\/>/g)]
 check(objects.length===parts.length&&placements.length===parts.length)
 for(const [j,p] of parts.entries()){
   const [,id,name,material,mesh]=objects[j],pos=positions?.[j]
   check(name===p.id&&+id===j+1&&+material===materialId(p)&&placements[j][1]===id)
   if(pos)check(pos.x===+placements[j][2]&&pos.y===+placements[j][3])
   const {data:v,depth}=bed(p)
   let k=0
   for(const [,x,y,z] of mesh.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"\/>/g)){
     const a=v[k++],b=v[k++],c=v[k++]
     check(+x===(pos?.rotate?Math.fround(Math.max(0,depth-b)):a)&&+y===(pos?.rotate?a:b)&&+z===c)
   }
   check(k===v.length)
   k=0
   for(const [,a,b,c] of mesh.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"\/>/g))
     check(+a===p.triangles[k++]&&+b===p.triangles[k++]&&+c===p.triangles[k++])
   check(k===p.triangles.length)
 }
}
export function verifyFiles(model,output,machine){
 const parts=model.parts,stls=files(output.zip)
 check(stls.size===parts.length+2)
 mf(output["3mf"],parts)
 const b=output.glb,v=view(b),end=20+v.getUint32(12,true),doc=JSON.parse(text(b.subarray(20,end)))
 check(v.getUint32(8,true)===b.length&&doc.nodes.length===parts.length&&doc.meshes.length===parts.length)
 const offset=id=>end+8+doc.bufferViews[doc.accessors[id].bufferView].byteOffset
 for(const [j,p] of parts.entries()){
   const st=stls.get(p.id+".stl")
   check(st&&st.length===84+50*p.triangles.length/3&&view(st).getUint32(80,true)===p.triangles.length/3)
   const raw=view(st),{data}=bed(p),primitive=doc.meshes[j].primitives[0]
   check(doc.meshes[j].name===p.id&&doc.nodes[j].mesh===j&&primitive.material===materialId(p))
   const index=offset(primitive.indices),verts=offset(primitive.attributes.POSITION)
   for(let n=0;n<p.triangles.length;n++){
     const a=p.triangles[n]
     check(v.getUint32(index+n*4,true)===a)
     const at=96+Math.floor(n/3)*50+n%3*12
     for(let k=0;k<3;k++)check(raw.getFloat32(at+4*k,true)===data[a*3+k])
   }
   for(let n=0;n<p.vertices.length;n+=3){
     const [x,y,z]=[p.vertices[n],p.vertices[n+1],p.vertices[n+2]]
     for(const [k,a] of [x,z,-y].entries())check(v.getFloat32(verts+(n+k)*4,true)===Math.fround(a/1000))
   }
 }
 if(output.plates){
   const archive=files(output.plates),plan=platePlan(parts,machine)
   check(!plan.oversize.length&&archive.size===plan.plates.length+1)
   for(const [j,plate] of plan.plates.entries())mf(archive.get("plate-"+(j+1)+".3mf"),plate.map(r=>parts.find(p=>p.id===r.id)),plate)
 }
}
export async function fabricate(intent,model,approval){
 const m=await approveAssembly(intent,model,approval)
 const machine=intent.machine||[256,256,256],plan=platePlan(m.parts,machine)
 const output={}
 for(const f of ["zip","3mf","glb"])output[f]=printFiles(m,f)
 if(!plan.oversize.length)output.plates=plateFiles(m,machine)
 verifyFiles(m,output,machine)
 return {output,plan}
}

// Extract exactly the verified download entries. Never accept a client archive.
export async function confirmedParts(intent,model,approval,ids){
 if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length||
    ids.some(id=>!model.parts.some(p=>p.id===id)))throw Error("请重新选择当前装配的打印件")
 const {output}=await fabricate(intent,model,approval)
 const entries=files(output.zip)
 return model.parts.filter(p=>ids.includes(p.id)).map(p=>({id:p.id,name:p.name,stl:entries.get(p.id+".stl")}))
}
