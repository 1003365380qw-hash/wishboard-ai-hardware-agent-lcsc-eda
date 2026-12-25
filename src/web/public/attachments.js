async function encode(file){
 if(!/^image\/(png|jpeg|webp)$/.test(file.type)||file.size>12*1024*1024)throw Error("请添加 12 MB 以内的 PNG、JPEG 或 WebP 图片")
 const img=await createImageBitmap(file).catch(()=>{throw Error("图片无法读取，请换一张图片")})
 try{
   const canvas=document.createElement("canvas")
   for(let size=1600;size>=600;size-=200){
     const scale=Math.min(1,size/Math.max(img.width,img.height))
     canvas.width=Math.max(1,Math.round(img.width*scale))
     canvas.height=Math.max(1,Math.round(img.height*scale))
     const ctx=canvas.getContext("2d")
     ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height)
     ctx.drawImage(img,0,0,canvas.width,canvas.height)
     const url=canvas.toDataURL("image/jpeg",.86)
     if(url.length<=1350000)return url
   }
   throw Error("图片过大，请裁剪后重试")
 }finally{img.close()}
}

export function attachments(s,locked,toast){
 const el=id=>document.getElementById(id),file=el("images"),refs=el("references"),targets=el("targets")
 let generation=0
 s.images=[]
 function button(label,title,click){
   const b=document.createElement("button")
   b.type="button";b.textContent=label;b.title=title;b.setAttribute("aria-label",title)
   b.onclick=()=>{if(!locked())click()}
   return b
 }
 s.renderSelection=()=>{
   targets.replaceChildren()
   targets.hidden=!s.selection
   if(s.selection){
     targets.append(s.selection.all?"整机建模":"仅修改")
     const {ids,names}=s.selection
     if(s.selection.all)targets.append(button("全部 "+ids.length+" 件 ×","取消整机建模",()=>{s.selection=null;s.renderSelection()}))
     else names.forEach((name,i)=>targets.append(button(name+" ×","取消选择"+name,()=>{
       ids.splice(i,1);names.splice(i,1)
       if(!ids.length)s.selection=null
       s.renderSelection()
     })))
     if(ids.length>1&&!s.selection.all)targets.append(button("清空","清空选择",()=>{s.selection=null;s.renderSelection()}))
    if(s.scopeApproval?.token===s.selection.token){
      const warning=document.createElement("span")
      warning.className="scope-warning"
      warning.textContent="标红待确认 · "+(s.scopeApproval.names||[]).join("、")
      targets.append(warning)
    }
   }
   s.syncSelected?.()
 }
 function render(){
   refs.replaceChildren()
   refs.hidden=!s.images.length&&!s.loadingImages
   s.images.forEach((url,i)=>{
     const wrap=document.createElement("span"),img=new Image()
     img.src=url;img.alt="参考图 "+(i+1)
     wrap.append(img,button("×","移除"+img.alt,()=>{s.images.splice(i,1);render()}))
     refs.append(wrap)
   })
   if(!refs.hidden)refs.append(s.loadingImages?"正在读取图片…":"发送至所选模型 · 保存到本项目")
 }
 async function add(files){
   if(locked())return
   if(s.loadingImages)return toast("请等待图片读取完成")
   if(files.length+s.images.length>4)return toast("每次最多添加 4 张图片")
   const id=generation
   s.loadingImages=true;render()
   try{
     for(const f of files){
       const url=await encode(f)
       if(id!==generation)return
       s.images.push(url)
     }
   }catch(e){if(id===generation)toast(e.message)}
   finally{if(id===generation){s.loadingImages=false;render();el("text").focus()}}
 }
 el("attach").onclick=()=>{if(!locked())file.click()}
 file.onchange=()=>{add([...file.files]);file.value=""}
 el("wish").onpaste=e=>{
   const images=[...e.clipboardData.files].filter(f=>f.type.startsWith("image/"))
   if(images.length){e.preventDefault();add(images)}
 }
 for(const ev of ["dragover","drop"])document.addEventListener(ev,e=>{
   if(!e.dataTransfer.types.includes("Files"))return
   e.preventDefault()
   if(ev==="drop"&&e.target.closest("aside")&&!el("modal").open)add([...e.dataTransfer.files])
 })
 return {clear(images=[]){
   generation++;s.images=images;s.loadingImages=false;s.selection=null;s.explodeNext=false
   render();s.renderSelection()
 }}
}
