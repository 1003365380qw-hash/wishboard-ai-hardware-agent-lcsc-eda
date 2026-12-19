// 嘉立创专业版的矩形从左上角向下展开。仅在本次生成的新 PCB 上调用一次。
const {width,height}=__args
const edge=24
const poly=eda.pcb_MathPolygon.createPolygon(["R",edge,height-edge,width-2*edge,height-2*edge,0,0])
const region=await eda.pcb_PrimitivePour.create("GND",2,poly,"solid",false,"WB GND L2",5,10,false)
const id=region.getState_PrimitiveId()
await new Promise(resolve=>setTimeout(resolve,700))
const border=await eda.pcb_PrimitivePour.get(id)
await border.rebuildCopperRegion()
await eda.pcb_Document.save()
return {id,layer:2}
