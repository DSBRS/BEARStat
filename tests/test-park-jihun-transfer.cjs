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

ok('등번호 이력: 박지훈 기록 5건(2·4·10·37, 2020~2026)이 남아 있고 #37은 2025–2026으로 닫혔다', () => {
  const jersey = JSON.parse(html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/)[1]);
  const rows = jersey.records.filter(r => r.name === '박지훈');
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map(r => r.start).sort(), ['2020', '2021', '2023', '2024', '2025']);
  const r37 = rows.find(r => r.number === '37');
  assert.ok(r37, '#37 record exists');
  assert.equal(r37.start, '2025');
  assert.equal(r37.end, '2026');
  assert.equal(r37.current, false);
  assert.equal(r37.period, '2025~2026');
  assert.equal(rows.some(r => r.current || r.end === null), false, '박지훈에게 –현재 기록이 없다');
});

ok('김기연 #22·천현재 #58도 2026으로 닫혔다(current false, end 2026)', () => {
  const jersey = JSON.parse(html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/)[1]);
  for (const [name, number] of [['김기연', '22'], ['천현재', '58']]) {
    const rows = jersey.records.filter(r => r.name === name);
    const row = rows.find(r => r.number === number && r.start === '2026');
    assert.ok(row, `${name} #${number} exists`);
    assert.equal(row.end, '2026');
    assert.equal(row.current, false);
    assert.equal(row.period, '2026');
    assert.equal(rows.some(r => r.current || r.end === null), false, `${name}에게 –현재 기록이 없다`);
  }
});

// --- 5. 등번호 역사 모달과 선수 등번호 페이지 렌더 -------------------------------------------------

const jerseyData = JSON.parse(html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/)[1]);
const escHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const jerseyCtx = vm.createContext({
  jerseyData: () => jerseyData,
  jerseySeason: String(jerseyData.maxYear), jerseyRange: 'all', jerseyQuery: '', jerseyOpen: null,
  addedCareerPlayers: [], careerCatalog: () => catalog,
  S: x => String(x ?? ''), esc: escHtml,
  jerseySVG: (number, name) => `<svg class="jersey-icon" data-jersey-number="${number}" data-jersey-name="${name}"></svg>`
});
const jerseyScriptStart = html.indexOf('function jerseyAssignments(');
const jerseyScriptEnd = html.indexOf('function jerseyModalHTML(');
assert.ok(jerseyScriptStart > 0 && jerseyScriptEnd > jerseyScriptStart, 'jersey script block not found');
vm.runInContext(html.slice(jerseyScriptStart, jerseyScriptEnd), jerseyCtx);
const jerseyModalStart = html.indexOf('function jerseyModalHTML(');
const jerseyModalEnd = html.indexOf('\nfunction jerseyView(');
assert.ok(jerseyModalStart > 0 && jerseyModalEnd > jerseyModalStart, 'jersey modal not found');
vm.runInContext(html.slice(jerseyModalStart, jerseyModalEnd), jerseyCtx);
const setJerseyPlayer = key => vm.runInContext(`jerseyPlayerOpen=${JSON.stringify(key)}`, jerseyCtx);

ok('37번의 역사 모달: 2026 시즌 사용자 박지훈이 2025–2026으로 보이고 2025~현재가 없다', () => {
  jerseyCtx.jerseyOpen = '37'; jerseyCtx.jerseySeason = '2026';
  const modal = jerseyCtx.jerseyModalHTML();
  assert.ok(modal.includes('37번의 역사'));
  assert.ok(modal.includes('2026 시즌 사용자'));
  assert.ok(modal.includes(`data-jersey-person="${encodeURIComponent('박지훈')}"`));
  assert.ok(modal.includes('>박지훈<span class="jersey-person-arrow"'), '이름 버튼에 이동 화살표가 붙는다');
  assert.ok(modal.includes('<span>2025–2026</span>'));
  assert.equal(modal.includes('2025~현재'), false);
  assert.equal(/2025[–~]현재/.test(modal), false);
  assert.ok(modal.includes('11명 · 11개 기간'));
  jerseyCtx.jerseyOpen = null;
});

ok('22번·58번의 역사 모달: 김기연·천현재가 2026으로 닫혀 –현재가 없다', () => {
  jerseyCtx.jerseySeason = '2026';
  jerseyCtx.jerseyOpen = '22';
  const m22 = jerseyCtx.jerseyModalHTML();
  assert.ok(m22.includes('22번의 역사'));
  assert.ok(m22.includes('>김기연<span class="jersey-person-arrow"'));
  assert.ok(m22.includes('<span>2026</span>'));
  assert.equal(/2026[–~]현재/.test(m22), false);
  jerseyCtx.jerseyOpen = '58';
  const m58 = jerseyCtx.jerseyModalHTML();
  assert.ok(m58.includes('58번의 역사'));
  assert.ok(m58.includes('>천현재<span class="jersey-person-arrow"'));
  assert.ok(m58.includes('<span>2026</span>'));
  assert.equal(/2026[–~]현재/.test(m58), false);
  jerseyCtx.jerseyOpen = null;
});

