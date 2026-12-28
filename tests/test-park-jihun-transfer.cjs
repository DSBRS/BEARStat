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
  const lines = html.split('\n');
  const start = lines.findIndex(line => line.startsWith('function ' + name + '('));
  assert.ok(start >= 0, 'function found: ' + name);
  if (lines[start].endsWith('}')) return lines[start];
  const close = lines.findIndex((line, i) => i > start && line === '}');
  assert.ok(close > start, 'function close found: ' + name);
  return lines.slice(start, close + 1).join('\n');
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// --- 1. 2026-12-21 달력: 박동원 합류 환영 일정에 박지훈 보상선수 이적을 합쳐 적는다 ---------------------------

const newsStart = html.indexOf('const BEARS_CLUB_NEWS=[');
const newsEnd = html.indexOf('\n];\n', newsStart) + 4;
const newsFnStart = html.indexOf('function bearsClubNewsEvents(', newsEnd);
const newsFnEnd = html.indexOf('\n}\n', newsFnStart) + 3;
assert.ok(newsStart > 0 && newsEnd > 4 && newsFnStart > 0 && newsFnEnd > 3, 'BEARS_CLUB_NEWS found');
const newsCtx = vm.createContext({});
vm.runInContext(html.slice(newsStart, newsEnd) + '\n' + html.slice(newsFnStart, newsFnEnd), newsCtx);
const clubNewsEvents = ds => newsCtx.bearsClubNewsEvents(ds);

ok('2026-12-27 달력: 박지훈 LG 트윈스 이적이 따로 있는 단독 일정은 없다', () => {
  const events = clubNewsEvents('2026-12-27');
  assert.equal(events.length, 0);
  assert.equal(html.includes('박지훈 선수가 LG 트윈스로 이적합니다.'), false);
  assert.equal(html.includes("date:'2026-12-27'"), false);
});

ok('2026-12-21 박동원 합류 환영 일정에 보상선수 박지훈 이적(현금 5억 원 포함)이 함께 적힌다', () => {
  const events = clubNewsEvents('2026-12-21');
  assert.equal(events.length, 2);
  const e = events.find(x => x.title === '박동원 선수의 합류를 환영합니다.');
  assert.ok(e, '박동원 일정이 있다');
  assert.equal(e.id, 'club-news-2026-12-21-0');
  assert.equal(e.time, '');
  assert.equal(e.type, 'contract');
  assert.equal(e.desc, '2027 FA 3호 · 두산 베어스 영입 (4년 최대 50억 원) · 보상선수 박지훈 이적 (현금 5억 원 포함)');
  assert.equal(e.place, '');
  assert.ok(!e.detailId, '팝업·손편지 연결 detailId가 없다');
  assert.ok(/보상선수/.test(e.desc) && /박지훈/.test(e.desc) && /현금 5억 원/.test(e.desc));
  assert.ok(!/축하합니다|🎉/.test(e.title + e.desc), '이적은 축하 문구 없이 담담하게 적는다');
  assert.equal(events.some(x => /박지훈 선수가 LG 트윈스로 이적합니다/.test(x.title)), false);
});

ok('2026-12-21 기존 합류 환영 일정 2건은 그대로 남는다', () => {
  const events = clubNewsEvents('2026-12-21');
  assert.equal(events.length, 2);
  assert.ok(events.some(e => e.title === '박동원 선수의 합류를 환영합니다.'));
  assert.ok(events.some(e => e.title === '배정대 선수의 합류를 환영합니다.'));
});

ok('박지훈 이적 축하 팝업·배너는 추가하지 않았다', () => {
  assert.equal(html.includes('FA_PARKJIHUN'), false);
  assert.equal(html.includes('fa-parkjihun'), false);
  assert.equal(html.includes('data-fa-parkjihun'), false);
  assert.equal(/박지훈/.test(functionSource('faSoobinModalHTML')), false, '정수빈 팝업에 박지훈이 섞이지 않는다');
  assert.equal(/박지훈/.test(functionSource('faSoobinBannerHTML')), false, '정수빈 배너에 박지훈이 섞이지 않는다');
  assert.ok(html.includes("const FA_SOOBIN_DAY='2026-12-18';"));
});

// --- 2. 생일 명단: 박지훈 2027 생일 제외, 2020~2026 생일은 유지 -----------------------

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const bdStart = html.indexOf('const BEARS_HARU_BIRTHDAYS=');
const bdEnd = html.indexOf('\n', bdStart);
const bdFnStart = html.indexOf('function bearsBirthdayName(');
const bdFnEnd = html.indexOf('\n}\n', html.indexOf('function bearsBirthdayEvents(', bdFnStart)) + 3;
const bdCtx = vm.createContext({ S });
vm.runInContext(html.slice(bdStart, bdEnd) + '\n' + html.slice(bdFnStart, bdFnEnd), bdCtx);
const birthdayPlayers = vm.runInContext('BEARS_HARU_BIRTHDAYS', bdCtx);
const birthdayEvents = ds => bdCtx.bearsBirthdayEvents(ds);

