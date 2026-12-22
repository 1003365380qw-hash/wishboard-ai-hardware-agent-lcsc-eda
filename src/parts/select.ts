import {labels} from "../wish/types.ts";
import type {Run} from "../wish/store.ts";
import {simplify} from "../wish/local.ts";
import {scopeIssue} from "../wish/ideas.ts";
import {costLine, toMicros, yuan} from "./cost.ts";
import {pricing, type Quote} from "./quote.ts";
import type {Catalog} from "./catalog.ts";
import type {Choice, Selection, Row} from "./types.ts";

export type Settings={strategy:Selection["strategy"],sparePct:number,quote?:Quote,strict?:boolean};
export const defaults:Settings={strategy:"cost",sparePct:0};
const profiles=[
  {code:"C77361",name:"SHT30",rh:2,temperature:"0–65 ℃ 典型温度误差 ±0.2 ℃"},
  {code:"C80862",name:"SHT31",rh:2,temperature:"0–90 ℃ 典型温度误差 ±0.2 ℃"},
  {code:"C90161",name:"SHT35",rh:1.5,temperature:"20–60 ℃ 典型温度误差 ±0.1 ℃"},
];
const controllers=[
  {code:"C32908",name:"STM32F030F4P6",flash:16,pins:"PA9/PA10 接 I²C1，PA2/PA3 接 USART1。"},
  {code:"C724040",name:"STM32G030F6P6",flash:32,pins:"PB6/PB7 接 I²C1，PA2/PA3 接 USART2。"},
];
const sockets=["C7507408","C7507407"];
const distance=(c:Choice)=>profiles.find(p=>p.code===c.sensor)!.rh;
const flash=(c:Choice)=>controllers.find(p=>p.code===c.mcu)!.flash;

export function blockers(run:Run) {
  const f=run.state.fields;
  const errors:string[]=[];
  const unsupported=scopeIssue(f,run.brief.text);
  if(unsupported)errors.push(unsupported);
  if(run.brief.status!=="ready_for_review") errors.push(...run.brief.questions,...run.brief.conflicts);
  if(!/温湿度|温度|湿度|测温|测湿/.test(simplify(String(f.function))))
    errors.push("本版选型仅覆盖温湿度采集板，请确认核心功能。");
  if(![1,2].includes(Number(f.points))) errors.push("请选择一或两个测点。三颗 SHT3x-DIS 不能共用同一条直连总线。");
  if(f.bus && !/^I[2²]C1?$/i.test(String(f.bus))) errors.push("本版引脚方案只支持 I2C1。");
  if(f.voltageV!==5 || !/^Type-C$/i.test(String(f.power))) errors.push("已核对的供电方案为 Type-C 5 V 输入，暂不支持其他电源。");
  if(!Number.isSafeInteger(f.layers)||Number(f.layers)<2||Number(f.layers)>32||Number(f.layers)%2) errors.push("请明确双层板或 4 至 32 层的偶数铜层叠层。");
  if(!f.outputs || String(f.outputs).split("、").some(o=>!["串口","UART","灯光提示","无需输出"].includes(o)))
    errors.push("本版可选串口、灯光提示或无需输出，未计入屏幕和无线模块。");
  if(!Number.isSafeInteger(f.batch??1) || Number(f.batch??1)<1)errors.push("试样数量必须是正整数。");
  if(!Number.isFinite(f.budgetCny) || Number(f.budgetCny)<=0)errors.push("请明确每板元器件人民币预算。");
  if(run.state.locks.includes("indicator") && String(f.excludeOutputs).includes("灯光提示"))
    errors.push("已锁定指示灯，排除灯光提示前请先核对约束。");
  if(run.state.locks.includes("sensor") && !f.sensor) errors.push("已锁定传感器，请补充原传感器型号。");
  if(run.state.locks.includes("mcu") && (!f.mcu || !controllers.some(m=>m.name===String(f.mcu).toUpperCase())))
    errors.push("已锁定主控，请补充原主控的完整型号。");
  if(!errors.length && run.brief.status!=="ready_for_review") errors.push("请先补齐需求。");
  return [...new Set(errors)];
}

