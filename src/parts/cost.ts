export type Tier = { min: number; price: string };
export type Offer = {
  moq: number;
  step: number;
  stock: number | null;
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

function ceilDiv(n: bigint, d: bigint) {
  return (n + d - 1n) / d;
}

export function costLine(offer: Offer, perBoard: number, batch: number, sparePct: number): Line {
  if (!offer || !Array.isArray(offer.tiers)) throw new TypeError("缺少有效的报价阶梯列表");
  const need = safe(integer(perBoard, "单板用量") * integer(batch, "板数"), "需求量");
  const target = ceilDiv(BigInt(need) * (100n + integer(sparePct, "备料百分比", 0)), 100n);
  const min = integer(offer.moq, "起订量");
  const step = integer(offer.step, "采购步长");
  const buy = safe(ceilDiv(target < min ? min : target, step) * step, "采购量");
  if (offer.stock !== null) integer(offer.stock, "库存", 0);
  const stock = offer.stock === null ? "unknown" : offer.stock < buy ? "short" : "enough";

  // 校验所有报价，按实际采购量选档，不要求输入已排序。
  let tierMin: number | null = null;
  let unit = offer.reference;
  let price = unit === null ? null : toMicros(unit);
  const seen = new Set<number>();
  for (const tier of offer.tiers) {
    if (!tier) throw new TypeError("无效的报价阶梯");
    integer(tier.min, "阶梯数量");
    if (seen.has(tier.min)) throw new RangeError("阶梯数量重复");
    seen.add(tier.min);
    const micros = toMicros(tier.price);
    if (tier.min <= buy && (tierMin === null || tier.min > tierMin)) {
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
