import { costLine, yuan } from "./cost.ts";
import { bill, coverage, priceBands, supplierStatus } from "./csv.ts";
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
function per(micros: number, batch: number) {
  const value = yuan(micros, batch, 4);
  if (!micros || value !== "0.0000") return "¥" + value;
  const fine = yuan(micros, batch, 6);
  return fine === "0.000000" ? "&lt;¥0.000001" : "¥" + fine;
}
const serial = (i: number) => String(i + 1).padStart(2, "0");
const hasPrice = (c: Choice) => c.rows.some(r => r.totalMicros !== null);

function prices(r: Row) {
  const bands = priceBands(r);
  const applied = bands.find(b => b.applied);
  const basis = applied ? "阶梯价 · " + applied.range : r.basis === "reference" ? "商城展示价（参考）" :
    !bands.length ? "待询价" : r.buy < bands[0].min ? "本次报价从 " + bands[0].min + " 件起" : "采购量无适用档";
  const all = bands.length > 1 || (bands.length > 0 && !applied) ?
    `<ul class="bands" aria-label="全部数量阶梯">${bands.map(b =>
      `<li${b.applied ? ' class="applied" aria-current="true"' : ""}><span>${h(b.range)}</span> ¥${h(b.price)}</li>`
    ).join("")}</ul>` : "";
  return `<td class="${r.unit === null ? "red" : ""}"><b>${r.unit === null ? "—" : "¥" + h(r.unit)}</b>
<small>${h(basis)}</small>${all}</td>`;
}

