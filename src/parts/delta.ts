import type {Choice, Delta, Selection} from "./types.ts";

// 只在相同的批量、备料、策略和报价输入下重算相邻版本，不使用历史网页金额。
function diff(prev:Choice, next:Choice, revision:number):Delta|undefined {
  if(prev.totalMicros===null || next.totalMicros===null) return;
  const before=new Map(prev.rows.map(r=>[r.part.code,r]));
  const after=new Map(next.rows.map(r=>[r.part.code,r]));
  const lines:Delta["lines"]=[];
  for(const code of new Set([...before.keys(),...after.keys()])) {
    const a=before.get(code), b=after.get(code);
    const changeMicros=(b?.totalMicros??0)-(a?.totalMicros??0);
    if(changeMicros!==0 || a?.buy!==b?.buy)
      lines.push({code,mpn:(a??b)!.part.mpn,before:a?.buy??0,after:b?.buy??0,changeMicros});
  }
  return {revision,title:prev.title,beforeMicros:prev.totalMicros,changeMicros:next.totalMicros-prev.totalMicros,lines};
}

export function attachDeltas(report:Selection, previous:Selection) {
  if(report.project!==previous.project || report.revision!==previous.revision+1 ||
    report.batch!==previous.batch || report.sparePct!==previous.sparePct || report.strategy!==previous.strategy)
    return;
  const base=previous.options[0];
  if(base.short.length || base.unknown.length || base.missing.length) {
    report.warnings.push("上版首项存在缺货、缺价或未知库存，已跳过改版金额比较。");
    return;
  }
  for(const option of report.options) {
    const d=diff(base,option,previous.revision);
    if(d) option.delta=d;
  }
}
