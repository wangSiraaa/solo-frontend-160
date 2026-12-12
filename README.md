# 瓷缘配对台 · Porcelain Pairing Station

A browser bench for comparing the painted colour codes along porcelain shard
break-edges. It answers one question for a pair of rings: **can ring B be laid
onto ring A after rotating one start point, without flipping either ring?**

## Rules the station enforces

- **Rotation only, never reflection.** Each ring is read clockwise. A pair that
  looks identical when one ring is turned over (reversed) is *not* a match.
- **Whole ring, point by point.** After a single cyclic shift of the start
  position, every one of the 16–128 colour codes must be equal. Different
  lengths never match.
- **Recall the smallest alignment.** Repeated motifs can align at several starts;
  the station always reports the **smallest zero-based position on the second
  ring that lines up with the first ring's first point**.
- **Edits invalidate cached results.** Changing one colour code bumps that bag's
  version. Comparison is always recomputed from the live ring, and any prepared
  start-point reference for that bag is shown as stale until reorganised.
- **Holds are independent.** The sample holder can mark any single bag as
  *withheld* (暂不出借) at any time. A matching but withheld pair **cannot**
  produce a trial-join order; every other pair still can.
- **Orders pin the alignment.** Each trial-join order freezes the alignment
  offset observed at issue time, so later edits cannot rewrite the record.

## Layout

```
public/porcelain.js   core algorithms + store + browser UI (single UMD file, ≤48 kB)
public/index.html     the bench shell (open directly, or via the server)
scripts/cli.js        headless commands sharing the same core
scripts/serve.js      zero-dependency static server
test/run.js           core unit + property tests
test/ui.js            fake-DOM smoke test for the browser wiring
```

## Using it

Open `public/index.html` in a browser (it works from `file://` with no build),
or:

```
npm start          # http://localhost:8000/
```

- **载入 64 对断缘** loads the deterministic 64-pair fixture and checks every
  start point, reporting pass/fail and timing.
- On the workbench pick two rings, then **比对起点** (compare), **为此袋备起点对照**
  (prepare a fast start-point reference), **换色后重整对照** (reorganise after a
  colour change), or **申请试接** (request a trial join).
- Toggle **可出借 / 暂不出借** on any bag to set the lending hold.

## Headless

```
npm test                          # core + UI suites
node scripts/cli.js check-dataset # 64 pairs, verify all start points
node scripts/cli.js demo          # 20 trial joins, reports heap growth (<9 MB)
echo '{"A":[...],"B":[...]}' | node scripts/cli.js compare A B --json
```

The heap delta of twenty trial joins is measured in-process and asserted below
9 MB; the script file itself stays under the 48 kB budget so it can be dropped
into a fresh bag-number directory and used for the second trial round.
