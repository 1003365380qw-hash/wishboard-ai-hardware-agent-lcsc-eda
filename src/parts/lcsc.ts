import {ids, type Catalog, type Listing} from "./catalog.ts";
import {costLine, type StockStatus, type Tier} from "./cost.ts";
import {validateQuote, type Quote} from "./quote.ts";
import modules from "./module-parts.json" with {type:"json"};
const allowed:Record<string,number>={...ids,...Object.fromEntries(Object.entries(modules).map(([code,m])=>[code,m.id]))};
export const catalogId=(code:string)=>Object.hasOwn(allowed,code)?String(allowed[code]):undefined;

// 只保留报价所需的白名单字段。服务端的原始响应、账户和会话信息不写入文件。
function record(value:unknown):Record<string,unknown> {
  if(!value || typeof value!=="object" || Array.isArray(value)) throw Error("商城响应结构异常");
  return value as Record<string,unknown>;
}

function positive(value:unknown):number {
  if(typeof value!=="number" || !Number.isSafeInteger(value) || value<=0)
    throw Error("商城采购数量无效");
  return value;
}

function status(value:unknown):StockStatus {
  if(value==="有货") return "in_stock";
  if(value==="充足") return "sufficient";
  if(value==="无货") return "out_of_stock";
  return "unknown";
}

function prices(value:unknown):Tier[] {
  if(value==null) return [];
  if(!Array.isArray(value)) throw Error("价格列表无效");
  return value.map(entry=>{
    const t=record(entry);
    const min=positive(t.startPurchasedNumber), end=t.endPurchasedNumber;
    if(typeof t.productPrice!=="number" && typeof t.productPrice!=="string") throw Error("价格无效");
    // 商城用 -1 表示末档无上限。未知上限不按无限量外推。
    return {min,...(end===-1?{}:{max:positive(end)}),price:String(t.productPrice)};
  });
}

export function checkIdentity(item:Record<string,unknown>,part:Pick<Listing,"code"|"mpn"|"brand"|"package">,searchId?:string){
  const p=record(item.productRecord);
  if(p.productCode!==part.code || p.productModel!==part.mpn || p.encapsulationModel!==part.package ||
      record(item.brandVO).brandName!==part.brand ||
      (searchId!==undefined&&String(p.productId)!==searchId)||
      (Object.hasOwn(allowed,part.code)&&p.productId!=null&&String(p.productId)!==String(allowed[part.code])))
    throw Error("商品标识变化");
  return p;
}

function itemFor(item:Record<string,unknown>, part:Listing, warnings:string[],searchId?:string):Quote["items"][string] {
  const p=checkIdentity(item,part,searchId);
  if(p.productUnit!=="个" || [p.currency,item.currency].some(v=>v!=null && v!=="CNY"))
    throw Error("采购单位或币种变化");
  const step=positive(p.theRatio);
  const moq=Math.max(positive(p.minBuyNumber),step);
  const stockStatus=status(item.stockStatus);
  const base={mpn:part.mpn,moq,step,stockStatus,stock:stockStatus==="out_of_stock"?0:null};
  let tiers:Tier[]=[];
  try {
    if(p.isShowPrice===true && (item.isGuidePrice==null || item.isGuidePrice===false)) tiers=prices(p.productPriceList);
    // 复用金额和数量档校验，单行异常不影响其他商品。
    costLine({...base,tiers,reference:null},1,1,0);
  } catch { tiers=[]; }
  if(!tiers.length) warnings.push(part.code+" 未返回有效的人民币数量档，待询价。");
  return {...base,tiers};
}

// searchIds stay on the server, derived solely from the current official search.
export function lcscQuote(codes:string[], batches:unknown[], catalog:Catalog, now=new Date(),searchIds:Record<string,string>={}) {
  const warnings:string[]=[];
  const items:Quote["items"]={};
  if(!codes.length || new Set(codes).size!==codes.length ||
      codes.some(code=>!Object.hasOwn(catalog,code)||catalog[code].code!==code||
        (!Object.hasOwn(allowed,code)&&(!Object.hasOwn(searchIds,code)||!/^C[1-9]\d{0,11}$/.test(code)||!/^\d{1,18}$/.test(searchIds[code])))) ||
      batches.length!==Math.ceil(codes.length/10)) throw Error("商城批次与查询清单不一致");
  for(const [i,batch] of batches.entries()) {
    const expected=codes.slice(i*10,i*10+10);
    const response=record(batch);
    if(response.ok!==true || response.code!==200) throw Error("立创商城查询未成功，请核对授权。");
    const result=record(response.result);
    const {items:rows,missingProductCodes:missing,failedProductCodes:failed}=result;
    if(!Array.isArray(rows) || !Array.isArray(missing) || !Array.isArray(failed))
      throw Error("商城批量详情格式变化，未采用数据。");
    const found=new Map<string,Record<string,unknown>>();
    for(const data of rows) {
      const entry=record(data);
      const code=record(entry.productRecord).productCode;
      if(typeof code!=="string" || !expected.includes(code) || found.has(code))
        throw Error("商城返回非本批或重复料号，未采用数据。");
      found.set(code,entry);
    }
    for(const code of expected) {
      const entry=found.get(code);
      if(failed.includes(code) || missing.includes(code) || !entry) {
        warnings.push(code+(failed.includes(code)?" 查询失败。":" 未查到。"));
        continue;
      }
      try { items[code]=itemFor(entry,catalog[code],warnings,searchIds[code]); }
      catch { warnings.push(code+" 型号、品牌、封装、单位或采购规则未通过校验，已停用该行。"); }
    }
  }
  if(!Object.keys(items).length) throw Error("未取得匹配的商城商品，未使用历史价格。请核对料号和授权。");
  const queriedAt=now.toISOString();
  const quotedAt=new Date(now.getTime()+8*3600000).toISOString().slice(0,10);
  const quote=validateQuote({currency:"CNY",source:"立创商城 Agent · 账户查询",quotedAt,strict:true,items},catalog);
  return {quote,warnings,queriedAt};
}
