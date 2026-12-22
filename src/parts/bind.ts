import verified from "./pad-map.json" with {type:"json"};
import type {Diagram,Geometry} from "../schematic/design.ts";
import type {Footprint} from "../engineering/layout.ts";

export function checkBindings(design:Diagram,geo:Geometry & {footprints:Footprint[]},strict=false){
 const rows=[];
 for(const part of design.parts){
   if(!part.lcsc&&!strict)continue;
   const ref=part.id,code=part.lcsc;
   function mismatch(reason:string):never{
     throw Object.assign(Error("工程器件 "+ref+" "+(code??"")+" "+reason+"，已停止布线"),{check:"pinout"});
   }
   if(!code||!Object.hasOwn(verified,code))return mismatch("没有核对记录");
   const source=verified[code as keyof typeof verified];
   const pins=geo.parts.find(p=>p.ref===ref)?.pins;
   const pads=geo.footprints.find(p=>p.ref===ref)?.pads;
   if(part.ic!==source.mpn||!pins||!pads||pins.length!==source.pinout.length||pads.length!==source.padCount)
     return mismatch("型号、引脚或焊盘数量变化");
   for(const {number,name} of source.pinout){
     const current=pins.find(p=>p.num===number) as {name?:string;net:string}|undefined;
     if(!current||current.name!==name||current.net!==part.pins[number])mismatch(number+" 脚名称或网络不符");
   }
   const left=pads.slice();
   for(const [num,...values] of source.geometry){
     const i=left.findIndex(p=>p.num===num&&p.net===part.pins[num]&&
       [...p.at,p.width,p.height].every((v,j)=>Math.abs(v-Number(values[j]))<=.001));
     if(i<0)mismatch("焊盘 "+num+" 的位置、尺寸或网络不符");
     left.splice(i,1);
   }
   rows.push({ref,code,mpn:source.mpn,footprint:source.footprint,pads:pads.length,
     pins:source.pinout.map(p=>({...p,net:part.pins[p.number]}))});
 }
 return rows;
}
