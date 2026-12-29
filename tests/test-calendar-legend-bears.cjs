// CALENDAR ▲ 필터 드롭다운의 KBO · 국가대표 · 스페셜 매치 아이콘을 새 곰 PNG로 교체한 뒤,
// 퓨처스리그·교육리그 곰과 같은 마크업/크기로 나란히 보이는지 검증한다.
// 달력 칸 배지(국가대표 깃발, 스페셜 매치 별, KBO 마스코트)는 바뀌지 않아야 한다.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const assets = path.join(root, 'assets', 'calendar-bears');

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));
const lineOf = needle => { const i = html.indexOf(needle); assert.ok(i >= 0, 'line found: ' + needle); return html.slice(i, html.indexOf('\n', i) + 1); };
const cancelConst = lineOf('const CANCEL_ICONS=');
const cancelIconLine = lineOf('function cancellationIcon(');
const calendarSource = cancelConst + cancelIconLine + html.slice(html.indexOf('function calendarIconSVG('), html.indexOf("document.addEventListener('toggle',ev=>{if(ev.target.id==='calendar_legend')"));
const ctx = vm.createContext({ S, esc, isCancelled, document: { addEventListener() {} } });
vm.runInContext(calendarSource.replace(/^let calendarCategory=/m, 'var calendarCategory=').replace(/^let calendarLegendOpen=/m, 'var calendarLegendOpen='), ctx);

ok('the three new bear PNGs exist (192x192 RGBA) next to the other calendar bear assets', () => {
  for (const [file, w, h] of [['kbo.png', 192, 192], ['national.png', 192, 192], ['special.png', 192, 192]]) {
    const buf = fs.readFileSync(path.join(assets, file));
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', file + ' is PNG');
    assert.equal(buf.readUInt32BE(16), w); assert.equal(buf.readUInt32BE(20), h);
    assert.equal(buf[24], 8, file + ' 8-bit'); assert.equal(buf[25], 6, file + ' RGBA');
    assert.ok(buf.length > 10000, file + ' is not empty');
  }
  // Existing bear folders are untouched.
  assert.ok(fs.existsSync(path.join(root, 'assets', 'futures-bear', 'futures.png')));
  assert.ok(fs.existsSync(path.join(root, 'assets', 'edu-mascot', 'study.png')));
});

ok('CALENDAR ▲ dropdown uses all five bear PNGs in the top filter grid (KBO · 퓨처스 · 교육 · 국가대표 · 스페셜)', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  const grid = legend.slice(legend.indexOf('<div class="calendar-legend-grid">'), legend.indexOf('<div class="calendar-legend-extra">'));
  assert.ok(grid.includes('data-calfilter="all"'), '전체 일정 stays text');
  const expected = [
    ['kbo', './assets/calendar-bears/kbo.png', 'KBO'],
    ['futures', './assets/futures-bear/futures.png', '퓨처스리그'],
    ['edu', './assets/edu-mascot/study.png', '교육리그'],
    ['national', './assets/calendar-bears/national.png', '국가대표'],
    ['special', './assets/calendar-bears/special.png', '스페셜 매치'],
  ];
  let pos = -1;
  for (const [key, src, label] of expected) {
    const at = grid.indexOf(`data-calfilter="${key}"`);
    assert.ok(at > pos, `${key} filter button present in order`);
    pos = at;
    const button = grid.slice(at, grid.indexOf('</button>', at));
    assert.ok(button.includes('calendar-legend-icon'), `${key} has a legend icon`);
    assert.ok(button.includes('mascot-badge neutral calendar-bear-legend-badge') || button.includes('mascot-badge neutral futures-legend-badge') || button.includes('mascot-badge neutral edu-legend-badge'), `${key} uses the same mascot-badge wrapper as Futures/Edu`);
    assert.ok(button.includes(`src="${src}"`), `${key} src`);
    assert.ok(button.includes('<span>' + label + '</span>'), `${key} label`);
    assert.ok(button.includes('alt="" aria-hidden="true" draggable="false"'), `${key} decorative img attrs`);
  }
  assert.ok(!legend.includes('calendar-letter-legend">K<'), 'KBO letter gone from dropdown');
  assert.ok(!grid.includes('national-flag-img'), 'old national flag icon gone from dropdown');
  assert.ok(grid.indexOf('kbo.png') < grid.indexOf('futures.png') && grid.indexOf('futures.png') < grid.indexOf('study.png') && grid.indexOf('study.png') < grid.indexOf('national.png') && grid.indexOf('national.png') < grid.indexOf('special.png'), 'five bears lined up in order');
});

ok('new bear legend badges use the same 20px sizing as Futures/Edu legend bears', () => {
  assert.ok(html.includes('.calendar-legend-icon .postseason-legend-badge,.calendar-legend-icon .futures-legend-badge,.calendar-legend-icon .champion-legend-badge,.calendar-legend-icon .calendar-bear-legend-badge{width:20px;height:20px}'));
  assert.ok(html.includes('.mascot-badge .mascot-img{display:block;width:100%;height:100%;object-fit:contain;max-width:none;pointer-events:none;user-select:none;-webkit-user-drag:none}'));
});

ok('calendar cell badges are unchanged: national flag and 스페셜 매치 star remain in calendar marks', () => {
  // nationalFlagIcon and calendarIconSVG('✦') are still what calendar cells draw.
  assert.ok(html.includes('cal-mark national-flag') && html.includes('${nationalFlagIcon()}</span>'));
  assert.ok(html.includes("cal-mark special-mark") && html.includes("${calendarIconSVG('✦')}</span>"));
  assert.ok(html.includes('function nationalFlagIcon(){return `<img class="national-flag-img" src="data:image/png;base64,'), 'nationalFlagIcon untouched');
  assert.ok(html.includes("'✦':'<path d=\"M12 1C13.6 7.7 16.3 10.4 23 12C16.3 13.6 13.6 16.3 12 23C10.4 16.3 7.7 13.6 1 12C7.7 10.4 10.4 7.7 12 1Z\"/>'"), 'special star SVG untouched');
  // Postseason text badges (WC/준PO/PO/KS) in the dropdown stay as before.
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  for (const label of ['와일드카드', '준플레이오프', '플레이오프', '한국시리즈']) assert.ok(legend.includes(`<span>${label}</span>`), label + ' kept');
});

console.log(`calendar legend bear tests passed: ${checks} checks`);
