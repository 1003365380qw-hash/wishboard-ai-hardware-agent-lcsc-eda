import {plannedParts} from "./solid-edit.js"
// The requirements side never looks at the generated meshes. This prevents
// the exporter from declaring its own (possibly incomplete) part list correct.
export function assemblyPlan(i){
 const ids=[],features=[],pending=[...(i.unsupported||[])]
 const expect=(type,n=1)=>{for(let j=0;j<n;j++)features.push(type)}
 if(i.engineering){
   ids.push("tray","lid");expect("pcb")
 }else if(i.kind==="ovoid"){
   ids.push("shell-a","shell-b","seam")
   expect("board")
   if(i.battery)expect("cell")
   if(i.motor)expect("motor")
   if(i.wired){
     ids.push("remote-face","remote-back","plus","mode","minus","body-boot","remote-boot")
     expect("cord");expect("lightpipe",i.levels)
   }
   if(i.screen)pending.push("卵形外壳的屏幕开口")
 }else if(i.kind==="cup"){
   ids.push("vessel","cap","collar")
   if(i.screen)expect("panelTop")
 }else{
   ids.push("base","deck")
   expect("screw",4)
   if(i.usb)expect("input")
   if(i.outlet)expect("output")
   if(i.screen)expect(i.kind==="disc"?"panelTop":"panel")
   if(i.ctl&&i.profile!=="pad"){
     const count=i.controlCount??3
     if(!Number.isSafeInteger(count)||count<1||count>24)throw Error("按键数量超出单排布局范围")
     expect("controls",count)
   }
   if(i.phone){ids.push("handset");expect("phone")}
   if(i.watch){ids.push("wrist");expect("watch")}
   if(i.buds){ids.push("earbuds");expect("buds")}
   if(i.tablet){
     if(i.high){ids.push("column","cradle");expect("pivot")}
     else{ids.push("stand-l","stand-r");expect("tablet")}
     if(i.high&&i.local?.column?.segments===2){
       const hinge=i.local.column.joint==="hinge"
       ids.push("mast-upper",hinge?"pitch-sleeve":"locating-key")
       expect(hinge?"pitchBolt":"crossBolt")
     }
     if(i.high&&i.local?.column?.axis==="base"){ids.push("swivel-foot");expect("topBolt")}
   }
   if(i.kind==="disc")ids.push("diffuser")
   if(i.profile==="light")ids.push("saddle")
   if(i.profile==="clock")ids.push("knob")
   if(i.profile==="plant"){ids.push("tube-in","tube-out");expect("soil")}
   if(i.profile==="scale")ids.push("platter")
   if(i.profile==="pad")ids.push("pad-0","pad-1","pad-2","pad-3")
   if(i.profile==="feeder"){
     ids.push("reservoir","hatch","chute","clip")
     if(i.oxygen)expect("oxygen")
     if(i.probe)expect("temperature")
   }
   if(i.wired)pending.push("独立线控器与引线")
 }
 return {ids:plannedParts(ids,i.operations),features,pending}
}
const accessories={pitchBolt:"M4 俯仰锁紧螺栓与螺母",crossBolt:"横向锁紧螺栓与螺母",topBolt:"托架紧固件",motor:"电机",cell:"电池",board:"控制板",pcb:"电路板",cord:"线缆",lightpipe:"指示灯",
 screw:"螺钉",phone:"手机充电盘",watch:"手表充电盘",buds:"耳机充电盘",key:"按键",keyTop:"按键",
 panel:"显示组件",panelTop:"显示组件",temperature:"水温探头",oxygen:"溶氧探头",soil:"土壤探头",pivot:"轴心紧固件"}

// Keep the print boundary honest. A feature in the concept scene can be a
// purchased accessory or an illustration, so it must never silently become a
// printable mesh. This audit is deliberately independent of the renderer and
// is repeated before export.
function meshReport(part){
 const p=part.vertices,t=part.triangles,errors=[]
 if(!p||!t||p.length%3||t.length%3||!p.length||!t.length)errors.push("网格为空")
 if(p&&!p.every(Number.isFinite))errors.push("顶点含非有限数")
 const count=p?.length/3||0,edges=new Map();let volume=0
 if(!errors.length)for(let j=0;j<t.length;j+=3){
   const a=t[j],b=t[j+1],c=t[j+2]
   if(![a,b,c].every(n=>Number.isSafeInteger(n)&&n>=0&&n<count)){errors.push("三角面索引越界");break}
   for(const [u,v] of [[a,b],[b,c],[c,a]]){
     if(u===v){errors.push("存在零长度边");break}
     const key=Math.min(u,v)*count+Math.max(u,v),old=edges.get(key)||0
     if(old===2||old===(u<v?1:-1)){errors.push("存在重复面或法向错误");break}
     edges.set(key,old===0?(u<v?1:-1):2)
   }
   if(errors.length)break
   const [ia,ib,ic]=[a*3,b*3,c*3]
   const ab=[0,1,2].map(k=>p[ib+k]-p[ia+k]),ac=[0,1,2].map(k=>p[ic+k]-p[ia+k])
   const n=[ab[1]*ac[2]-ab[2]*ac[1],ab[2]*ac[0]-ab[0]*ac[2],ab[0]*ac[1]-ab[1]*ac[0]]
   if(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]<=1e-18){errors.push("存在零面积三角面");break}
   volume+=(p[ia]*n[0]+p[ia+1]*n[1]+p[ia+2]*n[2])/6
 }
 const watertight=!errors.length&&[...edges.values()].every(n=>n===2)
 if(!watertight&&!errors.length)errors.push("网格未闭合")
 const positive=Number.isFinite(volume)&&volume>0
 if(!positive)errors.push("体积不是正值")
 if(Number.isFinite(part.volume)&&Math.abs(part.volume-volume)>Math.max(.02,Math.abs(part.volume)*.001))errors.push("回读体积不一致")
 return {id:part.id,vertices:count,triangles:t?.length/3||0,volume,watertight,positiveVolume:positive,errors}
}

