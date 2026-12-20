import type {Choice} from "../parts/types.ts";

type At=[number,number];
type Position=[number,number,number];
type Part={id:string,name?:string,ic?:string,lcsc?:string,footprint?:string,symbol?:string|{name:string,designator:string,pins:string[],groups?:{name:string,pins:string[]}[],pitch:number,halfW:number},value:string,
  pins:Record<string,string>,pinoutSource?:string,polarity?:Record<string,string>};
type Wire={net:string,points:At[],label:boolean};
type Terminal={net:string,at:At,kind:string,dir?:{x:number,y:number}};
export type Geometry={parts:{ref:string,pins:{num:string,net:string,rotation:number,sheetAt:At}[]}[]};

// 固定功能分区，采用原理图坐标。未使用的引脚明确标成 NC，禁止按针脚编号猜测连线。
const locations:Record<string,Position>={
 J1:[250,920,0],R1:[560,980,0],R2:[560,880,0],U4:[980,920,0],
 C5:[1270,980,0],C6:[1270,880,0],C8:[1530,920,0],
 U3:[540,410,0],C1:[210,660,0],C2:[210,530,0],R5:[210,400,0],
 C7:[210,270,0],C9:[210,140,0],J2:[1070,150,0],R6:[1470,210,0],D1:[1470,110,0],
 R3:[1050,675,0],R4:[1480,675,0],U1:[1050,510,0],U2:[1480,510,0],
 C3:[1050,390,0],C4:[1480,390,0]
};
const v="VCC3V3", g="GND", nc="NC", bus=["SDA","SCL"];
// 客户端库符号使用 A4 单页。离线逻辑符号引脚间距更大，单独使用宽幅画布。
const compact:Record<string,Position>={
 J1:[200,670,0],R1:[380,710,0],R2:[380,630,0],U4:[620,670,0],
 C5:[850,710,0],C6:[850,630,0],C8:[1040,670,0],
 U3:[380,380,0],C1:[140,500,0],C2:[140,440,0],R5:[150,380,0],
 C7:[140,320,0],C9:[140,260,0],J2:[160,110,0],R6:[340,150,0],D1:[340,80,0],
 R3:[730,500,0],R4:[990,500,0],U1:[730,380,0],U2:[1000,380,0],
 C3:[730,270,0],C4:[1000,270,0],
};
const f030=["BOOT0","PF0","PF1","NRST","VDDA","PA0","PA1","PA2","PA3","PA4","PA5","PA6","PA7","PB1","VSS","VDD","PA9","PA10","PA13","PA14"];
const g030=["PB7","PB9","PC15","VDD","VSS","NRST","PA0","PA1","PA2","PA3","PA4","PA5","PA6","PA7","PB0","PA11","PA12","PA13","PA14","PB6"];
const passives:Record<string,[string,string,string]>={
 R1:["5.1k","CC1",g],R2:["5.1k","CC2",g],R3:["4.7k",v,"SDA"],R4:["4.7k",v,"SCL"],
 R5:["10k","BOOT0",g],R6:["1k","STATUS","LED_A"],D1:["RED","LED_A",g],
 C1:["100nF",v,g],C2:["100nF","NRST",g],C3:["100nF",v,g],C4:["100nF",v,g],
 C5:["1uF","VBUS",g],C6:["1uF",v,g],C7:["1uF",v,g],C8:["4.7uF",v,g],C9:["10nF",v,g],
};
const pins=(nets:string[])=>Object.fromEntries(nets.map((net,i)=>[String(i+1),net]));
export function defineSchematic(choice:Choice,official=false){
 const refs=new Map(choice.rows.flatMap(r=>r.refs.map(ref=>[ref,r.part] as const)));
 const parts:Part[]=[],place:Record<string,Position>={};
 function add(p:Part){
  if(!refs.has(p.id)||!locations[p.id])throw Error("物料清单缺少 "+p.id);
  place[p.id]=official?compact[p.id]:locations[p.id];
  parts.push(p);
 }
 function chip(id:string,names:string[],nets:string[],outputs:string[]=[]){
  const value=refs.get(id)?.mpn;
  if(!value||names.length!==nets.length)throw Error("引脚定义不完整 "+id);
  if(official){
    if(id==="J1"&&choice.usb!=="C7507408")throw Error("此母座尚未匹配到准确的官方库封装，请切换到 TYPE-C 6PIN DT。");
    add({id,ic:value,lcsc:refs.get(id)!.code,value,pins:id==="J1"?
      {A5:"CC1",B5:"CC2",A12:g,B12:g,A9:"VBUS",B9:"VBUS","7":g}:pins(nets)});
    return;
  }
  const symbol={name:"WB_"+id.replace("U2","U1")+"_"+refs.get(id)!.code,designator:id[0],pitch:names.length>3?200:20,halfW:400,
   pins:names.map((name,j)=>(j+1)+":"+name+":"+(outputs.includes(name)?"O":name==="SDA"?"B":"P")+":"+(j<Math.ceil(names.length/2)?"L":"R"))};
  const pinoutSource=id==="U3"?"https://www.st.com/resource/en/datasheet/"+(choice.mcu==="C32908"?"stm32f030f4":"stm32g030f6")+".pdf":
   /^U[12]$/.test(id)?"https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=8":
   refs.get(id)?.datasheet||"WishBoard logical interface";
  add({id,name:value,value,symbol,pins:pins(nets),pinoutSource});
 }
 chip("J1",["GND1","VBUS1","CC1","CC2","VBUS2","GND2"],[g,"VBUS","CC1","CC2","VBUS",g]);
 chip("U4",["VIN","VSS","CE","NC","VOUT"],["VBUS",g,"VBUS",nc,v],["VOUT"]);
 const isF=choice.mcu==="C32908";
 if(!isF&&choice.mcu!=="C724040")throw Error("未核对主控引脚");
 const signals:Record<string,string>={VDD:v,VDDA:v,VSS:g,NRST:"NRST",BOOT0:"BOOT0",
   [isF?"PA9":"PB6"]:bus[1],[isF?"PA10":"PB7"]:bus[0]};
 if(refs.has("J2"))Object.assign(signals,{PA2:"TX",PA3:"RX"});
 if(refs.has("D1"))signals.PA0="STATUS";
 const names=isF?f030:g030;
 chip("U3",names,names.map(n=>signals[n]||nc),["PA0","PA2"]);
 for(const id of ["U1","U2"])if(refs.has(id)){
   chip(id,["SDA","ADDR","ALERT","SCL","VDD","nRST","R","VSS","EP"],
    ["SDA",id==="U1"?g:v,nc,"SCL",v,nc,g,g,g]);
 }
 if(refs.has("J2"))chip("J2",["TX","RX","GND"],["TX","RX",g]);
 for(const [id,[value,a,b]] of Object.entries(passives))if(refs.has(id))
    add({id,name:value,value,symbol:id[0]==="R"?"RES":id[0]==="C"?"CAP":"LED",pins:pins([a,b]),
      footprint:id[0]==="R"?"R0603":id[0]==="C"?"C0603":"LED0603",
      ...(id==="D1"?{polarity:{"1":"+","2":"-"}}:{})});
 if(parts.length!==refs.size||!refs.has("U1")||refs.has("U2")!==refs.has("C4"))throw Error("位号与物料不一致");
 return {name:"WishBoard-M4",pcb:false,parts,sheetNames:[official?"01_ENVIRONMENT":"P1"],powers:{GND:"down",VBUS:"up",VCC3V3:"up"},
  sch:{place,wires:[] as Wire[],flags:[] as Terminal[],ports:[] as Terminal[]}};
}
export type Diagram=Omit<ReturnType<typeof defineSchematic>,"powers">&{powers:Record<string,string>};

