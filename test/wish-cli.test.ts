import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const project = "干燥盒-CLI";

function sandbox(t: TestContext) {
  const temp = realpathSync(tmpdir());
  const cwd = mkdtempSync(join(temp, "wishboard-cli-"));
  t.after(() => {
    assert.equal(dirname(realpathSync(cwd)), temp);
    assert.ok(basename(cwd).startsWith("wishboard-cli-"));
    rmSync(cwd, { recursive: true });
  });
  function wish(code: number, ...args: string[]) {
    const r = spawnSync(process.execPath, [cli, "wish", "--json", ...args], {
      cwd, encoding: "utf8", timeout: 15000, windowsHide: true,
    });
    assert.ifError(r.error);
    assert.equal(r.status, code, r.stderr || r.stdout);
    const result = JSON.parse(code === 1 ? r.stderr : r.stdout);
    assert.equal(result.ok, code === 0);
    return result;
  }
  return {
    cwd, wish, root: join(cwd, "runs", "wishes", project),
    run: (code: number, ...args: string[]) => wish(code, "--project", project, ...args),
  };
}

test("跨进程续答、查看、拒绝锁定改动，再明确解锁并修改板框", t => {
  const { run, root } = sandbox(t);
  const first = run(0, "干燥盒温湿度监测，板框 60×35 mm，锁定板框和接口位置");
  assert.equal(first.state.revision, 1);
  assert.equal(first.brief.engine, "local");
  assert.equal(first.brief.status, "needs_input");
  assert.ok(first.state.locks.includes("boardMm"));
  assert.ok(first.state.locks.includes("connector"));
  const second = run(0, "首批100片，预算50元，双层板");
  assert.equal(second.state.revision, 2);
  assert.equal(second.state.fields.boardMm, "60x35");
  assert.equal(second.state.fields.batch, 100);
  assert.deepEqual(run(0, "--show"), second);

  function snapshot() {
    return readdirSync(root).sort().map(v => ({
      v, files: readdirSync(join(root, v)).sort().map(f => [f, readFileSync(join(root, v, f))]),
    }));
  }
  const before = snapshot();
  assert.deepEqual(before.map(entry => entry.v), ["000001", "000002"]);
  const edit = "板框改为 70×40 mm";
  const blocked = run(2, edit);
  assert.equal(blocked.dir, null);
  assert.equal(blocked.brief.status, "blocked");
  assert.deepEqual(blocked.state, second.state);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(run(0, "--show"), second);

  const third = run(0, "--unlock", "boardMm", edit);
  assert.equal(third.state.revision, 3);
  assert.equal(third.state.fields.boardMm, "70x40");
  assert.deepEqual(third.state.locks, ["connector"]);
  assert.deepEqual(third.unlocked, ["boardMm"]);
  assert.deepEqual(third.brief.changes, [{ key: "boardMm", before: "60x35", after: "70x40" }]);
  assert.deepEqual(run(0, "--show"), third);
  assert.deepEqual(snapshot().slice(0, 2), before);
  assert.match(readFileSync(join(root, "000003", "brief.md"), "utf8"), /60 × 35 mm → 70 × 40 mm/);
});

test("非法项目路径与保留设备名均拒绝，不创建项目", t => {
  const { cwd, wish } = sandbox(t);
  for (const id of ["../other", "box\\sub", "COM1"]) {
    assert.match(wish(1, "--project", id, "双层板").message, /项目名/);
  }
  assert.deepEqual(readdirSync(cwd), []);
});

test("启动引导默认离线，输入原项目名续答，查看和退出均不生成版本", t => {
  const {cwd,root,run}=sandbox(t);
  function enter(...replies:string[]) {
    const r=spawnSync(process.execPath,[cli,"wish","--start"],{
      cwd,encoding:"utf8",windowsHide:true,timeout:15000,
      input:[project,"",...replies,"/exit",""].join("\r\n"),
    });
    assert.ifError(r.error);
    assert.equal(r.status,0,r.stderr);
    assert.match(r.stdout,/本地分析/);
    assert.match(r.stdout,/下次输入项目名 干燥盒-CLI 可继续/);
    return r.stdout;
  }
  assert.match(enter("我想给干燥盒加温湿度监测，单板元器件成本不超过 50 元","/show"),/50 元\/板/);
  assert.match(enter("首批 100 片"),/第 2 版/);
  assert.deepEqual(readdirSync(root).sort(),["000001","000002"]);
  assert.equal(run(0,"--show").state.fields.budgetCny,50);
});