type Lines = [code:string,role:string,refs:string[]][];
function components(sensor:string, mcu:string, usb:string, points:number, serial:boolean, lamp:boolean):Lines {
  const f030=mcu==="C32908";
  const lines:Lines=[
    [sensor,"温湿度传感器",points===1?["U1"]:["U1","U2"]],
    [mcu,"主控",["U3"]],
    ["C82942","3.3 V 稳压",["U4"]],
    [usb,"Type-C 供电",["J1"]],
    ["C23186","CC1 / CC2 下拉 5.1 kΩ",["R1","R2"]],
    ["C23162","I²C 上拉 4.7 kΩ",["R3","R4"]],
    ["C14663","100 nF · 主控、复位、各测点",points===1?["C1","C2","C3"]:["C1","C2","C3","C4"]],
    ["C106248",f030?"1 µF · 稳压输入输出、VDDA":"1 µF · 稳压输入输出",f030?["C5","C6","C7"]:["C5","C6"]],
    ["C1705","4.7 µF · 主控电源",["C8"]],
  ];
  if(f030) lines.push(["C1589","10 nF · VDDA",["C9"]],["C25804","BOOT0 下拉 10 kΩ",["R5"]]);
  if(serial) lines.push(["C2932698","3.3 V 串口排针",["J2"]]);
  if(lamp) lines.push(["C2286","红色指示灯",["D1"]],["C21190","指示灯限流 1 kΩ",["R6"]]);
  return lines;
}

function total(n:number) {
  if(!Number.isSafeInteger(n)) throw Error("金额超出精确核算范围");
  return n;
}

