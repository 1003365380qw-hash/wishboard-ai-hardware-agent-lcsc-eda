// Replay a bounded, data-only CAD operation list. Coordinates are assembly mm.
const kinds=["box","rounded","fillet","cylinder","ellipsoid","profile","lathe","hull"]
const modes=["add","cut","intersect","replace","new","split","transform","delete","merge"]
function requireShape(ok,why="建模指令参数无效"){
 if(!ok)throw Error(why)
}
const vec=(a,n,limit)=>Array.isArray(a)&&a.length===n&&a.every(v=>Number.isFinite(v)&&Math.abs(v)<=limit)
const custom=id=>/^cad-[a-z][a-z0-9-]{0,26}$/.test(id)
export function plannedParts(ids,steps=[]){
 requireShape(Array.isArray(steps)&&steps.length<=96,"建模步骤超出范围")
 for(const [index,s] of steps.entries()){
   const where="建模第 "+(index+1)+" 步"
   requireShape(s&&modes.includes(s.op)&&ids.includes(s.id),where+"未找到操作或目标零件，请检查零件编号与创建顺序")
   requireShape(vec(s.at,3,1000)&&vec(s.rotate,3,360),where+"需要有效的三轴坐标和旋转角")
   requireShape(Array.isArray(s.size)&&s.size.length<=100&&vec(s.size,s.size.length,1000)&&typeof s.ref==="string"&&typeof s.name==="string",where+"的尺寸或零件信息不完整")
   if(s.op==="new"||s.op==="split"){
     requireShape(custom(s.ref)&&!ids.includes(s.ref)&&s.name.trim()&&s.name.length<=40&&ids.length<48,"新增零件需要独立编号和名称")
     ids.push(s.ref)
   }else if(s.op==="merge"||s.op==="delete"){
     const remove=s.op==="merge"?s.ref:s.id
     requireShape(custom(remove)&&ids.includes(remove)&&(s.op!=="merge"||s.id!==remove),"只能移除或并入新增的独立件")
     ids.splice(ids.indexOf(remove),1)
   }
 }
 return ids
}

export function applySolids(c,items,steps=[]){
 if(!steps.length)return
 plannedParts(items.map(p=>p.id),steps)
 const {M,keep,join,cut,block,move,rotate,fillet,rounded}=c
 const find=id=>items.find(p=>p.id===id)
 const intersect=(a,b)=>keep(a.intersect(b))
 function tool(s){
   const d=s.size,[w,h,l,r]=d
   const positive=n=>requireShape(n===d.length&&d.every(v=>v>=.05))
   requireShape(kinds.includes(s.shape),"不支持该建模形状")
   switch(s.shape){
     case "box":positive(3);return block(0,0,-l/2,w,h,l)
     case "rounded":case "fillet":
       positive(4);requireShape(2*r<=Math.min(w,h,s.shape==="fillet"?l:Infinity),"圆角直径超出截面")
       return (s.shape==="rounded"?rounded:fillet)(0,0,-l/2,w,h,l,r)
     case "cylinder":
       positive(3);return move(keep(M.cylinder(l,w,h,64)),0,0,-l/2)
     case "ellipsoid":
       positive(3);return keep(keep(M.sphere(1,48)).scale(d.map(v=>v/2)))
     case "profile":case "lathe":{
       const flat=s.shape==="profile",points=[]
       requireShape(d.length%2===(flat?1:0)&&d.length>=6&&(!flat||w>=.05))
       for(let j=flat?1:0;j<d.length;j+=2){
         if(!flat)requireShape(d[j]>=0)
         points.push([d[j],d[j+1]])
       }
       return flat?move(keep(M.extrude([points],w)),0,0,-w/2):keep(M.revolve([points],64))
     }
     case "hull":{
       requireShape(d.length%4===0&&d.length>=8&&d.length<=48)
       const nodes=[]
       for(let j=0;j<d.length;j+=4){
         requireShape(d[j+3]>=.1)
         nodes.push(move(keep(M.sphere(d[j+3],24)),...d.slice(j,j+3)))
       }
       return keep(M.hull(nodes))
     }
   }
 }
 for(const s of steps){
   const p=find(s.id),a=p.solid,d=s.size
   const remove=id=>items.splice(items.findIndex(v=>v.id===id),1)
   const spawn=solid=>items.push({id:s.ref,name:s.name.trim(),solid,material:p.material,rise:p.rise+24,printAxis:"z",...(p.pivot?{pivot:p.pivot}:{}),...(p.pitchAxis?{pitchAxis:p.pitchAxis}:{})})
   if(s.op==="delete"){remove(p.id);continue}
   if(s.op==="merge"){
     const q=find(s.ref)
     requireShape(JSON.stringify([p.pivot,p.pitchAxis])===JSON.stringify([q.pivot,q.pitchAxis]),"运动组不同，无法合并")
     p.solid=join(a,q.solid);remove(s.ref)
   }else if(s.op==="split"){
     // Retain the negative half under the original id. Offset both planes by half of the gap.
     const [axis,position,gap]=d
     requireShape(d.length===3&&[0,1,2].includes(axis)&&gap>=0&&gap<=12)
     const bounds=a.boundingBox()
     requireShape(bounds.min[axis]<position-gap/2&&bounds.max[axis]>position+gap/2,"分割面未穿过零件")
     const half=sign=>{
       const center=[0,0,0];center[axis]=position+sign*(1500+gap/2)
       return intersect(a,move(keep(M.cube([3000,3000,3000],true)),...center))
     }
     p.solid=half(-1);spawn(half(1))
   }else if(s.op==="transform"){
     const {min,max}=a.boundingBox(),center=min.map((n,k)=>(n+max[k])/2)
     requireShape(d.length===0||d.length===3&&d.every(v=>v>=.1&&v<=5))
     const centered=move(a,...center.map(n=>-n))
     const scaled=d.length?keep(centered.scale(d)):centered
     p.solid=move(rotate(scaled,s.rotate),...center.map((n,k)=>n+s.at[k]))
   }else{
     const b=move(rotate(tool(s),s.rotate),...s.at)
     if(s.op==="new")spawn(b)
     else if(s.op==="replace")p.solid=b
     else{
       p.solid=s.op==="cut"?cut(a,b):s.op==="add"?join(a,b):intersect(a,b)
       requireShape(Math.abs(p.solid.volume()-a.volume())>1e-5,p.name+" 的操作没有改变实体，请检查位置")
     }
   }
   const solid=s.op==="new"||s.op==="split"?find(s.ref).solid:p.solid
   requireShape(solid.status()==="NoError"&&!solid.isEmpty()&&solid.numTri()<=180000,"操作产生空实体、无效或过于复杂的网格")
   const {min,max}=solid.boundingBox()
   requireShape(vec(min,3,1000)&&vec(max,3,1000),"实体超出建模范围")
 }
}