test("拒绝续写版本不匹配的存档，也不把文件当作版本目录", t => {
  const { run, root } = sandbox(t);
  run(0, "一个测点");
  const path = join(root, "000001", "requirements.json");
  const record = JSON.parse(readFileSync(path, "utf8"));
  record.state.revision = 99;
  const invalid = JSON.stringify(record);
  writeFileSync(path, invalid);
  assert.match(run(1, "再加一个测点").message, /存档/);
  assert.equal(readFileSync(path, "utf8"), invalid);
  assert.deepEqual(readdirSync(root), ["000001"]);
  writeFileSync(join(root, "000002"), "invalid");
  assert.match(run(1, "--show").message, /存档路径/);
});

test("愿板对话中直接选型，支持 CLI 再核价、严格缺价和失败退出，需求存档不变",t=>{
  const {cwd,run,root}=sandbox(t);
  const input="干燥盒温湿度监测，Type-C 5V供电，双层，60x35 mm，无安装孔，首批10片，预算55元，串口输出，1个测点，I2C1";
  const first=run(0,input);
  assert.equal(first.brief.status,"ready_for_review");
  const saved=join(root,"000001","requirements.json");
  const before=readFileSync(saved);
  const chat=spawnSync(process.execPath,[cli,"wish","--start"],{cwd,encoding:"utf8",timeout:15000,
    input:[project,"","/parts","/exit",""].join("\n")});
  assert.equal(chat.status,0,chat.stderr);
  assert.match(chat.stdout,/比较 12 个组合/);
  const parts=(...params:string[])=>spawnSync(process.execPath,
    [cli,"parts","--project",project,"--json",...params],{cwd,encoding:"utf8",timeout:15000});
  const result=parts("--strategy","memory","--spare","2");
  assert.equal(result.status,0,result.stderr);
  const {dir,report}=JSON.parse(result.stdout);
  assert.equal(report.options[0].mcu,"C724040");
  assert.equal(report.sparePct,2);
  assert.deepEqual(readdirSync(join(cwd,dir)).sort(),["bom.csv","comparison.csv","quote-template.json","report.html","review.csv","selection.json"]);
  const empty=parts("--review",join(dir,"review.csv"));
  assert.equal(empty.status,2);
  assert.equal(JSON.parse(empty.stdout).report.options[0].subtotalMicros,0);
  const rerun=spawnSync(process.execPath,[cli,"wish","--start"],{cwd,encoding:"utf8",timeout:15000,
    input:[project,"","/review",'"'+join(cwd,dir,"review.csv")+'"',"/exit",""].join("\n")});
  assert.equal(rerun.status,0,rerun.stderr);
  assert.match(rerun.stdout,/全部物料待询价/);
  assert.equal(parts("--review",join(dir,"review.csv"),"--lcsc").status,1);
  assert.equal(parts("--lcsc","--refresh").status,1);
  assert.equal(parts("--lcsc","--quote","quote.json").status,1);
  const template=JSON.parse(readFileSync(join(cwd,dir,"quote-template.json"),"utf8"));
  template.source="模拟导入";
  template.quotedAt="2026-12-18";
  for(const key of Object.keys(template.items)) {
    template.items[key].tiers=[{min:1,price:"1.23"}];
    template.items[key].stock=1000;
  }
  writeFileSync(join(cwd,"quote.json"),JSON.stringify(template));
  const priced=parts("--strict","--quote","quote.json");
  assert.equal(priced.status,0,priced.stderr);
  assert.equal(JSON.parse(priced.stdout).report.options[0].basis,"tier");
  const used=join(cwd,JSON.parse(priced.stdout).dir,"quote-used.json");
  assert.equal(JSON.parse(readFileSync(used,"utf8")).strict,true);
  const replay=parts("--quote",used);
  assert.equal(replay.status,0,replay.stderr);
  assert.deepEqual(JSON.parse(replay.stdout).report.options,JSON.parse(priced.stdout).report.options);
  const strict=parts("--strict");
  assert.equal(strict.status,2);
  assert.equal(JSON.parse(strict.stdout).report.options[0].totalMicros,null);
  assert.equal(parts("--spare","101").status,1);
  assert.equal(parts("--example","dual").status,1);
  assert.deepEqual(readFileSync(saved),before);
  assert.deepEqual(readdirSync(root),["000001"]);
});
