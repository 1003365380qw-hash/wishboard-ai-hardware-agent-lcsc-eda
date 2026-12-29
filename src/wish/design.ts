export type DesignParam = {key:string,value:string};

export type DesignBlock = {
  id:string;
  key:string;
  title:string;
  interfaces:string[];
  parameters?:DesignParam[];
};

export type DesignRail = {
  name:string;
  kind:"input"|"logic"|"load"|"ground";
  voltageV?:number;
  maxCurrentmA?:number;
};

export type DesignNet = {
  name:string;
  purpose:string;
  endpoints:string[];
  rail?:string;
};

export type DesignTest = {
  id:string;
  name:string;
  stimulus:string;
  observe:string;
  criterion:string;
  probe?:{drive:string,sense:string,volts:number,atMs:number,minV:number,maxV:number};
};

export type DesignPlacement = {
  ref:string;
  xMm:number;
  yMm:number;
  rotationDeg:number;
  side:"top"|"bottom";
};

export type DesignRoute = {
  net:string;
  layer:number;
  widthMm:number;
  points:{xMm:number,yMm:number}[];
};

export type DesignComponent = {
  id:string;
  role:string;
  kind:string;
  model?:string;
  package?:string;
  block?:string;
  lcsc?:string;
  valueSI?:number;
  pinMap?:{pin:string,port:string}[];
  interfaces?:string[];
  reason?:string;
  status:"candidate"|"selected"|"unverified"|"excluded";
};

export type DesignDecision = {
  id:string;
  choice:string;
  reason:string;
  basis?:string[];
  confidence:"low"|"medium"|"high";
  needsApproval:boolean;
};

export type DesignConstraint = {
  id:string;
  kind:"electrical"|"mechanical"|"thermal"|"emi"|"manufacturing"|"software"|"other";
  expression:string;
  severity:"informational"|"warning"|"blocking";
};

export type DesignAction = {
  id:string;
  kind:"add_block"|"choose_component"|"connect_net"|"set_constraint"|"place_component"|"route_net"|"simulate"|"review";
  target:string;
  payload?:string;
  requiresApproval:boolean;
};

export type DesignBoard = {
  widthMm:number;
  heightMm:number;
  layers:number;
  placements?:DesignPlacement[];
  routes?:DesignRoute[];
  constraints?:string[];
};

export type AiDesign = {
  version:1;
  title:string;
  purpose:string;
  blocks:DesignBlock[];
  rails:DesignRail[];
  nets:DesignNet[];
  tests:DesignTest[];
  board?:DesignBoard;
  components?:DesignComponent[];
  decisions?:DesignDecision[];
  assumptions?:string[];
  constraints?:DesignConstraint[];
  actions?:DesignAction[];
  extensions?:Record<string,string|number|boolean>;
};

const text=(value:unknown,field:string,max=240):string=>{
  if(typeof value!=="string"||!value.trim()||value.length>max||/[\u0000-\u001f\u007f]/.test(value))
    throw Error("AI 设计字段无效："+field);
  return value.trim();
};
const id=(value:unknown,field:string)=>{
  const out=text(value,field,48);
  if(!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(out))throw Error("AI 设计标识符无效："+field);
  return out;
};
const list=(value:unknown,field:string,max:number):unknown[]=>{
  if(!Array.isArray(value)||value.length>max)throw Error("AI 设计列表无效："+field);
  return value;
};
const finite=(value:unknown,field:string,min=0,max=1e6)=>{
  if(typeof value!=="number"||!Number.isFinite(value)||value<min||value>max)throw Error("AI 设计数值无效："+field);
  return value;
};
const unique=(values:string[],field:string)=>{
  if(new Set(values).size!==values.length)throw Error("AI 设计存在重复标识："+field);
  return values;
};

const choice=(value:unknown,field:string,values:string[])=>{
  if(typeof value!=="string"||!values.includes(value))throw Error("AI 设计选项无效："+field);
  return value;
};

function params(value:unknown):DesignParam[]{
  return list(value??[],"block.parameters",16).map((raw,index)=>{
    const p=raw as Record<string,unknown>;
    if(!p||typeof p!=="object")throw Error("AI 设计参数无效");
    return {key:text(p.key,"block.parameters["+index+"].key",64),value:text(p.value,"block.parameters["+index+"]",120)};
  });
}

