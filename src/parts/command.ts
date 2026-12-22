import {readFileSync} from "node:fs";
import {join} from "node:path";
import {analyze, emptyState} from "../wish/analyze.ts";
import {latest,readRevision, type Run} from "../wish/store.ts";
import {attachDeltas} from "./delta.ts";
import {refresh, type Catalog} from "./catalog.ts";
import {defaults, select, type Settings} from "./select.ts";
import {validateQuote} from "./quote.ts";
import {lcscQuote} from "./lcsc.ts";
import {queryLcsc} from "./lcsc-client.ts";
import {readReview} from "./review.ts";
import {summary, writeReport} from "./export.ts";
import cached from "./snapshot.json" with {type:"json"};

const usage=[
  "愿板 · 选型和成本核算",
  "  node src/cli.ts parts --project drybox",
  "  node src/cli.ts parts --example single|dual|auto|archive|atelier",
  "  --strategy cost|accuracy|memory  成本、湿度精度或程序存储优先，默认成本",
  "  --spare 2  额外备料百分比，默认 0，取 0 至 100 整数",
  "  --refresh  只请求本次候选所用的立创商品页，未取到的价格和库存留空",
  "  --lcsc  用 Codex 已授权的立创商城 MCP 查询数量报价和库存状态，仅发送候选料号",
  "  --review review.csv  读取复核表，单价仅用于表中确切采购量，未填的库存待核",
  "  --quote 文件.json  导入人民币数量阶梯，--strict 忽略所有公开展示价",
  "  --json  向标准输出写入选型报告。报告目录保存在 runs/parts/ 下。",
].join("\n");

export function example(name:string,revision?:number):Run {
  if(name==="archive"||name==="atelier"){
    if(revision!==undefined&&revision!==1)throw Error("无效的示例版本");
    return JSON.parse(readFileSync(new URL("../../examples/engineering/"+name+".json",import.meta.url),"utf8"));
  }
  const last=name==="dual"?3:name==="single"?2:name==="auto"?1:0;
  if(!last) throw Error("示例名称须为 single、dual、auto、archive 或 atelier");
  const version=revision??last;
  if(!Number.isInteger(version) || version<1 || version>last) throw Error("无效的示例版本");
  if(name==="auto") {
    const r=analyze(emptyState("自动选型示例"),"做一块干燥盒温湿度监测板，1个测点，I2C1，串口输出，Type-C 5V供电，双层，60×35 mm，无安装孔，首批10片，每板元件预算55元。");
    return {...r,unlocked:[]};
  }
  const file="drybox-ai-"+version+".json";
  return JSON.parse(readFileSync(new URL("../../docs/m2/"+file,import.meta.url),"utf8"));
}

