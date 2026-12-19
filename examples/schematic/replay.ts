import {existsSync,readFileSync} from "node:fs";
import {example} from "../../src/parts/command.ts";
import {select} from "../../src/parts/select.ts";
import snapshot from "../../src/parts/snapshot.json" with {type:"json"};
import {buildSchematic} from "../../src/schematic/build.ts";

const args=process.argv.slice(2);
const native=args.includes("--native");
const name=args.find(x=>x!=="--native")??"dual";
if(!["single","dual"].includes(name)||args.some(a=>a!==name && a!=="--native"))
  throw Error("用法：node examples/schematic/replay.ts [single|dual] [--native]");
if(native&&!process.env.LCEDA_PRO_CLI&&existsSync(".local/eda.json"))
  process.env.LCEDA_PRO_CLI=JSON.parse(readFileSync(".local/eda.json","utf8")).executable;
const choice=select(example(name),snapshot).options[0];
const {dir,info}=buildSchematic(choice,native);
console.log(dir,info);
