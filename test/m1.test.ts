import test from "node:test";
import assert from "node:assert/strict";
import { checkBoard } from "../src/m1.ts";
import spec from "../examples/m1/revision.json" with {type:"json"};

function board() {
  return {
    schPass:true,pcbPass:true,
    parts:Object.entries(spec.pcb.place).map(([ref,[x,y,angle]])=>({ref,x,y,angle,layer:1,locked:ref==="TP1"})),
    traces:spec.pcb.tracks.map(({net,layer,width,points})=>({
      net,layer,width,start:points[1],end:points[0],locked:net==="VIN"
    }))
  };
}

test("检查不依赖图元顺序或线段方向，容忍浮点误差",()=>{
  const b=board();
  b.traces[0].start[0]-=1e-10;
  b.parts.reverse(); b.traces.reverse();
  assert.deepEqual(checkBoard(b,"revision"),[]);
  assert.ok(checkBoard(b,"base").length);
});

test("即使原生检查通过也拒绝解锁 TP1、移动元件或更改锁定线",()=>{
  const b=board();
  b.parts[0].locked=false;
  b.parts[2].x+=1;
  b.traces[0].locked=false;
  const message=checkBoard(b,"revision").join(" ");
  for(const key of ["TP1","TP2","VIN"]) assert.ok(message.includes(key));
});

test("同样数量的走线不能掩盖重复段或错误网络",()=>{
  const b=board();
  b.traces[4]=structuredClone(b.traces[1]);
  assert.equal(checkBoard(b,"revision").length,2);
  const c=board();
  c.traces[4].net="GND";
  assert.ok(checkBoard(c,"revision").length);
});

test("原理图或 PCB 任一门禁失败，均不能通过",()=>{
  for(const k of ["schPass","pcbPass"] as const) {
    const b=board(); b[k]=false;
    assert.equal(checkBoard(b,"revision").length,1);
  }
});