export function auditAssembly(i,m){
 const plan=assemblyPlan(i),parts=Array.isArray(m?.parts)?m.parts:[],ids=parts.map(p=>p?.id),expected=plan.ids
 const missing=expected.filter(id=>!ids.includes(id)),extra=ids.filter(id=>!expected.includes(id))
 const uniqueIds=new Set(ids).size===ids.length
 const meshes=parts.map(meshReport)
 const independent=parts.every((p,j)=>parts.every((q,k)=>j===k||(p.vertices!==q.vertices&&p.triangles!==q.triangles)))
 const errors=[]
 if(!uniqueIds)errors.push("零件 ID 重复")
 if(missing.length)errors.push("缺少 "+missing.join("、"))
 if(extra.length)errors.push("多出 "+extra.join("、"))
 if(!independent)errors.push("零件没有独立网格")
 for(const p of meshes)if(p.errors.length)errors.push(p.id+"："+p.errors.join("、"))
 const complete=!missing.length&&!extra.length&&uniqueIds&&independent&&meshes.every(p=>p.watertight&&p.positiveVolume&&!p.errors.length)
 return {
   complete,printable:complete&&!plan.pending.length,requirementsComplete:complete&&!plan.pending.length,
   independent,watertight:meshes.every(p=>p.watertight),
   expectedParts:expected,modeledParts:ids,missingParts:missing,extraParts:extra,
   printableParts:parts.map(p=>({id:p.id,name:p.name,file:p.id+".stl"})),
   externalParts:[...new Set((m?.features||[]).map(f=>accessories[f.type]).filter(Boolean))],
   meshReports:meshes,errors
 }
}
export function inspectAssembly(i,m){
 const plan=assemblyPlan(i),ids=m.parts.map(p=>p.id)
 if(new Set(ids).size!==ids.length||ids.length!==plan.ids.length||plan.ids.some(id=>!ids.includes(id)))
   throw Error("打印件与设计清单不一致 · "+plan.ids.filter(id=>!ids.includes(id)).join("、"))
 const observed=m.features.map(f=>["key","keyTop"].includes(f.type)?"controls":f.type)
 for(const type of new Set(plan.features))if(observed.filter(t=>t===type).length!==plan.features.filter(t=>t===type).length)
   throw Error("装配特征缺失或重复 · "+type)
 if(!m.dimensions.every(d=>d>0&&Number.isFinite(d))||m.parts.some(p=>!p.volume||p.volume<0||!p.vertices.length||!p.triangles.length))throw Error("模型尺寸或实体无效")
 if(i.flat&&m.features.some(f=>["phone","watch","buds"].includes(f.type)&&(!f.flush||f.a!==0)))throw Error("平放要求与充电位方向不一致")
 if(i.rotate&&!m.features.some(f=>f.type==="pivot"&&f.sweep===m.parameters.sweep))throw Error("水平转轴或行程与需求不一致")
 if(plan.features.includes("pitchBolt")){
   const bolt=m.features.find(f=>f.type==="pitchBolt")
   const axis=[bolt.x,bolt.y,bolt.z]
   if(bolt.angle!==m.parameters.angle||["mast-upper","cradle"].some(id=>{
     const part=m.parts.find(p=>p.id===id)
     return !axis.every((v,k)=>part.pitchAxis?.[k]===v)
   }))throw Error("中间转轴、上段立柱与托架俯仰参数不一致")
 }
 const external=[...new Set(m.features.map(f=>accessories[f.type]).filter(Boolean))]
 const finishes=[...new Set(m.parts.map(p=>p.finish).filter(Boolean))]
 const audit=auditAssembly(i,m)
 if(!audit.complete)throw Error("3D 打印审计未通过 · "+audit.errors.join("、"))
 const parts=m.parts.map(p=>{
   const color=i.local?.[p.id]?.color
   if(p.finish!==color||color&&!/^#[a-f\d]{6}$/i.test(color))throw Error("零件颜色与修改记录不一致")
   return color?{...p,printable:true,separable:true,printFile:p.id+".stl",finishIndex:6+finishes.indexOf(color)}:
     {...p,printable:true,separable:true,printFile:p.id+".stl"}
 })
 return {...m,parts,finishes,plan,external,audit:{...audit,externalParts:external}}
}
// Fingerprint the actual assembly, including placement, geometry, appearance,
// external features and units. No UI state, account details or chat are stored.
export async function assemblyId(model){
 const hash=async data=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),n=>n.toString(16).padStart(2,"0")).join("")
 const parts=await Promise.all(model.parts.map(async ({vertices,triangles,...p})=>[p,await hash(vertices),await hash(triangles)]))
 return hash(new TextEncoder().encode(JSON.stringify({...model,parts})))
}
export async function approveAssembly(i,model,seen){
 const checked=inspectAssembly(i,model)
 if(checked.plan.pending.length)throw Error("以下结构尚未建模，暂停打印 · "+checked.plan.pending.join("、"))
 if(!seen||seen!==await assemblyId(checked))throw Error("当前模型已变化，请重新确认外观")
 return checked
}
