// Resolve the product profile from the complete current revision. Older runs
// may contain a generic product/function field while the original brief still
// names the real product, so the brief and project name are part of the input.
export function productSource(run) {
  const state=run?.state??run??{};
  const fields=state.fields??run?.fields??{};
  const plan=run?.brief?.plan??run?.plan??{};
  return [
    state.project,run?.project,run?.brief?.project,run?.brief?.text,
    plan.title,fields.product,fields.function,fields.features,fields.outputs,
    fields.enclosure,fields.controls
  ].filter(Boolean).join(" ").normalize("NFKC");
}

export function classifyProduct(run) {
  const text=productSource(run);
  if(/台灯|臺燈|门口灯|門口燈|占用灯|佔用燈|暗房|灯具|燈具|照明|夜灯|夜燈|壁灯|壁燈/.test(text))return "light";
  if(/门窗|門窗|开合|開合|磁簧|门磁|門磁|窗磁/.test(text))return "sensor";
  if(/水杯|保温杯|保溫杯|随行杯|隨行杯|杯盖|杯蓋|饮水杯|飲水杯/.test(text))return "cup";
  if(/喂食|餵食|投饵|投餌|投喂|投餵|出粮|出糧/.test(text))return "feeder";
  if(/浇水|澆水|灌溉|花盆|花盆|土壤|植物|盆栽|绿植|綠植/.test(text))return "plant";
  if(/滴水|滴数|滴數|手冲|手沖|计数器|計數器|闹钟|鬧鐘|閙钟|闹铃|鬧鈴|时钟|時鐘|計時器|计时器|倒计时|倒計時/.test(text))return "clock";
  if(/电子秤|電子秤|厨房秤|廚房秤|磅秤|称重器|稱重器/.test(text))return "scale";
  if(/尾灯|尾燈|车灯|車燈/.test(text))return "light";
  return "case";
}
