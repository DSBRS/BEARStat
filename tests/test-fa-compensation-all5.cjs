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

function functionSource(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start > 0, 'function found: ' + name);
  let i = html.indexOf('{', start), depth = 0, quote = null;
  while (i < html.length) {
    const c = html[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return html.slice(start, i + 1); }
    i++;
  }
  throw new Error('unbalanced ' + name);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// --- 1. BEARS_CLUB_NEWS: 역대 외부 FA 영입 5건 모두 '합류를 환영합니다.' + 두산이 내준 보상선수 --------

const newsStart = html.indexOf('const BEARS_CLUB_NEWS=[');
const newsEnd = html.indexOf('\n];\n', newsStart) + 4;
const newsFnStart = html.indexOf('function bearsClubNewsEvents(', newsEnd);
const newsFnEnd = html.indexOf('\n}\n', newsFnStart) + 3;
assert.ok(newsStart > 0 && newsEnd > 4 && newsFnStart > 0 && newsFnEnd > 3, 'BEARS_CLUB_NEWS found');
const newsCtx = vm.createContext({});
vm.runInContext(html.slice(newsStart, newsEnd) + '\n' + html.slice(newsFnStart, newsFnEnd), newsCtx);
const news = vm.runInContext('BEARS_CLUB_NEWS', newsCtx);
const clubNewsEvents = ds => newsCtx.bearsClubNewsEvents(ds);

const FA_WELCOME = [
  {
    date: '2012-11-23', name: '홍성흔', comp: '김승회',
    desc: '2013 FA · 두산 베어스 영입 (4년 31억 원) · 보상선수 김승회 이적 (현금 8억 원 포함)'
  },
  {
    date: '2014-12-03', name: '장원준', comp: '정재훈',
    desc: '2015 FA · 두산 베어스 영입 (4년 84억 원) · 보상선수 정재훈 이적 (현금 6억 4,000만 원 포함)'
  },
  {
    date: '2022-11-24', name: '양의지', comp: '전루건',
    desc: '2023 FA · 두산 베어스 영입 (4+2년 최대 152억 원) · 보상선수 전루건 이적 (현금 10억 원 포함)'
  },
  {
    date: '2025-11-20', name: '박찬호', comp: '홍민규',
    desc: '2026 FA · 두산 베어스 영입 (4년 최대 80억 원) · 보상선수 홍민규 이적 (현금 9억 원 포함)'
  },
  {
    date: '2026-12-21', name: '박동원', comp: '박지훈',
    desc: '2027 FA 3호 · 두산 베어스 영입 (4년 최대 50억 원) · 보상선수 박지훈 이적 (현금 5억 원 포함)'
  }
];

ok('BEARS_CLUB_NEWS는 날짜 오름차순으로 정렬돼 있다', () => {
  const dates = Array.from(news, item => item.date);
  assert.deepEqual(dates, [...dates].sort(), 'chronological order by date');
});

ok('역대 외부 FA 영입 5건이 모두 합류 환영 카드로 들어 있다 (팝업·배너·detailId 없음)', () => {
  for (const row of FA_WELCOME) {
    const events = clubNewsEvents(row.date).filter(e => e.title === row.name + ' 선수의 합류를 환영합니다.');
    assert.equal(events.length, 1, row.date + ' ' + row.name + ' 카드 1건');
    const e = events[0];
    assert.equal(e.time, '');
    assert.equal(e.type, 'contract');
    assert.equal(e.desc, row.desc);
    assert.equal(e.place, '');
    assert.ok(!e.detailId, row.name + ' 카드에 detailId가 없다');
    assert.ok(!/축하합니다|🎉/.test(e.title + e.desc), row.name + ' 카드에 축하 문구·🎉가 없다');
    assert.ok(e.desc.includes('보상선수 ' + row.comp + ' 이적'), row.name + ' → 보상선수 ' + row.comp);
    assert.ok(/현금 [\d,]+억(?: [\d,]+만)? 원 포함/.test(e.desc), row.name + ' 현금 보상금 표기');
  }
});

ok('외부 FA 영입 옛 타이틀(FA 계약을 축하합니다. 🎉)은 양의지 2차·박찬호에서 사라지고 잔류만 남는다', () => {
  assert.equal(html.includes('양의지 선수의 FA 계약을 축하합니다. 🎉'), true, '2026-11-17 양의지 잔류 축하는 남는다');
  const welcomeTitles = news.filter(item => item.title === '양의지 선수의 FA 계약을 축하합니다. 🎉');
  assert.equal(welcomeTitles.length, 1);
  assert.equal(welcomeTitles[0].date, '2026-11-17', '잔류(2026-11-17)만 축하 문구를 유지한다');
  assert.equal(news.some(item => item.date === '2022-11-24' && item.title.includes('축하합니다')), false);
  assert.equal(news.some(item => item.date === '2025-11-20' && item.title.includes('축하합니다') && item.title.includes('박찬호')), false);
  assert.equal(news.some(item => item.date === '2012-11-23' || item.date === '2014-12-03' ? /축하합니다|🎉/.test(item.title + item.desc) : false), false);
});