ok('박지훈(50204)은 2000-09-07, y [2020,2021,2023,2024,2025,2026] — 2027 생일이 빠졌다', () => {
  const list = birthdayPlayers.filter(x => x.id === '50204');
  assert.equal(list.length, 1);
  const p = list[0];
  assert.equal(p.n, '박지훈');
  assert.equal(p.b, '2000-09-07');
  assert.deepEqual([...p.y], [2020, 2021, 2023, 2024, 2025, 2026]);
});

ok('2026-09-07 박지훈 생일은 남고(김기연과 공동), 2027-09-07 생일은 사라졌다', () => {
  const now = birthdayEvents('2026-09-07');
  assert.equal(now.length, 1);
  assert.equal(now[0].title, '박지훈 · 김기연 선수 생일');
  assert.deepEqual([...now[0].players], ['박지훈', '김기연']);
  assert.equal(birthdayEvents('2027-09-07').length, 0);
});

// --- 3. 발행 알림 피드 data/notification-events.json ---------------------------------

const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
const feedBirthdays = feed.events.filter(e => e.type === 'birthday');

ok('발행 피드: 2027-09-07 박지훈 생일이 빠져 2026-12 이후 생일에 박지훈이 없다', () => {
  assert.equal(feedBirthdays.some(e => e.date === '2027-09-07'), false);
  // 2026-09-07 생일은 내보내기 창(이번 달부터 14개월) 밖이라 피드에 없고, 2027년 생일도 이적과 함께 빠졌다.
  assert.equal(feedBirthdays.some(e => e.date === '2026-09-07'), false);
  const named = feedBirthdays.filter(e => e.players.includes('박지훈'));
  assert.deepEqual(named.map(e => e.date), []);
});

ok('발행 피드는 index.html의 생일 명단에서 재생성한 것과 같다', () => {
  const { execFileSync } = require('node:child_process');
  const out = path.join(require('node:os').tmpdir(), 'bearstat-notification-events-jihun-test-' + process.pid + '.json');
  try {
    execFileSync('python3', [path.join(root, 'scripts', 'export-notification-events.py'), '--output', out, '--today', '2026-12-28'], { cwd: root, stdio: 'pipe' });
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), feed);
  } finally {
    try { fs.unlinkSync(out); } catch {}
  }
});

// --- 4. 기록·등번호 이력은 그대로 ------------------------------------------------------

const identities = JSON.parse(html.match(/const BEARS_RECORD_IDENTITIES=(\{.*?\});\n/)[1]);

ok('BEARS_RECORD_IDENTITIES에 hitter-50204 박지훈 생년월일이 그대로 있다', () => {
  assert.equal(identities['hitter-50204'], '박지훈|2000년 09월 07일');
});

const catalog = JSON.parse(html.match(/<template id="career_catalog_data">([\s\S]*?)<\/template>/)[1]);
const jihun = catalog.players.filter(p => p.playerId === '50204' && p.name === '박지훈');

ok('카탈로그: 박지훈은 두산 출전 기록(2020~2026)을 그대로 가진 타자다', () => {
  assert.equal(jihun.length, 1);
  const p = jihun[0];
  assert.equal(p.role, 'hitter');
  assert.equal(p.birth, '2000년 09월 07일');
  assert.equal(p.hasRecord, true);
  assert.equal(p.bearsSafe, true);
  assert.deepEqual(p.teams, ['두산']);
  assert.deepEqual(p.bearsSeasons, [2020, 2021, 2023, 2025, 2026]);
  assert.deepEqual(p.careerSeasons, [2020, 2021, 2023, 2025, 2026]);
  assert.equal(p.baseline.g, 103);
  assert.equal(p.baseline.hit, 28);
  assert.equal(p.baseline.hr, 1);
});

ok('등번호 이력: 박지훈 기록 5건(2·4·10·37, 2020~)이 그대로 남아 있다', () => {
  const jersey = JSON.parse(html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/)[1]);
  const rows = jersey.records.filter(r => r.name === '박지훈');
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map(r => r.start).sort(), ['2020', '2021', '2023', '2024', '2025']);
  assert.ok(rows.some(r => r.number === '37' && r.start === '2025' && r.current === true));
});

console.log(`박지훈 LG 보상선수 이적 반영: ${checks} checks passed`);
