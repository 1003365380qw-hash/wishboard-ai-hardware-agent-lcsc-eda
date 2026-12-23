import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function binary() {
  if (process.env.LCEDA_PRO_CLI) return process.env.LCEDA_PRO_CLI;
  const config = new URL("../.local/eda.json", import.meta.url);
  return existsSync(config) ? JSON.parse(readFileSync(config, "utf8")).executable : "lceda-pro";
}

export function call(...args: string[]) {
  const r = spawnSync(binary(), args, {
    encoding: "utf8", windowsHide: true, timeout: 95000, maxBuffer: 24 * 1024 * 1024
  });
  if (r.error) throw r.error;
  let data;
  try { data = JSON.parse(r.stdout.trim()); }
  catch { throw new Error(r.stderr || "嘉立创 CLI 没有返回 JSON，请确认已启动客户端。"); }
  if (r.status !== 0 || data.ok !== true) throw new Error(data.error?.message || r.stderr || "CLI 调用失败");
  return data.value;
}

export function doctor() {
  const status = call("doctor");
  // 客户端空闲时 resultChannel 可为 null。实际响应由每次独立会话的 invoke 校验。
  return { ok: status.connected === true && status.versionMatch === true && status.resultChannel !== false,
    version: status.bridgeVersion, mode: call("mode", "query").mode, connected: status.connected,
    versionMatch: status.versionMatch, resultChannel: status.resultChannel };
}

const clean = (path: string) => realpathSync(path).replaceAll("\\", "/");

export function inspectSchematic(root:string,sheet="sch/Schematic1/P1.esch2") {
  const path=clean(join(root,"WishBoard-M4.eprj3"));
  const format=call("format","validate","--file",clean(join(root,sheet)));
  if(!format.ok)throw Error("格式校验失败 "+JSON.stringify(format.problems.slice(0,2)));
  const status=call("doctor");
  if(!status.connected||!status.versionMatch)throw Error("请启动嘉立创 EDA 并确认 CLI 版本匹配。");
  const session=call("open","--path",path,"--headless","true");
  if(!session?.headless||!session.sessionId||session.path?.replaceAll("\\","/")!==path)
    throw Error("未获得目标工程的独立隐藏会话");
  const id=String(session.sessionId);
  try{
    const script=fileURLToPath(new URL("./schematic/inspect.js",import.meta.url));
    const {png,pdf,passed,problems,refs,netlist}=call("invoke","--session",id,"--code-file",clean(script),
      "--timeout","85000","--args",JSON.stringify({path}));
    const result={version:status.bridgeVersion,format:format.summary,passed,problems,refs};
    writeFileSync(join(root,"..","native.net"),netlist);
    if(!png?.startsWith("iVBORw0KGgo"))throw Error("客户端未导出单页原理图 PNG。");
    writeFileSync(join(root,"..","native.png"),Buffer.from(png,"base64"));
    if(pdf?.startsWith("JVBERi0"))writeFileSync(join(root,"..","native.pdf"),Buffer.from(pdf,"base64"));
    writeFileSync(join(root,"..","native.json"),JSON.stringify(result,null,2));
    return result;
  }finally{
    const closed=call("session","close","--session",id,"--destroy","true");
    if(closed.status!=="closed")throw Error("验证会话未正常关闭");
  }
}

// 只操作本程序新建的隔离工程。先验证嵌套的 value.ok，再开会话。
export function inspectBoard(root: string, reportDir: string,exportGerber=false,engineering=false,sheet=engineering?"01_ENVIRONMENT":"P1") {
  const eda = doctor();
  if (!eda.ok) throw new Error("EDA 桥接服务不可用或版本不一致");
  const format = ["sch/Schematic1/"+sheet+".esch2", "pcb/PCB1.epcb2"].map(file => {
    const result = call("format", "validate", "--file", clean(join(root, file)));
    if (!result.ok) throw new Error(file + ": " + JSON.stringify(result.problems.slice(0, 5)));
    return {file, ...result.summary};
  });
  const name=engineering?"WishBoard-M4":"WishBoard-M1";
  const path = clean(join(root, name+".eprj3"));
  const session = call("open", "--path", path, "--headless", "true");
  if (!session?.headless || !session.sessionId || session.path?.replaceAll("\\","/") !== path)
    throw new Error("未获得目标工程的独立隐藏会话");
  const id = String(session.sessionId);
  let result;
  try {
    const code = fileURLToPath(new URL("./read-board.js", import.meta.url));
    result = call("invoke", "--session", id, "--code-file", clean(code),
      "--timeout", "85000", "--args", JSON.stringify({path,exportGerber,name}));
  } finally {
    const closed = call("session", "close", "--session", id, "--destroy", "true");
    if (closed.status !== "closed") throw new Error("测试会话未关闭: " + id);
  }
  const {png,gerber, ...checks} = result;
  if(gerber&&exportGerber)writeFileSync(join(reportDir,"Gerber.zip"),Buffer.from(gerber,"base64"));
  if (png) writeFileSync(join(reportDir,"pcb.png"), Buffer.from(png,"base64"));
  return { eda, format, ...checks, closed: true };
}
