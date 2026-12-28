import type {AiDesign} from "../wish/design.ts";
import type {Terminals} from "../wish/terminals.ts";
import {bind} from "./graph-parts.ts";
import {mm,type Point} from "./layout.ts";

type Footprint=NonNullable<ReturnType<typeof bind>["footprint"]>;
type Position=[number,number,number];
type Land={x:number,y:number,w:number,h:number,net:string};
type Track={net:string,layer:number,width:number,points:Point[]};
const pitch=8,width=8,clearance=8,edge=20; // mil
const near=(p:Land,q:Land,gap:number)=>Math.abs(p.x-q.x)<p.w+q.w+gap&&Math.abs(p.y-q.y)<p.h+q.h+gap;

function placeParts(d:AiDesign,footprints:Footprint[]){
  const {widthMm,heightMm,layers,placements=[]}=d.board!;
  const board={width:widthMm/mm,height:heightMm/mm,layers};
  const place:Record<string,Position>={},lands:Land[]=[],bounds:Land[]=[];
  const specified=new Map(placements.map(p=>[p.ref,p]));
  if(placements.some(p=>!footprints.some(f=>f.ref===p.ref)))throw Error("布局建议含未绑定的器件位号");
  const pending=footprints.slice().sort((a,b)=>Number(specified.has(b.ref))-Number(specified.has(a.ref))||b.pads.length-a.pads.length);
  while(pending.length){
    const index=pending.findIndex(f=>specified.has(f.ref)||f.pads.some(p=>lands.some(q=>q.net===p.net)));
    const f=pending.splice(Math.max(index,0),1)[0],fixed=specified.get(f.ref);
    if(fixed&&(fixed.side!=="top"||fixed.rotationDeg%90))throw Error(f.ref+" 暂不支持底面或非直角封装");
    const angle=fixed?.rotationDeg??0,c=Math.round(Math.cos(angle*Math.PI/180)),s=Math.round(Math.sin(angle*Math.PI/180));
    const offsets=f.pads.map(p=>({
      x:c*p.at[0]-s*p.at[1],y:s*p.at[0]+c*p.at[1],net:p.net,
      w:(c?p.width:p.height)/2,h:(c?p.height:p.width)/2
    }));
    const w=Math.max(...offsets.map(p=>Math.abs(p.x)+p.w))+20;
    const h=Math.max(...offsets.map(p=>Math.abs(p.y)+p.h))+20;
    const links=lands.filter(p=>f.pads.some(q=>q.net===p.net));
    let best:Land|undefined,score=Infinity;
    function consider(x:number,y:number){
      const box={x,y,w,h,net:f.ref};
      if(x-w<edge||y-h<edge||x+w>board.width-edge||y+h>board.height-edge||bounds.some(b=>near(b,box,clearance)))return;
      const cost=links.length?links.reduce((sum,p)=>sum+Math.abs(x-p.x)+Math.abs(y-p.y),0):
        Math.abs(x-board.width/2)+Math.abs(y-board.height/2);
      if(cost<score){score=cost;best=box}
    }
    if(fixed)consider(fixed.xMm/mm,fixed.yMm/mm);
    else{
      const step=Math.max(40,Math.ceil(Math.max(board.width,board.height)/80));
      consider(board.width/2,board.height/2);
      for(let x=edge+w;x<=board.width-edge-w;x+=step)
        for(let y=edge+h;y<=board.height-edge-h;y+=step)consider(x,y);
    }
    if(!best)throw Error(f.ref+" 焊盘或预留空间越界、重叠，需调整板框或放置坐标");
    const {x,y}=best;
    place[f.ref]=[x,y,angle];bounds.push(best);
    for(const p of offsets){
      const land={...p,x:x+p.x,y:y+p.y};
      if(lands.some(q=>p.net!==q.net&&near(land,q,clearance)))throw Error(f.ref+" 异网焊盘间距不足");
      lands.push(land);
    }
  }
  return {layout:{board,place,pads:footprints},lands};
}

