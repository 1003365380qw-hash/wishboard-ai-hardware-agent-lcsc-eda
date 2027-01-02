type Key = "boardMm" | "layers" | "budgetCny" | "productBudgetCny" | "batch" | "holes" | "points" | "delta" | "voltageV";
type Fact = { key: Key; value: number | string; evidence: string };

// 仅做等长替换，匹配位置可直接回指原文。
const forms = new Map(("兩两 雙双 單单 萬万 層层 塊块 錢钱 幣币 預预 總总 價价 計计 購购 個个 顆颗 測测 點点 " +
  "溫温 濕湿 傳传 減减 刪删 無无 開开 裝装 樣样 數数 徑径 絲丝 處处 額额 約约 過过 訂订 歐欧 " +
  "貼贴 費费 運运 產产 檢检 監监 頭头 調调 設设 為为 號号 體体 機机 臺台 殼壳 螢荧 別别 載载 濾滤 壓压 獨独 內内 電电 馬马 達达 於于 組组").split(" ").map(pair => [pair[0], pair[1]] as const));
const numberPattern = /(?<![0-9.])(?:[0-9]{1,3}(?:,[0-9]{3})+(?!\d)|[0-9]+(?:\.[0-9]+)?|[零〇一二两三四五六七八九十百千万]+|单|双)/g;
const measures = /^(?:毫米|厘米|公分|mm|cm)/i;

// 拒绝含糊的“两三”“一百二”，避免按次序猜测。
function numeric(token: string): number {
  if (/^\d/.test(token)) return Number(token.replaceAll(",", ""));
  if (token === "单" || token === "双") return token === "单" ? 1 : 2;
  const digits = "零一二三四五六七八九";
  const powers: Record<string, number> = { 十: 10, 百: 100, 千: 1000, 万: 10000 };
  let sum = 0, pending = 0, last = Infinity, zero = false;
  for (const c of token.replaceAll("两", "二").replaceAll("〇", "零")) {
    if (c === "零") { zero = true; continue; }
    const unit = powers[c];
    if (!unit) {
      if (pending) return NaN;
      pending = digits.indexOf(c);
    } else {
      if (unit >= last || (!pending && !(unit === 10 && !sum))) return NaN;
      sum += (pending || 1) * unit;
      pending = 0;
      last = unit;
      zero = false;
    }
  }
  return sum && pending && last > 10 && !zero ? NaN : sum + pending;
}

