import {readFileSync,appendFileSync} from "node:fs";
import {createHash} from "node:crypto";
import type {Layout,Footprint} from "./layout.ts";
import {connectorRole} from "../web/public/pcb-art.js";
const portId=(ref:string)=>createHash("sha256").update("WishBoard:port:"+ref).digest("hex").slice(0,16);

// POURED vertices use tenths of the placement coordinate. Refuse unknown
// primitives and unexpected scale rather than displaying a solid rectangle.
export function readBoardArt(file:string,board:Layout["board"],planes:{layer:number,id:string}[],refs:string[]){
 const silk:Record<string,{x:number,y:number,fontSize:number,angle:number}>={};
 const fills:{layer:number,paths:string[],spokes:{width:number,d:string}[]}[]=[];
 const indexed=new Map(planes.map(p=>[JSON.stringify(["POURED",p.id]),p.layer]));
 const rows=new Map<string,any>(),lib=new Map<string,Map<string,any>>();
 let section="",fp="";
 for(const line of readFileSync(file,"utf8").trim().split(/\r?\n/)){
   const i=line.indexOf("||"),h=JSON.parse(line.slice(0,i));
   if(!["ATTR","POURED","PAD","DOCHEAD","STRING"].includes(h.type))continue;
   const v=JSON.parse(line.slice(i+2).replace(/\|$/,"")||"null");
   if(h.type==="DOCHEAD"){
     section=v.docType;fp=v.uuid;
     if(section==="FOOTPRINT")lib.set(fp,new Map());
     continue;
   }
   if(section==="FOOTPRINT"&&h.type==="PAD"){
     const pads=lib.get(fp)!;
     if(v?.hole?.width>0)pads.set(h.id,v);else pads.delete(h.id);
   }
   if(section!=="PCB")continue;
   if(v)rows.set(h.id,v);else rows.delete(h.id);
 }
 const n=(v:number)=>Number((10*v).toFixed(5));
 for(const [id,v] of rows){
   if(v.key==="Designator"&&v.valueVisible&&v.layerId===3&&refs.includes(v.value)){
     const {x,y,fontSize,angle=0}=v;
     if([x,y,fontSize,angle].every(Number.isFinite))silk[v.value]={x,y,fontSize,angle};
   }
   const layer=indexed.get(id);
   if(!layer)continue;
   const paths:string[]=[],spokes:{width:number,d:string}[]=[];
   let maxX=0,maxY=0;
   function path(a:(number|string)[]){
     let d="",x=0,y=0;
     for(let j=0;j<a.length;){
       const arc=a[j]==="ARC";
       if(arc||a[j]==="L")j++;
       const angle=arc?Number(a[j++]):0;
       const u=n(Number(a[j++])),w=n(Number(a[j++]));
       if(![u,w,angle].every(Number.isFinite)||u<0||w<0||u>board.width||w>board.height||Math.abs(angle)>=360)throw Error("unknown pour path");
       maxX=Math.max(maxX,u);maxY=Math.max(maxY,w);
       const r=angle?Math.hypot(u-x,w-y)/(2*Math.sin(Math.abs(angle)*Math.PI/360)):0;
       d+=!d?"M":r?"A"+r+" "+r+" 0 "+Number(Math.abs(angle)>180)+" "+Number(angle>0)+" ":"L";
       d+=u+" "+w;
       x=u;y=w;
     }
     return d;
   }
   try{
     for(const p of v.pourFill){
       if(p.fill)paths.push(p.path.map((a:number[])=>path(a)+"Z").join(""));
       else for(const a of p.path)spokes.push({width:n(p.strokeWidth),d:path(a)});
     }
     if(paths.length&&maxX>board.width*.75&&maxY>board.height*.75)fills.push({layer,paths,spokes});
   }catch{ /* Omit the whole affected plane and report it as unavailable. */ }
 }
 const byParent=new Map([...rows.values()].filter(v=>v.key==="Footprint").map(v=>[v.parentId,v.value]));
 const drills=Object.fromEntries([...rows.values()].filter(v=>v.key==="Designator"&&refs.includes(v.value)).map(v=>[
   v.value,[...lib.get(byParent.get(v.parentId))?.values()??[]].map(p=>({
     num:p.num,x:p.centerX,y:p.centerY,width:p.hole.width,height:p.hole.height,angle:(p.padAngle||0)+(p.relativeAngle||0)
   }))
 ]));
 const roles:Record<string,{value:string,x:number,y:number,fontSize:number}>={};
 for(const ref of refs){
   const v=rows.get(portId(ref));
   if(v?.layerId===3&&[v.x,v.y,v.fontSize].every(Number.isFinite))
     roles[ref]={value:v.text,x:v.x,y:v.y,fontSize:v.fontSize};
 }
 return {kind:"artwork",silk,roles,fills,drills,missing:planes.filter(p=>!fills.some(f=>f.layer===p.layer)).map(p=>p.layer)};
}

