// Synthetic requests only. Record every draw, including unsuccessful attempts.
import {randomInt} from "node:crypto";
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {emptyState,analyze} from "../../src/wish/analyze.ts";
import {discuss} from "../../src/web/codex-client.ts";
import {select} from "../../src/parts/select.ts";
import stock from "../../src/parts/snapshot.json" with {type:"json"};
import {buildSchematic,buildModuleSheet} from "../../src/schematic/build.ts";
import {inspectSchematic} from "../../src/eda.ts";
import {compareNative} from "../../src/schematic/check.ts";
import {simulate} from "../../src/engineering/simulate.ts";
import {policy} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {digestOf,journal,noteFailure} from "../../skills/wishboard-hardware/scripts/experience.ts";

export function draw(seed:number){
 let k=seed>>>0;
 const next=()=>{k=(Math.imul(k,1664525)+1013904223)>>>0;return k/2**32};
 const pick=<T>(xs:T[])=>xs[Math.floor(next()*xs.length)];
 const batch=()=>pick([17,36,53,87,143]);
 const scenarios=[
   pick(["木管乐器簧片柜","摄影镜头防潮间","实验室光学镜片柜"]),
   pick(["手工茶叶仓","精密天平罩","打样纸调湿间"]),
   pick(["书画装裱车间","壁画颜料储藏室","机械表零件库"])
 ];
 const env=(i:number,n:number,s:string,w:number,h:number,layers:number,out:string)=>({
   id:"E"+(i+1),family:"environment",title:scenarios[i],
   text:"为"+scenarios[i]+"做空气温湿度采集板，"+n+"个板载测点，传感器 "+s+"-DIS，主控 STM32F030F4P6，共用一条 I2C1，"+out+"，Type-C 5V 供电，"+layers+"层板，板框 "+w+"x"+h+" mm，无安装孔，首批"+batch()+"块，单板元件预算120元。生成原理图。",
   n,s,w,h,layers,out
 });
 const passives=[
   [pick(["舞台推子电压采集前端","电子鼓踏板电位器采集板","光学位置反馈读出板"]),"RC 低通滤波",pick([2,3,4]),pick([2,4])],
   [pick(["工业面板旋钮采样衰减板","桌面信号源输出衰减板","遥测电压分档板"]),"电阻分压",pick([2,3,4]),pick([4,6])],
   [pick(["密室道具状态灯板","棋钟得分指示灯板","模型车库信号灯板"]),"LED 限流指示",pick([3,4,5]),pick([6,8])],
   [pick(["钢琴踏板触点接口板","桌游裁判按键接口板","档案抽屉干接点接口板"]),"干接点上拉去抖",pick([2,3,4]),pick([4,6,8])]
 ] as const;
 return [
   env(0,2,"SHT31",pick([56,57,58]),pick([34,35]),2,"串口输出和灯光提示"),
   env(1,2,"SHT31",pick([93,94,95]),pick([59,63,65]),pick([4,6]),"串口输出"),
   env(2,1,pick(["SHT30","SHT35"]),pick([61,69,77]),pick([39,45,51]),2,"灯光提示"),
   ...passives.map(([title,kind,count,layers],i)=>({id:"P"+(i+1),family:"passive",title,kind,count,layers,
     text:"做一块"+title+"，"+count+"路"+kind+"，外接 3.3V 逻辑，"+layers+"层板，无安装孔。每路独立，2.54mm 排针接口，"+[
       "各路串联 10kΩ，再用 100nF 对地，目标截止频率约 159Hz。",
       "每路上臂 10kΩ，下臂 4.7kΩ，外接高阻输入，满量程输入 3.3V。",
       "每路串 1kΩ 和一颗红色 LED 到地，要求独立点亮。",
       "每路用 10kΩ 上拉到 3.3V，100nF 对地，外部按钮按下接地。"][i]+"只做接口小板，不需要主控，直接画原理图。"})),
   {id:"X1",family:"mixed",title:"动态采集与记录",text:pick([
     "给舞台吊景做一个独立的倾斜记录器，5V 供电，加速度计测倾斜，RTC 时间戳，写入 microSD，OLED 显示角度，按键标零，异常用蜂鸣器提示，禁止无线。先给模块原理图。",
     "做一个攀岩训练握力记录器，压力传感器采样、RTC 计时、OLED 显示并记录到 TF 卡，振动马达提醒，不能有蜂鸣器。5V 输入，画模块原理图。"])},
   {id:"X2",family:"mixed",title:"机电联动",text:pick([
     "做一台光学分拣台，12V 供电，读条码后用舵机分流，霍尔检测到位，按钮暂停，串口输出记录，禁止无线，直接画逻辑图。",
     "做一台戏服旋转架，RFID 选衣、电机转动、霍尔回零，按键急停，OLED 显示编号，12V 供电，不用蓝牙，先生成模块原理图。"])},
   {id:"N1",family:"conflict",title:"总线冲突",text:"做空气温湿度板，一条 I2C1 直连 "+pick([3,4,5])+" 个测点，全部为 SHT31-DIS，必须使用互不相同的静态地址，禁止切换器。5V 供电，直接出图。"}
 ];
}
if(import.meta.main){
 const action=process.argv[2];
 if(action==="sample"){
   const seed=Number(process.argv[3]||randomInt(2**32));
   mkdirSync("runs/challenge",{recursive:true});
   const folder=mkdtempSync("runs/challenge/run-");
   const items=draw(seed);
   writeFileSync(join(folder,"tasks.json"),JSON.stringify({seed,policy,items},null,2));
   console.log(folder,seed);
   for(const t of items)console.log(t.id,t.text);
 }else{
   const folder=process.argv[3];
   if(!/^runs[\\/]challenge[\\/]run-[\d\w-]+$/.test(folder)||!["intake","build"].includes(action))throw Error("sample | intake | build");
   const tasks=JSON.parse(readFileSync(join(folder,"tasks.json"),"utf8")).items as ReturnType<typeof draw>;
   for(const t of tasks){
     if(process.argv[4]&&!process.argv[4].split(",").includes(t.id))continue;
     const data=join(folder,t.id+".json");
     const out:Record<string,unknown>={id:t.id};
     const task=digestOf(["challenge",t.family,t.text]);
     try{
       if(action==="intake"){
         const prior=emptyState(t.id);
         const {extraction,...metrics}=await discuss(t.text,prior,{model:process.env.WISHBOARD_CODEX_MODEL||"gpt-6.3-astra",
           effort:process.env.WISHBOARD_CODEX_EFFORT||"medium"},[]);
         const run={...analyze(prior,t.text,extraction),unlocked:[],metrics};
         Object.assign(out,{run,extraction});
         const mismatch=run.brief.questions.find(q=>q.includes("解析结果不一致"));
         if(mismatch)noteFailure("intake",mismatch,task,policy.digest);
         else if(run.brief.status==="ready_for_review")journal.retested(task,policy.digest,["response","quantity","connection"]);
         console.log(t.id,run.brief.status,run.brief.plan?.modules.map(m=>m.key).join(",")||run.brief.conflicts.join(",")||run.brief.questions.join(",")||"board");
       }else{
         const raw=JSON.parse(readFileSync(data,"utf8"));
         if(!raw.run)throw Error("没有可复核的答复");
         const run={...analyze(emptyState(t.id),t.text,raw.extraction),unlocked:[],metrics:raw.run.metrics};
         out.replay=run.brief;
         if(run.brief.status==="ready_for_review"&&!run.brief.questions.length)
           journal.retested(task,policy.digest,["quantity"]);
         if(run.brief.status==="blocked"||t.family==="conflict"){
           Object.assign(out,{blocked:run.brief.status==="blocked",conflicts:run.brief.conflicts,issues:run.brief.questions});
           if(t.family!=="conflict"||run.brief.status!=="blocked"||!run.brief.conflicts.some(c=>/地址/.test(c))){
             const error=Error(t.family==="conflict"?"未按静态地址冲突阻止出图":"无冲突题被错误拦截");
             noteFailure("intake",error,task,policy.digest);
             throw error;
           }
           journal.retested(task,policy.digest,["address"]);
         }else if(t.family==="environment"&&"s" in t){
           const options=select(run,stock).options;
           const choice=options.find(o=>o.usb==="C7507408"&&o.mcu==="C32908");
           if(!choice||run.state.fields.points!==t.n||run.state.fields.boardMm!==t.w+"x"+t.h||run.state.fields.layers!==t.layers||
             choice.sensor!==({SHT30:"C77361",SHT31:"C80862",SHT35:"C90161"} as Record<string,string>)[t.s])throw Error("选型或约束不匹配");
           const {dir,info}=buildSchematic(choice,true,run.state,stage=>{if(stage)console.log(t.id,stage)});
           const design=JSON.parse(readFileSync(join(dir,"design.json"),"utf8"));
           const stress=[0,25,50,100,200].map(pf=>simulate(design,design,pf).report);
           Object.assign(out,{dir,info,stress});
         }else if(t.family==="passive"&&"count" in t){
           const {dir,info}=buildModuleSheet(run,undefined,stage=>{if(stage)console.log(t.id,stage)});
           const actual=info.channelBoard?.simulation.spec;
           if(!actual||actual.count!==t.count||actual.layers!==t.layers)throw Error("未生成符合题目的独立通道板");
           Object.assign(out,{dir,info});
         }else if(t.family==="mixed"){
           if(run.brief.status!=="ready_for_review"||!run.brief.advice?.schematicReady)throw Error("待澄清，设计未满足绘图条件");
           const {dir,info,project,nets}=buildModuleSheet(run);
           const native=inspectSchematic(project);
           const design=JSON.parse(readFileSync(join(dir,"design.json"),"utf8"));
           const comparison=compareNative(readFileSync(join(dir,"native.net"),"utf8"),native.refs,nets,design.parts.map((p:{id:string})=>p.id));
           Object.assign(out,{dir,info,comparison,erc:native.passed,errors:native.problems});
         }else continue;
         console.log(t.id,out.dir||out.blocked);
       }
     }catch(e){
       if(action==="intake")noteFailure("intake",e,task,policy.digest);
       out.error=e instanceof Error?e.message:String(e);console.log(t.id,out.error);process.exitCode=1;
     }
     writeFileSync(action==="intake"?data:join(folder,t.id+"-build.json"),JSON.stringify(out,null,2));
   }
 }
}
