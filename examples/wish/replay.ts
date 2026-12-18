// 通过和用户相同的 CLI 新建独立项目。此回放不调用模型或 EDA。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Run } from "../../src/wish/store.ts";

const cli = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const project = "drybox-" + randomUUID().slice(0, 8);
const root = join("runs", "wishes", project);
function round(n: number, text: string, status: Run["brief"]["status"]) {
  const r = spawnSync(process.execPath, [cli, "wish", "--json", "--project", project, text], {
    encoding: "utf8", windowsHide: true, timeout: 15000,
  });
  assert.ifError(r.error);
  assert.equal(r.status, status === "blocked" ? 2 : 0, r.stderr || r.stdout);
  const { state, brief }: Run = JSON.parse(r.stdout);
  assert.equal(brief.status, status);
  assert.equal(state.revision, Math.min(n, 3));
  assert.equal(state.fields.budgetCny, 50);
  assert.ok(state.locks.includes("enclosure"));
  console.log("\n" + n + "　" + text);
  console.log("   第 " + state.revision + " 版 · " + (brief.conflicts[0] ||
    (brief.questions.length ? "待补充 " + brief.questions.length + " 项" :
      state.fields.points + " 个测点 · " + brief.addresses?.assignments.map(a => "0x" + a.address.toString(16)).join(" / "))));
  return { state, brief };
}
function snapshot() {
  return readdirSync(root).sort().map(v => [v, ...readdirSync(join(root, v)).sort().map(f =>
    [f, readFileSync(join(root, v, f))])]);
}

const first = round(1, "我想给现有的 3D 打印耗材干燥盒加个温湿度监测功能，不改外壳，单板元器件成本控制在 50 元以内。", "needs_input");
assert.ok(first.brief.questions.some(q => q.includes("测点")));
const second = round(2, "60×35 mm，沒有安裝孔，雙層，Type-C 5V供電，首批100片，串口輸出，1 顆 SHT31-DIS，I2C1，鎖定板框。", "ready_for_review");
assert.equal(second.state.fields.points, 1);
assert.equal(second.state.fields.boardMm, "60x35");
assert.ok(second.state.locks.includes("boardMm"));
const third = round(3, "再增加一個測點，共用原來的總線，保留接口和指示燈位置。", "ready_for_review");
assert.deepEqual(third.brief.addresses?.assignments.map(a => a.address), [68, 69]);
assert.ok(["connector", "indicator"].every(key => third.state.locks.some(lock => lock === key)));
const files = snapshot();
const fourth = round(4, "第三個測點也接在 I2C1。", "blocked");
assert.equal(fourth.brief.addresses?.code, "BUS_FULL");
assert.deepEqual(snapshot(), files);
const fifth = round(5, "把板框改成 70×40 毫米，預算改成 60 元。", "blocked");
assert.ok(fifth.brief.conflicts.some(c => c.includes("板框尺寸已锁定")));
assert.deepEqual(fifth.state, third.state);
assert.deepEqual(snapshot(), files);
console.log("\n五轮通过，两次冲突前后的全部存档内容一致。");
console.log("打开需求单　" + join(root, "000003", "brief.md"));
