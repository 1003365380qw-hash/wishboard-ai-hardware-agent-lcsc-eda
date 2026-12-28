import { isShtDis, planAddresses } from "../address.ts";
import { extractLocal, moving, simplify } from "./local.ts";
import {concept, extraFacts, scopeIssue, startsProduct} from "./ideas.ts";
import { isField, keys, labels, numbers, type Brief, type Extraction, type Fact, type Field, type Fields, type State } from "./types.ts";
import {isReadOnly} from "../../skills/wishboard-hardware/scripts/protocol.ts";

export function emptyState(project:string):State {
  return {schema:"wishboard-intake/v1",project,revision:0,fields:{},locks:[],sources:{}};
}

export function validValue(key:Field, value:unknown) {
  if (numbers.has(key)) return typeof value==="number" && Number.isFinite(value)
    && value <= Number.MAX_SAFE_INTEGER && (value>0 || (key==="holes" && value===0))
    && (key==="rhErrorPct" ? value<=100 : key==="budgetCny" || key==="productBudgetCny" || key==="voltageV" || Number.isSafeInteger(value));
  if (typeof value!=="string" || !value.trim() || value.length>2000) return false;
  if (key==="boardMm") return /^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/.test(value) &&
    value.split("x").every(n=>Number(n)>0 && Number.isFinite(Number(n)));
  return true;
}

// 安装孔可以分轮说明。后续只修改孔径时保留之前的孔距，反之亦然。
function mountingParts(value:string) {
  const s=simplify(value);
  const parts=[];
  if (/孔径|直径/.test(s)) parts.push("diameter");
  if (/孔距|孔心距|中心距|间距|坐标|图纸|附件/.test(s)) parts.push("location");
  return parts;
}

function questionsFor(f:Fields) {
  const questions:string[]=[];
  if (!f.function) questions.push("你希望产品在什么情况下执行什么动作？");
  if (!f.points && (f.sensor || /监测|采集|测量|感测|传感|温度|湿度|光照|土壤/.test(simplify(String(f.function)))))
    questions.push("一块板需要几个测点？例如 1 个测点。");
  if (!f.outputs && !/呼吸灯|分压/.test(String(f.function)))
    questions.push("怎么看结果？例如串口输出、OLED 显示，或无需输出。");
  if (!f.power) questions.push("打算怎么供电？例如 Type-C 供电。");
  else if (!f.voltageV) questions.push("输入电压是多少？例如 5 V。");
  if (!f.boardMm) questions.push("电路板可用的长和宽是多少？例如板框 60 × 35 mm。");
  if (f.holes==null) questions.push("怎么固定？例如无安装孔，或 2 个安装孔并说明孔径和孔距。");
  else if (f.holes) {
    const given=mountingParts(String(f.mounting));
    if(!given.includes("diameter")) questions.push("安装孔的孔径是多少？例如孔径 3 mm。");
    if(!given.includes("location")) questions.push("请说明孔位坐标、孔距或对应的结构图纸。");
  }
  if (!f.layers) questions.push("能用双层板吗？可回复“双层板”。");
  else if (Number(f.layers)<2||Number(f.layers)>32||Number(f.layers)%2) questions.push("嘉立创原生铜层配置支持 2 至 32 的偶数层，请确认叠层。");
  if (!f.budgetCny) questions.push(f.productBudgetCny?"已记录整机成本目标。单独核算电路板器件时，最多可分配多少元？":"单板元器件预算上限是多少元？不含制板和贴装。");
  if (isShtDis(f.sensor) && Number(f.points)>1 && !f.bus)
    questions.push("这些 "+f.sensor+" 是否共用一条 I²C 总线？例如共用 I2C1。");
  return questions;
}

// Questions are a conversation aid. Keep one question per missing decision,
// and collapse different phrasings that ask for the same engineering input.
export function dedupeQuestions(items:string[],limit=5){
  const seen=new Set<string>(),out:string[]=[];
  for(const raw of items){
    const q=String(raw).trim();
    if(!q)continue;
    const s=simplify(q).replace(/\s+/g,"");
    const key=/供电|电源|输入电压/.test(s)?"power":
      /测点|几个.*点|传感器数量|探头数量/.test(s)?"sensing":
      /怎么看|输出|显示|结果/.test(s)?"output":
      /板框|长和宽|板子尺寸/.test(s)?"board":
      /孔距|孔位|坐标/.test(s)?"hole-location":
      /孔径|直径/.test(s)?"hole-diameter":
      /安装孔|固定/.test(s)?"mounting":
      /层数|层板/.test(s)?"layers":
      /预算|成本|价格|单板器件/.test(s)?"budget":s.replace(/[，。？?、:：]/g,"").slice(0,80);
    if(seen.has(key))continue;
    seen.add(key);out.push(q);
    if(out.length>=limit)break;
  }
  return out;
}

