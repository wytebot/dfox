/**
 * Storage adapters. Both expose the same small surface so billing.js never touches Firestore directly:
 *   tx(fn)  - atomic read-then-write block; fn gets { getOrder, getEnt, getOpen, setOrder, patchOrder, setEnt, setOpen }.
 *             All reads must happen before any write (a Firestore transaction rule), and writes apply on commit.
 * Collections (Admin SDK only; firestore.rules denies every client): entitlements/{uid}, billingOrders/{reference},
 * billingOpen/{uid_plan}, billingCustomers/{uid}, billingLimits/{key}.
 */

export function firestoreStore(db) {
  const orders = db.collection('billingOrders');
  const ents = db.collection('entitlements');
  const open = db.collection('billingOpen');
  const customers = db.collection('billingCustomers');
  const limits = db.collection('billingLimits');
  const data = (s) => (s.exists ? s.data() : null);

  const wrap = (txn) => ({
    getOrder: async (ref) => data(await txn.get(orders.doc(ref))),
    getEnt: async (uid) => data(await txn.get(ents.doc(uid))),
    getOpen: async (slot) => data(await txn.get(open.doc(slot))),
    setOrder: (ref, doc) => { txn.set(orders.doc(ref), doc); },
    patchOrder: (ref, patch) => { txn.update(orders.doc(ref), patch); },
    setEnt: (uid, doc) => { txn.set(ents.doc(uid), doc); },
    setOpen: (slot, doc) => { txn.set(open.doc(slot), doc); },
  });

  return {
    tx: (fn) => db.runTransaction(async (txn) => fn(wrap(txn))),
    getEnt: async (uid) => data(await ents.doc(uid).get()),
    getOrder: async (ref) => data(await orders.doc(ref).get()),
    patchOrder: async (ref, patch) => { await orders.doc(ref).update(patch); },
    patchOpen: async (slot, patch) => { await open.doc(slot).set(patch, { merge: true }); },
    releaseOpen: (slot, reference) => db.runTransaction(async (txn) => {
      const s = await txn.get(open.doc(slot));
      if (s.exists && s.data().reference === reference) txn.delete(open.doc(slot));
    }),
    listPendingOrders: async (uid, n) => {
      const snap = await orders.where('uid', '==', uid).where('status', '==', 'pending').limit(n).get();
      return snap.docs.map((d) => d.data());
    },
    getCustomerId: async (uid, email) => { const c = data(await customers.doc(uid).get()); return c && (!email || String(c.email || '').trim().toLowerCase() === String(email).trim().toLowerCase()) ? c.customerId || null : null; },
    setCustomerId: async (uid, customerId, email) => { await customers.doc(uid).set({ customerId, email }); },
    /** Fixed-window counter. Returns false once `limit` hits have landed inside the window. */
    hit: (key, limit, windowMs, t0) => db.runTransaction(async (txn) => {
      const ref = limits.doc(key);
      const cur = data(await txn.get(ref));
      const fresh = !cur || t0 - cur.start >= windowMs;
      if (!fresh && cur.count >= limit) return false;
      txn.set(ref, fresh ? { start: t0, count: 1 } : { start: cur.start, count: cur.count + 1 });
      return true;
    }),
  };
}

/** In-memory twin used by the tests. Reads see committed state only; writes apply on commit; one tx at a time. */
export function memoryStore() {
  const col = { orders: new Map(), ents: new Map(), open: new Map(), customers: new Map(), limits: new Map() };
  const clone = (v) => (v == null ? null : structuredClone(v));
  let chain = Promise.resolve();

  const tx = (fn) => {
    const run = chain.then(async () => {
      const writes = [];
      const out = await fn({
        getOrder: async (r) => clone(col.orders.get(r)),
        getEnt: async (u) => clone(col.ents.get(u)),
        getOpen: async (s) => clone(col.open.get(s)),
        setOrder: (r, d) => writes.push(() => col.orders.set(r, clone(d))),
        patchOrder: (r, p) => writes.push(() => {
          if (!col.orders.has(r)) throw new Error(`no order ${r}`);
          col.orders.set(r, { ...col.orders.get(r), ...clone(p) });
        }),
        setEnt: (u, d) => writes.push(() => col.ents.set(u, clone(d))),
        setOpen: (s, d) => writes.push(() => col.open.set(s, clone(d))),
      });
      writes.forEach((w) => w());
      return out;
    });
    chain = run.catch(() => {});
    return run;
  };

  return {
    _col: col,
    tx,
    getEnt: async (u) => clone(col.ents.get(u)),
    getOrder: async (r) => clone(col.orders.get(r)),
    patchOrder: (r, p) => tx(async (t) => { t.patchOrder(r, p); }),
    patchOpen: (s, p) => tx(async (t) => { const cur = (await t.getOpen(s)) || {}; t.setOpen(s, { ...cur, ...p }); }),
    releaseOpen: (s, ref) => { const cur = col.open.get(s); if (cur && cur.reference === ref) col.open.delete(s); return Promise.resolve(); },
    listPendingOrders: async (uid, n) => [...col.orders.values()].filter((o) => o.uid === uid && o.status === 'pending').slice(0, n).map(clone),
    getCustomerId: async (u, email) => { const c = col.customers.get(u); return c && (!email || String(c.email || '').trim().toLowerCase() === String(email).trim().toLowerCase()) ? c.customerId || null : null; },
    setCustomerId: async (u, customerId, email) => { col.customers.set(u, { customerId, email }); },
    hit: async (key, limit, windowMs, t0) => {
      const cur = col.limits.get(key);
      const fresh = !cur || t0 - cur.start >= windowMs;
      if (!fresh && cur.count >= limit) return false;
      col.limits.set(key, fresh ? { start: t0, count: 1 } : { start: cur.start, count: cur.count + 1 });
      return true;
    },
  };
}
