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

function params(value:unknown):DesignParam[]{
  return list(value??[],"block.parameters",16).map((raw,index)=>{
    const p=raw as Record<string,unknown>;
    if(!p||typeof p!=="object")throw Error("AI 设计参数无效");
    return {key:id(p.key,"block.parameters["+index+"]"),value:text(p.value,"block.parameters["+index+"]",120)};
  });
}

export function validateDesign(raw:unknown,ready=false):AiDesign|undefined{
  if(raw===undefined||raw===null)return;
  if(!raw||typeof raw!=="object"||Array.isArray(raw))throw Error("AI 设计对象无效");
  const r=raw as Record<string,unknown>;
  if(r.version!==1)throw Error("AI 设计版本不支持");
  const blocks=list(r.blocks,"blocks",32).map((item,index)=>{
    const b=item as Record<string,unknown>;
    return {id:id(b.id,"blocks["+index+"]"),key:id(b.key,"blocks["+index+"]"),
      title:text(b.title,"blocks["+index+"]",120),interfaces:unique(list(b.interfaces,"blocks["+index+"].interfaces",24).map((v,j)=>id(v,"blocks["+index+"].interfaces["+j+"]")),"block.interfaces"),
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
  const blockIds=new Set(blocks.map(b=>b.id));
  const railIds=new Set(rails.map(r=>r.name));
  const nets=list(r.nets,"nets",128).map((item,index)=>{
    const n=item as Record<string,unknown>;
    const endpoints=list(n.endpoints,"nets["+index+"].endpoints",32).map((v,j)=>{
      const endpoint=text(v,"nets["+index+"].endpoints["+j+"]",96);
      const match=/^([A-Za-z][A-Za-z0-9_.-]*)[.:/]([A-Za-z][A-Za-z0-9_.-]*)$/.exec(endpoint);
      if(!match)throw Error("网络端点必须写成 block.interface："+endpoint);
      const owner=match[1];
      if(!blockIds.has(owner))throw Error("网络端点没有对应功能块："+endpoint);
      const block=blocks.find(item=>item.id===owner)!;
      if(!block.interfaces.includes(match[2]))throw Error("网络端点没有对应接口："+endpoint);
      return endpoint;
    });
    if(endpoints.length<2)throw Error("网络至少需要两个端点："+String(n.name));
    const rail=n.rail===undefined?undefined:id(n.rail,"nets["+index+"].rail");
    if(rail&&!railIds.has(rail))throw Error("网络引用了未知电源域："+rail);
    return {name:id(n.name,"nets["+index+"]"),purpose:text(n.purpose,"nets["+index+"].purpose"),endpoints, ...(rail?{rail}:{})};
  });
  unique(nets.map(n=>n.name),"nets");
  const netIds=new Set(nets.map(n=>n.name));
  const tests=list(r.tests,"tests",32).map((item,index)=>{
    const t=item as Record<string,unknown>;
    return {id:id(t.id,"tests["+index+"]"),name:text(t.name,"tests["+index+"].name"),stimulus:text(t.stimulus,"tests["+index+"].stimulus"),
      observe:text(t.observe,"tests["+index+"].observe"),criterion:text(t.criterion,"tests["+index+"].criterion")};
  });
  unique(tests.map(t=>t.id),"tests");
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
    board={widthMm:finite(b.widthMm,"board.widthMm",1,5000),heightMm:finite(b.heightMm,"board.heightMm",1,5000),layers,
      ...(placements.length?{placements}:{}),...(routes.length?{routes}:{}),
      ...(b.constraints===undefined?{}:{constraints:list(b.constraints,"board.constraints",32).map((v,j)=>text(v,"board.constraints["+j+"]"))})};
  }
  const title=text(r.title,"title",120),purpose=text(r.purpose,"purpose",480);
  if(ready&&(!blocks.length||!nets.length||!tests.length))throw Error("原理图准备完成时必须同时提供功能块、网络和仿真测试");
  return {version:1,title,purpose,blocks,rails,nets,tests,...(board?{board}:{})};
}

export function designForPrompt(design:AiDesign){
  return JSON.stringify(design);
}