ok('기존 2026-12-21 박동원·배정대 카드와 2026-11-17 양의지 잔류 카드는 그대로다', () => {
  const dec21 = clubNewsEvents('2026-12-21');
  assert.equal(dec21.length, 2);
  assert.deepEqual(Array.from(dec21, e => e.title), ['박동원 선수의 합류를 환영합니다.', '배정대 선수의 합류를 환영합니다.']);
  assert.equal(dec21[1].desc, '사인 앤드 트레이드 · KT에 김기연·천현재 이적 (3년 최대 14억 원 승계)');
  const yangStay = clubNewsEvents('2026-11-17');
  assert.equal(yangStay.length, 1);
  assert.equal(yangStay[0].title, '양의지 선수의 FA 계약을 축하합니다. 🎉');
  assert.equal(yangStay[0].desc, '2027 FA 1호 · 두산 베어스 잔류');
});

ok('보상선수 5명은 각자 카드 desc에서 한 번씩만 잡히고 보상선수 문구가 있는 카드는 정확히 5건이다', () => {
  const withComp = news.filter(item => item.desc.includes('보상선수'));
  assert.equal(withComp.length, 5);
  assert.deepEqual(Array.from(withComp, item => item.date), ['2012-11-23', '2014-12-03', '2022-11-24', '2025-11-20', '2026-12-21']);
});

// --- 2. 검색: '보상선수'가 5건 전부(최신순)를 돌려주고, 보상선수 이름도 해당 카드로 이어진다 ----------

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TYPES = /const TYPES=\{([^\n]*)\};/.exec(html)[0];

const ctx = vm.createContext({
  S, esc, TS: '2026-12-28', teamDisplayName: v => S(v),
  Repo: { all: () => [] },
  BEARS_LEAGUE_TITLE_DATES: {}, BEARS_KS_TITLE_DATES: {}, BEARS_MILITARY_SERVICE: [], BEARS_HARU_BIRTHDAYS: [],
  bearsLeagueTitleEvent: () => null, bearsKSTitleEvent: () => null,
  bearsMilitaryEvents: () => [], bearsBirthdayEvents: () => []
});
vm.runInContext([
  TYPES,
  html.split('\n').find(line => line.startsWith('const scheduleSearchNormalize=')),
  functionSource('scheduleSearchTokens'),
  functionSource('isPublicScheduleEvent'),
  html.split('\n').find(line => line.startsWith('const isCancelled=')),
  html.split('\n').find(line => line.startsWith('const schedulePlayerIndexCache=')),
  functionSource('schedulePlayerIndex'),
  functionSource('scheduleSearchPlayerHintHTML'),
  html.slice(newsStart, newsEnd),
  html.slice(newsFnStart, newsFnEnd),
  html.split('\n').find(line => line.startsWith('let scheduleGeneratedCache=')),
  functionSource('scheduleGeneratedEvents'),
  html.split('\n').find(line => line.startsWith('let scheduleSearchPoolCache=')),
  functionSource('scheduleSearchPool'),
  functionSource('scheduleSearchRows')
].join('\n'), ctx);

ok("검색 '보상선수'는 5건 전부를 최신순으로 돌려준다 (박동원·박찬호·양의지·장원준·홍성흔)", () => {
  const found = ctx.scheduleSearchRows('보상선수');
  assert.equal(found.length, 5);
  assert.deepEqual(Array.from(found, e => e.date), ['2026-12-21', '2025-11-20', '2022-11-24', '2014-12-03', '2012-11-23']);
  assert.deepEqual(Array.from(found, e => e.title), FA_WELCOME.slice().reverse().map(r => r.name + ' 선수의 합류를 환영합니다.'));
  assert.equal(new Set(Array.from(found, e => e.id)).size, 5);
});

ok("보상선수 이름(김승회·정재훈·전루건·홍민규·박지훈)으로 검색해도 해당 합류 환영 카드가 나온다", () => {
  for (const row of FA_WELCOME) {
    const hit = ctx.scheduleSearchRows(row.comp).find(e => e.date === row.date && e.type === 'contract');
    assert.ok(hit, row.comp + ' → ' + row.date);
    assert.equal(hit.title, row.name + ' 선수의 합류를 환영합니다.');
  }
});

console.log(`역대 외부 FA 보상선수 5건 정리: ${checks} checks passed`);