ok('박지훈 선수 등번호 페이지: 4개 번호 · 2020–2026, #37 2025–2026과 모든 유니폼·연도', () => {
  setJerseyPlayer('박지훈');
  const page = jerseyCtx.jerseyPlayerView();
  assert.ok(page.includes('data-jersey-player-back'), '뒤로 버튼');
  assert.ok(page.includes('‹ 뒤로'));
  assert.ok(page.includes('<p>NUMBER ARCHIVE</p>'));
  assert.ok(page.includes('<h1>박지훈</h1>'));
  assert.ok(page.includes('4개 번호 · 2020–2026'));
  assert.ok(page.includes('5개 기간'));
  assert.ok(page.includes('No. 37') && page.includes('2025–2026'));
  assert.ok(page.includes('No. 2') && page.includes('2021 · 2024'));
  assert.ok(page.includes('No. 10') && page.includes('2023'));
  assert.ok(page.includes('No. 4') && page.includes('2020'));
  assert.equal(page.includes('현재'), false);
  assert.equal((page.match(/class="jersey-player-card"/g) || []).length, 4);
  assert.equal((page.match(/data-jersey-open=/g) || []).length, 4);
  assert.ok(page.includes('data-jersey-open="37"'));
  assert.ok(page.includes('data-jersey-number="37" data-jersey-name="박지훈"'));
  assert.equal(page.includes('data-jersey-open="22"'), false);
});

ok('김기연 선수 등번호 페이지: #22 2026 · #45 2024–2025', () => {
  setJerseyPlayer('김기연');
  const page = jerseyCtx.jerseyPlayerView();
  assert.ok(page.includes('<h1>김기연</h1>'));
  assert.ok(page.includes('2개 번호 · 2024–2026'));
  assert.ok(page.includes('No. 22') && page.includes('<span>2026</span>'));
  assert.ok(page.includes('No. 45') && page.includes('2024–2025'));
  assert.equal(page.includes('현재'), false);
});

ok('천현재 선수 등번호 페이지: #58 2026 포함 –현재 없음', () => {
  setJerseyPlayer('천현재');
  const page = jerseyCtx.jerseyPlayerView();
  assert.ok(page.includes('<h1>천현재</h1>'));
  assert.ok(page.includes('5개 번호 · 2022–2026'));
  assert.ok(page.includes('No. 58') && page.includes('<span>2026</span>'));
  assert.equal(/[~–]현재/.test(page), false, '천현재 이름의 \'현재\'가 아니라 –현재 표시가 없다');
  assert.equal(page.includes('>현재<'), false);
});

ok('동명이인 김동주는 기존 키 분리(타자 98218 #18 / 투수 51230)를 그대로 지킨다', () => {
  const hitter = jerseyCtx.jerseyPersonHistory('김동주|hitter|98218');
  const pitcher = jerseyCtx.jerseyPersonHistory('김동주|pitcher|51230');
  assert.deepEqual(hitter.map(r => r.number), ['18']);
  assert.ok(pitcher.some(r => r.number === '41'));
  setJerseyPlayer('김동주|hitter|98218');
  const page = jerseyCtx.jerseyPlayerView();
  assert.ok(page.includes('<h1>김동주</h1>'));
  assert.ok(page.includes('1개 번호 · 1998–2014'));
  assert.ok(page.includes('No. 18') && page.includes('1998–2014'));
  assert.equal(page.includes('No. 41'), false);
});

ok('이름 버튼 → 선수 페이지 → 뒤로 → 번호 모달 전환이 index.html에 배선돼 있다', () => {
  assert.ok(html.includes("let jerseyPlayerOpen='',jerseyPlayerFrom=null;"));
  assert.ok(html.includes("if(jerseyPlayerOpen&&jerseyPersonHistory(jerseyPlayerOpen).length)return jerseyPlayerView()+jerseyModalHTML();"));
  assert.ok(html.includes("const playerParam=routeParams.get('player'),numberParam=routeParams.get('number'),fromOtherTab=document.body.dataset.r!=='numbers';"));
  assert.ok(html.includes("if(playerParam!==null&&playerParam!==''){jerseyPlayerOpen=playerParam;jerseyPlayerFrom=null;}"));
  assert.ok(html.includes("if(numberParam!==null)jerseyOpen=numberParam;"));
  assert.ok(html.includes("jerseyPlayerFrom=jerseyOpen!==null?jerseyOpen:null;jerseyPlayerOpen=decodeURIComponent(person.dataset.jerseyPerson);jerseyOpen=null;route2();scrollTo(0,0);"));
  assert.ok(html.includes("function closeJerseyPlayer(){const from=jerseyPlayerFrom;jerseyPlayerOpen='';jerseyPlayerFrom=null;jerseyOpen=from||null;route2();"));
  assert.ok(html.includes("const playerBack=event.target.closest('[data-jersey-player-back]');if(playerBack){event.preventDefault();closeJerseyPlayer();return;}"));
  assert.ok(html.includes("if(jerseyOpen===null){if(jerseyPlayerOpen&&event.key==='Escape'){event.preventDefault();closeJerseyPlayer();}return;}"));
  assert.ok(html.includes("if(!item.closest('.jersey-player-page')){jerseyPlayerOpen='';jerseyPlayerFrom=null;}"), '번호 카드 클릭은 선수 페이지를 닫지 않고 모달만 연다');
  assert.equal(html.includes('jerseyPersonOpen'), false);
  assert.equal(html.includes('jerseyPersonHistoryHTML'), false);
});

console.log(`박지훈 LG 보상선수 이적 반영: ${checks} checks passed`);
