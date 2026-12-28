// 세그먼트 토글(.seg-toggle) 넓은 화면 배치 — 연속 토글을 행(.seg-toggle-row)으로 묶어
// 개인|팀은 단독 행, 나머지는 한 행에 최대 2개(간격 14px)로 배치한다.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// Every inline script must still parse.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

// ---- Minimal DOM shim for groupSegToggleRows ----
class FakeEl {
  constructor(tag, cls = '') {
    this.tagName = tag.toUpperCase();
    this._cls = new Set(String(cls).split(/\s+/).filter(Boolean));
    this.children = [];
    this.parent = null;
  }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() { return { contains: c => this._cls.has(c) }; }
  getAttribute() { return this._name || null; }
  get nextElementSibling() {
    if (!this.parent) return null;
    const i = this.parent.children.indexOf(this);
    return this.parent.children[i + 1] || null;
  }
  appendChild(child) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  before(node) {
    const p = this.parent;
    const i = p.children.indexOf(this);
    node.parent = p;
    p.children.splice(i, 0, node);
  }
  matches(sel) {
    return sel.split(',').map(s => s.trim()).some(s => this._cls.has(s.replace(/^\./, '')));
  }
  closest(sel) {
    let n = this;
    while (n) { if (n.matches(sel)) return n; n = n.parent; }
    return null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = n => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
}

const fnStart = html.indexOf('function groupSegToggleRows(root){');
const fnEnd = html.indexOf("\nif(typeof document!=='undefined'){", fnStart);
assert.ok(fnStart > 0 && fnEnd > fnStart, 'groupSegToggleRows function found');
const gctx = vm.createContext({ document: { createElement: tag => new FakeEl(tag) } });
vm.runInContext(html.slice(fnStart, fnEnd), gctx);

const row = (label, elements) => {
  const rootEl = new FakeEl('div', 'app-root');
  for (const e of elements) rootEl.appendChild(e);
  gctx.groupSegToggleRows(rootEl);
  return rootEl;
};
const summary = rootEl => rootEl.children.map(c => c.classList.contains('seg-toggle-row')
  ? `row[${c.children.map(x => x.getAttribute('data-name') || x.className).join(',')}]`
  : (c.getAttribute('data-name') || c.className));

// Tag each toggle with a readable name for assertions.
const toggle = (name, cls = 'seg-toggle') => {
  const e = new FakeEl('div', cls);
  e._name = name;
  return e;
};

ok('달성 기록: 개인|팀은 단독 행, 나머지 토글은 2개씩(대회+목록 / 기준+타자·투수) 묶인다', () => {
  const tree = row('milestones', [
    new FakeEl('div', 'brand'),
    toggle('kind', 'seg-toggle milestone-kind-toggle'),
    toggle('competition'), toggle('list'), toggle('scope'), toggle('role'),
    new FakeEl('div', 'record-menu-row'),
  ]);
  assert.deepEqual(summary(tree), [
    'brand',
    'row[kind]',
    'row[competition,list]',
    'row[scope,role]',
    'record-menu-row',
  ]);
});

ok('개인기록: 투수/타자+기준, 경기 유형+리그가 각각 2개 행으로 묶인다', () => {
  const tree = row('records', [
    new FakeEl('div', 'brand'),
    toggle('kind2', 'seg-toggle personal-kind-tabs'), toggle('scope2'),
    new FakeEl('div', 'range-entry'), new FakeEl('div', 'record-menu-row'),
    toggle('season'), toggle('league'),
    new FakeEl('div', 'record-menu-row'),
  ]);
  assert.deepEqual(summary(tree), [
    'brand',
    'row[kind2,scope2]',
    'range-entry',
    'record-menu-row',
    'row[season,league]',
    'record-menu-row',
  ]);
});

ok('토글이 하나뿐이면 감싸지 않고, 가운데 다른 요소가 끼면 다른 행으로 나뉜다', () => {
  const single = row('single', [new FakeEl('div', 'brand'), toggle('only'), new FakeEl('div', 'card')]);
  assert.deepEqual(summary(single), ['brand', 'only', 'card']);
  const split = row('split', [
    new FakeEl('div', 'brand'),
    toggle('a'), toggle('b'),
    new FakeEl('div', 'record-menu-row'),
    toggle('c'), toggle('d'),
  ]);
  assert.deepEqual(summary(split), ['brand', 'row[a,b]', 'record-menu-row', 'row[c,d]']);
});

ok('넓은 화면 CSS: .seg-toggle-row 간격 14px(모바일 10px)·토글 하단 여백 12px·기본 .seg-toggle 유지', () => {
  assert.ok(html.includes('.seg-toggle,.milestone-kind-toggle{display:inline-flex;align-items:center;gap:2px'), 'base inline-flex kept');
  assert.ok(html.includes('.seg-toggle-row{display:flex;flex-wrap:wrap;align-items:center;gap:0 14px;margin:0}'));
  assert.ok(html.includes('.seg-toggle-row>.seg-toggle,.seg-toggle-row>.milestone-kind-toggle{flex:0 0 auto;margin:0 0 12px!important}'));
  assert.ok(html.includes('@media(max-width:1023px){.seg-toggle-row{gap:0 10px}}'));
});

ok('두 #app 렌더 경로 모두 렌더 직후 groupSegToggleRows($("#app"))를 호출한다', () => {
  assert.equal((html.match(/groupSegToggleRows\(\$\('#app'\)\);/g) || []).length, 2);
  assert.equal((html.match(/\$\('#app'\)\.innerHTML=/g) || []).length, 2);
});

ok('SPECIAL_RECORDS는 달성 완료에서만: 달성 예정/달성 임박 뷰에는 specialRecordsSection 호출이 없다', () => {
  const upStart = html.indexOf('function milestonesUpcomingView(){');
  const upEnd = html.indexOf('\nconst CAREER_STEPS=', upStart);
  const up = html.slice(upStart, upEnd);
  assert.equal(up.includes('specialRecordsSection('), false);
  const cpStart = html.indexOf('function milestonesCompletedView(){');
  const cpEnd = html.indexOf('\nconst RECORD_AUTHORITY=', cpStart);
  const cp = html.slice(cpStart, cpEnd);
  assert.ok(cp.includes("milestoneKind==='team'?specialRecordsSection('team'):specialRecordsSection('personal')"));
  const pStart = html.indexOf('function postseasonRecordsView(){');
  const pEnd = html.indexOf('\n}', pStart) + 2;
  const p = html.slice(pStart, pEnd);
  assert.ok(p.includes("${postRecordMode==='completed'?specialRecordsSection('personal'):''}"));
  assert.equal(p.includes("${specialRecordsSection('personal')}"), false);
});

console.log(`seg-toggle wide layout + SPECIAL_RECORDS gating: ${checks} checks passed`);
