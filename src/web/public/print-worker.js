import {generateModel} from "./print-kernel.js"
self.onmessage=async({data})=>{
 try{
  const model=await generateModel(data.intent,data.edits)
  self.postMessage({model},model.parts.flatMap(p=>[p.vertices.buffer,p.triangles.buffer]))
 }catch(e){self.postMessage({error:e.message||"无法计算此组尺寸"})}
}
