/*
 * Porcelain Pairing Station
 * Single-file UMD: rotation-only ring matching + specimen store + browser workbench.
 * Works as a classic <script> (file:// or served) and as a Node module.
 * No dependencies. Keep this file <= 48 kB so it can be dropped into a fresh bag dir.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.Porcelain = api;
  else if (root) root.Porcelain = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { api.mount(document); });
    } else {
      api.mount(document);
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MIN_LEN = 16;
  var MAX_LEN = 128;
  var VERSION = '1.0.0';

  /* ----------------------------- pure algorithms ----------------------------- */

  // First index where `pattern` occurs in `text`, or -1. Array-safe KMP.
  function kmpFirst(pattern, text) {
    var m = pattern.length, n = text.length;
    if (m === 0) return 0;
    if (m > n) return -1;
    var lps = new Int32Array(m);
    for (var i = 1, k = 0; i < m; i++) {
      while (k > 0 && pattern[i] !== pattern[k]) k = lps[k - 1];
      if (pattern[i] === pattern[k]) k++;
      lps[i] = k;
    }
    for (var j = 0, q = 0; j < n; j++) {
      while (q > 0 && text[j] !== pattern[q]) q = lps[q - 1];
      if (text[j] === pattern[q]) q++;
      if (q === m) return j - m + 1;
    }
    return -1;
  }

  // All start offsets in [0, len) where ring B (clockwise) aligns to ring A.
  // No reflection is ever considered: only cyclic shifts are tested.
  function findOffsets(a, b) {
    var n = a.length;
    if (n === 0 || n !== b.length) return [];
    var text = b.concat(b);
    var out = [];
    var from = 0;
    while (from < n) {
      var start = text.slice(from);
      var rel = kmpFirst(a, start);
      if (rel < 0) break;
      var at = from + rel;
      if (at >= n) break;
      out.push(at);
      from = at + 1;
    }
    return out;
  }

  // Minimal zero-based position on B that aligns with A[0]; -1 when no match.
  // Repeated patterns can align at several starts; we always report the smallest.
  function matchRings(a, b) {
    var n = a.length;
    if (n === 0 || n !== b.length) return { match: false, offset: -1, offsets: [], length: n };
    var offsets = findOffsets(a, b);
    return {
      match: offsets.length > 0,
      offset: offsets.length ? offsets[0] : -1,
      offsets: offsets,
      length: n
    };
  }

  // Least-rotation index (Booth). Returns k such that rot(seq,k) is canonical.
  function boothLeastRotation(seq) {
    var n = seq.length;
    if (n === 0) return 0;
    var N = 2 * n;
    var f = new Array(N);
    for (var z = 0; z < N; z++) f[z] = -1;
    var k = 0;
    for (var j = 1; j < N; j++) {
      var i = f[j - k - 1];
      var a = seq[j % n], b = seq[(k + i + 1) % n];
      while (i !== -1 && a !== b) {
        if (a < b) k = j - i - 1;
        i = f[i];
        a = seq[j % n];
        b = seq[(k + i + 1) % n];
      }
      if (a !== b) {
        if (a < b) k = j;
        f[j - k] = -1;
      } else {
        f[j - k] = i + 1;
      }
    }
    return k;
  }

  function rotate(cells, k) {
    var n = cells.length;
    if (!n) return [];
    k = ((k % n) + n) % n;
    var out = new Array(n);
    for (var i = 0; i < n; i++) out[i] = cells[(i + k) % n];
    return out;
  }

  function reverseCells(cells) {
    return cells.slice().reverse();
  }

  function canonicalKey(cells) {
    var s = cells.map(String);
    var k = boothLeastRotation(s);
    return s.length + ':' + rotate(s, k).join('|');
  }

  function normalizeCells(cells) {
    if (!Array.isArray(cells)) throw new Error('ring cells must be an array of colour codes');
    if (cells.length < MIN_LEN || cells.length > MAX_LEN) {
      throw new Error('ring must hold ' + MIN_LEN + '..' + MAX_LEN + ' colour codes, got ' + cells.length);
    }
    return cells.map(function (c) {
      if (c === null || c === undefined) throw new Error('colour code must not be empty');
      return String(c);
    });
  }

  /* ------------------------------- specimen store ---------------------------- */

  function nowIso() { return new Date().toISOString(); }

  function Store(opts) {
    opts = opts || {};
    this.storageKey = opts.storageKey || 'porcelain.state.v1';
    this.storage = opts.storage !== undefined ? opts.storage : safeStorage();
    this.state = emptyState();
    this._dirty = false;
    if (opts.load !== false && this.storage) {
      try {
        var raw = this.storage.getItem(this.storageKey);
        if (raw) this.state = hydrate(JSON.parse(raw));
      } catch (e) { this.state = emptyState(); }
    }
  }

  function emptyState() {
    return { schema: 1, bags: {}, holds: [], orders: [], refs: {}, seq: 1 };
  }

  function hydrate(obj) {
    var s = emptyState();
    if (!obj || typeof obj !== 'object') return s;
    if (obj.bags && typeof obj.bags === 'object') s.bags = obj.bags;
    if (Array.isArray(obj.holds)) s.holds = obj.holds.slice();
    if (Array.isArray(obj.orders)) s.orders = obj.orders.slice();
    if (obj.refs && typeof obj.refs === 'object') s.refs = obj.refs;
    if (typeof obj.seq === 'number') s.seq = obj.seq;
    return s;
  }

  function safeStorage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* disabled */ }
    return null;
  }

  Store.prototype._persist = function () {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(this.state));
    } catch (e) { /* quota: keep in memory */ }
  };

  Store.prototype._bumpSeq = function () {
    return this.state.seq++;
  };

  Store.prototype.reset = function () {
    this.state = emptyState();
    this._persist();
    return this;
  };

  Store.prototype.exportState = function () {
    return JSON.parse(JSON.stringify(this.state));
  };

  Store.prototype.importState = function (obj, merge) {
    if (merge) {
      var src = hydrate(obj);
      var self = this;
      Object.keys(src.bags).forEach(function (id) { self.state.bags[id] = src.bags[id]; });
      src.holds.forEach(function (id) { if (self.state.holds.indexOf(id) < 0) self.state.holds.push(id); });
      if (Array.isArray(src.orders)) this.state.orders = this.state.orders.concat(src.orders);
      Object.keys(src.refs).forEach(function (id) { self.state.refs[id] = src.refs[id]; });
    } else {
      this.state = hydrate(obj);
    }
    this._persist();
    return this;
  };

  // Add (or replace) a bag. Every mutation of the ring bumps its version so any
  // cached offsets/references that predate it become detectably stale.
  Store.prototype.addBag = function (bag) {
    if (!bag || bag.id === undefined || bag.id === null) throw new Error('bag.id is required');
    var id = String(bag.id);
    var cells = normalizeCells(bag.cells);
    var prev = this.state.bags[id];
    var ver = prev ? prev.ver + 1 : 1;
    this.state.bags[id] = {
      id: id,
      label: bag.label === undefined ? id : String(bag.label),
      cells: cells,
      ver: ver
    };
    delete this.state.refs[id];
    this._persist();
    return this.getBag(id);
  };

  Store.prototype.removeBag = function (id) {
    id = String(id);
    delete this.state.bags[id];
    delete this.state.refs[id];
    this.state.holds = this.state.holds.filter(function (x) { return x !== id; });
    this._persist();
  };

  Store.prototype.getBag = function (id) {
    id = String(id);
    var b = this.state.bags[id];
    if (!b) return null;
    return { id: b.id, label: b.label, cells: b.cells.slice(), ver: b.ver };
  };

  Store.prototype.listBags = function () {
    var self = this;
    return Object.keys(this.state.bags).sort().map(function (id) {
      var b = self.state.bags[id];
      return { id: b.id, label: b.label, length: b.cells.length, ver: b.ver, held: self.isHeld(id) };
    });
  };

  // Editing one colour code. Holds are intentionally untouched: lending status is
  // an independent registry and must survive every reorganisation.
  Store.prototype.editCell = function (id, index, color) {
    id = String(id);
    var b = this.state.bags[id];
    if (!b) throw new Error('unknown bag: ' + id);
    if (index < 0 || index >= b.cells.length || (index | 0) !== index) {
      throw new Error('cell index out of range: ' + index);
    }
    b.cells[index] = String(color);
    b.ver += 1;
    // Keep any prepared reference in place but let its version go stale, so the
    // bench can see it needs reorganising instead of silently losing it.
    var ref = this.state.refs[id];
    var stale = !!ref && ref.ver !== b.ver;
    this._persist();
    return { id: id, ver: b.ver, staleRefs: stale ? [id] : [] };
  };

  /* --- hold registry (independent of rings, references and orders) --- */

  Store.prototype.setHold = function (id, held) {
    id = String(id);
    if (!this.state.bags[id]) throw new Error('unknown bag: ' + id);
    var idx = this.state.holds.indexOf(id);
    if (held && idx < 0) this.state.holds.push(id);
    else if (!held && idx >= 0) this.state.holds.splice(idx, 1);
    this._persist();
    return this.listHolds();
  };

  Store.prototype.isHeld = function (id) {
    return this.state.holds.indexOf(String(id)) >= 0;
  };

  Store.prototype.listHolds = function () {
    return this.state.holds.slice().sort();
  };

  /* --- prepared start-point references for frequently used samples --- */

  // A reference is a canonical rotation key. It lets bench staff skip flipping a
  // familiar ring through every start. It is only a fast equality screen; the
  // authoritative minimal offset is still computed from the live rings.
  Store.prototype.prepareReference = function (id) {
    id = String(id);
    var b = this.state.bags[id];
    if (!b) throw new Error('unknown bag: ' + id);
    var ref = { ver: b.ver, len: b.cells.length, canonical: canonicalKey(b.cells), preparedAt: nowIso() };
    this.state.refs[id] = ref;
    this._persist();
    return { id: id, valid: true, ver: ref.ver, canonical: ref.canonical };
  };

  Store.prototype.getReference = function (id) {
    id = String(id);
    var b = this.state.bags[id];
    if (!b) return { id: id, exists: false, valid: false };
    var ref = this.state.refs[id];
    if (!ref) return { id: id, exists: false, valid: false };
    var valid = ref.ver === b.ver;
    return {
      id: id, exists: true, valid: valid, ver: ref.ver, currentVer: b.ver,
      stale: !valid, canonical: valid ? ref.canonical : null, len: ref.len
    };
  };

  // Pay owner's "reorganise old references after a colour change" action.
  Store.prototype.refreshReferences = function (ids) {
    var self = this;
    var targets = ids ? ids.slice() : Object.keys(this.state.refs);
    var rebuilt = [], dropped = [];
    targets.forEach(function (id) {
      id = String(id);
      if (!self.state.bags[id]) { delete self.state.refs[id]; dropped.push(id); return; }
      self.prepareReference(id);
      rebuilt.push(id);
    });
    return { rebuilt: rebuilt, dropped: dropped };
  };

  /* --- comparison and trial joins --- */

  // Live comparison. Reads the current cells every time; there is no stale pair
  // cache, so a single colour edit is honoured immediately on the next check.
  Store.prototype.compare = function (idA, idB) {
    var a = this.getBag(idA), b = this.getBag(idB);
    if (!a || !b) return { ok: false, reason: 'missing-bag', match: false, offset: -1 };
    var m = matchRings(a.cells, b.cells);
    return {
      ok: true,
      a: { id: a.id, ver: a.ver },
      b: { id: b.id, ver: b.ver },
      match: m.match,
      offset: m.offset,
      offsets: m.offsets,
      length: m.length,
      aligned: m.match ? rotate(b.cells, m.offset) : null
    };
  };

  // Apply for a trial join. Rejects when either bag is currently withheld or when
  // the rings do not match. The order pins the alignment offset observed *now* so
  // later edits cannot rewrite history.
  Store.prototype.requestTrialJoin = function (idA, idB) {
    idA = String(idA); idB = String(idB);
    if (!this.state.bags[idA] || !this.state.bags[idB]) {
      return { ok: false, reason: 'missing-bag' };
    }
    if (idA === idB) return { ok: false, reason: 'same-bag' };
    var held = [idA, idB].filter(this.isHeld, this);
    if (held.length) return { ok: false, reason: 'held', heldBagIds: held };
    var cmp = this.compare(idA, idB);
    if (!cmp.match) return { ok: false, reason: 'no-match' };
    var a = this.state.bags[idA], b = this.state.bags[idB];
    var order = {
      id: 'J' + String(this._bumpSeq()).padStart(4, '0'),
      bagA: idA, bagB: idB,
      verA: a.ver, verB: b.ver,
      offset: cmp.offset,           // frozen alignment position for later review
      length: cmp.length,
      offsetsSeen: cmp.offsets.slice(),
      createdAt: nowIso()
    };
    this.state.orders.push(order);
    this._persist();
    return { ok: true, order: JSON.parse(JSON.stringify(order)) };
  };

  Store.prototype.listOrders = function () {
    return JSON.parse(JSON.stringify(this.state.orders));
  };

  /* ---------------------------- sample generation ---------------------------- */

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Independent O(n^2) ground truth used when *building* the fixture, so tests
  // do not grade the KMP search against itself.
  function bruteMinOffset(a, b) {
    var n = a.length;
    if (n === 0 || n !== b.length) return -1;
    for (var k = 0; k < n; k++) {
      var good = true;
      for (var i = 0; i < n; i++) {
        if (a[i] !== b[(k + i) % n]) { good = false; break; }
      }
      if (good) return k;
    }
    return -1;
  }

  // Deterministic 64-pair break-edge dataset covering the awkward cases:
  // moved start points, repeated motifs (several offsets), mirror-only rings
  // (must NOT match), single-colour swaps and length mismatches.
  function makePairDataset(count) {
    count = count || 64;
    var rnd = mulberry32(160);
    var palette = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    function randRing(n, distinct) {
      var out = new Array(n);
      for (var i = 0; i < n; i++) out[i] = palette[Math.floor(rnd() * distinct)];
      return out;
    }
    function periodic(n, period, distinct) {
      var seed = randRing(period, distinct);
      var out = [];
      for (var i = 0; i < n; i++) out.push(seed[i % period]);
      return out;
    }
    var pairs = [];
    for (var i = 0; i < count; i++) {
      var n = MIN_LEN + Math.floor(rnd() * (MAX_LEN - MIN_LEN + 1));
      var kind = i % 5;
      var a, b, expect, shift;
      if (kind === 0) {                       // moved start point
        a = randRing(n, 6); shift = 1 + Math.floor(rnd() * (n - 1));
        b = rotate(a, shift); expect = 'match';
      } else if (kind === 1) {                 // repeated motif, several offsets
        var p = 2 + Math.floor(rnd() * Math.min(8, n - 1));
        a = periodic(n, p, 4); shift = 1 + Math.floor(rnd() * (n - 1));
        b = rotate(a, shift); expect = 'match';
      } else if (kind === 2) {                 // mirror only: must not match
        a = randRing(n, 5); a[0] = 'A'; a[n - 1] = 'B';
        b = reverseCells(a); expect = 'no-match';
      } else if (kind === 3) {                 // one colour swapped
        a = randRing(n, 6); shift = 1 + Math.floor(rnd() * (n - 1));
        b = rotate(a, shift);
        var at = Math.floor(rnd() * n);
        b[at] = b[at] === 'A' ? 'B' : 'A'; expect = 'no-match';
      } else {                                 // length mismatch
        a = randRing(n, 6);
        b = randRing(n + 1 + Math.floor(rnd() * 3), 6);
        if (b.length > MAX_LEN) b = b.slice(0, MAX_LEN);
        expect = 'no-match';
      }
      pairs.push({
        index: i,
        aId: 'P' + String(i).padStart(3, '0') + 'A',
        bId: 'P' + String(i).padStart(3, '0') + 'B',
        a: a, b: b, expect: expect,
        expectedOffset: expect === 'match' ? bruteMinOffset(a, b) : -1
      });
    }
    return pairs;
  }

  // Load the 64-pair dataset into a store and check every start point.
  function checkDataset(store, pairs) {
    pairs = pairs || makePairDataset(64);
    pairs.forEach(function (p) {
      store.addBag({ id: p.aId, label: p.aId, cells: p.a });
      store.addBag({ id: p.bId, label: p.bId, cells: p.b });
    });
    var results = pairs.map(function (p) {
      var m = store.compare(p.aId, p.bId);
      var pass = p.expect === 'match'
        ? (m.match && m.offset === p.expectedOffset)
        : (!m.match);
      return {
        index: p.index, aId: p.aId, bId: p.bId, expect: p.expect,
        match: m.match, offset: m.offset, expectedOffset: p.expectedOffset, pass: pass
      };
    });
    var passed = results.filter(function (r) { return r.pass; }).length;
    return { total: results.length, passed: passed, failed: passed === results.length ? 0 : results.length - passed, results: results };
  }

  /* ---------------------------------- browser UI ----------------------------- */

  function el(doc, tag, attrs, children) {
    var node = doc.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'class') node.className = attrs[k];
      else if (k === 'testid') node.setAttribute('data-testid', attrs[k]);
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      if (c == null) return;
      node.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
    });
    return node;
  }

  function paletteFor(code) {
    var h = 0, s = String(code);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    var hue = h % 360;
    return 'hsl(' + hue + ',70%,55%)';
  }

  function mount(doc) {
    if (!doc || typeof doc.getElementById !== 'function') return null;
    var host = doc.getElementById('porcelain-app');
    if (!host) return null;
    if (host.getAttribute('data-mounted') === '1') return host.getAttribute('data-instance') || null;

    var store = new Store();
    var host_ = host;
    var els = {};

    // Stable hook for automated drivers.
    var instance = {
      store: store,
      refresh: render,
      storeRef: store,
      version: VERSION
    };
    host_._porcelain = instance;

    var top = el(doc, 'header', { class: 'ps-head' }, [
      el(doc, 'h1', { text: '瓷缘配对台 · Porcelain Pairing Station' }),
      el(doc, 'p', { class: 'ps-sub', text: '顺时针环状断缘 · 只比较整圈平移 · 不倒转环向' })
    ]);

    var banner = el(doc, 'div', { class: 'ps-banner', testid: 'banner' });
    var main = el(doc, 'main', { class: 'ps-grid' });

    /* bags column */
    var bagList = el(doc, 'div', { class: 'ps-list', testid: 'bag-list' });
    var bagCol = el(doc, 'section', { class: 'ps-card' }, [
      el(doc, 'h2', { text: '标本袋' }),
      el(doc, 'div', { class: 'ps-row' }, [
        el(doc, 'button', { class: 'ps-btn', testid: 'btn-dataset', text: '载入 64 对断缘', onclick: loadDataset }),
        el(doc, 'button', { class: 'ps-btn', testid: 'btn-reset', text: '清空起步', onclick: function () { store.reset(); status('已清空，可从空目录重新接手'); render(); } })
      ]),
      bagList
    ]);

    /* workbench column */
    var selA = el(doc, 'select', { testid: 'select-a', onchange: renderPreview });
    var selB = el(doc, 'select', { testid: 'select-b', onchange: renderPreview });
    var preview = el(doc, 'div', { class: 'ps-preview', testid: 'preview' });
    var resultBox = el(doc, 'div', { class: 'ps-result', testid: 'result' });
    var bench = el(doc, 'section', { class: 'ps-card' }, [
      el(doc, 'h2', { text: '工台 · 逐对转着看' }),
      el(doc, 'div', { class: 'ps-row' }, [
        el(doc, 'label', {}, [el(doc, 'span', { text: '第一圈 A ' }), selA]),
        el(doc, 'label', {}, [el(doc, 'span', { text: '第二圈 B ' }), selB])
      ]),
      el(doc, 'div', { class: 'ps-row' }, [
        el(doc, 'button', { class: 'ps-btn ps-primary', testid: 'btn-compare', text: '比对起点', onclick: doCompare }),
        el(doc, 'button', { class: 'ps-btn', testid: 'btn-prepare', text: '为此袋备起点对照', onclick: doPrepare }),
        el(doc, 'button', { class: 'ps-btn', testid: 'btn-refresh', text: '换色后重整对照', onclick: doRefresh }),
        el(doc, 'button', { class: 'ps-btn ps-go', testid: 'btn-trial', text: '申请试接', onclick: doTrial })
      ]),
      preview,
      resultBox
    ]);

    /* orders column */
    var refList = el(doc, 'div', { class: 'ps-list', testid: 'ref-list' });
    var orderList = el(doc, 'div', { class: 'ps-list', testid: 'order-list' });
    var side = el(doc, 'section', { class: 'ps-card' }, [
      el(doc, 'h2', { text: '起点对照（常用样品）' }),
      refList,
      el(doc, 'h2', { text: '试接单' }),
      orderList
    ]);

    main.appendChild(bagCol);
    main.appendChild(bench);
    main.appendChild(side);
    host_.textContent = '';
    host_.appendChild(top);
    host_.appendChild(banner);
    host_.appendChild(main);
    host_.setAttribute('data-mounted', '1');

    els.bagList = bagList; els.selA = selA; els.selB = selB; els.preview = preview;
    els.resultBox = resultBox; els.refList = refList; els.orderList = orderList; els.banner = banner;

    function status(msg, kind) {
      banner.textContent = msg || '';
      banner.className = 'ps-banner ' + (kind || '');
    }

    function currentIds() { return store.listBags().map(function (b) { return b.id; }); }

    function syncSelectors() {
      var ids = currentIds();
      [selA, selB].forEach(function (sel, idx) {
        var keep = sel.value;
        sel.textContent = '';
        ids.forEach(function (id) { sel.appendChild(el(doc, 'option', { value: id, text: id })); });
        if (ids.indexOf(keep) >= 0) sel.value = keep;
        else if (ids.length > idx) sel.value = ids[idx];
      });
    }

    function ringDots(cells, highlight) {
      var wrap = el(doc, 'div', { class: 'ps-dots' });
      cells.forEach(function (c, i) {
        var d = el(doc, 'span', { class: 'ps-dot', title: i + ':' + c });
        d.style.background = paletteFor(c);
        d.textContent = (highlight && highlight.indexOf(i) >= 0) ? '◎' : '';
        d.setAttribute('data-code', c);
        wrap.appendChild(d);
      });
      return wrap;
    }

    function renderBags() {
      els.bagList.textContent = '';
      var bags = store.listBags();
      if (!bags.length) { els.bagList.appendChild(el(doc, 'p', { class: 'ps-muted', text: '尚无标本袋。载入断缘即可起步。' })); return; }
      bags.forEach(function (b) {
        var bag = store.getBag(b.id);
        var card = el(doc, 'div', { class: 'ps-bag', testid: 'bag-' + b.id });
        var head = el(doc, 'div', { class: 'ps-row ps-between' }, [
          el(doc, 'strong', { text: b.id + ' · ' + b.length + ' 点 · v' + b.ver }),
          el(doc, 'button', {
            class: 'ps-btn ' + (b.held ? 'ps-held' : ''),
            testid: 'hold-' + b.id,
            text: b.held ? '暂不出借' : '可出借',
            onclick: function () {
              store.setHold(b.id, !store.isHeld(b.id));
              status((store.isHeld(b.id) ? '已暂扣 ' : '已恢复出借 ') + b.id);
              render();
            }
          })
        ]);
        card.appendChild(head);
        card.appendChild(ringDots(bag.cells));
        els.bagList.appendChild(card);
      });
    }

    function renderPreview() {
      var a = store.getBag(selA.value), b = store.getBag(selB.value);
      els.preview.textContent = '';
      if (!a || !b) { els.preview.appendChild(el(doc, 'p', { class: 'ps-muted', text: '选择两圈查看环向。' })); return; }
      var cmp = store.compare(a.id, b.id);
      els.preview.appendChild(el(doc, 'div', { class: 'ps-muted', text: 'A · ' + a.id + ' (首点标点)' }));
      els.preview.appendChild(ringDots(a.cells, [0]));
      els.preview.appendChild(el(doc, 'div', { class: 'ps-muted', text: 'B · ' + b.id } ));
      els.preview.appendChild(ringDots(b.cells, cmp.match ? [cmp.offset] : []));
      if (cmp.match) {
        els.preview.appendChild(el(doc, 'div', { class: 'ps-muted', text: 'B 自位置 ' + cmp.offset + ' 起与 A 首点相合（不倒转）' }));
        els.preview.appendChild(ringDots(cmp.aligned, [0]));
      }
    }

    function doCompare() {
      var a = selA.value, b = selB.value;
      if (!a || !b) return status('请先载入至少两圈', 'warn');
      var cmp = store.compare(a, b);
      if (!store.getBag(a) || !store.getBag(b)) return status('袋号不存在', 'warn');
      if (cmp.match) {
        status('相合：第二圈零起算位置 ' + cmp.offset + (cmp.offsets.length > 1 ? '（可对准起点：' + cmp.offsets.join(', ') + '）' : ''));
        els.resultBox.className = 'ps-result ok';
        els.resultBox.textContent = 'A=' + a + ' ↔ B=' + b + ' · 最小对准位置 ' + cmp.offset + ' · 长度 ' + cmp.length;
      } else {
        status('不相合（长度不同或平移后无法整圈逐点相等；倒转不算）', 'warn');
        els.resultBox.className = 'ps-result no';
        els.resultBox.textContent = 'A=' + a + ' ↔ B=' + b + ' · 不匹配';
      }
      renderPreview();
    }

    function doPrepare() {
      var id = selA.value; if (!id) return status('先选一圈', 'warn');
      store.prepareReference(id);
      status('已为 ' + id + ' 备好起点对照（换色后需重整）');
      render();
    }

    function doRefresh() {
      var r = store.refreshReferences();
      status('已重整 ' + r.rebuilt.length + ' 份对照，清理 ' + r.dropped.length + ' 份失效对照');
      render();
    }

    function doTrial() {
      var a = selA.value, b = selB.value;
      if (!a || !b) return status('先选两圈', 'warn');
      var res = store.requestTrialJoin(a, b);
      if (!res.ok) {
        if (res.reason === 'held') status('相合但 ' + res.heldBagIds.join('、') + ' 暂不出借，不能生成试接单；其余袋仍可办理', 'warn');
        else if (res.reason === 'no-match') status('两圈不相合，不能申请试接', 'warn');
        else if (res.reason === 'same-bag') status('不能以同一袋试接', 'warn');
        else status('无法生成试接单：' + res.reason, 'warn');
      } else {
        status('已生成试接单 ' + res.order.id + '，固定对准位置 ' + res.order.offset, 'ok');
      }
      render();
    }

    function loadDataset() {
      var pairs = makePairDataset(64);
      var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      var report = checkDataset(store, pairs);
      var t1 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      var ms = Math.round((t1 - t0) * 100) / 100;
      status('64 对断缘逐袋查起点：' + report.passed + '/' + report.total + ' 通过，用时 ' + ms + ' ms');
      render();
      return report;
    }

    function renderRefs() {
      els.refList.textContent = '';
      var bags = store.listBags();
      if (!bags.length) { els.refList.appendChild(el(doc, 'p', { class: 'ps-muted', text: '尚无对照。' })); return; }
      bags.forEach(function (b) {
        var ref = store.getReference(b.id);
        if (!ref.exists) return;
        var txt = ref.valid ? ('v' + ref.ver + ' 已备') : ('v' + ref.ver + ' 已过期 → 需重整');
        els.refList.appendChild(el(doc, 'div', { class: 'ps-ref ' + (ref.valid ? 'ok' : 'stale'), testid: 'ref-' + b.id },
          [el(doc, 'span', { text: b.id + ' · ' + txt })]));
      });
    }

    function renderOrders() {
      els.orderList.textContent = '';
      var orders = store.listOrders();
      if (!orders.length) { els.orderList.appendChild(el(doc, 'p', { class: 'ps-muted', text: '暂无试接单。' })); return; }
      orders.slice().reverse().forEach(function (o) {
        els.orderList.appendChild(el(doc, 'div', { class: 'ps-order', testid: 'order-' + o.id }, [
          el(doc, 'strong', { text: o.id }),
          el(doc, 'div', { text: o.bagA + ' ↔ ' + o.bagB }),
          el(doc, 'div', { class: 'ps-muted', text: '固定对准位置 ' + o.offset + ' · 版本 ' + o.verA + '/' + o.verB })
        ]));
      });
    }

    function render() {
      syncSelectors();
      renderBags();
      renderPreview();
      renderRefs();
      renderOrders();
    }

    // Expose actions for driving from tests / console.
    instance.loadDataset = loadDataset;
    instance.doCompare = doCompare;
    instance.doTrial = doTrial;
    instance.doPrepare = doPrepare;
    instance.doRefresh = doRefresh;
    instance.render = render;
    host_.setAttribute('data-instance', 'ready');

    render();
    return instance;
  }

  /* --------------------------------- exports --------------------------------- */

  return {
    VERSION: VERSION,
    MIN_LEN: MIN_LEN,
    MAX_LEN: MAX_LEN,
    kmpFirst: kmpFirst,
    findOffsets: findOffsets,
    matchRings: matchRings,
    bruteMinOffset: bruteMinOffset,
    canonicalKey: canonicalKey,
    boothLeastRotation: boothLeastRotation,
    rotate: rotate,
    reverseCells: reverseCells,
    normalizeCells: normalizeCells,
    Store: Store,
    createStore: function (opts) { return new Store(opts); },
    makePairDataset: makePairDataset,
    checkDataset: checkDataset,
    mount: mount
  };
});

/* ============================ end porcelain.js ============================= */
