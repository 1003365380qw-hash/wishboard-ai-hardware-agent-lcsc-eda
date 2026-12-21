// Run only with eda.js run --pcb on a disposable copy of a test board.
const active=async()=>(await eda.pcb_Layer.getAllLayers()).filter(l=>l.type==="SIGNAL"&&l.layerStatus===1).map(l=>l.id);
const results=[];
if(!__args.disposable)throw Error("需要独立测试副本");
const initial=await active();
for(let count=2;count<=32;count+=2){
  const applied=count===2||await eda.pcb_Layer.setTheNumberOfCopperLayers(count);
  const layers=await active();
  results.push({count,applied,layers,ok:!!applied&&layers.length===count});
}
return {initial,results};
