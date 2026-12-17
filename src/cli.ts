import { readFileSync } from "node:fs";
import { planAddresses } from "./address.ts";

function run(args: string[]) {
  const [cmd, input] = args;
  if (cmd === "address" && input && args.length === 2) {
    return planAddresses(JSON.parse(readFileSync(input, "utf8").replace(/^\uFEFF/, "")));
  }
  throw new Error("用法: node src/cli.ts address <器件列表.json>");
}

try {
  const result = run(process.argv.slice(2));
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 2;
} catch (err) {
  console.error(JSON.stringify({ ok: false, message: (err as Error).message }));
  process.exitCode = 1;
}
