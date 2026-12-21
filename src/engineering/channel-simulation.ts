import type {Channel} from "./channels.ts";
const rounded=(v:number)=>+v.toPrecision(7);

// Circuit equations for independent branches. Same values as the bound symbol and PCB pads.
export function channelSimulation(s:Channel){
 const {kind,r,second:b,v}=s,rc=kind==="lowpass"||kind==="contact",led=kind==="led";
 const tau=r*b,gain=b/(r+b),hz=1/(2*Math.PI*tau);
 const limits:Record<string,number>={};
 let summary:string,note:string;
 if(rc){
   limits.tauMs=rounded(tau*1000);limits.rise10to90Ms=rounded(Math.log(9)*tau*1000);
   limits.riseTo70Ms=rounded(-Math.log(.3)*tau*1000);
   if(kind==="lowpass"){
     limits.cutoffHz=rounded(hz);
     summary="低通截止 "+limits.cutoffHz+" Hz · 时间常数 "+limits.tauMs+" ms";
     note="假设理想信号源与高阻负载。电位器输出阻抗会降低截止频率。";
     if(s.cutoff&&Math.abs(hz/s.cutoff-1)>.05)throw Error("仿真截止频率偏差超过 5%，请核对阻容值");
   }else{
     limits.closedMA=rounded(v/r*1000);
     summary="触点释放升至 70% 需 "+limits.riseTo70Ms+" ms · 按下稳态 "+limits.closedMA+" mA";
     note="只计算触点释放后的充电。未验证真实弹跳、放电尖峰与接收端施密特门限。";
   }
 }else if(led){
   limits.currentMA=rounded((v-b)/r*1000);limits.totalMA=rounded(s.count*(v-b)/r*1000);
   limits.minMA=rounded((v-2.2)/r*1000);limits.maxMA=rounded((v-1.6)/r*1000);
   summary="单路 "+limits.currentMA+" mA · 全亮 "+limits.totalMA+" mA";
   note="红光 LED 采用 1.9 V 恒压降模型。按 1.6–2.2 V 估算范围，未验证驱动电流、亮度或热效应。";
 }else{
   limits.gain=rounded(gain);limits.outputV=rounded(v*gain);limits.outputOhm=rounded(r*gain);
   limits.loaded100kV=rounded(v*gain*1e5/(1e5+r*gain));
   summary="高阻输出 "+limits.outputV+" V · 衰减比 "+limits.gain;
   note="假设理想电压源。已附 100 kΩ 负载对照，采样时间与 ADC 输入阻抗待核对。";
 }
 const xMax=rc?6*tau*1000:v;
 const sweep=Array.from({length:121},(_,i)=>{
   const x=xMax*i/120;
   const y=rc?v*(1-Math.exp(-x/(tau*1000))):led?Math.max(0,x-b)/r*1000:x*gain;
   return [rounded(x),rounded(y)];
 });
 const yMax=sweep.at(-1)![1],xAxis=rc?"t (ms)":"Vin (V)",yAxis=led?"I (mA)":"Vout (V)";
 const points=sweep.map(([x,y])=>[rounded(80+x/xMax*730),rounded(344-y/yMax*258)].join(",")).join(" ");
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 410" font-family="Segoe UI, sans-serif" fill="#1c4545">'+
   '<rect width="880" height="410" fill="#f6faf9"/><text x="80" y="42" font-size="21">'+summary+'</text>'+
   '<path d="M80 66 V344 H825" fill="none" stroke="#8ca7a5"/><polyline stroke="#067f71" stroke-width="4" fill="none" points="'+points+'"/>'+
   '<text x="10" y="70">'+yAxis+'</text><text x="15" y="98">'+(+yMax.toPrecision(4))+'</text><text x="58" y="361">0</text>'+
   '<text x="713" y="372">'+rounded(xMax)+' '+xAxis+'</text></svg>';
 return {report:{kind,spec:s,limits,summary,note,xAxis,yAxis,scope:"每路相同的标称等效计算，未计板级寄生、器件容差与实测。"},
   csv:[xAxis+","+yAxis,...sweep.map(row=>row.join(","))].join("\n")+"\n",svg,sweep};
}
