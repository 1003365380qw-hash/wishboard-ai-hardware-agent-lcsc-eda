// A matching part label alone cannot establish the symbol-to-footprint mapping.
export type RawDevice={
 key:string;supplierId:string;name:string;footprintName:string;
 symbol:{pins:{pinNumber:string;pinName:string}[]};
 footprint:{pads:{padNumber:string;padId:string;x:number;y:number;width:number;height:number}[]};
};
export function verifyDevice(code:string,part:{mpn:string;package:string},device:RawDevice) {
 if(!/^C\d+$/.test(code)||device.key!==code||device.supplierId!==code||
   ![part.mpn,part.mpn+"_"+code].includes(device.name))throw Error(code+" 器件身份与嘉立创库不一致");
 const {pins}=device.symbol,{pads}=device.footprint;
 if(!device.footprintName||!part.package||!pins.length||!pads.length||
   new Set(pins.map(p=>p.pinNumber)).size!==pins.length||
   new Set(pads.map(p=>p.padId)).size!==pads.length||
   pads.some(p=>!p.padId||![p.x,p.y,p.width,p.height].every(Number.isFinite)||p.width<=0||p.height<=0))
    throw Error(code+" 引脚或焊盘几何无效");
 const pinout=pins.map(p=>{
   const count=pads.filter(pad=>pad.padNumber===p.pinNumber).length;
   if(!p.pinNumber||!p.pinName||!count)throw Error(code+" 引脚缺少对应焊盘 "+p.pinNumber);
   return {number:p.pinNumber,name:p.pinName,pads:count};
 });
 if(pinout.reduce((n,p)=>n+p.pads,0)!==pads.length)throw Error(code+" 存在未匹配的焊盘");
 const geometry=pads.map(p=>[p.padNumber,p.x,p.y,p.width,p.height]);
 return {mpn:part.mpn,package:part.package,footprint:device.footprintName,padCount:pads.length,pinout,geometry};
}
