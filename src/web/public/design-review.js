import {button,h} from "./views.js"

const list=(items,render)=>items.map(render).join("")
const chip=label=>'<span class="g-chip">'+h(label)+'</span>'
const board=b=>b?h(b.widthMm)+' × '+h(b.heightMm)+' mm · '+h(b.layers)+' 层':"板框待定"
const heading=(title,count)=>'<h3>'+h(title)+'<small>'+h(count)+'</small></h3>'
const status={pending:"待验证",pass:"条件满足",fail:"条件未满足"}
const val=n=>Number(n.toPrecision(5))
const header=(name,caption,extra="")=>'<header><div><h2>'+h(name)+'</h2><p>'+h(caption)+'</p></div>'+extra+'</header>'
const pins=(net)=>'<div class="g-tags">'+list(net.endpoints,chip)+'</div>'
const summary=(items)=>list(items,x=>'<li>'+h(x)+'</li>')
const table=nets=>'<div class="g-nets">'+list(nets,n=>'<div><b>'+h(n.name)+'</b><div><p>'+h(n.purpose)+'</p>'+pins(n)+'</div></div>')+'</div>'

export function graphConcept(s,flow){
 const d=s.run.brief.design
 const current=d.nets.find(n=>n.name===s.graphNet)
 const netOf=new Map(d.nets.flatMap(n=>n.endpoints.map(p=>[p.replace(/[/:]/,"."),n.name])))
 const cards=list(d.blocks,(b,i)=>{
   const components=d.components?.filter(c=>c.block===b.id&&c.status!=="excluded")||[]
   const lines=b.interfaces.map(name=>[name,netOf.get(b.id+"."+name)])
   const attached=!current||lines.some(([,net])=>net===current.name)
   return '<article class="g-block '+(!attached?"muted-block":current?"connected":"")+'"><h4><small>'+String(i+1).padStart(2,"0")+
    '</small>'+h(b.title)+'</h4><p>'+h(b.id)+(components.length?' · '+h(components.map(c=>c.model||c.role).join(" / ")):"")+'</p>'+
    list(b.parameters||[],p=>'<div class="g-param">'+h(p.key)+' · '+h(p.value)+'</div>')+
    '<div class="g-tags">'+list(lines,([name,net])=>net?
      button("graphNet","",h(name)+(name===net?"":" → "+h(net)),"bare g-chip",'data-value="'+h(net)+'" aria-pressed="'+(current?.name===net)+'"'):
      chip(name+" · 未接"))+'</div></article>'
 })
 const facts=[...(d.assumptions||[]),...(d.constraints||[]).map(c=>c.expression),...(d.decisions||[]).map(c=>c.choice+" · "+c.reason)]
 return '<section class="graph-view">'+header(d.title,d.purpose,'<strong>'+board(d.board)+'</strong>')+
  '<div class="g-toolbar">'+heading("电路架构",d.blocks.length+" 个功能块 · "+d.nets.length+" 组网络")+
  button("tab","list","候选器件","plain-link",'data-value="bom"')+'</div>'+
  '<div class="g-links">'+(current?'<div><strong>'+h(current.name)+'</strong>　'+h(current.purpose)+pins(current)+'</div>'+
    button("graphNet","","全部网络","plain-link"):'<div class="g-tags">'+list(d.rails,r=>chip(r.name+(r.voltageV!=null?" · "+r.voltageV+" V":"")))+'</div><small>点选端口查看同网连接</small>')+'</div>'+
  '<div class="g-grid">'+cards+'</div>'+
  (facts.length?'<details><summary>假设与设计依据 · '+facts.length+'</summary><ul>'+summary(facts)+'</ul></details>':"")+
  '<details><summary>网络端点 · '+d.nets.length+'</summary>'+table(d.nets)+'</details>'+
  (flow?.live?'<p role="status">'+h(flow.status)+'</p>':"")+'</section>'
}

function trace(r){
 const p=r.test.probe
 if(!p||!r.trace?.length)return ""
 const values=r.trace
 const value='<div class="g-reading"><b>'+val(r.voltage)+' V</b>　'+h(p.sense)+' · '+(p.atMs?p.atMs+" ms":"直流稳态")+
    '　<span>判据 '+p.minV+' 至 '+p.maxV+' V</span></div>'
 if(values.length===1)return value
 const min=Math.min(...values,0,p.minV),max=Math.max(...values,.001,p.maxV)
 const y=v=>164-(v-min)/(max-min)*134
 const points=values.map((v,j)=>[56+490*(j+1)/values.length,y(v)].join(",")).join(" ")
 return value+'<svg class="g-trace" viewBox="0 0 590 200" role="img" aria-label="'+h(p.sense)+' 测量节点电压">'+
  '<rect x="56" y="'+y(p.maxV)+'" width="490" height="'+Math.max(1,y(p.minV)-y(p.maxV))+'" fill="#caeee0"/>'+
  '<path d="M56 30V164H546" fill="none" stroke="#77918d"/><polyline fill="none" stroke="#00816b" stroke-width="2.3" points="'+points+'"/>'+
  '<circle cx="546" cy="'+y(r.voltage)+'" r="4" fill="#00816b"/><text x="8" y="22">'+val(max)+' V</text><text x="8" y="161">'+val(min)+' V</text>'+
  '<text x="54" y="184">0</text><text x="546" y="184" text-anchor="end">'+p.atMs+' ms</text></svg>'
}

