// 홈 상단 ‘2027 개막 D-day · 스프링캠프’ 배너와 ‘오늘의 베어스’(On This Day) 카드.
// - 2027 개막 D-day 계산(KST): 2026-12-28 → D-82, 2027-03-20 → D-DAY, 2027-03-21 → 숨김
// - 스프링캠프 사실: 1차 호주 시드니 → 2차 일본 미야자키 · 1차 시드니 1/25~2/15 (확정된 1차 스캠 일정만 쓰고 2차 일정은 만들지 않는다)
// - 오늘의 베어스: debut_records_data → SPECIAL_RECORDS → BEARS_CLUB_NEWS/YOUNGEST_RECORDS/생일 → 다가오는 이날 fallback
// - 12-28(오늘)은 정규시즌 기록이 없어 ‘다가오는 오늘의 베어스 · 1월 10일’ fallback과 오늘 생일(정진철)을 함께,
//   실제 날짜(연도 포함)를 분명히 표시한다.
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

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = value => S(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

function extractDecl(source, prefix) {
  const i = source.indexOf(prefix);
  assert.ok(i >= 0, `missing declaration ${prefix}`);
  let j = i + prefix.length;
  while (j < source.length && !'[{'.includes(source[j])) j++;
  const open = source[j];
  const close = open === '[' ? ']' : '}';
  let depth = 0, str = null, escp = false;
  for (; j < source.length; j++) {
    const c = source[j];
    if (str) {
      if (escp) escp = false;
      else if (c === '\\') escp = true;
      else if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return source.slice(i, j + 1); }
  }
  throw Error(`unclosed ${prefix}`);
}

const tplStart = html.indexOf('<template id="debut_records_data">');
assert.ok(tplStart > 0, 'debut_records_data template found');
const tplBodyStart = tplStart + '<template id="debut_records_data">'.length;
const debut = JSON.parse(html.slice(tplBodyStart, html.indexOf('</template>', tplBodyStart)));

const blockStart = html.indexOf('/* 홈 상단 2027 개막 D-day 배너와 오늘의 베어스(On This Day) 카드 시작 */');
const blockEnd = html.indexOf('function home(){', blockStart);
assert.ok(blockStart > 0 && blockEnd > blockStart, 'home spotlight block found');
const block = html.slice(blockStart, blockEnd);

function makeContext(extra = {}) {
  const ctx = vm.createContext({ S, esc, console, Intl, Date, Math, encodeURIComponent, debutRecordsData: () => ({ players: debut.players }), ...extra });
  vm.runInContext(extractDecl(html, 'const SPECIAL_RECORDS='), ctx);
  vm.runInContext(extractDecl(html, 'const BEARS_CLUB_NEWS='), ctx);
  vm.runInContext(extractDecl(html, 'const BEARS_HARU_BIRTHDAYS='), ctx);
  vm.runInContext(extractDecl(html, 'const YOUNGEST_RECORDS='), ctx);
  vm.runInContext(block, ctx);
  return ctx;
}

const ctx = makeContext();
const run = (code, c = ctx) => vm.runInContext(code, c);
const json = (code, c = ctx) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, c));

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

ok('2027 D-day math in KST: 2026-12-28 → D-82, 2027-03-19 → D-1, 2027-03-20 → D-DAY, 2027-03-21 → hidden', () => {
  assert.equal(run(`homeOpeningDdayLabel('2026-12-28')`), 'D-82');
  assert.equal(run(`homeOpeningDdayLabel('2027-01-01')`), 'D-78');
  assert.equal(run(`homeOpeningDdayLabel('2027-03-19')`), 'D-1');
  assert.equal(run(`homeOpeningDdayLabel('2027-03-20')`), 'D-DAY');
  assert.equal(run(`homeOpeningDdayLabel('2027-03-21')`), '');
  assert.equal(run(`homeOpeningDdayLabel('2027-04-01')`), '');
});

