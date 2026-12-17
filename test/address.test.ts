import assert from "node:assert/strict";
import test from "node:test";
import { planAddresses } from "../src/address.ts";
import single from "../examples/addresses/single.json" with { type: "json" };
import dual from "../examples/addresses/dual.json" with { type: "json" };
import conflict from "../examples/addresses/conflict.json" with { type: "json" };

test("单测点默认选择 0x44，ADDR 接低电平", () => {
  const plan = planAddresses(single);
  assert.ok(plan.ok);
  assert.deepEqual(plan.assignments, [{ ...single.devices[0], address: 68, addrPin: "LOW" }]);
});

test("双测点在任意输入顺序下保留原地址，新增器件使用 0x45", () => {
  for (const devices of [dual.devices, dual.devices.toReversed()]) {
    const plan = planAddresses({ devices });
    assert.ok(plan.ok);
    assert.deepEqual(plan.assignments.find(d => d.id === "U2"),
      { ...dual.devices[1], address: 69, addrPin: "HIGH" });
    assert.equal(plan.assignments.find(d => d.id === "U1")?.address, 68);
  }
});

test("第三个测点被拦截，不修改输入或交付部分结果", () => {
  const input = structuredClone(conflict);
  const plan = planAddresses(input);
  assert.equal(plan.code, "BUS_FULL");
  assert.equal(plan.ok, false);
  assert.match(plan.message, /U3.*I2C1.*0x44.*0x45/);
  assert.ok(plan.suggestions.length);
  assert.deepEqual(plan.assignments, []);
  assert.deepEqual(input, conflict);
});

test("不同总线可以复用同一地址", () => {
  const input = structuredClone(conflict);
  input.devices[2].bus = "I2C2";
  const plan = planAddresses(input);
  assert.ok(plan.ok);
  assert.deepEqual(plan.assignments.map(d => d.address), [68, 69, 68]);
});

test("固定地址冲突不能靠重分配解决", () => {
  const devices = dual.devices.map(d => ({ ...d, address: 69 }));
  assert.equal(planAddresses({ devices }).code, "ADDRESS_CONFLICT");
});

test("优先避开外部占用，冲突的固定地址直接拒绝", () => {
  const occupied = [{ bus: "I2C1", address: 68 }];
  assert.equal(planAddresses({ ...single, occupied }).assignments[0]?.address, 69);
  assert.equal(planAddresses({ ...dual, occupied }).code, "ADDRESS_CONFLICT");
});

test("错误格式、非法地址、重复位号和不支持的器件不会生成方案", () => {
  const first = single.devices[0];
  for (const input of [
    null, {}, { devices: [] }, { devices: [null] }, { devices: [first, first] },
    { ...single, occupied: null }, { ...single, occupied: [{ bus: "I2C1", address: 128 }] },
    ...[{ id: "" }, { bus: " I2C1" }, { model: "other" }, { address: "68" },
      { address: 70 }, { address: null }].map(patch => ({ devices: [{ ...first, ...patch }] })),
  ]) {
    assert.equal(planAddresses(input).code, "INVALID_INPUT");
  }
});
