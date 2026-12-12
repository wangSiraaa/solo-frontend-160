#!/usr/bin/env node
'use strict';
/*
 * Reproduces the acceptance scenario for memory:
 *   1. start in an empty bag-number directory, collect garbage, record heap
 *   2. run 20 trial joins
 *   3. return to the original directory, collect garbage, record heap again
 *   4. the two readings must differ by no more than 9 MB
 *
 * The same already-received core module is reused for both rounds; nothing about
 * the tool is rebuilt in between. Run with `node --expose-gc`.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../public/porcelain.js');

function gc() {
  if (typeof global.gc === 'function') { for (let i = 0; i < 3; i++) global.gc(); }
}
function heap() { gc(); return process.memoryUsage().heapUsed; }

const startDir = process.cwd();
const bagDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bag-numbers-'));
process.chdir(bagDir);

// Empty bag-number directory: collect garbage, remember the heap.
const baseline = heap();

// Twenty trial joins, issuing a pinned order for each fully matching pair.
const store = P.createStore({ load: false });
let issued = 0;
for (let i = 0; i < 20; i++) {
  const base = Array.from({ length: 128 }, (_, k) => String.fromCharCode(65 + ((k * (i + 1)) % 8)));
  store.addBag({ id: 'BAG-' + String(i).padStart(3, '0') + '-A', cells: base });
  store.addBag({ id: 'BAG-' + String(i).padStart(3, '0') + '-B', cells: P.rotate(base, (i * 3) % 128) });
}
for (let i = 0; i < 20; i++) {
  const r = store.requestTrialJoin('BAG-' + String(i).padStart(3, '0') + '-A', 'BAG-' + String(i).padStart(3, '0') + '-B');
  if (r.ok) issued++;
}

// Return to the original directory and collect garbage again.
process.chdir(startDir);
const after = heap();
const delta = after - baseline;
const limit = 9 * 1024 * 1024;

try { fs.rmSync(bagDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

const report = {
  baselineHeapUsed: baseline,
  afterHeapUsed: after,
  deltaBytes: delta,
  deltaMB: Math.round((delta / 1048576) * 1000) / 1000,
  limitBytes: limit,
  issued,
  pass: issued === 20 && delta <= limit
};
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  console.log(`基线堆 ${baseline} B → 收尾堆 ${after} B`);
  console.log(`两次之差 ${report.deltaMB} MB (≤ 9 MB: ${delta <= limit}), 试接单 ${issued}/20`);
}
if (!report.pass) process.exitCode = 1;
