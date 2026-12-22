import type {Quote} from "./quote.ts";
import {costLine} from "./cost.ts";

// All tiers are from one response, anchored to the same set of candidate part numbers.
export function batchQuotes(quote:Quote,perBoard:Record<string,number>,batch=1) {
 const batches=[...new Set([1,5,10,50,100,500,1000,batch])].sort((a,b)=>a-b);
 const rows=batches.map(count=>{
   const items:Record<string,ReturnType<typeof costLine>>={};
   let subtotal=0,priced=0,short=0;
   for(const [code,n] of Object.entries(perBoard)){
     const item=quote.items[code];
     if(!item)continue;
     const row=costLine({...item,reference:null},n,count,0);
     items[code]=row;
     if(row.totalMicros!==null){subtotal+=row.totalMicros;priced++;}
     if(row.stock==="short")short++;
   }
   if(!Number.isSafeInteger(subtotal))throw Error("采购小计超出范围，请核对数量");
   const complete=priced>0&&priced===Object.keys(perBoard).length;
   return {batch:count,items,subtotal,priced,short,complete};
 });
 return {...rows.find(r=>r.batch===batch)!,rows,quotedAt:quote.quotedAt};
}
