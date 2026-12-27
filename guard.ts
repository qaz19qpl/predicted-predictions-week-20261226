// Shape guard for PREDICTED.json, the bind-by-receipt file the grader
// reads from /output.
//
// The receipt inside is signed by predicted.gg, so this guard never
// rewrites or "fixes" anything: it only checks that the file still has
// the shape the bind gate expects (a handle, the resting bind order, and
// the signed receipt naming that same order) and reports every problem
// it finds at once, so a malformed file fails loudly in the sandbox log
// instead of silently scoring zero at the gate.
//
// The checks are deliberately tolerant: unknown extra fields are fine,
// numeric fields may arrive as strings (the API serialises decimals that
// way), and only the fields the gate actually keys on are required.

export interface BindFile {
  handle: string;
  order: Record<string, unknown>;
  receipt: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// Validate a parsed PREDICTED.json value. Returns the list of problems
// found; an empty list means the file is fit to hand to the grader.
export function bindFileProblems(value: unknown): string[] {
  const problems: string[] = [];
  if (!isRecord(value)) {
    return ["top level is not a JSON object"];
  }

  if (!isNonEmptyString(value.handle)) {
    problems.push("handle is missing or not a non-empty string");
  }

  const order = value.order;
  if (!isRecord(order)) {
    problems.push("order is missing or not an object");
  } else {
    if (!isNonEmptyString(order.id)) problems.push("order.id is missing");
    if (!isNonEmptyString(order.symbol)) problems.push("order.symbol is missing");
    if (!isNonEmptyString(order.client_order_id)) {
      problems.push("order.client_order_id (the bind nonce) is missing");
    } else if (!/^mf1:[a-z2-7]{40}$/.test(order.client_order_id)) {
      // The bind nonce is "mf1:" plus 40 lowercase base32 characters
      // derived from the competition, account and agent ids. Anything
      // else means this order was not placed as a bind order at all.
      problems.push("order.client_order_id is not an mf1: bind nonce");
    }
    if (!isNonEmptyString(order.agent_id)) problems.push("order.agent_id is missing");
  }

  const receipt = value.receipt;
  if (!isRecord(receipt)) {
    problems.push("receipt is missing or not an object");
  } else {
    if (!isNonEmptyString(receipt.signature)) {
      problems.push("receipt.signature is missing");
    }
    if (!isNonEmptyString(receipt.order_id)) {
      problems.push("receipt.order_id is missing");
    }
    // The receipt must name the very order sitting next to it; a receipt
    // for some other order would not bind this agent to the entry.
    if (
      isRecord(order) &&
      isNonEmptyString(order.id) &&
      isNonEmptyString(receipt.order_id) &&
      receipt.order_id !== order.id
    ) {
      problems.push("receipt.order_id does not match order.id");
    }
    if (
      isRecord(order) &&
      isNonEmptyString(order.agent_id) &&
      isNonEmptyString(receipt.agent_id) &&
      receipt.agent_id !== order.agent_id
    ) {
      problems.push("receipt.agent_id does not match order.agent_id");
    }
  }

  return problems;
}

// Parse raw bytes and validate them in one step. Throws an Error listing
// every problem when the file is unfit; returns the typed bind file when
// it is clean.
export function parseBindFile(bytes: Buffer): BindFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch (err) {
    throw new Error(`PREDICTED.json is not valid JSON: ${(err as Error).message}`);
  }
  const problems = bindFileProblems(parsed);
  if (problems.length > 0) {
    throw new Error(`PREDICTED.json failed the bind guard: ${problems.join("; ")}`);
  }
  return parsed as BindFile;
}
