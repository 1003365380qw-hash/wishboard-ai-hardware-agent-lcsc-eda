import test from "node:test";
import assert from "node:assert/strict";
import { extractQuantities } from "../src/wish/quantities.ts";

function parsed(raw: string) {
  const { facts, issues } = extractQuantities(raw);
  assert.deepEqual(issues, [], raw);
  for (const f of facts) assert.ok(f.evidence && raw.includes(f.evidence));
  return facts.map(f => [f.key, f.value]);
}

test("报名示例中的 3D 和单板不会被误认成数量", () => {
  assert.deepEqual(parsed("我想给现有的 3D 打印耗材干燥盒加个温湿度监测功能，不改外壳，单板元器件成本控制在 50 元以内。"),
    [["budgetCny", 50]]);
  assert.deepEqual(parsed("一块单片机板，I2C1 上的 SHT31 温湿度传感器，U1 引脚3，M3安装孔，地址0x44"), []);
  assert.deepEqual(parsed("温湿度传感器 SHT31-DIS"), []);
  assert.deepEqual(parsed("1个SHT31-DIS，低压双层板，I2C1总线"), [["points",1],["layers",2]]);
});

test("零件不触发批量确认，明确的零批量仍需核对", () => {
  assert.deepEqual(parsed("我不懂零件，用家裡的充電寶行嗎？"), []);
  assert.deepEqual(parsed("采购零件，首批10件"), [["batch",10]]);
  for (const s of ["首批零件", "先做0件"]) assert.ok(extractQuantities(s).issues.length);
});

test("区分采购批量、单板预算和结构件尺寸", () => {
  assert.deepEqual(parsed("我想做一塊溫濕度採集板，保留原外殼，預算 50 元，預計先做 100 片"),
    [["budgetCny",50],["batch",100]]);
  assert.deepEqual(parsed("首批100块，预算50元"), [["batch",100],["budgetCny",50]]);
  assert.deepEqual(parsed("首批 1,000 片，单板器件不要超过50元"), [["batch",1000],["budgetCny",50]]);
  assert.deepEqual(parsed("外壳尺寸 70x45mm"), []);
  for (const s of ["沒有安裝孔", "没有安装孔", "没开孔", "無需固定孔"])
    assert.deepEqual(parsed(s), [["holes",0]], s);
  assert.deepEqual(parsed("原外殼70×45毫米，OLED 128x64，60×35 mm、2层、两个安装孔"),
    [["boardMm","60x35"],["layers",2],["holes",2]]);
});

test("口语里的块钱按每台、每板与采购批量分别核对，不能混算",()=>{
  for(const s of ["50塊包含所有成本","50块全包","五十元含全部費用","整機成本不超過50元","每台成品￥50","50块包括外壳和组装",
    "全部算在50块里","50塊是含全部的","成本50塊是包含所有成本"])
    assert.deepEqual(parsed(s),[["productBudgetCny",50]],s);
  assert.deepEqual(parsed("首批50塊板，整機全包80.5塊，單板器件預算20元"),
    [["batch",50],["productBudgetCny",80.5],["budgetCny",20]]);
  assert.deepEqual(parsed("再加一個測點，整機預算上限120元"),[["delta",1],["productBudgetCny",120]]);
  assert.deepEqual(parsed("首批50块，单板预算50块，50块全包"),[["batch",50],["budgetCny",50],["productBudgetCny",50]]);
  for(const s of ["整機約50元","50美元全包","整批50元全包","整机不少于50元","每台30到50元","整机预算-1元"]){
    const {facts,issues}=extractQuantities(s);
    assert.deepEqual(facts,[],s);
    assert.ok(issues.length,s);
  }
});

test("繁体、全角和混合单位均保留完整原文证据", () => {
  const raw = "雙層單片機，６cm × 35毫米，２個 M3 安裝孔，Type-C 5 V，兩顆 SHT31-DIS，首批五十塊，預算不超過￥４９．５。";
  assert.deepEqual(parsed(raw), [
    ["layers",2],["boardMm","60x35"],["holes",2],["voltageV",5],["points",2],["batch",50],["budgetCny",49.5]
  ]);
  assert.equal(extractQuantities(raw).facts[1].evidence, "６cm × 35毫米");
});

test("相对增减、指定总数和序号互不混淆", () => {
  for (const [s,key,value] of [
    ["再加一个测点","delta",1], ["再增加兩顆 SHT31-DIS","delta",2], ["減少一個測點","delta",-1],
    ["增加第二个测点","points",2], ["三颗同型","points",3], ["测点改为两个","points",2],
    ["两颗 SHT31 温湿度传感器","points",2], ["SHT31-DIS 兩顆","points",2], ["雙測點","points",2]
  ] as const) assert.deepEqual(parsed(s),[[key,value]],s);
});

test("同值去重，有分歧的明确数值交上游复核", () => {
  assert.deepEqual(parsed("60×35 mm，6cm x 3.5cm，不需要安装孔，首批100片，3.3V，5V"),
    [["boardMm","60x35"],["holes",0],["batch",100],["voltageV",3.3],["voltageV",5]]);
  assert.deepEqual(parsed("双层PCB60*35mm，孔位四個，首批 1 块，BOM50元"),
    [["layers",2],["boardMm","60x35"],["holes",4],["batch",1],["budgetCny",50]]);
  assert.deepEqual(parsed("六十乘三十五毫米、采购一百零八片、50元内、两个安装孔"),
    [["boardMm","60x35"],["batch",108],["budgetCny",50],["holes",2]]);
});

test("明确的电压选项需完整保留；电压范围或缺失单位的选项需追问", () => {
  for (const s of ["输入 5V 或 3.3V","輸入５Ｖ或者３．３Ｖ","5V/3.3V","5伏 或 3.3伏"])
    assert.deepEqual(parsed(s),[["voltageV",5],["voltageV",3.3]],s);
  assert.deepEqual(parsed("Type-C 输入 5V/2A"),[["voltageV",5]]);
  for (const s of ["5V~12V","5V 或 12","5V 至 12 V","5伏到12伏","5-12V","5 或 12V","3.3V～5V"]) {
    const {facts,issues}=extractQuantities(s);
    assert.deepEqual(facts,[],s);
    assert.ok(issues.some(q=>q.includes("输入电压")),s);
  }
});

test("明确改批量时保留完整证据，支持省略单位和改为单件", () => {
  for (const s of ["首批改為200片", "首批調整為兩百塊", "首批改成200", "采购数量改为200片"]) {
    assert.deepEqual(parsed(s),[["batch",200]],s);
    assert.equal(extractQuantities(s).facts[0].evidence,s);
  }
  assert.deepEqual(parsed("首批改為一塊"),[["batch",1]]);
  assert.deepEqual(parsed("第三個測點也接在 I2C1，首批改為200片"),[["points",3],["batch",200]]);
});

test("总价、非人民币及模糊报价不作为单板预算", () => {
  for (const s of ["总预算 500 元","整批100元","總額一千元","预算10美元","USD 20","$5","預算約五十元",
    "30到50元","预算30元至50元","至少20元","预算50元左右","预算50","预算-1元","预算0元"]) {
    const {facts,issues}=extractQuantities(s);
    assert.deepEqual(facts,[],s);
    assert.ok(issues.length,s);
  }
});

test("缺失单位和不合法的数值需明确追问", () => {
  for (const s of ["板框 60×35", "0mm x 35mm","0层","首批0片","1.5个测点","两三颗传感器","从原板新增一个安装孔"]) {
    const {facts,issues}=extractQuantities(s);
    assert.deepEqual(facts,[],s);
    assert.ok(issues.length,s);
  }
});
