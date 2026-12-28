// 데뷔·첫 기록 & 특별 기록 279건 통합 — SPECIAL_RECORDS(개인 33 · 팀 4)와
// <template id="debut_records_data">(32명 · 213건) 확인, #/milestones 개인/팀 렌더링,
// PLAYER ARCHIVE 데뷔·첫 기록(전 소속 라벨 포함)과 빈 상태 숨김, 중복/미검증/기록 아님 제외.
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

const S = value => value == null ? '' : String(value).trim();
const esc = value => S(value).replace(/[&<>\"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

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

// ---- 1. SPECIAL_RECORDS block harness (same slice as test-milestones-personal-team) ----
const start = html.indexOf("let milestoneKind='personal';");
const end = html.indexOf('\nfunction milestonesUpcomingView(){', start);
assert.ok(start > 0 && end > start, 'special records block found');
const ctx = vm.createContext({
  S, esc, console,
  milestoneCompetition: 'regular', milestoneScope: 'career', milestoneRole: 'hitter', milestoneMetric: 'all', milestoneListMode: 'upcoming',
  doosanRegularSeasonComplete: () => false,
  milestoneCompetitionMenu: () => '',
  milestoneListTabs: () => '',
  milestonesCompletedView: () => '',
  milestonesUpcomingView: () => '',
  youngestRecordsView: () => '',
  postseasonRecordsView: () => ''
});
vm.runInContext(html.slice(start, end), ctx);
const SPECIAL_RECORDS = vm.runInContext('SPECIAL_RECORDS', ctx);
const YOUNGEST_RECORDS = vm.runInNewContext(extractDecl(html, 'const YOUNGEST_RECORDS=') + '; YOUNGEST_RECORDS');

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

// ---- 2. Counts, no duplicates, no unverified / checked_not_records ----
ok('counts: personal 33 (existing 박철순 22연승 + 32 new), team 4 (existing 2 + 2026 팀 탈삼진 + 50도루 2명)', () => {
  assert.equal(SPECIAL_RECORDS.personal.length, 33);
  assert.equal(SPECIAL_RECORDS.team.length, 4);
  assert.equal(SPECIAL_RECORDS.personal.filter(r => r.id === 'park-chulsoon-22-wins').length, 1);
  const ids = [...SPECIAL_RECORDS.personal, ...SPECIAL_RECORDS.team].map(r => r.id);
  assert.equal(new Set(ids).size, ids.length, 'unique ids');
  // No duplicate record for the same player.
  const keys = SPECIAL_RECORDS.personal.map(r => `${r.name}|${r.record}|${r.period || r.when}`);
  assert.equal(new Set(keys).size, keys.length, 'no duplicate personal records');
  const teamKeys = SPECIAL_RECORDS.team.map(r => `${r.record}|${r.period || r.when}`);
  assert.equal(new Set(teamKeys).size, teamKeys.length, 'no duplicate team records');
  // 박철순 22연승 stays single; sp-36 is not appended again.
  assert.equal(SPECIAL_RECORDS.personal.filter(r => r.name === '박철순' && r.record === 'KBO 최다 연승').length, 1);
  assert.equal(SPECIAL_RECORDS.personal.some(r => r.id === 'sp-36'), false);
  // Every entry carries the verified evidence fields.
  for (const r of [...SPECIAL_RECORDS.personal, ...SPECIAL_RECORDS.team]) {
    assert.ok(S(r.id) && S(r.record) && S(r.detail) && S(r.sourceLabel), `${r.id} evidence fields`);
    assert.ok(!/unverified/i.test(`${r.detail} ${r.note || ''}`), `${r.id} not unverified`);
  }
  for (const r of SPECIAL_RECORDS.personal) assert.ok(S(r.name), `${r.id} name`);
});

ok('checked_not_records and unverified items are excluded (e.g. 김택연 최연소 20세이브)', () => {
  const all = JSON.stringify(SPECIAL_RECORDS) + html.slice(html.indexOf('<template id="debut_records_data">'), html.indexOf('</template>', html.indexOf('<template id="debut_records_data">')));
  for (const bad of ['최연소 20세이브', '최연소 30세이브', '최연소 40세이브', '최연소 50세이브', '최연소 단일시즌 20세이브']) {
    assert.equal(all.includes(bad), false, `${bad} must not be integrated`);
  }
  assert.equal(SPECIAL_RECORDS.personal.some(r => r.name === '김택연' && r.record === '최연소 20세이브'), false);
  // sp-36 (22연승) was verified but already exists as park-chulsoon-22-wins.
  assert.equal(SPECIAL_RECORDS.personal.some(r => r.id === 'sp-36'), false);
});

ok('no record is duplicated between SPECIAL_RECORDS.personal and YOUNGEST_RECORDS', () => {
  const youngestKeys = new Set();
  for (const role of ['hitter', 'pitcher']) for (const r of YOUNGEST_RECORDS.bears[role]) {
    for (const name of r.name.split('·').map(s => s.trim())) youngestKeys.add(`${name}|${r.record}`);
  }
  for (const r of YOUNGEST_RECORDS.kbo) youngestKeys.add(`${r.name}|${r.record}`);
  for (const r of SPECIAL_RECORDS.personal) {
    for (const name of r.name.split('·').map(s => s.trim())) {
      assert.equal(youngestKeys.has(`${name}|${r.record}`), false, `${name} ${r.record} duplicated with YOUNGEST_RECORDS`);
    }
  }
  // 이병헌 최연소 좌완 20홀드(sp-30) is the one youngest-type record not already in YOUNGEST_RECORDS.
  assert.ok(SPECIAL_RECORDS.personal.some(r => r.id === 'sp-30' && r.name === '이병헌' && r.record === '최연소 좌완 20홀드'));
  assert.equal(SPECIAL_RECORDS.personal.filter(r => r.cat === 'age').length, 3);
});

ok('key verified records carry the right numbers, badges and roles', () => {
  const byId = id => SPECIAL_RECORDS.personal.find(r => r.id === id);
  const expect = (id, fields) => {
    const r = byId(id);
    assert.ok(r, `${id} exists`);
    for (const [k, v] of Object.entries(fields)) assert.equal(r[k], v, `${id}.${k}`);
  };
  expect('sp-31', { name: '김택연', record: '고졸 신인 최다 세이브', value: '19세이브', badge: 'KBO 최다', cat: 'kbo', role: 'pitcher', period: '2024.08.27' });
  expect('sp-32', { name: '김택연', record: 'KBO 신인상 최다 득표(득표제 전환 후)', value: '93표', period: '2024.11.26' });
  expect('sp-30', { name: '이병헌', record: '최연소 좌완 20홀드', badge: 'KBO 좌완 최연소', cat: 'age', role: 'pitcher' });
  expect('sp-33', { name: '양의지', record: '포수 최고령 통산 2000안타', value: '2,000안타', age: '만 38세 11개월 14일', featured: true });
  expect('sp-34', { name: '양의지', record: '포수 최고령 통산 300홈런', value: '300홈런', featured: true });
  expect('sp-35', { name: '양의지', record: '포수 타격왕 2회(유일)', badge: 'KBO 유일' });
  expect('sp-37', { name: '박철순', record: '구단 한 시즌 최다승', value: '24승', cat: 'club', role: 'pitcher' });
  expect('sp-38', { name: '아리엘 미란다', record: 'KBO 단일시즌 최다 탈삼진', value: '225탈삼진', badge: 'KBO 1위' });
  expect('sp-39', { name: '정수빈 · 조수행', record: 'KBO 최초 한 팀 50도루 2명', badge: 'KBO 최초' });
  expect('sp-40', { name: '김재환', record: '구단 한 시즌 최다 홈런', value: '44홈런' });
  expect('sp-42', { name: '조수행', record: '구단 한 시즌 최다 도루', value: '64도루' });
  expect('sp-43', { name: '호세 페르난데스', record: '구단 한 시즌 최다 안타', value: '199안타' });
  expect('sp-44', { name: '진필중', record: '구단 한 시즌 최다 세이브', value: '42세이브' });
  expect('sp-49', { name: '김재환', record: '구단 통산 최다 홈런', value: '276홈런', featured: true });
  expect('sp-50', { name: '정수빈', record: '구단 통산 최다 안타', value: '1,714안타', period: '2026.10.04', featured: true });
  expect('sp-52', { name: '정수빈', record: '구단 최초 통산 1,000득점 · 구단 통산 최다 득점', value: '1,068득점' });
  expect('sp-55', { name: '박치국', record: '구단 통산 최다 홀드', value: '87홀드', period: '2026.06.11', featured: true });
  expect('sp-56', { name: '김동주', record: '구단 통산 최다 타점', value: '1,097타점', role: 'hitter' });
  expect('sp-62', { name: '양의지', record: '13시즌 연속 두 자릿수 홈런', cat: 'kbo' });
  // Category counts used by the filter pills.
  const counts = { all: SPECIAL_RECORDS.personal.length, kbo: 0, club: 0, age: 0 };
  for (const r of SPECIAL_RECORDS.personal) counts[r.cat]++;
  assert.deepEqual(counts, { all: 33, kbo: 7, club: 23, age: 3 });
});

ok('team records keep the two existing entries and add 2026 팀 탈삼진 1,249 · KBO 최초 한 팀 50도루 2명', () => {
  const team = SPECIAL_RECORDS.team;
  assert.ok(team.some(r => r.record === '14경기 연속 팀 무실책' && r.id === 'team-14-games-errorless'));
  assert.ok(team.some(r => r.record === '잠실 홈경기 9경기 연속 매진' && r.id === 'team-jamsil-9-sellouts'));
  const strikeouts = team.find(r => r.id === 'team-2026-team-strikeouts');
  assert.ok(strikeouts);
  assert.equal(strikeouts.record, '구단 한 시즌 최다 팀 탈삼진');
  assert.equal(strikeouts.value, '1,249탈삼진');
  assert.equal(strikeouts.when, '2026시즌');
  assert.match(strikeouts.detail, /1,249탈삼진/);
  assert.match(strikeouts.detail, /구단 한 시즌 최다 2024년 1,083개/);
  assert.match(strikeouts.source, /^https:\/\/www\.koreabaseball\.com/);
  const steals = team.find(r => r.id === 'team-2024-two-50-steals');
  assert.ok(steals);
  assert.equal(steals.record, 'KBO 최초 한 팀 50도루 2명');
  assert.equal(steals.badge, 'KBO 최초');
  assert.equal(steals.period, '2024.09.23');
  assert.match(steals.detail, /정수빈\(52도루\)·조수행\(64도루\)/);
});

// ---- 3. #/milestones 개인/팀 rendering + filter/expand ----
ok('personal section: collapsed preview keeps 박철순 22연승 + featured highlights, with filter pills and expand toggle', () => {
  vm.runInContext("specialRecordFilter='all';specialRecordExpanded=false;", ctx);
  const out = ctx.specialRecordsSection('personal');
  assert.match(out, /data-special-records="personal"/);
  assert.match(out, /<h2>역대 · 최초 · 최다 개인 기록<\/h2>/);
  assert.match(out, /data-special-record="park-chulsoon-22-wins"/);
  assert.match(out, /<b>22연승<\/b>/);
  assert.match(out, /data-special-filter|data-specialfilter="all"/);
  for (const key of ['all', 'kbo', 'club', 'age']) assert.match(out, new RegExp(`data-specialfilter="${key}"`));
  assert.match(out, /전체 <span class="special-filter-count">33<\/span>/);
  assert.match(out, /KBO 최초·최다 <span class="special-filter-count">7<\/span>/);
  assert.match(out, /구단 최다·연속 <span class="special-filter-count">23<\/span>/);
  assert.match(out, /최연소·최고령 <span class="special-filter-count">3<\/span>/);
  assert.match(out, /data-specialtoggle aria-expanded="false">전체 33건 보기/);
  assert.match(out, /대표 기록 6건 먼저 보기 · 27건 더 있어요/);
  const shown = (out.match(/data-special-record=/g) || []).length;
  assert.equal(shown, 6);
  // Preview includes the featured highlights.
  assert.match(out, /포수 최고령 통산 2000안타/);
  assert.match(out, /포수 최고령 통산 300홈런/);
  assert.match(out, /KBO 단일시즌 최다 탈삼진/);
  assert.match(out, /KBO 최초 한 팀 50도루 2명/);
  assert.match(out, /구단 통산 최다 홈런/);
  assert.doesNotMatch(out, /구단 통산 최다 홀드/);
  assert.doesNotMatch(out, /undefined/);
});

ok('personal section: filter pills (KBO 최초·최다 / 구단 최다·연속 / 최연소·최고령) and 전체 펼치기', () => {
  vm.runInContext("specialRecordFilter='club';specialRecordExpanded=false;", ctx);
  const club = ctx.specialRecordsSection('personal');
  assert.match(club, /data-specialfilter="club"[^>]*class="chip on"|class="chip on" data-specialfilter="club"/);
  assert.match(club, /구단 통산 최다 안타/);
  assert.match(club, /1,714안타/);
  assert.match(club, /구단 통산 최다 홀드/);
  assert.match(club, /87홀드/);
  assert.match(club, /구단 한 시즌 최다승/);
  assert.equal((club.match(/data-special-record=/g) || []).length, 23);
  assert.doesNotMatch(club, /KBO 최다 연승/, '박철순 22연승 is in the KBO group');

  vm.runInContext("specialRecordFilter='kbo'", ctx);
  const kbo = ctx.specialRecordsSection('personal');
  assert.match(kbo, /KBO 최다 연승/);
  assert.match(kbo, /고졸 신인 최다 세이브/);
  assert.match(kbo, /KBO 신인상 최다 득표/);
  assert.equal((kbo.match(/data-special-record=/g) || []).length, 7);

  vm.runInContext("specialRecordFilter='age'", ctx);
  const age = ctx.specialRecordsSection('personal');
  assert.match(age, /최연소 좌완 20홀드/);
  assert.match(age, /포수 최고령 통산 2000안타/);
  assert.match(age, /포수 최고령 통산 300홈런/);
  assert.equal((age.match(/data-special-record=/g) || []).length, 3);

  vm.runInContext("specialRecordFilter='all';specialRecordExpanded=true;", ctx);
  const all = ctx.specialRecordsSection('personal');
  assert.equal((all.match(/data-special-record=/g) || []).length, 33);
  assert.match(all, /data-specialtoggle aria-expanded="true">접기/);
  assert.match(all, /구단 통산 최다 홀드/);
  assert.match(all, /박치국/);
  assert.doesNotMatch(all, /undefined/);
  vm.runInContext("specialRecordFilter='all';specialRecordExpanded=false;", ctx);
});

ok('team section renders 14경기 연속 팀 무실책 · 잠실 9경기 연속 매진 · 2026 팀 탈삼진 1,249 · 한 팀 50도루 2명', () => {
  const out = ctx.specialRecordsSection('team');
  assert.match(out, /data-special-records="team"/);
  assert.match(out, /<h2>OB · 두산 팀 최초 · 최다 · 연속 기록<\/h2>/);
  for (const text of ['14경기 연속 팀 무실책', '잠실 홈경기 9경기 연속 매진', '구단 한 시즌 최다 팀 탈삼진', '1,249탈삼진', 'KBO 최초 한 팀 50도루 2명', '2024.09.23']) {
    assert.ok(out.includes(text), text);
  }
  assert.equal((out.match(/data-special-record=/g) || []).length, 4);
  assert.doesNotMatch(out, /undefined/);
  assert.doesNotMatch(out, /href="#\/numbers/);
  // Wiring for the filter chips + expand toggle.
  assert.ok(html.includes('[data-specialfilter],[data-specialtoggle]'));
  assert.ok(html.includes("else if(t.dataset.specialfilter){if(['all','kbo','club','age'].includes(t.dataset.specialfilter)){specialRecordFilter=t.dataset.specialfilter;specialRecordExpanded=false;keep()}}"));
  assert.ok(html.includes('else if(t.dataset.specialtoggle!==undefined){specialRecordExpanded=!specialRecordExpanded;keep()}'));
});

// ---- 4. debut_records_data template + PLAYER ARCHIVE ----
const readTemplate = id => JSON.parse(html.match(new RegExp(`<template id="${id}">([\\s\\S]*?)<\\/template>`))[1]);
const jersey = readTemplate('jersey_number_data');
const catalog = readTemplate('career_catalog_data');
const milestones = readTemplate('doosan_milestones_data');
const debut = readTemplate('debut_records_data');

ok('debut_records_data: 32 players · 213 verified records, compact fields only', () => {
  assert.equal(debut.schemaVersion, 1);
  assert.equal(debut.asOf, '2026-10-12');
  assert.equal(debut.players.length, 32);
  const records = debut.players.flatMap(p => p.records);
  assert.equal(records.length, 213);
  for (const p of debut.players) {
    assert.ok(S(p.player) && ['hitter', 'pitcher'].includes(p.role), p.player);
    for (const r of p.records) {
      assert.ok(S(r.recordType) && S(r.date) && S(r.detail), `${p.player} ${r.recordType}`);
      assert.equal('verification' in r, false, 'only verified records embedded');
      assert.equal(/unverified/i.test(JSON.stringify(r)), false);
    }
  }
  const taekyeon = debut.players.find(p => p.player === '김택연');
  assert.equal(taekyeon.records.length, 5);
  assert.deepEqual(taekyeon.records.map(r => r.recordType), ['데뷔전', '데뷔 첫 탈삼진', '데뷔 첫 승', '데뷔 첫 세이브', '데뷔 첫 홀드']);
  const dongwon = debut.players.find(p => p.player === '박동원');
  assert.equal(dongwon.records.length, 1);
  assert.equal(dongwon.records[0].team, '넥센(전 소속)');
  assert.equal(dongwon.records[0].date, '2010-06-17');
  const jungdae = debut.players.find(p => p.player === '배정대');
  assert.equal(jungdae.records[0].team, 'KT(전 소속)');
});

// PLAYER ARCHIVE harness (same setup as test-player-archive.cjs).
const kv = JSON.parse(fs.readFileSync(path.join(root, 'data', 'kv-metadata-389dff228c35a7e1.json'), 'utf8'));
const managedAwards = kv.find(row => row.key === 'bearstat_awards_v1').body;
const archCtx = vm.createContext({ console });
for (const name of ['BEARS_HARU_BIRTHDAYS', 'BEAR_AWARD_CATEGORIES', 'MILESTONE_METRICS', 'CAREER_STEPS', 'SEASON_STREAK_METRICS', 'BEARS_COMPLETED_SEASON_GAMES', 'BEAR_BUILTIN_AWARDS', 'BEARS_ALUMNI_HISTORY']) {
  const decl = extractDecl(html, `const ${name}=`);
  vm.runInContext(`globalThis.${name}=${decl.slice(`const ${name}=`.length)};`, archCtx);
}
const youngestDecl = extractDecl(html, 'const YOUNGEST_RECORDS=');
vm.runInContext(`globalThis.YOUNGEST_RECORDS=${youngestDecl.slice('const YOUNGEST_RECORDS='.length)};`, archCtx);
const specialDecl = extractDecl(html, 'const SPECIAL_RECORDS=');
vm.runInContext(`globalThis.SPECIAL_RECORDS=${specialDecl.slice('const SPECIAL_RECORDS='.length)};`, archCtx);
Object.assign(archCtx, {
  jerseyData: () => jersey,
  jerseySeason: String(jersey.maxYear), jerseyRange: 'all', jerseyQuery: '', jerseyOpen: null, jerseyPlayerOpen: '',
  addedCareerPlayers: [], careerCatalog: () => catalog,
  S: x => String(x ?? ''), esc,
  jerseySVG: (number, name) => `<svg class="jersey-icon" data-jersey-number="${number}" data-jersey-name="${name}"></svg>`,
  BEAR_MANAGED_AWARDS: managedAwards,
  Repo: { all: () => [] },
  orderedStreakGames: () => [],
  completedGameValues: () => ({}),
  bearsArchivePlayerIsCurrent: () => false,
  TODAY: new Date('2026-12-28T15:59:40+09:00'),
  document: { getElementById: id => (id === 'doosan_milestones_data' ? { content: { textContent: JSON.stringify(milestones) } } : id === 'debut_records_data' ? { content: { textContent: JSON.stringify(debut) } } : null) }
});
vm.runInContext(extractDecl(html, 'function completedHistoryStats'), archCtx);
vm.runInContext(extractDecl(html, 'function milestoneDisplay'), archCtx);
vm.runInContext(extractDecl(html, 'function playerAwardRole'), archCtx);
const scriptStart = html.indexOf('function jerseyAssignments(');
const scriptEnd = html.indexOf('function jerseyModalHTML(');
assert.ok(scriptStart > 0 && scriptEnd > scriptStart, 'jersey script block found');
vm.runInContext(html.slice(scriptStart, scriptEnd), archCtx);
const pageFor = key => {
  vm.runInContext(`jerseyPlayerOpen=${JSON.stringify(key)}`, archCtx);
  return archCtx.jerseyPlayerView();
};

ok('PLAYER ARCHIVE 김택연: 데뷔 · 첫 기록 5건 (데뷔전 2024.03.23 NC·창원, 첫 승·세이브·홀드)', () => {
  const page = pageFor('김택연');
  assert.match(page, /<h2>데뷔 · 첫 기록<\/h2><span>5건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /data-player-debut/);
  assert.match(page, /<span class="pa-tag pa-tag-bears">두산<\/span><b>데뷔전<\/b><span class="pa-young-age">만 18세 9개월 20일<\/span>/);
  assert.match(page, /2024\.03\.23 · NC · 창원/);
  assert.match(page, /두산 3-4 NC · 개막전 7회 구원 등판/);
  for (const text of ['데뷔 첫 탈삼진', '데뷔 첫 승', '데뷔 첫 세이브', '데뷔 첫 홀드', '2024.04.28 · 한화 · 대전(한밭)', '2024.05.21 · SSG · 잠실', '2024.04.13 · LG · 잠실']) assert.ok(page.includes(text), text);
  // Special records feed the same archive (2 new, no duplicate of YOUNGEST_RECORDS).
  assert.match(page, /<h3 class="pa-subhead">역대 · 최초 · 최다 기록<\/h3>/);
  assert.ok(page.includes('고졸 신인 최다 세이브 19세이브') && page.includes('KBO 신인상 최다 득표(득표제 전환 후) 93표'));
  const specialPart = page.slice(page.indexOf('data-player-special'), page.indexOf('</ul>', page.indexOf('data-player-special')));
  assert.equal(specialPart.includes('최연소 10세이브'), false, 'YOUNGEST_RECORDS record not repeated in special list');
});

ok('PLAYER ARCHIVE 양의지: 데뷔 · 첫 기록 9건 (데뷔전 2007.07.21 LG·잠실, 첫 안타 2010.03.28 KIA)', () => {
  const page = pageFor('양의지');
  assert.match(page, /<h2>데뷔 · 첫 기록<\/h2><span>9건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /2007\.07\.21 · LG · 잠실/);
  assert.match(page, /두산 1-4 LG · 포수 교체 출전\(타석 없음\)/);
  assert.match(page, /2010\.03\.28 · KIA · 잠실/);
  assert.match(page, /<b>데뷔 첫 안타<\/b>/);
  assert.match(page, /<b>데뷔 첫 홈런<\/b>/);
  assert.match(page, /포수 최고령 통산 2000안타 2,000안타/);
  assert.match(page, /13시즌 연속 두 자릿수 홈런/);
});

ok('PLAYER ARCHIVE 박준순: 데뷔 · 첫 기록 9건 (데뷔전 2025.04.13 LG·잠실)', () => {
  const page = pageFor('박준순');
  assert.match(page, /<h2>데뷔 · 첫 기록<\/h2><span>9건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /2025\.04\.13 · LG · 잠실/);
  assert.match(page, /두산 9-2 LG · 대주자로 출전/);
  assert.match(page, /<b>데뷔 첫 안타<\/b>/);
  assert.match(page, /<b>데뷔 첫 홈런<\/b>/);
  // 박준순's youngest records stay in 최연소 기록 only.
  assert.match(page, /<h3 class="pa-subhead">최연소 기록/);
});

ok('박동원 · 배정대: 전 소속 라벨과 전 소속 데뷔전, 두산 소속 데뷔 기록 없음 안내', () => {
  const entry = archCtx.playerArchiveDebutEntry({ name: '박동원', role: 'hitter' });
  assert.ok(entry, '박동원 debut entry found');
  const htmlOut = archCtx.playerArchiveDebutHTML(entry);
  assert.match(htmlOut, /<span class="pa-tag">전 소속 · 넥센<\/span>/);
  assert.match(htmlOut, /<b>데뷔전 \(전 소속 넥센\)<\/b>/);
  assert.match(htmlOut, /2010\.06\.17 · SK · 목동/);
  assert.doesNotMatch(htmlOut, /pa-tag-bears/, '전 소속 record has no 두산 team tag');
  assert.match(entry.notes, /2027/);

  const bae = archCtx.playerArchiveDebutEntry({ name: '배정대', role: 'hitter' });
  assert.ok(bae);
  const baeHtml = archCtx.playerArchiveDebutHTML(bae);
  assert.match(baeHtml, /<span class="pa-tag">전 소속 · KT<\/span>/);
  assert.match(baeHtml, /2015\.03\.29 · 롯데 · 사직\(부산\)/);
  assert.match(baeHtml, /데뷔전 \(전 소속 KT\)/);
});

ok('데뷔 · 첫 기록 empty hiding: 천현재 (no debut data) and undefined roles hide the section', () => {
  const page = pageFor('천현재');
  assert.equal(page.includes('data-player-debut'), false);
  assert.equal(page.includes('<h2>데뷔 · 첫 기록</h2>'), false);
  assert.equal(archCtx.playerArchiveDebutEntry({ name: '천현재', role: 'hitter' }), null);
  assert.equal(archCtx.playerArchiveDebutHTML(null), '');
  assert.equal(archCtx.playerArchiveDebutEntry({ name: '김동주', role: 'pitcher' }), null, 'no homonym leak');
  assert.equal(archCtx.playerArchiveDebutEntry({ name: '없는선수', role: 'hitter' }), null);
});

ok('repository conventions', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n<!DOCTYPE html>'));
  assert.ok(!html.includes('\r'));
  const debutIdx = html.indexOf('<template id="debut_records_data">');
  const closeIdx = html.indexOf('</template>', debutIdx);
  assert.ok(closeIdx > debutIdx + 1000, 'debut template closed correctly');
});

console.log(`debut · first records + special records integration: ${checks} checks passed`);
