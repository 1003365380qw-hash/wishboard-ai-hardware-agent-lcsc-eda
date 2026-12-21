import type {Diagram} from "../schematic/design.ts";
import {mm,type Layout} from "./layout.ts";
import {riseLimit} from "../../skills/wishboard-hardware/scripts/limits.ts";

const round=(x:number)=>Number(x.toFixed(5));
const scales:Record<string,number>={"":1,k:1e3,n:1e-9,u:1e-6,p:1e-12};
function value(raw:string,kind:string){
 const match=/^(\d+(?:\.\d+)?)([knup]?)(F?)$/.exec(raw);
 if(!match||match[3]!==kind||Number(match[1])<=0)throw Error("仿真缺少实际元件参数");
 return Number(match[1])*scales[match[2]];
}
export function lengths(layout:Layout){
 const sums:Record<string,number>={};
 for(const t of layout.pcb.tracks){
   for(let i=1;i<t.points.length;i++){
     const [x,y]=t.points[i-1],[a,b]=t.points[i];
     sums[t.net]=(sums[t.net]??0)+Math.hypot(x-a,y-b)*mm;
   }
 }
 return sums;
}
// 一阶集中参数模型。在每个负载阶跃间采用 RC 精确解，时间和单位随波形记录。
export function simulate(design:Diagram,layout:Layout,extraPf=0,phase:"placed"|"routed"="routed"){
 if(!Number.isFinite(extraPf)||extraPf<0||extraPf>10000)throw Error("仿真附加电容超出范围");
 const nets=lengths(layout),sensors=design.parts.filter(p=>/^U[12]$/.test(p.id));
 const rail="VCC3V3",ground="GND",supply=3.3;
 const pair=(id:string,a:string,b:string)=>{
   const p=design.parts.find(p=>p.id===id);
   if(!p||p.pins["1"]!==a||p.pins["2"]!==b)throw Error("仿真缺失支路 "+id);
   return value(p.value,id.startsWith("C")?"F":"");
 };
 const caps=design.parts.filter(p=>/^C\d+$/.test(p.id)&&p.pins[1]===rail&&p.pins[2]===ground);
 const capF=caps.reduce((s,p)=>s+value(p.value,"F"),0);
 if(!capF||!caps.some(p=>p.id==="C6")||!sensors.length||sensors.some((p,i)=>p.pins[2]!==[ground,rail][i]))
    throw Error("仿真需要输出去耦和已核对的传感器地址脚");
 const timing=riseLimit(sensors,100);
 const lines=["SDA","SCL"].map((net,i)=>{
   const ohm=pair("R"+(i+3),rail,net);
   if(phase==="routed"&&!nets[net])throw Error("仿真缺少总线铜线 "+net);
   const length=phase==="placed"?0:nets[net];
   const viaCount=phase==="placed"?0:layout.pcb.vias.filter(p=>p.net===net).length;
   const pf=10+8*sensors.length+length*0.18+viaCount*0.5+extraPf;
   // TI SLVA689 的 I²C 30% 至 70% 上升时间，另算 +5% R 和 +30% C 的组合。
   const tauNs=ohm*pf/1000,riseNs=Math.log(7/3)*tauNs,worstNs=riseNs*1.05*1.3;
   return {net,ohm,mm:round(length),viaCount,pF:round(pf),tauNs:round(tauNs),
     riseNs:round(riseNs),worstNs:round(worstNs),standard:worstNs<=1000,fast:worstNs<=300,
     marginNs:round(timing.limitNs-worstNs),meetsDevice:worstNs<=timing.limitNs};
 });
 const baseA=.008,stepA=.040,responseUs=12,r=.45;
 // 负载上升后 12 µs 内按调节器尚未补偿的恒流差计算，之后用等效输出阻抗恢复。
 const endA=baseA+stepA,settled=supply-endA*r,start=supply-baseA*r;
 const worstC=capF*.6;
 function output(us:number,c:number){
   const t=us-5;
   if(t<=0)return start;
   const low=start-stepA*1e-6*Math.min(t,responseUs)/c;
   return t<=responseUs?low:settled+(low-settled)*Math.exp(-(t-responseUs)*1e-6/(r*c));
 }
 const wave=Array.from({length:301},(_,i)=>{
   const ns=i*5,us=i*.15;
   return [ns,...lines.map(l=>supply*(1-Math.exp(-ns/l.tauNs))),us,output(us,capF),output(us,worstC)].map(round);
 });
 const led=design.parts.some(p=>p.id==="D1")?round((supply-1.9)/pair("R6","STATUS","LED_A")*1000):null;
 const low=output(17,worstC);
 const assumptions={railV:supply,loadMa:[8,48],regulatorDelayUs:responseUs,outputOhm:r,capacitanceMinRatio:.6,
   inputPf:10,sensorPf:8,tracePfMm:.18,viaPf:.5,extraPf,ledVf:1.9,minimumTargetV:3.0,busTargetKHz:100};
 const report={model:"lumped-rc/v2",phase,assumptions,timing,lines,outputCaps:caps.map(p=>p.id),capUf:round(capF*1e6),
   minV:round(output(17,capF)),worstV:round(low),ledMa:led,
   passed:low>=assumptions.minimumTargetV&&lines.every(l=>l.meetsDevice),
   scope:(phase==="placed"?"布线前估算，未计走线和过孔电容。":"")+"目标 100 kHz，按 SHT3x-DIS 要求用 Fast-mode 的 300 ns 验收。等效 RC 和假设负载，未使用芯片宏模型，未验证固件、EMC 或温升。",
   reference:"https://www.ti.com/lit/an/slva689/slva689.pdf"};
 const csv="t_ns,SDA_V,SCL_V,t_us,VCC_V,VCC_derated_V\n"+wave.map(w=>w.join(",")).join("\n")+"\n";
 const spice=["* WishBoard I2C release, lumped RC only","V1 VCC 0 3.3",
   ...lines.flatMap(l=>["R"+l.net+" VCC "+l.net+" "+l.ohm,"C"+l.net+" "+l.net+" 0 "+l.pF+"p IC=0"]),
   ".tran 5n 1.5u UIC",".print tran V(SDA) V(SCL)",".end",""].join("\n");
 const plot=(x:number,col:number,unit:string,span:number,lo:number,hi:number,title:string,legend:string)=>{
   const pts=(j:number)=>wave.map(w=>round(x+w[col]*440/span)+","+round(251-(w[j]-lo)/(hi-lo)*160)).join(" ");
   return `<text x="${x}" y="43" font-size="21" font-weight="600">${title}</text>
   <text x="${x}" y="68">${legend}</text>`+
   [0,.5,1].map(t=>`<path d="M${x} ${91+t*160}h440" stroke="#dae5e3"/><text x="${x-8}" y="${96+t*160}" text-anchor="end">${(hi-t*(hi-lo)).toFixed(2)}</text>`).join("")+
   [0,.25,.5,.75,1].map(t=>`<text x="${x+t*440}" y="278" text-anchor="middle">${t*span}${unit}</text>`).join("")+
   `<polyline points="${pts(col+1)}" fill="none" stroke="#008466" stroke-width="3"/>
    <polyline points="${pts(col+2)}" fill="none" stroke="#bb6222" stroke-width="2.5" stroke-dasharray="7 4"/>`;
 };
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1130 312" font-family="Arial,sans-serif" font-size="14" fill="#143738"><rect width="1130" height="312" fill="#f6faf9"/>
   ${plot(74,0," ns",1500,0,3.4,"I2C  /  30-70%","SDA  "+lines[0].riseNs.toFixed(1)+" ns     SCL  "+lines[1].riseNs.toFixed(1)+" ns")}
   ${plot(637,3," us",45,Math.floor(low*10)/10,3.32,"3.3 V  /  8 to 48 mA","Nominal  "+report.minV.toFixed(3)+" V     60% C  "+report.worstV.toFixed(3)+" V")}</svg>`;
 return {report,csv,spice,svg,wave};
}