// 只有在输入明确包含型号、数量和总线时才做静态地址预检。三个已足以证明冲突。
function addressesFor(f:Fields) {
  if (!isShtDis(f.sensor) || !f.points || !/^I2C\d*$/.test(String(f.bus))) return;
  return planAddresses({devices:Array.from({length:Math.min(3,Number(f.points))},(_,i)=>({
    id:"U"+(i+1),bus:f.bus,model:f.sensor,
  }))});
}

const scopeUnclear=(raw:string)=>/(?:成本|预算|[费費]用|价格|单价)[^,、。;]{0,18}(?:,\s*(?:[费費]用|成本|预算)?(?:[范範][围圍]|口径))?(?:待[确確]认|未明[确確]|尚未[确確]认|未定|待[澄釐]清)/.test(simplify(raw));
// Older notes may combine cost and unrelated requirements in a single item.
// Remove only a self-contained, provisional cost clause.
function clearPendingCost(notes:string){
  return notes.split("、").map(item=>{
    if(!scopeUnclear(item))return item;
    return item.replace(/(^|[，,；;])\s*(?:成本|[预預]算|[费費]用|[价價]格|[单單][价價])[^，,；;]{0,18}?(?:[，,]\s*(?:[费費]用|成本|[预預]算)?(?:[范範][围圍]|口[径徑]))?(?:待[确確][认認]|未明[确確]|尚未[确確][认認]|未定|待[澄釐]清)(?=[，,；;。]|$)/g,"")
      .replace(/^[，,；;。]\s*/,"").trim();
  }).filter(Boolean).join("、");
}

// The model may resolve ambiguous price language from the conversation. It
// cannot supply a number, change an explicit unit or reinterpret an order.
function clarifyMoney(text:string,local:Extraction,model:Extraction){
  const s=simplify(text);
  if(/批量|首批|下单|[订訂]购|采购|先做|打样|生产|试产|量产|数量|整批|总价|总额|单板|每板|器件|BOM|PCB|块\s*\S{0,3}板|(?:做|買|买|订|訂|要)\s*\d+\s*块/i.test(s))return;
  const prices=model.facts.filter(a=>a.key==="budgetCny"||a.key==="productBudgetCny");
  if(prices.length!==1||model.facts.some(f=>f.key==="batch"))return;
  const price=prices[0];
  const candidates=local.facts.filter(f=>(f.key==="batch"||f.key==="budgetCny")&&
    f.value===price.value&&price.evidence.includes(f.evidence)&&/(?:块钱?|元|人民币|CNY|RMB)$/i.test(simplify(f.evidence)));
  if(candidates.length!==1||local.facts.some(f=>f.key==="productBudgetCny"))return;
  const amount=candidates[0];
  if(amount.key===price.key)return;
  amount.key=price.key;
  amount.evidence=price.evidence;
}

function confirmInterpretation(f:Fact){
 const {key,value}=f;
 const units:Record<string,string>={points:"个",delta:"个测点",voltageV:" V",holes:"个",boardMm:" mm",layers:"层",batch:"块",
   rhErrorPct:"%RH",minFlashKB:" KB",budgetCny:"元人民币",productBudgetCny:"元人民币"};
 const label=key==="delta"?"测点变化量":key==="lock"?"锁定项":labels[key];
 const proposed=key==="productBudgetCny"?"每台整机所有费用合计不超过 "+value+" 元人民币":
   label+"是 "+value+(units[key]??"");
 const text=simplify(f.evidence);
 const digits=text.match(/\d+(?:\.\d+)?/g)??[];
 if(typeof value==="number"&&digits.length&&!digits.some(n=>Number(n)===value))
   return {key,question:"你提到的「"+f.evidence+"」是指"+label+"吗？"};
 const allIn=key==="productBudgetCny"&&Number(value)>0&&
   /(?:全包|包了?所有|所有成本|整机|全部费用)/.test(text)&&
   !/美元|港[币幣]|台[币幣]|[美欧日]元|整批|采购|首批|单板|每板|数量|[块片個个]板|[分钟天瓦伏]|[$€]/.test(text)&&
   digits.join(",")===String(value);
 return {key,question:"我理解为"+proposed+"，是这个意思吗？",
   ...(allIn?{reply:"确认每台整机总成本不超过"+value+"元人民币，包含所有费用。"}:{})};
}

