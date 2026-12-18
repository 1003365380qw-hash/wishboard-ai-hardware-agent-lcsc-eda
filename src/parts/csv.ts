import {tierRanges,yuan} from "./cost.ts";
import type {Choice,Row,Selection} from "./types.ts";

export const basis={tier:"数量阶梯价",reference:"含参考价",missing:"待询价"};
const stock={enough:"按记录够用",short:"不足",unknown:"数量待核"};
const supplier={in_stock:"有货",sufficient:"充足",out_of_stock:"缺货",unknown:"未知"};

export function supplierStatus(r:Row) {
  return r.offer.stockStatus ? supplier[r.offer.stockStatus] : null;
}

// HTML 和 CSV 用相同的闭区间表示数量档，保留报价中的单价字符串。
export function priceBands(r:Row) {
  return tierRanges(r.offer.tiers).map(t=>({
    range:(t.max===undefined?"≥ "+t.min:t.max===t.min?String(t.min):t.min+"–"+t.max)+" 件",
    min:t.min, price:t.price, applied:t.min===r.tierMin,
  }));
}

export function coverage(rows:Pick<Row,"basis">[]) {
  const counts={tier:0,reference:0,missing:0};
  for(const r of rows) counts[r.basis]++;
  return counts;
}

export function csv(rows:(string|number|null)[][]) {
  return "\uFEFF"+rows.map(row=>row.map(v=>{
    const text=v===null?"":String(v).replace(/[\p{Cc}\p{Cf}]/gu," ");
    const clean=typeof v==="string" && /^\s*[=+\-@]/.test(text) && !/^-\d+(\.\d+)?$/.test(text) ? "'"+text:text;
    return '"'+clean.replaceAll('"','""')+'"';
  }).join(",")).join("\r\n")+"\r\n";
}

export function bill(c:Choice) {
  return csv([
    ["用途","位号","厂家型号","立创编号","品牌","封装","单板用量","总需求","采购量","余量","起购量","采购步长",
      "库存快照","库存判断","价格口径","阶梯起点","单价 CNY","小计 CNY","来源","数据时间","立创商品页","数据手册",
      "供应商库存标注","步长为估算","适用数量档","全部数量档及单价 CNY"],
    ...c.rows.map(r=>{
      const bands=priceBands(r);
      return [r.role,r.refs.join(" "),r.part.mpn,r.part.code,r.part.brand,r.part.package,
        r.refs.length,r.need,r.buy,r.spare,r.offer.moq,r.offer.step,r.offer.stock,stock[r.stock],
        r.basis==="reference"?"展示参考价":basis[r.basis],r.tierMin,r.unit,
        r.totalMicros===null?null:yuan(r.totalMicros,1,6),r.source,r.at,r.part.url,r.part.datasheet,
        supplierStatus(r),r.offer.stepEstimated?"是":"否",
        bands.find(b=>b.applied)?.range??(bands.length?"采购量未覆盖":null),
        bands.map(b=>b.range+" ¥"+b.price).join(" | ")];
    }),
  ]);
}

export function compare(report:Selection) {
  return csv([
    ["方案序号","测点","板数","备料百分比","传感器","主控","Type-C","价格口径","已知小计 CNY",
      "整批合计 CNY","分摊每板 CNY","每板预算 CNY","每板余量 CNY","待核对",
      "阶梯价行数","参考价行数","缺价行数","库存不足行数","库存数量待核行数","步长估算行数","来源与数据日期","缺价物料合计上限 CNY"],
    ...report.options.map((c,i)=>{
      const counts=coverage(c.rows);
      const sources=new Set(c.rows.map(r=>r.source+" · "+r.at.slice(0,10)));
      return [i+1,report.points,report.batch,report.sparePct,c.sensor,c.mcu,c.usb,
        basis[c.basis],c.subtotalMicros?yuan(c.subtotalMicros,1,6):null,c.totalMicros===null?null:yuan(c.totalMicros,1,6),
        c.totalMicros===null?null:yuan(c.totalMicros,report.batch,6),
        report.budgetCny,c.marginMicros===null?null:yuan(c.marginMicros,report.batch,6),c.issues.join(" / "),
        counts.tier,counts.reference,counts.missing,c.short.length,c.unknown.length,
        c.rows.filter(r=>r.offer.stepEstimated).length,[...sources].join(" / "),
        c.unpricedCapMicros===undefined?null:yuan(c.unpricedCapMicros,1,6)];
    }),
  ]);
}
