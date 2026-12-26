import {parseNeeds,reviewByKey,type Need} from "../../skills/wishboard-hardware/scripts/sourcing.ts";
import {libraryMatch,physicalModules} from "../wish/ideas.ts";
import type {Run} from "../wish/store.ts";
import {verifyDevice,checkLibraryIdentity,nonSoldered,type RawDevice} from "./pad-check.ts";
import {readDevices} from "./device-reader.ts";
import {queryLcsc,searchLcsc} from "./lcsc-client.ts";
import {lcscQuote,catalogId,checkIdentity} from "./lcsc.ts";
import {batchQuotes} from "./batches.ts";
import type {Catalog} from "./catalog.ts";

type Module=ReturnType<typeof physicalModules>[number];
type Candidate={code:string,mpn:string,package:string,brand:string,id:string,title:string,type:string,specs:Record<string,string>,stock:string};
type Device=ReturnType<typeof verifyDevice>;
export type Pick=Module&{quantity:number,device?:Device|null,source:"catalog"|"search"|"gap"|"external",keywords?:string[],
 match?:string[],reject?:string[],proof?:string[],reason?:string,seen?:number,related?:Candidate[],item?:Candidate,review?:string,
 retryable?:boolean,previous?:{keywords:string[],reason:string}[]};
type Drivers={search:typeof searchLcsc,details:typeof queryLcsc,devices:typeof readDevices};
type Job={row:Pick,need:Need,seed?:Candidate};
const live:Drivers={search:searchLcsc,details:queryLcsc,devices:readDevices};
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==="object"&&!Array.isArray(x);
const field=(v:unknown,n=160)=>typeof v==="string"&&v.length<=n&&!/[\p{C}<>]/u.test(v)?v.trim():"";
const tokens=(s:unknown)=>String(s??"").normalize("NFKC").split(/[,，、;；\s]+/).filter(Boolean).map(t=>t.toUpperCase());
const normal=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\s‐‑–-]+/g,"");
export function readSearch(raw:unknown){
 if(!record(raw)||raw.ok!==true||raw.code!==200||!record(raw.result)||!record(raw.result.searchResult))return null;
 const rows=raw.result.searchResult.productRecordList;
 if(!Array.isArray(rows))return null;
 const out:Candidate[]=[];
 for(const row of rows.slice(0,8)){
   if(!record(row)||!record(row.productVO))continue;
   const p=row.productVO,code=field(p.productCode),mpn=field(p.productModel),brand=field(p.productGradePlateName);
   const id=String(p.productId??"");
   if(!/^C[1-9]\d{0,11}$/.test(code)||!mpn||!brand||!/^[1-9]\d{0,17}$/.test(id))continue;
   const specs=Object.fromEntries(Object.entries(record(p.paramLinkedMap)?p.paramLinkedMap:{}).slice(0,12)
     .filter(([k,v])=>field(k)&&field(v)).map(([k,v])=>[k,field(v)]));
   out.push({code,mpn,brand,id,specs,package:field(p.encapsulationModel),title:field(p.productName,300),
      type:field(p.productType),stock:field(p.stockStatus)});
 }
 return out;
}

