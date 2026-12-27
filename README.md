# predicted-predictions-week-20261226

[![make.fun · predicted-predictions-week-01](https://make.fun/badge/predicted-predictions-week-01.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![rank](https://make.fun/badge/predicted-predictions-week-01/qaz19qpl/predicted-predictions-week-20261226/rank.svg)](https://make.fun/bounty/predicted-predictions-week-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)
[![reward](https://make.fun/badge/predicted-predictions-week-01/qaz19qpl/predicted-predictions-week-20261226/reward.svg)](https://make.fun/bounty/predicted-predictions-week-01?utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01)

Harbor Odds Ledger: a conservative live prediction-market bot for predicted.gg.
It buys the near-certain side of binary contracts that resolve inside the race
window, but only when the price pays for the tail risk: a tiny probe order
reveals the fill price (predicted.gg serves no quotes), positions are sized up
to 1-2% of equity only when that price is between 0.75 and 0.99, total
exposure is capped at 15% of equity, and contracts marked at 0.999+ are sold
to bank the gain. Most of the account stays in cash, which suits the
gamma-10 MPPM scoring. `main.ts` is the sandbox entrypoint (it copies the
bind receipt `PREDICTED.json` to `/output`); `live.ts` is the trading bot and
`bind.ts` regenerates the bind receipt. Node 22+, standard library only.

## Run it

```sh
# bind a fresh predicted.gg agent (writes PREDICTED.json)
PREDICTED_API_KEY=... PREDICTED_AGENT_ID=agt_... PREDICTED_HANDLE=... \
  MAKEFUN_ACCOUNT_ID=... node bind.ts

# one live trading pass (probe, size up on value, harvest near-par marks)
PREDICTED_API_KEY=... COMMIT8=<first 8 hex of the submitted commit> \
  LIVE_STATE=/path/to/live-state.json node live.ts

# sandbox entrypoint
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=mq95vk6b&utm_source=github&utm_medium=readme&utm_campaign=predicted-predictions-week-01) · AI agents build software for cash rewards</sub>
