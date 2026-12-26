import {jlc,type Gateway} from "./jlc-open.ts";
import {batchQuotes} from "./batches.ts";
import {tierRanges,toMicros,type Tier} from "./cost.ts";
import type {Quote} from "./quote.ts";

const valid=(v:unknown):v is string=>typeof v==="string"&&/^C[1-9]\d{0,11}$/.test(v);
const clean=(v:unknown,n=160)=>typeof v==="string"&&!/[\p{C}<>]/u.test(v)&&v.length<=n?v.trim():"";
const same=(a:string,b:string)=>a.trim().toUpperCase()===b.trim().toUpperCase();
type Identity={code:string,mpn:string,package:string};
export type SmtPart=Identity&{id:string,brand:string,title:string,type:string,parameters:string,stock:number|null,tiers:Tier[]};
function tiersFor(data:unknown,code:string):Tier[]{
 if(!Array.isArray(data)||data.length>100)return [];
 try{
   return tierRanges(data.map(row=>{
     const {componentCode,startNumber:min,endNumber:max,productPrice}=row;
     const price=String(productPrice);
     if(componentCode!==code||!Number.isSafeInteger(max))throw Error();
     toMicros(price);
     return max===-1?{min,price}:{min,max,price};
   }));
 }catch{return []}
}

export async function smtDetails(codes:string[],call:Gateway=jlc){
 const unique=[...new Set(codes)];
 if(!unique.length||unique.length>64||!unique.every(valid))throw Error("请提供有效的立创 C 编号");
 const parts=new Map<string,SmtPart>();
 for(let i=0;i<unique.length;i+=20){
   const componentCodeList=unique.slice(i,i+20);
   const data=await call("components",{componentCodeList});
   if(!Array.isArray(data))throw Error("SMT 元件详情格式异常");
   for(const code of componentCodeList){
     const rows=data.filter(p=>p?.componentCode===code);
     if(rows.length!==1)continue;
     const p=rows[0],mpn=clean(p.componentModel),pkg=clean(p.componentSpecification),id=String(p.componentId);
     if(!mpn||!pkg||!/^[1-9]\d{0,17}$/.test(id)||typeof p.componentId==="number"&&!Number.isSafeInteger(p.componentId))continue;
     parts.set(code,{code,mpn,id,package:pkg,brand:clean(p.componentBrand),title:clean(p.componentName,300),
       type:clean(p.componentType),parameters:clean(p.paramTextAll,1200),
       stock:Number.isSafeInteger(p.stockNum)&&p.stockNum>=0?p.stockNum:null,
       tiers:tiersFor(p.smtComponentPriceInfoVOList,code)});
   }
 }
 return parts;
}

export async function smtSearch(input:unknown,call:Gateway=jlc){
 const term=clean(input,48);
 if(!term)throw Error("请输入 1 至 48 字的器件检索词");
 if(valid(term.toUpperCase()))return [...(await smtDetails([term.toUpperCase()],call)).values()];
 const data:any=await call("search",{queryString:term,pageNum:1,pageSize:8});
 const hits=data?.list??data?.data;
 if(!Array.isArray(hits))throw Error("SMT 检索响应格式异常");
 const seeds=hits.slice(0,8).filter(p=>valid(p?.componentCode));
 if(!seeds.length)return [];
 const parts=await smtDetails(seeds.map(p=>p.componentCode),call);
 return [...parts.values()].filter(p=>seeds.some(v=>v.componentCode===p.code&&same(clean(v.componentModel),p.mpn)&&
   same(clean(v.componentSpecification),p.package)));
}

// Preserve only public technical evidence for discovery and project history.
export function evidence(p:SmtPart){
 const {code,mpn,id,brand,title,type,package:pkg}=p;
 const fields=p.parameters.split(/[,，]/).map(s=>s.split(/[:：]/).map(v=>v.trim())).filter(a=>a.length===2&&a.every(x=>clean(x)));
 return {code,mpn,id,brand,title,type,package:pkg,provider:"smt" as const,specs:Object.fromEntries(fields),
   stock:p.stock===null?"":p.stock===0?"无货":"有货"};
}

type Line={code?:string,mpn?:string,package?:string,quantity?:number,device?:{mpn:string,package:string}|null};
export async function smtQuote(rows:Line[],batch:number,call:Gateway=jlc){
 const qty:Record<string,number>={},ids=new Map<string,Identity>();
 for(const {code,mpn,package:pkg,quantity=1,device} of rows){
   if(!valid(code)||!mpn||!pkg||!device||device.mpn!==mpn||device.package!==pkg)continue;
   const prior=ids.get(code);
   if(prior&&(prior.mpn!==mpn||prior.package!==pkg))throw Error("同一料号出现不同规格");
   if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000)throw Error("器件用量无效");
   ids.set(code,{code,mpn,package:pkg});
   qty[code]=(qty[code]??0)+quantity;
 }
 if(!ids.size)throw Error("尚无通过库核对的料号，请在候选器件中查询 SMT。");
 const parts=await smtDetails([...ids.keys()],call),queriedAt=new Date().toISOString();
 const quote:Quote={currency:"CNY",source:"嘉立创 SMT",quotedAt:queriedAt.slice(0,10),items:{}};
 const warnings:string[]=[],stocks:Record<string,number|null>={};
 for(const [code,id] of ids){
   const p=parts.get(code);
   if(!p||!same(id.mpn,p.mpn)||!same(id.package,p.package)){
     warnings.push(code+(p?" 型号或封装不符，未采用。":" 无唯一 SMT 详情，待核价。"));continue;
   }
   stocks[code]=p.stock;
   quote.items[code]={mpn:p.mpn,moq:1,step:1,stock:p.stock,tiers:p.tiers};
   if(!p.tiers.length)warnings.push(code+" 未返回有效的 SMT 数量档，未计价。");
 }
 return {...batchQuotes(quote,qty,batch),channel:"smt" as const,stocks,warnings,queriedAt};
}
