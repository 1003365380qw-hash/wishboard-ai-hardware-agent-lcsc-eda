import {mm,type Layout,type BoardSpec} from "./layout.ts";
type V=[number,number,number];
type Box=[...V,...V];
type Part={add:Box[],cut:Box[]};
const rnd=(x:number)=>Number(x.toFixed(3));
const box=(...b:Box)=>b.map(rnd) as Box;
const centered=(x:number,y:number,w:number,h:number,z:number,top:number)=>box(x-w/2,y-h/2,z,x+w/2,y+h/2,top);

// 将长方体并、差集沿所有真实切割面细分，邻接面共享格点，不作体素近似。
function mesh(part:Part){
 const boxes=[...part.add,...part.cut];
 const axes=[0,1,2].map(d=>[...new Set(boxes.flatMap(b=>[b[d],b[d+3]]))].sort((a,b)=>a-b));
 const [xs,ys,zs]=axes;
 const cells=new Set<number>();
 const index=(x:number,y:number,z:number)=>(x*ys.length+y)*zs.length+z;
 const contains=(b:Box,x:number,y:number,z:number)=>x>=b[0]&&x<b[3]&&y>=b[1]&&y<b[4]&&z>=b[2]&&z<b[5];
 let volume=0;
 for(let i=0;i<xs.length-1;i++)for(let j=0;j<ys.length-1;j++)for(let k=0;k<zs.length-1;k++){
   const has=(b:Box)=>contains(b,xs[i],ys[j],zs[k]);
   if(part.add.some(has)&&!part.cut.some(has)){
     cells.add(index(i,j,k));
     volume+=(xs[i+1]-xs[i])*(ys[j+1]-ys[j])*(zs[k+1]-zs[k]);
   }
 }
 const faces:{normal:V,points:V[]}[]=[];
 for(const id of cells){
   const origin:V=[Math.floor(id/ys.length/zs.length),Math.floor(id/zs.length)%ys.length,id%zs.length];
   for(let d=0;d<3;d++)for(const sign of [-1,1]){
     const neighbor:V=[...origin];neighbor[d]+=sign;
     if(neighbor[d]>=0&&cells.has(index(...neighbor)))continue;
     const normal:V=[0,0,0];normal[d]=sign;
     const points=[[0,0],[1,0],[1,1],[0,1]].map(([a,b])=>{
       const q:V=[...origin];
       if(sign>0)q[d]++;
       q[(d+1)%3]+=a;q[(d+2)%3]+=b;
       return q.map((n,i)=>axes[i][n]) as V;
     });
     faces.push({normal,points:sign<0?points.reverse():points});
   }
 }
 const bytes=Buffer.alloc(84+100*faces.length);
 bytes.write("WishBoard | millimetres");bytes.writeUInt32LE(faces.length*2,80);
 let offset=84;
 for(const {normal,points:p} of faces)for(const tri of [[0,1,2],[0,2,3]]){
   for(const n of [...normal,...tri.flatMap(i=>p[i])]){bytes.writeFloatLE(n,offset);offset+=4}
   offset+=2;
 }
 return {bytes,faces,volume:rnd(volume),triangles:faces.length*2};
}

function moduleText(name:string,part:Part){
 const shape=(b:Box)=>`  translate([${b.slice(0,3)}]) cube([${b.slice(3).map((n,i)=>rnd(n-b[i]))}]);`;
 return `module ${name}(){difference(){union(){\n${part.add.map(shape).join("\n")}\n}\n${part.cut.map(shape).join("\n")}\n}}\n`;
}

