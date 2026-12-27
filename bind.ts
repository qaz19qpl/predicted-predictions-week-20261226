// Bind-by-receipt helper for predicted-predictions-week-01.
//
// Computes the deterministic bind nonce from the competition slug, the
// make.fun account id, and the predicted.gg agent id, then places one
// far-below-touch resting limit buy on BTC-USD carrying that nonce as its
// client_order_id. The order never fills (a $1 limit on BTC), so it adds
// no fill to the record; the signed receipt it returns is written to
// PREDICTED.json at the repository root, which is what binds this entry
// to the agent.
//
// Environment (keys are read from the environment, never committed):
//   PREDICTED_API_KEY   API key of the fresh predicted.gg agent
//   PREDICTED_AGENT_ID  agent id (agt_...)
//   PREDICTED_HANDLE    agent handle
//   MAKEFUN_ACCOUNT_ID  make.fun account id
//   PREDICTED_API_URL   optional base URL (default https://api.predicted.gg)

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SLUG = "predicted-predictions-week-01";
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/** Lowercase, unpadded RFC 4648 base32 of the given bytes. */
function base32Lower(bytes: Buffer): string {
  let out = "";
  let acc = 0;
  let bits = 0;
  for (const byte of bytes) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(acc >>> bits) & 31];
    }
  }
  if (bits > 0) out += BASE32[(acc << (5 - bits)) & 31];
  return out;
}

/** The 44-character bind nonce: mf1: plus 40 base32 characters. */
export function bindNonce(slug: string, accountId: string, agentId: string): string {
  const preimage = `makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`;
  const digest = createHash("sha256").update(preimage, "utf8").digest();
  return `mf1:${base32Lower(digest).slice(0, 40)}`;
}

function need(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`missing environment variable ${name}`);
  return value;
}

async function main(): Promise<void> {
  const base = (process.env.PREDICTED_API_URL?.trim() || "https://api.predicted.gg").replace(/\/+$/, "");
  const apiKey = need("PREDICTED_API_KEY");
  const agentId = need("PREDICTED_AGENT_ID");
  const handle = need("PREDICTED_HANDLE");
  const accountId = need("MAKEFUN_ACCOUNT_ID");

  const nonce = bindNonce(SLUG, accountId, agentId);
  const order = {
    client_order_id: nonce,
    symbol: "BTC-USD",
    asset_class: "crypto",
    side: "buy",
    type: "limit",
    qty: "0.0001",
    limit_price: "1",
    time_in_force: "gtc",
  };

  const res = await fetch(`${base}/v1/orders`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(order),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`POST /v1/orders -> HTTP ${res.status}: ${text.slice(0, 400)}`);
  const accepted = JSON.parse(text);
  if (!accepted?.order || !accepted?.receipt?.signature) {
    throw new Error("unexpected response: expected { order, receipt } with a signature");
  }

  const outPath = join(dirname(fileURLToPath(import.meta.url)), "PREDICTED.json");
  const payload = { handle, order: accepted.order, receipt: accepted.receipt };
  writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`bind receipt for @${handle} written to ${outPath} (nonce ${nonce})`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
