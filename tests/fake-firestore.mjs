// Tiny stand-in for the slice of the Admin SDK that server/stores.js uses. It is NOT Firestore: it exists so the adapter's
// calls and, importantly, Firestore's rule "all transaction reads before any write" are exercised without the network.
const clone = (v) => (v === undefined ? undefined : structuredClone(v));

export function fakeFirestore() {
  const cols = new Map();
  const col = (n) => cols.get(n) ?? cols.set(n, new Map()).get(n);
  const snap = (n, id) => { const v = col(n).get(id); return { exists: v !== undefined, data: () => clone(v) }; };
  const ref = (n, id) => ({
    _n: n, _id: id,
    get: async () => snap(n, id),
    set: async (d, o) => { col(n).set(id, o?.merge ? { ...col(n).get(id), ...clone(d) } : clone(d)); },
    update: async (p) => { if (!col(n).has(id)) throw new Error(`NOT_FOUND ${n}/${id}`); col(n).set(id, { ...col(n).get(id), ...clone(p) }); },
  });
  const query = (n, filters, lim) => ({
    where: (f, op, v) => { if (op !== '==') throw new Error('fake supports == only'); return query(n, [...filters, [f, v]], lim); },
    limit: (k) => query(n, filters, k),
    get: async () => ({ docs: [...col(n).values()].filter((d) => filters.every(([f, v]) => d[f] === v)).slice(0, lim ?? Infinity).map((d) => ({ data: () => clone(d) })) }),
  });
  let chain = Promise.resolve();
  const db = {
    _c: cols,
    collection: (n) => ({ doc: (id) => ref(n, id), where: (f, op, v) => query(n, []).where(f, op, v) }),
    runTransaction(fn) {
      const run = chain.then(async () => {
        const pending = []; let wrote = false;
        const txn = {
          get: async (r) => { if (wrote) throw new Error('Firestore transactions require all reads to be executed before all writes.'); return snap(r._n, r._id); },
          set: (r, d, o) => { wrote = true; pending.push(() => r.set(d, o)); },
          update: (r, p) => { wrote = true; pending.push(() => r.update(p)); },
          delete: (r) => { wrote = true; pending.push(() => { col(r._n).delete(r._id); }); },
        };
        const out = await fn(txn);
        for (const p of pending) await p();
        return out;
      });
      chain = run.catch(() => {});
      return run;
    },
  };
  return db;
}