function rowHtml(r: Row, batch: number) {
  const p = r.part;
  const stock = r.offer.stock;
  const supplier = supplierStatus(r);
  const specs = Object.entries(p.specs).map(([key, value]) => `<dt>${h(key)}</dt><dd>${h(value)}</dd>`).join("");
  const short = stock !== null && r.stock === "short";
  return `<td><strong>${h(r.role)}</strong><small>${h(r.refs.join(" · "))}</small></td>
<td><b>${h(p.mpn)}</b><small>${h(p.brand)} · ${h(p.package)}</small>
${link(p.url, "item.szlcsc.com", p.code)}${p.datasheet ? "　" + link(p.datasheet, "atta.szlcsc.com", "规格书") : ""}
<small>${h(r.source)}<br>${h(r.at)}</small>
<details><summary>规格与来源</summary><dl>${specs}</dl><small>商品资料 · ${h(p.fetchedAt)}</small></details></td>
<td>${count(r.need / batch)}<small>整批 ${count(r.need)}</small></td>
<td><b>${count(r.buy)}</b><small>余量 ${count(r.spare)}</small><small>起订 ${count(r.offer.moq)}</small>
<small>步长 ${count(r.offer.step)}${r.offer.stepEstimated ? "（估算）" : ""}</small></td>
<td class="${short ? "red" : stock === null ? "amber" : ""}">${stock === null ? "数量待核" : count(stock)}
${supplier ? `<small>供应商标注${h(supplier)}</small>` : ""}
${short ? `<strong>缺 ${count(r.buy - stock!)} 件</strong>` : ""}</td>
${prices(r)}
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
    (c.marginMicros !== null && c.marginMicros < 0) || c.unpricedCapMicros===0 ? "超预算" : "",
  ];
  return flags.filter(Boolean).join("、") || (c.issues.length ? "待复核" : "");
}

function changes(c:Choice, batch:number) {
  const d=c.delta;
  if(!d) return "";
  const signed=(v:number)=>(v>0?"+":v<0?"−":"")+per(Math.abs(v),batch);
  const details=d.lines.map(l=>l.mpn+"（"+l.code+"） · "+l.before+" → "+l.after+" 件 · "+signed(l.changeMicros)+"/板");
  return `<details class="delta"${d.lines.length<=4?" open":""}>
<summary>相较第 ${h(d.revision)} 版　${signed(d.changeMicros)}/板</summary>
<small>按本次价格、批量和备料重算上版首项　${h(d.title)} · ${per(d.beforeMicros,batch)}/板</small>
${details.length?list(details):"<p>采购量及金额相同。</p>"}</details>`;
}

function batchComparison(c: Choice, s: Selection) {
  const tiers = c.rows.some(r => r.offer.tiers.length);
  if (!tiers && !hasPrice(c)) return "";
  const batches = [...new Set([10, 100, 1000, s.batch])].sort((a, b) => a - b);
  const sensor = c.rows.findIndex(r => r.part.code === c.sensor);
  const rows = batches.map(batch => {
    const current = batch === s.batch;
    const label = `<tr${current ? ' class="applied"' : ""}><td>${count(batch)}${current ? "（本批）" : ""}</td>`;
    try {
      const lines = current ? c.rows : c.rows.map(r => costLine(r.offer, r.refs.length, batch, s.sparePct));
      const { tier, reference, missing } = coverage(lines);
      const short = lines.filter(l => l.stock === "short").length;
      const unknown = lines.filter(l => l.stock === "unknown").length;
      const stock = [short && "不足 " + short + " 项", unknown && "数量待核 " + unknown + " 项"]
        .filter(Boolean).join(" · ") || "按记录够用";
      const item = lines[sensor];
      const total = missing ? null : lines.reduce((sum, l) => sum + l.totalMicros!, 0);
      if (total !== null && !Number.isSafeInteger(total)) throw new RangeError("整批金额溢出");
      const sensorPrice = !item ? "—" : count(item.buy) + " 件 × " +
        (item.unit === null ? "待询价" : "¥" + h(item.unit)) + (item.basis === "reference" ? "（参考）" : "");
      return `${label}<td>${sensorPrice}</td>
<td>${tier} / ${reference} / ${missing}</td><td>${total === null ? "—" : cash(total)}</td>
<td><b>${total === null ? "—" : per(total, batch)}</b></td>
<td class="${short ? "red" : unknown ? "amber" : ""}">${stock}</td></tr>`;
    } catch (error) {
      // 更大批量可能超出安全整数范围，不能因此丢失当前批次的报告。
      if (!(error instanceof RangeError)) throw error;
      return label + '<td colspan="5">超出安全核算范围</td></tr>';
    }
  }).join("");
  return `<details class="batches"${tiers ? " open" : ""}><summary>按不同板数试算本方案</summary>
<small>沿用本方案的用料、备料比例和报价，重新计算采购量。参考价仅供估算，缺价时不显示整批和每板金额。</small>
<div class="scroll" tabindex="0" role="region" aria-label="不同板数的成本与库存">
<table><thead><tr><th>板数</th><th>传感器采购量 × 单价</th><th>阶梯价 / 参考价 / 缺价（项）</th>
<th>整批估算</th><th>分摊每板</th><th>库存复核</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
}

