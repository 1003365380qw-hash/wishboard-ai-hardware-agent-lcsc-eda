import type {Run} from "../wish/store.ts";
import type {Diagram} from "../schematic/design.ts";
import {addSection,type Section} from "../schematic/sections.ts";
import {copperIds,mm,type Footprint,type Layout,type Point} from "./layout.ts";
import type {Progress} from "./generate.ts";

export type Channel={kind:"lowpass"|"divider"|"led"|"contact",count:number,v:number,r:number,second:number,
 layers:number,width:number,height:number,cutoff?:number};
const rounded=(v:number)=>+v.toFixed(5);
const clean=(s:string)=>s.normalize("NFKC").replace(/\s/g,"").replace(/濾/g,"滤").replace(/壓/g,"压")
 .replace(/電/g,"电").replace(/針/g,"针").replace(/紅/g,"红").replace(/觸/g,"触")
 .replace(/點/g,"点").replace(/歐/g,"欧").replace(/獨/g,"独").replace(/層/g,"层").replace(/機/g,"机");
// A channel is selected by electrical function and actual component values, never project ID.
// Deliberately exclude mixed circuits until the remaining blocks have verified footprints.
export function channelSpec(run:Run):Channel|undefined{
 const {fields:f}=run.state;
 if(run.brief.status!=="ready_for_review"||!run.brief.plan)return;
 const text=clean([f.function,f.features,f.outputs,f.mcu,f.connector].join("，"));
 const raw=clean(run.brief.text);
 const source=text+"，"+raw;
 const matches=(["lowpass","divider","led","contact"] as const).filter(k=>({
   lowpass:/RC低通|低通滤波/i,divider:/电阻分压|分压衰减/,led:/LED限流|限流指示|红色LED/i,
   contact:/上拉去抖|上拉消抖|干接点|乾接点/
 })[k].test(source));
 if(matches.length!==1||!/(?:不需要|无需|不用|無需|不要|无|無)(?:主控|MCU|单片机)/i.test(source)
    ||!/2\.54mm排针/i.test(source)||!source.includes("独立"))return;
 const kind=matches[0],led=kind==="led",divider=kind==="divider";
 const allow=kind==="contact"?["signal","power","button"]:led?["led","signal"]:["signal"];
 if(run.brief.plan.modules.some(m=>!allow.includes(m.key))||f.mcu&&!/(?:无|不|無)/.test(String(f.mcu))||
   f.holes!==0||f.traces||f.mounting||f.indicator||f.requireParts||f.excludeParts||
   /柔性|软板|軟板|铝基|鋁基|圆形|圓形|异形|異形|屏蔽|固定位置|指定位置|隔离|隔離|双面贴|阻抗控制/.test(source))return;
 const counts=new Set([...source.matchAll(/(\d+)路/g)].map(m=>+m[1]));
 const count=[...counts][0],v=Number(f.voltageV),layers=Number(f.layers);
 if(counts.size!==1||count<1||count>8||!(v>0&&v<=5)||!layers||layers%2||layers<2||layers>32||
   f.points!==undefined&&Number(f.points)!==count)return;
 copperIds(layers);
 // Unit prefixes are case sensitive even where "ohm" and "OHM" are equivalent.
 const values=(s:string)=>[...s.matchAll(/(\d+(?:\.\d+)?)([kMm]?)(?:Ω|欧姆?|ohms?)/gi)].map(m=>
   Number(m[1])*(m[2]==="M"?1e6:m[2]==="m"?1e-3:m[2]?1000:1));
 const requested=values(raw),extracted=values(text);
 if(requested.length&&extracted.length&&JSON.stringify(requested)!==JSON.stringify(extracted))return;
 const src=requested.length?raw:text;
 const ohms=requested.length?requested:extracted;
 if(ohms.length!==(divider?2:1)||ohms.some(v=>v<100||v>1e6))return;
 if(divider){
   const [upper,lower]=src.split("下臂");
   if(!lower||!upper.includes("上臂")||values(upper.split("上臂")[1])[0]!==ohms[0]||values(lower)[0]!==ohms[1])return;
 }
 const r=ohms[0],cap=[...source.matchAll(/(\d+(?:\.\d+)?)([pnμu])F/gi)].map(m=>
   Number(m[1])*({p:1e-12,n:1e-9,u:1e-6,"μ":1e-6} as Record<string,number>)[m[2].toLowerCase()]);
 const second=divider?ohms[1]:led?1.9:cap[0];
 if(!(second>0)||!divider&&!led&&(new Set(cap).size!==1||second>1e-6||!source.includes("对地")&&!source.includes("對地"))
   ||led&&(!/红色?LED/i.test(source)||v<=2.2||(v-1.6)/r>.01)||v*v/r>.08)return;
 const cutoff=source.match(/(?:截止频率|截止頻率)(?:约|約|为|為)?(\d+(?:\.\d+)?)(k?)Hz/i);
 if(kind==="lowpass"&&/截止/.test(source)&&!cutoff)return;
 const size=String(f.boardMm??"").match(/^([\d.]+)[x×]([\d.]+)$/i);
 if(f.boardMm&&!size)return;
 const width=size?rounded(+size[1]/mm):led?720:800,height=size?rounded(+size[2]/mm):count*(led?320:420);
 if(!(width>=690&&width<=4000&&height>=count*(led?300:400)&&height<=5000))return;
 return {kind,count,r,second,v,layers,width,height,...(cutoff?{cutoff:+cutoff[1]*(cutoff[2]?1000:1)}:{})};
}
const V=(s:Channel)=>"VCC"+String(s.v).replace(".","V");
const value=(n:number)=>n>=1000?(n/1000)+"k":String(n);
const names={
 lowpass:["模拟输入与输出","低通串联电阻","对地滤波电容"],
 divider:["电压采样接口","分压上臂","分压下臂"],
 led:["独立驱动接口","支路限流","红光指示"],
 contact:["触点与读出接口","电平上拉","去抖电容"]
};
const pins=(nets:string[])=>Object.fromEntries(nets.map((net,i)=>[String(i+1),net]));
export function channelPlan(s:Channel){
 const {kind,count,width,height,layers}=s;
 copperIds(layers);
 const led=kind==="led",div=kind==="divider",button=kind==="contact",delta=led?50:100;
 const design:Diagram={name:"WishBoard-M4",pcb:false,parts:[],sheetNames:["01_CHANNELS"],powers:{GND:"down",...(button?{[V(s)]:"up"}:{})},
  sch:{place:{},wires:[],flags:[],ports:[]}};
 const layout:Layout={board:{width,height,layers},pcb:{place:{},mode:"routed",tracks:[],vias:[],
  rules:{clearance:6,edgeClearance:12,trackWidth:8,minDrill:12,minRing:5,minAngle:45}}};
 const refs:string[][]=[[],[],[]],sections:Section[]=[];
 const add=(part:Diagram["parts"][number],col:number,row:number,pos:[number,number,number])=>{
   design.parts.push(part);refs[col].push(part.id);layout.pcb.place[part.id]=pos;
   design.sch.place[part.id]=[270+450*col,150+(count-row)*170,0];
 };
 for(let i=1;i<=count;i++){
   const y=rounded(height*(count-i+.5)/count),x=rounded(width*.57);
   const feed=button?V(s):"IN"+i,mid=(button?"KEY":led?"LED":"OUT")+i;
   const ic="KH-2.54PH180-1X"+(led?2:3)+"P-L11.5";
   add({id:"J"+i,ic,value:ic,...(led?{}:{lcsc:"C2932698"}),pins:pins(led?[feed,"GND"]:[feed,mid,"GND"])},
     0,i,[180,y,270]);
   add({id:"R"+i,name:value(s.r),symbol:"RES",footprint:"R0603",value:value(s.r),pins:pins([feed,mid])},1,i,[x,rounded(y+delta),0]);
   const amount=led?"RED":div?value(s.second):rounded(s.second*1e9)+"nF";
   add({id:led?"D"+i:div?"R"+(i+count):"C"+i,name:amount,value:amount,symbol:led?"LED":div?"RES":"CAP",
      footprint:led?"LED0603":div?"R0603":"C0603",pins:pins([mid,"GND"]),...(led?{polarity:{"1":"+","2":"-"}}:{})},2,i,[x,rounded(y-delta),led?0:180]);
 }
 refs.forEach((ids,k)=>addSection(sections,names[kind][k],ids,50+450*k,50,490+450*k,280+(count-1)*170));
 const bom="\uFEFFReference,Value,Footprint,Status\n"+design.parts.map(p=>[p.id,p.value,p.footprint??p.ic,"待核定料号及额定参数"].join(",")).join("\n")+"\n";
 return {design,bom,sections,layout,spec:s};
}

