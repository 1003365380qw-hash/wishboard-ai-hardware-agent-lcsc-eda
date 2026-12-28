import {extractQuantities} from "./quantities.ts";
import {type Extraction, type Fact, type Field, type State} from "./types.ts";

// 等长转换以便保留原句证据。型号以原文为准。
const forms = new Map(("溫温 濕湿 電电 傳传 測测 點点 個个 顆颗 雙双 單单 線线 乾干 殼壳 鎖锁 設设 計计 變变 " +
  "燈灯 顯显 報报 層层 體体 機机 動动 內内 輸输 購购 裝装 壓压 過过 調调 監监 鋰锂 兩两 頭头 數数 無无 " +
  "連连 轉转 鈕钮 藍蓝 風风 總总 與与 刪删 換换 預预 讀读 寬宽 採采 開开 為为 號号 給给 來来 " +
  "盤盘 閃闪 爍烁 徑径 應应 價价 釘钉 絲丝 續续 揚扬 準准 魚鱼 牆墙 邊边 " +
  "現现 讓让 時时 別别 試试 塊块 遠远 還还 澆浇 綠绿 戶户 標标 間间 圖图 聲声 關关 擾扰 " +
  "幫帮 飲饮 庫库 倉仓 貓猫 餵喂 糧粮 稱称 檯台 鍵键 錄录 儲储 門门 鈴铃 鐘钟 語语 靜静 " +
  "會会 麥麦 體体 劑剂 運运 載载 換换 懶懒 觸触 車车 動动 擴扩 線线 檢检 騎骑 氣气 應应 廚厨 " +
  "鬧闹 為为 蓋盖 體体 閥阀 轉转 溫温 繼继 熱热 視视 櫃柜 應应 隔隔 無无 潤润 務务 錶表 認认 " +
  "餘余 樣样 種种 濃浓 營营 換换 幣币 續续 膠胶 後后 於于 顏颜 麵面 髮发 發发 場场 選选 齊齐 鳴鸣 復复").split(" ").map(s=>[s[0],s[1]] as const));

export function simplify(s:string) {
  return s.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/./gu,c=>forms.get(c) ?? c);
}

const lockTargets: Array<[RegExp,Field[]]> = [
  [/外壳|壳体|模具/,["enclosure"]],
  [/板框|板形|板子?尺寸|板子?大小|PCB尺寸/i,["boardMm"]],
  [/孔位|安装孔|固定孔|螺丝孔/,["holes","mounting"]],
  [/接口|插座|连接器|Type[\s-]?C位置/i,["connector"]],
  [/指示灯|(?<!O)LED位置/i,["indicator"]],
  [/走线|布线|铜线/,["traces"]],
  [/整机预算|整机成本|整台预算|单台成本|全包价/,["productBudgetCny"]],
  [/预算|成本上限/,["budgetCny"]],
  [/控制方式|操作方式/,["controls"]],
  [/测点数量|测点数/,["points"]],
  [/主控|MCU|STM32/i,["mcu"]],
  [/层数/,["layers"]],
  [/供电方式/,["power"]],
  [/采购量|批量/,["batch"]],
  [/总线|I[2²]C/i,["bus"]],
  [/湿度精度|湿度典型误差/,["rhErrorPct"]],
  [/Flash|闪存/i,["minFlashKB"]],
  [/传感器型号|感测器型号|SHT3[015]/i,["sensor"]],
];
const keep = /锁定|保留|不变|不改|不动|不换|沿用|保持|维持|不许改|不要动|别动|不能(?:再)?[改动换移]|不要[改换移]|不可[改动换移]|禁止[改动换移]/;
const movement = /(?:移动|挪动|挪到|改动|更换|替换|移到|移至|改到|换到|放到|右移|左移|上移|下移|重新布|重画|重做|扩大|缩小|改成|改为|换个|换掉|换成|修改|改一下|换一个|换外壳|改外壳)/;
export function moving(evidence:string) {
  const text=simplify(evidence);
  return !keep.test(text) && movement.test(text);
}
const excludes = /(?:无|没有|不要|无需|不需要|不用|取消|去掉|关闭|不使用|不带|不加|别用|移除|禁止|不做|不选)(?:再|改用|使用|添加|增加|加装|带|用)?\s*$/;
const outputs: [RegExp,string][]=[
  [/UART|串口|串行口/i,"串口"],[/OLED/i,"OLED"],[/LCD/i,"LCD"],
  [/蓝牙|BLE\b/i,"蓝牙"],[/Wi-?Fi/i,"Wi-Fi"],[/RS[\s-]?485/i,"RS-485"],
];
const functions: [RegExp,string][] = [
  [/温湿度|温度和湿度|温度与湿度|湿度和温度|测温测湿/,"温湿度监测"],
  [/土壤湿度|土壤水分/,"土壤水分监测"],[/湿度|测湿/,"湿度监测"],[/温度|测温/,"温度监测"],
  [/光照|照度|光强/,"光照监测"],[/呼吸灯/,"呼吸灯"],[/水位/,"水位监测"],
  [/倒计时/,"倒计时"],[/分压/,"电压分压"],[/测电压|电压采集|电压表/,"电压测量"],
];
const power: [RegExp,string][]=[
  [/USB[\s-]?C|Type[\s-]?C/i,"Type-C"], [/锂电|锂离子|锂聚合物/,"锂电池"],
  [/干电池|纽扣电池|电池/, "电池"], [/USB/i,"USB"],[/直流(?:供电|输入)|\bDC\b/i,"直流电源"],
];