ok('D-day banner HTML: D-82 before opening, D-DAY with 오늘 개막! on opening day, cleanly hidden after', () => {
  const before = run(`homeDdayBannerHTML('2026-12-28')`);
  assert.ok(before.includes('data-home-dday'));
  assert.ok(before.includes('data-dday="D-82"'));
  assert.ok(before.includes('>D-82<'));
  assert.ok(before.includes('2027.03.20 (토) 개막'));
  assert.ok(before.includes('두산 vs KT'));
  assert.ok(before.includes('수원'));
  const day = run(`homeDdayBannerHTML('2027-03-20')`);
  assert.ok(day.includes('data-dday="D-DAY"'));
  assert.ok(day.includes('>D-DAY<'));
  assert.ok(day.includes('오늘 개막!'));
  assert.equal(run(`homeDdayBannerHTML('2027-03-21')`), '');
  const spotlightAfter = run(`homeSpotlightHTML('2027-03-21')`);
  assert.equal(spotlightAfter.includes('home-dday'), false, 'D-day banner hidden after opening day');
  assert.ok(spotlightAfter.includes('data-home-otd'), 'OTD card remains after opening day');
});

ok('KST date key uses Asia/Seoul regardless of UTC instant', () => {
  assert.equal(run(`homeKstDateKey(new Date('2026-12-28T14:59:00Z'))`), '2026-12-28');
  assert.equal(run(`homeKstDateKey(new Date('2026-12-28T15:00:00Z'))`), '2026-12-29');
  assert.equal(run(`homeKstDateKey(new Date('2027-03-19T15:00:00Z'))`), '2027-03-20');
});

ok('spring camp facts show the confirmed 1차 Sydney 1/25~2/15 schedule and never invent a 2차 date', () => {
  const banner = run(`homeDdayBannerHTML('2026-12-28')`);
  assert.ok(banner.includes('1차 호주 시드니 → 2차 일본 미야자키'));
  assert.ok(banner.includes('1차 시드니 1/25~2/15'));
  assert.equal(banner.includes('출국일 미정'), false, 'old undecided departure note removed');
  assert.equal(banner.includes('1월 말 예정'), false, 'old late-January estimate removed');
  assert.ok(banner.includes('올스타전 2027.07.03 (토)'));
  assert.ok(banner.includes('역대 가장 이른 개막'));
  // The confirmed 1차 camp runs 2027-01-25..2027-02-15 (CLUB_EVENTS camp days); 2차 Miyazaki games are separate entries.
  const campDates = Array.from(vm.runInNewContext(extractDecl(html, 'const CLUB_EVENTS=') + '; CLUB_EVENTS').filter(e => e.type === 'camp' && e.campStage !== 'miyazaki'), e => e.date);
  assert.equal(campDates[0], '2027-01-25');
  assert.equal(campDates[campDates.length - 1], '2027-02-15');
  for (const bad of ['1월 20일', '2027.01.20', '2027-01-20', '2월 20일', '2027.02.20', '2027-02-20']) {
    assert.equal(banner.includes(bad), false, `must not fabricate unconfirmed date: ${bad}`);
  }
  const facts = json('HOME_OPENING_FACTS');
  assert.equal(facts.camp, '1차 호주 시드니 → 2차 일본 미야자키');
  assert.equal(facts.campNote, '1차 시드니 1/25~2/15');
  assert.equal(facts.allStarDate, '2027-07-03');
  assert.equal(facts.weekday, '토');
});