// 版面中所有符号均使用零度放置。短引线按功能区域限制在左右或上下，不跨过器件本体。
export function wireSheet(design:Diagram,geom:Geometry,onPart?:(ref:string,pins:Geometry["parts"][number]["pins"],leads:Wire[])=>void){
 const wires:Wire[]=[];
 const nets:Record<string,string[]>={};
 for(const item of geom.parts){
   const from=wires.length;
   const p={id:item.ref,pins:item.pins};
   const model=design.parts.find(x=>x.id===p.id);
   if(!model||Object.keys(model.pins).length!==p.pins.length)throw Error("器件几何与引脚数不一致 "+p.id);
   for(const pin of p.pins){
     if(pin.net!==model.pins[pin.num])throw Error("脚号与目标网表不一致 "+p.id);
     if(pin.net===nc)continue;
     const [x,y]=pin.sheetAt;
     const native=design.sheetNames[0]!=="P1";
     const len=native?(model.ic?25:20):p.id==="U3"&&!design.powers.VIO?70:50;
     const end:Record<number,At>={0:[x-len,y],180:[x+len,y],90:[x,y-len],270:[x,y+len]};
     if(!end[pin.rotation])throw Error("不支持的引脚方向");
     const at=model.ic?[x+Math.sign(x-design.sch.place[p.id][0])*len,y] as At:end[pin.rotation],net=pin.net;
     // Leave room for the port name between the stub and its section boundary.
     if(native&&(p.id==="C2"||p.id==="R5")&&at[0]<x)at[0]+=10;
     if(native&&(p.id==="U3"||p.id==="R6")&&at[0]>x&&!design.powers[net])at[0]-=10;
     // 电源符号与端口交错引出，避免相邻引脚的标注重叠。
     const kind=design.powers[net as keyof typeof design.powers];
     if(kind){
       const offset=Number(pin.num.replace(/\D/g,""))%2===0?(native?20:30):0;
       at[0]+=Math.sign(at[0]-x)*offset;
       design.sch.flags.push({net,at,kind});
     }else design.sch.ports.push({net,at,kind:"BI",dir:{x:Math.sign(at[0]-x),y:Math.sign(at[1]-y)}});
     wires.push({net,points:[[x,y],at],label:false});
     (nets[pin.net]??=[]).push(p.id+"."+pin.num);
   }
   onPart?.(item.ref,item.pins,wires.slice(from));
 }
 if(geom.parts.length!==design.parts.length||Object.values(nets).some(list=>list.length<2))
   throw Error("存在遗漏的器件或悬空的网络");
 design.sch.wires=wires;
 return nets;
}