function collect(text:string, prior:State, model?:Extraction) {
  const confirmations:NonNullable<Brief["confirmations"]>=[];
  const local=extractLocal(text,prior);
  // The model sometimes collapses a concrete first-turn product into the
  // generic labels used by the starter plan. Keep the local product identity
  // extracted from the original sentence so later renderers can distinguish
  // the project without changing an existing revision.
  const inferredIdentity=!prior.revision
    ? extraFacts(text,prior,local.facts).filter(f=>f.key==="product"||f.key==="function")
    : [];
  if(!model?.advice) local.facts.push(...extraFacts(text,prior,local.facts));
  else {
    // 型号、数量、锁定及电气条件继续复核，语义和本轮设计决策交给模型。
    local.facts=local.facts.filter(f=>{
      if(["product","function","features"].includes(f.key))return false;
      // Listing the battery in an all-in price doesn't replace a known supply.
      if(f.key==="power"&&prior.fields.power&&f.value==="电池"&&
         /(?:含|包括|算上|全包).{0,12}电池/.test(simplify(f.evidence))&&
         !model.facts.some(m=>m.key==="power"))return false;
      return true;
    });
    clarifyMoney(text,local,model);
    // An open cost-scope question is not a commitment to a PCB-only budget.
    if(!/(?:单板|每板|板上元件|器件预算|BOM)/i.test(simplify(text))&&
       [...model.issues,...(model.advice.questions??[])].some(q=>scopeUnclear(q)||/整机.*(?:单板|元件)|单板.*整机/.test(simplify(q)))&&
       !model.facts.some(f=>f.key==="budgetCny"))
      local.facts=local.facts.filter(f=>f.key!=="budgetCny");
    if(!prior.revision) local.facts.push(...inferredIdentity);
  }
  // 多功能需求优先保留原用途，附加功能随本轮 features 一并记录。
  const functions=local.facts.filter(v=>v.key==="function");
  if(functions.length>1 && functions.some(f=>f.value==="温湿度监测"||f.value==="土壤水分监测"))
    local.facts=local.facts.filter(v=>v.key!=="function"||v.value==="温湿度监测"||v.value==="土壤水分监测");
  if(/(?:CO[2₂]|二氧化碳|光照|气压|烟雾|红外|土壤|加速度).{0,5}传感器/i.test(simplify(text)))
    local.facts=local.facts.filter(f=>f.key!=="delta");
  const issues=new Set(local.issues);
  const facts=local.facts.map(f=>({...f,engine:"local" as Brief["engine"]}));
  if (model) {
    for (const issue of model.issues) issues.add(issue);
    for (const f of model.facts) {
      if(!text.includes(f.evidence) || !f.evidence) throw Error("未找到模型事实的原文依据");
      const inferred=inferredIdentity.find(a=>a.key===f.key);
      if(inferred&&["智能硬件原型","硬件样机","监测并提示状态","监测状态"].includes(String(f.value))) continue;
      const existing=local.facts.filter(a=>a.key===f.key);
      if (f.key==="lock") {
        if(!isField(f.value)) throw Error("锁定目标无效");
      } else if (numbers.has(f.key) || f.key==="boardMm") {
        // A verified all-in price cannot simultaneously prove a board count or a BOM limit.
        if((f.key==="batch"||f.key==="budgetCny")&&!existing.length&&
           local.facts.some(a=>a.key==="productBudgetCny"&&a.value===f.value&&
             (a.evidence.includes(f.evidence)||f.evidence.includes(a.evidence))))continue;
        // 数量由原文重新计算，模型不能单独指定价格、数量或单位。
        if(!existing.some(a=>a.value===f.value) && !(
            f.key==="points" && local.facts.some(a=>a.key==="delta" && prior.fields.points!=null &&
              Number(prior.fields.points)+Number(a.value)===f.value))){
          const confirm=confirmInterpretation(f);
          if(!issues.has(confirm.question))confirmations.push(confirm);
          issues.add(confirm.question);
        }
        continue;
      } else if (f.key==="outputs" || f.key==="excludeOutputs") {
        // 确保模型不能把本地已明确排除的输出重新加回来。
        if(local.facts.some(a=>a.key==="outputs" || a.key==="excludeOutputs")) continue;
      } else if (["mcu","sensor","requireParts","excludeParts"].includes(f.key)) {
        if(existing.length || local.facts.some(a=>a.key==="excludeParts" &&
            String(f.value).toUpperCase().startsWith(String(a.value)))) continue;
      } else if (existing.length && f.key!=="features" && f.key!=="function" && f.key!=="product") {
        continue;
      }
      if (["function","product"].includes(f.key)) {
        for(let i=facts.length-1;i>=0;i--) {
          const a=facts[i];
          if(a.key===f.key && a.engine==="local" && (f.key!=="features" || f.evidence.includes(a.evidence)))
            facts.splice(i,1);
        }
      }
      facts.push({...f,engine:"codex"});
    }
  }
  return {facts,issues,confirmations};
}

