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

function lineStartingWith(prefix) {
  const line = html.split('\n').find(l => l.startsWith(prefix));
  assert.ok(line, 'line found: ' + prefix);
  return line;
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// Real BEARS_CLUB_NEWS entries and the shared helpers the search relies on.
const newsStart = html.indexOf('const BEARS_CLUB_NEWS=[');
const newsEnd = html.indexOf('\n];\n', newsStart) + 4;
const newsFnStart = html.indexOf('function bearsClubNewsEvents(', newsEnd);
const newsFnEnd = html.indexOf('\n}\n', newsFnStart) + 3;
assert.ok(newsStart > 0 && newsEnd > 4 && newsFnStart > 0 && newsFnEnd > 3, 'BEARS_CLUB_NEWS found');

// Real 2026 game records and 2027 schedule bodies give the search actual games, venues and kbo.etc text.
const kbo2026 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'kbo_game_records-2026-87fec118ab1aa2e8.json'), 'utf8')).map(r => r.body);
const kbo2027 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'kbo-schedule-2027.json'), 'utf8')).map(r => r.body);
const clubSource = html.slice(html.indexOf('const CLUB_EVENTS=['), html.indexOf('const NATIONAL_TEAM_GAMES='));
const clubEvents = vm.runInNewContext(clubSource.replace(/^const CLUB_EVENTS=/, '').trim().replace(/;$/, ''));

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TYPES = /const TYPES=\{[^\n]*\};/.exec(html)[0];
const baseEvents = [...kbo2027, ...kbo2026, ...clubEvents];

const ctx = vm.createContext({
  S, esc, TS: '2026-12-28', teamDisplayName: v => S(v),
  Repo: { all: () => baseEvents },
  BEARS_LEAGUE_TITLE_DATES: {}, BEARS_KS_TITLE_DATES: {}, BEARS_MILITARY_SERVICE: [], BEARS_HARU_BIRTHDAYS: [],
  bearsLeagueTitleEvent: () => null, bearsKSTitleEvent: () => null,
  bearsMilitaryEvents: () => [], bearsBirthdayEvents: () => []
});
vm.runInContext([
  TYPES,
  lineStartingWith('const scheduleSearchNormalize='),
  functionSource('scheduleSearchTokens'),
  functionSource('isPublicScheduleEvent'),
  lineStartingWith('const isCancelled='),
  lineStartingWith('const schedulePlayerIndexCache='),
  functionSource('schedulePlayerIndex'),
  functionSource('scheduleSearchPlayerHintHTML'),
  html.slice(newsStart, newsEnd),
  html.slice(newsFnStart, newsFnEnd),
  lineStartingWith('let scheduleGeneratedCache='),
  functionSource('scheduleGeneratedEvents'),
  lineStartingWith('let scheduleSearchPoolCache='),
  functionSource('scheduleSearchPool'),
  functionSource('scheduleSearchRows')
].join('\n'), ctx);

const rows = q => ctx.scheduleSearchRows(q);
const ids = list => Array.from(list, e => e.id);

ok('search pool includes BEARS_CLUB_NEWS entries without duplicate ids', () => {
  const pool = ctx.scheduleSearchPool();
  assert.ok(pool.some(e => e.id === 'club-news-2026-12-21-0'), '박동원 club news is searchable');
  assert.ok(pool.some(e => e.id === 'club-news-2026-12-21-1'), '배정대 club news is searchable');
  assert.ok(pool.some(e => e.id === 'club-news-2026-12-18-0'), '정수빈 club news is searchable');
  assert.equal(pool.length, new Set(ids(pool)).size, 'no duplicate event ids in the search pool');
});

ok('보상선수 finds all 5 external FA welcome cards (박동원·박찬호·양의지·장원준·홍성흔), latest first', () => {
  const found = rows('보상선수');
  assert.equal(found.length, 5);
  assert.deepEqual(Array.from(found, e => e.date), ['2026-12-21', '2025-11-20', '2022-11-24', '2014-12-03', '2012-11-23']);
  assert.deepEqual(Array.from(found, e => e.title), [
    '박동원 선수의 합류를 환영합니다.',
    '박찬호 선수의 합류를 환영합니다.',
    '양의지 선수의 합류를 환영합니다.',
    '장원준 선수의 합류를 환영합니다.',
    '홍성흔 선수의 합류를 환영합니다.'
  ]);
  assert.deepEqual(Array.from(found, e => e.desc), [
    '2027 FA 3호 · 두산 베어스 영입 (4년 최대 50억 원) · 보상선수 박지훈 이적 (현금 5억 원 포함)',
    '2026 FA · 두산 베어스 영입 (4년 최대 80억 원) · 보상선수 홍민규 이적 (현금 9억 원 포함)',
    '2023 FA · 두산 베어스 영입 (4+2년 최대 152억 원) · 보상선수 전루건 이적 (현금 10억 원 포함)',
    '2015 FA · 두산 베어스 영입 (4년 84억 원) · 보상선수 정재훈 이적 (현금 6억 4,000만 원 포함)',
    '2013 FA · 두산 베어스 영입 (4년 31억 원) · 보상선수 김승회 이적 (현금 8억 원 포함)'
  ]);
  assert.equal(new Set(ids(found)).size, 5, 'no duplicate compensation cards');
  assert.ok(found.every(e => e.type === 'contract' && !e.detailId), '계약 카드이고 팝업·손편지 detailId가 없다');
});

