import assert from 'node:assert/strict';
import { PaymentError } from '../../server/paymentLogic';
import { loadPaymentActor, submitPayment, decidePayment, type PaymentCaller } from '../../server/paymentService';
import { resolveStudentFee } from '../../lib/fees';

// BATCH 137: the payment path resolves the fee LIVE from the student's
// programme picks (the batch 121 display rule) instead of the stale stored
// copy the save route wrote (first programme's fee only). A student on two
// programmes whose stored fee is only the first programme's fee was refused
// payments the real balance allows: 5,000 + 8,000 fee, 4,000 paid showed a
// 9,000 balance on every screen but the payment check computed 1,000.
console.log('--- batch137: the payment path runs on the live programme fee ---');

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

class FakeSnap {
  constructor(public id: string, private d: Record<string, any> | undefined) {}
  get exists() { return this.d !== undefined; }
  data() { return this.d === undefined ? undefined : clone(this.d); }
}
class FakeQuerySnap {
  constructor(public docs: FakeSnap[]) {}
  get size() { return this.docs.length; }
}
class FakeQuery {
  constructor(private db: FakeDb, private coll: string, private filters: Array<[string, any]> = [], private max = Infinity) {}
  where(field: string, op: string, value: any) {
    assert.equal(op, '==');
    return new FakeQuery(this.db, this.coll, [...this.filters, [field, value]], this.max);
  }
  limit(n: number) { return new FakeQuery(this.db, this.coll, this.filters, n); }
  async get() { return this.__run(); }
  async __run() {
    const docs: FakeSnap[] = [];
    for (const [key, d] of this.db.store) {
      const [c, id] = key.split('/');
      if (c !== this.coll) continue;
      if (this.filters.every(([f, v]) => d[f] === v)) docs.push(new FakeSnap(id, d));
    }
    return new FakeQuerySnap(docs.slice(0, this.max));
  }
}
class FakeRef {
  constructor(private db: FakeDb, public coll: string, public id: string) {}
  get key() { return `${this.coll}/${this.id}`; }
  async get() { return new FakeSnap(this.id, this.db.store.get(this.key)); }
}
class FakeCollection extends FakeQuery {
  constructor(private db2: FakeDb, private name: string) { super(db2, name); }
  doc(id?: string) { return new FakeRef(this.db2, this.name, id ?? `auto-${++this.db2.autoId}`); }
}
class FakeDb {
  store = new Map<string, Record<string, any>>();
  autoId = 0;
  collection(name: string) { return new FakeCollection(this, name); }
  seed(coll: string, id: string, data: Record<string, any>) { this.store.set(`${coll}/${id}`, clone(data)); }
  get(coll: string, id: string) { return clone(this.store.get(`${coll}/${id}`)); }
  all(coll: string): Array<Record<string, any>> {
    return [...this.store.entries()].filter(([k]) => k.startsWith(coll + '/')).map(([k, v]) => ({ id: k.split('/')[1], ...clone(v) }));
  }
  async runTransaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
    const writes: Array<() => void> = [];
    const tx = {
      get: async (x: any) => (x instanceof FakeRef ? x.get() : x.__run()),
      set: (ref: FakeRef, data: any) => writes.push(() => this.store.set(ref.key, clone(data))),
      update: (ref: FakeRef, data: any) =>
        writes.push(() => {
          const cur = this.store.get(ref.key);
          assert.ok(cur, 'update of a missing doc');
          this.store.set(ref.key, { ...cur, ...clone(data) });
        }),
    };
    const out = await fn(tx);
    writes.forEach((w) => w());
    return out;
  }
}

// The exact shape from the live report: NECO 5,000 + JAMB 8,000, the stored
// copy still carrying only NECO's 5,000, and 4,000 already paid.
const NECO = { id: 'prog-neco', centreId: 'c1', name: 'NECO', fee: 5000, status: 'Active' };
const JAMB = { id: 'prog-jamb', centreId: 'c1', name: 'JAMB', fee: 8000, status: 'Active' };
const picks = [
  { programmeId: 'prog-neco', programmeName: 'NECO' },
  { programmeId: 'prog-jamb', programmeName: 'JAMB' },
];
const multiStudent = () => ({
  uid: 'u-multi', name: 'Gbamu Test', centreId: 'c1',
  totalFee: 5000, paidAmount: 4000, outstandingBalance: 1000, paymentStatus: 'Partial',
  programmes: picks,
});

