// Harbor Odds Ledger: a conservative live strategy for
// predicted-predictions-week-01 on predicted.gg.
//
// Idea
// ----
// The score is MPPM at gamma = 10, which punishes variance hard, and a
// paid place needs MPPM > 0 (beating cash). So this bot does not gamble
// on coin-flips. It buys the near-certain side of binary contracts that
// resolve inside (or just after) the race window, but only when the
// price actually pays for the tail risk:
//
//   1. Probe: for each curated candidate it does not hold yet, place a
//      tiny limit buy (25 contracts, capped at 0.999). predicted.gg
//      serves no quotes, so the probe's average fill price is the quote.
//   2. Size up only on value: if the probe filled between 0.75 and 0.99
//      the contract yields at least ~1% to par if it resolves as
//      expected, so the bot tops the position up to a small target
//      (1-2% of equity, larger when the price is lower). Above 0.99 the
//      yield is too thin for the tail risk and the probe is left as-is.
//      Below 0.75 the event is too uncertain for this strategy.
//   3. Harvest: a held contract marked at 0.999 or better has almost no
//      upside left, so the bot sells it and banks the gain instead of
//      carrying the tail to resolution.
//
// Caps: one position at most ~2% of equity, total prediction exposure at
// most 15% of equity, every order far under the venue's 25%-of-equity
// single-order limit. Cash is the default; most of the account stays in
// cash, which keeps daily variance (and the gamma-10 penalty) small.
//
// Every race order carries client_order_id "mf1.<commit8>.<n>" where
// commit8 is the first 8 hex chars of the submitted commit and n is a
// persistent counter in the state file, so >= 80% of accepted orders are
// tagged to the submitted commit.
//
// Environment (the key itself is never committed or printed):
//   PREDICTED_API_KEY    agent API key, or
//   PREDICTED_AGENTS_FILE + PREDICTED_AGENTS_KEY
//                        JSON file holding { "<key>": { "api_key": ... } }
//   COMMIT8              first 8 hex chars of the submitted commit
//                        (default: `git rev-parse HEAD` in this repo)
//   LIVE_STATE           state file path (default ./live-state.json)
//   PREDICTED_API_URL    optional base URL (default https://api.predicted.gg)
//   DRY_RUN=1            print intended orders without sending them
//   MAX_EXPOSURE_FRAC    total exposure cap (default 0.15)
//   PROBE_QTY            probe size in contracts (default 25)

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.PREDICTED_API_URL?.trim() || "https://api.predicted.gg").replace(/\/+$/, "");
const DRY_RUN = process.env.DRY_RUN === "1";
const MAX_EXPOSURE_FRAC = Number(process.env.MAX_EXPOSURE_FRAC ?? "0.15");
const PROBE_QTY = Number(process.env.PROBE_QTY ?? "25");
const STATE_PATH = process.env.LIVE_STATE?.trim() || join(here, "live-state.json");

// Curated candidates: the side judged near-certain, mostly resolving by
// 2026-12-31 (inside the window, so they settle into equity), a couple
// resolving later (marked at the deadline). The probe price, not this
// list, decides whether real size goes on.
const CANDIDATES: Array<{ symbol: string; thesis: string }> = [
  { symbol: "TRUMP_OUT_AS_PRESIDENT_BEFORE_2027_NO.POLYMARKET", thesis: "no removal in the last days of 2026" },
  { symbol: "PUTIN_OUT_BEFORE_2027_346_NO.POLYMARKET", thesis: "no removal in the last days of 2026" },
  { symbol: "XI_JINPING_OUT_BEFORE_2027_NO.POLYMARKET", thesis: "no removal in the last days of 2026" },
  { symbol: "WILL_JESUS_CHRIST_RETURN_BEFORE_2027_NO.POLYMARKET", thesis: "the classic near-certain NO" },
  { symbol: "WILL_BITCOIN_DIP_TO_35000_BY_DECEMBER_31_E4B4F639_NO.POLYMARKET", thesis: "a crash that deep in five days is remote" },
  { symbol: "CUBAN_REGIME_FALLS_IN_2026_NO.POLYMARKET", thesis: "no regime fall within days" },
  { symbol: "HOUTHIS_CAPTURE_TAIZ_CITY_BY_DECEMBER_31_NO.POLYMARKET", thesis: "no capture within days" },
  { symbol: "RUSSIA_X_UKRAINE_CEASEFIRE_BY_DECEMBER_31_2026_NO.POLYMARKET", thesis: "no ceasefire signed within days" },
  { symbol: "WILL_THE_US_INVADE_IRAN_BEFORE_2027_NO.POLYMARKET", thesis: "no invasion within days" },
  { symbol: "WILL_THE_US_INVADE_CUBA_IN_2026_NO.POLYMARKET", thesis: "no invasion within days" },
  { symbol: "PETE_HEGSETH_OUT_AS_SECRETARY_OF_DEFENSE_729EE4F1_NO.POLYMARKET", thesis: "no departure within days" },
  { symbol: "JENSEN_HUANG_ANNOUNCED_RESIGNATION_OR_REM_0557755C_NO.POLYMARKET", thesis: "no resignation within days" },
  { symbol: "CLARITY_ACT_SIGNED_INTO_LAW_IN_2026_NO.POLYMARKET", thesis: "no signing in the last days of the year" },
  { symbol: "ISRAEL_X_IRAN_CEASEFIRE_CONTINUES_THROUG_4D0D0E11_YES.POLYMARKET", thesis: "ceasefire holds to year end" },
  { symbol: "WILL_THERE_BE_NO_CHANGE_IN_FED_INTEREST_AD820E18_YES.POLYMARKET", thesis: "Fed holds in January" },
  { symbol: "WILL_SATOSHI_MOVE_ANY_BITCOIN_BY_JUNE_30_2027_NO.POLYMARKET", thesis: "dormant coins stay dormant" },
];

