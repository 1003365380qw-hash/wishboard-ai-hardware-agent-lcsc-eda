// 嘉立创专业版的矩形从左上角向下展开。仅在本次生成的新 PCB 上调用一次。
const {width,height,layers=2}=__args
if(!Number.isInteger(layers)||layers<2||layers>32||layers%2)throw Error("不支持的铜层数")
const active=async()=>(await eda.pcb_Layer.getAllLayers()).filter(l=>l.type==="SIGNAL"&&l.layerStatus===1).map(l=>l.id)
if((await active()).length!==layers){
  if(!await eda.pcb_Layer.setTheNumberOfCopperLayers(layers))throw Error("无法配置铜层")
}
const copper=await active()
const targets=[2,...Array.from({length:layers-2},(_,i)=>i+15)]
if(!copper.includes(1)||copper.length!==layers||!targets.every(layer=>copper.includes(layer)))throw Error("实际铜层与要求不符")
const edge=24
const pours=[]
for(const layer of targets){
 const poly=eda.pcb_MathPolygon.createPolygon(["R",edge,height-edge,width-2*edge,height-2*edge,0,0])
 const region=await eda.pcb_PrimitivePour.create("GND",layer,poly,"solid",false,"WB GND "+layer,5,10,false)
 pours.push({id:region.getState_PrimitiveId(),layer})
}
await new Promise(resolve=>setTimeout(resolve,700))
for(const {id} of pours){
 const border=await eda.pcb_PrimitivePour.get(id)
 await border.rebuildCopperRegion()
}
await eda.pcb_Document.save()
return {id:pours[0].id,layer:2,pours,copper}
