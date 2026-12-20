import type {Run} from "../wish/store.ts";
import type {Diagram} from "./design.ts";
import {csv} from "../parts/csv.ts";

// Port numbers below belong to the module boundary, never to an unverified IC.
// Keep the excitation pair, sensor pair and load returns off the logic supply.
const logic="VIO",g="GND",load="VACT";
const i2c=["SDA","SCL"];
const channels:Record<string,string[]>={
  probe:["TEMP_DQ"],oxygen:["O2_ADC"],scale:["WT_DATA","WT_CLK"],display:i2c,clock:i2c,env:i2c,
  light:i2c,baro:i2c,motion:i2c,memory:i2c,gas:i2c,adc:i2c,range:i2c,
  motor:["M_IN1","M_IN2"],button:["KEY_IN"],buzzer:["BUZ_EN"],uart:["TX","RX"],
  wireless:["RF_TX","RF_RX"],rfid:["RF_SCK","RF_MOSI","RF_MISO","RF_CS"],comm:["COM_TX","COM_RX"],
  hid:["USB_DP","USB_DM"],mic:["MIC_WS","MIC_CLK","MIC_DATA"],audio:["AUD_IN"],sound:["PLAY"],
  hall:["HALL_IN"],level:["LEVEL_IN"],soil:["SOIL_ADC"],pressure:["PRESS_IN"],ir:["IR_RX"],
  led:["LED_EN"],dial:["ENC_A","ENC_B"],drive:["LOAD_EN"],touch:["TOUCH_IN"],vibration:["VIB_EN"],
  signal:["SIG_IN"],timer:["TIMER_OUT"],servo:["SERVO_PWM"],slot:["SD_CS","SD_CLK","SD_MOSI","SD_MISO"],
  scanner:["SCAN_TX","SCAN_RX"]
};
const actuators=new Set(["motor","servo","drive","vibration"]);
const base=new Set(["mcu","power","battery","usb","charge"]);
const outputs=new Set(["motor","servo","drive","vibration","display","led","buzzer","uart","sound","audio","wireless","comm","hid"]);
type Module={id:string,title:string,nets:string[]};
const pins=(nets:string[])=>Object.fromEntries(nets.map((n,j)=>[String(j+1),n]));

