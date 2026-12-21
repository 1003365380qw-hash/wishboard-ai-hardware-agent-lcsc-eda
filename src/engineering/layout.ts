import type {Diagram} from "../schematic/design.ts";
import type {Fields,Field} from "../wish/types.ts";

export type Point=[number,number];
type Track={net:string,layer:number,width:number,points:Point[]};
type Via={net:string,at:Point,drill:number,diameter:number};
export type BoardSpec={fields:Fields,locks:Field[]};
export type Footprint={ref:string,pads:{num:string,net:string,at:Point,width:number,height:number,layer?:number,boardAt?:Point}[]};
export const mm=0.0254;
const round=(n:number)=>Number(n.toFixed(4));

// IDs are editor identifiers. They do not establish physical stack order or impedance.
export function copperIds(count:number) {
 if(!Number.isInteger(count)||count<2||count>32||count%2)throw Error("铜层数须为 2 至 32 的偶数");
 return [1,2,...Array.from({length:count-2},(_,i)=>i+15)];
}

// 仅对有完整封装定义的板型下铜，结构锁从服务端已保存的版本读取。
export function placement(design:Diagram,spec:BoardSpec){
 const f=spec.fields;
 const size=String(f.boardMm).match(/^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i);
 const w=Number(size?.[1]),h=Number(size?.[2]);
 const get=(id:string)=>design.parts.find(p=>p.id===id);
 if(!size||w<56||w>95||h<34||h>65||f.holes!==0)
   throw Error("该采集电路的范围为 56–95 × 34–65 mm 矩形板、无安装孔，请确认板框和孔数。");
 const layers=Number(f.layers);
 copperIds(layers);
 if(get("U3")?.lcsc!=="C32908"||get("J1")?.lcsc!=="C7507408"||get("U4")?.lcsc!=="C82942"||
    !["C77361","C80862","C90161"].includes(get("U1")?.lcsc??"")||f.points!==(get("U2")?2:1))
   throw Error("工程范围为 STM32F030F4P6、SHT3x-DIS 和 TYPE-C 6PIN DT，请选择匹配方案。");
 if(f.connector||f.indicator||f.traces||spec.locks.some(k=>["connector","indicator","traces"].includes(k)))
   throw Error("工程存在指定接口、指示灯或走线位置。需先导入原板坐标，保留约束并暂停生成。");
 const board={width:round(w/mm),height:round(h/mm),layers};
 // 以 USB 插入口的底边为基准。MCU 的 VDD、VDDA 位于同一列。
 const right=round(board.width-260),first=get("U2")?right-455:right;
 const plan:Record<string,[number,number,number]>={
   J1:[360,201,0],R1:[285,400,180],R2:[435,400,0],U4:[365,605,0],
   C5:[238,535,180],C6:[300.04,723,180],C8:[645,672.56,90],
   U3:[1020,645,0],C1:[1040,840,0],R5:[806.34,485,180],C2:[922.44,438,180],
   C9:[979.65,360,180],C7:[979.65,283,180],R6:[1050,396,270],D1:[1050,270,90],
   J2:[1420,136,0],R3:[856,895,0],R4:[856,825,0],
   U1:[first,1060,0],U2:[right,1060,0],C3:[round(first+87.56),1155,0],C4:[round(right+87.56),1155,0]
 };
 const place=Object.fromEntries(design.parts.map(p=>{
   if(!plan[p.id])throw Error("工程缺少 "+p.id+" 布局");
   return [p.id,plan[p.id]];
 }));
 return {board,pcb:{place,tracks:[] as Track[],vias:[] as Via[],mode:"routed",
   rules:{clearance:6,trackWidth:8,edgeClearance:12,minDrill:12,minRing:5,minAngle:45}}};
}

export type Layout=ReturnType<typeof placement>;

