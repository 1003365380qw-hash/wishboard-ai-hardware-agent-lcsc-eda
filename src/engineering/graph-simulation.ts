import type {AiDesign,DesignTest} from "../wish/design.ts";
import type {Terminals} from "../wish/terminals.ts";
import {partProblem} from "./graph-parts.ts";

type Probe=NonNullable<DesignTest["probe"]>;
type Branch={a:string,b:string,g:number,c:number};
export type Measurement={
  test:DesignTest,status:"pending"|"pass"|"fail",note:string,
  voltage?:number,trace?:number[],refs?:string[]
};

// Modified nodal equations reduced by the known ideal source and ground.
// Factor once per test. A floating node must not be regularized into a result.
function solveMatrix(a:number[][]){
  const n=a.length,order=Array.from({length:n},(_,i)=>i);
  for(let k=0;k<n;k++){
    let row=k;
    for(let j=k+1;j<n;j++)if(Math.abs(a[j][k])>Math.abs(a[row][k]))row=j;
    if(!Number.isFinite(a[row][k])||Math.abs(a[row][k])<1e-14)throw Error("网络浮空或矩阵病态，需复核参考地及直流通路");
    [a[k],a[row]]=[a[row],a[k]];
    [order[k],order[row]]=[order[row],order[k]];
    for(let i=k+1;i<n;i++){
      const f=a[i][k]/a[k][k];
      a[i][k]=f;
      for(let j=k+1;j<n;j++)a[i][j]-=f*a[k][j];
    }
  }
  return (rhs:number[])=>{
    const v=order.map(i=>rhs[i]);
    for(let i=0;i<n;i++)for(let j=0;j<i;j++)v[i]-=a[i][j]*v[j];
    for(let i=n-1;i>=0;i--){
      for(let j=i+1;j<n;j++)v[i]-=a[i][j]*v[j];
      v[i]/=a[i][i];
      if(!Number.isFinite(v[i]))throw Error("计算不收敛，需复核参数");
    }
    return v;
  };
}

function circuit(d:AiDesign,parts:Terminals,p:Probe){
  const ground=d.nets.filter(n=>d.rails.some(r=>r.kind==="ground"&&r.name===n.rail));
  if(ground.length!==1)throw Error("需要明确一个参考地网络");
  const zero=ground[0].name;
  if([p.drive,p.sense].includes(zero))throw Error("激励或测量端与参考地重合");
  const branches:Branch[]=[],nodes=new Set([p.sense]),refs=new Set<string>();
  let driven=false,grounded=false;
  // Follow the measured island, stopping at ideal voltage boundaries. Never
  // silently approximate a missing semiconductor or load as an open circuit.
  for(const net of nodes){
    for(const part of parts){
      if(!part.pins.some(pin=>pin.net===net)||refs.has(part.ref))continue;
      const {ref,component:c,pins}=part;
      if(!c||c.status!=="selected")throw Error(part.block.title+" 尚未选定器件模型");
      const problem=partProblem(c);
      if(problem)throw Error(ref+" "+problem);
      if(c.kind==="connector")continue;
      if(!["resistor","capacitor"].includes(c.kind)||!c.valueSI||pins.length!==2||pins.some(t=>t.net==="NC"))
        throw Error(ref+" 缺少可计算的双端阻容模型或有效连接");
      const [a,b]=pins.map(t=>t.net);
      if(a===b)throw Error(ref+" 两端在同一网络");
      refs.add(ref);
      branches.push({a,b,g:c.kind==="resistor"?1/c.valueSI:0,c:c.kind==="capacitor"?c.valueSI:0});
      for(const end of [a,b]){
        if(end===p.drive)driven=true;
        else if(end===zero)grounded=true;
        else nodes.add(end);
      }
    }
  }
  if(!driven||!grounded)throw Error("测量支路未同时接到激励与参考地");
  const unknown=[...nodes];
  const index=new Map(unknown.map((s,i)=>[s,i]));
  const paths=branches.flatMap(({a,b,g,c})=>[[a,b],[b,a]].flatMap(([n,m])=>{
    const i=index.get(n);
    return i===undefined?[]:[{i,j:index.get(m),fixed:m===p.drive?p.volts:0,g,c}];
  }));
  function sample(count:number){
    const matrix=unknown.map(()=>unknown.map(()=>0)),dc=unknown.map(()=>0);
    const edges=paths.map(e=>({...e,k:p.atMs?e.c*count*1000/p.atMs:0}));
    for(const {i,j,fixed,g,k} of edges){
      matrix[i][i]+=g+k;
      if(j===undefined)dc[i]+=(g+k)*fixed;
      else matrix[i][j]-=g+k;
    }
    const solve=solveMatrix(matrix);
    let previous=unknown.map(()=>0);
    const trace:number[]=[];
    for(let step=1;step<=count;step++){
      const rhs=dc.slice();
      for(const {i,j,k,fixed} of edges)
        rhs[i]+=k*(previous[i]-(j===undefined?(step===1?0:fixed):previous[j]));
      previous=solve(rhs);
      if(count===1||step%(count/100)===0)trace.push(previous[0]);
    }
    return trace;
  }
  const trace=sample(p.atMs?800:1),voltage=trace.at(-1)!;
  const error=p.atMs?Math.abs(sample(400).at(-1)!-voltage):0;
  if(error>Math.max(.001,Math.abs(voltage)*.002)||error>=Math.min(Math.abs(voltage-p.minV),Math.abs(voltage-p.maxV))&&error>1e-10)
    throw Error("采样步长误差可能影响判定，需缩短测试时间或复核边界");
  return {voltage,trace,refs:[...refs]};
}

export function measure(d:AiDesign,parts:Terminals):Measurement[]{
  return d.tests.map((test):Measurement=>{
    const p=test.probe;
    if(!p)return {test,status:"pending",note:"仅有测试计划，缺少数值激励、观测网络或器件行为模型"};
    try{
      const solved=circuit(d,parts,p);
      return {test,...solved,status:solved.voltage>=p.minV&&solved.voltage<=p.maxV?"pass":"fail",
        note:(p.atMs?"阶跃 · 零初始电荷 · 后向欧拉":"直流稳态")+" · 标称阻容与理想源，连接器空载，未计公差或板级寄生"};
    }catch(e){
      return {test,status:"pending",note:e instanceof Error?e.message:"缺少模型"};
    }
  });
}
