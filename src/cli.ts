import { readFileSync } from "node:fs";
import { planAddresses } from "./address.ts";
import { doctor } from "./eda.ts";
import { runM1 } from "./m1.ts";
import { wishCommand } from "./wish/command.ts";
import { partsCommand } from "./parts/command.ts";

function run(args: string[]) {
  const [cmd, input] = args;
  if (args.length === 1 && cmd === "doctor") return doctor();
  if (args.length === 1 && cmd === "m1") return runM1();
  if (cmd === "address" && input && args.length === 2) {
    return planAddresses(JSON.parse(readFileSync(input, "utf8").replace(/^\uFEFF/, "")));
  }
  throw new Error("用法: node src/cli.ts wish --help | parts --help | doctor | m1 | address <器件列表.json>");
}

try {
  if (process.argv[2] === "wish") {
    process.exitCode = await wishCommand(process.argv.slice(3));
  } else if (process.argv[2] === "parts") {
    process.exitCode = await partsCommand(process.argv.slice(3));
  } else {
    const result = run(process.argv.slice(2));
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exitCode = 2;
  }
} catch (err) {
  console.error(JSON.stringify({ ok: false, message: (err as Error).message }));
  process.exitCode = 1;
}
