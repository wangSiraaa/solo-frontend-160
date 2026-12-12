'use strict';
const assert = require('assert');
const P = require('../public/porcelain.js');

let pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); pass++; console.log('ok   ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + ' :: ' + e.message); }
}
const mem = () => process.memoryUsage();

// Independent brute-force reference: all k in [0,n) where rot(b,k) === a.
function bruteOffsets(a, b) {
  const n = a.length;
  if (n !== b.length) return [];
  const out = [];
  for (let k = 0; k < n; k++) {
    let good = true;
    for (let i = 0; i < n; i++) if (a[i] !== b[(k + i) % n]) { good = false; break; }
    if (good) out.push(k);
  }
  return out;
}

ok('rotation match, offset equals independent brute force', () => {
  const a = 'ABCDEFGH'.repeat(2).split('');
  const b = a.slice(9).concat(a.slice(0, 9));
  const m = P.matchRings(a, b);
  const ref = bruteOffsets(a, b);
  assert.strictEqual(m.match, true);
  assert.deepStrictEqual(m.offsets, ref);
  assert.strictEqual(m.offset, ref[0]);
});

ok('repeated motif reports smallest of several offsets', () => {
  const a = 'ABABABABABABABAB'.split('');
  const b = a.slice(4).concat(a.slice(0, 4));
  const m = P.matchRings(a, b);
  const ref = bruteOffsets(a, b);
  assert.ok(ref.length > 1, 'expected multiple alignments');
  assert.deepStrictEqual(m.offsets, ref);
  assert.strictEqual(m.offset, Math.min.apply(null, ref));
});

ok('direction never reversed', () => {
  const a = 'ABCDEFGHIJKLMNOP'.split('');
  assert.strictEqual(P.matchRings(a, P.reverseCells(a)).match, false);
});

ok('single colour swap breaks match', () => {
  const a = 'ABCDEFGHIJKLMNOP'.split('');
  const b = a.slice(); b[5] = 'Z';
  assert.strictEqual(P.matchRings(a, b).match, false);
});

ok('length mismatch never matches', () => {
  const a = 'ABCDEFGHIJKLMNOP'.split('');
  assert.strictEqual(P.matchRings(a, a.concat(['A'])).match, false);
});

ok('64-pair dataset, all start points', () => {
  const store = P.createStore({ load: false });
  const rep = P.checkDataset(store, P.makePairDataset(64));
  assert.strictEqual(rep.total, 64);
  assert.strictEqual(rep.passed, 64, 'failed: ' + JSON.stringify(rep.results.filter(r => !r.pass)));
});

ok('edit one colour requires new ring for re-check', () => {
  const s = P.createStore({ load: false });
  const a = 'ABCDEFGHIJKLMNOP'.split('');
  s.addBag({ id: 'A', cells: a });
  s.addBag({ id: 'B', cells: P.rotate(a, 3) });
  assert.strictEqual(s.compare('A', 'B').match, true);
  s.editCell('A', 7, 'Z');
  assert.strictEqual(s.compare('A', 'B').match, false);
});

ok('held bag blocks trial join; other pair still proceed', () => {
  const s = P.createStore({ load: false });
  const a = 'ABCDEFGHIJKLMNOP'.split('');
  s.addBag({ id: 'A', cells: a });
  s.addBag({ id: 'B', cells: P.rotate(a, 3) });
  s.addBag({ id: 'C', cells: P.rotate(a, 5) });
  s.setHold('B', true);
  assert.strictEqual(s.requestTrialJoin('A', 'B').reason, 'held');
  const r2 = s.requestTrialJoin('A', 'C');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.order.offset, bruteOffsets(a, P.rotate(a, 5))[0]);
});

ok('no-match cannot produce trial join', () => {
  const s = P.createStore({ load: false });
  const a = 'ABCDEFGHIJKLMNOP'.split('');
  s.addBag({ id: 'A', cells: a });
  s.addBag({ id: 'B', cells: P.reverseCells(a) });
  assert.strictEqual(s.requestTrialJoin('A', 'B').reason, 'no-match');
});

ok('references become stale after edit, reorganise refreshes', () => {
  const s = P.createStore({ load: false });
  s.addBag({ id: 'A', cells: 'ABCDEFGHIJKLMNOP'.split('') });
  s.prepareReference('A');
  assert.strictEqual(s.getReference('A').valid, true);
  s.editCell('A', 2, 'Z');
  const ref = s.getReference('A');
  assert.strictEqual(ref.exists, true);
  assert.strictEqual(ref.valid, false);
  s.refreshReferences();
  assert.strictEqual(s.getReference('A').valid, true);
});

ok('hold survives edit and reorganise', () => {
  const s = P.createStore({ load: false });
  s.addBag({ id: 'A', cells: 'ABCDEFGHIJKLMNOP'.split('') });
  s.setHold('A', true);
  s.editCell('A', 0, 'Q');
  s.refreshReferences();
  assert.strictEqual(s.isHeld('A'), true);
});

ok('20 trial joins pin offsets and stay under 9 MB growth', () => {
  const s = P.createStore({ load: false });
  const pairs = [];
  for (let i = 0; i < 20; i++) {
    const base = Array.from({ length: 128 }, (_, k) => String.fromCharCode(65 + ((k * (i + 1)) % 8)));
    const other = P.rotate(base, (i * 3) % 128);
    s.addBag({ id: 'A' + i, cells: base });
    s.addBag({ id: 'B' + i, cells: other });
    pairs.push([base, other]);
  }
  const before = mem().heapUsed;
  for (let i = 0; i < 20; i++) {
    const r = s.requestTrialJoin('A' + i, 'B' + i);
    assert.strictEqual(r.ok, true, JSON.stringify(r));
    assert.strictEqual(r.order.offset, bruteOffsets(pairs[i][0], pairs[i][1])[0]);
  }
  const growth = mem().heapUsed - before;
  assert.ok(growth < 9 * 1024 * 1024, 'heap grew ' + growth);
  assert.strictEqual(s.listOrders().length, 20);
});

ok('script fits 48 kB', () => {
  const fs = require('fs');
  const size = fs.statSync(__dirname + '/../public/porcelain.js').size;
  assert.ok(size <= 48 * 1024, 'script is ' + size + ' bytes');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
