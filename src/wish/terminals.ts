import {validateDesign,type AiDesign} from "./design.ts";

// A terminal belongs to one declared port. Never merge equal-looking port
// names from two blocks. Unmapped functional blocks keep logical pin numbers.
export function terminals(input:AiDesign){
  const graph=validateDesign(input)!;
  const netOf=new Map(graph.nets.flatMap(n=>n.endpoints.map(p=>[p,n.name] as const)));
  const used=new Set(graph.components?.map(c=>c.id));
  let next=1;
  const logicalRef=()=>{
    while(used.has("U"+next))next++;
    return "U"+next++;
  };
  return graph.blocks.map(block=>{
    const members=graph.components?.filter(c=>c.block===block.id&&c.status!=="excluded")??[];
    const selected=members.filter(c=>c.status==="selected");
    const component=selected.length===1?selected[0]:members.length===1?members[0]:undefined;
    const assigned=component?.pinMap;
    const mapped=!!assigned?.length&&block.interfaces.every(port=>assigned.some(m=>m.port===port));
    const map=mapped?assigned!:block.interfaces.map((port,i)=>({port,pin:String(i+1)}));
    const pins=map.map(({pin,port})=>({pin,port,net:netOf.get(block.id+"."+port)??"NC"}));
    const ref=component&&/^[A-Z]{1,5}[1-9]\d{0,4}$/.test(component.id)?component.id:logicalRef();
    return {block,ref,component,pins,mapped};
  });
}
export type Terminals=ReturnType<typeof terminals>;