ok('compensation players find their own Doosan outgoing FA card', () => {
  for (const [player, date] of [['박지훈', '2026-12-21'], ['홍민규', '2025-11-20'], ['전루건', '2022-11-24'], ['정재훈', '2014-12-03'], ['김승회', '2012-11-23']]) {
    const found = rows(player).filter(e => e.date === date && e.type === 'contract');
    assert.equal(found.length, 1, player + ' → ' + date);
    assert.ok(found[0].desc.includes('보상선수 ' + player + ' 이적'), player + ' 보상선수 문구');
  }
});

ok('사인 앤드 트레이드 · 김기연 · 천현재 find the 2026-12-21 배정대 welcome card', () => {
  for (const q of ['사인 앤드 트레이드', '김기연', '천현재']) {
    const found = rows(q);
    const target = found.find(e => e.date === '2026-12-21' && e.id === 'club-news-2026-12-21-1');
    assert.ok(target, q + ' → 배정대 카드');
    assert.equal(target.title, '배정대 선수의 합류를 환영합니다.');
    assert.equal(found.filter(e => e.id === 'club-news-2026-12-21-1').length, 1, q + ' has no duplicate card');
  }
  assert.equal(ids(rows('사인 앤드 트레이드')).length, 1);
  assert.equal(ids(rows('김기연'))[0], 'club-news-2026-12-21-1', 'latest date sorts first');
  assert.equal(ids(rows('천현재'))[0], 'club-news-2026-12-21-1', 'latest date sorts first');
});

ok('스페셜 매치 finds the three 2026-12-04/05/06 special match cards once each', () => {
  const found = rows('스페셜 매치');
  assert.deepEqual(Array.from(found, e => e.date), ['2026-12-06', '2026-12-05', '2026-12-04']);
  assert.deepEqual(ids(found), ['club-generationmatch-20261206-45', 'club-hanildream-20261205-43', 'club-hanildream-20261204-42']);
  assert.ok(found.every(e => e.type === 'special'));
  assert.equal(new Set(ids(found)).size, 3);
});

ok('kbo.etc labels are searchable: 병살 · 병살타 · 도루 · 결승타 find games whose 기록 has that label', () => {
  const byeong = rows('병살');
  assert.ok(byeong.length > 0, '병살 returns games');
  assert.ok(byeong.some(e => e.id === 'kbo-20260802LGOB0'), '2026-08-02 game with 병살타 양의지(3회)');
  assert.ok(byeong.some(e => e.id === 'kbo-20261003OBSS0'), '2026-10-03 game with 병살타');
  assert.ok(rows('병살타').some(e => e.id === 'kbo-20260802LGOB0'));
  assert.ok(rows('도루').length > 0);
  assert.ok(rows('결승타').length > 0);
  assert.equal(new Set(ids(byeong)).size, byeong.length, 'no duplicate game cards');
});

ok('empty-state hint lists concrete examples that all return results', () => {
  assert.ok(html.includes('<div class="empty">일치하는 일정이 없어요.<br>예) 날짜 2026-07 · 07-01 · 팀·구장 LG · 잠실<br>일정·소식 스페셜 매치 · 보상선수 · FA · 선수 양의지</div>'), 'hint text updated');
  assert.ok(!html.includes('선수 이름은 타격·투구 기록이 남아 있는 경기에서만 찾을 수 있어요.'), 'old hint removed');
  for (const q of ['2026-07', '07-01', 'LG', '잠실', '스페셜 매치', '보상선수', 'FA', '양의지']) {
    assert.ok(rows(q).length > 0, `example "${q}" returns at least one result`);
  }
});

console.log(`schedule search: ${checks} checks passed`);