export function connectChannels(plan:ReturnType<typeof channelPlan>,geo:Footprint[],progress:Progress){
 const {layout,spec:s}=plan,{place,tracks}=layout.pcb;
 const pads=new Map<string,{point:Point,net:string}>();
 for(const f of geo){
   const [x,y,a]=place[f.ref],angle=a*Math.PI/180;
   for(const p of f.pads){
     const [u,v]=p.at;
     pads.set(f.ref+"."+p.num,{point:p.boardAt??[rounded(x+u*Math.cos(angle)-v*Math.sin(angle)),rounded(y+u*Math.sin(angle)+v*Math.cos(angle))],net:p.net});
   }
 }
 const pad=(ref:string,net:string)=>{
   const p=pads.get(ref);
   if(!p||p.net!==net)throw Error("工程焊盘网络不符 "+ref);
   return p.point;
 };
 const line=(net:string,layer:number,...points:Point[])=>{
   const track={net,layer,width:12,points};tracks.push(track);progress("",{kind:"track",track});
 };
 let lastGround:Point|undefined,lastInput:Point|undefined;
 for(let i=1;i<=s.count;i++){
   const button=s.kind==="contact",led=s.kind==="led";
   const j="J"+i,r="R"+i,b=led?"D"+i:s.kind==="divider"?"R"+(s.count+i):"C"+i;
   const feed=button?V(s):"IN"+i,out=(led?"LED":button?"KEY":"OUT")+i;
   const input=pad(j+".1",feed),g=pad(j+(led?".2":".3"),"GND");
   const hi=pad(r+".2",out),lo=pad(b+".1",out),end=rounded(hi[0]+100),y=place[j][1];
   if(hi[0]<=pad(r+".1",feed)[0]||lo[0]<=pad(b+".2","GND")[0])throw Error("工程封装脚序变化，请复核支路方向");
   line(feed,1,input,pad(r+".1",feed));
   line("GND",1,g,pad(b+".2","GND"));
   const join:Point=[end,y];
   line(out,1,hi,[end-30,hi[1]],[end,rounded(hi[1]-30)],join,[end,rounded(lo[1]+30)],[end-30,lo[1]],lo);
   if(!led)line(out,1,pad(j+".2",out),join);
   if(s.count>1){
     const gp:Point=[80,g[1]];line("GND",2,g,gp);
     if(lastGround)line("GND",2,lastGround,gp);
     lastGround=gp;
     if(button){
        const vp:Point=[285,input[1]],layer=s.layers>2?16:2;
        line(feed,layer,input,vp);
        if(lastInput)line(feed,layer,lastInput,vp);
        lastInput=vp;
     }
   }
 }
}