export function validateDesign(raw:unknown,ready=false):AiDesign|undefined{
  if(raw===undefined||raw===null)return;
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("AI 设计对象无效");
  const r=raw as Record<string,unknown>;
  if(r.version!==1)throw Error("AI 设计版本不支持");
  const blocks=list(r.blocks,"blocks",32).map((item,index)=>{
    const b=item as Record<string,unknown>;
    const heading=text(b.title,"blocks["+index+"]",120);
    const ordinal=String(index+1).padStart(2,"0");
    const title=heading.startsWith(ordinal+" ")?heading.slice(3).trim()||heading:heading;
    return {id:id(b.id,"blocks["+index+"]"),key:id(b.key,"blocks["+index+"]"),
      title,interfaces:unique(list(b.interfaces,"blocks["+index+"].interfaces",24).map((v,j)=>id(v,"blocks["+index+"].interfaces["+j+"]")),"block.interfaces"),
      ...(b.parameters===undefined?{}:{parameters:params(b.parameters)})};
  });
  unique(blocks.map(b=>b.id),"blocks");
  const rails=list(r.rails,"rails",16).map((item,index)=>{
    const v=item as Record<string,unknown>;
    const kind=v.kind;
    if(kind!=="input"&&kind!=="logic"&&kind!=="load"&&kind!=="ground")throw Error("AI 电源域无效");
    return {name:id(v.name,"rails["+index+"]"),kind,...(v.voltageV===undefined?{}:{voltageV:finite(v.voltageV,"rails.voltageV",0,1000)}),
      ...(v.maxCurrentmA===undefined?{}:{maxCurrentmA:finite(v.maxCurrentmA,"rails.maxCurrentmA",0,1e6)})};
  });
  unique(rails.map(r=>r.name),"rails");
  // Resolve declared ports, including dots in IDs, without splitting at an
  // arbitrary separator. A port is a terminal, never an extra net name.
  const ports=new Map<string,string>(),connected=new Set<string>();
  for(const block of blocks)for(const port of block.interfaces){
    const key=block.id+"."+port;
    if(ports.has(key))throw Error("网络端点存在歧义："+key);
    for(const separator of [".",":","/"])ports.set(block.id+separator+port,key);
  }
  const railIds=new Set(rails.map(r=>r.name));
  const nets=list(r.nets,"nets",128).map((item,index)=>{
    const n=item as Record<string,unknown>;
    const endpoints=list(n.endpoints,"nets["+index+"].endpoints",32).map((v,j)=>{
      const endpoint=text(v,"nets["+index+"].endpoints["+j+"]",97);
      const key=ports.get(endpoint);
      if(!key)throw Error("网络端点没有对应功能块或接口："+endpoint);
      if(connected.has(key))throw Error("网络端点重复连接："+key);
      connected.add(key);
      return key;
    });
    // A draft may contain an intentionally unfinished connection. Keep it in
    // the graph so the user can see and complete it. A production-ready
    // design still requires a real connection between at least two ports.
    if(endpoints.length<1)throw Error("网络至少需要一个端点："+String(n.name));
    if(ready&&endpoints.length<2)throw Error("网络至少需要两个端点："+String(n.name));
    const rail=n.rail===undefined?undefined:id(n.rail,"nets["+index+"].rail");
    if(rail&&!railIds.has(rail))throw Error("网络引用了未知电源域："+rail);
    return {name:id(n.name,"nets["+index+"]"),purpose:text(n.purpose,"nets["+index+"].purpose"),endpoints, ...(rail?{rail}:{})};
  });
  unique(nets.map(n=>n.name),"nets");
  if(nets.some(n=>n.name==="NC"||Object.hasOwn(Object.prototype,n.name)))throw Error("网络名称与保留标识冲突");
  const netIds=new Set(nets.map(n=>n.name));
  const tests=list(r.tests,"tests",32).map((item,index)=>{
    const t=item as Record<string,unknown>;
    let probe:DesignTest["probe"];
    if(t.probe!==undefined){
      const p=t.probe as Record<string,unknown>;
      const drive=id(p.drive,"probe.drive"),sense=id(p.sense,"probe.sense");
      if(!netIds.has(drive)||!netIds.has(sense)||drive===sense)throw Error("仿真激励和测量必须引用两个不同的已有网络");
      probe={drive,sense,volts:finite(p.volts,"probe.volts",-1000,1000),atMs:finite(p.atMs,"probe.atMs"),
        minV:finite(p.minV,"probe.minV",-1000,1000),maxV:finite(p.maxV,"probe.maxV",-1000,1000)};
      if(probe.minV>probe.maxV)throw Error("仿真测试电压区间无效");
    }
    return {id:id(t.id,"tests["+index+"]"),name:text(t.name,"tests["+index+"].name"),stimulus:text(t.stimulus,"tests["+index+"].stimulus"),
      observe:text(t.observe,"tests["+index+"].observe"),criterion:text(t.criterion,"tests["+index+"].criterion"),...(probe?{probe}:{})};
  });
  unique(tests.map(t=>t.id),"tests");
  const components=r.components===undefined?undefined:list(r.components,"components",128).map((item,index)=>{
    const c=item as Record<string,unknown>;
    const block=c.block===undefined?undefined:blocks.find(b=>b.id===c.block);
    if(c.block!==undefined&&!block)throw Error("AI 设计器件引用了未知功能块");
    const pinMap=c.pinMap===undefined?undefined:list(c.pinMap,"pinMap",128).map(raw=>{
      const m=raw as Record<string,unknown>,pin=text(m.pin,"pinMap.pin",12),port=id(m.port,"pinMap.port");
      // Datasheet labels may contain mux separators such as PA0/ADC0,
      // hash suffixes and polarity marks. Keep the declared block port
      // strict, while retaining the physical label for package verification.
      if(!/^\S+$/u.test(pin)||!block?.interfaces.includes(port))throw Error("AI 设计器件引脚或接口无效");
      return {pin,port};
    });
    if(pinMap)unique(pinMap.map(p=>p.pin),"pinMap.pin");
    if(c.lcsc!==undefined&&!/^C[1-9]\d{1,10}$/.test(text(c.lcsc,"lcsc")))throw Error("AI 设计器件料号无效");
    return {id:id(c.id,"components["+index+"]"),role:text(c.role,"components["+index+"].role"),
      kind:text(c.kind,"components["+index+"].kind"),
      ...(block?{block:block.id}:{}),...(pinMap?{pinMap}:{}),...(c.lcsc?{lcsc:String(c.lcsc)}:{}),
      ...(c.valueSI===undefined?{}:{valueSI:finite(c.valueSI,"valueSI",1e-15,1e12)}),
      ...(c.model===undefined?{}:{model:text(c.model,"components["+index+"].model",160)}),
      ...(c.package===undefined?{}:{package:text(c.package,"components["+index+"].package",120)}),
      ...(c.interfaces===undefined?{}:{interfaces:unique(list(c.interfaces,"components["+index+"].interfaces",32).map((v,j)=>id(v,"components["+index+"].interfaces["+j+"]")),"component.interfaces")}),
      ...(c.reason===undefined?{}:{reason:text(c.reason,"components["+index+"].reason",480)}),
      status:choice(c.status,"components["+index+"].status",["candidate","selected","unverified","excluded"]) as DesignComponent["status"]};
  });
  if(components)unique(components.map(c=>c.id),"components");
  if(ready){
    // Each symbol is projected once from its block. Do not silently drop a
    // selected load from both the drawn netlist and the simulation.
    const owners=new Map<string,string>();
    for(const c of components??[]){
      if(c.status!=="selected")continue;
      if(!c.block)throw Error(c.id+" 已选用但未指定功能块，无法确定接线");
      const owner=owners.get(c.block);
      if(owner)throw Error(owner+" 与 "+c.id+" 共用同一功能块，请分别标出各自的端口及连接");
      owners.set(c.block,c.id);
    }
  }
  const decisions=r.decisions===undefined?undefined:list(r.decisions,"decisions",64).map((item,index)=>{
    const d=item as Record<string,unknown>;
    return {id:id(d.id,"decisions["+index+"]"),choice:text(d.choice,"decisions["+index+"].choice",480),
      reason:text(d.reason,"decisions["+index+"].reason",480),
      ...(d.basis===undefined?{}:{basis:list(d.basis,"decisions["+index+"].basis",16).map((v,j)=>text(v,"decisions["+index+"].basis["+j+"]",500))}),
      confidence:choice(d.confidence,"decisions["+index+"].confidence",["low","medium","high"]) as DesignDecision["confidence"],
      needsApproval:d.needsApproval===true};
  });
  const assumptions=r.assumptions===undefined?undefined:list(r.assumptions,"assumptions",64).map((v,i)=>text(v,"assumptions["+i+"]",480));
  const constraints=r.constraints===undefined?undefined:list(r.constraints,"constraints",64).map((item,index)=>{
    const c=item as Record<string,unknown>;
    return {id:id(c.id,"constraints["+index+"]"),kind:choice(c.kind,"constraints["+index+"].kind",["electrical","mechanical","thermal","emi","manufacturing","software","other"]) as DesignConstraint["kind"],
      expression:text(c.expression,"constraints["+index+"].expression",480),severity:choice(c.severity,"constraints["+index+"].severity",["informational","warning","blocking"]) as DesignConstraint["severity"]};
  });
  if(constraints)unique(constraints.map(c=>c.id),"constraints");
  const actions=r.actions===undefined?undefined:list(r.actions,"actions",128).map((item,index)=>{
    const a=item as Record<string,unknown>;
    return {id:id(a.id,"actions["+index+"]"),kind:choice(a.kind,"actions["+index+"].kind",["add_block","choose_component","connect_net","set_constraint","place_component","route_net","simulate","review"]) as DesignAction["kind"],
      target:text(a.target,"actions["+index+"].target",160),...(a.payload===undefined?{}:{payload:text(a.payload,"actions["+index+"].payload",1000)}),requiresApproval:a.requiresApproval!==false};
  });
  if(actions)unique(actions.map(a=>a.id),"actions");
  const extensions=r.extensions===undefined?undefined:(()=>{
    if(!r.extensions||typeof r.extensions!=="object"||Array.isArray(r.extensions))throw Error("AI 设计扩展字段无效");
    const out:Record<string,string|number|boolean>={};
    for(const [key,value] of Object.entries(r.extensions)){
      if(!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key)||!["string","number","boolean"].includes(typeof value))throw Error("AI 设计扩展字段无效："+key);
      out[key]=value as string|number|boolean;
    }
    return out;
  })();
  let board:DesignBoard|undefined;
  if(r.board!==undefined){
    const b=r.board as Record<string,unknown>;
    const layers=finite(b.layers,"board.layers",2,32);
    if(!Number.isInteger(layers)||layers%2)throw Error("PCB 层数必须是 2 至 32 的偶数");
    const placements=list(b.placements??[],"board.placements",128).map((item,index)=>{
      const p=item as Record<string,unknown>,side=p.side;
      if(side!=="top"&&side!=="bottom")throw Error("PCB 放置面无效");
      return {ref:id(p.ref,"board.placements["+index+"]"),xMm:finite(p.xMm,"board.placements.xMm",0,5000),yMm:finite(p.yMm,"board.placements.yMm",0,5000),
        rotationDeg:finite(p.rotationDeg,"board.placements.rotationDeg",0,360),side};
    });
    const routes=list(b.routes??[],"board.routes",256).map((item,index)=>{
      const route=item as Record<string,unknown>;
      const points=list(route.points,"board.routes["+index+"].points",128).map((point,j)=>{
        const p=point as Record<string,unknown>;
        return {xMm:finite(p.xMm,"board.routes.points["+j+"].xMm",0,5000),yMm:finite(p.yMm,"board.routes.points["+j+"].yMm",0,5000)};
      });
      if(points.length<2)throw Error("PCB 走线至少需要两个点");
      const layer=finite(route.layer,"board.routes.layer",1,layers);
      if(!Number.isInteger(layer))throw Error("PCB 走线层号必须是整数");
      if(!netIds.has(route.net))throw Error("PCB 走线引用了未知网络："+String(route.net));
      return {net:id(route.net,"board.routes["+index+"]"),layer,widthMm:finite(route.widthMm,"board.routes.widthMm",0.05,20),points};
    });
    const widthMm=finite(b.widthMm,"board.widthMm",1,5000),heightMm=finite(b.heightMm,"board.heightMm",1,5000);
    unique(placements.map(p=>p.ref),"board.placements");
    for(const point of [...placements,...routes.flatMap(r=>r.points)]){
      if(point.xMm>widthMm||point.yMm>heightMm)throw Error("PCB 坐标超出板框");
    }
    board={widthMm,heightMm,layers,
      ...(placements.length?{placements}:{}),...(routes.length?{routes}:{}),
      ...(b.constraints===undefined?{}:{constraints:list(b.constraints,"board.constraints",32).map((v,j)=>text(v,"board.constraints["+j+"]"))})};
  }
  const title=text(r.title,"title",120),purpose=text(r.purpose,"purpose",480);
  if(ready&&(!blocks.length||!nets.length||!tests.length))throw Error("原理图准备完成时必须同时提供功能块、网络和仿真测试");
  if(ready&&(blocks.length<2||blocks.some(b=>!/[\u4e00-\u9fff]/.test(b.title)||!b.interfaces.length)))
    throw Error("原理图准备完成时至少需要两个功能区，每个功能区需有中文标题和接口");
  return {version:1,title,purpose,blocks,rails,nets,tests,...(board?{board}:{}),...(components?{components}:{}),...(decisions?{decisions}:{}),...(assumptions?{assumptions}:{}),...(constraints?{constraints}:{}),...(actions?{actions}:{}),...(extensions?{extensions}:{})};
}

export function designForPrompt(design:AiDesign){
  return JSON.stringify(design);
}