export function enclosure(layout:Layout,spec:BoardSpec){
 const w=rnd(layout.board.width*mm),h=rnd(layout.board.height*mm);
 const xy=(ref:string)=>layout.pcb.place[ref].slice(0,2).map(n=>rnd(n*mm));
 const [usb]=xy("J1"),top=14.5,seat=5.6,thickness=1.6,wall=2,gap=.5,a=wall+gap;
 const base:Part={add:[box(-a,-a,0,w+a,h+a,top)],
   cut:[box(-gap,-gap,2,w+gap,h+gap,top+1),centered(usb,-1.5,14,4,4.2,12.4)]};
 const lid:Part={add:[box(-a,-a,top,w+a,h+a,top+2)],cut:[]};
 // 上盖止口和角柱，在板边保留装拆余量。PCB 无需钻孔。
 for(const x of [-.25,w-1.15]){
   lid.add.push(box(x,5,top-2,x+1.4,h-5,top));
 }
 for(const y of [-.25,h-1.15]){
   lid.add.push(box(w*.65,y,top-2,w-5,y+1.4,top));
 }
 for(const x of [0,w-2.4])for(const y of [0,h-2.4]){
   base.add.push(box(x,y,2,x+2.4,y+2.4,seat));
   lid.add.push(box(x,y,seat+thickness+.4,x+2.4,y+2.4,top));
 }
 const apertures=[{ref:"J1",kind:"usb",x:usb,y:0,width:14,height:8.2}];
 for(const ref of ["U1","U2","D1","J2"]){
   if(!layout.pcb.place[ref])continue;
   const [x,y]=xy(ref),vent=ref.startsWith("U"),uart=ref==="J2";
   const width=vent?1.2:uart?10.5:3,height=vent?7:uart?5:3;
   for(const dx of vent?[-4.4,-2.2,0,2.2,4.4]:[0]){
     lid.cut.push(centered(x+dx,y,width,height,top-3,top+3));
     apertures.push({ref,kind:vent?"vent":uart?"uart":"led",x:rnd(x+dx),y,width,height});
   }
 }
 const previewOnly=spec.locks.includes("enclosure")||!!spec.fields.enclosure;
 const openings=apertures.filter(p=>p.ref!=="J1");
 for(const [i,p] of openings.entries())for(const q of openings.slice(i+1)){
   const dx=Math.abs(p.x-q.x)-(p.width+q.width)/2,dy=Math.abs(p.y-q.y)-(p.height+q.height)/2;
   if(Math.max(dx,dy)<.99)throw Error("工程上盖开孔间距不足 "+p.ref+" / "+q.ref);
 }
 const metrics={sizeMm:[w+5,h+5,top+2],boardMm:[w,h,thickness],seatMm:seat,gapMm:gap,wallMm:wall,
   headroomMm:rnd(top-seat-thickness),apertures,previewOnly,
   scope:(previewOnly?"保留原外壳约束，另存候选样壳，不能确认原壳适配。":"独立试装样壳。")+
   "板厚假设 1.6 mm，底部支柱和盖内限位，无螺钉，需外部固定。请核实插头、焊点与实际高度。非防水结构。"};
 const tray=mesh(base),cover=mesh(lid);
 const scad="// mm. part = 0 assembly, 1 base, 2 cover (print face down)\npart = 0;\n"+
   moduleText("tray",base)+moduleText("cover",lid)+
   `if (part == 0) {tray();cover();} else if (part == 1) tray(); else translate([0,${h},${top+2}]) rotate([180,0,0]) cover();\n`;
 return {tray,cover,base,lid,scad,metrics:{...metrics,volumeMm3:[tray.volume,cover.volume],triangles:[tray.triangles,cover.triangles]}};
}

// 独立复读导出的 STL。检查每条边是否恰有两片反向邻面，并按有向体积校对尺寸。
export function solid(data:Buffer,expected:number){
 if(data.length<84||data.length!==84+data.readUInt32LE(80)*50)return false;
 const edges=new Map<string,[number,number]>();
 let volume=0;
 for(let offset=84;offset<data.length;offset+=50){
   const pts=[0,1,2].map(i=>[0,1,2].map(j=>data.readFloatLE(offset+12+12*i+4*j)));
   const [a,b,c]=pts;
   const u=b.map((n,i)=>n-a[i]),v=c.map((n,i)=>n-a[i]);
   const cross=[0,1,2].map(i=>u[(i+1)%3]*v[(i+2)%3]-u[(i+2)%3]*v[(i+1)%3]);
   if(!Math.hypot(...cross))return false;
   volume+=cross.reduce((s,n,i)=>s+n*a[i],0)/6;
   pts.forEach((p,i)=>{
     const l=p.join(","),r=pts[(i+1)%3].join(","),key=l<r?l+"|"+r:r+"|"+l;
     const stats=edges.get(key)??[0,0];stats[0]++;stats[1]+=l<r?1:-1;edges.set(key,stats);
   });
 }
 return volume>0&&Math.abs(volume-expected)<.001*expected&&[...edges.values()].every(([n,b])=>n===2&&!b);
}
