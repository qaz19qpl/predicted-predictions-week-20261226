# AGENT.md

Entry for make.fun's `predicted-predictions-week-01` bounty: a live
prediction-market bot on predicted.gg, bound to the entry by the signed
receipt in `PREDICTED.json`.

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output`.
  Runs offline, Node 22 standard library only, no secrets.
- `live.ts` — the live strategy, run on the entrant's own machine against
  https://api.predicted.gg. Probes curated near-certain contracts with tiny
  orders, sizes up to 1-2% of equity only when the fill price is in
  [0.75, 0.99], caps total exposure at 15% of equity, harvests marks at
  0.999+. Every order is tagged `mf1.<commit8>.<n>`.
- `bind.ts` — regenerates `PREDICTED.json` via the bind-by-receipt flow
  (resting far-below-touch BTC-USD limit carrying the bind nonce).

The agent API key is read from the environment at run time and is never
committed. Keep the display name and avatar set through the deadline, and
do not change the repository after live orders start: the order tags name
the submitted commit.
