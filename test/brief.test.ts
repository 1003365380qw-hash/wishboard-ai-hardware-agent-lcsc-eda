import assert from "node:assert/strict";
import test from "node:test";
import { planAddresses } from "../src/address.ts";
import { renderBrief } from "../src/wish/brief.ts";
import type { Brief } from "../src/wish/types.ts";

const draft: Brief = {
  project: "干燥盒", revision: 1, engine: "local", status: "needs_input", text: "先做 100 片",
  fields: { batch: 100, holes: 0, layers: 2, boardMm: "60x35", budgetCny: 50, voltageV: 5 },
  locks: ["boardMm"], questions: ["需要几个测点？"], conflicts: [], suggestions: [],
  changes: [{ key: "batch", before: null, after: 100 }],
};

test("首版按固定顺序显示单位、零孔和锁定项，避免重复整份变更", () => {
  const s = renderBrief(draft);
  assert.match(s, /第 1 版 · 待补充 · 本地规则/);
  assert.match(s, /需要几个测点？/);
  assert.match(s, /5 V.*60 × 35 mm（已锁定）.*2 层.*0 个.*100 块.*50 元\/板/s);
  assert.doesNotMatch(s, /本次变更|^#/m);
});

const devices = [1, 2, 3].map(i => ({ id: "U" + i, bus: "I2C1", model: "SHT31-DIS" }));

test("复核版本展示新旧需求及地址规划，明确没有实测和核价", () => {
  const s = renderBrief({
    ...draft, engine: "codex", revision: 2, status: "ready_for_review", questions: [],
    fields: { ...draft.fields, points: 2 }, changes: [{ key: "points", before: 1, after: 2 }],
    addresses: planAddresses({ devices: devices.slice(0, 2) }),
  }, true);
  assert.match(s, /^# 愿板 · 干燥盒/);
  assert.match(s, /需求待复核 · Codex/);
  assert.match(s, /1 个 → 2 个/);
  assert.match(s, /U1 · I2C1 · 0x44 · ADDR 接低电平/);
  assert.match(s, /U2 · I2C1 · 0x45 · ADDR 接高电平/);
  assert.match(s, /尚未核价.*不能据此投产/);
  assert.doesNotMatch(s, /请补充/);
});

test("冲突只提示一次，区分未写入的拟议改动和原需求", () => {
  const addresses = planAddresses({ devices });
  const s = renderBrief({
    ...draft, status: "blocked", fields: { points: 2 }, addresses, questions: [],
    conflicts: [addresses.message], suggestions: addresses.suggestions,
    changes: [{ key: "points", before: 2, after: 3 }],
  });
  assert.equal(s.split(addresses.message).length, 2);
  assert.equal(s.split(addresses.suggestions[0]).length, 2);
  assert.match(s, /拟议改动（未写入）.*2 个 → 3 个.*原有需求（保持不变）.*2 个/s);
  assert.doesNotMatch(s, /ADDR 接/);
});

test("外部内容不能插入终端控制字符、Markdown 标题或活动图片", () => {
  const hostile = { ...draft, text: "\u001b[31m双层\u001b[0m\n# 注入\r\n`` ![x](https://example.com)" };
  const md = renderBrief(hostile, true);
  assert.doesNotMatch(md, /\u001b|^# 注入/m);
  assert.doesNotMatch(renderBrief(hostile), /\u001b|^# 注入/m);
  assert.ok(md.includes("本次输入　``` 双层 # 注入 `` ![x](https://example.com) ```"));
});
