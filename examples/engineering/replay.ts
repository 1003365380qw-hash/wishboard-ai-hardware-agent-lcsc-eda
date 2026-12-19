import {randomInt} from "node:crypto";
import {mkdtempSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {emptyState,analyze} from "../../src/wish/analyze.ts";
import {modelList,withCodex} from "../../src/wish/codex.ts";
import {defaults,select} from "../../src/parts/select.ts";
import stock from "../../src/parts/snapshot.json" with {type:"json"};
import {buildSchematic} from "../../src/schematic/build.ts";

export function samples(seed:number){
 let state=seed>>>0;
 const pick=<T>(a:T[])=>a[(state=(Math.imul(1664525,state)+1013904223)>>>0)%a.length];
 const groups=[
   ["古籍修复室纸张静置架","黑胶唱片收藏柜","胶片暗房底片存放柜","文物运输箱"],
   ["制琴房木料养生架","烘焙店可可豆仓","丝网印刷油墨储藏间","刺绣工坊丝线柜"]
 ];
 const inside=groups.map((g,i)=>{
   const title=pick(g),w=pick([56,60,64,68]),h=pick([35,38,42]);
   return {title,expected:"board",text:`给${title}做一个只采集空气温湿度的监测板，${i+1}个测点，STM32F030F4P6，SHT31-DIS，I2C1，串口输出${i?"和灯光提示":""}，Type-C 5V 供电，双层，${w}x${h} mm，无安装孔，首批${pick([15,30,75,120])}块，每板元件预算80元。`};
 });
 return [...inside,...[
    pick(["设计一枚能感应攀岩墙震动并计数的蓝牙夹扣","给舞台剧做踩下后向电脑发翻页指令的脚踏板","做个用手势翻电子乐谱的蓝牙戒指"]),
    pick(["做一个随岸边潮位自动升降的相机支架","给陶艺转盘做一个不接触转轴就能显示转速的仪表","给农场推车做一个超载后震动提醒的把手"])
 ].map((text,i)=>({title:"边界"+(i+1),expected:"concept",text}))];
}
if(import.meta.main){
 const args=process.argv.slice(2),seed=Number(args.find(s=>/^\d+$/.test(s))??randomInt(0,2**32));
 const agent=args.includes("--agent"),build=args.includes("--build");
 const items=samples(seed);
 if(!agent)console.log({seed,items});
 else{
   mkdirSync("runs/engineering",{recursive:true});
   const dir=mkdtempSync("runs/engineering/run-");
   const model=modelList().find(m=>m.efforts.includes("medium"))?.id;
   const records:object[]=[];
   console.log({seed,model,dir});
   for(const item of items){
     const record:Record<string,unknown>={...item,passed:false};
     try{
       const prior=emptyState(item.title),response=withCodex(item.text,prior,model?{model,effort:"medium"}:{});
       const analyzed=analyze(prior,item.text,response.extraction);
       const run={...analyzed,unlocked:[]};
       Object.assign(record,{model:response.model,run});
       let selection;
       try{selection=select(run,stock,defaults)}
       catch(e){if(item.expected!=="concept")throw e;record.reason=(e as Error).message}
       if(item.expected==="board"){
         const choice=selection?.options.find(o=>o.usb==="C7507408"&&o.mcu==="C32908");
         if(!choice)throw Error("无匹配选型");
         record.choice=choice;
         if(build){
           const result=buildSchematic(choice,true,run.state);
           record.dir=result.dir;record.result=result.info.engineering;
           if(!result.info.engineering?.nativeDrc)throw Error("未完成原生检查");
         }
       }else if(selection||!run.brief.plan||run.brief.status==="blocked")throw Error("边界需求未正确进入方案阶段");
       record.passed=true;
     }catch(e){record.error=(e as Error).message;process.exitCode=1}
     records.push(record);
     writeFileSync(join(dir,"cases.json"),JSON.stringify({seed,build,records},null,2));
     console.log(item.title,record.passed,record.error??record.dir??record.reason);
   }
 }
}