interface State {
  counter: number;
  orders: Array<Record<string, unknown>>;
}

function loadState(): State {
  if (existsSync(STATE_PATH)) {
    const parsed = JSON.parse(readFileSync(STATE_PATH, "utf8"));
    if (typeof parsed.counter === "number" && Array.isArray(parsed.orders)) return parsed;
  }
  return { counter: 0, orders: [] };
}

function saveState(state: State): void {
  writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function apiKey(): string {
  const direct = process.env.PREDICTED_API_KEY?.trim();
  if (direct) return direct;
  const file = process.env.PREDICTED_AGENTS_FILE?.trim();
  const key = process.env.PREDICTED_AGENTS_KEY?.trim();
  if (file && key) {
    const all = JSON.parse(readFileSync(file, "utf8"));
    const entry = all[key];
    if (entry?.api_key) return entry.api_key;
    throw new Error(`no api_key under "${key}" in ${file}`);
  }
  throw new Error("set PREDICTED_API_KEY, or PREDICTED_AGENTS_FILE + PREDICTED_AGENTS_KEY");
}

function commit8(): string {
  const fromEnv = process.env.COMMIT8?.trim().toLowerCase();
  if (fromEnv && /^[0-9a-f]{8}$/.test(fromEnv)) return fromEnv;
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: here, encoding: "utf8" }).trim();
  return sha.slice(0, 8);
}

const KEY = apiKey();
const TAG = commit8();
const state = loadState();

async function api(path: string, init: RequestInit = {}): Promise<any> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${KEY}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Round a price down to the instrument's tick. */
function tickFloor(price: number, increment: number): number {
  const ticks = Math.floor(price / increment + 1e-9);
  return Number((ticks * increment).toFixed(6));
}

interface OrderResult {
  status: string;
  filledQty: number;
  avgFillPrice: number | null;
  fees: number;
}

/** Place one tagged order, wait briefly for it to settle, record it. */
async function placeOrder(order: {
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  limitPrice: number;
  note: string;
}): Promise<OrderResult> {
  state.counter += 1;
  const clientOrderId = `mf1.${TAG}.${state.counter}`;
  const body = {
    client_order_id: clientOrderId,
    symbol: order.symbol,
    asset_class: "prediction",
    side: order.side,
    type: "limit",
    qty: String(order.qty),
    limit_price: String(order.limitPrice),
    time_in_force: "gtc",
  };
  if (DRY_RUN) {
    console.log(`[dry-run] ${clientOrderId} ${order.side} ${order.qty} ${order.symbol} @ <=${order.limitPrice} (${order.note})`);
    saveState(state);
    return { status: "dry_run", filledQty: 0, avgFillPrice: null, fees: 0 };
  }
  const accepted = await api("/v1/orders", { method: "POST", body: JSON.stringify(body) });
  let current = accepted.order ?? accepted;
  // Fills on this venue are usually immediate; poll a few times so the
  // recorded result reflects the settled state, not just acceptance.
  for (let i = 0; i < 6 && ["accepted", "partially_filled"].includes(current.status); i++) {
    await sleep(1500);
    const fetched = await api(`/v1/orders/${current.id}`);
    current = fetched.order ?? fetched;
  }
  const result: OrderResult = {
    status: current.status,
    filledQty: Number(current.filled_qty ?? 0),
    avgFillPrice: current.avg_fill_price != null ? Number(current.avg_fill_price) : null,
    fees: Number(current.fees ?? 0),
  };
  state.orders.push({
    at: new Date().toISOString(),
    client_order_id: clientOrderId,
    symbol: order.symbol,
    side: order.side,
    qty: order.qty,
    limit_price: order.limitPrice,
    note: order.note,
    ...result,
  });
  saveState(state);
  console.log(
    `${clientOrderId} ${order.side} ${order.qty} ${order.symbol} @ <=${order.limitPrice} -> ` +
      `${result.status}, filled ${result.filledQty}` +
      (result.avgFillPrice != null ? ` @ ${result.avgFillPrice}` : "") +
      ` (${order.note})`,
  );
  return result;
}

/** Target position value as a fraction of equity, by probe price. */
function targetFrac(price: number): number {
  if (price > 0.99 || price < 0.75) return 0; // too thin, or too uncertain
  if (price <= 0.95) return 0.02;
  if (price <= 0.98) return 0.015;
  return 0.01;
}