export function extractQuantities(raw: string): { facts: Fact[]; issues: string[] } {
  const text = raw.replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/./gu, ch => forms.get(ch) ?? ch);
  const facts: Fact[] = [];
  const issues = new Set<string>();
  const add = (key: Key, value: number | string, start: number, end: number) => {
    if (!facts.some(f => f.key === key && f.value === value))
      facts.push({ key, value, evidence: raw.slice(start, end) });
  };

  const noHoles = /(?:无|[没沒]有?|不要|不需要|不用|不留|不开|无需)(?:打|开|留)?(?:安装|固定|螺丝)?孔/g;
  for (const m of text.matchAll(noHoles)) add("holes", 0, m.index, m.index + m[0].length);
  let consumed = 0;
  for (const m of text.matchAll(numberPattern)) {
    if (m.index < consumed) continue;
    const n = numeric(m[0]);
    const left = text.slice(Math.max(0, m.index - 50), m.index);
    const end = m.index + m[0].length;
    const right = text.slice(end, end + 65);
    // “零件”是名词，只有明确的批量语境才按数量零件处理。
    if (m[0] === "零" && right.startsWith("件") && !/(?:首批|批量|数量|试产|量产|先做)\s*$/.test(left)) continue;
    if (/^0x[a-f0-9]/i.test(text.slice(m.index)) || /(?:SHT|(?<!BO|\dM)M|GPIO|TP|U)$/i.test(left)) continue;
    const range = /(?:[0-9一二两三四五六七八九十](?:\s*(?:元|块|片|层|V|mm|cm))?\s*[-~～—–至到或/]|[约≈負负-])\s*$/i.test(left);
    const qty = (key: Key, suffix: string, prefix = "", value = n, uncertain = range) => {
      consumed = end + suffix.length;
      if (uncertain || !Number.isFinite(value) || (value <= 0 && key !== "holes" && key !== "delta") ||
          (key === "delta" && value === 0) || (!["budgetCny", "productBudgetCny", "voltageV"].includes(key) && !Number.isSafeInteger(value))) {
        issues.add("请确认「" + raw.slice(m.index, end + suffix.length) + "」的具体数值和单位。");
      } else add(key, value, m.index - prefix.length, end + suffix.length);
    };

    const dim = right.match(/^\s*(mm|cm|毫米|厘米|公分)?\s*[×x✕*乘]\s*(\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]+)\s*(mm|cm|毫米|厘米|公分)?/i);
    if (dim && (!/[\da-z]$/i.test(left) || /PCB$/i.test(left))) {
      consumed = end + dim[0].trimEnd().length;
      // 结构件净空、外壳尺寸或显示屏像素不能直接当成板框。
      const context = left.split(/[,。;、!?]/).at(-1)!;
      if (/(?:壳|盒子|盒体|干燥盒|外箱|空间|孔距|荧幕|屏幕|屏|OLED|LCD|分辨率)(?:(?!板|PCB).)*$/i.test(context)) continue;
      if ((!dim[1] && !dim[3]) || !n || !numeric(dim[2]) || range || /^\s*[×x✕*]\s*\d/i.test(text.slice(consumed))) {
        issues.add("请明确电路板长和宽及其单位，例如 60 × 35 mm。");
      } else {
        const mm = (x: number, unit: string) => Number((x * (/^mm|毫米/i.test(unit) ? 1 : 10)).toFixed(6));
        const w = mm(n, dim[1] ?? dim[3]), h = mm(numeric(dim[2]), dim[3] ?? dim[1]);
        if (w > 0 && h > 0 && Number.isFinite(w + h)) add("boardMm", w + "x" + h, m.index, consumed);
        else issues.add("请核对电路板尺寸。");
      }
      continue;
    }
    if (measures.test(right.trimStart())) continue;

    const foreign = /(?:[$€£]|USD|EUR|HKD)\s*$/i.test(left) || /^\s*(?:美元|美金|港元|港币|欧元|日元|英镑|USD|EUR|HKD)/i.test(right);
    const prefix = left.match(/(?:人民币|[¥￥]|RMB|CNY)\s*$/i)?.[0] ?? "";
    // Read both sides of the amount before treating colloquial 块 as a PCB count.
    const before=left.split(/[,。;!?\n]/).at(-1)??"";
    const budget=/(?:预算|成本|BOM|单价|限价|上限|最高|不超过).{0,10}$/i.test(before);
    const price=right.match(/^\s*(?:块钱|元(?!器|件)|人民币|RMB|CNY)/i)?.[0];
    const unit=price??right.match(/^\s*块(?!\s*(?:板|PCB|电路板|主板))/i)?.[0]??"";
    const tail=right.slice(unit.length).trimStart();
    const after=tail.replace(/^(?:以内|以下|封顶)?\s*[,、]?\s*/,"");
    const orderQty=/(?:首批|采购|打样|订购|生产|下单|先做|数量|批量|共做|需要|再做)\s*$/.test(before);
    const whole=/(?:整机|整台|整套|每台|单台|每件成品|全包|含全部|(?:所有|全部)的?(?:成本|费用|算在)).{0,14}$/.test(before)||
      /^(?:是|指|算)?(?:全包|包干|全含|(?:全部|所有)(?:都)?(?:含|包含|算|包)|(?:含|包括|包含|包|涵盖|算上|含上)了?(?:所有|全部|一切|整机|外壳|电池|组装|马达|电机))/.test(after)||
      /^(?:是|指|算)?(?:整机|整台|整套)/.test(tail);
    const bulk=/(?:整批|整单|总预算|总价|合计|全批|一共)[^,。;!?\n]{0,14}$/.test(before)||
      /^(?:是|包含|包括|含)?(?:整批|整单|全批|总预算|总价)/.test(after);
    const money=price||prefix||(unit&&!orderQty&&(budget||whole||bulk||/^(?:预算|成本|以内|封顶|含税)/.test(tail)));
    if (foreign || money) {
      const total = /(?:总[价计额成本预算]|合计|整机|整体|贴片|整批|整单|全包|运费|打样费|制板费)[^,。;!?]{0,16}$/.test(left);
      const vague = /(?:约|大概|差不多|至少|不少于|不低于|多于|超过)\s*(?:[¥￥])?\s*$/.test(before.replace(/(?:不[要得能]?|别)超过/g, "")) ||
        /^(?:左右|上下|附近|以上|起|多|到\s*\d|[-~～至]\s*\d)/.test(tail);
      if(foreign||bulk||vague||range||(!whole&&(total||/^(?:含|包括|包含)/.test(tail)))){
        issues.add("请确认币种和预算范围，是每台成品、每块板上的器件，还是整批费用？");
      }else if(whole){
        const count=facts.length;
        qty("productBudgetCny",unit,prefix);
        if(facts.length>count){
          const clause=right.match(/^[^,。;!?\n]*/)?.[0]??"";
          facts[count].evidence=raw.slice(m.index-before.length,end+clause.length).trim();
        }
      }
      else qty("budgetCny",unit,prefix);
      continue;
    }
    const voltage = right.match(/^\s*(?:V(?![A-Za-z])|伏特?)/i);
    if (voltage) {
      // A measured window or test step does not specify a supply rail. Keep
      // supply ranges ambiguous even when the same request also names a probe.
      const lead=left.split(/[,。;!?、\n]/).at(-1)??"";
      const rest=right.slice(voltage[0].length).split(/[,。;!?、\n]/)[0];
      if(!/供电|电源|电池|工作电压/.test(lead+rest)&&
        (/(?:阶跃|階躍|激励|激勵|测量电压|量测电压|[输輸]入信[号號]|信[号號]幅值|[输輸]出电压|[验驗]收电压)/.test(lead)||
         /^\s*(?:[-~—–至到]\s*\d+(?:\.\d+)?\s*V?\s*)?(?:阶跃|階躍|脉冲|脈衝|方波)/i.test(rest)||
         /\d\s*(?:[munμµ]?s|毫秒|微秒)/i.test(lead)&&/^\s*(?:[-~—–至到]\s*\d+(?:\.\d+)?\s*V?\s*)?[验驗]收/i.test(rest)))continue;
      // “5V 或 3.3V”是两个明确候选，交给上游拦截。范围和缺失单位的选项不能擅取端点。
      const between = /[0-9一二两三四五六七八九十](?:\s*(?:V|伏特?))?\s*[-~—–至到]\s*$/i.test(left);
      const alt = /[0-9一二两三四五六七八九十]\s*(V|伏特?)?\s*(?:或者?|\/)\s*$/i.exec(left);
      const next = right.slice(voltage[0].length).match(/^\s*([-~—–至到]|或者?|\/)\s*(?:\d+(?:\.\d+)?|[零一二两三四五六七八九十百]+)\s*(V|伏特?|m?A)?/i);
      if (between || (alt && !alt[1]) || (next && (!next[2] || /^[-~—–至到]$/.test(next[1])))) {
        issues.add("请明确单一输入电压并注明单位，例如 5 V。");
      } else qty("voltageV", voltage[0], "", n, range && !alt);
      continue;
    }
    const layers = right.match(/^\s*层/);
    if (layers) { qty("layers", layers[0]); continue; }
    const holePrefix = left.match(/(?:安装孔|固定孔|孔位)(?:数量)?\s*(?:改为|共|为|:)?\s*$/)?.[0];
    const holes = right.match(/^\s*(?:个|处|粒|[×x](?=\s*M))?\s*(?:M\d+\s*)?(?:安装|固定|螺丝|定位)?孔(?!径)/i);
    if (holes || (holePrefix && /^\s*(?:个|处|[,。;!?]|$)/.test(right))) {
      if (/(?:再加|增加|新增|减少|移除|去掉)\s*$/.test(left)) issues.add("请给出改动后的安装孔总数。");
      else qty("holes", holes?.[0] ?? right.match(/^\s*[个处]/)?.[0] ?? "", holePrefix);
      continue;
    }

    const operation = left.match(/(?:再|另|多)?(?:增加|添加|新增|加装|增设|加上|加|减少|减去|减掉|减|移除|去掉|删掉|删除)\s*$/)?.[0];
    const ordinal = left.match(/第\s*$/)?.[0];
    const pointPrefix = left.match(/(?:测点|传感器|SHT3[015](?:-DIS(?:-[A-Z0-9.]+)?)?)(?:数(?:量)?)?\s*(?:改[成为]|设置为|调整为|增加至|增加到|设为|设成|共|为|:)?\s*$/i)?.[0];
    const point = right.match(/^\s*(?:个|颗|只|枚|路|片)?\s*(?:板载|外接|独立)?\s*(?:温湿度|湿度|温度)?(?:测点|监测点|检测点|采集点|传感器|感测器|探头|SHT3[015](?:-DIS(?:-[A-Z0-9.]+)?)?(?![0-9])|同型(?:号)?)/i)
      ??right.match(/^\s*(?:个通道|路|通道)(?=\s*(?:独立)?(?:RC|低通|分压|电阻分压|LED|干接点|按键|信号采集))/i);
    const short = right.match(/^\s*(?:颗|个)(?=[\s,。;、!?]|$)/);
    if (point || (pointPrefix && /^\s*(?:颗|个|[,。;!?]|$)/.test(right)) || ((operation || ordinal) && short)) {
      const suffix = point?.[0] ?? short?.[0] ?? "";
      if (operation) qty("delta", suffix, operation, /减|移除|去掉|删/.test(operation) ? -n : n);
      else qty("points", suffix, ordinal ?? pointPrefix);
      continue;
    }
    const order = left.match(/(?:首批|批量|采购|打样|订购|下单|试产|量产|先做|数量)(?:数量|生产|制作|采购|做|打样)?\s*(?:改[成为]|调整为|改到|为|:)?\s*$/)?.[0];
    const boards = right.match(/^\s*(?:片(?!机)|块|套|台|件|pcs)(?:板|PCB)?/i)?.[0];
    if (order || (boards && (n !== 1 || /片|pcs/i.test(boards)))) qty("batch", boards ?? "", order);
    else if (budget && /^\s*(?:[,。;!?]|$)/.test(right)) issues.add("请注明单板元器件预算的币种和单位。");
  }
  return { facts: facts.sort((a,b) => raw.indexOf(a.evidence) - raw.indexOf(b.evidence)), issues: [...issues] };
}
