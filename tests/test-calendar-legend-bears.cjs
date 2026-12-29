// CALENDAR ▲ 필터 드롭다운의 KBO · 국가대표 · 스페셜 매치 · 기념일(선수 생일·군복무·계약) 아이콘을
// 새 곰 PNG로 교체한 뒤, 퓨처스리그·교육리그 곰과 같은 마크업/크기로 나란히 보이는지 검증한다.
// 달력 칸 배지는 선수 생일·군복무·국가대표 깃발·스페셜 매치 별이 그대로이고, 계약(FA) 칸 배지만 계약서 곰 PNG로 바뀐다.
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
  for (const [file, w, h] of [['kbo.png', 192, 192], ['national.png', 192, 192], ['special.png', 192, 192], ['birthday.png', 192, 192], ['military.png', 192, 192], ['contract.png', 192, 192]]) {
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

ok('CALENDAR ▲ 기념일 section swaps 선수 생일 · 군복무 · 계약 to their bear PNGs in the same legend badge markup', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  const start = legend.indexOf('<b>기념일</b>');
  assert.ok(start > 0, '기념일 section present');
  const section = legend.slice(start, legend.indexOf('<div class="calendar-legend-colors">', start));
  for (const [key, file, label] of [['birthday', 'birthday.png', '선수 생일'], ['military', 'military.png', '군복무'], ['contract', 'contract.png', '계약']]) {
    const at = section.indexOf(`data-calfilter="${key}"`);
    assert.ok(at >= 0, `${key} filter button present`);
    const button = section.slice(at, section.indexOf('</button>', at));
    assert.ok(button.includes('calendar-legend-icon'), `${key} has a legend icon`);
    assert.ok(button.includes('mascot-badge neutral calendar-bear-legend-badge'), `${key} uses the same mascot-badge wrapper as the other legend bears`);
    assert.ok(button.includes(`src="./assets/calendar-bears/${file}"`), `${key} src`);
    assert.ok(button.includes('alt="" aria-hidden="true" draggable="false"'), `${key} decorative img attrs`);
    assert.ok(button.includes('<span>' + label + '</span>'), `${key} label`);
  }
  assert.ok(section.indexOf('birthday.png') < section.indexOf('military.png') && section.indexOf('military.png') < section.indexOf('contract.png'), 'three anniversary bears lined up in order');
  assert.ok(!section.includes('birthday-ball'), 'old birthday ball removed from 기념일 legend');
  assert.ok(!section.includes('military-mark'), 'old military helmet removed from 기념일 legend');
  assert.ok(!section.includes('contract-mark'), 'old contract doc SVG removed from 기념일 legend');
  // 정규시즌·한국시리즈 우승 곰돌이는 그대로.
  assert.ok(section.includes('./assets/postseason-bears/regular-champion.png') && section.includes('./assets/postseason-bears/ks-champion.png'), 'championship legend bears kept');
});

ok('calendar cell badge for 계약(FA) is the contract bear PNG, while 선수 생일 · 군복무 cell badges stay as before', () => {
  const contract = vm.runInContext(`calendarMarks([{ type: 'contract', date: '2026-12-18' }])`, ctx);
  assert.ok(contract.includes('class="cal-mark contract-mark"'), 'contract-mark class kept');
  assert.ok(contract.includes('src="./assets/calendar-bears/contract.png"'), 'contract cell uses contract.png');
  assert.ok(contract.includes('alt="" aria-hidden="true" draggable="false"'), 'contract cell img is decorative');
  assert.ok(!contract.includes('<svg'), 'old contract doc SVG gone from cell');
  assert.ok(!contract.includes('data:image/png;base64'), 'contract cell is a file PNG, not inline base64');

  const birthday = vm.runInContext(`calendarMarks([{ type: 'birthday', date: '2026-12-18' }])`, ctx);
  assert.ok(birthday.includes('class="cal-mark birthday-ball"'), 'birthday cell badge rendered');
  assert.ok(birthday.includes('data:image/png;base64,'), 'birthday cell badge still the existing ball icon');
  assert.ok(!birthday.includes('calendar-bears/birthday.png'), 'birthday cell badge not swapped to bear PNG');

  const militaryStart = vm.runInContext(`calendarMarks([{ type: 'military', militaryAction: 'start', date: '2026-12-18' }])`, ctx);
  assert.ok(militaryStart.includes('class="cal-mark military-mark"') && militaryStart.includes('title="입대·소집"'), 'military start cell badge rendered');
  assert.ok(militaryStart.includes('data:image/png;base64,'), 'military cell badge still the existing helmet icon');
  assert.ok(!militaryStart.includes('calendar-bears/military.png'), 'military cell badge not swapped to bear PNG');

  // Sizing: contract cell badge matches the other 18px bear cell badges and shrinks on 3-icon rows.
  assert.ok(html.includes('.cal-mark.contract-mark{width:18px;height:18px;display:inline-grid;place-items:center;overflow:visible;font-size:0}'), 'contract cell badge 18px');
  assert.ok(html.includes('.cal-mark.contract-mark .mascot-img{display:block;width:100%;height:100%;object-fit:contain;max-width:none;pointer-events:none;user-select:none;-webkit-user-drag:none}'), 'contract cell img contain');
  assert.ok(html.includes('.cal-marks:has(> .cal-mark:nth-child(3)) .cal-mark.contract-mark{width:15px;height:15px;}'), '3-icon row shrinks contract badge');
});

ok('new bear legend badges use the same 20px sizing as Futures/Edu legend bears', () => {
  assert.ok(html.includes(".calendar-legend-icon .calendar-bear-legend-badge{width:20px;height:20px}"), 'calendar bear legend badge 20px');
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
