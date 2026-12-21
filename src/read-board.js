// Async function body for lceda-pro invoke --code-file, not a Node entry point.
const editor = eda.dmt_EditorControl;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let boards, pages;
for (let n = 0; n < 15; n++) {
  if (await eda.dmt_Project.waitForReady(__CLI__.args.path, 1200)) {
    boards = await eda.dmt_Pcb.getAllPcbsInfo();
    pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
    if (boards?.length && pages?.length) break;
  }
  await sleep(700);
}
if (boards?.length !== 1 || pages?.length !== 1) throw Error("工程树未就绪或文档数量不符合预期");
async function activate(doc) {
  const tab = await editor.openDocument(doc.uuid);
  if (!tab || !await editor.waitForDocumentReady(tab, 10000)) throw Error(doc.name + " 未就绪");
  return tab;
}
await activate(pages[0]);
if (!(await eda.sch_Document.waitForAllDocsConsistent()).ok) throw Error("原理图未同步");
const schPass = await eda.sch_Drc.check(true, false, false);
const schProblems = schPass ? [] : await eda.sch_Drc.check(true, false, true);
const tab = await activate(boards[0]);
const copperLayers=(await eda.pcb_Layer.getAllLayers()).filter(l=>l.type==="SIGNAL"&&l.layerStatus===1).map(l=>({id:l.id,name:l.name}));
const pcbPass = await eda.pcb_Drc.check(true, false, false);
const pcbProblems = pcbPass ? [] : await eda.pcb_Drc.check(true, false, true);
const parts = (await eda.pcb_PrimitiveComponent.getAll()).map(c=>({
  ref:c.getState_Designator(), x:c.getState_X(), y:c.getState_Y(),
  angle:c.getState_Rotation(), layer:c.getState_Layer(), locked:c.getState_PrimitiveLock()
}));
const traces = (await eda.pcb_PrimitiveLine.getAll()).map(l=>({
  net:l.getState_Net(), layer:l.getState_Layer(), width:l.getState_LineWidth(),
  start:[l.getState_StartX(),l.getState_StartY()], end:[l.getState_EndX(),l.getState_EndY()],
  locked:l.getState_PrimitiveLock()
}));
await eda.pcb_Document.zoomToBoardOutline();
await sleep(800);
const img = await editor.getCurrentRenderedAreaImage(tab);
let png;
if (img) {
  const bytes = new Uint8Array(await img.arrayBuffer());
  let s = "";
  for(let i=0;i<bytes.length;i+=16384) s+=String.fromCharCode(...bytes.subarray(i,i+16384));
  png = btoa(s);
}
let gerber;
if(__CLI__.args.exportGerber && schPass===true && pcbPass===true) {
  const zip=await eda.pcb_ManufactureData.getGerberFile(__CLI__.args.name);
  if(!zip)throw Error("未生成制版文件");
  const data=new Uint8Array(await zip.arrayBuffer());
  let s="";
  for(let i=0;i<data.length;i+=16384)s+=String.fromCharCode(...data.subarray(i,i+16384));
  gerber=btoa(s);
}
return {schPass,pcbPass,schProblems,pcbProblems,parts,traces,png,gerber,copperLayers};
