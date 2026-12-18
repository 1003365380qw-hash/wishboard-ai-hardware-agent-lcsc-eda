import {setTimeout as delay} from "node:timers/promises";

// 只访问已核对的公开商品页。商品 URL 中的编号和立创 C 编号不相同。
export const ids: Record<string,number> = {
  C77361:78489, C80862:82012, C90161:91346,
  C32908:33873, C724040:769428, C82942:84106,
  C7507407:8598429, C7507408:8598430, C2932698:3278219,
  C23186:23913, C23162:23889, C25804:26547, C21190:21904,
  C14663:15331, C106248:107463, C1705:2057, C1589:1941, C2286:2659,
};

export type Listing = {
  code:string, mpn:string, brand:string, package:string, url:string, datasheet:string|null,
  specs:Record<string,string>, moq:number, stock:number|null, reference:string|null,
  fetchedAt:string, pageAt:string|null,
};
export type Catalog = Record<string,Listing>;

export function itemUrl(code:string) {
  if(!Object.hasOwn(ids,code)) throw Error("未收录的立创编号 "+code);
  return "https://item.szlcsc.com/"+ids[code]+".html";
}

function label(value:unknown) {
  if(typeof value!=="string" || !value.trim() || value.length>160 || /[\p{Cc}]/u.test(value))
    throw Error("商城商品标识或规格异常");
  return value.trim();
}

export function parseProduct(html:string, code:string, fetchedAt:string):Listing {
  const url=itemUrl(code);
  const raw=html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if(!raw) throw Error(code+" 的商品页缺少公开商品数据");
  const page=JSON.parse(raw[1]).props?.pageProps;
  const web=page?.webData, p=web?.productRecord;
  if(p?.productCode!==code || String(p.productId)!==String(ids[code])) throw Error(code+" 商品编号不一致");
  const mpn=label(p.productModel);
  const specs:Record<string,string>={};
  for(const param of web.paramList??[]) {
    const k=param.parameterName, v=param.parameterDetailValue;
    if(typeof k==="string" && typeof v==="string" && k.length<=32 && v.length<=100 &&
       v!=="-" && v && !["__proto__","constructor","prototype"].includes(k)) specs[k]=v;
  }
  const moq=p.minBuyNumber;
  if(!Number.isSafeInteger(moq) || moq<1) throw Error(code+" 缺少有效起购量");
  // 仅采用公开 Product 结构化标记中的人民币展示价。它没有绑定采购数量。
  let reference:string|null=null, stock:number|null=null;
  for(const hit of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    const data=JSON.parse(hit[1]);
    const product=(data["@graph"]??[data]).find((v:any)=>v?.["@type"]==="Product" && v.sku===code);
    if(!product) continue;
    if(product.mpn && product.mpn!==mpn) throw Error(code+" 商品型号不一致");
    const o=product.offers;
    if(o?.priceCurrency==="CNY" && p.isShowPrice!==false && Number(o.price)>0 &&
       /^\d+(?:\.\d{1,6})?$/.test(String(o.price))) reference=String(o.price);
    const count=o?.inventoryLevel?.value;
    if(Number.isSafeInteger(count) && count>=0) stock=count;
    break;
  }
  const pdf=web.pdfFileDetailVO?.fileUrl;
  return {code,mpn,brand:label(web.brandVO?.brandName),package:label(p.encapsulationModel),url,
    datasheet:typeof pdf==="string" && /^\/upload\/public\/pdf\/[A-Za-z0-9/_-]+\.pdf$/i.test(pdf)
      ? "https://atta.szlcsc.com"+pdf : null,
    specs, moq,stock,reference, fetchedAt, pageAt:page.pageGeneratedAt??null};
}

export async function refresh(codes:string[], baseline?:Catalog, get:typeof fetch=fetch) {
  const catalog:Catalog={}, errors:string[]=[];
  for(const code of new Set(codes)) {
    const url=itemUrl(code);
    try {
      if(get===fetch) await delay(450);
      const res=await get(url,{redirect:"error",signal:AbortSignal.timeout(12000)});
      if(!res.ok) throw Error("商城返回 HTTP "+res.status);
      const entry=parseProduct(await res.text(),code,new Date().toISOString());
      const old=baseline?.[code];
      if(old && (old.mpn!==entry.mpn || old.package!==entry.package || old.brand!==entry.brand))
        throw Error("型号、品牌或封装变更，需要人工核对");
      catalog[code]=entry;
    } catch(e) {
      errors.push(code+" · "+(e as Error).message);
      if(baseline?.[code]) catalog[code]={...baseline[code],reference:null,stock:null};
    }
  }
  return {catalog,errors};
}