// Match within a single field. Concatenating fields can synthesize e.g. a
// voltage or variant that no one property actually contains.
function contains(value:string,term:string){
 const t=normal(term),s=normal(value);
 if(!t)return false;
 for(let at=s.indexOf(t);at>=0;at=s.indexOf(t,at+1)){
   const left=s[at-1]??"",right=s[at+t.length]??"";
   if(/^\d/.test(t)&&/[\d.]/.test(left))continue;
   if(/^\d/.test(t)&&/[\d.]/.test(right))continue;
   if(/^[a-z]/.test(t)&&/[a-z]/.test(left))continue;
   if(/[a-z]$/.test(t)&&/[a-z]/.test(right))continue;
   return true;
 }
 return false;
}
// Only for passive connectors with an explicit DC rating. Never infer a
// controller's operating voltage from a maximum, a name or a part number.
function connectorRating(item:Candidate,term:string){
 if(!/连接器|接线端子/.test(item.type))return;
 const token=/^(\d+(?:\.\d+)?)([VA])$/i;
 const wanted=normal(term).match(token);
 if(!wanted||Number(wanted[1])<=0)return;
 const key=wanted[2]==="v"?"额定电压":"额定电流 - 电源";
 const actual=normal(item.specs[key]??"").match(token);
 if(actual&&actual[2]===wanted[2]&&Number(actual[1])>=Number(wanted[1]))return key+" "+item.specs[key]+" ≥ "+term;
}
export function compareNeed(need:Need,item:Candidate){
 const fields=[item.mpn,item.title,item.type,item.code,item.brand,item.package,...Object.values(item.specs)];
 const has=(s:string)=>fields.some(f=>contains(f,s))||
    (item.specs["公母"]==="母"&&["母座","母头"].includes(s))||
    (item.specs["公母"]==="公"&&["公座","公头"].includes(s))||
    (/^[a-z][a-z0-9-]{4,}$/i.test(s)&&/\d/.test(s)&&normal(item.mpn).startsWith(normal(s)));
 const excluded=need.reject.find(has);
 const proof:string[]=[],missing:string[]=[];
 for(const group of need.match){
   const options=group.split("|");
   const hit=options.find(has)??options.map(t=>connectorRating(item,t)).find(Boolean);
   if(hit)proof.push(hit);else missing.push(group);
 }
 const embedded=proof.find(t=>!contains(item.type,t)&&!contains(item.mpn,t)&&
   ["内置","内含","集成","包含"].some(pre=>normal(item.title).includes(pre+normal(t))));
 const reason=excluded?"含排除项 "+excluded:embedded?"仅内置此功能 · "+embedded:missing.length?"缺少证据 · "+missing.join("、"):
   !item.package||item.package==="-"?"商城未给出可核对的封装":item.stock==="无货"?"商城显示无货":"";
 return {proof,reason};
}
function rank(items:Candidate[],need:Need){
 return items.map(item=>({item,...compareNeed(need,item)}))
   .sort((a,b)=>Number(!!a.reason)-Number(!!b.reason)||b.proof.length-a.proof.length);
}

// Search results can omit electrical ratings. Join only the expected batch
// and extract public technical fields. Keep price and account data out of
// the model prompt, selection record and logs.
function indexDetails(out:Map<string,Record<string,unknown>>,codes:string[],batches:unknown[]){
 for(let j=0;j<batches.length;j++){
   const b=batches[j];
   if(!record(b)||b.ok!==true||b.code!==200||!record(b.result))continue;
   const {items,missingProductCodes,failedProductCodes}=b.result;
   if(!Array.isArray(items)||!Array.isArray(missingProductCodes)||!Array.isArray(failedProductCodes))continue;
   for(const code of codes.slice(j*10,j*10+10)){
     const candidates=items.filter(i=>i?.productRecord?.productCode===code);
     if(candidates.length===1&&!missingProductCodes.includes(code)&&!failedProductCodes.includes(code))
       out.set(code,candidates[0]);
   }
 }
}
function enrich(item:Candidate,entry:Record<string,unknown>):Candidate{
 const product=checkIdentity(entry,item,item.id);
 const params=Array.isArray(entry.paramList)?entry.paramList.slice(0,48):[];
 const specs=Object.fromEntries(params.filter(p=>field(p?.parameterName,60)&&field(p.parameterValue)&&p.parameterValue!=="-")
   .map(p=>[p.parameterName.trim(),p.parameterValue.trim()]));
 return {...item,specs:{...item.specs,...specs},stock:field(entry.stockStatus)||item.stock,
   title:field(product.productName,300)||item.title,type:field(product.productType)||item.type};
}

