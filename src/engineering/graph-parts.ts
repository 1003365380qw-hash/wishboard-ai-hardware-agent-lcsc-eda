import verified from "../parts/pad-map.json" with {type:"json"};
import snapshot from "../parts/snapshot.json" with {type:"json"};
import type {DesignComponent} from "../wish/design.ts";
import type {Terminals} from "../wish/terminals.ts";

function valueOf(code:string){
  const spec=snapshot[code as keyof typeof snapshot]?.specs as Record<string,string>|undefined;
  const label=spec?.["阻值"]||spec?.["容值"]||"";
  const m=/^([\d.]+)(k|u|n)?(Ω|F)$/.exec(label);
  if(!m)return;
  return {kind:m[3]==="Ω"?"resistor":"capacitor",valueSI:Number((Number(m[1])*
    (m[2]==="k"?1000:m[2]==="u"?1e-6:m[2]==="n"?1e-9:1)).toPrecision(8))};
}
export const library=Object.entries(verified).flatMap(([lcsc,p])=>{
  const spec=valueOf(lcsc)??(p.footprint==="HDR-TH_3P-P2.54-V-M"?{kind:"connector"}:null);
  return spec?[{lcsc,model:p.mpn,package:p.footprint,...spec,pins:p.pinout.map(x=>x.number).sort()}]:[];
});

export function partProblem(c:DesignComponent){
  if(!c.lcsc)return;
  const part=verified[c.lcsc as keyof typeof verified];
  if(!part)return "料号尚无已核对的焊盘记录";
  if(c.model!==part.mpn||c.package&&c.package!==part.footprint&&c.package!==part.package)return "型号或封装与料号不符";
  const row=library.find(p=>p.lcsc===c.lcsc);
  if(row&&row.kind!==c.kind)return "器件类型与料号不符";
  if(row&&"valueSI" in row&&row.valueSI!==c.valueSI)return "阻容值与料号不符";
  if(!row&&["resistor","capacitor","connector"].includes(c.kind))return "缺少该料号的元件参数核对记录";
}

// These are cached library pads for a layout study. The routing result cannot
// stand in for native pad readback, a part selection approval or a factory file.
export function bind(part:Terminals[number]){
  const {component:c,ref,pins,mapped}=part;
  if(!c||c.status!=="selected"||!c.lcsc)return {issue:"待选定器件与料号"};
  const issue=partProblem(c);
  if(issue)return {issue};
  const source=verified[c.lcsc as keyof typeof verified];
  if(c.id!==ref||!mapped||pins.length!==source.pinout.length||
    source.pinout.some(p=>!pins.some(t=>t.pin===p.number))||source.geometry.length!==source.padCount)
    return {issue:"位号、端口与库引脚尚未完整对应"};
  if(pins.some(t=>t.net==="NC"))return {issue:"未接脚需明确核对后再布线"};
  const through=source.footprint.startsWith("HDR-TH_");
  if(!through&&!/^[RC]0603$/.test(source.footprint))return {issue:"已有焊盘数据，待核对器件本体、方向及禁布区"};
  const pads=source.geometry.map(([num,x,y,w,h])=>({
    num:String(num),net:pins.find(p=>p.pin===num)!.net,at:[Number(x),Number(y)] as [number,number],
    width:Number(w),height:Number(h),layer:through?12:1
  }));
  return {footprint:{ref,lcsc:c.lcsc,model:source.mpn,name:source.footprint,pads}};
}
