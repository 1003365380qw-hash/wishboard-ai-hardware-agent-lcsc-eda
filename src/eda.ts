import { spawnSync } from "node:child_process";
import { readFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function binary() {
  if (process.env.LCEDA_PRO_CLI) return process.env.LCEDA_PRO_CLI;
  const config = new URL("../.local/eda.json", import.meta.url);
  return existsSync(config) ? JSON.parse(readFileSync(config, "utf8")).executable : "lceda-pro";
}

function call(...args: string[]) {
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
  return { ok: status.connected === true && status.versionMatch === true && status.resultChannel === true,
    version: status.bridgeVersion, mode: call("mode", "query").mode, connected: status.connected,
    versionMatch: status.versionMatch, resultChannel: status.resultChannel };
}

const clean = (path: string) => realpathSync(path).replaceAll("\\", "/");

// 只操作本程序新建的 M1 隔离副本。先验证嵌套的 value.ok，再开会话。
export function inspectBoard(root: string, reportDir: string) {
  const eda = doctor();
  if (!eda.ok) throw new Error("EDA 桥接服务不可用或版本不一致");
  const format = ["sch/Schematic1/P1.esch2", "pcb/PCB1.epcb2"].map(file => {
    const result = call("format", "validate", "--file", clean(join(root, file)));
    if (!result.ok) throw new Error(file + ": " + JSON.stringify(result.problems.slice(0, 5)));
    return {file, ...result.summary};
  });
  const path = clean(join(root, "WishBoard-M1.eprj3"));
  const session = call("open", "--path", path, "--headless", "true");
  if (!session?.headless || !session.sessionId || session.path?.replaceAll("\\","/") !== path)
    throw new Error("未获得目标工程的独立隐藏会话");
  const id = String(session.sessionId);
  let result;
  try {
    const code = fileURLToPath(new URL("./read-board.js", import.meta.url));
    result = call("invoke", "--session", id, "--code-file", clean(code),
      "--timeout", "85000", "--args", JSON.stringify({path}));
  } finally {
    const closed = call("session", "close", "--session", id, "--destroy", "true");
    if (closed.status !== "closed") throw new Error("测试会话未关闭: " + id);
  }
  const {png, ...checks} = result;
  if (png) writeFileSync(join(reportDir,"pcb.png"), Buffer.from(png,"base64"));
  return { eda, format, ...checks, closed: true };
}