ok('04-10 exact match: debut records (game detail links) + 박철순 1982.04.10 special record, mode exact', () => {
  const found = json(`homeOtdFind('04-10')`);
  assert.equal(found.mode, 'exact');
  assert.equal(found.upcoming, null);
  assert.equal(found.records[0].kind, 'debut');
  assert.equal(found.records[0].date, '2026-04-10');
  assert.match(found.records[0].title, /윤태호 데뷔 첫 세이브/);
  assert.equal(found.records[0].href, '#/?date=2026-04-10&game=20260410OBKT0');
  assert.ok(found.records.some(r => r.kind === 'debut' && r.title.includes('안재석 데뷔 첫 타석 · 득점 · 볼넷')), 'same-game debut records grouped');
  const all = json(`homeOtdExactFor('04-10')`);
  assert.ok(all.items.some(r => r.kind === 'special' && r.title.includes('박철순 KBO 최다 연승 22연승') && r.date === '1982-04-10' && r.when.includes('1982.04.10')), '1982-04-10 박철순 22연승 special record matched');
  assert.equal(found.totalRecords, all.items.length);
  assert.ok(found.birthdays.some(b => b.name === '베넷' && b.date === '1972-04-10'));
  const card = run(`homeOnThisDayHTML('2026-04-10')`);
  assert.ok(card.includes('data-otd-mode="exact"'));
  assert.ok(card.includes('data-otd-kind="debut"'));
  assert.ok(card.includes('data-otd-date="2026-04-10"'));
  assert.ok(card.includes('4월 10일 (금)'));
  assert.ok(card.includes('href="#/?date=2026-04-10&amp;game=20260410OBKT0"'));
  assert.equal(card.includes('다가오는 오늘의 베어스'), false, 'no fallback label on exact match date');
});

ok('04-30 exact match: 2026.04.30 team special records + debuts', () => {
  const found = json(`homeOtdFind('04-30')`);
  assert.equal(found.mode, 'exact');
  assert.ok(found.records.some(r => r.kind === 'team' && r.title.includes('14경기 연속 팀 무실책') && r.href === '#/milestones'), 'team 14경기 무실책');
  assert.ok(found.records.some(r => r.kind === 'debut' && r.title.includes('이용찬 데뷔 첫 승')));
  const all = json(`homeOtdExactFor('04-30')`);
  assert.ok(all.items.some(r => r.kind === 'team' && r.title.includes('잠실 홈경기 9경기 연속 매진') && r.when.includes('2026.04.30')));
  const card = run(`homeOnThisDayHTML('2026-04-30')`);
  assert.ok(card.includes('2026.04.30'));
  assert.ok(card.includes('14경기 연속 팀 무실책'));
});

ok('05-19 exact match: 이영하 데뷔전 records + 양의지 2026.05.19 special record', () => {
  const found = json(`homeOtdFind('05-19')`);
  assert.equal(found.mode, 'exact');
  assert.ok(found.records.some(r => r.kind === 'debut' && r.title.includes('이영하 데뷔전')));
  assert.ok(found.records.some(r => r.kind === 'special' && r.title.includes('양의지 포수 최고령 통산 2000안타') && r.date === '2026-05-19'));
  const card = run(`homeOnThisDayHTML('2026-05-19')`);
  assert.ok(card.includes('data-otd-date="2026-05-19"'));
  assert.ok(card.includes('양의지 포수 최고령 통산 2000안타'));
});

ok('09-23 exact match: 2024.09.23 정수빈·조수행 50도루 special + team record', () => {
  const found = json(`homeOtdFind('09-23')`);
  assert.equal(found.mode, 'exact');
  assert.ok(found.records.some(r => r.kind === 'special' && r.title.includes('정수빈 · 조수행 KBO 최초 한 팀 50도루 2명') && r.date === '2024-09-23'));
  assert.ok(found.records.some(r => r.kind === 'team' && r.title.includes('KBO 최초 한 팀 50도루 2명') && r.date === '2024-09-23'));
});

ok('12-28 off-season: no game record → clearly labeled fallback to next MM-DD moment (1월 10일) + exact birthday', () => {
  const found = json(`homeOtdFind('12-28')`);
  assert.equal(found.records.length, 0);
  assert.equal(found.upcoming.md, '01-10');
  assert.equal(found.upcoming.records.length, 1);
  assert.equal(found.upcoming.records[0].date, '1996-01-10');
  assert.match(found.upcoming.records[0].title, /김봉수 최연소 투수 등록\(입단\)/);
  assert.equal(found.mode, 'birthday-upcoming');
  assert.ok(found.birthdays.some(b => b.name === '정진철' && b.date === '1991-12-28'));
  const card = run(`homeOnThisDayHTML('2026-12-28')`);
  assert.ok(card.includes('data-otd-date="2026-12-28"'));
  assert.ok(card.includes('data-otd-md="12-28"'));
  assert.ok(card.includes('오늘의 베어스'));
  assert.ok(card.includes('12월 28일 (월)'));
  assert.ok(card.includes('다가오는 오늘의 베어스 · 1월 10일'), 'fallback label with upcoming date');
  assert.equal(card.includes('다가오는 베어스 이날'), false, 'old fallback label removed');
  assert.ok(card.includes('data-otd-upcoming'), 'upcoming block marked');
  assert.ok(card.includes('data-otd-upcoming-md="01-10"'));
  assert.ok(card.includes('data-otd-date="1996-01-10"'), 'upcoming row keeps its actual year date');
  assert.ok(card.includes('1996.01.10'));
  assert.equal(card.includes('data-otd-date="1996-12-28"'), false, 'fallback must not be relabeled as today');
  assert.ok(card.includes('data-otd-birthday="정진철"'));
  assert.ok(card.includes('1991.12.28'));
  assert.ok(card.includes('오늘 생일'));
});

