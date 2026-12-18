import {yuan} from "./cost.ts";
import type {Choice,Selection} from "./types.ts";

export const basis={tier:"导入阶梯价",reference:"含商城展示价",missing:"待询价"};
const stock={enough:"快照够用",short:"不足",unknown:"待核对"};

export function csv(rows:(string|number|null)[][]) {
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

export function compare(report:Selection) {
  return csv([
    ["方案序号","测点","板数","备料百分比","传感器","主控","Type-C","价格口径","已知小计 CNY",
      "整批合计 CNY","分摊每板 CNY","每板预算 CNY","每板余量 CNY","待核对"],
    ...report.options.map((c,i)=>[i+1,report.points,report.batch,report.sparePct,c.sensor,c.mcu,c.usb,
      basis[c.basis],c.subtotalMicros?yuan(c.subtotalMicros,1,6):null,c.totalMicros===null?null:yuan(c.totalMicros,1,6),
      c.totalMicros===null?null:yuan(c.totalMicros,report.batch,6),
      report.budgetCny,c.marginMicros===null?null:yuan(c.marginMicros,report.batch,6),c.issues.join(" / ")]),
  ]);
}