export function select(run:Run, catalog:Catalog, config:Settings=defaults):Selection {
  const errors=blockers(run);
  if(errors.length) throw Error(errors.join("\n"));
  const {state}=run;
  const {project,revision,fields:f,locks}=state;
  const {strategy,sparePct,quote}=config;
  if(!Number.isInteger(sparePct) || sparePct<0 || sparePct>100) throw Error("备料比例须为 0 至 100 的整数百分比");
  const batch=Number(f.batch??1), points=Number(f.points), budgetCny=Number(f.budgetCny);
  const budget=total(toMicros(String(budgetCny))*batch);
  const serial=/串口|UART/i.test(String(f.outputs));
  const lamp=locks.includes("indicator") || String(f.outputs).includes("灯光提示");
  const sensorName=String(f.sensor??"").toUpperCase();
  const mcuName=String(f.mcu??"").toUpperCase();
  const sensors=profiles.filter(p=>(!sensorName || [p.name,p.name+"-DIS",catalog[p.code].mpn.toUpperCase()].includes(sensorName)) &&
    (!f.rhErrorPct || p.rh<=Number(f.rhErrorPct)));
  const mcus=controllers.filter(m=>(!mcuName || m.name.startsWith(mcuName)) && m.flash>=Number(f.minFlashKB??0));
  if(!sensors.length) throw Error("没有符合传感器型号 "+(sensorName||"不限")+" 和湿度典型精度要求的候选，保留原要求。");
  if(!mcus.length) throw Error("没有符合主控型号 "+(mcuName||"不限")+" 和 Flash 容量要求的候选，保留原要求。");

  const required=f.requireParts?String(f.requireParts).toUpperCase().split("、"):[];
  const excluded=f.excludeParts?String(f.excludeParts).toUpperCase().split("、"):[];
  const options:Choice[]=[];
  for(const s of sensors) for(const m of mcus) for(const usb of sockets) {
    const lines=components(s.code,m.code,usb,points,serial,lamp);
    const parts=lines.map(([code])=>code);
    if(required.some(id=>!parts.includes(id)) || excluded.some(id=>parts.includes(id) ||
        id===s.name || id===s.name+"-DIS" || m.name.startsWith(id) ||
        parts.some(code=>catalog[code].mpn.toUpperCase()===id))) continue;
    const rows:Row[]=lines.map(([code,role,refs])=>{
      const part=quote?.strict?{...catalog[code],reference:null,stock:null}:catalog[code];
      const price=pricing(part,quote);
      if(config.strict) price.offer.reference=null;
      return {role,refs,part,...price,...costLine(price.offer,refs.length,batch,sparePct)};
    });
    const codes=(rs:Row[])=>rs.map(r=>r.part.code);
    const missing=codes(rows.filter(r=>r.unit===null));
    const short=codes(rows.filter(r=>r.stock==="short"));
    const unknown=codes(rows.filter(r=>r.stock==="unknown"));
    const issues:string[]=[];
    const subtotalMicros=total(rows.reduce((a,r)=>a+(r.totalMicros??0),0));
    const totalMicros=missing.length?null:subtotalMicros;
    const marginMicros=totalMicros===null?null:budget-totalMicros;
    const partial=missing.length && subtotalMicros>0 ? {unpricedCapMicros:Math.max(0,budget-subtotalMicros)} : {};
    if(short.length) issues.push("库存不足　"+short.join("、"));
    if(unknown.length) issues.push("库存数量待核　"+unknown.join("、"));
    if(missing.length) issues.push("待询价　"+missing.join("、")+"，仅统计已知小计。");
    if(missing.length && subtotalMicros>=budget)
      issues.push("已知小计已达到或超过整批预算，补齐缺价后将超预算。");
    if(marginMicros!==null && marginMicros<0) issues.push("每板超预算约 "+yuan(-marginMicros,batch,4)+" 元");
    const basis=missing.length?"missing":rows.some(r=>r.basis==="reference")?"reference":"tier";
    const notes=[
      "湿度典型精度 ±"+s.rh+"%RH，"+s.temperature+"。精度随环境变化。",
      m.flash+" KB Flash。"+m.pins,
      points===1?"U1 用 0x44，ADDR 接低电平。":"U1 用 0x44、U2 用 0x45，ADDR 分别接低、高电平。",
      "Type-C 仅取电，"+catalog[usb].mpn+" 须核对焊盘和外壳开口。",
    ];
    options.push({sensor:s.code,mcu:m.code,usb,title:s.name+" · "+m.name+" · "+catalog[usb].mpn,
      rows,notes,issues,short,unknown,missing,basis,subtotalMicros,totalMicros,marginMicros,...partial});
  }

  if(!options.length) throw Error("指定或排除的型号和料号使所有方案不可用，请核对 "+[...required,...excluded].join("、")+"。");
  // 先看能否供应和完整核价，再看预算和用户偏好。缺价的小计不参与低价排名。
  function rank(c:Choice) {
    return [
      Number(c.short.length>0), Number(c.missing.length>0), Number(c.unknown.length>0),
      Number((c.marginMicros!==null && c.marginMicros<0) || c.unpricedCapMicros===0),Number(c.basis!=="tier"),
      strategy==="accuracy"?distance(c):0,
      strategy==="memory"?-flash(c):0,
      c.rows.filter(r=>r.offer.stockStatus==="unknown").length,
      c.missing.length?-c.rows.filter(r=>r.basis==="tier").length:0,
      c.rows.filter(r=>r.offer.stockStatus==="in_stock").length,
      c.totalMicros??Number.MAX_SAFE_INTEGER,
    ];
  }
  options.sort((a,b)=>{
    const x=rank(a), y=rank(b);
    for(let i=0;i<x.length;i++) if(x[i]!==y[i]) return x[i]-y[i];
    return a.title.localeCompare(b.title,"en");
  });
  const first=options[0];
  const reasons=[
    first.issues.length?"没有同时满足供货、价格完整性和预算的方案，首项仅供排查。":
      "先排除缺货、缺价、库存不明和超预算组合，优先完整阶梯报价。"+
      ({cost:"同等条件按整批采购成本从低到高排序。",accuracy:"同等条件优先较小的典型湿度误差。",memory:"同等条件优先较大的程序存储空间。"}[strategy]),
    "规格匹配的传感器　"+sensors.filter(s=>options.some(c=>c.sensor===s.code)).map(s=>s.name).join("、")+"。",
    "规格匹配的主控　"+mcus.filter(m=>options.some(c=>c.mcu===m.code)).map(m=>m.name).join("、")+"，均使用 3.3 V 逻辑和内部时钟。",
  ];
  if(first.issues.length) reasons.push("同等风险下考虑精度或容量偏好、库存状态和适用档位数。缺价时不按小计比价。商城标注仅用于辅助排序，充足优先于有货。");
  if(!first.issues.length && first.totalMicros!==null) {
    const other=options.find(o=>o.sensor===first.sensor && o.usb===first.usb && o.mcu!==first.mcu &&
      !o.short.length && !o.unknown.length && o.totalMicros!==null && o.basis===first.basis);
    if(other && other.totalMicros!==null) {
      const diff=other.totalMicros-first.totalMicros;
      reasons.push("保留传感器和母座，改选 "+catalog[other.mcu].mpn+"（"+flash(other)+" KB）后，含配套阻容每板"+
        (diff===0?"成本相同":(diff>0?"多 ":"少 ")+yuan(Math.abs(diff),batch,4)+" 元")+"。");
    }
    const rejected=options.find(o=>o.sensor===first.sensor && o.mcu===first.mcu && o.short.includes(o.usb));
    const socket=rejected?.rows.find(r=>r.part.code===rejected.usb);
    if(socket) reasons.push(socket.part.mpn+"（"+socket.part.code+"）库存 "+socket.offer.stock+" 件，少于本批所需 "+socket.buy+" 件。");
  }
  const constraints=[
    points+" 个测点 · "+(f.bus??"建议 I2C1")+" · "+f.outputs,
    "Type-C 5 V → 3.3 V · 双层板 · "+String(f.boardMm).replace("x"," × ")+" mm",
    "安装孔 "+f.holes+" 个"+(f.mounting?" · "+f.mounting:""),
    ...(f.rhErrorPct?["湿度典型误差不超过 ±"+f.rhErrorPct+"%RH"]:[]),
    ...(f.minFlashKB?["Flash 至少 "+f.minFlashKB+" KB"]:[]),
    ...(required.length?["指定料号　"+required.join("、")]:[]),
    ...(excluded.length?["排除料件　"+excluded.join("、")]:[]),
    ...locks.map(k=>"锁定"+labels[k]+" · "+(f[k]??"沿用原设计，待核对工程")),
  ];
  const warnings=[
    "仅核算列出的电子元器件，不含 PCB、贴装、运费、外壳、线材、测试及额外税费。未下单。",
    "尚未核验封装尺寸、布局、负载与温升、总线时序及静电保护。调试按测试焊盘预留。",
  ];
  if(options.some(o=>o.rows.some(r=>r.basis==="reference")))
    warnings.unshift("立创商城展示价未注明适用数量，仅供估算。公开数据按起购量、步长 1 估算，实际阶梯与可售库存需复核。");
  if(config.strict || quote?.strict) warnings.unshift("严格核价仅使用适用于实购量的数量档，缺价不引用公开展示价。");
  if(options.some(o=>o.rows.some(r=>r.offer.stockStatus!==undefined)))
    warnings.unshift("商城仅标注库存状态。有货或充足不能证明本批够用。请在 review.csv 核实单价和可用件数，使用 --review 重新核算。");
  if(lamp) warnings.push("指示灯预估按一颗红色 LED 和限流电阻计，实际颜色、位置与阻值待核对。");
  if(f.features) warnings.push("附加要求需另行核对成本　"+f.features);
  if(locks.includes("connector") || locks.includes("enclosure"))
    warnings.push("保留原结构约束。不同母座不能假定焊盘兼容，需在原工程核对位置与开孔。");
  return {project,revision,createdAt:new Date().toISOString(),strategy,batch,points,sparePct,budgetCny,
    constraints,reasons,warnings,options};
}
