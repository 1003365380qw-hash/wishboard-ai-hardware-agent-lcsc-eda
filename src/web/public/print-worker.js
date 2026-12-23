import {generateModel} from "./print-kernel.js"
import {assemblyId} from "./product-contract.js"
import {fabricate} from "./print-check.js"
let preview
self.onmessage=async({data})=>{
 try{
   if(data.action==="print"){
     if(!preview||data.token!==preview.token)throw Error("需要先确认当前预览")
     const result=await fabricate(preview.intent,preview.model,data.token)
     self.postMessage(result,Object.values(result.output).map(x=>x.buffer))
   }else{
     preview=null
     const {intent}=data,model=await generateModel(intent)
     const token=await assemblyId(model)
     preview={intent,model,token}
     self.postMessage({model,token})
   }
 }catch(e){self.postMessage({error:e.message||"无法计算此组尺寸"})}
}
