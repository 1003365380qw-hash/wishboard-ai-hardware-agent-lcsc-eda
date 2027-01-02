import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {compatibleChat,modelConfig,singleModel} from "../web/model-provider.ts";

export async function checkModel(){
  const cfg=modelConfig();
  if(cfg.provider==="codex"){
    try{await promisify(execFile)(process.env.WISHBOARD_CODEX_BIN||"codex",["login","status"],{timeout:8000,windowsHide:true})}
    catch{throw Error("未检测到 Codex 登录。请运行 codex login 或使用 --base-url 和 --model 接入兼容服务。")}
    console.log("Codex 登录检查通过，未发送推理请求");
    return cfg;
  }
  const model=cfg.model||await singleModel(cfg);
  const {raw}=await compatibleChat({system:'请原样返回 {"ok":true}',user:'{"ok":true}'},{model});
  if((raw as {ok?:unknown})?.ok!==true)throw Error("模型没有按要求返回 JSON，检查未通过");
  console.log("模型 JSON 检查通过 · "+model);
  return {...cfg,model};
}

if(import.meta.main)checkModel().catch(e=>{console.error(e.message);process.exitCode=1});