const followUp=(mode,label)=>button("reviewDesign","spark",label,"plain-link",'data-value="'+mode+'" title="在对话框填入可编辑的要求，确认后发送"')
export function testReview(graph,editable=false){
 const done=graph.measurements.filter(r=>r.status!=="pending")
 const issue=done.some(r=>r.status==="fail")
 return '<section class="graph-view">'+header("仿真与测试",graph.title,chip("已计算 "+done.length+" / "+graph.measurements.length)+
   (editable&&issue?followUp("sim","让 AI 调整电路"):""))+
   list(graph.measurements,(r,j)=>{
     const t=r.test,p=t.probe
     return '<article class="g-test"><h4><small>'+String(j+1).padStart(2,"0")+'</small>'+h(t.name)+
       '<span class="g-result '+r.status+'">'+status[r.status]+'</span></h4><dl>'+
       list([["激励",t.stimulus],["观测",t.observe],["判据",t.criterion]],([k,v])=>'<dt>'+k+'</dt><dd>'+h(v)+'</dd>')+'</dl>'+
       (p?'<div class="g-tags">'+chip(p.drive+" · "+p.volts+" V")+chip("测量 "+p.sense)+list(r.refs||[],chip)+'</div>':"")+
       trace(r)+'<p class="g-note">'+h(r.note)+'</p></article>'
   })+'</section>'
}

export function layoutReview(graph,editable=false){
 const {routing:r,outline:b}=graph
 return '<section class="graph-view">'+header("PCB 布局与布线",graph.title+' · '+board(b),chip("已匹配焊盘 "+r.bound+" / "+graph.parts.length)+
   (editable?followUp("pcb","让 AI 复核布局"):""))+
   '<p>尚未生成布线。以下项目需要补充或修正，可在左侧对话中修改。</p><ul class="g-issues">'+summary(r.issues)+'</ul>'+
   (r.pending.length?'<details><summary>待核对约束与操作 · '+r.pending.length+'</summary><ul>'+summary(r.pending)+'</ul></details>':"")+
   (b?.placements?.length?'<details><summary>建议坐标 · '+b.placements.length+'</summary><ul>'+summary(b.placements.map(p=>
     p.ref+"　("+p.xMm+", "+p.yMm+") mm · "+p.rotationDeg+"° · "+(p.side==="top"?"顶层":"底层")))+'</ul></details>':"")+
   (b?.constraints?.length?'<ul>'+summary(b.constraints)+'</ul>':"")+
   heading("待布网络",graph.nets.length+" 组")+table(graph.nets)+'</section>'
}

export function checkReview(info,editable=false){
 const {measurements:tests,routing:r,title}=info.graph
 const failed=tests.filter(t=>t.status==="fail").length
 const tab=(key,label)=>button("phase","",label,"plain-link",'data-value="'+key+'"')
 return '<section class="graph-view">'+header("本版复验",title+' · 仅供设计核对，尚不可制板',editable?followUp("review","请 AI 分析结果"):"")+
  '<article class="g-test"><div class="g-toolbar">'+heading("原理图",info.sections.length+" 个功能区 · "+info.nets+" 组网络")+tab("schematic","看图纸")+'</div>'+
  list(info.sections,s=>'<p>'+h(s.title)+'　'+h(s.refs.join("、"))+'</p>')+
  '<p class="g-note">已回读功能分区和逻辑网表。实际器件引脚、封装和原生电气检查仍需核对。</p></article>'+
  '<article class="g-test"><div class="g-toolbar">'+heading("测试结果",failed+" 项未满足 · "+tests.filter(t=>t.status==="pending").length+" 项待验证")+tab("sim","查看测试")+'</div>'+
  list(tests,m=>'<p><span class="g-result '+m.status+'">'+status[m.status]+'</span>　'+h(m.test.name)+
     (m.voltage===undefined?" · "+h(m.note):" · "+val(m.voltage)+" V")+'</p>')+'</article>'+
  '<article class="g-test"><div class="g-toolbar">'+heading("布局与布线",r.open.length+" 组未布通")+tab("pcb","查看 PCB")+'</div>'+
  '<p>'+h(r.note)+'</p>'+(r.issues.length?'<ul class="g-issues">'+summary(r.issues)+'</ul>':"")+
  (r.pending.length?'<details><summary>待核对的约束与操作 · '+r.pending.length+'</summary><ul>'+summary(r.pending)+'</ul></details>':"")+'</article></section>'
}
