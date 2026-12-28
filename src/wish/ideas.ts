import {simplify} from "./local.ts";
import type {Fact,Fields,State} from "./types.ts";
import matches from "../parts/module-parts.json" with {type:"json"};
import stock from "../parts/snapshot.json" with {type:"json"};
import {chargingIntent} from "../web/public/product-intent.js";
import padMap from "../parts/pad-map.json" with {type:"json"};
import {terminals} from "./terminals.ts";
import type {AiDesign} from "./design.ts";
import {partProblem} from "../engineering/graph-parts.ts";

// 产品卡仅提供设计建议。未经用户确认的模块、结构和器件不能写入需求或参与整板核价。
type Profile = [pattern:RegExp,title:string,goal:string,shape:string,blocks:string,question:string,sample:string];
const profiles:Profile[]=[
 [/水杯|保温杯|随行杯|饮水杯|杯盖|智能杯|喝水提醒/,"智能水杯","","disc","",
  "这只杯子最想解决什么问题？可以显示水温、定时提醒喝水，或记录饮水量。","想做一只智能水杯"],
 [/行李秤|电子秤|厨房秤|称重|体重秤/,"电子秤","称重","wide","scale",
  "需要称多重的物品？希望能分辨到多少克？","给咖啡手冲壶做一台带计时的电子秤"],
 [/喂食|出粮|投喂/,"自动喂食器","控制出粮","wide","motor",
  "每次出粮按重量还是按电机转动时间控制？卡住后希望如何处理？","想做一个能远程投喂的小型鱼粮机"],
 [/土壤|浇水|滴灌|灌溉|花盆|盆栽|绿植/,"植物养护器","植物养护","long","soil",
  "希望只提示缺水，还是要自动浇水？探头离主板多远？","盆栽土壤干了就亮红灯"],
 [/鱼缸|水族|水温|水下|液体温度/,"水温检测器","水温监测","long","probe",
  "探头接触水还是贴在容器外壁？需要覆盖什么温度范围？","水族箱水温超出范围就闪灯提示"],
 [/尾灯|自行车|刹车灯|骑行/,"骑行尾灯","运动感应提示","long","motion led",
  "如何触发亮灯？需要在一次充电后使用多久？","自行车减速亮灯，停车后自动熄灭"],
 [/快捷键|一键静音|麦克风静音|会议静音|宏键盘|USB\s*HID/i,"桌面快捷键","发送快捷键","square","hid button",
  "连接哪种设备？每颗按键分别要发送什么操作？","给直播间做个一键切场景的 USB 快捷键"],
 [/记录仪|记录器|记录板|记录卡|micro\s*SD|TF\s*卡|数据记录/i,"数据记录器","本地存储数据","wide","",
  "需要记录多长时间？是否要给每一条记录保存日期和时间？","想把户外气压变化按时间写入 TF 卡"],
 [/风扇|除湿|排风|温控器/,"环境控制器","控制通风或调温","wide","drive",
  "负载的额定电压和最大电流是多少？达到哪个条件就停止？","给机柜做一块能控制排风扇的温控板"],
 [/倒计时|计时器|番茄钟|计时钟|定时器/,"计时器","计时","square","clock",
  "怎样设置时长，到点后怎样提醒？","开会用的桌面番茄钟，到点震动提醒"],
 [/呼吸灯|氛围灯|夜灯|灯带|调光灯/,"灯光控制板","灯光控制","disc","led",
  "希望灯光如何变化？要驱动多少颗灯、用什么电源？","床头小夜灯，触摸切换亮度"],
 [/光照|照度|光强|BH1750/i,"光照采集板","光照采集","long","light",
  "在室内还是户外测光？需要区分多小的照度变化？","教室窗台做光照采集，串口输出"],
 [/二氧化碳|CO[2₂]|空气质量|空气检测/i,"空气质量计","空气质量监测","wide","",
  "具体监测哪些指标，多久更新一次读数？","工作室里测二氧化碳，通风不足时亮灯"],
 [/门磁|开门|门窗|开合|关门|门铃|门开着|门没关/,"门窗感应器","开合检测","long","hall",
  "感应器和磁铁最多相隔多远？打开多久后提醒？","冰柜门开着超过两分钟就提醒我"],
 [/闹钟|时钟|电子钟|小钟|日历/,"桌面时钟","显示时间","wide","clock",
  "断电后要继续走时吗？期望如何校时？","给书桌做一只断电也能记住时间的小钟"],
 [/测距|距离检测|避障|靠近|接近感应/,"距离感应器","距离检测","long","range",
  "最近和最远距离是多少，检测到目标后执行什么动作？","靠近橱窗时点亮展示灯"],
 [/水位|液位|漏水|积水|水[桶箱池缸].{0,4}(?:快满|溢出|见底)/,"液位监测器","液位监测","long","level",
  "需要知道连续高度还是只判断是否达到警戒线？","蓄水桶快满时蜂鸣提醒"],
 [/麦克风|录音|噪声|声控|分贝/,"声音采集器","声音采集","square","mic",
  "只判断声音强弱还是要保存原始录音？","做一个图书馆噪声提醒器"],
 [/RFID|刷卡|读卡|门禁/i,"感应读卡器","读卡","square","rfid",
  "使用什么卡、工作频率和读取距离是多少？","给桌游做个刷卡计分底座"],
 [/振动|震动|倾斜|姿态|摇晃|加速度|计步/,"运动检测器","运动状态检测","disc","motion",
  "希望区分哪些动作，静止多久后进入待机？","行李箱被移动或倾斜时记录时间"],
 [/节拍器|音箱|音响|播放器|音乐盒/,"音频设备","播放声音","wide","audio",
  "声音从哪里来？扬声器的阻抗和功率是多少？","给练琴用的节拍器加一个旋钮"],
 [/红外|光电门|计数器|客流/,"光电检测器","光电检测","long","ir",
  "被测物体离传感器多远？每秒最多触发几次？","手工流水线想用红外光电门计数"],
 [/电压表|分压|测电压|电压采集/,"电压采集板","电压采集","wide","adc",
  "需要测量的直流电压范围和分辨率是多少？","给实验台做一个低压直流电压表"],
 [/气压|海拔|高度计/,"气压采集板","气压采集","square","baro",
  "关注绝对气压还是相对海拔变化？","想在爬山时记录气压变化"],
 [/显示牌|名牌|电子纸|价签|字幕牌/,"电子显示牌","显示信息","wide","display",
  "需要多大的可视区域，多久更新一次内容？","做一张随时能更新文字的电子纸价签"],
];
export const library=profiles.map(([,title,,,blocks,,sample])=>({title,sample,blocks:blocks.split(" ").filter(Boolean)}));
const find=(text:string)=>profiles.find(([,title])=>title===text)??profiles.find(([p])=>p.test(simplify(text)));
const thermal=/温湿度|温度|湿度|测温|测湿/;
const scenes=/干燥盒|干燥箱|耗材盒|防潮箱|温室|大棚|储物柜|仓库|冷藏箱|展柜|卧室|孵化箱|宠物箱|冰箱/;
const units:Record<string,[string,string,string?]>={
  pressure:["压力感测","确认量程、受力面积、通道数及曲面安装"],
  scanner:["光学识别","需确认码制、读取距离与识别模块接口"],
  signal:["信号处理","明确采样带宽、滤波和所需处理能力"],
  servo:["位置控制","核对行程、扭矩、脉冲控制和独立供电"],
  comm:["有线通信","核对协议、电平、隔离和终端匹配"],
  sound:["语音播放","确定音频来源、存储容量以及扬声器功率","C910544"],
  mcu:["控制核心","核对接口、存储和休眠功耗","C32908"],
  power:["供电管理","按电源和峰值电流选择稳压与保护"],
  button:["按键输入","确认数量、位置和防抖方式"],
  clock:["时钟与定时","先判断软件计时是否足够，独立时钟为备选","C722469"],
  led:["指示灯","核对颜色、亮度和驱动电流","C2286"],
  display:["显示模组","确定尺寸、接口、电压和开窗"],
  scale:["称重采集","核对桥式传感器量程及标定，另配称重元件","C6705483"],
  motion:["运动检测","确认方向、振动阈值和唤醒条件","C15134"],
  drive:["负载驱动","外接负载需复核电流、散热与保护","C347475"],
  motor:["电机驱动","按电机类型、启动及堵转电流复核","C50506"],
  probe:["外接温度探头","候选仅为感温芯片，封装本身不能充当防水探头","C9753"],
  oxygen:["溶氧采集","核对探头、信号调理模块、接口电平与校准方式"],
  soil:["土壤探头","校准介质与含水率，确认防腐与接线方式"],
  level:["液位检测","确认传感方式和容器材质"],
  limit:["限位开关","确认常开/常闭、数量与接线方式"],
  hid:["USB 控制","核对 HID 协议、数据线和固件","C111367"],
  wireless:["无线通信","核对蓝牙或 Wi-Fi 协议、功耗及天线净空","C2838502"],
  light:["照度采集","检查光窗、透光率和量程","C78960"],
  hall:["开合检测","核对磁铁极性、距离与动作阈值","C18221460"],
  slot:["存储卡座","只含卡座，另计存储卡与供电滤波","C91145"],
  memory:["数据存储","核对记录长度、写入寿命和容量","C6482"],
  env:["空气温湿度","仅用于空气环境，需复核精度和通风","C80862"],
  gas:["二氧化碳","核对预热、通风及校准条件","C3659421"],
  charge:["电池充电","需另行核对电芯、保护、电流与温升","C16581"],
  timer:["555 定时","校验时基、供电范围和输出能力","C7593"],
  dial:["旋钮编码器","确认手感、轴高和固定方式","C370970"],
  touch:["触摸输入","验证面板厚度与抗干扰能力","C42422127"],
  buzzer:["蜂鸣提示","确定声压、频率和静音方式"],
  vibration:["振动提示","电机和驱动需按负载另行选型"],
  baro:["气压采集","核对量程、通气和安装","C92489"],
  mic:["数字麦克风","核对采样率、声孔位置和接口","C5438445"],
  audio:["音频功放","核对扬声器和供电能力","C910544"],
  range:["测距模组","核对反射率、盲区和光窗","C91199"],
  rfid:["射频读卡","核对卡协议和天线匹配","C11322"],
  adc:["模拟采集","保护、输入范围和精度需核算","C700177"],
  ir:["红外接收","核对发射端波长、距离和抗环境光能力","C264296"],
  uart:["串口输出","确认电平和线序，连接电脑可能还需转接器","C2932698"],
  usb:["Type-C 接口","仅作电源端口候选，数据接口需另选","C7507408"],
  phoneTx:["手机无线发射","匹配发射模组、线圈和散热，不能用电芯充电芯片替代"],
  budsTx:["耳机无线发射","核对小功率发射模组、线圈位置与异物检测"],
  watchTx:["手表充电模组","按指定手表核对兼容模组、供电和安装尺寸"],
  tabletOut:["有线充电输出","独立核对供电协议、端口电流、限流和温升"],
  battery:["电池连接","确认电池类型、极性、保护和续航"],
};
export const blockLabels=Object.fromEntries(Object.entries(units).map(([key,[label]])=>[key,label]));
const signals:[RegExp,string][]=[
 [/压力|压强|受力|应变|按压力/,"pressure"],[/条码|二维码|扫码|扫描/,"scanner"],
 [/播报|朗读|语音播放|报时|扬声器|喇叭|扩音/,"audio"],
 [/音高|频谱|音准|滤波|波形/,"signal"],[/麦克风|拾音|录音|噪声/,"mic"],
 [/霍尔|门磁|磁铁/,"hall"],[/舵机|伺服/,"servo"],[/RS.?485|以太网|CAN总线|Modbus/i,"comm"],
  [/限位|行程开关|行程開關/,"limit"],
 [/计时|计次|计数|时长|秒表|周期/,"clock"],[/存起来|断电保留|保存记录|记忆|存储|保存数据|离线记录/,"memory"],
 [/传到手机|同步到手机|手机同步|传给手机|手机上查看|推送到手机/,"wireless"],
 [/开关灯|色灯|信号灯|补光灯|灯带|灯珠|发光|闪烁/,"led"],
 [/串口|UART/i,"uart"],[/OLED|LCD|屏幕|显示|数码管/i,"display"],[/充电/,"charge"],
 [/灯光|亮灯|指示灯|闪灯|亮红灯|呼吸灯|点亮.{0,6}灯|(?<!O)LED/i,"led"],[/有源蜂鸣|蜂鸣|响铃|声音提醒/,"buzzer"],
 [/时钟|定时|每隔|每天|时间戳|每.{0,5}分钟|倒计时/,"clock"],[/旋钮|编码器/,"dial"],
 [/无线|蓝牙|Wi-?Fi|\bBLE\b|手机接收|发到手机/i,"wireless"],[/按钮|按键/,"button"],[/触摸/,"touch"],
 [/micro\s*SD|TF\s*卡|SD\s*卡/i,"slot"],[/震动提醒|振动提醒/,"vibration"],
 [/浇水|开泵|水泵|风扇|加热|继电器|电磁阀/,"drive"],[/电机|出粮/,"motor"],
 [/555/,"timer"],[/饮水量|称重|重量/,"scale"],[/水温|探头.*水|测温杯/,"probe"],[/温湿度|空气湿度/,"env"],
 [/光照|照度/,"light"],[/二氧化碳|CO[2₂]/i,"gas"],[/加速度|减速|倾斜/,"motion"],
 [/气压|海拔/,"baro"],[/红外/,"ir"],[/测距|接近感应/,"range"],[/射频|读卡/,"rfid"],
 [/USB\s*HID/i,"hid"],[/电池/,"battery"],[/Type-C/i,"usb"],
];
function positive(text:string) {
 return simplify(text).split(/[。,\n!?;、]/).filter(t=>!/(?:不需要|不要|不用|不带|无需|去掉|不加|取消|不含|禁用)/.test(t)).join(" ");
}
// 与概念板共用功能识别规则，防止下一轮只补批量时丢掉存储、通信等扩展要求。
const basic=new Set(["env","uart","usb","led","display","battery","wireless"]);
const extension=(s:string)=>signals.some(([re,key])=>!basic.has(key)&&re.test(s));
const extra=/水温|水里|防水|液体|土壤|浇水|光照|风扇|电池|充电|水泵|电机|加热|继电器|电磁阀|蜂鸣|震动|振动|触摸|触控|旋钮|按钮|开泵|控制负载|测距|声音|定时|红外|CO[2₂]|二氧化碳|存储卡|保存数据|记录仪|(?:micr[o0])?(?:SD|TF)\s*卡|断电保存|时间戳|HID|离线记录|无线|计时|气压|称重|喝水|饮水|每隔|每.{1,6}分钟|静音|公斤|出粮|刹车|加速度|减速|喂食|卡粮|堵转|门磁|液位|读卡|条码|扫描|摄像|喇叭|扬声器|马达|舵机|RS.?485|以太网|MQTT|LoRa|GPS|北斗|NB-IoT|USB数据|蓝牙|Wi-?Fi|蓝芽|非接触|热电偶|热敏|浸入|冷冻|高温|精度.{0,4}℃/i;
const create=/(?:想|需要|帮我|请|给我|重新|另外|再)?(?:做|设计|制作|开发|新建|造|卖)(?:一个|一款|一台|一只|个|块|一块|一张|一套|一枚|一双|款|台|只|张|一支|一支新的)?\s*([^,。!?\n]{2,30})/;
const purposePattern=/传到手机|时长|计时|开合|数字信号|存起来|压力|麦克风|条码|播报|屏幕显示|检测|称重|亮灯|霍尔|色灯|提示音|提醒喝水|定时提醒|饮水量|杯盖|杯底|外壁|防水|可拆|清洗|探头位置|光窗|量程|每秒|室内|户外|室外|勒紧|舵机|控制|存储|电流|电压范围|距离|分辨率|续航/;
const newSubject=/(?:仓库|空气|房间|展柜|厨房|阳台|办公室|琴盒|衣柜|书柜|.*?(?:柜|盒|手柄|终端|设备|仪器|手套|喂食器|书签|灯|计|背包|水壶|小车|闹钟|乐器|手表|鼠标|耳机|温室|相机|鱼缸|花盆|秤|播放器|饮水机|控制器|感应器|开关|琴|手环|防盗器|存钱罐|台历|门铃|喇叭|玩具|键盘|计数器|扫描仪|显示器|音箱|报警器|水杯|灯带|计时器|调音器|标签|提词器))(?=想|要|的|能|测|监|用|[。,!]|$)/;
export function detectProduct(text:string) {
 const s=simplify(text), k=find(s);
 if(k===profiles[0])return k[1];
 if(!k&&!s.match(scenes)&&s.match(/(?:发出|检测|感知|播报|统计|记录|控制|想用).{1,12}(?:信号|提醒|灯|状态|数据|变化|声音)/))
   return s.split(/[,。]/)[0].slice(0,20);
 const explicit=s.match(create)?.[1]?.trim();
 if(explicit&&/手柄|手套|书签|调音器|提词器|倒计时器|喂食器|尾灯|行李秤|记录板|计数器|键盘|报警器|播放器|音箱|夜灯|电压表|门铃|开关|温度计/.test(explicit)&&explicit.length<=18)return explicit;
 if(k) return k[1];
 const scene=s.match(scenes)?.[0];
 if(scene) return scene;
 const subject=s.match(newSubject)?.[0]?.replace(/^.*?的/,"").replace(/^我想做/,"");
 if(subject&&subject.length<=12&&!/测点|接口|增加|修改|改为|板框|不要|原来/.test(subject))return subject;
 const match=s.match(create)?.[1]?.trim();
 if(match&&!/^\d|块|预算|测点|接口|批量|尺寸|改版|元件|传感器|安装孔|测量|采购|双层|四层/.test(match))
   return match.replace(/^(一个|一台|一只|一块)/,"").slice(0,22);
 if(thermal.test(s))return "温湿度采集板";
}
export function startsProduct(prior:State,text:string,dialog=false) {
 const s=simplify(text), current=simplify(String(prior.fields.product||prior.fields.function||""));
 if(!current||!prior.revision)return false;
 // Once there is an active conversation, only a top-level instruction can
 // change project identity. A component request can contain "做一个" anywhere.
 if(dialog){
   const request=s.trim().replace(/^(?:(?:请你|请|帮我|麻烦|我想|我要|现在|你)\s*)+/,"");
   if(/^(?:别|不|取消)/.test(request))return false;
   if(/^(?:另开|新建|创建|新开|切换到|换成|换)(?:一个|个|一份)?(?:新)?(?:项目|产品|工程|设计项目)|^(?:换个产品|新产品[,:：]|另一个项目|换一个产品)/.test(request))return true;
   if(/(?:在这|这套|这个|当前|原来|现有|本项目|这款|这版|给它|附加|外观|结构|模型|改成|改为|修改|加上|换成|保留|支架|底座|盖子|外壳|按钮|按键|夹具|把手|开孔|零件|配件)/.test(request)&&
      !/^(?:另外|另行|单独|独立).{0,9}(?:产品|项目|工程)/.test(request))return false;
   return /^(?:另外|另行|独立|重新开个项目|单独)(?:再)?(?:帮我)?(?:做|制作|设计|开发|造)/.test(request)&&!!detectProduct(text);
 }
 if(/^(?:把|再加|增加|新增|加个|改成|改用|改为|去掉|取消|保留|沿用|还是|只要|调整|改一下|换成|更换|锁定|给这)/.test(s)&&!/换个产品|重新设计/.test(s))return false;
 const name=detectProduct(text);
 if(!name||current.includes(name)||find(current)?.[1]===name)return false;
 if(/水杯|杯盖|保温杯|随行杯/.test(current)&&/水温|饮水|喝水|重量|称重/.test(s)&&!/新建|另外做/.test(s))return false;
 const explicit=create.test(s)||/^(?:换个产品|我想要|我要一|新产品|换一个|换成另)/.test(s);
 if(!explicit&&/^(?:用|通过|希望|需要|每|加|给它|让它|不要|现在|这款|支持|供电|首批|锁定|采用|保留|把|能否|在|选择)/.test(s))return false;
 if(!explicit&&/^\d|^Type-?C|^USB\s*[\d-]|(?:电压|供电|元件预算|安装孔|板框)/i.test(s))return false;
 const otherContext=!!(s.match(scenes)||s.match(newSubject)||/喂食|土壤|麦克风静音|水族|猫砂|水杯|鱼缸|开视频会议|刹车|想用/.test(s));
 return !!(explicit||s.trim()===name||(!find(current)&&otherContext&&name!=="温湿度采集板"));
}
export function extraFacts(text:string,prior:State,local:Fact[]):Fact[] {
 const facts:Fact[]=[];
 const add=(key:Fact["key"],value:string,evidence=text)=>{
   if(!local.some(f=>f.key===key&&f.value===value))facts.push({key,value,evidence});
 };
 const s=simplify(text),k=find(s), old=prior.fields;
 const initial=!old.product&&!old.function;
 if(initial&&!local.some(x=>x.key==="product")){
   const title=detectProduct(text);
   if(title&&title!=="温湿度采集板")add("product",title);
 }
 const cup=/水杯|杯盖|保温杯|随行杯/.test(String(old.product||k?.[1]));
 const part=(pattern:RegExp)=>positive(s).match(pattern);
 if(cup){
   const selected=[part(/(?:水温|温度|测温)/)&&"水温检测",part(/喝水|定时提醒|饮水提醒|提醒饮水/)&&"饮水提醒",part(/饮水量|摄入量|喝了多少/)&&"饮水量记录"].filter(Boolean);
   if(selected.length&&!local.some(f=>f.key==="function"))add("function",selected.join("、"));
 }else if(!old.function&&!local.some(f=>f.key==="function")){
   if(k&&k[2])add("function",k[2]);
   else if(purposePattern.test(positive(s))||extra.test(positive(s))){
     const action=text.split(/[,，。!！；;]+/).filter(t=>purposePattern.test(positive(t))||extra.test(positive(t))).join("，");
     if(action)add("function",action);
   }
 }
 if(!local.some(f=>f.key==="outputs")){
   if(part(/显示|屏显/))add("outputs","本地显示");
   if(part(/亮灯|闪灯|亮红灯|灯光提醒|灯光提示/))add("outputs","灯光提示");
   if(part(/USB\s*HID/i))add("outputs","USB HID");
 }
 for(const str of text.split(/[,，。!！；;\n]/)){
   const phrase=str.trim();
   const more=positive(phrase).replace(/蓝牙|Wi-?Fi|RS-?485/gi,"");
   const detail=/切场景|快捷键|按一下|点亮|断电|接触水|Windows|macOS|Linux|安卓|温度范围|贴在|最长|小时/i.test(more);
   if(phrase&&(extra.test(more)||purposePattern.test(more)||extension(more)||detail)&&!/^(?:锂电池|干电池|电池)(?:\s*[\d.]+\s*[Vv])?供电$/.test(simplify(phrase))
     && !/预算|成本控制|锁定|保留接口|保留原/.test(more))add("features",phrase,phrase);
 }
 return facts;
}
export function outsideScope(f:Fields,text="") {
 const request=positive([f.product,f.function,f.controls,f.features,text].filter(Boolean).join("。"));
 const different=find(positive(String(f.product??"")));
 return !!(different || extra.test(request) || extension(request) || /水杯|鱼缸|水族|杯盖|土壤|盆栽|花盆|水下|水温|仓储记录|保温杯/.test(request));
}
export function scopeIssue(f:Fields,text="") {
 if(outsideScope(f,text))return "这项需求有空气温湿度板未覆盖的功能。下方只列候选模块，整板成本待核。";
 if(!thermal.test(simplify(String(f.function))))return "当前只提供功能方案，尚未验证整板物料。";
 if(f.outputs&&String(f.outputs).split("、").some(o=>!["串口","UART","灯光提示","无需输出"].includes(o)))return "当前方案还需核对显示或通信模块，无法沿用原有整板估算。";
 return "";
}

