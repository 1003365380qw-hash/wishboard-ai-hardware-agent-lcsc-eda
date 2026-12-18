// Sensirion SHT3x-DIS 数据手册表 8。ADDR 必须接确定电平，地址为 7 位值。
// https://admin.sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf#page=9
const addresses = [0x44, 0x45] as const;
type Address = (typeof addresses)[number];
export function isShtDis(model:unknown):model is string {
  return typeof model==="string" && /^SHT3[015]-DIS(?:-B2\.5KS)?$/i.test(model);
}
type Device = { id: string; bus: string; model: string; address?: Address };
type Assignment = Device & { address: Address; addrPin: "LOW" | "HIGH" };
type Failure = "INVALID_INPUT" | "ADDRESS_CONFLICT" | "BUS_FULL";
type Result = {
  message: string;
  suggestions: string[];
} & (
  | { ok: true; code: "OK"; assignments: Assignment[] }
  | { ok: false; code: Failure; assignments: [] }
);

function invalid(message: string): Result {
  return { ok: false, code: "INVALID_INPUT", message, assignments: [],
    suggestions: ["请核对器件位号、总线名称与 7 位数字地址。"] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value;
}

/** 只规划静态地址。先保留全部固定地址，再为未指定的器件分配。 */
export function planAddresses(input: unknown): Result {
  if (!isRecord(input) || !Array.isArray(input.devices) || !input.devices.length ||
      (input.occupied !== undefined && !Array.isArray(input.occupied))) {
    return invalid("devices 必须为非空数组，occupied 如提供也必须为数组。");
  }

  const buses = new Map<string, Map<number, string>>();
  function onBus(bus: string) {
    if (!buses.has(bus)) buses.set(bus, new Map());
    return buses.get(bus)!;
  }

  function reserve(bus: string, address: number, id: string): Result | undefined {
    const used = onBus(bus);
    const owner = used.get(address);
    if (owner) {
      return { ok: false, code: "ADDRESS_CONFLICT", assignments: [],
        message: `${bus} 的 0x${address.toString(16)} 同时分配给了 ${owner} 和 ${id}。`,
        suggestions: ["核对固定地址和已占用清单，或将其中一个器件接入另一条总线。"] };
    }
    used.set(address, id);
  }

  for (const [i, entry] of (input.occupied ?? []).entries()) {
    if (!isRecord(entry) || !isName(entry.bus) || typeof entry.address !== "number" ||
        !Number.isInteger(entry.address) || entry.address < 0 || entry.address > 127) {
      return invalid(`occupied[${i}] 缺少有效的总线或 7 位地址。`);
    }
    const error = reserve(entry.bus, entry.address, `外部器件 #${i + 1}`);
    if (error) return error;
  }

  const ids = new Set<string>();
  const devices: Device[] = [];
  for (const [i, entry] of input.devices.entries()) {
    if (!isRecord(entry) || !isName(entry.id) || !isName(entry.bus) ||
        !isShtDis(entry.model)) {
      return invalid(`devices[${i}] 需要非空的 id、bus，型号支持 SHT30、SHT31、SHT35 的 DIS 版本。`);
    }
    const { id, bus, model, address } = entry;
    if (ids.has(id)) return invalid(`器件位号 ${id} 重复。`);
    ids.add(id);
    if (address !== undefined) {
      if (address !== 0x44 && address !== 0x45) {
        return invalid(`${id} 的固定地址必须为 68（0x44）或 69（0x45）。`);
      }
      const error = reserve(bus, address, id);
      if (error) return error;
    }
    devices.push({ id, bus, model, address });
  }

  const assignments: Assignment[] = [];
  for (const device of devices) {
    const { bus, id } = device;
    const used = onBus(bus);
    const address = device.address ?? addresses.find(a => !used.has(a));
    if (address === undefined) {
      return { ok: false, code: "BUS_FULL", assignments: [],
        message: `${id} 无法加入 ${bus}。${device.model} 仅有两个静态地址，0x44 和 0x45 已分别由 ${used.get(0x44)} 和 ${used.get(0x45)} 占用。`,
        suggestions: ["改用另一条 I²C 总线。", "增加 I²C 多路复用器，或更换支持其他地址的器件。"] };
    }
    used.set(address, id);
    assignments.push({ ...device, address, addrPin: address === 0x44 ? "LOW" : "HIGH" });
  }
  return { ok: true, code: "OK", assignments, suggestions: [],
    message: `已为 ${assignments.length} 个器件规划静态地址。请核对实际 ADDR 引脚连接。` };
}