const fresh = (programmes: any[] = [NECO, JAMB]) => {
  const db = new FakeDb();
  db.seed('students', 'stu-multi', multiStudent());
  db.seed('students', 'stu-single', {
    uid: 'u-single', name: 'One Programme', centreId: 'c1',
    totalFee: 5000, paidAmount: 4000, outstandingBalance: 1000, paymentStatus: 'Partial',
    programmeId: 'prog-neco', programmeName: 'NECO',
  });
  db.seed('students', 'stu-override', { ...multiStudent(), uid: 'u-override', feeOverride: true });
  db.seed('students', 'stu-legacy', { uid: 'u-legacy', name: 'Legacy', totalFee: 5000, paidAmount: 4000 });
  db.seed('students', 'stu-ghost', { ...multiStudent(), uid: 'u-ghost', name: 'Ghost Picks' });
  db.seed('admins', 'u-adm1', { centreId: 'c1' });
  for (const p of programmes) db.seed('programmes', p.id, p);
  return db;
};
const user = (uid: string, tos = false): PaymentCaller => ({ uid, email: `${uid}@test.com`, tos });
const as = async (db: FakeDb, c: PaymentCaller) => ({ c, a: await loadPaymentActor(db as any, c) });
const record = (db: FakeDb, who: { c: PaymentCaller; a: any }, studentId: string, amount: number) =>
  submitPayment(db as any, who.c, who.a, { studentId, amount, method: 'Bank Transfer' });
const claim = (db: FakeDb, who: { c: PaymentCaller; a: any }, studentId: string, amount: number) =>
  submitPayment(db as any, who.c, who.a, { studentId, amount, method: 'Bank Transfer' });
// BATCH 342: the confirm path's overdue-lock release reaches the real Admin
// SDK through a lazy import in production. The tests get a stub so this file
// never touches live Firebase either (the same seam paymentService.test.ts
// stubs).
const releaseStub = async () => ({ restored: false });
const decide = (db: FakeDb, who: { c: PaymentCaller; a: any }, paymentId: string, action: 'confirm' | 'reject', win?: { effectiveFrom: string; expiresAt: string }) =>
  decidePayment(db as any, who.c, who.a, { paymentId, action, effectiveFrom: win?.effectiveFrom, expiresAt: win?.expiresAt, releaseLock: releaseStub });
const rejectsWith = async (p: Promise<unknown>, status: number, message?: string) => {
  await assert.rejects(p, (e: unknown) => {
    const ok = e instanceof PaymentError && e.status === status && (!message || e.message.includes(message));
    assert.ok(ok, `expected ${status}${message ? ` ${message}` : ''}, got ${(e as Error).message}`);
    return ok;
  });
};
const feesOf = (db: FakeDb, id: string) => {
  const s = db.get('students', id)!;
  return { fee: s.totalFee, paid: s.paidAmount, out: s.outstandingBalance, status: s.paymentStatus };
};

let passed = 0;
const test = async (name: string, fn: () => Promise<void> | void) => {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
};

