import type {Run} from "../wish/store.ts";
import {physicalModules} from "../wish/ideas.ts";
import type {Diagram} from "./design.ts";
import {addSection,type Section} from "./sections.ts";
import {csv} from "../parts/csv.ts";
import type {AiDesign} from "../wish/design.ts";
import {terminals} from "../wish/terminals.ts";
import {pcbFromDesign,simulationFromDesign} from "../wish/design-pipeline.ts";

// Port numbers below belong to the module boundary, never to an unverified IC.
// Keep the excitation pair, sensor pair and load returns off the logic supply.
const logic="VIO",g="GND",load="VACT";
const i2c=["SDA","SCL"];
const channels:Record<string,string[]>={
  phoneTx:["PHONE_EN"],budsTx:["BUDS_EN"],watchTx:["WATCH_EN"],tabletOut:["OUT_EN"],
  probe:["TEMP_DQ"],oxygen:["O2_ADC"],scale:["WT_DATA","WT_CLK"],display:i2c,clock:i2c,env:i2c,
  light:i2c,baro:i2c,motion:i2c,memory:i2c,gas:i2c,adc:i2c,range:i2c,
  motor:["M_IN1","M_IN2"],button:["KEY_IN"],buzzer:["BUZ_EN"],uart:["TX","RX"],
  wireless:["RF_TX","RF_RX"],rfid:["RF_SCK","RF_MOSI","RF_MISO","RF_CS"],comm:["COM_TX","COM_RX"],
  hid:["USB_DP","USB_DM"],mic:["MIC_WS","MIC_CLK","MIC_DATA"],audio:["AUD_IN"],sound:["PLAY"],
  hall:["HALL_IN"],level:["LEVEL_IN"],limit:["LIMIT_IN"],soil:["SOIL_ADC"],pressure:["PRESS_IN"],ir:["IR_RX"],
  led:["LED_EN"],dial:["ENC_A","ENC_B"],drive:["LOAD_EN"],touch:["TOUCH_IN"],vibration:["VIB_EN"],
  signal:["SIG_IN"],timer:["TIMER_OUT"],servo:["SERVO_PWM"],slot:["SD_CS","SD_CLK","SD_MOSI","SD_MISO"],
  scanner:["SCAN_TX","SCAN_RX"]
};
const actuators=new Set(["motor","servo","drive","vibration","phoneTx","budsTx","watchTx","tabletOut"]);
const base=new Set(["mcu","power","battery","usb","charge"]);
type Module={id:string,title:string,nets:string[]};
const pins=(nets:string[])=>Object.fromEntries(nets.map((n,j)=>[String(j+1),n]));

