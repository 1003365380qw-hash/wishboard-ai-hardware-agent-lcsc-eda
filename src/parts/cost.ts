export type Tier = { min: number; max?: number; price: string };
const stockStatuses = ["in_stock", "sufficient", "out_of_stock", "unknown"] as const;
export type StockStatus = typeof stockStatuses[number];
export type Offer = {
  moq: number;
  step: number;
  stepEstimated?: boolean;
  stock: number | null;
  stockStatus?: StockStatus;
  tiers: Tier[];
  reference: string | null;
};

type Line = {
  need: number;
  buy: number;
  spare: number;
  stock: "enough" | "short" | "unknown";
  basis: "tier" | "reference" | "missing";
  unit: string | null;
  tierMin: number | null;
  totalMicros: number | null;
};

function integer(value: number, field: string, min = 1): bigint {
  if (!Number.isSafeInteger(value) || value < min)
    throw new RangeError(field + "必须是至少为 " + min + " 的安全整数");
  return BigInt(value);
}

function safe(value: bigint, field: string): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(field + "超出安全整数范围");
  return Number(value);
}

// 以百万分之一元保存单价。金额计算只用整数，最后显示时再舍入。
export function toMicros(price: string): number {
  if (typeof price !== "string" || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,6})?$/.test(price))
    throw new RangeError("人民币单价须为正数，最多六位小数");
  const [whole, fraction = ""] = price.split(".");
  const micros = BigInt(whole + fraction.padEnd(6, "0"));
  if (!micros) throw new RangeError("缺价应标为待询价，不能填零元");
  return safe(micros, "单价");
}

export function yuan(micros: number, divisor = 1, places = 2): string {
  const amount = integer(micros, "金额", Number.MIN_SAFE_INTEGER);
  if (!Number.isInteger(places) || places < 0 || places > 6)
    throw new RangeError("金额显示精度须为 0 至 6 位");
  const scale = integer(divisor, "分摊数量") * 10n ** BigInt(6 - places);
  const rounded = ((amount < 0n ? -amount : amount) + scale / 2n) / scale;
  const digits = rounded.toString().padStart(places + 1, "0");
  const sign = amount < 0n && rounded !== 0n ? "-" : "";
  return sign + (places ? digits.slice(0, -places) + "." + digits.slice(-places) : digits);
}

// Acceptance tolerance for a displayed estimate compared with a confirmed
// amount. Amounts stay in integer micro-yuan so the boundary is deterministic.
// Up to and including 200 CNY allows 20 CNY absolute error. Above 200 CNY the
// allowed error is 10 percent of the confirmed amount.
export function estimateToleranceMicros(referenceMicros: number): number {
  if (!Number.isSafeInteger(referenceMicros) || referenceMicros < 0)
    throw new RangeError("参考金额必须是非负安全整数微元");
  const reference = BigInt(referenceMicros);
  const limit = reference <= 200_000_000n ? 20_000_000n : (reference + 9n) / 10n;
  return safe(limit, "估价容差");
}

export function withinEstimateTolerance(estimateMicros: number, referenceMicros: number): boolean {
  if (!Number.isSafeInteger(estimateMicros) || estimateMicros < 0)
    throw new RangeError("估算金额必须是非负安全整数微元");
  const difference = BigInt(estimateMicros) - BigInt(referenceMicros);
  const delta = difference < 0n ? -difference : difference;
  return delta <= BigInt(estimateToleranceMicros(referenceMicros));
}

function ceilDiv(n: bigint, d: bigint) {
  return (n + d - 1n) / d;
}

// 数量上下限均含端点。省略上限时延续至下一档之前，末档可以没有上限。
export function tierRanges(tiers: Tier[]): Tier[] {
  const ranges = tiers.map(tier => {
    if (!tier) throw new TypeError("无效的报价阶梯");
    integer(tier.min, "阶梯数量");
    if (tier.max !== undefined) integer(tier.max, "阶梯上限", tier.min);
    return { ...tier };
  }).sort((a, b) => a.min - b.min);
  for (let i = 1; i < ranges.length; i++) {
    const prev = ranges[i - 1], next = ranges[i];
    if (prev.min === next.min) throw new RangeError("阶梯数量重复");
    if (prev.max === undefined) prev.max = next.min - 1;
    else if (prev.max >= next.min) throw new RangeError("报价阶梯范围重叠");
  }
  return ranges;
}

export function costLine(offer: Offer, perBoard: number, batch: number, sparePct: number): Line {
  if (!offer || !Array.isArray(offer.tiers)) throw new TypeError("缺少有效的报价阶梯列表");
  const need = safe(integer(perBoard, "单板用量") * integer(batch, "板数"), "需求量");
  const target = ceilDiv(BigInt(need) * (100n + integer(sparePct, "备料百分比", 0)), 100n);
  const min = integer(offer.moq, "起订量");
  const step = integer(offer.step, "采购步长");
  const buy = safe(ceilDiv(target < min ? min : target, step) * step, "采购量");
  if (offer.stepEstimated !== undefined && typeof offer.stepEstimated !== "boolean")
    throw new TypeError("采购步长估算标记应为布尔值");
  if (offer.stock !== null) integer(offer.stock, "库存", 0);
  if (offer.stockStatus !== undefined) {
    if (!stockStatuses.includes(offer.stockStatus)) throw new TypeError("无效的库存状态");
    if (offer.stock !== (offer.stockStatus === "out_of_stock" ? 0 : null))
      throw new RangeError("库存状态与库存数量不符");
  }
  const stock = offer.stock === null ? "unknown" : offer.stock < buy ? "short" : "enough";

  // 校验所有报价。仅未到首档时可用显式提供的参考价，缺档或超出末档则待询价。
  const ranges = tierRanges(offer.tiers);
  const reference = offer.reference === null ? null : toMicros(offer.reference);
  const allowReference = !ranges.length || buy < ranges[0].min;
  let tierMin: number | null = null;
  let unit = allowReference ? offer.reference : null;
  let price = allowReference ? reference : null;
  for (const tier of ranges) {
    const micros = toMicros(tier.price);
    if (tier.min <= buy && (tier.max === undefined || buy <= tier.max)) {
      tierMin = tier.min;
      unit = tier.price;
      price = micros;
    }
  }
  return {
    need, buy, spare: buy - need, stock, unit, tierMin,
    basis: tierMin !== null ? "tier" : unit === null ? "missing" : "reference",
    totalMicros: price === null ? null : safe(BigInt(price) * BigInt(buy), "采购小计"),
  };
}