function selectedModules(ids:Set<string>,undecided:boolean) {
 return Array.from(ids).map(key=>{
   const [label,note,candidate]=units[key];
   const code=undecided?undefined:candidate;
   const part=code?(matches as Record<string,{mpn:string,package:string,brand:string}>)[code]??
     (stock as Record<string,{mpn:string,package:string,brand:string}>)[code]:undefined;
   return {key,label,note,...(part?{code,mpn:part.mpn,package:part.package,brand:part.brand}:{})};
 });
}
type ModuleChoice=ReturnType<typeof selectedModules>[number];
// Preserve one slot per drawn block, including repeated or custom functions.
// A proposal with no verified identity can be searched but never priced.
export function graphModules(graph:AiDesign,f:Fields):ModuleChoice[]{
 const excluded=new Set(String(f.excludeParts??"").toUpperCase().split(/[、,，\s]+/));
 return terminals(graph).map(({ref,block,component:c,mapped})=>{
   const repeated=graph.blocks.some(b=>b.key===block.key&&b.id!==block.id);
   const key=repeated?"ref:"+ref:block.key;
   const row={key,label:ref+" · "+block.title};
   if(!c)return {...row,note:"待确定该功能块的器件和引脚。"};
   if(excluded.has(c.lcsc||"-")||excluded.has(c.model?.toUpperCase()||"-"))
     return {...row,note:"候选已按排除条件移除，需要匹配替代型号。"};
   const problem=partProblem(c);
   const item=c.lcsc&&padMap[c.lcsc as keyof typeof padMap];
   if(!item||problem||!c.package||c.status!=="selected")
     return {...row,mpn:c.model,package:c.package,note:problem||"候选器件尚未核定，暂不计价。"};
   const record=stock[c.lcsc as keyof typeof stock]??matches[c.lcsc as keyof typeof matches];
   return {...row,code:c.lcsc,mpn:item.mpn,package:item.package,brand:record?.brand,
     note:mapped?"库内料号已匹配，实物方向与引脚功能仍需复核。":"已匹配器件，逻辑端口待映射至真实引脚。"};
 });
}

