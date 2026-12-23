// Compose independent functional structures around a common chassis in mm.
export function vessel(c){
 const {p,i,disk,cut,part,feature}=c
 const {width:w,height:h,wall:t,clearance:g}=p,r=w/2,z=h-21
 const shell=cut(disk(0,0,0,r,z,120),disk(0,0,t,r-t,z,120))
 const collar=cut(disk(0,0,z,r+.7,2,120),disk(0,0,z-1,r-t,5,120))
 const lid=cut(disk(0,0,z+2,r+.7,19,120),disk(0,0,z,r-t,21-t,120))
 part("vessel","杯体试样",shell,"lid",-32)
 part("collar","杯口饰圈",collar,"metal",0)
 part("cap","杯盖",i.screen?cut(lid,disk(0,0,h-t-1,20+g,8,96)):lid,"trim",25,"-z")
 if(i.screen)feature("panelTop",0,0,h,{sw:33,sh:14,readout:"36°",rise:25})
}
export function modules(c,tools){
 const {i,p,disk,join,block,move,rotate,cut,part,feature,rounded,fillet,holes}=c
 const {width:w,height:h,depth:d,clearance:g,wall:t}=p
 const ring=(x,y,z,r,ir,height)=>cut(disk(x,y,z,r,height,88),disk(x,y,z-1,ir,height+2,88))
 if(i.profile==="feeder"){
   const x=-w*.2,y=0,r=Math.min(37,d*.4)
   const neck=disk(x,y,h-3,r-3,6,88)
   holes.push(disk(x,y,h-4,r-3+g,8,88),disk(x,y,h-8,r-8,10,88))
   tools.push(disk(x,y,-1,14,t+2))
   part("reservoir","储料仓",cut(join(neck,disk(x,y,h,r,65,88)),disk(x,y,h-4,r-5,71,88)),"glass",41)
   part("hatch","料仓盖",join(disk(x,y,h+65,r+.4,4,88),disk(x,y,h+62,r-5-g,4,88)),"lid",78,"-z")
   part("chute","出料导筒",ring(x,y,-17,17,11,17),"trim",-52,"-z")
   const at=w*.24
   part("clip","缸沿挂架",join(rounded(at,0,-5,34,44,5,4),
      ...[-1,1].map(a=>rounded(at,16*a,-46,34,6,43,2.8))),"body",-52,"-z")
   for(const [index,type] of ["temperature","oxygen"].entries()){
     if(!(index?i.oxygen:i.probe))continue
     const y=14+index*10,z=h*.45
     tools.push(move(rotate(disk(0,0,0,2.5,12),[0,90,0]),w/2-7,y,z))
     feature(type,w/2,y,z,{rise:-32})
   }
 }
 if(i.profile==="scale"){
   holes.push(disk(0,0,h-8,13,10))
   part("platter","称重盘",join(disk(0,0,h+4,w*.44,4,96),disk(0,0,h-3,12.5,9)),"metal",23)
 }
 if(i.profile==="plant"){
   for(const x of [-1,1]){
     tools.push(disk(x*12,0,-1,3.8,t+2))
     part("tube"+(x<0?"-in":"-out"),x<0?"进水接头":"出水接头",ring(x*12,0,-12,5,3.3,12),"trim",-46,"-z")
   }
   tools.push(move(rotate(disk(0,0,0,2.8,10),[0,90,0]),w/2-6,0,h*.45))
   feature("soil",w/2,0,h*.45,{rise:-32})
 }
 if(i.profile==="pad"){
   for(let k=0;k<4;k++){
     const x=(k-1.5)*21
     holes.push(rounded(x,0,h-8,15+g*2,15+g*2,12,3))
     part("pad-"+k,"键帽 "+(k+1),join(fillet(x,0,h+3,19,19,5,2),rounded(x,0,h-3,14,14,5,3)),k===3?"trim":"body",22,"-z")
   }
 }
 if(i.profile==="clock"){
   holes.push(disk(0,0,h-8,4,11))
   part("knob","调节旋钮",join(disk(0,0,h,10,7),disk(0,0,h-3,3.6,5)),"metal",18,"-z")
 }
 if(i.kind==="disc"){
   const r=w/2-5
   part("diffuser","环形灯罩",ring(0,0,h,r,r-4,3),i.profile==="light"?"signal":"glass",16)
   if(i.profile==="light")part("saddle","固定座",cut(rounded(0,0,-19,34,22,19,5),block(0,0,-15,40,14,9)),"trim",-55,"-z")
 }
}
export function engineeringModel(shell,check){
 const {metrics}=shell
 const parts=["tray","lid"].map((id,k)=>{
   const map=new Map(),points=[],idx=[]
   for(const face of shell[id]){
     if(face.length!==12)throw Error("工程壳面数据不完整")
     for(const a of [0,3,6,0,6,9]){
       const v=face.slice(a,a+3),key=v.join(",")
       if(!map.has(key)){map.set(key,points.length/3);points.push(...v)}
       idx.push(map.get(key))
     }
   }
   const vertices=Float32Array.from(points),triangles=Uint32Array.from(idx)
   const volume=check(vertices,triangles),min=[Infinity,Infinity,Infinity],max=min.map(x=>-x)
   if(!Number.isFinite(metrics.volumeMm3?.[k])||Math.abs(metrics.volumeMm3[k]-volume)>volume*.001)throw Error("工程壳体积与原文件不一致")
   vertices.forEach((n,j)=>{min[j%3]=Math.min(min[j%3],n);max[j%3]=Math.max(max[j%3],n)})
   return {id,name:k?"工程盖板":"工程底壳",min,max,volume,vertices,triangles,material:k?"lid":"body",rise:k?16:-16,printAxis:k?"-z":"z"}
 })
 return {parts,features:[{type:"pcb",x:0,y:0,z:metrics.seatMm}],dimensions:metrics.sizeMm,parameters:{color:"pearl"},version:2}
}