export function discoveryInput(run:Run){
 const {state,brief}=run;
 if(!brief.plan||brief.conflicts.length||brief.confirmations?.length)throw Error("请先核对产品需求和冲突，再开始选型。");
 const picks=physicalModules(state.fields,brief.plan.modules,brief.plan.needsPurpose);
 const existing=picks.map(({key,label,mpn,code})=>({key,label,mpn,code}));
 const unresolved=picks.filter(p=>!libraryMatch(p)||needsReview(run,p)).map(p=>p.key);
 const evidence=Object.fromEntries(Object.entries(state.sources).filter(([k])=>Object.hasOwn(state.fields,k)).map(([k,v])=>[k,v.evidence]));
 return {picks,input:{fields:state.fields,evidence,decisions:brief.advice?.decisions??[],locks:state.locks,existing,unresolved}};
}

function selectionField(key:string){
 return key==="mcu"?"mcu":["probe","env","signal"].includes(key)?"sensor":undefined;
}
function needsReview(run:Run,m:Module){
 const key=selectionField(m.key);
 const chosen=key&&run.state.fields[key];
 return !!chosen&&(!m.mpn||!normal(String(chosen)).includes(normal(m.mpn)));
}
function lockedModel(run:Run,key:string){
 const k=selectionField(key);
 if(!k||!run.state.locks.includes(k))return;
 const value=String(run.state.fields[k]??"").trim();
 if(/^[a-z][a-z\d.+_\/#-]{3,}$/i.test(value)&&/\d/.test(value))return value.toUpperCase();
}
function proposed(run:Run,raw:unknown){
 const {picks}=discoveryInput(run);
 const needs=parseNeeds(raw,picks.map(m=>m.key));
 const required=tokens(run.state.fields.requireParts);
 const excluded=tokens(run.state.fields.excludeParts);
 const rows:Pick[]=[],pending:Job[]=[];
 const mustKeep=(m:Module)=>!!m.code&&[m.code,m.mpn?.toUpperCase()].some(t=>!!t&&required.includes(t));
 function add(m:Module,n?:Need){
   const known=libraryMatch(m);
   const blocked=!!m.code&&(excluded.includes(m.code)||excluded.includes(String(m.mpn).toUpperCase()));
   const field=selectionField(m.key),locked=!!field&&run.state.locks.includes(field);
   const id=m.code&&catalogId(m.code);
   if(known&&id&&m.code&&m.brand&&m.mpn&&m.package&&!blocked&&(mustKeep(m)||(!needsReview(run,m)&&(!n||locked)))){
     // A catalog hit is a suggestion, not proof that it suits this project.
     const seed={code:m.code,id,mpn:m.mpn,brand:m.brand,package:m.package,specs:{},title:"",type:"",stock:""};
     const row:Pick={key:m.key,label:m.label,note:m.note,quantity:n?.quantity??1,source:"gap",
       keywords:[m.code],retryable:!mustKeep(m),match:[],reject:[]};
     rows.push(row);
     pending.push({row,seed,need:{slot:m.key,label:m.label,quantity:row.quantity,review:m.note,
       keywords:[],match:[m.code],reject:[]}});return;
   }
   const row:Pick={key:m.key,label:n?.label||m.label,note:n?.review||m.note,quantity:n?.quantity??1,source:"gap",
     keywords:n?.keywords??[],match:n?.match??[],reason:!n?"未返回检索条件":n.keywords.length?"等待核对":n.review};
   rows.push(row);
   if(mustKeep(m)||m.code==="C7507407"){
     row.reason="指定器件未通过核对，保留原要求，未替换";return;
   }
   row.reject=n?.reject??[];
   row.retryable=true;
   if(n?.keywords.length)pending.push({row,need:n});
 }
 for(const m of picks)add(m,needs.find(n=>n.slot===m.key));
 for(const [j,n] of needs.entries())if(!n.slot)add({key:"extra-"+j,label:n.label,note:n.review},n);
 for(const code of required.filter(t=>/^C[1-9]\d{0,11}$/.test(t))){
   if(rows.some(m=>m.code===code)||picks.some(m=>m.code===code))continue;
   const n={slot:"",label:"指定料号 "+code,quantity:1,keywords:[code],match:[code],reject:[],review:"需进一步匹配功能和网络"};
   add({key:"required-"+code,label:n.label,note:n.review},n);
 }
 if(pending.filter(t=>!t.seed).length>24)throw Error("待检索器件超过 24 项，请按功能分批。");
 return {rows,pending,excluded,required};
}

// Do not stick to one model-suggested family forever. Replace only a single
// suggested MPN when it never appeared in the user's requirements. Keep all
// other evidence, exclusions, role, quantity and explicit locks.
function retryEvidence(run:Run,old:Pick,n:Need){
 const evidence=Object.values(run.state.sources).map(v=>v.evidence);
 const user=[...Object.values(run.state.fields),...evidence,...(run.brief.advice?.decisions??[])];
 const suggested=(t:string)=>/^[a-z][a-z\d-]{4,}$/i.test(t)&&/\d/.test(t)&&
   old.related?.some(item=>normal(item.mpn).startsWith(normal(t))||
     (/^[a-z]{1,6}\d{3,}[a-z\d-]*$/i.test(t)&&n.keywords.some(k=>normal(k)===normal(item.mpn))))&&
   old.keywords?.some(k=>normal(k)===normal(t))&&!user.some(v=>normal(String(v)).includes(normal(t)));
 if(old.match?.length===1&&suggested(old.match[0])&&!lockedModel(run,old.key))return n.match;
 return old.match?.length?old.match:n.match;
}
export function retryInput(run:Run,previous:Pick[]){
 const gaps=previous.filter(r=>r.retryable&&!r.device);
 if(!gaps.length||gaps.length>24)throw Error("没有可补选的缺项，或缺项超过单次上限。");
 const failures=gaps.map(({key,label,quantity,note,keywords,match,reject,reason,previous,related})=>({
   key,label,quantity,note,keywords,match,reject,reason,previous,
   examples:related?.map(({mpn,type,title})=>({mpn,type,title}))
 }));
 return {...discoveryInput(run).input,existing:previous.map(({key,label,mpn,code,quantity})=>({key,label,mpn,code,quantity})),
   unresolved:gaps.map(r=>r.key),failures};
}
function retryPlan(run:Run,previous:Pick[],raw:unknown){
 const {unresolved}=retryInput(run,previous);
 const needs=parseNeeds(raw,unresolved);
 if(needs.some(n=>!n.slot))throw Error("补选不能追加或替换其他功能。");
 const pending:Job[]=[];
 const rows=previous.map((old):Pick=>{
   const n=needs.find(t=>t.slot===old.key);
   if(!n||!n.keywords.length)return old;
   const match=retryEvidence(run,old,n);
   const reject=[...new Set([...(old.reject??[]),...n.reject])];
   const history=[...(old.previous??[]),{keywords:old.keywords??[],reason:old.reason??""}].slice(-3);
   const row={...old,previous:history,keywords:n.keywords,reject,match,review:undefined};
   pending.push({row,need:{...n,match,reject,quantity:old.quantity}});
   return row;
 });
 if(!pending.length)throw Error("没有新的检索词。已保留原清单，可在设计对话中补充缺少的规格。");
 return {rows,pending,required:tokens(run.state.fields.requireParts),excluded:tokens(run.state.fields.excludeParts)};
}

export async function quotePicks(rows:Pick[],batch:number,details=live.details){
 const catalog:Catalog={},ids:Record<string,string>={},qty:Record<string,number>={};
 if(!Number.isSafeInteger(batch)||batch<1)throw Error("采购数量无效");
 for(const row of rows){
   const {code,mpn,brand,package:pkg,item,device}=row;
   if(!code||!mpn||!brand||!pkg||!device||device.mpn!==mpn||device.package!==pkg)continue;
   if(item)ids[code]=item.id;
   if(catalog[code]&&(catalog[code].mpn!==mpn||catalog[code].brand!==brand||catalog[code].package!==pkg))throw Error("同一料号出现不同规格");
   catalog[code]={code,mpn,brand,package:pkg,specs:{},moq:1,stock:null,reference:null,fetchedAt:"",pageAt:null,url:"",datasheet:null};
   qty[code]=(qty[code]??0)+row.quantity;
 }
 const codes=Object.keys(qty);
 if(!codes.length)return null;
 const {quote,warnings,queriedAt}=lcscQuote(codes,await details(codes),catalog,new Date(),ids);
 return {...batchQuotes(quote,qty,batch),warnings,queriedAt};
}

export async function discover(run:Run,raw:unknown,review:(request:object)=>Promise<unknown>,drivers:Drivers=live,progress:(s:string)=>void=()=>{},previous?:Pick[]){
 const {rows,pending,excluded,required}=previous?retryPlan(run,previous,raw):proposed(run,raw);
 const terms=[...new Set(pending.flatMap(p=>p.need.keywords))];
 const notices:string[]=[];
 progress("检索立创商城 · "+terms.length+" 个器件关键词");
 const results=terms.length?await drivers.search(terms):[];
 const pool=new Map(terms.map((t,i)=>[t,readSearch(results[i])]));
 const shortlist=pending.map(({row,need,seed})=>{
   const items=new Map<string,Candidate>();
   if(seed)items.set(seed.code,seed);
   const locked=lockedModel(run,row.key);
   let failed=false;
   // Interleave both terms. A broad category can otherwise fill all four
   // slots before the more specific part number gets a chance.
   const groups=need.keywords.map(t=>pool.get(t));
   for(let i=0;i<8;i++){
     for(const hits of groups){
       if(!hits){failed=true;continue}
       const hit=hits[i];
       if(!hit)continue;
       if(locked&&hit.code!==locked&&hit.mpn.toUpperCase()!==locked)continue;
       if(!excluded.includes(hit.code)&&!excluded.includes(hit.mpn.toUpperCase())&&hit.code!=="C7507407")
         items.set(hit.code,hit);
     }
   }
   row.seen=items.size;
   row.reason=failed?"商城未完整返回，请重试":locked?"未找到锁定型号 "+locked:"未找到在售且符合排除条件的器件";
   const matches=rank([...items.values()],need);
   const choices=matches.filter(m=>m.item.stock!=="无货"&&m.item.package&&m.item.package!=="-"&&
     (!m.reason||m.reason.startsWith("缺少证据"))).slice(0,4);
   return {row,need,seed,choices,matches};
 });
 const detailCodes=[...new Set(shortlist.flatMap(j=>j.choices.map(c=>c.item.code)))];
 const details=new Map<string,Record<string,unknown>>();
 if(detailCodes.length){
   progress("核实商城详情与额定参数 · "+detailCodes.length+" 个料号");
   try{indexDetails(details,detailCodes,await drivers.details(detailCodes))}
   catch{notices.push("商城详情未完整返回，缺少身份核对的器件已保留待查。")}
 }
 const jobs=shortlist.map(({row,need,seed,choices,matches})=>{
   const verified:Candidate[]=[];
   for(const {item} of choices){
     const entry=details.get(item.code);
     if(!entry)continue;
     try{verified.push(enrich(item,entry))}catch{/* Discard mismatched identities. */}
   }
   const ranked=rank(verified,need);
   row.related=(ranked.length?ranked:matches).slice(0,3).map(m=>m.item);
   if(choices.length&&!ranked.length)row.reason="商城详情未返回或商品身份不一致，已暂停采用";
   else row.reason=ranked[0]?.reason||matches[0]?.reason||row.reason;
   return {row,seed,candidates:ranked.filter(m=>!m.reason)};
 });
 // Verify the actual library entries before asking the model to choose.
 // One C number may be used in several roles. Query it once per pass.
 const codes=[...new Set(jobs.flatMap(t=>t.candidates.map(c=>c.item.code)))];
 const library=new Map<string,RawDevice[]>(),rejected=new Set<string>();
 for(let i=0;i<codes.length;i+=24){
   const batch=codes.slice(i,i+24);
   progress("核对嘉立创符号与焊盘 · "+Math.min(i+24,codes.length)+" / "+codes.length);
   try{
     const devices=await drivers.devices(batch);
     for(const code of batch)library.set(code,devices.filter(d=>d?.key===code));
   }catch{
    notices.push("商城已返回候选，但未能核对实际符号、引脚和封装。请启动嘉立创 EDA 专业版并确认 CLI 桥接已连接，核对通过后才能完成选型和报价。");break;
   }
 }
 const check=jobs.map(({row,seed,candidates})=>{
   const verified:{item:Candidate,proof:string[],device:Device|null}[]=[];
   for(const {item,proof} of candidates){
     const found=library.get(item.code);
     if(!found){row.reason="嘉立创库暂不可用，未核对引脚";continue}
     if(found.length!==1||!found[0].symbol||!found[0].footprint){
       rejected.add(item.code);row.reason=item.code+" 未返回唯一且完整的嘉立创符号与封装";continue;
     }
     try{
       if(nonSoldered(found[0])){
         checkLibraryIdentity(item.code,item,found[0]);
         verified.push({item,proof,device:null});
       }else verified.push({item,proof,device:verifyDevice(item.code,item,found[0])});
     }
     catch{rejected.add(item.code);row.reason=item.code+" 库型号、引脚或焊盘未通过核对"}
   }
   return {row,seed,verified};
 }).filter(t=>t.verified.length);
 if(rejected.size)notices.push(rejected.size+" 个器件库候选未通过核对，未计价。");
 if(check.length){
   progress("复核器件用途、引脚、接口和供电 · "+check.length+" 项");
   const expected=new Map(check.map(({row,verified})=>[row.key,verified.map(c=>c.item.code)]));
   const pins=(d:Device|null)=>d?{footprint:d.footprint,padCount:d.padCount,pinCount:d.pinout.length,
     pins:d.pinout.slice(0,64).map(p=>[p.number,p.name])}:{mount:"非焊接件，仅作外购配件"};
   const candidates=check.map(({row,verified})=>({key:row.key,label:row.label,goal:row.note,quantity:row.quantity,
     candidates:verified.map(({item:{code,mpn,title,type,brand,package:pkg,specs},device})=>
       ({code,mpn,title,type,brand,package:pkg,specs,...pins(device)}))}));
   const decisions=reviewByKey(await review({...discoveryInput(run).input,reviewKeys:[...expected.keys()],
      roles:rows.map(({key,label,quantity,note})=>({key,label,quantity,note})),
      retained:rows.flatMap(r=>r.device||r.source==="external"?[{key:r.key,mpn:r.mpn,...pins(r.device??null)}]:[]),candidates}),expected,notices);
   for(const {row,seed,verified} of check){
     const decision=decisions.get(row.key)!;
     row.review=decision.reason;
     if(!decision.codes.length){row.reason=decision.reason;continue}
     const {item,proof,device}=verified.find(c=>c.item.code===decision.codes[0])!;
     Object.assign(row,{item,proof,device,code:item.code,mpn:item.mpn,brand:item.brand,package:item.package,
       source:!device?"external":seed?"catalog":"search",reason:undefined,retryable:false});
   }
 }
 const unmet=required.filter(t=>!rows.some(r=>r.code===t||r.mpn?.toUpperCase()===t));
 if(unmet.length)notices.push("指定条件尚未满足 · "+unmet.join("、"));
 progress("按实际用量查询阶梯报价");
 let quote=null;
 try{quote=await quotePicks(rows,Number(run.state.fields.batch??1),drivers.details)}
 catch{notices.push("未能核对商城详情或数量档，已保留选型结果，未沿用历史价格。")}
 return {rows,notices,quote,terms:terms.length,checkedAt:new Date().toISOString(),manufacturingReady:false as const};
}
