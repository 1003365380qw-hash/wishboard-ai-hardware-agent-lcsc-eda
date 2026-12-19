import requests from "./requests.json" with {type:"json"};
import blind from "./blind.json" with {type:"json"};
import holdout from "./holdout.json" with {type:"json"};
import {analyze,emptyState} from "../../src/wish/analyze.ts";
import {select} from "../../src/parts/select.ts";
import snapshot from "../../src/parts/snapshot.json" with {type:"json"};

const expectations=["full","full","light uart","charge timer led","display buzzer dial","wireless env","motion led","hid button","motor clock","scale display","soil drive","probe uart","drive env","slot env"];
export const cases=[...requests.map((x,i)=>({...x,expect:expectations[i]})),...blind,...holdout];

export function replay(t:typeof cases[number]){
  const first=analyze(emptyState(t.id),t.idea);
  const next=analyze(first.state,t.details);
  const keys=next.brief.plan?.modules.map(m=>m.key)??[];
  let count=0, priced=false;
  try{
    const options=select({...next,unlocked:[]},snapshot).options;
    count=options.length;
    priced=options.some(c=>c.totalMicros!==null);
  }catch(e){
    if(!(e instanceof Error)||!next.brief.plan)throw e;
  }
  const full=t.expect==="full";
  const missing=full?[]:t.expect.split(" ").filter(k=>!keys.includes(k));
  const ok=first.state.revision===1&&next.state.revision===2&&
    (full?priced&&count>0:!!next.brief.plan&&!missing.length&&!count);
  return {id:t.id,title:t.title,count,keys,missing,ok,priced};
}

if(import.meta.main){
  const results=cases.map(replay);
  for(const r of results)console.log(r.id, r.title, r.ok?"通过":"需复核",r.count?r.count+" 套":r.keys.join(" "),r.missing.length?"缺 "+r.missing.join(" "):"");
  console.log("满足预期",results.filter(x=>x.ok).length,"/",results.length,"可整板估价",results.filter(x=>x.priced).length);
  if(results.some(r=>!r.ok))process.exitCode=1;
}
