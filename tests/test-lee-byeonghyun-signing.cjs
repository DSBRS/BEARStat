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

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const bdStart = html.indexOf('const BEARS_HARU_BIRTHDAYS=');
const bdEnd = html.indexOf('\n', bdStart);
const bdFnStart = html.indexOf('function bearsBirthdayName(');
const bdFnEnd = html.indexOf('\n}\n', html.indexOf('function bearsBirthdayEvents(', bdFnStart)) + 3;
const bdCtx = vm.createContext({ S });
vm.runInContext(html.slice(bdStart, bdEnd) + '\n' + html.slice(bdFnStart, bdFnEnd), bdCtx);
const birthdayPlayers = vm.runInContext('BEARS_HARU_BIRTHDAYS', bdCtx);
const birthdayEvents = ds => bdCtx.bearsBirthdayEvents(ds);

// --- 1. 이병현(연천 미라클 → 두산 육성선수, 2005-02-22) 2027 생일 항목 -------------------

ok('BEARS_HARU_BIRTHDAYS에 이병현이 2027 육성 입단 규격(b 0001-02-22, y [2027], id "", tag)으로 1건 추가된다', () => {
  const list = birthdayPlayers.filter(x => x.n === '이병현');
  assert.equal(list.length, 1);
  const p = list[0];
  assert.deepEqual(Object.keys(p), ['n', 'b', 'y', 'id', 'tag']);
  assert.equal(p.b, '0001-02-22');
  assert.deepEqual([...p.y], [2027]);
  assert.equal(p.id, '');
  assert.equal(p.tag, '2027 육성 입단');
});

ok('2027 육성 입단 8명은 모두 같은 규격(0001-MM-DD, y [2027], id "", tag)을 쓴다', () => {
  const cultivation = birthdayPlayers.filter(p => p.tag === '2027 육성 입단');
  assert.equal(cultivation.length, 8);
  for (const p of cultivation) {
    assert.deepEqual(Object.keys(p), ['n', 'b', 'y', 'id', 'tag'], p.n);
    assert.match(p.b, /^0001-\d{2}-\d{2}$/, p.n);
    assert.deepEqual([...p.y], [2027], p.n);
    assert.equal(p.id, '', p.n);
  }
  assert.deepEqual(Array.from(cultivation, p => p.n).sort(), ['김도균', '김윤석', '이병현', '이승재', '장현빈', '정원진', '정진우', '홍은성'].sort());
});

ok('2027-02-22 생일 카드: 제목은 평문 "이병현 선수 생일", 설명에만 (2027 육성 입단)', () => {
  const events = birthdayEvents('2027-02-22');
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'birthday-2027-02-22');
  assert.equal(events[0].type, 'birthday');
  assert.equal(events[0].title, '이병현 선수 생일');
  assert.equal(events[0].desc, '이병현(2027 육성 입단) 선수의 생일입니다!');
  assert.deepEqual([...events[0].players], ['이병현']);
});

ok('이병현 생일은 2027 시즌에만 붙고 다른 연도에는 나오지 않는다', () => {
  assert.ok(!birthdayEvents('2026-02-22').some(e => e.title.includes('이병현') || e.players.includes('이병현')));
  assert.equal(birthdayEvents('2027-02-22').length, 1);
  for (const ds of ['2025-02-22', '2028-02-22']) {
    for (const e of birthdayEvents(ds)) {
      assert.ok(!e.title.includes('이병현') && !e.players.includes('이병현'), ds + ': ' + e.title);
    }
  }
});

// --- 2. 기존 좌완 투수 이병헌(2003-06-04, playerId 52204) 무결성 ------------------------

ok('기존 이병헌(2003-06-04, 52204) 생일 항목은 그대로 보존된다(태그 없음, 2022~2027)', () => {
  const list = birthdayPlayers.filter(x => x.n === '이병헌');
  assert.equal(list.length, 1);
  const p = list[0];
  assert.equal(p.b, '2003-06-04');
  assert.equal(p.id, '52204');
  assert.deepEqual([...p.y], [2022, 2023, 2024, 2025, 2026, 2027]);
  assert.equal(p.tag, undefined);
});

ok('2027-06-04은 여전히 이병헌 단독 생일로 평문 제목·설명', () => {
  const events = birthdayEvents('2027-06-04');
  assert.equal(events.length, 1);
  assert.equal(events[0].title, '이병헌 선수 생일');
  assert.equal(events[0].desc, '이병헌 선수의 생일입니다!');
  assert.deepEqual([...events[0].players], ['이병헌']);
  assert.ok(!events[0].desc.includes('2027 육성 입단'));
});