function panel(c: Choice, i: number, s: Selection) {
  const margin = c.marginMicros;
  const incomplete = c.totalMicros === null;
  const overflow = margin !== null && margin < 0;
  const { tier, reference, missing } = coverage(c.rows);
  const amount = c.totalMicros ?? c.subtotalMicros;
  const warning = status(c);
  const headline = warning ? "待复核 · " + warning : i === 0 ? "首选方案" : "备选方案";
  const needsReview = incomplete || c.unknown.length || c.short.length;
  const sensor=c.rows.find(r=>r.part.code===c.sensor);
  const priceHint=sensor && sensor.unit===null && sensor.offer.tiers.length ?
    '<p>'+h(sensor.part.code)+' 本批采购 '+count(sensor.buy)+' 件，已知价格适用于 '+
      priceBands(sensor).map(b=>h(b.range)).join("、")+'。请核对本批单价。</p>' : "";
  return `<article data-option="${i}"${i ? " hidden" : ""}>
<h2><span class="${warning ? "red" : "teal"}">${headline}　${serial(i)}</span>${h(c.title)}
<a class="download" href="data:text/csv;charset=utf-8;base64,${Buffer.from(bill(c)).toString("base64")}" download="WishBoard-v${h(s.revision)}-${serial(i)}-BOM.csv">导出方案 ${serial(i)} 的 BOM ↓</a></h2>
${needsReview ? `<details class="alert"><summary>待核对　缺价 ${missing} 项 · 库存数量待核 ${c.unknown.length} 项 · 缺货 ${c.short.length} 项</summary>${list(c.issues)}</details>` :
  c.issues.length ? `<div class="alert">${list(c.issues)}</div>` : ""}
<div class="summary"><div>
<h3>${incomplete ? "每板元件总价" : "每板元件估算"}</h3><strong class="price">${incomplete ? "待询价" : per(amount, s.batch)}</strong>
<p>${incomplete ? "整批已知小计" : "整批元件估算"}　<b>${hasPrice(c) ? cash(amount) : "—"}</b></p>
${c.unpricedCapMicros ? '<p>剩余 '+missing+' 种料合计须控制在 <b>'+cash(c.unpricedCapMicros)+'</b> 以内</p>' : ""}
<p class="${overflow ? "red" : incomplete ? "amber" : "teal"}">${margin === null ? "缺价未计入，预算余量待核" :
  (overflow ? "每板超预算 " : "每板预算余量 ") + per(Math.abs(margin), s.batch)}</p>
</div>${hasPrice(c) ? mix(c, s.batch) : ""}</div>
<p class="basis">阶梯价 ${tier} 项 · 参考价 ${reference} 项 · 缺价 ${missing} 项　
${incomplete ? "缺价物料未计入小计。" : ""}${reference ? "商城展示价仅供参考，请核实实际采购价。" : tier ? "请核实报价有效期。" : ""}</p>
${priceHint}
${changes(c,s.batch)}
${batchComparison(c, s)}
<details><summary>选型说明与引脚建议</summary>${list(c.notes)}</details>
</article>`;
}

export function renderHtml(report: Selection, review?:string): string {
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
    const amount = c.totalMicros === null ? "缺价 " + c.missing.length + " 项" : per(c.totalMicros, s.batch)+"/板";
    const state=status(c).split("、").filter(text=>text!=="缺价").join("、");
    return `<option value="${i}">${serial(i)}　${h(c.title)}　${amount}　${state}</option>`;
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
${review?`<div class="review"><a download="review.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(review)}">下载采购复核表 ↓</a>
<span>含全部方案。按采购量填写单价和可用件数，保存为 UTF-8 CSV。在项目对话中用 <b>/review</b> 重算，双测点示例用 <b>/demo-review</b>。</span></div>`:""}
<p class="guide">采购量按备料、起订量和步长取整，单位为件。按采购量选价，区间含两端。供应商标注有货或充足时，仍需核对可售数量。</p>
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
.alert summary{color:inherit}
.review{padding:12px 16px;display:flex;gap:12px;flex-wrap:wrap;background:#edf7f4;font-size:14px}
.review a{font-weight:650}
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
.bands{list-style:none;padding:0;margin:6px 0 0;color:var(--muted);font-weight:400;font-size:12px}
.bands li{display:flex;justify-content:space-between;gap:10px;margin:0;padding:2px 5px}
.applied,.applied:hover td{background:#e2f4ef;color:var(--teal);font-weight:600}
.batches .scroll{margin:8px 0 14px}
.batches th{width:auto}
.batches td,.batches th{padding:7px 9px;white-space:nowrap}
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
.toolbar,summary,noscript,.download,.review{display:none}
.alert summary{display:block}
.delta summary,.batches[open] summary{display:block}
.scroll{overflow:visible}
table{min-width:0;font-size:8pt}
td,th,.batches td,.batches th{padding:6px 5px}
.bands{font-size:7pt}
td b,small,td small{font-size:8pt}
td details:not([open]){display:none}
thead{display:table-header-group}
tr,.summary,.alert{break-inside:avoid}
a{color:inherit;text-decoration:none}
}
`;
