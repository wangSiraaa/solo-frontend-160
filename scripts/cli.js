#!/usr/bin/env node
'use strict';
/*
 * Headless counterpart to the browser station, sharing the same pure core.
 * Commands:
 *   check-dataset [--json]        build 64 pairs, verify every start point
 *   compare A B [--json]          match two rings loaded from a JSON state
 *   demo [--json]                 run the 20-trial-join / memory scenario
 * Ring data for compare can also be piped: { "A": [...], "B": [...] }.
 */
const fs = require('fs');
const path = require('path');
const P = require('../public/porcelain.js');

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

function out(obj, json) {
  if (json) { process.stdout.write(JSON.stringify(obj, null, 2) + '\n'); return; }
  console.log(obj);
}
function cmdCheck(args) {
  const json = args.includes('--json');
  const store = P.createStore({ load: false });
  const report = P.checkDataset(store, P.makePairDataset(64));
  if (json) return out({ total: report.total, passed: report.passed, failed: report.failed }, true);
  console.log(`64 对断缘逐袋查起点: ${report.passed}/${report.total} 通过`);
  report.results.filter(r => !r.pass).forEach(r => console.log('  FAIL', r.aId, r.bId, r.offset, r.expectedOffset));
  process.exit(report.failed ? 1 : 0);
}

function cmdCompare(args) {
  const json = args.includes('--json');
  const ids = args.filter(a => a !== '--json');
  if (ids.length !== 2) { console.error('usage: compare A B  (rings from stdin as JSON map)'); process.exit(2); }
  const raw = readStdin();
  if (!raw.trim()) { console.error('expected JSON {"<id>": [...cells], ...} on stdin'); process.exit(2); }
  const map = JSON.parse(raw);
  const store = P.createStore({ load: false });
  ids.forEach(id => store.addBag({ id, cells: map[id] }));
  const cmp = store.compare(ids[0], ids[1]);
  if (json) return out({ match: cmp.match, offset: cmp.offset, offsets: cmp.offsets, length: cmp.length }, true);
  if (cmp.match) console.log(`相合: ${ids[0]} ↔ ${ids[1]} 最小对准位置 ${cmp.offset} (${cmp.offsets.join(',')})`);
  else console.log(`不相合: ${ids[0]} ↔ ${ids[1]}`);
  process.exit(cmp.match ? 0 : 1);
}

function cmdDemo(args) {
  const json = args.includes('--json');
  const store = P.createStore({ load: false });
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 20; i++) {
    const base = Array.from({ length: 128 }, (_, k) => String.fromCharCode(65 + ((k * (i + 1)) % 8)));
    store.addBag({ id: 'A' + i, cells: base });
    store.addBag({ id: 'B' + i, cells: P.rotate(base, (i * 3) % 128) });
  }
  let ok = 0;
  for (let i = 0; i < 20; i++) {
    const r = store.requestTrialJoin('A' + i, 'B' + i);
    if (r.ok) ok++;
  }
  const growth = process.memoryUsage().heapUsed - before;
  const res = { trials: 20, ok, orders: store.listOrders().length, growthBytes: growth, under9MB: growth < 9 * 1024 * 1024 };
  if (json) return out(res, true);
  console.log(`20 轮试接: ${ok}/20 成功, 单据 ${res.orders}, 堆增长 ${growth} 字节 (<9MB: ${res.under9MB})`);
  process.exit(res.ok === 20 && res.under9MB ? 0 : 1);
}

const [cmd, ...rest] = process.argv.slice(2);
const commands = { 'check-dataset': cmdCheck, compare: cmdCompare, demo: cmdDemo };
if (!commands[cmd]) {
  console.error('commands: check-dataset | compare A B | demo  [--json]');
  process.exit(2);
}
commands[cmd](rest);
