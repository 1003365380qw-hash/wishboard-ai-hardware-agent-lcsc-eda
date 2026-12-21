import type {enclosure} from "./enclosure.ts";
import {mm,type Footprint,type Layout,type Point} from "./layout.ts";

function wrap(w:number,h:number,items:string){
 return `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="${Math.round(h*1600/w)}" viewBox="0 0 ${w} ${h}" font-family="Arial, sans-serif"><rect width="100%" height="100%" fill="#f4f8f7"/>${items}</svg>`;
}

export function copper(layout:Layout,footprints:Footprint[],side:number){
 const {width:w,height:h}=layout.board;
 const layer=side===1?"L1   /   TOP":side===2?"L"+layout.board.layers+"   /   BOTTOM":"L"+(side-13)+"   /   INNER "+(side-14);
 const header=footprints.some(f=>f.ref==="J1"&&f.pads.length<=3);
 const lines=layout.pcb.tracks.filter(t=>t.layer===side).map(t=>
   `<polyline points="${t.points.join(" ")}" fill="none" stroke="${t.net==="GND"?"#60bdab":t.net.startsWith("V")?"#f6ba64":"#e5efb6"}" stroke-width="${t.width}" stroke-linecap="round" stroke-linejoin="round"/>`);
 const vias=layout.pcb.vias.map(v=>`<circle cx="${v.at[0]}" cy="${v.at[1]}" r="${v.diameter/2}" fill="#0c3034" stroke="#f2d38a" stroke-width="6"/>`);
 const pads=footprints.map(f=>{
   const [x,y,a]=layout.pcb.place[f.ref];
   return `<g transform="translate(${x} ${y}) rotate(${a})" fill="#ffdb90">${f.pads.filter(p=>side===1||p.layer===12||header&&f.ref.startsWith("J")||f.ref==="J2"||f.ref==="J1"&&p.num==="7").map(p=>
    `<rect x="${p.at[0]-p.width/2}" y="${p.at[1]-p.height/2}" width="${p.width}" height="${p.height}" rx="3"/>`).join("")}</g>`;
 }).join("");
 const labels=Object.entries(layout.pcb.place).map(([ref,[x,y]])=>{
   const dy=header?(ref[0]==="J"?0:50):ref==="J1"?-110:ref==="J2"?70:ref==="U3"?0:ref[0]==="U"?87:ref==="R4"?-46:ref==="C7"?-46:ref==="R6"||ref==="D1"?0:47;
   const dx=header?(ref[0]==="J"?-75:0):["R6","D1"].includes(ref)?65:0;
   return `<text x="${x+dx}" y="${h-y-dy+10}" font-size="29" text-anchor="middle" font-weight="600" fill="white" stroke="#08574f" stroke-width="7" paint-order="stroke">${ref}</text>`;
 }).join("");
 return wrap(w+130,h+188,`<g transform="translate(65 58)"><g transform="translate(0 ${h}) scale(1 -1)">
 <rect width="${w}" height="${h}" fill="${side===1?"#075047":"#16435d"}"/>${lines.join("")}${pads}${vias.join("")}</g>${side===1?labels:""}
 <text y="${h+82}" fill="#174642" font-size="${Math.min(39,w/26)}" font-weight="bold">${layer}     ·     ${+(w*mm).toFixed(3)} × ${+(h*mm).toFixed(3)} mm</text>
 <text y="${h+118}" font-size="22" fill="#417375">Top view / copper fills hidden</text></g>`);
}

export function exploded(layout:Layout,shell:ReturnType<typeof enclosure>){
 const [w,h]=shell.metrics.boardMm;
 const project=(x:number,y:number,z:number):Point=>[+(6+x+.68*y).toFixed(3),+(11+36+.43*h+.18*x-.43*y-.85*z).toFixed(3)];
 type Face=typeof shell.tray.faces[number];
 function surfaces(faces:Face[],lift:number,colors:string[]){
   const key=(f:Face)=>f.points.reduce((s,p)=>s+p[0]-p[1]*1.5+p[2],0);
   return faces.filter(f=>f.normal[0]>0||f.normal[1]<0||f.normal[2]>0).sort((a,b)=>key(a)-key(b)).map(f=>{
     const fill=colors[f.normal.findIndex(Boolean)];
     return `<polygon points="${f.points.map(p=>project(p[0],p[1],p[2]+lift)).join(" ")}" fill="${fill}" stroke="${fill}" stroke-width=".055"/>`;
   }).join("");
 }
 const board=`<polygon points="${[[0,0],[w,0],[w,h],[0,h]].map(([x,y])=>project(x,y,22)).join(" ")}" fill="#086957" stroke="#154a42" stroke-width=".45"/>`;
 const lines=layout.pcb.tracks.filter(t=>t.layer===1).map(t=>`<polyline fill="none" stroke="#57b499" stroke-width="${t.width*mm*.6}" points="${t.points.map(([x,y])=>project(x*mm,y*mm,22)).join(" ")}"/>`).join("");
 const parts=Object.entries(layout.pcb.place).map(([id,[x,y]])=>{
   const [u,v]=project(x*mm,y*mm,22);
   const [a,b,c]=id==="J1"?[9,5,"#b6c7c9"]:id==="J2"?[7,1.9,"#eab660"]:id==="U3"?[6,4,"#19282c"]:id.startsWith("U")?[3,2,"#172d2d"]:[1.7,.8,id==="D1"?"#ffae5c":"#cec9aa"];
   return `<rect x="${u-a/2}" y="${v-b/2}" width="${a}" height="${b}" rx=".18" transform="rotate(10 ${u} ${v})" fill="${c}"/>`;
 }).join("");
 return wrap(w+.68*h+14,56+.43*h+.18*w,surfaces(shell.tray.faces,0,["#156455","#217e70","#62b596"])+board+lines+parts+
   surfaces(shell.cover.faces,22,["#7f9798","#9ab2b1","#d6e3df"]));
}
