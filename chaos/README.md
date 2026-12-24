# chaos/

Tools that break things on purpose. None of this is part of the library.

| File | What it does |
| --- | --- |
| `proxy/proxy.mjs` | Fault-injecting JSON-RPC proxy: `startProxy({ upstream, seed, rules, log })` gives `{ url, stats, setRules, stop }` |
| `points.mjs` | Named points inside a payment, seen through wrappers around the store and the client |
| `crash-worker.mjs` | One server as a process of its own; it can kill itself, without cleanup, at a named point |
| `run-worker.mjs` | Starts a worker and reads back what it did |

The live scripts that use them are in `scripts/live/`.

## Proxy rules

Set per JSON-RPC method, or under `"*"` for every method without its own entry (an own entry replaces
`"*"`, it does not add to it). Which calls are hit depends only on the seed, the method and how many
calls that method has had.

| Rule | Effect |
| --- | --- |
| `dropRequest: 0-100` | Percent never forwarded; the client gets no answer and times out |
| `dropReply: 0-100` | Percent forwarded, with the reply thrown away; the client times out |
| `http5xx: 0-100` | Percent answered 503 and never forwarded |
| `delayMs` | Every call waits this long first |
| `rewriteSendStatus: { PENDING: "TRY_AGAIN_LATER" }` | `sendTransaction` only: the transaction is forwarded, but its reply is falsified |

Still to come in M3: the large chaos run, the naive baseline and the ledger audit script.
