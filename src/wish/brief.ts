import { stripVTControlCharacters } from "node:util";
import { keys, labels, type Brief, type Field } from "./types.ts";
import {isReadOnly} from "../../skills/wishboard-hardware/scripts/protocol.ts";
import {simplify} from "./local.ts";

// Show one numbered question per choice. Older messages often also described
// that same choice as "not yet decided". Never remove an independent constraint.
export function visibleQuestions(items:string[]){
  const unique=[...new Set(items.map(q=>q.replace(/^请用明确的数值和单位重述「(.+)」，模型和本地解析结果不一致。$/,(_,raw:string)=>{
    const amount=simplify(raw).match(/^\s*(\d+(?:\.\d+)?)\s*(?:包了?所有成本|全包)\s*$/)?.[1];
    return amount?"我理解的是每台整机所有费用合计不超过 "+amount+" 元人民币，是这个意思吗？":"上面是我对「"+raw+"」的理解，数值和单位对吗？";
  })))];
  const prompts=unique.filter(s=>/[?？]/.test(s)).map(s=>simplify(s).replace(/\s/g,""));
  if(!prompts.length)return unique;
  return unique.filter(item=>{
    if(/[?？]/.test(item))return true;
    const text=simplify(item).replace(/\s/g,"");
    const subject=text.match(/^([^,。;]{4,32}?)(?:尚未|仍未|还未|待确认|未明确|未确定|没有确定)/)?.[1];
    if(!subject||/冲突|不一致|已锁定|超限|不支持|不得|禁止|不能|安全/.test(text))return true;
    const topic=subject.replace(/的?(?:具[体體])?(?:[实實]现方式|[实實]现方案|方式)$/,"");
    return topic.length<4||!prompts.some(q=>q.includes(topic));
  });
}

const units: Partial<Record<Field, string>> = {
  points: "个", voltageV: "V", layers: "层", holes: "个", batch: "块", budgetCny: "元/板", productBudgetCny: "元/台",
  rhErrorPct: "%RH", minFlashKB: "KB",
};

// 一个外部值只占一行。含标记或网址时以行内代码呈现，定界符长于值中任何反引号串。
function literal(value: string, markdown: boolean) {
  const text = stripVTControlCharacters(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim();
  if (!markdown || !/[\\`[\]<>!*_~|&#@.:]/.test(text)) return text;
  const longest = text.match(/`+/g)?.reduce((n, s) => Math.max(n, s.length), 0) ?? 0;
  const fence = "`".repeat(longest + 1);
  return fence + " " + text + " " + fence;
}

export function renderBrief(b: Brief, markdown = false): string {
  const show = (s: string) => literal(s, markdown);
  const display = (key: Field, value: string | number | null | undefined) => {
    if (value == null) return "未指定";
    if (key === "boardMm") return show(String(value).replace("x", " × ")) + " mm";
    return show(String(value)) + (units[key] ? " " + units[key] : "");
  };
  const blocked = b.status === "blocked";
  const readOnly=isReadOnly(b.advice?.intent);
  const status = blocked ? "存在冲突，本次未写入" : readOnly?"只读答复，原设计未改动":
    b.status === "needs_input" ? "待补充" : "需求待复核";
  const version = b.revision ? "第 " + b.revision + " 版" : "尚未建档";
  const lines = [
    (markdown ? "# " : "") + "愿板 · " + show(b.project), "",
    [version, status, b.engine === "codex" ? "Codex" : "本地规则"].join(" · "),
    "", "本次输入　" + show(b.text),
  ];
  function section(title: string, items: string[]) {
    if (!items.length) return;
    lines.push("", (markdown ? "## " : "") + title, "");
    for (const item of new Set(items)) lines.push("- " + item);
  }

  if(b.advice){
    section(readOnly?"本轮答复":"本轮方案",[show(b.advice.summary)]);
    section("已确认的要求",(b.advice.decisions??[]).map(show));
  }
  if(b.design){
    section("AI 设计状态",[
      "标题　"+show(b.design.title),
      "功能块　"+b.design.blocks.map(block=>show(block.id+" / "+block.title)).join("、"),
      "网络　"+b.design.nets.map(net=>show(net.name+" / "+net.purpose)).join("、"),
      "仿真测试　"+b.design.tests.map(test=>show(test.id+" / "+test.name)).join("、"),
      ...(b.design.board?["PCB　"+show(b.design.board.widthMm+" × "+b.design.board.heightMm+" mm / "+b.design.board.layers+" 层")]:["PCB　板框和走线约束待模型补充"]),
    ]);
  }
  const addr = b.addresses;
  const conflicts = [...b.conflicts];
  const suggestions = [...b.suggestions];
  if (addr && !addr.ok) {
    if (!conflicts.some(c => c.includes(addr.message))) conflicts.push(addr.message);
    suggestions.push(...addr.suggestions);
  }
  section("需要解决的冲突", conflicts.map(show));
  section("可选方案", suggestions.map(show));
  section("请补充以下信息，可一次回答多项", visibleQuestions(b.questions).map(show));

  const changes = b.changes.filter(c => c.before !== c.after && (blocked || b.revision > 1));
  section(blocked ? "拟议改动（未写入）" : "本次变更", changes.map(({key, before, after}) =>
    labels[key] + "　" + display(key, before) + " → " + display(key, after)));
  const fields = keys.filter(k => b.fields[k] != null || b.locks.includes(k));
  section(blocked ? "原有需求（保持不变）" : "需求清单", fields.map(key => {
    if (b.fields[key] == null) return labels[key] + "　沿用原设计（已锁定，待核对工程）";
    return labels[key] + "　" + display(key, b.fields[key]) + (b.locks.includes(key) ? "（已锁定）" : "");
  }));

  if (addr?.ok && !blocked) {
    section("I²C 静态地址建议", addr.assignments.map(a =>
      show(a.id) + " · " + show(a.bus) + " · 0x" + a.address.toString(16).toUpperCase() +
      " · ADDR 接" + (a.addrPin === "HIGH" ? "高" : "低") + "电平"));
    lines.push("", "请在原理图中核对 ADDR 引脚的实际连接。");
  }
  lines.push("", "仅供需求复核，尚未核价或验证电路，不能据此投产。");
  return lines.join("\n");
}
