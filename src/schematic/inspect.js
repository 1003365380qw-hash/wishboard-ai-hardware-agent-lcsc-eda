// 仅对由本次命令生成的独立工程调用。保持用户会话及其他工程不变。
const pause=ms=>new Promise(ok=>setTimeout(ok,ms))
let pages
for(let j=0;j<15;j++){
 if(await eda.dmt_Project.waitForReady(__CLI__.args.path,1200)){
  pages=await eda.dmt_Schematic.getAllSchematicPagesInfo()
  if(pages?.length===1)break
 }
 await pause(500)
}
if(pages?.length!==1)throw Error("原理图页数与新建工程不符")
const tab=await eda.dmt_EditorControl.openDocument(pages[0].uuid)
if(!tab||!await eda.dmt_EditorControl.waitForDocumentReady(tab,12000))throw Error("画布未就绪")
if(!(await eda.sch_Document.waitForAllDocsConsistent()).ok) throw Error("原理图未同步")
const parts=await eda.sch_PrimitiveComponent.getAll("part")
const refs=parts.map(part=>part.getState_Designator()).sort()
if(!refs.length)throw Error("客户端未读到原理图元件")
const file=await eda.sch_ManufactureData.getNetlistFile("WishBoard","Protel2")
const netlist=await file?.text()
if(!netlist)throw Error("无法从客户端导出原理图网表")
const passed=await eda.sch_Drc.check(true,false,false)
const problems=passed?[]:await eda.sch_Drc.check(true,false,true)
// 无头窗口的画布截图可能只包含空网格。直接由工程导出整页。
async function encode(file){
 if(!file)return
 const bytes=new Uint8Array(await file.arrayBuffer())
 let str=""
 for(let i=0;i<bytes.length;i+=16384)str+=String.fromCharCode(...bytes.subarray(i,i+16384))
 return btoa(str)
}
const png=await encode(await eda.sch_ManufactureData.getPngFile("WishBoard",{width:3200}))
let pdf
try{
 pdf=await encode(await eda.sch_ManufactureData.getExportDocumentFile("WishBoard","PDF",undefined,"Current Schematic Page"))
}catch{ /* 旧版客户端可能只有 PNG 导出。 */ }
return {passed,problems,png,pdf,refs,netlist}
