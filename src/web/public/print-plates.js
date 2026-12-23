// Work in mm in the same orientation as the STL. Keep-out applies to
// the XY envelope of each part, including its overhangs. No slicer claims.
export function partBounds(p){
 const size=p.max.map((n,i)=>n-p.min[i])
 const [x,y,z]=size
 const dimensions=p.printAxis==="x"?[z,y,x]:["y","-y"].includes(p.printAxis)?[x,z,y]:size
 if(dimensions.length!==3||!dimensions.every(n=>Number.isFinite(n)&&n>0))throw Error("零件尺寸异常")
 return dimensions
}
export function platePlan(parts,bed,margin=5,spacing=6){
 if(!Array.isArray(bed)||bed.length!==3||!bed.every(n=>Number.isFinite(n)&&n>=20&&n<=2000)||
    ![margin,spacing].every(n=>Number.isFinite(n)&&n>=0))throw Error("请填写有效的成型尺寸（20 至 2000 mm）")
 if(!parts.length||new Set(parts.map(p=>p.id)).size!==parts.length)throw Error("分件清单为空或编号重复")
 const [w,d,h]=bed,plates=[],oversize=[],free=[]
 const sorted=parts.map(p=>({id:p.id,name:p.name,dimensions:partBounds(p)}))
   .sort((a,b)=>b.dimensions[0]*b.dimensions[1]-a.dimensions[0]*a.dimensions[1])
 const rectangle=(x,y,width,depth,plate)=>({x,y,width,depth,plate})
 const fits=(area,a,b)=>a<=area.width+1e-6&&b<=area.depth+1e-6
 const place=(area,a,b)=>fits(area,a,b)?false:fits(area,b,a)?true:null
 for(const item of sorted){
   const [a,b,c]=item.dimensions
   const area=rectangle(margin,margin,w-2*margin,d-2*margin,plates.length)
   if(c>h+1e-6||place(area,a,b)===null){oversize.push(item);continue}
   const i=free.findIndex(r=>place(r,a,b)!==null)
   if(i<0)plates.push([])
   const target=i<0?area:free.splice(i,1)[0]
   const {x,y,plate}=target,rotate=place(target,a,b)
   const [width,depth]=rotate?[b,a]:[a,b]
   plates[plate].push({...item,x,y,rotate,width,depth,height:c})
   const right=target.width-width-spacing,back=target.depth-depth-spacing
   if(right>0)free.push(rectangle(x+width+spacing,y,right,depth,plate))
   if(back>0)free.push(rectangle(x,y+depth+spacing,target.width,back,plate))
 }
 return {bed,margin,spacing,plates,oversize}
}