export function extractLocal(raw:string, prior:State):Extraction {
  const quantities=extractQuantities(raw);
  const facts:Fact[]=[];
  const issues=[...quantities.issues];
  const text=simplify(raw);
  const put=(key:Fact["key"],value:Fact["value"],evidence:string)=>{
    if(!facts.some(f=>f.key===key && f.value===value)) facts.push({key,value,evidence});
  };
  for(const q of quantities.facts) {
    const left=text.slice(0,raw.indexOf(q.evidence)).slice(-14);
    if(q.value!==0 && excludes.test(left)) {
      if(!quantities.facts.some(a=>a.key===q.key&&a.value!==q.value))
        issues.push("请明确替代「"+q.evidence+"」的要求。");
    } else put(q.key,q.value,q.evidence);
  }
  for(const m of text.matchAll(/[^,。\n;!?]+/g)) {
    const s=m[0].trim();
    if(!s) continue;
    const evidence=raw.slice(m.index,m.index+m[0].length).trim();
    const add=(key:Fact["key"],value:Fact["value"])=>put(key,value,evidence);
    const wanted=(pattern:RegExp)=>{
      const at=s.search(pattern);
      return at>=0 && !excludes.test(s.slice(0,at));
    };

    const freeze=keep.test(s);
    if(prior.fields.bus && /共用原[来有]的?总线/.test(s)) add("lock","bus");
    for(const [pattern,targets] of lockTargets) {
      if(!pattern.test(s)) continue;
      if(targets.includes("budgetCny")&&/整机|整台|单台|全包/.test(s))continue;
      if(freeze) {
        for(const key of targets) add("lock",key);
        if(targets.includes("enclosure") && !prior.fields.enclosure) add("enclosure","沿用现有外壳");
      }
      if(moving(s)) {
        for(const key of targets) if(["connector","indicator","traces","enclosure","mounting"].includes(key)) add(key,evidence);
      }
    }
    if(/孔距|孔心距|中心距|孔径|孔位.{0,6}坐标|按.{0,6}(?:图纸|附件)/.test(s) ||
      (/间距|直径/.test(s) && (/孔/.test(text)||prior.fields.holes))) add("mounting",evidence);

    if(/干燥盒|干燥箱|防潮箱|耗材盒/.test(s))
      add("product", /3D|打印耗材/i.test(text) ? "3D 打印耗材干燥盒" : s.match(/干燥盒|干燥箱|防潮箱|耗材盒/)![0]);
    else if(/盆栽|花盆|绿植/.test(s)) add("product","盆栽");
    else if(/温室|大棚|鱼缸|水族箱|储物柜|冷藏箱|冰箱|仓库|孵化箱|宠物箱/.test(s))
      add("product",s.match(/温室|大棚|鱼缸|水族箱|储物柜|冷藏箱|冰箱|仓库|孵化箱|宠物箱/)![0]);

    // 追加精度约束不能把原来的温湿度监测替换为仅测湿度。
    const rh=s.match(/湿度(?:典型)?(?:精度|[误誤]差)(?:要求|控制在|不超过|不大于|改为|为|[≤: ])*\s*±?\s*(\d+(?:\.\d+)?)\s*%(?:\s*RH)?/i);
    if(rh) {
      if(/全温|全量程|保证|最大/.test(s)) issues.push("目前只比较湿度典型精度，全范围最大误差需要单独核对。");
      else add("rhErrorPct",Number(rh[1]));
    }
    const flash=s.match(/(?:Flash|闪存)\s*(?:容量)?\s*(?:至少|最少|不小于|不低于|最低|需要|改为|≥|>=|:)?\s*(\d+)\s*K(?:B)?\b/i)
      ??s.match(/(?:至少|最少|最低|不低于)\s*(\d+)\s*KB?\s*(?:Flash|闪存)/i);
    if(flash) add("minFlashKB",Number(flash[1]));
    const task=rh && !/监测|测量|采集/.test(s)?undefined:functions.find(([p])=>wanted(p));
    if(!task && /盆栽|花盆|绿植/.test(text) && /缺水|喊渴|土(?:壤)?太干|土壤水分/.test(s))
      add("function","土壤水分监测");
    if(task && !/(增加|再加|新增|减少|去掉).*(测点|探头|传感器)/.test(s)) add("function",task[1]);

    // 不截断订货后缀。如 SHT31-DIS-F2.5kS 与 SHT31-DIS-B2.5kS 不能直接替代。
    const token=/(?<![A-Z0-9])(?:(STM32[A-Z0-9-]*|ESP32(?:-[A-Z0-9]+)?|CH32[A-Z0-9]+|STC[0-9A-Z]+|RP2040|ATMEGA[0-9A-Z]+)|(SHT\d{2}[A-Z0-9]*(?:-[A-Z0-9]+(?:\.[0-9A-Z]+)*)*|BME280|BH1750|DHT(?:11|22)|AHT20|DS18B20)|(C\d{4,}))(?![A-Z0-9])/gi;
    let lastEnd=0, negative=false;
    for(const k of s.matchAll(token)) {
      const prefix=s.slice(lastEnd,k.index).trim();
      const lead=prefix.replace(/(?:立创|立創|商城|型号|料号|的|\d+\s*[颗个片])+$/g,"").trim();
      negative=excludes.test(lead) || /排除|禁用|避开|不要用|不采用/.test(lead) ||
        (negative && /^(?:、|和|与|或|及)$/.test(prefix));
      const key=k[1]?"mcu":k[2]?"sensor":"requireParts";
      add(negative?"excludeParts":key,k[0].toUpperCase());
      if(freeze && key==="requireParts") add("lock",key);
      lastEnd=k.index+k[0].length;
    }
    for (const k of s.matchAll(/I[2²]C\s*([0-9]+)?/gi)) {
      if(!excludes.test(s.slice(0,k.index))) add("bus","I2C"+(k[1]??""));
    }
    if(/(?:另一条|第二条|两条|不同|分开).*(?:总线|I[2²]C)/i.test(s))
      issues.push("请按测点说明各自连接的总线，当前一次只能规划一条总线。");
    if(/(?<!\d)0x[\da-f]{2}\b/i.test(s)) issues.push("请单独核对指定的地址和占用情况，本阶段只支持自动地址建议。");

    for(const [p,value] of outputs) {
      const index=s.search(p);
      if(index<0) continue;
      const preceding=s.slice(0,index).replace(/(?:(?:OLED|LCD|蓝牙|串口|Wi-?Fi)(?:屏幕|显示|屏)?\s*(?:、|和|或|与)\s*)+$/i,"");
      add(excludes.test(preceding)?"excludeOutputs":"outputs",value);
    }
    if(!/OLED|LCD/i.test(s) && /显示屏|屏幕|数码管/.test(s))
      add(wanted(/显示屏|屏幕|数码管/)?"outputs":"excludeOutputs","本地显示");
    // An explicit exclusion can share a sentence with an unrelated positive output.
    // Preserve both across subsequent turns, including lists like “不要屏幕和无线”.
    for(const [pattern,label] of [[/蜂鸣器/,"蜂鸣器"],[/无线(?:通信)?/,"无线通信"]] as const){
      const at=s.search(pattern);
      if(at<0)continue;
      const before=s.slice(0,at).replace(/(?:(?:显示屏|屏幕|本地显示|无线通信|无线|蜂鸣器|OLED|LCD|蓝牙|串口|Wi-?Fi)\s*(?:、|和|或|与)\s*)+$/i,"");
      if(excludes.test(before))add("excludeOutputs",label);
      else if(String(prior.fields.excludeOutputs??"").split("、").includes(label)&&/恢复|重新|改用|改回|加回/.test(before))add("outputs",label);
    }
    const indicator=/小灯|指示灯|灯光|[红紅绿蓝黄]灯|(?<!O)LED/i;
    if(!freeze && indicator.test(s) && /闪|亮|提示|提醒|报警|告警|指示/.test(s))
      add(wanted(indicator)?"outputs":"excludeOutputs","灯光提示");
    if(wanted(/不需要输出|无需输出|不需要显示也不通信/)) add("outputs","无需输出");
    if(wanted(/蜂鸣|报警|告警|提醒|闪烁|慢慢闪/) || (!freeze && wanted(/指示灯|(?<!O)LED/i))) add("features",evidence);
    if(/(?:不|别).{0,6}(?:吵|扰|手机|花盆)/.test(s)) add("features",evidence);
    if(/不要|不需要|不用|去掉|不带|无需|排除/.test(s) && /电池|蜂鸣器|指示灯/.test(s))
      add("features",evidence);
    for(const [p,value] of power) {
      if(!wanted(p) || (value==="USB"&&/USB[\s-]?(?:C|HID|MIDI|键盘|鼠标|串口|数据)/i.test(s)) ||
        (value==="电池" && /不要|不用|无需|不带/.test(s)) ||
        (value==="电池" && /锂电|锂离子|锂聚合物/.test(s))) continue;
      if(value==="Type-C" && !/供电|输入|电源|取电/.test(s) && /锁|位置|充电|保留|接口|不动|不改/.test(s)) continue;
      add("power",value);
    }
    if(wanted(/充电/)) add("features",evidence);
  }
  if (!facts.some(f=>f.key==="power") && /[\d.]\s*(?:V|伏)\s*(?:直流)?(?:供电|电源|输入)/i.test(text))
    put("power","外部电源",raw);
  return {facts,issues:[...new Set(issues)]};
}