ok('12-29 with zero matches of any kind: still graceful upcoming fallback with actual date', () => {
  const found = json(`homeOtdFind('12-29')`);
  assert.equal(found.mode, 'upcoming');
  assert.equal(found.records.length, 0);
  assert.equal(found.birthdays.length, 0);
  assert.equal(found.upcoming.md, '01-10');
  const card = run(`homeOnThisDayHTML('2026-12-29')`);
  assert.ok(card.includes('12월 29일 (화)'));
  assert.ok(card.includes('다가오는 오늘의 베어스 · 1월 10일'));
  assert.ok(card.includes('1996.01.10'));
  assert.equal(card.includes('오늘 생일'), false);
});

ok('upcoming falls back in calendar order and wraps around the year', () => {
  assert.equal(json(`homeOtdFind('12-30')`).upcoming.md, '01-10');
  assert.equal(json(`homeOtdFind('01-09')`).upcoming.md, '01-10');
  assert.equal(json(`homeOtdFind('01-11')`).upcoming.md, '01-14');
  assert.equal(json(`homeOtdFind('12-31')`).upcoming.md, '01-10');
});

ok('player links: debut uses game detail, player archive when jersey data has the player, otherwise milestones', () => {
  assert.equal(run(`homeOtdPlayerHref('양의지')`), '#/milestones', 'without jersey data falls back to milestones');
  const c2 = makeContext({ jerseyData: () => ({ records: [{ name: '양의지' }, { name: '정진철' }, { name: '김봉수' }] }) });
  assert.equal(json(`homeOtdPlayerHref('양의지')`, c2), '#/numbers?player=' + encodeURIComponent('양의지'));
  assert.equal(json(`homeOtdPlayerHref('정진철')`, c2), '#/numbers?player=' + encodeURIComponent('정진철'));
  assert.equal(json(`homeOtdPlayerHref('정수빈 · 조수행')`, c2), '#/milestones', 'multi-player names go to milestones');
  const card = json(`homeOnThisDayHTML('2026-12-28')`, c2);
  assert.ok(card.includes('href="#/numbers?player=' + encodeURIComponent('정진철') + '"'), 'birthday links to player archive');
  assert.ok(card.includes('href="#/numbers?player=' + encodeURIComponent('김봉수') + '"'));
});

ok('home render includes the spotlight on both mobile and desktop', () => {
  const homeBlock = html.slice(html.indexOf('function home(){'), html.indexOf('let stYear=', html.indexOf('function home(){')));
  assert.ok(homeBlock.includes("${desktopMedia.matches?'':homeSpotlightHTML()}"), 'mobile home includes spotlight');
  const desktopBlock = html.slice(html.indexOf('function desktopHomeHTML(){'), html.indexOf('function desktopOpenRecords('));
  assert.ok(desktopBlock.includes('${homeSpotlightHTML()}'), 'desktop home includes spotlight');
  assert.ok(html.includes('.home-spotlight{') && html.includes('.home-dday{') && html.includes('.home-otd{'), 'CSS for spotlight exists');
  assert.ok(html.includes('@media(min-width:1024px){\n  .home-spotlight{'), 'wide-screen grid layout for spotlight exists');
});

console.log(`test-home-dday-and-otd: ${checks} checks passed`);
