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
 const parts=m.parts.map(p=>{
   const color=i.local?.[p.id]?.color
   if(p.finish!==color||color&&!/^#[a-f\d]{6}$/i.test(color))throw Error("零件颜色与修改记录不一致")
   return color?{...p,finishIndex:6+finishes.indexOf(color)}:p
 })
 return {...m,parts,finishes,plan,external}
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
