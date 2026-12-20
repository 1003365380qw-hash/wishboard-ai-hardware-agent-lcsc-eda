import type {Section} from "../../skills/wishboard-hardware/scripts/sections.ts";
export {checkSections,checkSectionFile,type Section} from "../../skills/wishboard-hardware/scripts/sections.ts";

export function addSection(sections:Section[],title:string,refs:string[],left:number,bottom:number,right:number,top:number) {
  if(refs.length)sections.push({title:String(sections.length+1).padStart(2,"0")+"   "+title,refs,left,bottom,right,top});
}

export function environmentSections(ids:string[],official:boolean){
  const sections:Section[]=[];
  type Bounds=[number,number,number,number];
  const put=(title:string,refs:string[],native:Bounds,draft:Bounds)=>
    addSection(sections,title,refs.filter(id=>ids.includes(id)),...(official?native:draft));
  put("USB-C 输入与识别  /  5 V",["J1","R1","R2"],[35,580,455,785],[40,800,740,1080]);
  put("稳压与滤波  /  3.3 V",["U4","C5","C6","C8"],[470,580,1135,785],[760,800,1720,1080]);
  put("主控与复位  /  STM32",["U3","R5","C1","C2","C7","C9"],[35,230,555,565],[40,40,800,780]);
  put("温湿度采集  /  I2C",["U1","U2","R3","R4","C3","C4"],[570,230,1135,565],[820,310,1720,780]);
  const io=[ids.includes("J2")?"串口通信":"",ids.includes("D1")?"状态指示":""].filter(Boolean);
  put(io.join("与"),["J2","R6","D1"],[35,35,455,215],[820,40,1720,290]);
  return sections;
}
