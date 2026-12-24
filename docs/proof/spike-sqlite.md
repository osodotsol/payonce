# Spike: `node:sqlite` unique-key insert race — 24 Dec 2026

Script: `bench/spike-sqlite.mjs` · Node v24.23.0 · Windows 11

Result: **PASS** in both forms. A `PRIMARY KEY` on the intent key lets exactly one insert
through, in one process with two connections and with 4 separate processes racing on the
same key. The losers fail with `ERR_SQLITE_ERROR` (`UNIQUE constraint failed: intents.key`).

```
# Spike: node:sqlite unique-key race
node v24.23.0
database: temporary file (deleted after the run)

## Same process, two connections
first insert:  {"ok":true}
second insert: {"ok":false,"code":"ERR_SQLITE_ERROR","message":"UNIQUE constraint failed: intents.key"}
rows for key:  1
result: PASS (exactly one insert through)

## 4 separate processes racing on the same key
winners: 1, losers: 3, rows for key: 1
loser error code(s): ERR_SQLITE_ERROR
result: PASS (exactly one insert through)
```

Confirms D5: the default store can be Node's built-in `node:sqlite` with the key as
`PRIMARY KEY`; the store maps `ERR_SQLITE_ERROR` on insert to `KeyConflict` (R1, F10, F14).
