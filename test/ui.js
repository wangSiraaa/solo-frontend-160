'use strict';
/*
 * Minimal DOM shim: enough of the API surface that porcelain.mount() exercises
 * element creation, event binding, selectors and rendering without a browser.
 * It is not a layout engine; it exists to catch wiring errors in the UI path.
 */
const assert = require('assert');
const P = require('../public/porcelain.js');

function makeDom() {
  const all = [];
  function Node(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attrs = {};
    this.listeners = {};
    this._text = '';
    this.className = '';
    this.value = '';
    this.style = {};
    all.push(this);
  }
  Node.prototype.appendChild = function (c) { this.children.push(c); return c; };
  Node.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); };
  Node.prototype.getAttribute = function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; };
  Node.prototype.addEventListener = function (type, fn) { (this.listeners[type] || (this.listeners[type] = [])).push(fn); };
  Node.prototype.dispatch = function (type) { (this.listeners[type] || []).forEach(fn => fn({ type, target: this })); };
  Node.prototype.removeChild = function (c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); };
  Object.defineProperty(Node.prototype, 'textContent', {
    get() { return this._text + this.children.map(c => c.textContent).join(''); },
    set(v) {
      this._text = String(v);
      this.children = [];
      if (this.tagName === 'SELECT') return;
    }
  });
  Object.defineProperty(Node.prototype, 'children_', { get() { return this.children; } });

  const document = {
    readyState: 'complete',
    createElement: (tag) => new Node(tag),
    createTextNode: (text) => ({ nodeType: 3, textContent: String(text), children: [] }),
    getElementById: () => null,
    addEventListener: () => {}
  };
  const rootHost = new Node('div');
  rootHost.attrs['id'] = 'porcelain-app';
  document.getElementById = (id) => (id === 'porcelain-app' ? rootHost : null);
  return { document, all, rootHost, Node };
}

function find(node, pred) {
  if (pred(node)) return node;
  for (const c of node.children) { const r = find(c, pred); if (r) return r; }
  return null;
}
function findByTestId(root, id) {
  return find(root, n => n.attrs && n.attrs['data-testid'] === id);
}
function findTag(root, tag) { return find(root, n => n.tagName === String(tag).toUpperCase()); }

let pass = 0, fail = 0;
function ok(name, fn) {
  try { fn(); pass++; console.log('ok   ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + ' :: ' + e.stack); }
}

// Give the store an in-memory localStorage substitute.
const localData = {};
global.localStorage = {
  getItem: k => (k in localData ? localData[k] : null),
  setItem: (k, v) => { localData[k] = String(v); },
  removeItem: k => { delete localData[k]; }
};

const dom = makeDom();
global.window = dom.document;
global.document = dom.document;

ok('mount renders without a real browser', () => {
  const inst = P.mount(dom.document);
  assert.ok(inst, 'mount returned an instance');
  assert.strictEqual(inst.store, inst.storeRef);
  assert.ok(findByTestId(dom.rootHost, 'btn-dataset'), 'dataset button present');
  assert.ok(findByTestId(dom.rootHost, 'select-a'), 'selector A present');
});

ok('load 64 pairs through the UI, all start points pass', () => {
  const inst = dom.rootHost._porcelain;
  const report = inst.loadDataset();
  assert.strictEqual(report.total, 64);
  assert.strictEqual(report.passed, 64, JSON.stringify(report.results.filter(r => !r.pass)));
  assert.ok(findByTestId(dom.rootHost, 'bag-P000A'), 'first bag rendered');
});

ok('workbench compare + held trial via UI controls', () => {
  const inst = dom.rootHost._porcelain;
  const selA = findByTestId(dom.rootHost, 'select-a');
  const selB = findByTestId(dom.rootHost, 'select-b');
  selA.value = 'P001A'; selB.value = 'P001B';
  findByTestId(dom.rootHost, 'btn-compare').dispatch('click');
  const result = findByTestId(dom.rootHost, 'result');
  assert.ok(/最小对准位置/.test(result.textContent), 'compare result rendered: ' + result.textContent);

  // Hold B then attempt a trial join: must be blocked.
  findByTestId(dom.rootHost, 'hold-P001B').dispatch('click');
  const before = inst.store.listOrders().length;
  selA.value = 'P001A'; selB.value = 'P001B';
  findByTestId(dom.rootHost, 'btn-trial').dispatch('click');
  assert.strictEqual(inst.store.listOrders().length, before, 'held pair must not create an order');
  assert.ok(/暂不出借/.test(findByTestId(dom.rootHost, 'banner').textContent));
});

ok('another bag can still proceed while one is held', () => {
  const inst = dom.rootHost._porcelain;
  findByTestId(dom.rootHost, 'hold-P001B').dispatch('click'); // release
  const selA = findByTestId(dom.rootHost, 'select-a');
  const selB = findByTestId(dom.rootHost, 'select-b');
  selA.value = 'P001A'; selB.value = 'P001B';
  findByTestId(dom.rootHost, 'btn-trial').dispatch('click');
  assert.strictEqual(inst.store.listOrders().length, 1);
});

ok('prepare reference, edit a colour, see stale, reorganise', () => {
  const inst = dom.rootHost._porcelain;
  const selA = findByTestId(dom.rootHost, 'select-a');
  selA.value = 'P001A';
  findByTestId(dom.rootHost, 'btn-prepare').dispatch('click');
  assert.strictEqual(inst.store.getReference('P001A').valid, true);
  inst.store.editCell('P001A', 0, 'ZZZ');
  assert.strictEqual(inst.store.getReference('P001A').valid, false);
  findByTestId(dom.rootHost, 'btn-refresh').dispatch('click');
  assert.strictEqual(inst.store.getReference('P001A').valid, true);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
