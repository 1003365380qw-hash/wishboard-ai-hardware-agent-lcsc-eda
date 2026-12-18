import { yuan } from "./cost.ts";
import { bill } from "./csv.ts";
import type { Choice, Row, Selection } from "./types.ts";

function h(value: unknown) {
  return String(value).replace(/[\p{Cc}\p{Cf}]/gu, " ").replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function link(value: string | null, host: string, label: string) {
  if (!value || !URL.canParse(value)) return h(label);
  const u = new URL(value);
  if (u.protocol !== "https:" || u.host !== host || u.username || u.password) return h(label);
  return `<a href="${h(u.href)}" target="_blank" rel="noopener noreferrer">${h(label)}</a>`;
}

const count = (n: number) => h(n.toLocaleString("zh-CN"));
const list = (items: string[]) => items.length ? `<ul>${items.map(s => `<li>${h(s)}</li>`).join("")}</ul>` : "";
const cash = (micros: number) => "¥" + yuan(micros, 1, 6).replace(/(\.\d{2,}?)0+$/, "$1");
const per = (micros: number, batch: number) => "¥" + yuan(micros, batch, 4);
const serial = (i: number) => String(i + 1).padStart(2, "0");
const hasPrice = (c: Choice) => c.rows.some(r => r.totalMicros !== null);

function rowHtml(r: Row, batch: number) {
  const p = r.part;
  const stock = r.offer.stock;
  const specs = Object.entries(p.specs).map(([key, value]) => `<dt>${h(key)}</dt><dd>${h(value)}</dd>`).join("");
  const basis = r.basis === "tier" ? `导入阶梯价 · ≥ ${h(r.tierMin)}` :
    r.basis === "reference" ? "商城展示价" : "待询价";
  const short = stock !== null && r.stock === "short";
  return `<td><strong>${h(r.role)}</strong><small>${h(r.refs.join(" · "))}</small></td>
<td><b>${h(p.mpn)}</b><small>${h(p.brand)} · ${h(p.package)}</small>
${link(p.url, "item.szlcsc.com", p.code)}${p.datasheet ? "　" + link(p.datasheet, "atta.szlcsc.com", "规格书") : ""}
<details><summary>规格与来源</summary><dl>${specs}</dl><small>${h(r.source)} · ${h(r.at)}</small>
<small>起订 ${count(r.offer.moq)} 件，按 ${count(r.offer.step)} 件递增</small></details></td>
<td>${count(r.need / batch)}<small>整批 ${count(r.need)}</small></td>
<td><b>${count(r.buy)}</b><small>余量 ${count(r.spare)}</small></td>
<td class="${short ? "red" : stock === null ? "amber" : ""}">${stock === null ? "待核实" : count(stock)}
${short ? `<strong>缺 ${count(r.buy - stock!)} 件</strong>` : ""}</td>
<td class="${r.unit === null ? "red" : ""}">${r.unit === null ? "—" : "¥" + h(r.unit)}<small>${basis}</small></td>
<td><b>${r.totalMicros === null ? "待询价" : cash(r.totalMicros)}</b></td>`;
}

// 只对有价格的物料求和。条形图分母为当前方案的已知小计。
function mix(c: Choice, batch: number) {
  const groups = [
    ["传感器", c.sensor], ["主控", c.mcu], ["Type-C", c.usb], ["其他物料", ""],
  ];
  const amounts = [0, 0, 0, 0];
  const missing = new Set<number>();
  for (const r of c.rows) {
    const match = groups.findIndex(([, code]) => r.part.code === code);
    const i = match < 0 ? 3 : match;
    if (r.totalMicros === null) missing.add(i);
    else amounts[i] += r.totalMicros;
  }
  const bar = amounts.map(n => `<i style="flex:${Number(n)}"></i>`).join("");
  const legend = groups.map(([name], i) => {
    const amount = missing.has(i) && amounts[i] === 0 ? "—" : per(amounts[i], batch);
    return `<div>${name}<b>${amount}${missing.has(i) ? "（缺价）" : ""}</b></div>`;
  }).join("");
  return `<section class="mix"><h3>已知成本构成 · 每板</h3>
<div class="bar" aria-hidden="true">${bar}</div><div class="legend">${legend}</div></section>`;
}

function status(c: Choice) {
  const flags = [
    c.short.length ? "缺货" : "", c.missing.length ? "缺价" : "", c.unknown.length ? "库存待查" : "",
    c.marginMicros !== null && c.marginMicros < 0 ? "超预算" : "",
  ];
  return flags.filter(Boolean).join("、") || (c.issues.length ? "待复核" : "");
}

function changes(c:Choice, batch:number) {
  const d=c.delta;
  if(!d) return "";
  const signed=(v:number)=>(v>0?"+":v<0?"−":"")+per(Math.abs(v),batch);
  const details=d.lines.map(l=>l.mpn+"（"+l.code+"） · "+l.before+" → "+l.after+" 件 · "+signed(l.changeMicros)+"/板");
  return `<details class="delta"${d.lines.length<=4?" open":""}>
<summary>相较第 ${d.revision} 版　${signed(d.changeMicros)}/板</summary>
<small>按本次价格、批量和备料重算上版首项　${h(d.title)} · ${per(d.beforeMicros,batch)}/板</small>
${details.length?list(details):"<p>采购量及金额相同。</p>"}</details>`;
}

function panel(c: Choice, i: number, s: Selection) {
  const margin = c.marginMicros;
  const incomplete = c.totalMicros === null;
  const overflow = margin !== null && margin < 0;
  const reference = c.rows.some(r => r.basis === "reference");
  const amount = c.totalMicros ?? c.subtotalMicros;
  const warning = status(c);
  const headline = warning ? "待复核 · " + warning : i === 0 ? "首选方案" : "备选方案";
  return `<article data-option="${i}"${i ? " hidden" : ""}>
<h2><span class="${warning ? "red" : "teal"}">${headline}　${serial(i)}</span>${h(c.title)}
<a class="download" href="data:text/csv;charset=utf-8;base64,${Buffer.from(bill(c)).toString("base64")}" download="WishBoard-v${s.revision}-${serial(i)}-BOM.csv">导出方案 ${serial(i)} 的 BOM ↓</a></h2>
${c.issues.length ? `<div class="alert">${list(c.issues)}</div>` : ""}
<div class="summary"><div>
<h3>${incomplete ? "每板已知小计" : "每板元件估算"}</h3><strong class="price">${hasPrice(c) ? per(amount, s.batch) : "待询价"}</strong>
<p>${incomplete ? "整批已知小计" : "整批元件估算"}　<b>${hasPrice(c) ? cash(amount) : "—"}</b></p>
<p class="${overflow ? "red" : incomplete ? "amber" : "teal"}">${margin === null ? "缺价未计入，预算余量待核" :
  (overflow ? "每板超预算 " : "每板预算余量 ") + per(Math.abs(margin), s.batch)}</p>
</div>${hasPrice(c) ? mix(c, s.batch) : ""}</div>
<p class="basis">${incomplete ? "只计已知单价，缺价物料未按零元计入。 " : ""}${reference ?
  "含立创商城展示价，仅供估算，实际采购价须另行确认。" : c.rows.some(r => r.basis === "tier") ?
  "已知价格按导入报价的实际采购数量选档，请核实有效期。" : "暂无适用报价。"}</p>
${changes(c,s.batch)}
<details><summary>选型说明与引脚建议</summary>${list(c.notes)}</details>
</article>`;
}

export function renderHtml(report: Selection): string {
  const s = report;
  const strategy = { cost: "成本优先", accuracy: "精度优先", memory: "存储优先" }[s.strategy];
  // 同一物料只渲染一次。切换方案只改变可见性，文本从不作为脚本执行。
  const entries = new Map<string, number[]>();
  const options = s.options.map((c, i) => {
    for (const row of c.rows) {
      const html = rowHtml(row, s.batch);
      if (!entries.has(html)) entries.set(html, []);
      entries.get(html)!.push(i);
    }
    const amount = c.totalMicros === null ? "已知小计 " + per(c.subtotalMicros, s.batch) : per(c.totalMicros, s.batch);
    return `<option value="${i}">${serial(i)}　${h(c.title)}　${hasPrice(c) ? amount + "/板" : "待询价"}　${status(c)}</option>`;
  });
  const rows = [...entries].map(([html, ids]) =>
    `<tr data-options="${ids.join(" ")}"${ids.includes(0) ? "" : " hidden"}>${html}</tr>`).join("");
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${h(s.project)} · 愿板元器件选型</title><style>${css}</style></head>
<body><main>
<header><b>WishBoard　愿板</b><span>需求第 ${h(s.revision)} 版　·　${h(s.createdAt)}</span></header>
<h1>${h(s.project)}<small>双层温湿度采集板 · 元器件选型与采购估算</small></h1>
<div class="meta">${count(s.batch)} 块板　·　每板 ${count(s.points)} 个测点　·　备料 ${h(s.sparePct)}%　·　预算 ¥${h(s.budgetCny)}/板</div>
<div class="toolbar"><label for="choice">${h(strategy)} · ${options.length} 套方案</label>
<select id="choice" disabled>${options.join("")}</select></div>
<noscript>当前仅显示第一套方案，启用脚本可切换方案。</noscript>
<div aria-live="polite">${s.options.map((c,i) => panel(c,i,s)).join("") || "没有可供比较的方案。"}</div>
<details><summary>需求约束与排序依据</summary>${list(s.constraints)}${list(s.reasons)}</details>
<h2>物料清单 <span>BOM</span></h2>
<p class="guide">数量单位为件。采购量已计入备料、起订量和采购步长，单板成本按整批金额分摊。库存为采集或报价时的记录。</p>
<div class="scroll" tabindex="0" role="region" aria-label="物料清单，可横向滚动">
<table><thead><tr><th>用途与位号</th><th>器件与品牌</th><th>每板用量</th><th>采购量</th><th>库存</th><th>单价与依据</th><th>整批小计</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<footer><h3>估算范围与复核事项</h3>${list(s.warnings)}<p>仅供选料，未下单。任何采购前都应复核封装、供货状态与实际报价。</p></footer>
</main>
<script>
const choice = document.getElementById("choice");
function update() {
  for (const el of document.querySelectorAll("[data-option]")) el.hidden = el.dataset.option !== choice.value;
  for (const tr of document.querySelectorAll("[data-options]")) tr.hidden = !tr.dataset.options.split(" ").includes(choice.value);
}
choice.disabled = choice.length < 2;
choice.addEventListener("change", update);
window.addEventListener("pageshow", update);
update();
</script></body></html>`;
}

const css = `
*{box-sizing:border-box}
[hidden]{display:none!important}
:root{--ink:#152d35;--teal:#00695f;--muted:#52696d;--line:#d1dfde;--paper:#fff;--error:#a52d1b}
body{margin:0;background:#edf2f1;color:var(--ink);font:15px/1.55 system-ui,"Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1210px;margin:28px auto;background:var(--paper);padding:28px clamp(18px,4vw,64px) 44px;overflow-wrap:anywhere}
header,.toolbar,.summary,.legend,h2{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
header{justify-content:space-between;font-size:13px;color:var(--muted);padding-bottom:19px;border-bottom:2px solid var(--ink)}
header b{font-size:16px;color:var(--teal)}
h1{font-size:clamp(26px,4vw,40px);line-height:1.3;margin:26px 0 16px}
h1 small{margin-top:8px;font-size:16px;font-weight:500}
h2{font-size:19px;margin:24px 0 12px}
h2 span,h3{font-size:14px;color:var(--muted);margin:0}
small{display:block;color:var(--muted);font-size:12px;margin-top:4px}
p{margin:5px 0}
.meta{font-weight:550}
.toolbar{background:var(--ink);color:white;padding:14px 20px;margin:22px 0}
.toolbar label{font-size:14px;font-weight:600}
select{min-width:0;max-width:100%;flex:1 1 360px;padding:9px;color:var(--ink);background:white;border:0;border-radius:3px;font:inherit}
:focus-visible{outline:3px solid #df9212;outline-offset:3px}
.summary{align-items:stretch;gap:24px;margin:20px 0 12px}
.summary>div{flex:1 1 260px}
.price{font-size:clamp(30px,4vw,44px);letter-spacing:-.03em;line-height:1.35}
.mix{flex:2 1 400px;background:#f3f7f6;padding:18px 24px}
.bar{display:flex;height:15px;margin:12px 0}
.bar i,.legend div:before{background:#006e62}
.bar i:nth-child(2),.legend div:nth-child(2):before{background:#3263a4}
.bar i:nth-child(3),.legend div:nth-child(3):before{background:#c87c16}
.bar i:nth-child(4),.legend div:nth-child(4):before{background:#899697}
.legend{align-items:flex-start;justify-content:space-between;font-size:13px}
.legend div:before{content:"";display:inline-block;width:9px;height:9px;margin-right:6px}
.legend b,td strong{display:block}
.legend b{font-size:15px}
.red,.red small{color:var(--error);font-weight:bold}
.amber,.basis{color:#864408}
.teal{color:var(--teal)}
.alert{background:#fff1ec;border-left:4px solid var(--error);color:#862312;padding:4px 12px;font-weight:600}
.basis,.guide,footer{font-size:14px}
.basis{margin-bottom:14px;font-weight:550}
details{margin:5px 0}
summary,a{color:var(--teal);cursor:pointer}
summary{padding:4px 0;font-weight:550}
.delta{padding:8px 15px;border-left:3px solid var(--teal);background:#f3f8f7;margin:14px 0}
.delta ul{font-size:14px}
a{text-underline-offset:3px}
.download{margin-left:auto;padding:8px 12px;border-radius:6px;border:1px solid var(--teal);font-size:13px;text-decoration:none}
.download:hover,.download:focus{background:var(--teal);color:white}
dl{margin:6px 0;font-size:12px;display:grid;grid-template-columns:auto 1fr;gap:4px 8px}
dt{color:var(--muted)}
dd{margin:0}
ul{padding-left:1.35em;margin:6px 0}
li+li{margin-top:5px}
.guide{color:var(--muted)}
.scroll{overflow-x:auto;margin:14px 0}
table{border-collapse:collapse;min-width:890px;width:100%;font-size:13px}
th,td{border-bottom:1px solid var(--line);padding:12px 9px;text-align:right;vertical-align:top}
th{background:#e5eeed;border-bottom-color:#9cb2b1}
th:nth-child(-n+2),td:nth-child(-n+2){text-align:left}
th:first-child{width:18%}
th:nth-child(2){width:27%}
td:nth-child(n+3),th{white-space:nowrap}
td b{font-size:14px}
td small{margin-bottom:3px}
td summary{padding:1px 0}
tr:hover td{background:#f4f8f7}
footer{margin-top:24px;color:var(--muted)}
footer p{color:var(--ink);margin-top:12px}
@media(max-width:760px){
main{margin:0;padding:20px 16px}
header{gap:4px}
.toolbar,.mix{padding:14px}
.summary{gap:12px}
.legend div{width:45%}
h2 span{width:100%}
select{font-size:16px}
}
@page{size:A4 landscape;margin:12mm}
@media print{
body,main{background:white;margin:0;padding:0;max-width:none;font-size:10pt;print-color-adjust:exact;-webkit-print-color-adjust:exact}
h1{font-size:20pt;margin:12px 0}h2{font-size:13pt;margin:12px 0}
h2 span{width:auto}
.toolbar,summary,noscript,.download{display:none}
.delta summary{display:block}
.scroll{overflow:visible}
table{min-width:0;font-size:8pt}
td,th{padding:6px 5px}
td b,small,td small{font-size:8pt}
td details:not([open]){display:none}
thead{display:table-header-group}
tr,.summary,.alert{break-inside:avoid}
a{color:inherit;text-decoration:none}
}
`;
