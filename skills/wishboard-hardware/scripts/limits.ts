// Engineering limits are versioned, source-backed data. The local incident
// journal and model responses cannot edit these values or relax any gate.
export const sht3x={
 name:"SHT3x-DIS",
 sheet:"https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=8",
 timing:"https://www.ti.com/lit/an/slva689/slva689.pdf#page=3",
 riseNs:300
} as const;
export function riseLimit(parts:{ic?:string,value:string}[],targetKHz:number){
 if(!(targetKHz>0&&targetKHz<=400))throw Error("仿真超出当前总线模型适用范围");
 if(!parts.some(p=>/^SHT3[015]-DIS(?:-|$)/i.test(p.ic??p.value)))
    throw Error("仿真缺少总线器件的上升时间依据");
 const genericNs=targetKHz<=100?1000:300;
 return {targetKHz,genericNs,limitNs:Math.min(genericNs,sht3x.riseNs),device:sht3x.name,
   source:sht3x.sheet,reference:sht3x.timing};
}
