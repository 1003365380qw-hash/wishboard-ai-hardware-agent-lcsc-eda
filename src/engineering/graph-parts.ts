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
type CachedPart=(typeof verified)[keyof typeof verified];
// Only expose packages with one distinct named signal per rectangular land.
// Keep the library's physical numbering even when pad rows are unsorted.
function devicePorts(p:CachedPart){
  if(!/^(?:SOT-23-\d+|SOIC-8|SOP-\d+|LED-SMD)_/.test(p.footprint))return;
  if(p.padCount!==p.pinout.length||p.geometry.length!==p.padCount)return;
  const names=new Set<string>(),ports:Record<string,string>={};
  for(const pin of p.pinout){
    const name=pin.name.replace("+","_POS").replace("-","_NEG").replace("#","_N");
    if(!/^[A-Za-z_]\w*$/.test(name)||name==="NC"||names.has(name)||pin.pads!==1||
      p.geometry.filter(row=>row[0]===pin.number).length!==1)return;
    names.add(name);
    ports[pin.number]=name.startsWith("_")?name.slice(1):name;
  }
  return ports;
}
export const library=Object.entries(verified).flatMap(([lcsc,p])=>{
  const pinNames=devicePorts(p);
  const spec=valueOf(lcsc)??(p.footprint==="HDR-TH_3P-P2.54-V-M"?{kind:"connector"}:pinNames?{kind:"device"}:null);
  return spec?[{lcsc,model:p.mpn,package:p.footprint,...spec,pins:p.pinout.map(x=>x.number).sort(),...(pinNames?{pinNames}:{})}]:[];
});

export function partProblem(c:DesignComponent){
  if(!c.lcsc)return;
  const part=verified[c.lcsc as keyof typeof verified];
  if(!part)return "料号尚无已核对的焊盘记录";
  if(c.model!==part.mpn||c.package&&c.package!==part.footprint&&c.package!==part.package)return "型号或封装与料号不符";
  const row=library.find(p=>p.lcsc===c.lcsc);
  if(row&&row.kind!==c.kind&&(row.kind!=="device"||["resistor","capacitor","connector"].includes(c.kind)))return "器件类型与料号不符";
  if(row?.pinNames&&c.pinMap?.some(m=>row.pinNames![m.pin]!==m.port))
    return "端口与库引脚不符，需核对 "+Object.entries(row.pinNames).map(([pin,name])=>pin+"="+name).join("、");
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
  if(!through&&!/^[RC]0603$/.test(source.footprint)&&!devicePorts(source))return {issue:"已有焊盘数据，待核对器件本体、方向及禁布区"};
  const pads=source.geometry.map(([num,x,y,w,h])=>({
    num:String(num),net:pins.find(p=>p.pin===num)!.net,at:[Number(x),Number(y)] as [number,number],
    width:Number(w),height:Number(h),layer:through?12:1
  }));
  return {footprint:{ref,lcsc:c.lcsc,model:source.mpn,name:source.footprint,pads}};
}
