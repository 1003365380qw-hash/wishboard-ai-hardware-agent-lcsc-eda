import {existsSync,lstatSync,mkdirSync,mkdtempSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {yuan} from "./cost.ts";
import {renderHtml} from "./html.ts";
import type {Selection} from "./types.ts";
import {basis,bill,compare,csv,coverage} from "./csv.ts";
import {reviewSheet} from "./review.ts";
import type {Quote} from "./quote.ts";

export function summary(report:Selection) {
  const first=report.options[0];
  const counts=coverage(first.rows);
  const d=first.delta;
  const amount=!first.subtotalMicros?"全部物料待询价，暂无可用小计。":first.totalMicros===null ?
    "已知小计 "+yuan(first.subtotalMicros)+" 元，缺价时不计算整批总价和预算余量。" :
    "整批 "+yuan(first.totalMicros)+" 元 · 分摊 "+yuan(first.totalMicros,report.batch,4)+
    " 元/板 · 预算 "+report.budgetCny+" 元/板";
  return [
    "愿板 · "+report.project+" 第 "+report.revision+" 版 · "+report.points+" 个测点 · "+report.batch+" 块 · 备料 "+report.sparePct+"%",
    "比较 "+report.options.length+" 个组合 · "+basis[first.basis],
    (first.issues.length?"待复核　":"首选　")+first.title, amount,
    "首项 "+first.rows.length+" 种物料 · 数量档适用 "+counts.tier+" · 参考价 "+counts.reference+
      " · 缺价 "+counts.missing+" · 库存数量待核 "+first.unknown.length,
    ...(first.unpricedCapMicros?["为满足预算，剩余 "+counts.missing+" 种物料的整批采购额最多 "+
      yuan(first.unpricedCapMicros,1,6).replace(/(\.\d{2,}?)0+$/,"$1")+" 元。"]:[]),
    ...(d?["相较第 "+d.revision+" 版首项按同条件重算，每板差额 "+
      (d.changeMicros>0?"+":"")+yuan(d.changeMicros,report.batch,4)+" 元。"]:[]),
    ...first.issues,...report.reasons.slice(3),...report.warnings,
  ].join("\n");
}

export function writeReport(report:Selection, prior?:Selection, quote?:Quote) {
  const root=join("runs","parts");
  for(const path of ["runs",root])
    if(existsSync(path) && !lstatSync(path).isDirectory()) throw Error("选型报告目录异常");
  mkdirSync(root,{recursive:true});
  const dir=mkdtempSync(join(root,report.project+"-v"+report.revision+"-"));
  const write=(name:string,content:string)=>writeFileSync(join(dir,name),content,{flag:"wx"});
  const json=(name:string,data:unknown)=>write(name,JSON.stringify(data,null,2)+"\n");
  const first=report.options[0];
  const sheet=reviewSheet(report,prior);
  write("report.html",renderHtml(report,sheet));
  write("bom.csv",bill(first));
  write("comparison.csv",compare(report));
  write("review.csv",sheet);
  if(quote) json("quote-used.json",quote);
  if(first.delta) write("changes.csv",csv([
    ["立创编号","厂家型号","上版采购量","本版采购量","整批差额 CNY","每板差额 CNY"],
    ...first.delta.lines.map(l=>[l.code,l.mpn,l.before,l.after,yuan(l.changeMicros,1,6),yuan(l.changeMicros,report.batch,6)]),
  ]));
  json("selection.json",report);
  // 不预填商品页展示价，避免误导为采购报价。
  json("quote-template.json",{currency:"CNY",source:"",quotedAt:"",
    items:Object.fromEntries(first.rows.map(r=>[r.part.code,
      {mpn:r.part.mpn,moq:r.offer.moq,step:r.offer.step,stock:null,tiers:[]}]))});
  return dir;
}
