import {createHash} from "node:crypto";
import {jlc,type Gateway} from "./jlc-open.ts";
import {toMicros} from "./cost.ts";
import {setTimeout as wait} from "node:timers/promises";

const id=(x:unknown):x is string=>typeof x==="string"&&/^[a-zA-Z0-9_-]{1,80}$/.test(x);
const label=(s:unknown)=>typeof s==="string"&&s.length<=100&&!/[\p{C}<>]/u.test(s)?s.trim():"";
type Color={id:string,name:string};
type Material={id:string,typeId:number,name:string,type:string,colors:Color[],delivery:string};
type Part={id:string,name:string,stl:Uint8Array};
type Choice={material:unknown,color:unknown,count:unknown};
type Price={name:string,expected:string,price:string,lines:{id:string,unit:string}[]};

export async function materials(call:Gateway=jlc):Promise<Material[]>{
 const rows=await call("materials");
 if(!Array.isArray(rows))throw Error("未收到嘉立创材料清单");
 const out:Material[]=[];
 for(const r of rows){
   const deliveries:any[]=Array.isArray(r?.materialDeliveryList)?r.materialDeliveryList:[];
   const delivery=deliveries.find(d=>d?.deliveryType===2&&id(d.materialDeliveryAccessId));
   if(!delivery||!id(r.materialAccessId)||!Number.isSafeInteger(r.materialTypeId)||!label(r.materialName)||
      !Array.isArray(r.materialContrastColorList))continue;
   const colors:Color[]=[];
   for(const c of r.materialContrastColorList)if(id(c?.contrastColorAccessId)&&label(c?.colorName))
     colors.push({id:c.contrastColorAccessId,name:label(c.colorName)});
   if(colors.length)out.push({id:r.materialAccessId,typeId:r.materialTypeId,name:label(r.materialName),
     type:label(r.materialType),colors,delivery:delivery.materialDeliveryAccessId});
 }
 if(!out.length)throw Error("暂无可查询标准交期的材料和颜色");
 return out;
}

const reasons=["","材料类别尺寸超限","材料尺寸超限","该交期尺寸超限","不满足其他工艺条件"];
async function size(call:Gateway,m:Material,models:Map<string,Part>,deliveryType:number){
 const checkMaterialSizeRequestList=[...models.keys()].map(modelAccessId=>({
   modelAccessId,materialAccessId:m.id,materialTypeId:m.typeId,deliveryType
 }));
 const data=await call("size",{checkMaterialSizeRequestList});
 if(!Array.isArray(data)||data.length!==models.size)throw Error("材料尺寸校验不完整，暂停报价");
 const errors:string[]=[];
 for(const [ref,p] of models){
   const hits=data.filter(r=>r?.modelAccessId===ref&&r.materialAccessId===m.id);
   if(hits.length!==1)throw Error("尺寸校验与提交的零件或材料不符");
   const {checkFlag,checkResult}=hits[0];
   if(checkFlag!==true||checkResult!==0)errors.push(p.name+" · "+(Number.isInteger(checkResult)&&reasons[checkResult]||"未通过尺寸校验"));
 }
 return errors;
}

function price(value:unknown){
 const s=String(value);
 toMicros(s);
 return s;
}

// A short-lived, per-server cache avoids resending identical geometry on
// material changes. Only retain hashes and provider references, never the files.
export function printService(call:Gateway=jlc,pause=async()=>{await wait(2000)}){
 const uploaded=new Map<string,{ref:string,until:number}>();
 let busy=false;
 return async(parts:Part[],choice:Choice,current:()=>void)=>{
   const {count,material,color}=choice;
   if(!Number.isSafeInteger(count)||Number(count)<1||Number(count)>1000)throw Error("打印套数须为 1 至 1000 的整数");
   if(!parts.length||parts.length>64||new Set(parts.map(p=>p.id)).size!==parts.length)throw Error("打印零件选择无效");
   if(busy)throw Error("正在处理另一组打印件，请稍后再试");
   busy=true;
   try{
     const m=(await materials(call)).find(x=>x.id===material);
     if(!m||!m.colors.some(x=>x.id===color))throw Error("材料或颜色已变化，请重新选择");
     const models=new Map<string,Part>();
   const deadline=Date.now()+120000;
     for(const p of parts){
       current();
       const hash=createHash("sha256").update(p.stl).digest("hex");
       const cached=uploaded.get(hash);
       let ref=cached&&cached.until>Date.now()?cached.ref:"";
       if(!ref){
         const info:any=await call("upload",{},p.stl);
         if(!id(info?.modelAccessId))throw Error("未获取打印模型编号，请重新询价");
         ref=info.modelAccessId;
         if(uploaded.size>=128)uploaded.delete(uploaded.keys().next().value!);
         uploaded.set(hash,{ref,until:Date.now()+10*60_000});
       }
       if(models.has(ref))throw Error("平台返回重复模型编号，无法逐件核价");
       let parsed=false;
       for(let attempt=0;attempt<60;attempt++){
         current();
         if(Date.now()>deadline)break;
         const ready=await call("analysis",{modelAccessId:ref});
         if(ready===true){parsed=true;break}
         if(ready!==false)throw Error(p.name+" · 模型解析结果异常");
         await pause();
       }
       if(!parsed)throw Error(p.name+" · 模型仍在解析，稍后可再次询价");
       models.set(ref,p);
     }
     current();
     const failures=await size(call,m,models,2);
     if(failures.length)throw Error("标准交期未通过尺寸校验。"+failures.join("、"));
     const modelPriceParamList=[...models.keys()].map(modelAccessId=>({materialAccessId:m.id,contrastColorAccessId:color,
       materialDeliveryAccessId:m.delivery,modelAccessId,modelCount:count,surfaceTreatmentList:[]}));
     const result:any=await call("price",{modelPriceParamList});
     const options:Price[]=[],warnings:string[]=[];
     const checks=new Map<number,string[]>([[2,[]]]);
     const list=Array.isArray(result)?result:result?.deliveryPriceList;
     if(!Array.isArray(list)||list.length>32)throw Error("未收到有效交期报价");
     for(const r of list){
       const name=label(r?.deliveryName),expected=label(r?.expectedDeliveryTimeStr),type=r?.deliveryType;
       const details=r?.modelDeliveryPriceDetailList;
       if(!name||!Number.isSafeInteger(type)||type<0||type>20||!Array.isArray(details)||details.length!==models.size){
         warnings.push("已忽略明细不完整的交期");continue;
       }
       if(!checks.has(type))checks.set(type,await size(call,m,models,type));
       const errors=checks.get(type)!;
       if(errors.length){warnings.push(name+" · "+errors.join("、"));continue}
       try{
         const lines=[...models].map(([ref,p])=>{
           const hits=details.filter(v=>v?.modelAccessId===ref);
           if(hits.length!==1)throw Error();
           return {id:p.id,unit:price(hits[0].unitPrice)};
         });
         options.push({name,expected,price:price(r.price),lines});
       }catch{warnings.push(name+" · 价格或零件明细不完整")}
     }
     current();
     if(!options.length)throw Error(warnings[0]||"暂无可核对的交期报价");
     return {options,warnings,count,checkedAt:new Date().toISOString()};
   }finally{busy=false}
 };
}