// Grid wavefront on top copper only. Expand foreign pads by half a track,
// clearance and half a cell. Every path starts/ends inside a real library pad.
// Unreachable branches stay explicitly open. No placeholder vias or airwires.
function connect(board:{width:number,height:number},lands:Land[]){
  const cols=Math.floor(board.width/pitch)+1,rows=Math.floor(board.height/pitch)+1,size=cols*rows;
  if(size>400000)throw Error("板框超出当前交互布线的网格容量");
  const cell=(x:number,y:number)=>Math.round(y/pitch)*cols+Math.round(x/pitch);
  const point=(k:number):Point=>[k%cols*pitch,Math.floor(k/cols)*pitch];
  const tracks:Track[]=[],open:string[]=[];
  const occupied=new Uint8Array(size),prev=new Int32Array(size),queue=new Int32Array(size);
  let budget=5000000;
  const rectangle=(grid:Uint8Array,p:Land,inflate:number)=>{
    const left=Math.max(0,Math.ceil((p.x-p.w-inflate)/pitch)),right=Math.min(cols-1,Math.floor((p.x+p.w+inflate)/pitch));
    for(let y=Math.max(0,Math.ceil((p.y-p.h-inflate)/pitch));y<=Math.min(rows-1,Math.floor((p.y+p.h+inflate)/pitch));y++)
      grid.fill(1,y*cols+left,y*cols+right+1);
  };
  const nets=[...new Set(lands.map(p=>p.net))].map(net=>lands.filter(p=>p.net===net)).sort((a,b)=>a.length-b.length);
  for(const pads of nets){
    const net=pads[0].net,closed=occupied.slice(),tree=new Set<number>(),paths:number[][]=[];
    for(const p of lands)if(p.net!==net)rectangle(closed,p,width/2+clearance+pitch/2);
    let complete=pads.length>1;
    for(const pad of pads){
      const start=cell(pad.x,pad.y);
      if(closed[start]||pad.w<pitch/2||pad.h<pitch/2){complete=false;break}
      if(!tree.size){tree.add(start);continue}
      let head=0,tail=1,target=-1;
      prev.fill(-1);prev[start]=start;queue[0]=start;
      while(head<tail&&--budget>=0){
        const k=queue[head++];
        if(tree.has(k)){target=k;break}
        for(const next of [k-cols,k-1,k+1,k+cols]){
          if(prev[next]!==-1||closed[next])continue;
          const [x,y]=point(next);
          if(Math.min(x,y,board.width-x,board.height-y)<edge+width/2)continue;
          prev[next]=k;queue[tail++]=next;
        }
      }
      if(target===-1){complete=false;break}
      const path=[target];
      while(target!==start){target=prev[target];path.push(target)}
      for(const k of path)tree.add(k);
      paths.push(path);
    }
    if(!complete){open.push(net);continue}
    for(const k of tree){
      const [x,y]=point(k);
      rectangle(occupied,{x,y,w:0,h:0,net},width+clearance);
    }
    for(const path of paths)if(path.length>1){
      const corners=path.filter((k,i)=>!i||i===path.length-1||k-path[i-1]!==path[i+1]-k);
      tracks.push({net,layer:1,width,points:corners.map(point)});
    }
  }
  return {tracks,open};
}

export function routeGraph(d:AiDesign,parts:Terminals,holes?:number){
  const footprints:Footprint[]=[],issues:string[]=[];
  for(const part of parts){
    const {issue,footprint}=bind(part);
    if(footprint)footprints.push(footprint);
    else issues.push(part.ref+" · "+part.block.title+" · "+issue);
  }
  if(!d.board)issues.push("缺少板框尺寸与层数");
  if(holes)issues.push("需确认 "+holes+" 个安装孔的坐标及禁布区");
  // The host computes a dry run on the confirmed graph. This is neither
  // authorization to apply model actions nor evidence a constraint is met.
  const pending=[
    ...(d.constraints??[]).filter(r=>r.severity==="blocking").map(r=>r.expression),
    ...(d.actions??[]).filter(a=>a.requiresApproval).map(a=>"未执行 · "+a.kind+" → "+a.target),
    ...(d.decisions??[]).filter(c=>c.needsApproval).map(c=>"待确认 · "+c.choice)
  ];
  const note="仅研究顶层走线，线宽和净距均为 8 mil。未检查本体、载流、回流和原生 DRC。模型建议线段不作为铜线。";
  const base={issues,pending,bound:footprints.length,note};
  const stopped={...base,open:d.nets.map(n=>n.name),tracks:[] as Track[],layout:undefined};
  if(issues.length||!footprints.length)return stopped;
  try{
    const {layout,lands}=placeParts(d,footprints);
    const routes=connect(layout.board,lands);
    if(routes.open.length)issues.push("仍有未连通网络，请调整布局或改用多层布线");
    return {...base,layout,...routes};
  }catch(e){
    issues.push(e instanceof Error?e.message:"布局检查未完成");
    return stopped;
  }
}