export function moduleDesign(run:Run,suggested?:number) {
  const {plan,fields:f}=run.brief;
  if(!plan||plan.needsPurpose)throw Error("请先确定产品用途");
  const keys=new Map(plan.modules.map(m=>[m.key,m.label]));
  // Older projects used one generic probe/signal key even for two different sensors.
  const text=[f.function,f.features,f.outputs].filter(Boolean).join("。");
  if(/溶[解]?氧/.test(text)&&!/(?:取消|不要|去掉|不再|无需|無需|移除|不[测測]).{0,8}溶[解]?氧/.test(text)&&!keys.has("oxygen"))
    keys.set("oxygen","溶氧调理接口");
  if(/(?:定[时時]|[时時]段|[鬧闹][钟鐘])/.test(text)&&!keys.has("clock")&&!keys.has("timer"))keys.set("clock","定时接口");
  const input=f.voltageV??(typeof suggested==="number"&&Number.isFinite(suggested)&&suggested>0?suggested:undefined);
  const vin=typeof input==="number"&&input>0&&input<=1000?"VIN"+String(input).replace(".","P"):"VIN";
  const left:Module[]=[],right:Module[]=[];
  const signals=new Set<string>();
  let u=2,j=1;
  const moduleKeys=[...keys.keys()].filter(key=>!base.has(key)).sort();
  if(!moduleKeys.length)throw Error("请先确定至少一项输入、输出或执行功能。");
  const hasLoad=moduleKeys.some(k=>actuators.has(k));
  for(const key of moduleKeys){
    const io=key==="led"&&/三色|RGB/i.test(text)?["LED_R","LED_G","LED_B"]:channels[key];
    if(!io)throw Error("请先核对模块接口。");
    const column=outputs.has(key)?right:left;
    const extra=key==="scale"?["EXC_P","EXC_N","BR_P","BR_N"]:key==="motor"?["MOT_A","MOT_B"]:[];
    const supply=actuators.has(key)?[logic,load,g]:[logic,g];
    const title=key==="scale"?"称重采集接口":key==="oxygen"?"溶氧调理接口":keys.get(key)!;
    column.push({id:"U"+(++u),title,nets:[...supply,...io,...extra]});
    for(const net of io)signals.add(net);
    if(extra.length)column.push({id:"J"+(++j),title:key==="scale"?"称重桥接口":"电机接口",nets:extra});
  }
  const design:Diagram={name:"WishBoard-M4",pcb:false,sheetNames:["P1"],
    powers:{GND:"down",VIO:"up",VACT:"up"},parts:[],sch:{place:{},wires:[],flags:[],ports:[]}};
  const names:Record<string,string>={};
  function add({id,title,nets}:Module,x:number,y:number){
    names[id]=title;
    design.sch.place[id]=[x,y,0];
    const ports=nets.map((n,k)=>(k+1)+":"+n+":P:"+(k<Math.ceil(nets.length/2)?"L":"R"));
    design.parts.push({id,name:title,value:title,pins:pins(nets),pinoutSource:"WishBoard logical module ports only",
      symbol:{name:"WB_PORT_"+id,designator:id[0],pitch:200,halfW:500,pins:ports,groups:[{name:"",pins:ports}]}});
  }
  const passive=(id:string,value:string,nets:string[],x:number,y:number)=>{
    design.sch.place[id]=[x,y,0];names[id]=value;
    design.parts.push({id,name:value,value,symbol:id[0]==="R"?"RES":"CAP",pins:pins(nets)});
  };
  // Explicit zones: sources at the top, sensing on the left, load drivers on
  // the right and controller with its pull-ups and bypass in the middle.
  const pulls=[...signals].filter(n=>["TEMP_DQ","SDA","SCL","KEY_IN"].includes(n));
  const rows=Math.max(3,left.length,right.length,Math.ceil((signals.size+2)/10)+Math.ceil(pulls.length/2)+1);
  const top=rows*120+100;
  const source=keys.has("usb")?"USB 供电":keys.has("battery")&&!keys.has("charge")?"电池输入":"电源输入";
  add({id:"J1",title:source+(input?" "+input+" V":""),nets:[vin,g]},230,top);
  add({id:"U2",title:keys.has("charge")?"充电及稳压":"输入保护与稳压",
    nets:[g,vin,logic,...(hasLoad?[load]:[]),...(keys.has("charge")?["VBAT"]:[])]},690,top);
  if(keys.has("charge"))add({id:"J"+(++j),title:"电池接口",nets:["VBAT",g]},1150,top);
  else passive("C2","CIN_TBD",[vin,g],1150,top);
  const n=Math.ceil((signals.size+2)/2);
  add({id:"U1",title:"主控接口",nets:[logic,g,...signals]},690,top-130-Math.max(0,n-2)*10);
  left.forEach((m,k)=>add(m,230,top-120*(k+1)));
  right.forEach((m,k)=>add(m,1150,top-120*(k+1)));
  passive("C1","CDEC_TBD",[logic,g],690,100);
  pulls.forEach((net,k)=>passive("R"+(k+1),"RPU_TBD",[logic,net],k%2?820:560,190+Math.floor(k/2)*100));
  const bom=csv([["位号","功能","网络","核对状态"],...design.parts.map(p=>[p.id,names[p.id],Object.values(p.pins).join(" / "),"逻辑草稿，待选型"])]);
  const notes=["仅表示模块端口，编号不对应芯片管脚。接口协议、上拉与去耦为待核对的设计假设。",
    input?(suggested?"暂按建议输入 ":"输入 ")+input+" V。":"输入电压待定。",
    "VIO 为逻辑电源，电压及电平转换待核对。",...(hasLoad?["VACT 为独立负载电源，额定电压、启动电流和保护待选型。"]:[]),
    ...(signals.has("O2_ADC")?["溶氧探头经调理后接入模拟采集口，量程及校准待核对。"]:[]),
    ...(signals.has("SDA")?["共享 I²C 接口的电压、地址和上拉阻值待校核。"]:[])];
  return {design,bom,notes};
}
