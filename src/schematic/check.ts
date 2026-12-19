import {isDeepStrictEqual} from "node:util";

// 只解析由本工具生成、用嘉立创 Protel2 导出的原理图，按网络名比较完整端点集合。
export function compareNative(netlist:string,refs:string[],expected:Record<string,string[]>,ids:string[]){
 const sorted=(map:Record<string,string[]>)=>Object.entries(map).map(([k,pins])=>[k,[...pins].sort()]).sort();
 const result:Record<string,string[]>=Object.create(null);
 for(const block of netlist.split(/^\(\s*$/m).slice(1)){
   const end=block.search(/^\)\s*$/m);
   if(end<0)throw Error("客户端网表缺少结束标识");
   const [key,...pins]=block.slice(0,end).trim().split(/\r?\n/).map(line=>line.trim());
   if(!key||Object.hasOwn(result,key))throw Error("客户端网表名称无效或重复");
   result[key]=pins.map(pin=>{
     const m=pin.match(/^([A-Z]\d+)-([A-Z0-9]+)(?:\s|$)/);
     if(!m)throw Error("无法识别客户端网表端点");
     return m[1]+"."+m[2];
   });
 }
 if(!ids.length||!Object.keys(expected).length||!isDeepStrictEqual([...refs].sort(),[...ids].sort())||
     !isDeepStrictEqual(sorted(result),sorted(expected)))throw Error("客户端读回的元件或网表与设计不一致，已停止导出。");
 return {parts:ids.length,nets:Object.keys(result).length,pins:Object.values(result).flat().length};
}

export function regions(io:string){
 const rows:[string,number,number,number,number][]=[
  ["01   USB-C   /   5 V",35,580,455,785],
  ["02   3.3 V    /    LDO",470,580,1135,785],
  ["03   MCU    /    STM32",35,230,555,565],
  ["04   I2C    /    SHT3x",570,230,1135,565],
 ];
 if(io)rows.push(["05   "+io,35,35,455,215]);
 return rows;
}
