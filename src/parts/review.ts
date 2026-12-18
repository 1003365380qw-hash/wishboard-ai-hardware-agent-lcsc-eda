import type {Catalog} from "./catalog.ts";
import {toMicros} from "./cost.ts";
import {csv, priceBands, supplierStatus} from "./csv.ts";
import {validateQuote, type Quote} from "./quote.ts";
import type {Selection} from "./types.ts";

const fields=["立创编号","厂家型号","采购量","核算单价 CNY","确认库存件数","起购量","采购步长",
  "方案","用途","供应商标注","查询所得数量档","原来源","原数据时间","立创商品页","步长为估算"];

// 同一料号可出现在不同方案和版本，只有采购量相同的行可以共用一次核价。
export function reviewSheet(report:Selection, prior?:Selection) {
  const lines:(string|number|null)[][]=[fields];
  const seen=new Set<string>();
  for(const r of [report,prior]) {
    if(!r) continue;
    for(const [index,option] of r.options.entries()) for(const row of option.rows) {
      const {part,offer,buy}=row;
      const key=part.code+"-"+buy;
      if(seen.has(key)) continue;
      seen.add(key);
      // 公开快照里的库存不可作为人工确认数，复核表中已核实的数量则保留供下一轮填写。
      const confirmed=row.source===reviewSource ? offer.stock : null;
      lines.push([part.code,part.mpn,buy,row.basis==="tier"?row.unit:null,confirmed,offer.moq,offer.step,
        r===prior?"上版":index?"备选":"首项",row.role,supplierStatus(row),
        priceBands(row).map(t=>t.range+" ¥"+t.price).join(" | "),row.source,row.at,part.url,
        offer.stepEstimated?"是":"否"]);
    }
  }
  return csv(lines);
}

// 本模板每条记录占一行。兼容 Excel 另存时去掉非必要引号、保留 BOM 或 LF 换行。
function cells(line:string) {
  const out:string[]=[];
  const field=/(?:"((?:[^"]|"")*)"|([^",]*))(?:,|$)/y;
  let start=0;
  do {
    const m=field.exec(line);
    if(!m) throw Error("复核表引号或分隔符错误");
    out.push(m[1]===undefined?m[2]:m[1].replaceAll('""','"'));
    start=field.lastIndex;
  } while(start<line.length);
  if(line.endsWith(",")) out.push("");
  if(out.length!==fields.length) throw Error("复核表列数不符");
  return out;
}

function quantity(value:string) {
  if(!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw Error("件数须为非负整数");
  return Number(value);
}

const reviewSource="采购复核表 · 按件数核价（日期为导入日）";
export function readReview(text:string,catalog:Catalog,now=new Date()):Quote {
  const lines=text.replace(/^\uFEFF/,"").trimEnd().split(/\r?\n/);
  if(!lines[0] || cells(lines[0]).some((v,i)=>v!==fields[i])) throw Error("请使用原版 review.csv 表头");
  const items:Quote["items"]={};
  const seen=new Set<string>();
  for(let i=1;i<lines.length;i++) {
    if(!lines[i].trim()) continue;
    try {
      const row=cells(lines[i]);
      const [code,mpn,q,unit,stock,min,multiple]=row;
      const supplier=row[fields.indexOf("供应商标注")], estimated=row[fields.indexOf("步长为估算")];
      if(!Object.hasOwn(catalog,code) || catalog[code].mpn!==mpn) throw Error("料号或厂家型号不符");
      const buy=quantity(q), moq=quantity(min), step=quantity(multiple);
      if(!moq || !step || buy<moq || buy%step!==0) throw Error("采购量与起购量、步长不符");
      const key=code+"-"+buy;
      if(seen.has(key)) throw Error("同料号、同采购量重复");
      seen.add(key);
      if(estimated!=="是" && estimated!=="否") throw Error("步长为估算请填是或否");
      const stepEstimated=estimated==="是";
      const it=items[code]??={mpn,moq,step,tiers:[],stock:null,stepEstimated};
      if(it.moq!==moq || it.step!==step || it.stepEstimated!==stepEstimated) throw Error("同料号的起购量或步长不一致");
      if(stock!=="") {
        const count=quantity(stock);
        if(!it.stockStatus && it.stock!==null && it.stock!==count) throw Error("同料号的可用库存不一致");
        it.stock=count;
        delete it.stockStatus;
      } else if(it.stock===null && supplier) {
        it.stockStatus=supplier==="充足"?"sufficient":supplier==="有货"?"in_stock":supplier==="缺货"?"out_of_stock":"unknown";
        if(it.stockStatus==="out_of_stock") it.stock=0;
      }
      // 复核的价格只对这一笔数量有效，不能延伸到其他方案或批量。
      if(unit!=="") {
        toMicros(unit);
        it.tiers.push({min:buy,max:buy,price:unit});
      }
    } catch(e) { throw Error("复核表第 "+(i+1)+" 行　"+(e as Error).message); }
  }
  const quotedAt=new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
  return validateQuote({source:reviewSource,currency:"CNY",quotedAt,strict:true,items},catalog);
}