ok('이병현과 이병헌은 서로 다른 항목으로 공존한다', () => {
  const leeHyeon = birthdayPlayers.filter(x => x.n === '이병현');
  const leeHeon = birthdayPlayers.filter(x => x.n === '이병헌');
  assert.equal(leeHyeon.length, 1);
  assert.equal(leeHeon.length, 1);
  assert.notEqual(leeHyeon[0].b.slice(5), leeHeon[0].b.slice(5));
  assert.notEqual(leeHyeon[0].id, leeHeon[0].id);
});

// --- 3. 발행 알림 피드 data/notification-events.json ----------------------------------

const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
const feedBirthdays = new Map(feed.events.filter(e => e.type === 'birthday').map(e => [e.date, e]));

ok('발행 피드에 birthday-2027-02-22 이병현 생일이 들어가고 기존 2027 육성 입단 7명도 유지된다', () => {
  const e = feedBirthdays.get('2027-02-22');
  assert.ok(e);
  assert.equal(e.id, 'birthday-2027-02-22');
  assert.equal(e.time, '00:00');
  assert.equal(e.title, '이병현 선수 생일');
  assert.equal(e.desc, '이병현(2027 육성 입단) 선수의 생일입니다!');
  assert.deepEqual(e.players, ['이병현']);
  assert.equal(e.notificationCategory, 'birthday');
  for (const date of ['2027-03-18', '2027-04-28', '2027-06-12', '2027-07-17', '2027-07-21', '2027-10-01', '2027-11-17']) {
    assert.ok(feedBirthdays.has(date), date);
  }
  assert.equal(feedBirthdays.get('2027-06-04').title, '이병헌 선수 생일');
  assert.equal(feedBirthdays.get('2027-06-04').desc, '이병헌 선수의 생일입니다!');
  const named = feed.events.filter(e => e.type === 'birthday' && (e.players.includes('이병현') || e.title.includes('이병현')));
  assert.deepEqual(named.map(e => e.date), ['2027-02-22']);
});

ok('발행 피드는 index.html의 생일 명단에서 재생성한 것과 같다', () => {
  const { execFileSync } = require('node:child_process');
  const out = path.join(require('node:os').tmpdir(), 'bearstat-notification-events-test-' + process.pid + '.json');
  try {
    execFileSync('python3', [path.join(root, 'scripts', 'export-notification-events.py'), '--output', out, '--today', '2026-12-24'], { cwd: root, stdio: 'pipe' });
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), feed);
  } finally {
    try { fs.unlinkSync(out); } catch {}
  }
});

// --- 4. 축하 팝업·상단 배너·계약 일정 없음 ---------------------------------------------

ok('index.html에서 이병현은 생일 명단과 PLAYER ARCHIVE(등번호 미정)에만 나온다(팝업·배너·계약 일정 없음)', () => {
  const hits = html.split('이병현').length - 1;
  const birthdayRow = html.split('\n').find(line => line.startsWith('const BEARS_HARU_BIRTHDAYS=')) || '';
  const jerseyTpl = (html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/) || ['', ''])[1];
  assert.equal(birthdayRow.split('이병현').length - 1, 1, '생일 명단 1곳');
  assert.equal(jerseyTpl.split('이병현').length - 1, 1, 'PLAYER ARCHIVE 등번호 미정 1곳');
  assert.equal(hits, 2, '이병현은 생일 명단과 PLAYER ARCHIVE 외에는 나오지 않는다');
  const clubStart = html.indexOf('const BEARS_CLUB_NEWS=[');
  const clubEnd = html.indexOf('\n];', clubStart);
  assert.ok(clubStart > 0 && clubEnd > clubStart);
  const clubNews = html.slice(clubStart, clubEnd);
  assert.ok(!clubNews.includes('이병현'), 'BEARS_CLUB_NEWS에 이병현 없음');
  assert.ok(!clubNews.includes('2026-12-23'), '2026-12-23 계약 일정 없음');
  assert.ok(!feed.events.some(e => e.type !== 'birthday' && (e.title.includes('이병현') || (e.desc || '').includes('이병현'))));
});

console.log(`이병현 2027 육성선수 입단 반영(생일·알림 피드, 이병헌 보존): ${checks} checks passed`);
