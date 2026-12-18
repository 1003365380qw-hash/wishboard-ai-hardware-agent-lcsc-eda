import assert from "node:assert/strict";
import test from "node:test";
import { costLine, toMicros, yuan, type Offer } from "../src/parts/cost.ts";

const offer: Offer = {
  moq: 1, step: 1, stock: 200, reference: "0.0015",
  tiers: [{ min: 200, price: "0.001825" }, { min: 100, price: "0.002" }],
};

test("按备料后的实际采购量选阶梯，即使展示价更低也不覆盖阶梯价", () => {
  const original = structuredClone(offer);
  assert.deepEqual(costLine(offer, 2, 99, 1), {
    need: 198, buy: 200, spare: 2, stock: "enough", basis: "tier",
    unit: "0.001825", tierMin: 200, totalMicros: 365000,
  });
  assert.equal(costLine(offer, 2, 99, 0).tierMin, 100);
  assert.equal(costLine(offer, 2, 100, 1).stock, "short");
  assert.deepEqual(offer, original);
});

test("先满足起订量，再按步长取整，库存按采购量判断", () => {
  const line = costLine({ ...offer, moq: 97, step: 10, stock: 99 }, 3, 1, 5);
  assert.deepEqual(line, {
    need: 3, buy: 100, spare: 97, stock: "short", basis: "tier",
    unit: "0.002", tierMin: 100, totalMicros: 200000,
  });
  assert.equal(costLine({ ...offer, step: 5 }, 1, 100, 5).buy, 105);
  assert.equal(costLine({ ...offer, step: 5 }, 1, 100, 6).buy, 110);
});

test("区分展示价、缺价、未知库存和零库存", () => {
  assert.deepEqual(costLine({ ...offer, stock: null }, 1, 99, 0), {
    need: 99, buy: 99, spare: 0, stock: "unknown", basis: "reference",
    unit: "0.0015", tierMin: null, totalMicros: 148500,
  });
  assert.deepEqual(costLine({ ...offer, stock: 0, reference: null }, 1, 1, 0), {
    need: 1, buy: 1, spare: 0, stock: "short", basis: "missing",
    unit: null, tierMin: null, totalMicros: null,
  });
});

test("单价与分摊均保持微元精度，到显示环节才四舍五入", () => {
  assert.equal(toMicros("0.000001"), 1);
  assert.equal(toMicros("0.10"), 100000);
  assert.equal(toMicros("9007199254.740991"), Number.MAX_SAFE_INTEGER);
  assert.equal(yuan(Number.MAX_SAFE_INTEGER, 1, 6), "9007199254.740991");
  assert.equal(yuan(365000), "0.37");
  assert.equal(yuan(365000, 200, 5), "0.00183");
  assert.equal(yuan(1, 3, 6), "0.000000");
  assert.equal(yuan(2, 3, 6), "0.000001");
  assert.equal(yuan(-195000), "-0.20");
  assert.equal(yuan(-1), "0.00");
  assert.equal(yuan(-1500000, 1, 0), "-2");
});

test("拒绝无效价格、重复或无效阶梯，不因该档未选中而漏检", () => {
  for (const price of ["", "0", "0.00", "-1", "1e-4", "0.0000001", "2.", "￥1", "9007199254.740992"])
    assert.throws(() => toMicros(price));
  assert.throws(() => costLine({ ...offer, tiers: [...offer.tiers, offer.tiers[0]] }, 1, 1, 0), /重复/);
  assert.throws(() => costLine({ ...offer, tiers: [{ min: 0, price: "1" }] }, 1, 1, 0));
  assert.throws(() => costLine({ ...offer, tiers: [{ min: 50, price: "0" }] }, 1, 1, 0));
  assert.throws(() => costLine({ ...offer, reference: "0" }, 1, 200, 0));
});

test("拒绝非整数、负库存、无效步长及数量或金额溢出", () => {
  for (const v of [-1, 1.2, NaN, Infinity, 2 ** 53]) {
    assert.throws(() => costLine({ ...offer, stock: v }, 1, 5, 0));
    assert.throws(() => costLine(offer, 1, 5, v));
    assert.throws(() => yuan(1, v));
    assert.throws(() => yuan(1, 1, v));
  }
  assert.throws(() => yuan(1, 1, 7));
  assert.throws(() => yuan(1, 0));
  assert.throws(() => costLine({ ...offer, moq: 0 }, 1, 1, 0));
  assert.throws(() => costLine({ ...offer, step: 0 }, 1, 1, 0));
  assert.throws(() => costLine(offer, 0, 1, 0));
  assert.throws(() => costLine(offer, 1, 0, 0));
  assert.throws(() => costLine(offer, 2, Number.MAX_SAFE_INTEGER, 0), /需求量/);
  assert.throws(() => costLine(offer, 1, Number.MAX_SAFE_INTEGER, 1), /采购量/);
  assert.throws(() => costLine(offer, 1, Number.MAX_SAFE_INTEGER, 0), /小计/);
});