// A module key describes a function, while a product can contain many
// channels of that function. Expand quantities before assigning any net or
// reference. Numbers are accepted only next to the named function, with an
// explicit points field as the one project-wide exception.
const numberWords:Record<string,number>={一:1,二:2,兩:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
function quantityFor(key:string,text:string,fields:Record<string,unknown>){
  if(["soil","probe","env","pressure"].includes(key)&&Number.isSafeInteger(fields.points)&&Number(fields.points)>0)
    return Math.min(16,Number(fields.points));
  const word="(\\d+|[一二兩两三四五六七八九十])";
  const names:Record<string,string>={
    soil:"土壤|湿度探头|濕度探頭|浇水|澆水|水泵|水泵",
    probe:"温度探头|溫度探頭|水温探头|水溫探頭",
    env:"温湿度|溫濕度", pressure:"压力|壓力",
    motor:"步进电机|步進電機|电机|電機|电机驱动|電機驅動",
    drive:"水泵|水泵驱动|水泵輸出|水泵输出|风扇|风扇驱动|風扇",
    button:"按键|按鈕|按钮", dial:"旋钮|旋鈕|编码器|編碼器",
    adc:"推杆|滑杆|滑臺|滑台|fader",
    limit:"限位|限位开关|限位開關|行程开关|行程開關",
    level:"液位|液位开关|液位開關",
  };
  const name=names[key]; if(!name)return 1;
  const re=[new RegExp(word+"\\s*(?:路|个|個|支|只|台|组|組|轴|軸)?\\s*(?:独立|獨立|手动|手動|带灯|帶燈)?\\s*(?:"+name+")","i"),
    new RegExp("(?:"+name+")\\s*"+word+"\\s*(?:路|个|個|支|只|台|组|組|轴|軸)?","i")];
  for(const r of re){const m=text.match(r);if(!m)continue;const raw=m[1];const n=/^\d+$/.test(raw)?Number(raw):numberWords[raw];if(Number.isInteger(n)&&n>0)return Math.min(16,n)}
  return 1;
}
function netFor(key:string,net:string,index:number,count:number){
  if(count<2)return net;
  if(["display","clock","env","light","baro","motion","memory","gas","wireless","comm","uart","hid","slot"].includes(key))return net;
  return net+index;
}

function engineeringValue(value:number,resistor:boolean){
  const prefixes:[number,string][]=[[1e9,"G"],[1e6,"M"],[1e3,"k"],[1,""],[1e-3,"m"],[1e-6,"µ"],[1e-9,"n"],[1e-12,"p"],[1e-15,"f"]];
  const [scale,prefix]=prefixes.find(([scale])=>value>=scale)!;
  return Number((value/scale).toPrecision(8))+" "+prefix+(resistor?"Ω":"F");
}

// Logical symbols and section bounds are generated from the same terminals
// used by the electrical solver and routing proposal.
export function aiDesignModuleSheet(run:Run,graph:AiDesign=run.brief.design!){
  const parts=terminals(graph);
  const design:Diagram={name:"WishBoard-M4",pcb:false,sheetNames:["P1"],
    powers:Object.fromEntries(graph.nets.filter(n=>n.rail).map(n=>[n.name,graph.rails.find(r=>r.name===n.rail)?.kind==="ground"?"down":"up"])),
    parts:[],sch:{place:{},wires:[],flags:[],ports:[]}};
  const names:Record<string,string>={},sections:Section[]=[];
  const cols=Math.min(4,Math.ceil(Math.sqrt(parts.length)));
  const longest=Math.max(0,...graph.nets.map(n=>n.name.length));
  const half=Math.max(60,...parts.flatMap(b=>b.pins.map(p=>p.port.length*6+18)));
  const width=Math.ceil(Math.max(500,2*(half+135+longest*8),...parts.map(p=>p.block.title.length*19+120))/20)*20;
  const height=140+20*Math.max(2,...parts.map(p=>Math.ceil(p.pins.length/2)));
  parts.forEach(({ref,block,pins,component},index)=>{
    if(!pins.length)throw Error("原理图功能分区缺少接口："+block.title);
    const left=60+(index%cols)*(width+30);
    const bottom=200+(Math.ceil(parts.length/cols)-1-Math.floor(index/cols))*(height+30);
    names[ref]=block.title;
    const portDefs=pins.map(({pin,port},j)=>pin+":"+port+":P:"+(j<Math.ceil(pins.length/2)?"L":"R"));
    const discrete=pins.length===2&&pins.map(p=>p.pin).sort().join(",")==="1,2"&&
      (component?.kind==="resistor"&&/^R\d+$/.test(ref)?"RES":component?.kind==="capacitor"&&/^C\d+$/.test(ref)?"CAP":null);
    const title=discrete&&component?.valueSI?engineeringValue(component.valueSI,discrete==="RES"):
      block.title.length>12?block.title.slice(0,11)+"…":block.title;
    design.parts.push({id:ref,name:title,value:title,pins:Object.fromEntries(pins.map(p=>[p.pin,p.net])),
      pinoutSource:"AI logical ports, pending device verification",
      symbol:discrete||{name:"WB_AI_"+ref,designator:ref.replace(/\d+$/,""),pitch:200,halfW:half*10,
        pins:portDefs,groups:[{name:"",pins:portDefs}]}});
    design.sch.place[ref]=[left+width/2,bottom+height/2-20,0];
    addSection(sections,block.title,[ref],left,bottom,left+width,bottom+height);
  });
  const bom=csv([["位号","功能块","网络","型号建议","料号建议","封装建议","状态"],
    ...parts.map(({ref,pins,component:c})=>[ref,names[ref],pins.map(p=>p.pin+"="+p.net).join(" / "),
      c?.model??null,c?.lcsc??null,c?.package??null,"AI 网表，待核对封装和实际引脚"])]);
  const notes=["本页完全由 AI 设计状态生成，端点表示功能块接口，不代表真实芯片引脚。",
    ...graph.tests.map(test=>"仿真测试："+test.name+" · "+test.criterion),
    ...(graph.components?.length?["AI 器件候选："+graph.components.map(c=>c.id+" / "+c.kind+(c.model?" / "+c.model:"")).join("；")]:[]),
    ...(graph.decisions?.length?["工程决策："+graph.decisions.map(d=>d.choice+(d.needsApproval?"（待确认）":"")).join("；")]:[]),
    ...(graph.assumptions?.length?["设计假设："+graph.assumptions.join("；")]:[]),
    ...(graph.constraints?.length?["设计约束："+graph.constraints.map(c=>c.expression).join("；")]:[]),
    ...(graph.actions?.length?["待执行动作："+graph.actions.filter(a=>a.requiresApproval).map(a=>a.kind+" → "+a.target).join("；")]:[]),
    ...(graph.board?["PCB 约束来自 AI 设计状态，实际布线仍需导入封装并运行 DRC。"]:["尚未提供板框和布线约束，PCB 阶段保持待定。"] )];
  return {design,bom,notes,sections,graph,simulation:simulationFromDesign(graph),pcb:pcbFromDesign(graph)};
}

export function moduleDesign(run:Run,suggested?:number) {
  if(run.brief.design)return aiDesignModuleSheet(run);
  const {plan,fields:f}=run.brief;
  if(/(?:不需要|无需|不用|無需|不要|无|無)\s*(?:主控|MCU|单片机|單片機)/i.test([run.brief.text,f.function,f.features,f.mcu].join(" ")))
    throw Error("工程禁止添加主控。请核对无源支路、阻容值、通道数、接口与板框，当前条件不能套用控制板。");
  if(!plan||plan.needsPurpose)throw Error("请先确定产品用途");
  const keys=new Map(physicalModules(f,plan.modules).map(m=>[m.key,m.label]));
  // Older projects used one generic probe/signal key even for two different sensors.
  const text=[f.function,f.features,f.outputs,f.controls,f.sensor,f.connector].filter(Boolean).join("。");
  // Preserve the role of the input. Hall sensors can sense doors, position or speed.
  if(keys.has("hall"))keys.set("hall",/回零|归零|歸零|原[点點]/.test(text)?"霍尔回零检测":
    /[转轉]速|测速|測速/.test(text)?"霍尔转速采集":/门|門|开合|開合/.test(text)?"开合检测":"霍尔位置检测");
  const stop=keys.has("button")&&/急停|[紧緊]急停止/.test(text);
  if(stop)keys.set("button","急停请求输入");
  if(/溶[解]?氧/.test(text)&&!/(?:取消|不要|去掉|不再|无需|無需|移除|不[测測]).{0,8}溶[解]?氧/.test(text)&&!keys.has("oxygen"))
    keys.set("oxygen","溶氧调理接口");
  if(/(?:定[时時]|[时時]段|[鬧闹][钟鐘])/.test(text)&&!keys.has("clock")&&!keys.has("timer"))keys.set("clock","定时接口");
  if(/限位|行程开关|行程開關/.test(text)&&!keys.has("limit"))keys.set("limit","限位开关输入");
  const input=f.voltageV??(typeof suggested==="number"&&Number.isFinite(suggested)&&suggested>0?suggested:undefined);
  const vin=typeof input==="number"&&input>0&&input<=1000?"VIN"+String(input).replace(".","P"):"VIN";
  const groups=new Map<string,Module[]>();
  const signals=new Set<string>();
  let u=2,j=1;
  const moduleKeys=[...keys.keys()].filter(key=>!base.has(key)).sort();
  if(!moduleKeys.length)throw Error("请先确定至少一项输入、输出或执行功能。");
  const hasLoad=moduleKeys.some(k=>actuators.has(k));
  const quantities=new Map<string,number>();
  for(const key of moduleKeys)quantities.set(key,quantityFor(key,text,f as Record<string,unknown>));
  for(const key of moduleKeys){
    const baseIo=key==="led"&&/三色|RGB/i.test(text)?["LED_R","LED_G","LED_B"]:
      key==="adc"&&/推杆|滑杆|滑臺|滑台|fader/i.test(text)?["FADER_ADC"]:channels[key];
    if(!baseIo)throw Error("请先核对模块接口。");
    const column:Module[]=[];
    groups.set(key,column);
    const count=quantities.get(key)??1;
    const extraBase=key==="scale"?["EXC_P","EXC_N","BR_P","BR_N"]:key==="motor"?["MOT_A","MOT_B"]:[];
    const supply=actuators.has(key)?[logic,load,g]:[logic,g];
    const title=key==="scale"?"称重采集接口":key==="oxygen"?"溶氧调理接口":keys.get(key)!;
    for(let index=1;index<=count;index++){
      const suffix=count>1?" "+index:"";
      const io=baseIo.map(net=>netFor(key,net,index,count));
      const extra=extraBase.map(net=>netFor(key,net,index,count));
      const itemTitle=title+suffix;
      column.push({id:"U"+(++u),title:itemTitle,nets:[...supply,...io,...extra]});
      for(const net of io)signals.add(net);
      if(extra.length)column.push({id:"J"+(++j),title:(key==="scale"?"称重桥接口":"电机接口")+suffix,nets:extra});
    }
  }
  const design:Diagram={name:"WishBoard-M4",pcb:false,sheetNames:["P1"],
    powers:{GND:"down",VIO:"up",VACT:"up"},parts:[],sch:{place:{},wires:[],flags:[],ports:[]}};
  const names:Record<string,string>={};
  function add({id,title,nets}:Module){
    names[id]=title;
    const ports=nets.map((n,k)=>(k+1)+":"+n+":P:"+(k<Math.ceil(nets.length/2)?"L":"R"));
    design.parts.push({id,name:title,value:title,pins:pins(nets),pinoutSource:"WishBoard logical module ports only",
      symbol:{name:"WB_PORT_"+id,designator:id[0],pitch:200,halfW:500,pins:ports,groups:[{name:"",pins:ports}]}});
  }
  const passive=(id:string,value:string,nets:string[])=>{
    names[id]=value;
    design.parts.push({id,name:value,value,symbol:id[0]==="R"?"RES":"CAP",pins:pins(nets)});
  };
  const pulls=[...signals].filter(n=>n==="TEMP_DQ"||n==="SDA"||n==="SCL"||/^KEY_IN\d*$/.test(n)||/^ENC_[AB]\d+$/.test(n));
  const supply=String(f.power??"");
  const source=/Type[ -]?C/i.test(supply)?"Type-C 供电":/USB/i.test(supply)||keys.has("usb")?"USB 供电":
    (/电池|電池/.test(supply)||keys.has("battery"))&&!keys.has("charge")?"电池输入":"电源输入";
  add({id:"J1",title:source+(input?" "+input+" V":""),nets:[vin,g]});
  add({id:"U2",title:keys.has("charge")?"充电及稳压":"输入保护与稳压",
    nets:[g,vin,logic,...(hasLoad?[load]:[]),...(keys.has("charge")?["VBAT"]:[])]});
  if(keys.has("charge"))add({id:"J"+(++j),title:"电池接口",nets:["VBAT",g]});
  passive("C2","CIN_TBD",[vin,g]);
  const power=design.parts.map(p=>p.id);
  add({id:"U1",title:"主控接口",nets:[logic,g,...signals]});
  for(const column of groups.values())column.forEach(add);
  passive("C1","CDEC_TBD",[logic,g]);
  // These are explicit draft positions. Keep the supply domain and section
  // of the load. Values and the need for local parts depend on the final IC.
  let cap=2;
  for(const [key,column] of groups){
    if(!["clock","adc","scale","memory","timer","wireless","comm","motion","env","baro","audio","signal","motor","drive","display","oxygen","phoneTx","budsTx","watchTx","tabletOut"].includes(key))continue;
    for(const rail of (actuators.has(key)?[logic,load]:[logic])){
      const id="C"+(++cap),title=rail===logic?"CDEC_TBD":"CBULK_TBD",nets=[rail,g];
      passive(id,title,nets);
      column.push({id,title,nets});
    }
  }
  pulls.forEach((net,k)=>passive("R"+(k+1),"RPU_TBD",[logic,net]));
  const sections=arrange(design,groups,power,keys.has("charge"));
  const bom=csv([["位号","功能","网络","核对状态"],...design.parts.map(p=>[p.id,names[p.id],Object.values(p.pins).join(" / "),"逻辑草稿，待选型"])]);
  const notes=["仅表示模块端口，编号不对应芯片管脚。接口协议、上拉与去耦为待核对的设计假设。",
    input?(suggested?"暂按建议输入 ":"输入 ")+input+" V。":"输入电压待定。",
    "VIO 为逻辑电源，电压及电平转换待核对。",...(hasLoad?["VACT 为独立负载电源，额定电压、启动电流和保护待选型。"]:[]),
    ...(signals.has("O2_ADC")?["溶氧探头经调理后接入模拟采集口，量程及校准待核对。"]:[]),
    ...(stop?["按键仅为逻辑请求。独立停机回路、断电与故障响应均未设计或验证。"]:[]),
    ...(signals.has("SDA")?["共享 I²C 接口的电压、地址和上拉阻值待校核。"]:[]),
    ...[...quantities.entries()].filter(([,n])=>n>1).map(([key,n])=>"已按需求展开 "+keys.get(key)+" 为 "+n+" 个独立通道，网络与位号分别编号.")];
  if(cap>2)notes.push("按模块预留逻辑去耦与负载储能电容。定值、耐压及模块内部已有的器件须按选型复核，不可直接采购或制板。");
  return {design,bom,notes,sections};
}

// Group by purpose before placing any symbol. Keep a sensor bridge or motor
// connector beside its interface, even when the set of other modules changes.
function arrange(design:Diagram,groups:Map<string,Module[]>,power:string[],charge:boolean){
  const sections:Section[]=[],place=design.sch.place;
  const gap=20,margin=70,header=40,bottom=230;
  const block=(title:string,rows:string[][])=>{
    const items=rows.map(refs=>{
      const pins=Object.keys(design.parts.find(p=>p.id===refs[0])!.pins).length;
      return {refs,height:90+20*(Math.ceil(pins/2)-1)};
    });
    return {title,items,height:header+items.reduce((h,item)=>h+item.height,0)};
  };
  const group=(title:string,...keys:string[])=>{
    const modules=keys.flatMap(k=>groups.get(k)??[]);
    const main=modules.filter(m=>!m.id.startsWith("C"));
    return block(main.length===1?main[0].title:title,modules.map(m=>[m.id]));
  };
  const pulls=design.parts.filter(p=>p.id.startsWith("R")).map(p=>p.id);
  const columns=[
    [group("无线充电发射","phoneTx","budsTx","watchTx"),group("有线输出","tabletOut"),
     group("水温与溶氧监测","probe","oxygen"),group("称重采集与桥路","scale"),
     group("环境监测","env","light","baro","gas","soil","pressure","level"),
     group("运动与位置检测","motion","hall","ir","range","limit"),group("信号采集","signal","adc","mic")],
    [block("主控与去耦",[["U1"],["C1"]]),group("时钟与存储","clock","timer","memory","slot"),
     block("信号上拉",pulls.filter((_,i)=>i%2===0).map((_,i)=>pulls.slice(2*i,2*i+2)))],
    [group("人机交互与提示","button","dial","touch","display","led","buzzer"),
     group("电机驱动与执行","motor","servo","drive","vibration"),group("音频输出","audio","sound"),
     group("通信与外设","wireless","comm","uart","hid","scanner","rfid")]
  ].map(column=>column.filter(b=>b.items.length)).filter(column=>column.length);
  const width=columns.length===3?500:columns.length===2?760:1540;
  const right=margin+columns.length*(width+gap)-gap;
  const heights=columns.map(col=>col.reduce((h,b)=>h+b.height+gap,-gap));
  const body=Math.max(...heights);
  const supply=bottom+body+gap;
  addSection(sections,charge?"电源输入与充电管理":"电源输入与稳压",power,margin,supply,right,supply+150);
  power.forEach((ref,i)=>place[ref]=[margin+Math.round((right-margin)*(i+.5)/power.length/10)*10,supply+60,0]);
  columns.forEach((col,index)=>{
    const left=margin+index*(width+gap);
    const count=col.reduce((n,b)=>n+b.items.length,0);
    const extra=(body-heights[index])/count;
    let y=bottom+body;
    for(const b of col){
      const top=y;
      y-=header;
      for(const {refs,height} of b.items){
        const h=height+extra;
        // A right-facing port and its net name extend farther than the power
        // flag on the left. Leave that space inside the pull-up section.
        refs.forEach((ref,i)=>place[ref]=[left+width/2+(refs.length===1?0:i?80:-150),Math.round((y-h/2)/10)*10,0]);
        y-=h;
      }
      addSection(sections,b.title,b.items.flatMap(r=>r.refs),left,Math.round(y),left+width,Math.round(top));
      y-=gap;
    }
  });
  return sections;
}