// Only for freshly generated boards. Keep reference values and nets untouched.
export function markPorts(file:string,layout:Layout,footprints:Footprint[],parts:{id:string,value:string}[]){
 const labels=new Map<string,any>(),existing=new Set<string>();
 let pcb=false,ticket=0;
 for(const line of readFileSync(file,"utf8").trim().split(/\r?\n/)){
   const i=line.indexOf("||"),h=JSON.parse(line.slice(0,i));
   if(h.type==="DOCHEAD")pcb=JSON.parse(line.slice(i+2).replace(/\|$/,"")).docType==="PCB";
   if(!pcb)continue;
   ticket=Math.max(ticket,h.ticket||0);
   if(h.type==="STRING")existing.add(h.id);
   if(h.type!=="ATTR")continue;
   const v=JSON.parse(line.slice(i+2).replace(/\|$/,"")||"null");
   if(v?.key==="Designator"&&v.layerId===3&&v.valueVisible)labels.set(v.value,v);
 }
 const written=new Map<string,string>();
 if(!pcb)return written;
 const blocked=[...labels.values()].map(v=>[v.x,v.y,v.x+v.fontSize*v.value.length,v.y+v.fontSize]);
 for(const {ref,pads} of footprints){
   const [x,y,a]=layout.pcb.place[ref],rad=a*Math.PI/180;
   const extent=(i:number)=>Math.max(...pads.map(p=>Math.abs(p.at[i])+(i?p.height:p.width)/2));
   const w=extent(0),h=extent(1),s=Math.abs(Math.sin(rad)),c=Math.abs(Math.cos(rad));
   const dx=c*w+s*h+10,dy=s*w+c*h+10;
   blocked.push([x-dx,y-dy,x+dx,y+dy]);
 }
 for(const {at:[x,y],diameter:d} of layout.pcb.vias)blocked.push([x-d/2,y-d/2,x+d/2,y+d/2]);
 for(const {ref,pads} of footprints){
   const label=labels.get(ref);
   if(!ref.startsWith("J")||!label||label.angle||existing.has(portId(ref)))continue;
   const value=connectorRole(parts.find(p=>p.id===ref)?.value??"",pads);
   if(!value)continue;
   const fontSize=26,w=value.length*fontSize;
   const options=[[label.x+ref.length*label.fontSize+14,label.y],[label.x,label.y-41],
     [label.x,label.y+label.fontSize+14],[label.x-w-14,label.y]];
   const at=options.find(([x,y])=>x>=20&&y>=20&&x+w<layout.board.width-20&&y+fontSize<layout.board.height-20&&
     blocked.every(([l,b,r,t])=>x>r+9||y>t+9||x+w<l-9||y+fontSize<b-9));
   if(!at)continue;
   const [x,y]=at,head={type:"STRING",ticket:++ticket,id:portId(ref)};
   const attr={partitionId:"",groupId:0,layerId:3,text:value,x,y,fontFamily:"default",fontSize,strokeWidth:5,
     origin:"LEFT_BOTTOM",angle:0,bold:0,italic:0,reverse:false,expansion:0,mirror:false,locked:false,zIndex:-1};
   appendFileSync(file,JSON.stringify(head)+"||"+JSON.stringify(attr)+"|\n");
   blocked.push([x,y,x+w,y+fontSize]);
   written.set(ref,value);
 }
 return written;
}