// 手工定义每条铜线的焊盘、分支和换层位置。坐标为 mil，原点位于板框左下角。
export type CopperStep={kind:"track",track:Track}|{kind:"via",via:Via};
export function route(layout:Layout,footprints:Footprint[],emit?:(event:CopperStep)=>void){
 const {place,tracks,vias}=layout.pcb;
 if(tracks.length||vias.length)throw Error("工程已布线，不覆盖既有铜线");
 const padMap=new Map<string,{point:Point,net:string}>();
 for(const f of footprints){
   const [x,y,angle]=place[f.ref],a=angle*Math.PI/180;
   for(const p of f.pads){
     const [u,v]=p.at;
     const point:Point=p.boardAt??[round(x+u*Math.cos(a)-v*Math.sin(a)),round(y+u*Math.sin(a)+v*Math.cos(a))];
     const key=f.ref+"."+p.num;
     let unique=key;
     for(let i=2;padMap.has(unique);i++)unique=key+"#"+i;
     padMap.set(unique,{point,net:p.net});
   }
 }
 const g="GND",v="VCC3V3",b="VBUS";
 const via=(net:string,x:number,y:number):Point=>{
   const at:Point=[round(x),round(y)];
   const via={net,at,diameter:24,drill:12};
   vias.push(via);
   emit?.({kind:"via",via});
   return at;
 };
 const line=(net:string,layer:number,width:number,...nodes:(Point|string)[])=>{
   const points:Point[]=[];
   for(const node of nodes){
     const pad=typeof node==="string"?padMap.get(node):{point:node,net};
     if(!pad||pad.net!==net)throw Error("工程焊盘与网络不符 "+node+" / "+net);
     const pt=pad.point.map(round) as Point,last=points.at(-1);
     if(!last||pt[0]!==last[0]||pt[1]!==last[1])points.push(pt);
   }
   const track={net,layer,width,points};
   tracks.push(track);
   emit?.({kind:"track",track});
 };
 const top=(net:string,...p:(Point|string)[])=>line(net,1,net===b?16:net===v||net===g?12:8,...p);
 const ground=(...p:Point[])=>line(g,2,20,...p);
 // 供电入口。四只屏蔽脚均连地，CC1/CC2 各用一颗下拉。VBUS 从底层跨过 CC 区。
 const tabs=[...padMap.entries()].filter(([k])=>k.startsWith("J1.7")).map(([,p])=>p.point)
   .sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 if(tabs.length!==4)throw Error("工程 USB 屏蔽脚数量变化");
 for(const [lo,hi,pin] of [[tabs[0],tabs[1],"J1.B12"],[tabs[2],tabs[3],"J1.A12"]] as const){
   top(g,lo,hi,[hi[0],291.55],pin);
 }
 top("CC1","J1.A5",[340.315,345],[314.66,370.655],"R1.1");
 top("CC2","J1.B5",[379.685,345],[405.34,370.655],"R2.1");
 top(g,[tabs[0][0],291.55],[tabs[0][0],400],"R1.2");
 top(g,[tabs[2][0],291.55],[tabs[2][0],400],"R2.2");
 top(g,[tabs[0][0],400],via(g,150,400));
 top(g,[tabs[2][0],400],via(g,570,400));
 top(b,"J1.B9",[300.155,232],[320.155,212],[399.835,212],[419.835,232],"J1.A9");
 top(b,"J1.B9",via(b,300.155,347));
 line(b,2,16,[300.155,347],via(b,300.155,495));
 top(b,[300.155,495],[300.155,535],"C5.1");
 top(b,[300.155,535],[327.6,535],"U4.1",[327.6,605],[402.4,605],"U4.3");
 top(g,"U4.2",via(g,365,500));
 top(g,"C5.2",via(g,150,535));
 top(v,"U4.5","C6.1",[500,723],[578,645],"C8.1",[760,645],[1007.21,645]);
 top(g,"C6.2",via(g,220,723));
 top(g,"C8.2",via(g,645,747));
 ground([150,535],[150,400],[150,146],[570,146],[570,400],[570,500],[570,723],[220,723]);
 ground([365,500],[570,500]);
 ground([645,747],[645,723],[570,723]);
 // MCU 去耦与复位。底层回流主干跨过 UART 和指示灯信号。
 top(v,"C7.1","C9.1","U3.5",[1007.21,645],"U3.16",[1007.21,805],[1012.44,810.23],"C1.1");
 top(g,"U3.15",[1032.8,805],[1067.56,839.76],"C1.2",via(g,1120,840));
 top("BOOT0","U3.1",[904.84,499],[890.84,485],"R5.1");
 top(g,"R5.2",via(g,730,485));
 top("NRST","U3.4",[981.61,475],[950,443.39],"C2.1");
 top(g,"C2.2",via(g,850,438));
 top(g,"C9.2",[952.09,330],"C7.2");
 top(g,[952.09,330],via(g,899,330));
 const trunk:Point[]=[[570,400],[680,400],[730,400],[850,400],[899,400],[1050,400],[1100,400]];
 if(place.J2)trunk.push([1520,400]);
 ground(...trunk);
 ground([730,485],[730,400]);ground([850,438],[850,400]);ground([899,330],[899,400]);
 ground([1120,840],[1120,420],[1100,400]);ground([680,400],[680,1155]);
 if(place.D1){
   top("STATUS","U3.6",[1032.8,480],[1050,462.8],"R6.1");top("LED_A","R6.2","D1.1");top(g,"D1.2",via(g,1050,182));
   ground([1050,182],[1050,400]);
 }
 if(place.J2){
   top("TX","U3.8",[1083.98,410],[1320,173.98],"J2.1");
   top("RX","U3.9",[1109.57,475],[1420,164.57],"J2.2");
   line(g,2,20,[1520,400],"J2.3");
 }
 // SCL changes layer only between plated through vias. Keep Inner1 available as return copper.
 const clockLayer=layout.board.layers>2?16:2;
 top(v,[760,645],[760,825],[760,895],[760,1190],[810,1240]);
 top(v,[760,825],"R4.1");top(v,[760,895],"R3.1");
 top("SDA","U3.18",[956.02,895],[956.02,911],[982.02,937]);
 top("SDA","R3.2",[956.02,895]);
 top("SCL","U3.17",via("SCL",981.61,899));
 top("SCL","R4.2",via("SCL",925,825));
 line("SCL",clockLayer,8,[925,825],[925,842.39],[981.61,899]);
 let sda=982.02,scl=981.61,rail=810,ret=680;
 for(const n of place.U2?[1,2]:[1]){
   const x=place["U"+n][0],u="U"+n+".",c="C"+(n+2)+".";
   const a=x-29.53,k=x+29.53;
   top("SDA",[sda,937],[a,937],u+"1");
   line("SCL",clockLayer,8,[scl,899],[k,899],via("SCL",k,976));
   top("SCL",[k,976],u+"4");
   top(v,[rail,1240],[x+60,1240],c+"1",[x+60,1137.715],u+"5");
   top(g,c+"2",via(g,x+170,1155));
   line(g,1,8,u+"7",u+"8",via(g,x-85,1107.245));
   line(g,1,8,u+"7",[x-9.85,1060],u+"9");
   ground([ret,1155],[x-85,1155],[x+170,1155]);
   ground([x-85,1107.245],[x-85,1155]);
   if(n===1)line(g,1,8,u+"2",[x-9.85,1060]);
   else{
     line(v,1,8,u+"2",[x-9.85,994],[x-5,989.15],via(v,x-5,978));
     line(v,2,10,[x-5,978],via(v,x+85,1068));
     top(v,[x+85,1068],[x+85,1085],[x+60,1110],[x+60,1137.715]);
   }
   sda=a;scl=k;rail=x+60;ret=x+170;
 }
 return layout;
}

// 丝印一律从板底边方向阅读。连接器、阻容左右分列，给焊盘和测试探针留空。
export function legend(layout:Layout){
 const offsets:Record<string,Point>={
   J1:[-279,15],J2:[177,-14],U3:[182,-16],U4:[99,11],U1:[-28,-131],U2:[-28,-131],
   R1:[-27,48],R2:[-25,48],R3:[-23,43],R4:[-23,-70],R5:[-35,43],R6:[52,-15],
   C1:[-25,44],C2:[-143,-57],C3:[-19,42],C4:[-19,42],C5:[-21,48],C6:[-23,42],
   C7:[-130,-17],C8:[55,-16],C9:[-130,-17],D1:[52,-14]
 };
 return Object.fromEntries(Object.entries(layout.pcb.place).map(([ref,[x,y]])=>{
   const [dx,dy]=offsets[ref];
   return [ref,{x:round(x+dx),y:round(y+dy),fontSize:32,strokeWidth:5,angle:0,origin:"LEFT_BOTTOM"}];
 }));
}
