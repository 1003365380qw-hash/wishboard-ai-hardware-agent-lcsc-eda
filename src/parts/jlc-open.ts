import {createHmac,randomBytes} from "node:crypto";
import {readFileSync,existsSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

// Only these operations can use the workstation's credentials. Never accept a
// destination, credential path, order request or arbitrary signed body over HTTP.
const print="/3dp-open/order/";
const routes={
 search:"/smtOpenApi/order/selectComponentInfo",
 components:"/smtOpenApi/smtComponent/selectComponentInfoByCodes",
 materials:print+"getAllEnableMaterialInfo",
 upload:print+"uploadModelFile",
 analysis:print+"queryModelAnalysisResult",
 size:print+"checkMaterialSizeLimit",
 price:print+"getModelDeliveryPrice"
} as const;
type Credentials={appId:string,accessKey:string,secretKey:string};
const local=fileURLToPath(new URL("../../.local/jlc.json",import.meta.url));
const home=()=>join(homedir(),"jlc-keys.local.json");
export function configured(){
 return !!process.env.JLC_APP_ID||existsSync(local)||existsSync(home());
}
function keys():Credentials{
 const {JLC_APP_ID:appId,JLC_ACCESS_KEY:accessKey,JLC_SECRET_KEY:secretKey}=process.env;
 if(appId)return {appId,accessKey:accessKey!,secretKey:secretKey!};
 const raw=JSON.parse(readFileSync(existsSync(local)?local:home(),"utf8").replace(/^\uFEFF/,""));
 if(!raw.csv)return raw;
 const fields=new Map(readFileSync(raw.csv,"utf8").trim().split(/\r?\n/).map(l=>{
   const [key,value]=l.split(",").map(s=>s.trim().replace(/^"|"$/g,""));
   return [key.toLowerCase(),value] as const;
 }));
 return {appId:raw.appId,accessKey:fields.get("accesskey")!,secretKey:fields.get("secretkey")!};
}
export type Gateway=(action:keyof typeof routes,params?:object,file?:Uint8Array)=>Promise<unknown>;
export function connector(credentials=keys,send=fetch):Gateway{
 return async(action,params={},file)=>{
   if(!Object.hasOwn(routes,action)||!!file!==(action==="upload"))throw Error("不支持的嘉立创操作");
   let k:Credentials;
   try{
     k=credentials();
     if(!k||typeof k.appId!=="string"||!/^\d{1,24}$/.test(k.appId)||
       ![k.accessKey,k.secretKey].every(v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{16,128}$/.test(v)))throw Error();
   }catch{throw Error("请在本机配置嘉立创开放平台 AppID 和密钥，或检查密钥文件是否可读。")}
   const path=routes[action],method=action==="materials"?"GET":"POST";
   const timestamp=Math.floor(Date.now()/1000),nonce=randomBytes(16).toString("hex");
   const json=method==="GET"?"":JSON.stringify(params);
   const signature=createHmac("sha256",k.secretKey).update([method,path,timestamp,nonce,json,""].join("\n")).digest("base64");
   const auth='JOP appid="'+k.appId+'",accesskey="'+k.accessKey+'",timestamp="'+timestamp+'",nonce="'+nonce+'",signature="'+signature+'"';
   const headers=new Headers({Authorization:auth,Accept:"application/json"});
   let body:FormData|string|undefined=json||undefined;
   if(file){
     body=new FormData();
     body.append("meta",json);
     body.append("file",new Blob([new Uint8Array(file)],{type:"application/octet-stream"}),"part.stl");
   }else headers.set("Content-Type","application/json");
   let result:any,status:number;
   try{
     const r=await send("https://open-api.jlc.com"+path,{method,headers,body,redirect:"error",signal:AbortSignal.timeout(file?45000:18000)});
     status=r.status;
     if(r.ok)result=await r.json();
   }catch{throw Error("嘉立创连接中断或响应异常，请检查网络后重试。")}
   const code=status===200?Number(result?.code):status;
   if(code===401||code===403)throw Error("嘉立创认证未通过，请检查密钥、系统时间、IP 白名单和业务权限。");
   if(code===429)throw Error("嘉立创接口额度已用完，请检查开放平台额度，稍后再试。");
   if(status!==200||code!==200||result?.success===false||result?.successful===false||result?.data==null)
     throw Error("嘉立创"+({search:"检索",components:"查料",materials:"材料查询",upload:"上传",analysis:"模型解析",size:"尺寸校验",price:"交期计价"}[action])+
       "未成功"+(Number.isSafeInteger(code)?"（"+code+"）":"")+"，请核对参数或权限。");
   return result.data;
 };
}
export const jlc=connector();