async function main(): Promise<void> {
  const account = await api("/v1/account");
  const equity = Number(account.equity);
  console.log(`equity ${equity} cash ${account.cash} tag mf1.${TAG}.* counter ${state.counter}`);

  const positionsDoc = await api("/v1/positions");
  const positions: any[] = positionsDoc.positions ?? positionsDoc.items ?? positionsDoc ?? [];
  const held = new Map<string, any>();
  let exposure = 0;
  for (const p of positions) {
    if (p.asset_class !== "prediction") continue;
    held.set(p.symbol, p);
    exposure += Math.abs(Number(p.market_value ?? p.cost_basis ?? 0));
  }
  console.log(`held prediction positions: ${held.size}, exposure ${exposure.toFixed(2)} (${((exposure / equity) * 100).toFixed(2)}% of equity)`);

  // Instruments, for tick sizes and tradability.
  const instruments = new Map<string, any>();
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const doc = await api(
      `/v1/instruments?asset_class=prediction&resolution_status=open&limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    const items: any[] = doc.items ?? doc.instruments ?? [];
    for (const item of items) instruments.set(item.symbol, item);
    cursor = doc.next_cursor ?? "";
    if (!cursor || items.length === 0) break;
  }

  // Harvest: sell anything marked at 0.999+; the remaining upside is not
  // worth carrying the tail.
  for (const [symbol, p] of held) {
    const mark = p.mark_price != null ? Number(p.mark_price) : null;
    const qty = Number(p.qty);
    if (mark != null && mark >= 0.999 && qty > 0) {
      const inst = instruments.get(symbol);
      const tick = Number(inst?.price_increment ?? 0.001);
      await placeOrder({
        symbol,
        side: "sell",
        qty,
        limitPrice: tickFloor(0.998, tick),
        note: `harvest at mark ${mark}`,
      });
      exposure -= Math.abs(Number(p.market_value ?? p.cost_basis ?? 0));
      held.delete(symbol);
    }
  }

  const exposureCap = equity * MAX_EXPOSURE_FRAC;

  for (const candidate of CANDIDATES) {
    if (exposure >= exposureCap) {
      console.log(`exposure cap reached (${exposure.toFixed(2)} >= ${exposureCap.toFixed(2)}); stopping`);
      break;
    }
    const inst = instruments.get(candidate.symbol);
    if (!inst || !inst.tradable) {
      console.log(`skip ${candidate.symbol}: not listed/tradable`);
      continue;
    }
    const tick = Number(inst.price_increment ?? 0.001);
    const existing = held.get(candidate.symbol);
    const existingValue = existing ? Math.abs(Number(existing.cost_basis ?? 0)) : 0;

    // Probe first when we hold nothing (or only a previous probe): the
    // fill price is our quote.
    let price: number | null = null;
    if (!existing || Number(existing.qty) <= PROBE_QTY) {
      const probe = await placeOrder({
        symbol: candidate.symbol,
        side: "buy",
        qty: PROBE_QTY,
        limitPrice: tickFloor(0.999, tick),
        note: `probe: ${candidate.thesis}`,
      });
      if (probe.filledQty <= 0 || probe.avgFillPrice == null) {
        console.log(`skip ${candidate.symbol}: probe did not fill (${probe.status})`);
        continue;
      }
      price = probe.avgFillPrice;
      exposure += probe.filledQty * price;
    } else {
      price = existing.mark_price != null ? Number(existing.mark_price) : Number(existing.avg_cost);
    }

    const frac = targetFrac(price);
    if (frac === 0) {
      console.log(`hold probe only ${candidate.symbol}: price ${price} outside [0.75, 0.99]`);
      continue;
    }
    const targetValue = Math.min(equity * frac, exposureCap - exposure + existingValue);
    const alreadyValue = existingValue + (existing ? 0 : PROBE_QTY * price);
    const topUpValue = targetValue - alreadyValue;
    if (topUpValue < 50) {
      console.log(`already sized ${candidate.symbol}: ~${alreadyValue.toFixed(2)} vs target ${targetValue.toFixed(2)}`);
      continue;
    }
    // Pay at most a couple of ticks over the probe price for the top-up.
    const limit = tickFloor(Math.min(0.995, price + 2 * tick), tick);
    const qty = Math.floor(topUpValue / limit);
    if (qty < Number(inst.min_qty ?? 5)) continue;
    const filled = await placeOrder({
      symbol: candidate.symbol,
      side: "buy",
      qty,
      limitPrice: limit,
      note: `top-up to ${(frac * 100).toFixed(1)}% of equity at probe price ${price}`,
    });
    if (filled.avgFillPrice != null) exposure += filled.filledQty * filled.avgFillPrice;
  }

  const after = await api("/v1/account");
  console.log(
    `done: equity ${after.equity} cash ${after.cash} exposure ~${exposure.toFixed(2)} ` +
      `(${((exposure / equity) * 100).toFixed(2)}% of equity), orders sent this run recorded in ${STATE_PATH}`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
