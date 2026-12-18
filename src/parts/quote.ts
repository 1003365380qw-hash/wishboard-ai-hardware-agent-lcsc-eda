import {costLine, type Offer} from "./cost.ts";
import type {Catalog, Listing} from "./catalog.ts";

type Item = Omit<Offer,"reference"> & {mpn:string};
export type Quote = {currency:"CNY", source:string, quotedAt:string, strict?:boolean, items:Record<string,Item>};

function exact(obj:unknown, fields:string[], optional:string[]=[]) {
  if(!obj || typeof obj!=="object" || Array.isArray(obj) ||
      fields.some(k=>!Object.hasOwn(obj,k)) || Object.keys(obj).some(k=>!fields.includes(k) && !optional.includes(k)))
    throw Error("报价字段应为 "+fields.join(", ")+(optional.length?"，可选 "+optional.join(", "):""));
}

export function validateQuote(input:unknown, catalog:Catalog):Quote {
  exact(input,["currency","source","quotedAt","items"],["strict"]);
  const q=input as Quote;
  if(q.strict!==undefined && typeof q.strict!=="boolean") throw Error("严格核价标记应为布尔值");
  if(q.currency!=="CNY") throw Error("只接受人民币 CNY 报价");
  if(typeof q.source!=="string" || !q.source.trim() || q.source.length>100 || /\p{Cc}/u.test(q.source))
    throw Error("请标明报价来源");
  if(typeof q.quotedAt!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(q.quotedAt) ||
    !Number.isFinite(Date.parse(q.quotedAt)) || new Date(q.quotedAt).toISOString().slice(0,10)!==q.quotedAt)
    throw Error("报价日期应为 YYYY-MM-DD");
  if(!q.items || typeof q.items!=="object" || Array.isArray(q.items) || !Object.keys(q.items).length)
    throw Error("请至少提供一项报价");
  for(const [code,it] of Object.entries(q.items)) {
    if(!Object.hasOwn(catalog,code)) throw Error("报价中有未知料号 "+code);
    exact(it,["mpn","moq","step","stock","tiers"],["stockStatus","stepEstimated"]);
    if(it.mpn!==catalog[code].mpn) throw Error(code+" 厂家型号与商城不符");
    if(!Array.isArray(it.tiers)) throw Error(code+" 阶梯应为数组");
    for(const t of it.tiers) exact(t,["min","price"],["max"]);
    costLine({...it,reference:null},1,1,0);
  }
  return q;
}

export function pricing(part:Listing, quote?:Quote) {
  // 报价单中的行优先，缺少对应的数量档或库存时不借用商城展示价和旧库存。
  const item=quote?.items[part.code];
  if(quote && (item || quote.strict)) {
    const offer:Offer=item
      ? {moq:item.moq,step:item.step,stock:item.stock,tiers:item.tiers,reference:null}
      : {moq:part.moq,step:1,stepEstimated:true,stock:null,stockStatus:"unknown",tiers:[],reference:null};
    if(item?.stockStatus!==undefined) offer.stockStatus=item.stockStatus;
    if(item?.stepEstimated!==undefined) offer.stepEstimated=item.stepEstimated;
    return {offer,source:quote.source,at:quote.quotedAt};
  }
  const offer:Offer={moq:part.moq,step:1,stepEstimated:true,stock:part.stock,tiers:[],reference:part.reference};
  return {offer,source:"立创商城公开商品页",at:part.fetchedAt};
}
