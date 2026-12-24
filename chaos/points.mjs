// Named points inside a payment, seen from outside the library: wrappers around the store and the
// Stellar client report when the engine passes one. What happens there is up to the caller (die,
// wait, change the network), so none of this is in the library.

/** Where chaos/crash-worker.mjs can kill the process, and the failure state each one proves. */
export const CRASH_POINTS = {
  "before-intent-saved": "F07",
  "after-intent-saved": "F08",
  "after-attempt-saved": "F08",
  "after-send": "F09",
  "after-landing": "F09",
};

/**
 * @param {(point: string, detail: object) => unknown} reach Called at every point. The engine waits
 *   for it at "before-send", "after-send" and "after-landing"; the store's points are synchronous.
 */
export function instrument({ store, rpc, reach }) {
  // A write is only real once its transaction has committed, so points inside one wait for that.
  let depth = 0;
  let waiting = [];
  const saved = (point, detail) => (depth ? waiting.push([point, detail]) : reach(point, detail));

  const storeHooks = {
    transaction(fn) {
      depth++;
      let result;
      try {
        result = store.transaction(fn);
      } catch (e) {
        if (depth === 1) waiting = [];
        throw e;
      } finally {
        depth--;
      }
      if (depth === 0) for (const [point, detail] of waiting.splice(0)) reach(point, detail);
      return result;
    },
    createIntent(intent) {
      reach("before-intent-saved", {});
      store.createIntent(intent);
      saved("after-intent-saved", {});
    },
    addAttempt(attempt) {
      store.addAttempt(attempt);
      saved("after-attempt-saved", { txHash: attempt.txHash });
    },
    updateAttempt(key, n, change) {
      store.updateAttempt(key, n, change);
      if (change.result) saved("after-attempt-result", { n, result: change.result });
    },
  };
  const rpcHooks = {
    async send(signedXdr) {
      await reach("before-send", { signedXdr });
      let reply;
      try {
        reply = await rpc.send(signedXdr);
      } catch (e) {
        await reach("after-send", { replyLost: true }); // it may have arrived all the same (F01)
        throw e;
      }
      await reach("after-send", {});
      return reply;
    },
    async getTx(hash) {
      const seen = await rpc.getTx(hash);
      if (seen.status === "SUCCESS") await reach("after-landing", { txHash: hash, ledger: seen.ledger });
      return seen;
    },
  };
  return { store: overlay(store, storeHooks), rpc: overlay(rpc, rpcHooks) };
}

/** `target`, with some methods replaced. */
export function overlay(target, hooks) {
  return new Proxy(target, {
    get(_, name) {
      if (Object.hasOwn(hooks, name)) return hooks[name];
      const value = target[name];
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
