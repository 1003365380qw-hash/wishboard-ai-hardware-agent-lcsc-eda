// Executed by the local EDA CLI, never by the browser.
const {path,uuid,stage,probe}=__CLI__.args
let ready=false
for(let i=0;i<12&&!ready;i++){
 ready=await eda.dmt_Project.waitForReady(path,900)
 if(!ready)await new Promise(ok=>setTimeout(ok,420))
}
if(!ready)throw Error("嘉立创工程尚未就绪")
const editor=eda.dmt_EditorControl
const lookup=node=>node?.tabs?.find(t=>t.documentType===8&&t.tabId.startsWith(uuid+"@"))?.tabId||
 node?.children?.map(lookup).find(Boolean)
let tab
if(stage==="sim"){
 for(let i=0;i<(probe?1:8)&&!tab;i++){
   tab=lookup(await editor.getSplitScreenTree())
   if(!tab&&!probe)await new Promise(ok=>setTimeout(ok,280))
 }
 if(!tab&&probe){
   // A cold session may still be on the Start Page. Open the sole drawing
   // once so the client mounts this project's design tree before UIA runs.
   const pages=await eda.dmt_Schematic.getAllSchematicPagesInfo()
   if(pages?.length===1){
     const first=await editor.openDocument(pages[0].uuid)
     if(first)await editor.waitForDocumentReady(first,8000)
   }
 }
 if(!tab)return {needsTree:true}
}else tab=await editor.openDocument(uuid)
if(!tab)throw Error("嘉立创未打开目标图页")
if(await editor.activateDocument(tab)===false)throw Error("目标图页未激活")
if(stage!=="sim"){
 if(!await editor.waitForDocumentReady(tab,10000))throw Error("目标图页尚未就绪")
 if((await eda.dmt_SelectControl.getCurrentDocumentInfo())?.uuid!==uuid)throw Error("当前文档与请求不符")
}
if(stage==="pcb"&&__CLI__.args.fixture){
 const passed=await eda.pcb_Drc.check(true,false,false)
 const problems=passed===false?await eda.pcb_Drc.check(true,false,true):[]
 return {uuid,stage,tab,passed,netMismatch:JSON.stringify(problems).includes("Netlist Error")}
}
return {uuid,stage,tab}
