import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { latest, submitConfigured, type Run } from "./store.ts";
import { renderBrief } from "./brief.ts";
import { isField, type Field } from "./types.ts";
import { partsCommand } from "../parts/command.ts";

const usage = [
  "愿板 · 硬件需求分析",
  '  node src/cli.ts wish --project drybox "我想给干燥盒加温湿度监测，单板器件不超过50元"',
  '  node src/cli.ts wish --project drybox "首批100片，双层，Type-C 5V供电"',
  "  node src/cli.ts wish --project drybox --show",
  "  不传文字时进入对话模式，输入 /exit 结束。未指定项目名时自动新建。",
  "  --start  启动引导，可输入旧项目名继续，按回车默认离线新建。",
  "  --ai     使用已配置的模型分析（兼容 --codex），会发送本次描述及已有需求字段和锁定项",
  "  --json   输出机器可读记录（单次输入）。--unlock boardMm 仅解锁指定字段。",
  "  --show   读取最近一次成功存档。默认离线，不执行 EDA 操作。",
  "  输入 /parts 离线估算，/parts-live 刷新公开页，/parts-lcsc 查询商城账户价，/demo 查看双测点示例。",
  "  输入 /review 按提示导入采购复核表，/demo-lcsc 和 /demo-review 用于双测点示例。",
].join("\n");

function display(run:Run,dir:string|null,json:boolean) {
  const ok=run.brief.status!=="blocked";
  if(json) console.log(JSON.stringify({ok,dir,...run},null,2));
  else {
    console.log(renderBrief(run.brief));
    if(dir) console.log("\n需求单　"+join(dir,"brief.md"));
  }
  return ok ? 0 : 2;
}

export async function wishCommand(args:string[]) {
  if(args.length===1 && args[0]==="--start") return dialogue("",false,true);
  let project="", text="", codex=false, json=false, show=false;
  const unlock:Field[]=[];
  while(args.length) {
    const arg=args.shift()!;
    if(arg==="--help" || arg==="-h") {console.log(usage); return 0;}
    if(arg==="--project") {
      const id=args.shift();
      if(!id || project) throw Error("请提供唯一的项目名");
      project=id;
    } else if(arg==="--unlock") {
      const key=args.shift();
      if(!isField(key)) throw Error("请输入有效的解锁字段名，例如 boardMm");
      unlock.push(key);
    } else if(arg==="--codex"||arg==="--ai") codex=true;
    else if(arg==="--json") json=true;
    else if(arg==="--show") show=true;
    else if(arg.startsWith("-") || text) throw Error("未知选项或多段输入，请用一对引号包住需求。见 wish --help");
    else text=arg;
  }
  if(show) {
    if(!project || text || unlock.length || codex) throw Error("--show 只与 --project、--json 一起使用");
    const prior=latest(project);
    if(!prior) throw Error("此项目尚无存档");
    return display(prior.run,prior.dir,json);
  }
  if(!project) project="wish-"+randomUUID().slice(0,8);
  if (text) {
    if(codex && !json) console.error("正在使用配置的模型 分析本次需求，可能需要几分钟。");
    const {run,dir}=await submitConfigured(project,text,codex?"codex":"local",unlock);
    return display(run,dir,json);
  }
  if(json || unlock.length || !process.stdin.isTTY) throw Error("请用引号提供一段需求文字。见 wish --help");
  return dialogue(project,codex,false);
}

async function dialogue(project:string,codex:boolean,start:boolean) {
  const io=createInterface({input:process.stdin,output:process.stdout});
  const lines=io[Symbol.asyncIterator]();
  const ask=async (prompt:string)=>{
    process.stdout.write("\n"+prompt+"\n> ");
    const next=await lines.next();
    return next.done ? "/exit" : next.value.trim();
  };
  try {
    if(start) {
      console.log("愿板 WishBoard · 把你的硬件想法说出来");
      while(true) {
        project=await ask("输入项目名继续或新建，直接按回车可自动取名。输入 /exit 退出。");
        if(project==="/exit") return 0;
        if(!project) project="wish-"+randomUUID().slice(0,8);
        try { latest(project); break; }
        catch(e) {console.error((e as Error).message);}
      }
      const mode=await ask("直接按回车使用本地规则。输入 2 使用配置的模型，会发送每轮描述、已有需求字段和锁定项，可能消耗账户额度。");
      if(mode==="/exit") return 0;
      codex=mode==="2";
    }
    const prior=latest(project);
    if(prior) display(prior.run,prior.dir,false);
    console.log("\n愿板 · "+project+"　"+(codex?"模型分析":"本地分析")+"　输入 /exit 结束，/show 查看上次需求");
    console.log("/parts 离线估算　/parts-live 刷新展示价　/parts-lcsc 授权查价　/review 导入复核表");
    console.log("双测点示例　/demo 离线估算　/demo-lcsc 授权查价　/demo-review 导入复核表");
    if(!prior) console.log("例如　我想给干燥盒加温湿度监测，不改外壳，单板元件预算 50 元。");
    while(true) {
      const line=await ask("你想做什么，或者要改哪里？");
      if(line==="/exit") break;
      if(!line) continue;
      try {
        if(line==="/show") {
          const saved=latest(project);
          if(saved) display(saved.run,saved.dir,false);
          else console.log("暂无存档");
        } else if(line==="/review" || line==="/demo-review") {
          const raw=await ask("粘贴已填写的 review.csv 文件路径，直接按回车取消。只在本机读取。");
          if(raw==="/exit") break;
          if(!raw) continue;
          const path=raw.replace(/^"(.+)"$/,"$1");
          if(!/\.csv$/i.test(path)) throw Error("请选择 UTF-8 CSV 采购复核表");
          const args=line==="/demo-review"?["--example","dual"]:["--project",project];
          await partsCommand([...args,"--review",path]);
        } else if(["/parts","/parts-live","/parts-lcsc","/demo","/demo-lcsc"].includes(line)) {
          const source=line.endsWith("-lcsc")?["--lcsc"]:line==="/parts-live"?["--refresh"]:[];
          await partsCommand([...(line.startsWith("/demo")?["--example","dual"]:["--project",project]),...source]);
        } else if(line.startsWith("/")) {
          console.log("可用命令　/show　/parts　/parts-live　/parts-lcsc　/review　/demo　/demo-lcsc　/demo-review　/exit");
        } else {
          if(codex) console.log("正在使用配置的模型 分析本次需求，可能需要几分钟。");
          const {run,dir}=await submitConfigured(project,line,codex?"codex":"local",[]);
          display(run,dir,false);
          if(run.brief.status==="ready_for_review") console.log("输入 /parts 查看器件方案和采购估算。");
        }
      } catch(e) {console.error((e as Error).message);}
    }
    console.log("下次输入项目名 "+project+" 可继续。");
  } finally {io.close();}
  return 0;
}
