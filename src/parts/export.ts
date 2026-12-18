import {existsSync,lstatSync,mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {yuan} from "./cost.ts";
import {renderHtml} from "./html.ts";
import type {Choice, Selection} from "./types.ts";

const basis={tier:"导入阶梯价",reference:"含商城展示价",missing:"待询价"};
const stock={enough:"快照够用",short:"不足",unknown:"待核对"};

function csv(rows:(string|number|null)[][]) {
  return "\uFEFF"+rows.map(row=>row.map(v=>{
    const text=v===null?"":String(v).replace(/[\r\n\t]/g," ");
    const clean=typeof v==="string" && /^\s*[=+\-@]/.test(text) && !/^-\d+(\.\d+)?$/.test(text) ? "'"+text:text;
    return '"'+clean.replaceAll('"','""')+'"';
  }).join(",")).join("\r\n")+"\r\n";
}

export function bill(c:Choice) {
  return csv([
    ["用途","位号","厂家型号","立创编号","品牌","封装","单板用量","总需求","采购量","余量","起购量","采购步长",
      "库存快照","库存判断","价格口径","阶梯起点","单价 CNY","小计 CNY","来源","数据时间","立创商品页","数据手册"],
    ...c.rows.map(r=>[r.role,r.refs.join(" "),r.part.mpn,r.part.code,r.part.brand,r.part.package,
      r.refs.length,r.need,r.buy,r.spare,r.offer.moq,r.offer.step,r.offer.stock,stock[r.stock],
      r.basis==="reference"?"公开展示价":basis[r.basis],r.tierMin,r.unit,
      r.totalMicros===null?null:yuan(r.totalMicros,1,6),r.source,r.at,r.part.url,r.part.datasheet]),
  ]);
}

function compare(report:Selection) {
  return csv([
    ["方案序号","测点","板数","备料百分比","传感器","主控","Type-C","价格口径","已知小计 CNY",
      "整批合计 CNY","分摊每板 CNY","每板预算 CNY","每板余量 CNY","待核对"],
    ...report.options.map((c,i)=>[i+1,report.points,report.batch,report.sparePct,c.sensor,c.mcu,c.usb,
      basis[c.basis],c.subtotalMicros?yuan(c.subtotalMicros,1,6):null,c.totalMicros===null?null:yuan(c.totalMicros,1,6),
      c.totalMicros===null?null:yuan(c.totalMicros,report.batch,6),
      report.budgetCny,c.marginMicros===null?null:yuan(c.marginMicros,report.batch,6),c.issues.join(" / ")]),
  ]);
}

export function summary(report:Selection) {
  const first=report.options[0];
  const amount=!first.subtotalMicros?"全部物料待询价，暂无可用小计。":first.totalMicros===null ?
    "已知小计 "+yuan(first.subtotalMicros)+" 元，缺价时不计算整批总价和预算余量。" :
    "整批 "+yuan(first.totalMicros)+" 元 · 分摊 "+yuan(first.totalMicros,report.batch,4)+
    " 元/板 · 预算 "+report.budgetCny+" 元/板";
  return [
    "愿板 · "+report.project+" 第 "+report.revision+" 版 · "+report.points+" 个测点 · "+report.batch+" 块 · 备料 "+report.sparePct+"%",
    "比较 "+report.options.length+" 个组合 · "+basis[first.basis],
    (first.issues.length?"待复核　":"首选　")+first.title, amount,
    ...first.issues,...report.reasons.slice(3),...report.warnings,
  ].join("\n");
}

export function writeReport(report:Selection) {
  const root=join("runs","parts");
  for(const path of ["runs",root])
    if(existsSync(path) && !lstatSync(path).isDirectory()) throw Error("选型报告目录异常");
  mkdirSync(root,{recursive:true});
  const dir=mkdtempSync(join(root,report.project+"-v"+report.revision+"-"));
  const write=(name:string,content:string)=>writeFileSync(join(dir,name),content,{flag:"wx"});
  const json=(name:string,data:unknown)=>write(name,JSON.stringify(data,null,2)+"\n");
  const first=report.options[0];
  write("report.html",renderHtml(report));
  write("bom.csv",bill(first));
  write("comparison.csv",compare(report));
  json("selection.json",report);
  // 不预填商品页展示价，避免误导为采购报价。
  json("quote-template.json",{currency:"CNY",source:"",quotedAt:"",
    items:Object.fromEntries(first.rows.map(r=>[r.part.code,
      {mpn:r.part.mpn,moq:r.offer.moq,step:r.offer.step,stock:null,tiers:[]}]))});
  return dir;
}