// Explicit edits to known quantities can be blocked before spending model quota.
// Leave suggestions, questions and ambiguous wording to the normal dialogue.
export function lockedEdit(prior:State,text:string,unlock:Field[]=[]){
  if(!prior.locks.length||unlock.length)return;
  const s=simplify(text);
  if(!/改[成为為到]|调整[为到]|换[为成]|設為|设为/.test(s)||
    /[?？]|如果|假[如设設]|可否|建议|建議|能否|怎么|怎麼|如何|影响|影響|是否|可以|吗|嗎|不[要改]|别|別|保持|先看/.test(s))return;
  const edits=extractLocal(text,prior).facts.filter(f=>isField(f.key)&&prior.locks.includes(f.key)&&
    (numbers.has(f.key)||f.key==="boardMm")&&prior.fields[f.key]!==undefined&&prior.fields[f.key]!==f.value);
  if(!edits.length)return;
  const run=analyze(prior,text);
  if(run.brief.status==="blocked"&&run.brief.conflicts.some(c=>c.includes("已锁定")))return {...run,unlocked:[] as Field[]};
}

export function analyze(prior:State, text:string, model?:Extraction, unlock:Field[]=[]):
    {brief:Brief,state:State} {
  if (!text.trim() || text.length>2000) throw Error("请提供 1 至 2000 个字符的硬件需求");
  if(model?.advice&&isReadOnly(model.advice.intent)){
    if(unlock.length||model.facts.length)throw Error("只读请求不能修改或解锁需求");
    return {state:structuredClone(prior),brief:{project:prior.project,revision:prior.revision,text,engine:"codex",
      advice:model.advice,...(model.advice.design?{design:model.advice.design}:{}),fields:prior.fields,locks:prior.locks,changes:[],status:"needs_input",
      conflicts:[],suggestions:[],questions:[]}};
  }
  const {facts,issues,confirmations}=collect(text,prior,model);
  const conflicts=new Set<string>(), suggestions=new Set<string>();
  const fields:Fields={...prior.fields};
  const locks=new Set(prior.locks);
  const sources={...prior.sources};
  const inputs=new Map<Field, (Fact & {engine:Brief["engine"]})[]>();
  const proposed=prior.revision+1;
  const simplified=simplify(text);
  if(startsProduct(prior,text,!!model?.advice)){
    conflicts.add("识别到不同产品，已保留当前项目。请新建项目后发送这条需求。");
  }
  for (const key of unlock) {
    if(!prior.locks.includes(key)) conflicts.add(labels[key]+"未锁定，无法解锁。");
    locks.delete(key);
  }
  if (/解锁|取消锁定|解除锁定/.test(simplified))
    conflicts.add("解锁需要在命令行明确指定 --unlock 字段名，请将本句改为具体修改要求。");

  for(const f of facts) {
    if(f.key==="lock") {
      if(isField(f.value)) locks.add(f.value);
      continue;
    }
    let key=f.key, value=f.value;
    if(key==="delta") {
      if(prior.fields.points==null) {
        issues.add("没有原测点数量，请明确改动后的测点总数。");
        continue;
      }
      key="points";
      value=Number(prior.fields.points)+Number(value);
    }
    if(!isField(key) || !validValue(key,value)) {
      conflicts.add("无效的需求值，请核对「"+f.evidence+"」。");
      continue;
    }
    if(!inputs.has(key)) inputs.set(key,[]);
    inputs.get(key)!.push({...f,key,value});
  }

  for(const [key,list] of inputs) {
    if(key==="product"&&model?.advice&&prior.fields.product&&list.some(f=>f.value!==prior.fields.product)
      &&!/(?:改名|更名|命名|项目名|产品名|名称改)/.test(simplified)){
      if(model.advice.intent==="revise"&&inputs.size>1)continue;
      conflicts.add("当前项目已保留。要另做一款产品，请使用「新建项目」或明确说「新建项目」。");
      continue;
    }
    const values=[...new Set(list.map(f=>f.value))];
    const first=list[0];
    let value=first.value;
    if (key==="outputs" || key==="excludeOutputs" || key==="features" || key==="controls" || key==="mounting" ||
        key==="excludeParts" || key==="requireParts") {
      const append=key==="features" || key==="excludeOutputs" || key==="excludeParts" ||
        (key==="requireParts" && !/改用|改成|换成|改为/.test(simplified)) ||
        (key==="outputs" && /加|另|同时|也要|还要/.test(simplified));
      let original=append && fields[key] ? String(fields[key]).split("、") : [];
      if(key==="mounting" && fields.mounting) {
        const replacing=mountingParts(values.join("、"));
        original=String(fields.mounting).split("、").filter(v=>!mountingParts(v).some(k=>replacing.includes(k)));
      }
      value=[...new Set([...original,...values])].join("、");
    } else if(values.length>1) {
      conflicts.add(labels[key]+"出现多个值（"+values.join("、")+"），请只指定一个。");
      continue;
    }
    const old=prior.fields[key];
    if(value===old) continue;
    if (locks.has(key) && ["connector","indicator","enclosure","traces","mounting","boardMm"].includes(key)
        && list.some(f=>moving(f.evidence))) locked(key);
    fields[key]=value;
    sources[key]={engine:first.engine,revision:proposed,
      evidence:list.length===1 ? first.evidence : text};
  }

  if(inputs.has("productBudgetCny")){
    // Older conversations could store a provisional amount as the board budget.
    // Only retire that guess if the original scope was explicitly unresolved.
    const oldNotes=String(prior.fields.features??"");
    const oldPrice=simplify(prior.sources.budgetCny?.evidence??"");
    const provisional=oldNotes.split("、").some(item=>scopeUnclear(item)&&item.includes(String(prior.fields.budgetCny)));
    if(provisional&&scopeUnclear(oldNotes)&&!inputs.has("budgetCny")&&prior.fields.budgetCny!==undefined&&
       !locks.has("budgetCny")&&!/单板|每板|器件|BOM/i.test(oldPrice)){
      delete fields.budgetCny;delete sources.budgetCny;
    }
    if(!locks.has("features")&&scopeUnclear(oldNotes)&&fields.features){
      const rest=clearPendingCost(String(fields.features));
      if(rest)fields.features=rest;
      else {delete fields.features;delete sources.features;}
    }
  }
  function locked(key:Field) {
    const old=prior.fields[key];
    conflicts.add(labels[key]+"已锁定"+(old!==undefined?"为 "+old:"")+"，不能按本次要求改动。");
    suggestions.add("若确实需要修改，请在对话框的「约束」中勾选"+labels[key]+"后重试。命令行可用 --unlock "+key+"。");
  }
  // “不要 OLED”移除已选显示；后续重新指定 OLED 则撤销排除。同行自相矛盾时整轮拒绝。
  for(const [from,to] of [["outputs","excludeOutputs"],["excludeOutputs","outputs"],
    ["sensor","excludeParts"],["mcu","excludeParts"],["requireParts","excludeParts"],
    ["excludeParts","requireParts"],["excludeParts","sensor"],["excludeParts","mcu"]] as const) {
    if(!inputs.has(from) || !fields[to]) continue;
    const remove=new Set(inputs.get(from)!.flatMap(f=>String(f.value).split("、")));
    const old=String(fields[to]).split("、");
    const remaining=old.filter(s=>!remove.has(s));
    if(remaining.length===old.length) continue;
    if(inputs.get(to)?.some(f=>remove.has(String(f.value)))) {
      conflicts.add("同一项既被要求又被排除，请确认"+labels[to]+"。");
    } else if(remaining.length) {
      fields[to]=remaining.join("、");
      sources[to]={engine:inputs.get(from)![0].engine,revision:proposed,evidence:text};
    } else {delete fields[to]; delete sources[to];}
  }
  if (String(fields.outputs).includes("无需输出、") || String(fields.outputs).includes("、无需输出"))
    conflicts.add("同时要求输出和无需输出，请确认。");
  const excluded=new Set(String(fields.excludeOutputs??"").split("、"));
  for(const [label,key] of [["蜂鸣器","buzzer"],["无线通信","wireless"],["本地显示","display"],["灯光提示","led"],["串口","uart"]]){
    if(excluded.has(label)&&(model?.advice?.design?.blocks.some(b=>b.key===key)??model?.advice?.blocks.includes(key)))
      conflicts.add("候选方案包含已排除的"+label+"，已停止改动。");
  }
  if(fields.holes===0 && fields.mounting) {
    if(inputs.has("mounting") || locks.has("mounting")) conflicts.add("无安装孔与现有孔位要求冲突。");
    else { delete fields.mounting; delete sources.mounting; }
  }
  if (isShtDis(fields.sensor) && fields.bus && !/^I2C\d*$/.test(String(fields.bus)))
    issues.add("当前仅支持按一条 I²C 总线核对传感器地址，请说明总线。");

  const addresses=addressesFor(fields);
  if(addresses && !addresses.ok) {
    conflicts.add(addresses.message);
    addresses.suggestions.forEach(s=>suggestions.add(s));
  }
  if(!model?.advice&&!facts.length && !unlock.length && !issues.size && prior.revision)
    issues.add("还没确定这次要改哪项功能。可以描述具体动作，或切换到 Codex 分析。");
  const changed=keys.filter(k=>fields[k]!==prior.fields[k]);
  for (const key of unlock) {
    if(!changed.includes(key)) conflicts.add("请在解锁时明确给出"+labels[key]+"的新要求。");
  }
  for (const key of changed) if(locks.has(key) && prior.fields[key]!==undefined) locked(key);
  const changes=changed.map(key=>({key,before:prior.fields[key]??null,after:fields[key]??null}));
  const design=model?.advice?.design;
  if(prior.design&&!design)conflicts.add("本次修改缺少更新后的电路设计，已保留原版。请用工程 Agent 重新提交。");
  if(design?.board){
    const [w,h]=String(fields.boardMm).split("x").map(Number);
    if(fields.boardMm&&(w!==design.board.widthMm||h!==design.board.heightMm))conflicts.add("电路设计与已确认板框尺寸不符。");
    if(fields.layers&&fields.layers!==design.board.layers)conflicts.add("电路设计与已确认板层数不符。");
  }
  const blocked=conflicts.size>0;
  const boardQuestions=questionsFor(fields);
  const interfaceDraft=model?.advice&&boardQuestions.length&&
    (model.advice.questions?.length||model.advice.schematicReady&&
      model.advice.blocks.some(k=>!["mcu","power","usb","battery"].includes(k)));
  const plan=design||scopeIssue(fields,text)||interfaceDraft?concept(fields,model?.advice):undefined;
  const initialChoice=!!(plan?.needsPurpose&&!fields.function&&!model?.advice);
  const clarification=initialChoice&&plan?[plan.todo[0]]:[...issues,...(plan?.todo??[])];
  // A model response already contains its own prioritized questions. Do not
  // append generic board prompts to it. Local extraction keeps the broader
  // fallback for users who have not enabled a model.
  const modelQuestions=model?.advice?.questions??(model?.advice?.question?[model.advice.question]:[]);
  const candidates=model?.advice
    ? [...issues,...modelQuestions].filter(q=>!/(板框|长和宽|安装孔|孔距|孔径|层板)/.test(q))
    : initialChoice&&plan?[plan.todo[0]]:[...clarification,...boardQuestions];
  const questions=blocked?[]:dedupeQuestions(candidates,model?.advice?3:12);
  const state:State=blocked?prior:{...prior,revision:proposed,fields,locks:[...locks],sources,...(design?{design}:{})};
  return {state,brief:{
    project:state.project,revision:state.revision,text,engine:model?"codex":"local",
    ...(!blocked&&confirmations.length?{confirmations}:{}),
    ...(model?.advice&&!blocked?{advice:model.advice}:{}),
    ...(design&&!blocked?{design}:{}),
    fields:state.fields,locks:state.locks,changes,status:blocked?"blocked":questions.length?"needs_input":"ready_for_review",
    conflicts:[...conflicts],suggestions:[...suggestions],questions,addresses,...(plan&&!blocked?{plan}:{}),
  }};
}
