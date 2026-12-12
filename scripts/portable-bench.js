#!/usr/bin/env node
'use strict';
/*
 * Acceptance: take over bags from a fresh, empty directory. A brand-new
 * bag-number directory only has room for the ≤48 kB script. Round one runs the
 * received tool; round two must reuse that same script, copied alone into the
 * empty directory, with no rebuild and no extra files.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

function runRound(scriptPath, tag) {
  const P = require(scriptPath);
  const store = P.createStore({ load: false });
  const pairs = P.makePairDataset(64);
  const rep = P.checkDataset(store, pairs);
  assert.strictEqual(rep.total, 64, tag + ': 64 pairs expected');
  assert.strictEqual(rep.passed, 64, tag + ': all start points ' + JSON.stringify(rep.results.filter(r => !r.pass)));

  // A few trial joins with a held bag mixed in, exercising the independent hold.
  let orders = 0, blocked = 0;
  for (let i = 0; i < 20; i++) {
    const p = pairs[i];
    if (i % 4 === 0) store.setHold(p.bId, true);
    const r = store.requestTrialJoin(p.aId, p.bId);
    if (r.ok) orders++; else if (r.reason === 'held') blocked++;
    if (i % 4 === 0) store.setHold(p.bId, false);
  }
  assert.ok(orders > 0, tag + ': some joins issued');
  assert.ok(blocked > 0, tag + ': held bags were blocked');
  return { passed: rep.passed, orders, blocked };
}

// Round one: the tool as received in the project.
const parsed = require.resolve('../public/porcelain.js');
const roundOne = runRound(parsed, 'round1');

// New empty bag-number directory: only the script fits there.
const bagDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-bags-'));
const onlyScript = path.join(bagDir, 'porcelain.js');
fs.copyFileSync(parsed, onlyScript);
const bytes = fs.statSync(onlyScript).size;
assert.ok(bytes <= 48 * 1024, 'script exceeds 48 kB: ' + bytes);

// Round two: reuse the exact received script, no other files present.
const contents = fs.readdirSync(bagDir);
assert.deepStrictEqual(contents, ['porcelain.js'], 'bag dir must contain only the script, saw ' + contents);
const roundTwo = runRound(onlyScript, 'round2');

try { fs.rmSync(bagDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }

const report = { scriptBytes: bytes, roundOne, roundTwo, pass: true };
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  console.log(`脚本 ${bytes} B (≤ 48 kB)`);
  console.log(`第一回: ${roundOne.passed}/64 起点通过, 试接单 ${roundOne.orders}, 暂扣拦截 ${roundOne.blocked}`);
  console.log(`第二回(空目录仅脚本): ${roundTwo.passed}/64 起点通过, 试接单 ${roundTwo.orders}, 暂扣拦截 ${roundTwo.blocked}`);
}