export async function partsCommand(args:string[]) {
  if(args.includes("--help") || args.includes("-h")) {console.log(usage);return 0;}
  const cfg:Settings={...defaults};
  let project="", demo="", quoteFile="", reviewFile="", live=false, agent=false, json=false;
  const used=new Set<string>();
  while(args.length) {
    const option=args.shift()!;
    if(used.has(option)) throw Error("选项重复 "+option);
    used.add(option);
    if(option==="--json") {json=true;continue;}
    if(option==="--refresh") {live=true;continue;}
    if(option==="--lcsc") {agent=true;continue;}
    if(option==="--strict") {cfg.strict=true;continue;}
    const value=args.shift();
    if(!value || value.startsWith("--")) throw Error("请提供选项值。见 parts --help");
    if(option==="--project") project=value;
    else if(option==="--example") demo=value;
    else if(option==="--quote") quoteFile=value;
    else if(option==="--review") reviewFile=value;
    else if(option==="--spare" && /^\d{1,3}$/.test(value)) cfg.sparePct=Number(value);
    else if(option==="--strategy" && (value==="cost"||value==="accuracy"||value==="memory"))
      cfg.strategy=value;
    else throw Error("选项或取值不支持。见 parts --help");
  }
  if(Boolean(project)===Boolean(demo)) throw Error("请指定 --project 项目名或 --example 示例名");
  if((agent || reviewFile) && [agent,reviewFile,live,quoteFile].filter(Boolean).length>1)
    throw Error("--lcsc、--review 需单独使用，不能与其他报价来源混用");
  const run=demo?example(demo):latest(project)?.run;
  if(!run) throw Error("项目尚无需求存档，请先运行 wish");
  const {dir,report,quote}=await runParts(run,cfg,{
    demo, live, agent, log:json?undefined:console.log,
    quote:quoteFile?JSON.parse(readFileSync(quoteFile,"utf8").replace(/^\uFEFF/,"")):undefined,
    review:reviewFile?readFileSync(reviewFile,"utf8"):undefined,
  });
  const review=report.options[0].issues.length>0;
  if(json) console.log(JSON.stringify({ok:!review,dir,report},null,2));
  else {
    console.log(summary(report));
    console.log("\n选型报告　"+join(dir,"report.html")+"\n首项物料　"+join(dir,"bom.csv"));
    console.log("采购复核　"+join(dir,"review.csv"));
    if(quote) console.log("本次报价　"+join(dir,"quote-used.json"));
  }
  return review?2:0;
}

// CLI 和工作台都传入已选择的需求版本，复核表和报价只传内容。
type Inputs={
  demo?:string, live?:boolean, agent?:boolean, log?:(message:string)=>void,
  quote?:unknown, review?:string,baseline?:Run,
};
export async function runParts(run:Run,settings:Settings,inputs:Inputs) {
  const {demo,live,agent,log}=inputs;
  const cfg={...settings};
  if(inputs.quote!==undefined) cfg.quote=validateQuote(inputs.quote,cached);
  if(cfg.quote && cfg.strict) cfg.quote={...cfg.quote,strict:true};
  if(inputs.review!==undefined) cfg.quote=readReview(inputs.review,cached);
  let catalog:Catalog=cached;
  let report=select(run,catalog,cfg);
  const {project,revision}=run.state;
  const prior=revision<=1?undefined:demo?example(demo,revision-1):inputs.baseline??readRevision(project,revision-1)?.run;
  let baseline;
  if(prior && prior.brief.status==="ready_for_review" && (prior.state.fields.batch??1)===report.batch) {
    try { baseline=select(prior,catalog,cfg); }
    catch { /* 旧版可能使用本阶段不支持的电路，不影响当前清单。 */ }
  }
  if(live || agent) {
    const codes=new Set([...report.options,...(baseline?.options??[])].flatMap(o=>o.rows.map(r=>r.part.code)));
    const messages:string[]=[];
    if(agent) {
      log?.("向立创商城 Agent 查询 "+codes.size+" 个料号，仅提交 C 编号。");
      const result=lcscQuote([...codes],await queryLcsc([...codes]),cached);
      cfg.quote=result.quote;
      messages.push("立创商城 Agent · "+result.queriedAt+" · 匹配 "+Object.keys(result.quote.items).length+
        "/"+codes.size+" 个候选料号。匹配商品不代表价格适用于本批。",...result.warnings);
    } else {
      log?.("读取 "+codes.size+" 个立创商城公开商品页。只发送商品页请求。");
      const fresh=await refresh([...codes],cached);
      catalog={...cached,...fresh.catalog};
      if(fresh.errors.length) messages.push("以下商品页刷新失败，旧价格和库存已停用，商品资料沿用快照。",...fresh.errors);
    }
    report=select(run,catalog,cfg);
    if(prior && baseline) baseline=select(prior,catalog,cfg);
    report.warnings.unshift(...messages);
  }
  if(baseline) attachDeltas(report,baseline);
  const dir=writeReport(report,baseline,cfg.quote);
  return {dir,report,quote:cfg.quote};
}
