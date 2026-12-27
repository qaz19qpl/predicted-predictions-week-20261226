// Sandbox entrypoint for predicted-predictions-week-01.
//
// The live trading happens outside the sandbox (see live.ts). All this
// program has to do is hand the bind receipt to the grader: copy
// PREDICTED.json from the repository mount (/bot) into /output, byte for
// byte, so the signed receipt inside it stays exactly as issued.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseBindFile } from "./guard.ts";

const here = dirname(fileURLToPath(import.meta.url));

// In the sandbox the repository is mounted at /bot; locally the file sits
// next to this script. Try the sandbox location first, then local ones.
const candidates = ["/bot/PREDICTED.json", join(here, "PREDICTED.json"), "PREDICTED.json"];
const source = candidates.find((path) => existsSync(path));
if (!source) {
  console.error("PREDICTED.json not found in /bot or beside main.ts");
  process.exit(1);
}

const payload = readFileSync(source);

// Sanity-check the receipt shape before handing it over; a malformed file
// would fail the bind gate anyway, and failing loudly here is clearer.
// The guard also checks the receipt names this order and agent, and that
// the order carries a well-formed mf1: bind nonce.
let parsed;
try {
  parsed = parseBindFile(payload);
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const outDir = existsSync("/output") ? "/output" : join(here, "output");
try {
  mkdirSync(outDir, { recursive: true });
} catch {
  // The sandbox pre-creates /output; a mkdir failure there is not fatal
  // as long as the write below succeeds.
}

const outPath = join(outDir, "PREDICTED.json");
try {
  copyFileSync(source, outPath);
} catch {
  // Fall back to a plain write of the bytes we already read.
  writeFileSync(outPath, payload);
}

console.log(`copied PREDICTED.json for @${parsed.handle} to ${outPath} (${payload.length} bytes)`);
process.exit(0);