export function planModules(f:Fields,plan:{modules:ModuleChoice[],needsPurpose?:boolean},graph?:AiDesign){
 return graph?graphModules(graph,f):physicalModules(f,plan.modules,plan.needsPurpose);
}
// Re-evaluate legacy plans for display, quotes and drawing without modifying project history.
export function physicalModules(f:Fields,modules:ModuleChoice[],undecided=false){
 const intent=chargingIntent(f);
 const ids=new Set(modules.map(m=>m.key));
 if(intent.dock){
   if(!ids.has("battery")&&!/内[置建]电池|內[置建]電池|锂电池|鋰電池/.test(String(f.power)))ids.delete("charge");
   if(intent.phone)ids.add("phoneTx");
   if(intent.watch)ids.add("watchTx");
   if(intent.buds)ids.add("budsTx");
   if(intent.outlet)ids.add("tabletOut");
   if(intent.time){ids.add("clock");ids.add("display");}
   if(intent.alarm)ids.add("buzzer");
 }
 const known=selectedModules(new Set([...ids].filter(k=>Object.hasOwn(units,k))),undecided);
 const excluded=String(f.excludeParts??"").toUpperCase().split(/[、,，\s]+/);
 const required=String(f.requireParts??"").toUpperCase().split(/[、,，\s]+/);
 return known.map((m):ModuleChoice=>{
   const previous=modules.find(p=>p.key===m.key);
   if(m.key==="usb"&&required.includes("C7507407"))
     return {...m,code:"C7507407",mpn:stock.C7507407.mpn,brand:stock.C7507407.brand,package:stock.C7507407.package,
        note:"指定母座的官方库回读料号不符，已暂停报价和实板绑定。"};
   if(previous?.code&&previous.code!==m.code&&!(previous.code==="C7507407"&&m.key==="usb")){
     const {key,label,code,mpn,brand,package:pkg,note}=previous;
     return {key,label,note,code,mpn,package:pkg,brand};
   }
   if(intent.dock&&m.key==="power"&&!undecided&&ids.has("clock")){
     const {mpn,brand}=stock.C82942;
     return {...m,code:"C82942",mpn,brand,package:stock.C82942.package,label:"时钟逻辑稳压",
       note:"仅供独立 5 V 辅助输入降至 3.3 V，不能直接接快充高压或给发射模组供电"};
   }
   return m;
 }).map((m):ModuleChoice=>{
   if(m.code&&excluded.includes(m.code))return {key:m.key,label:m.label,note:"候选已按排除条件移除，需要匹配替代型号。"};
   return m;
 });
}
export function libraryMatch(m:ModuleChoice){
 const item=m.code&&Object.hasOwn(padMap,m.code)?padMap[m.code as keyof typeof padMap]:null;
 if(!item||item.mpn!==m.mpn||item.package!==m.package)return null;
 return item;
}
export function concept(f:Fields,advice?:import("./types.ts").Advice) {
 const p=String(f.product||""), purpose=String(f.function||"");
 if(advice){
   if(advice.design){
     const graph=advice.design;
     const modules=graphModules(graph,f);
     const todo=advice.questions??(advice.question?[advice.question]:[]);
     return {title:graph.title||p||purpose||"新产品",shape:advice.shape,modules,
       designBlocks:graph.blocks.map(block=>({id:block.id,key:block.key,title:block.title,interfaces:block.interfaces})),
       todo:[...new Set(todo)],needsPurpose:false,summary:advice.summary};
   }
   // 模型已根据整段对话取舍模块，不再把历史关键词映射的模块拼回去。
   const ids=new Set(advice.blocks.filter(key=>Object.hasOwn(units,key)));
   const needsPurpose=!purpose&&!f.features;
   if(!ids.size){ids.add("mcu");ids.add("power");}
   return {title:p||purpose||"新产品",shape:advice.shape,modules:physicalModules(f,selectedModules(ids,needsPurpose),needsPurpose),
     todo:advice.questions??(advice.question?[advice.question]:[]),needsPurpose,summary:advice.summary};
 }
 const intent=positive([p,purpose,f.features,f.outputs,f.power].filter(Boolean).join("。"));
 const profile=find(p)??find(intent);
 const cup=profile===profiles[0];
 const todo:string[]=[];
 let needsPurpose=false;
 const ids=new Set<string>(profile?.[4].split(" ").filter(Boolean));
 for(const [re,id] of signals)if(re.test(intent))ids.add(id);
 if(ids.has("slot"))ids.delete("memory");
 if(ids.has("hid")){ids.delete("usb");ids.delete("mic");}
 if(ids.has("soil")||ids.has("probe"))ids.delete("env");
 if(!ids.has("hid")&&!ids.has("wireless")&&!ids.has("timer"))ids.add("mcu");
 ids.add("power");
 if(cup){
   const tasks=[ids.has("probe")&&"测水温",ids.has("scale")&&"记录饮水量",/喝水|饮水提醒|定时提醒/.test(intent)&&"提醒喝水"].filter(Boolean);
   if(!tasks.length){
     todo.push(profiles[0][5]);
     needsPurpose=true;
   }else{
     if(ids.has("probe")&&!/探头.{0,5}(杯盖|杯底|杯身|外壁|接触水)|接触水|非接触/.test(intent))todo.push("探头要直接接触水，还是通过杯壁间接测温？");
     if(ids.has("scale")&&!/杯底|底座|称重/.test(intent))todo.push("可以在杯底加入称重底座吗？这会影响防水和清洗。");
     if(/喝水|饮水提醒/.test(intent)&&!ids.has("led")&&!ids.has("vibration")&&!ids.has("buzzer"))todo.push("喝水提醒用灯光、振动，还是声音？");
     if(!f.power)todo.push("供电考虑可更换电池，还是充电电池？");
     if(!/防水|清洗|可拆/.test(intent))todo.push("电子部分是否可以拆下清洗，还是需要整杯防水？");
   }
 }else if(profile){
   // 用户已给出使用条件时，优先补尚未说明的工程参数。
   const done=(re:RegExp)=>re.test(intent);
   if(ids.has("scale")&&done(/公斤|[0-9]\s*(?:kg|克)/i)){
     if(!done(/分辨|精度|误差/))todo.push("秤上最小要能分辨多少克？这会影响传感器和读数稳定性。");
   }else if(ids.has("motion")&&done(/减速|刹车|停车/)){
     if(!done(/续航|小时/))todo.push("每天骑多长时间，希望充一次电用几天？");
   }else if(ids.has("soil")&&ids.has("drive")){
     if(!done(/水泵.{0,12}(?:电流|\d+\s*[Aa])/))todo.push("水泵的额定电压和启动电流是多少？这决定驱动器和电源的规格。");
   }else if(ids.has("clock")&&ids.has("dial")&&ids.has("buzzer")){
     if(!done(/最长|上限/))todo.push("最长需要计时多久，旋钮每格调多少秒？");
   }else if(ids.has("probe")&&done(/泡在|浸入|接触水|贴在/)){
     if(!done(/量程|温度范围|摄氏|℃/))todo.push("需要覆盖什么温度范围？探头到主板之间需要多长的线？");
   }else if(ids.has("hid")&&done(/切换|静音|切场景/)){
     if(!done(/Windows|macOS|Linux|安卓/i))todo.push("电脑用的是什么系统和软件？我需要核对它实际接收的快捷键。");
   }else todo.push(profile[5]);
 }
 if(!todo.length&&ids.has("wireless")&&!f.batch)todo.push("希望用手机直接读取，还是通过网关远程查看？");
 if(!profile&&!purpose)todo.push("这个产品要为谁解决什么问题？描述一次使用过程就可以。");
 const modules=physicalModules(f,selectedModules(ids,cup&&!purpose),cup&&!purpose);
 const shape=profile?.[3]??"wide", title=p||profile?.[1]||purpose||"新产品";
 const summary=cup&&!purpose?"我先把杯盖里的可用空间按圆形估计。确认你想用它做什么后，再安排传感器和供电。":
   ids.has("hid")?"可以让电脑把它识别成 USB 键盘。按下实体键时发送一组快捷键，由电脑上的软件执行操作。需要显示实际状态时，还要让软件把结果传回按键板。":
   cup&&ids.has("probe")&&ids.has("display")?"可以把显示屏和控制板放在杯盖里，感温探头单独引出。这样能把电子元件和水隔开，杯盖的密封与清洗方式也需要一起考虑。":
   (purpose?"目标是"+purpose+"。":"")+"建议先确认"+modules.slice(0,3).map(x=>x.label).join("、")+"，再核对供电和结构。";
 return {title,shape,modules,todo,needsPurpose,summary};
}