(async () => {
  await test('the fee resolver prices a two-programme pick set at the sum, or the package price when one matches', () => {
    const programmes = [NECO, JAMB] as any;
    assert.equal(resolveStudentFee({ programmes: picks } as any, programmes), 13000);
    assert.equal(resolveStudentFee({ programmes: [picks[0]] } as any, programmes), 5000);
    const pkg = { id: 'pkg-1', centreId: 'c1', programmeIds: ['prog-neco', 'prog-jamb'], packagePrice: 12000 };
    assert.equal(resolveStudentFee({ programmes: picks } as any, programmes, [pkg] as any), 12000);
  });

  await test('the reported case is fixed: recording 6,000 for a 5,000+8,000 student with 4,000 paid is accepted', async () => {
    const db = fresh();
    const out: any = await record(db, await as(db, user('u-adm1')), 'stu-multi', 6000);
    assert.equal(out.pending, false);
    assert.deepEqual(feesOf(db, 'stu-multi'), { fee: 13000, paid: 10000, out: 3000, status: 'Partial' });
    const pay = db.get('payments', out.payment.id)!;
    assert.equal(pay.totalFee, 13000);
    assert.equal(pay.balance, 3000);
    assert.equal(pay.status, 'Partial');
  });

  await test('the payment is still capped at the LIVE outstanding, not opened ended', async () => {
    const db = fresh();
    await rejectsWith(record(db, await as(db, user('u-adm1')), 'stu-multi', 9001), 400, '(9000)');
    assert.deepEqual(feesOf(db, 'stu-multi'), { fee: 5000, paid: 4000, out: 1000, status: 'Partial' });
    assert.equal(db.all('payments').length, 0);
  });

  await test('a student claim runs on the live balance too, and the stored copy only heals when a payment applies', async () => {
    const db = fresh();
    const out: any = await claim(db, await as(db, user('u-multi')), 'stu-multi', 6000);
    assert.equal(out.pending, true);
    assert.equal(out.payment.balance, 9000);
    assert.deepEqual(feesOf(db, 'stu-multi'), { fee: 5000, paid: 4000, out: 1000, status: 'Partial' });
    await rejectsWith(claim(db, await as(db, user('u-multi')), 'stu-multi', 9001), 400, '(9000)');
  });

  await test('confirming a pending claim applies it to the live fee and writes the fee back', async () => {
    const db = fresh();
    const r: any = await claim(db, await as(db, user('u-multi')), 'stu-multi', 6000);
    const out: any = await decide(db, await as(db, user('u-adm1')), r.payment.id, 'confirm', { effectiveFrom: '2026-12-10', expiresAt: '2027-01-10' });
    assert.equal(out.status, 'Partial');
    assert.deepEqual(feesOf(db, 'stu-multi'), { fee: 13000, paid: 10000, out: 3000, status: 'Partial' });
    assert.equal(db.get('payments', r.payment.id)!.balance, 3000);
  });

  await test('single-programme students are unchanged, including a live fee edit reaching the payment check', async () => {
    const db = fresh();
    const adm = await as(db, user('u-adm1'));
    assert.deepEqual(await record(db, adm, 'stu-single', 1000).then((r: any) => r.pending), false);
    assert.deepEqual(feesOf(db, 'stu-single'), { fee: 5000, paid: 5000, out: 0, status: 'Paid' });
    const db2 = fresh([{ ...NECO, fee: 6000 }, JAMB]);
    await rejectsWith(record(db2, await as(db2, user('u-adm1')), 'stu-single', 2001), 400, '(2000)');
    assert.deepEqual(await record(db2, await as(db2, user('u-adm1')), 'stu-single', 2000).then((r: any) => r.pending), false);
    assert.deepEqual(feesOf(db2, 'stu-single'), { fee: 6000, paid: 6000, out: 0, status: 'Paid' });
  });

  await test('a fee the admin set for one student (feeOverride) still wins over the live sum', async () => {
    const db = fresh();
    await rejectsWith(record(db, await as(db, user('u-adm1')), 'stu-override', 1001), 400, '(1000)');
    assert.deepEqual(await record(db, await as(db, user('u-adm1')), 'stu-override', 1000).then((r: any) => r.pending), false);
    assert.deepEqual(feesOf(db, 'stu-override'), { fee: 5000, paid: 5000, out: 0, status: 'Paid' });
  });

  await test('a student with no facility on the record keeps the stored-fee math', async () => {
    const db = fresh();
    await rejectsWith(record(db, await as(db, user('u-adm1')), 'stu-legacy', 1001), 403);
    const out: any = await claim(db, await as(db, user('u-legacy')), 'stu-legacy', 1000);
    assert.equal(out.pending, true);
    assert.equal(out.payment.totalFee, 5000);
  });

  await test('every programme gone or archived: nothing is owed, so nothing can be paid', async () => {
    const db = fresh([]);
    await rejectsWith(record(db, await as(db, user('u-adm1')), 'stu-ghost', 1000), 400, 'no outstanding balance');
    assert.deepEqual(feesOf(db, 'stu-ghost'), { fee: 5000, paid: 4000, out: 1000, status: 'Partial' });
  });

  console.log(`--- batch137: ALL ${passed} CHECKS PASSED ---`);
})().catch((e) => {
  console.error('✗ batch137 FAILED:', e);
  process.exit(1);
});
