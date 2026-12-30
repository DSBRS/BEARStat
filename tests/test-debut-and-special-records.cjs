// 데뷔·첫 기록 & 특별 기록 279건 통합 — SPECIAL_RECORDS(개인 33 · 팀 4)와
// <template id="debut_records_data">(32명 · 256건 = 기존 213 + 첫 타석·첫 선발 출전·첫 사구 43건) 확인,
// #/milestones 개인/팀 렌더링, PLAYER ARCHIVE 데뷔·첫 기록(전 소속 라벨 포함)과 빈 상태 숨김,
// KBO 박스스코어 교정 3건, 첫 기록 카드 → 그 날 경기 기록 점프 링크.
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

ok('source link row is hidden in both rendered special-record lists while source/sourceLabel stay in data', () => {
  vm.runInContext("specialRecordFilter='all';specialRecordExpanded=true;", ctx);
  const personal = ctx.specialRecordsSection('personal');
  const team = ctx.specialRecordsSection('team');
  for (const [label, out] of [['personal', personal], ['team', team]]) {
    assert.equal(out.includes('↗'), false, `${label}: no source arrow`);
    assert.equal(out.includes('출처:'), false, `${label}: no plain source label`);
    assert.equal(out.includes('href="http'), false, `${label}: no external source link`);
    assert.equal(out.includes('스포츠경향 · 서울신문'), false, `${label}: sp-33 sourceLabel hidden`);
    assert.equal(out.includes('뉴시스 · 연합뉴스 · OSEN'), false, `${label}: team sourceLabel hidden`);
  }
  // Underlying evidence fields remain for traceability.
  for (const r of [...SPECIAL_RECORDS.personal, ...SPECIAL_RECORDS.team]) {
    assert.ok(S(r.sourceLabel), `${r.id} sourceLabel kept in data`);
  }
  assert.ok(SPECIAL_RECORDS.personal.some(r => S(r.source)));
  // Multi-player card sp-39 keeps 정수빈 · 조수행 inside one tight wrapper span.
  assert.match(personal, /<span class="special-record-who" style="display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0"><a class="playerlink" style="font-size:17px" href="#\/numbers\?player=정수빈">정수빈<\/a><span aria-hidden="true" style="color:var\(--sub\)">·<\/span><a class="playerlink" style="font-size:17px" href="#\/numbers\?player=조수행">조수행<\/a><\/span><span class="tag" style="font-size:11px;font-weight:700;margin-right:0;flex-shrink:0">KBO 최초<\/span>/);
  assert.equal(personal.includes('</a> · <a'), false);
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

// KBO 경기 아카이브(data/kbo_game_records-YYYY-*.json)를 연도별로 읽어 gameId 존재와 렌더용 Repo 이벤트를 만든다.
const archiveYearCache = new Map();
const archiveRowsForYear = year => {
  if (!archiveYearCache.has(year)) {
    const file = fs.readdirSync(path.join(root, 'data')).find(f => f.startsWith(`kbo_game_records-${year}-`) && f.endsWith('.json'));
    archiveYearCache.set(year, file ? JSON.parse(fs.readFileSync(path.join(root, 'data', file), 'utf8')) : []);
  }
  return archiveYearCache.get(year);
};
const archiveGame = gid => archiveRowsForYear(String(gid).slice(0, 4)).find(row => row.game_id === gid) || null;
const loadArchiveEvents = years => {
  archiveRepoEvents = years.flatMap(year => archiveRowsForYear(year).map(row => ({ ...row.body, type: 'kbo', id: 'kbo-' + row.game_id, kboGameId: row.game_id, date: row.date })));
};

ok('debut_records_data: 32 players · 256 verified records, compact fields only', () => {
  assert.equal(debut.schemaVersion, 1);
  assert.equal(debut.asOf, '2026-10-12');
  assert.equal(debut.players.length, 32);
  const records = debut.players.flatMap(p => p.records);
  assert.equal(records.length, 256);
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

ok('43 extra first records integrated: 첫 타석 15 · 첫 선발 출전 15 · 첫 사구 13 (15명), 사구 0건·2027 합류 2명 제외', () => {
  const hitters = debut.players.filter(p => p.role === 'hitter');
  const count = suffix => hitters.reduce((n, p) => n + p.records.filter(r => r.recordType === `데뷔 ${suffix}` || r.recordType === `이적 ${suffix}`).length, 0);
  assert.equal(count('첫 타석'), 15);
  assert.equal(count('첫 선발 출전'), 15);
  assert.equal(count('첫 사구'), 13);
  assert.equal(hitters.find(p => p.player === '전다민').records.some(r => r.recordType === '데뷔 첫 사구'), false);
  assert.equal(hitters.find(p => p.player === '류현준').records.some(r => r.recordType === '데뷔 첫 사구'), false);
  for (const name of ['박동원', '배정대']) {
    const p = debut.players.find(x => x.player === name);
    assert.equal(p.records.length, 1, `${name} has no 2027 Doosan first records yet`);
  }
  // 카드 순서: 데뷔전/이적 첫 경기 → 첫 타석 → 첫 선발 출전 → … → 첫 볼넷 → 첫 사구
  for (const name of ['양의지', '정수빈', '김민석', '안재석', '오명진', '박준순', '김재환', '조수행', '양석환', '이유찬', '김동준', '임종성', '박지훈']) {
    const types = debut.players.find(x => x.player === name).records.map(r => r.recordType);
    const transfer = name === '김민석' || name === '양석환';
    const prefix = transfer ? '이적' : '데뷔';
    assert.equal(types[0], transfer ? '이적 첫 경기' : '데뷔전', name);
    assert.equal(types[1], `${prefix} 첫 타석`, name);
    assert.equal(types[2], `${prefix} 첫 선발 출전`, name);
    assert.equal(types.at(-1), `${prefix} 첫 사구`, name);
  }
  for (const name of ['전다민', '류현준']) {
    const types = debut.players.find(x => x.player === name).records.map(r => r.recordType);
    assert.equal(types[1], '데뷔 첫 타석', name);
    assert.equal(types[2], '데뷔 첫 선발 출전', name);
  }
  // 새 기록 43건 + 기존 두산 기록 211건 = 254건이 KBO 아카이브의 실제 게임 ID를 갖고, 전 소속 2건만 게임 ID가 없다(클릭 불가).
  const withGame = debut.players.flatMap(p => p.records).filter(r => S(r.gameId));
  assert.equal(withGame.length, 254);
  for (const r of withGame) {
    const row = archiveGame(r.gameId);
    assert.ok(row, `archive game ${r.gameId} exists (${r.date} ${r.opponent})`);
    assert.equal(row.date, r.date, r.gameId);
    assert.equal(row.body.opp, r.opponent, r.gameId);
  }
  const without = debut.players.flatMap(p => p.records).filter(r => !S(r.gameId));
  assert.deepEqual(without.map(r => r.recordType).sort(), ['데뷔전 (전 소속 KT)', '데뷔전 (전 소속 넥센)']);
  // 새 기록 표본: 날짜·상대·점수·게임 ID
  const get = (name, type) => debut.players.find(p => p.player === name).records.find(r => r.recordType === type);
  assert.deepEqual([get('양의지', '데뷔 첫 타석').date, get('양의지', '데뷔 첫 타석').gameId], ['2007-07-22', '20070722LGOB0']);
  assert.deepEqual([get('김민석', '이적 첫 타석').date, get('김민석', '이적 첫 타석').gameId], ['2025-03-22', '20250322OBSK0']);
  assert.deepEqual([get('양석환', '이적 첫 사구').date, get('양석환', '이적 첫 사구').gameId], ['2021-05-19', '20210519OBKT0']);
});

ok('KBO 게임센터 박스스코어 교정 3건: 전다민 데뷔전 DH1 교체 출전, 박준순 대타, 정수빈 7회 파울 플라이 → 9회 3루타', () => {
  const get = (name, type) => debut.players.find(p => p.player === name).records.find(r => r.recordType === type);
  const jeonDebut = get('전다민', '데뷔전');
  assert.equal(jeonDebut.date, '2024-04-21');
  assert.equal(jeonDebut.gameId, '20240421WOOB1');
  assert.match(jeonDebut.detail, /후반 중견수 교체 출전\(선발 아님\)/);
  assert.match(jeonDebut.detail, /9회말 주승우 상대 1루수 땅볼/);
  assert.match(jeonDebut.detail, /1타수 무안타/);
  assert.match(jeonDebut.detail, /더블헤더 1차전/);
  assert.doesNotMatch(jeonDebut.detail, /선발 1번|2차전/);
  const jeonStart = get('전다민', '데뷔 첫 선발 출전');
  assert.equal(jeonStart.date, '2024-07-04');
  assert.equal(jeonStart.gameId, '20240704LTOB0');
  assert.match(jeonStart.detail, /9번 좌익수 선발/);
  assert.equal(get('전다민', '데뷔 첫 득점').gameId, '20240421WOOB2');
  assert.match(get('전다민', '데뷔 첫 득점').detail, /더블헤더 2차전 대주자 출전/);

  const parkDebut = get('박준순', '데뷔전');
  assert.equal(parkDebut.date, '2025-04-13');
  assert.equal(parkDebut.gameId, '20250413OBLG0');
  assert.match(parkDebut.detail, /대타 출전\(7번 자리·2루수\)/);
  assert.match(parkDebut.detail, /8회 백승현 상대 투수 땅볼/);
  assert.match(parkDebut.detail, /1타수 무안타/);
  assert.doesNotMatch(parkDebut.detail, /대주자/);

  const jungPA = get('정수빈', '데뷔 첫 타석');
  assert.equal(jungPA.date, '2009-04-17');
  assert.equal(jungPA.gameId, '20090417OBSS0');
  assert.match(jungPA.detail, /7회 대타\(김현수 대타\) · 3루수 파울 플라이 아웃/);
  assert.match(jungPA.detail, /9회 두 번째 타석 우익선 3루타\(차우찬·데뷔 첫 안타\)/);
  assert.match(get('정수빈', '데뷔 첫 안타').detail, /9회 두 번째 타석 · 차우찬 상대 우익선 3루타/);
});

ok('더블헤더 차전 표기 정정: 오명진(2020-06-25 DH1 데뷔전·DH2 첫 타석)과 류현준(2024-09-21 DH1 데뷔전·첫 타석)', () => {
  const get = (name, type) => debut.players.find(p => p.player === name).records.find(r => r.recordType === type);
  assert.equal(get('오명진', '데뷔전').gameId, '20200625OBSK1');
  assert.match(get('오명진', '데뷔전').detail, /더블헤더 1차전/);
  assert.equal(get('오명진', '데뷔 첫 타석').gameId, '20200625OBSK2');
  assert.match(get('오명진', '데뷔 첫 타석').detail, /더블헤더 2차전/);
  assert.equal(get('류현준', '데뷔전').gameId, '20240921OBLG1');
  assert.match(get('류현준', '데뷔전').detail, /더블헤더 1차전/);
  assert.equal(get('류현준', '데뷔 첫 타석').gameId, '20240921OBLG1');
  assert.match(get('류현준', '데뷔 첫 타석').detail, /더블헤더 1차전/);
});

// PLAYER ARCHIVE harness (same setup as test-player-archive.cjs).
let archiveRepoEvents = [];
const kvFile = fs.readdirSync(path.join(root, 'data')).find(n => /^kv-metadata-[0-9a-f]{16}\.json$/.test(n));
assert.ok(kvFile, 'archive kv-metadata shard exists');
const kv = JSON.parse(fs.readFileSync(path.join(root, 'data', kvFile), 'utf8'));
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
  Repo: { all: () => archiveRepoEvents },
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
  assert.match(page, /<h2>첫 기록<\/h2><span>5건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /data-player-debut/);
  assert.match(page, /<span class="pa-tag pa-tag-bears">두산<\/span><b>데뷔전<\/b><span class="pa-young-age">만 18세 9개월 20일<\/span>/);
  assert.match(page, /2024\.03\.23 · NC · 창원/);
  assert.equal(page.includes('두산 3-4 NC · 개막전 7회 구원 등판'), false, '상세 설명 줄은 카드에 숨김');
  assert.ok(page.includes('<div class="pa-sub pa-debut-note">개막전 7회 구원 등판</div>'), '짧은 핵심 메모 한 줄');
  for (const text of ['데뷔 첫 탈삼진', '데뷔 첫 승', '데뷔 첫 세이브', '데뷔 첫 홀드', '2024.04.28 · 한화 · 대전(한밭)', '2024.05.21 · SSG · 잠실', '2024.04.13 · LG · 잠실']) assert.ok(page.includes(text), text);
  // Special records feed the same archive (2 new, no duplicate of YOUNGEST_RECORDS).
  assert.match(page, /<h3 class="pa-subhead">역대 · 최초 · 최다 기록<\/h3>/);
  assert.ok(page.includes('고졸 신인 최다 세이브 19세이브') && page.includes('KBO 신인상 최다 득표(득표제 전환 후) 93표'));
  const specialPart = page.slice(page.indexOf('data-player-special'), page.indexOf('</ul>', page.indexOf('data-player-special')));
  assert.equal(specialPart.includes('최연소 10세이브'), false, 'YOUNGEST_RECORDS record not repeated in special list');
  // Per-record source links are hidden in PLAYER ARCHIVE special records too.
  assert.equal(specialPart.includes('↗'), false, 'no source arrow in archive special list');
  assert.equal(specialPart.includes('출처:'), false, 'no plain source label in archive special list');
  assert.equal(specialPart.includes('href="http'), false, 'no external source link in archive special list');
  assert.ok(archCtx.playerArchiveSpecialHTML(archCtx.playerArchiveSpecialRecords({ name: '김택연' })).includes('고졸 신인 최다 세이브 19세이브'));
});

ok('PLAYER ARCHIVE 양의지: 데뷔 · 첫 기록 9건 (데뷔전 2007.07.21 LG·잠실, 첫 안타 2010.03.28 KIA)', () => {
  const page = pageFor('양의지');
  assert.match(page, /<h2>첫 기록<\/h2><span>12건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /2007\.07\.21 · LG · 잠실/);
  assert.equal(page.includes('두산 1-4 LG · 포수 교체 출전(타석 없음)'), false, '상세 설명 줄은 카드에 숨김');
  assert.ok(page.includes('<div class="pa-sub pa-debut-note">포수 교체 출전</div>'), '짧은 핵심 메모 한 줄');
  assert.match(page, /2010\.03\.28 · KIA · 잠실/);
  assert.match(page, /<b>데뷔 첫 안타<\/b>/);
  assert.match(page, /<b>데뷔 첫 홈런<\/b>/);
  assert.match(page, /포수 최고령 통산 2000안타 2,000안타/);
  assert.match(page, /13시즌 연속 두 자릿수 홈런/);
});

ok('PLAYER ARCHIVE 박준순: 데뷔 · 첫 기록 12건 (데뷔전 2025.04.13 LG·잠실 — 대타 출전)', () => {
  const page = pageFor('박준순');
  assert.match(page, /<h2>첫 기록<\/h2><span>12건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /2025\.04\.13 · LG · 잠실/);
  assert.equal(page.includes('두산 9-2 LG · 대타 출전'), false, '상세 설명 줄은 카드에 숨김');
  assert.ok(page.includes('<div class="pa-sub pa-debut-note">7번 자리 대타 · 투수 땅볼</div>'), '짧은 핵심 메모 한 줄');
  const debutPart = page.slice(page.indexOf('data-player-debut'), page.indexOf('</ul>', page.indexOf('data-player-debut')));
  assert.equal(debutPart.includes('대주자'), false, '박준순 데뷔전은 대주자가 아니라 대타');
  assert.match(page, /<b>데뷔 첫 타석<\/b>/);
  assert.match(page, /<b>데뷔 첫 선발 출전<\/b>/);
  assert.match(page, /<b>데뷔 첫 안타<\/b>/);
  assert.match(page, /<b>데뷔 첫 홈런<\/b>/);
  assert.match(page, /<b>데뷔 첫 사구<\/b>/);
  // 박준순's youngest records stay in 최연소 기록 only.
  assert.match(page, /<h3 class="pa-subhead">최연소 기록/);
});

ok('이적 합류 선수(김민석 · 양석환 · 김영현)는 두산 합류 이후 기록을 "이적 첫 ..."으로 표시하고, 두산 원조 데뷔는 "데뷔전"을 유지한다', () => {
  const transfers = { '김민석': 12, '양석환': 12, '김영현': 2 };
  for (const [name, count] of Object.entries(transfers)) {
    const p = debut.players.find(x => x.player === name);
    assert.ok(p, `${name} exists`);
    assert.equal(p.records.length, count, `${name} record count`);
    assert.ok(/트레이드|보상선수|이적|영입/.test(p.notes || ''), `${name} notes mention transfer`);
    assert.ok(/프로 데뷔는/.test(p.notes || ''), `${name} notes state other-team pro debut`);
    for (const r of p.records) {
      assert.ok(r.recordType.startsWith('이적 첫 '), `${name} ${r.recordType} uses 이적 첫`);
      assert.equal(/^데뷔/.test(r.recordType), false, `${name} has no 데뷔 label`);
    }
  }
  const minseok = debut.players.find(x => x.player === '김민석');
  assert.deepEqual(minseok.records.map(r => r.recordType), ['이적 첫 경기', '이적 첫 타석', '이적 첫 선발 출전', '이적 첫 안타', '이적 첫 2루타', '이적 첫 3루타', '이적 첫 홈런', '이적 첫 타점', '이적 첫 득점', '이적 첫 도루', '이적 첫 볼넷', '이적 첫 사구']);
  // Doosan-original debuts stay untouched.
  for (const name of ['김택연', '양의지', '정수빈', '곽빈', '조수행', '김재환', '최승용', '최지강']) {
    const p = debut.players.find(x => x.player === name);
    assert.ok(p.records.some(r => r.recordType === '데뷔전'), `${name} keeps 데뷔전`);
    assert.equal(p.records.some(r => r.recordType.startsWith('이적 첫 ')), false, `${name} is not a transfer first`);
  }
  // Former-team (전 소속) KBO debuts stay 데뷔전.
  for (const name of ['박동원', '배정대']) {
    const p = debut.players.find(x => x.player === name);
    assert.ok(p.records.every(r => r.recordType.startsWith('데뷔전 (전 소속')), `${name} keeps 전 소속 데뷔전`);
  }
  // Every player is either a Doosan debut or a transfer-first list; no mixed labels.
  for (const p of debut.players) {
    const hasTransfer = p.records.some(r => r.recordType.startsWith('이적 첫 '));
    const hasDebut = p.records.some(r => /^데뷔/.test(r.recordType));
    assert.equal(hasTransfer && hasDebut, false, `${p.player} does not mix 이적 첫 and 데뷔 labels`);
  }
});

ok('PLAYER ARCHIVE 김민석: "첫 기록" 제목 아래 이적 첫 경기 · 이적 첫 타석 · 이적 첫 선발 출전 등 이적 첫 라벨로 표시', () => {
  const page = pageFor('김민석');
  assert.match(page, /<h2>첫 기록<\/h2><span>12건 · 기준 2026\.10\.12<\/span>/);
  assert.match(page, /<span class="pa-tag pa-tag-bears">두산<\/span><b>이적 첫 경기<\/b>/);
  for (const label of ['이적 첫 경기', '이적 첫 타석', '이적 첫 선발 출전', '이적 첫 안타', '이적 첫 2루타', '이적 첫 3루타', '이적 첫 홈런', '이적 첫 타점', '이적 첫 득점', '이적 첫 도루', '이적 첫 볼넷', '이적 첫 사구']) {
    assert.ok(page.includes(`<b>${label}</b>`), label);
  }
  const debutPart = page.slice(page.indexOf('data-player-debut'), page.indexOf('</ul>', page.indexOf('data-player-debut')));
  assert.equal(debutPart.includes('<b>데뷔전</b>'), false, '김민석 has no 데뷔전 label');
  assert.equal(/<b>데뷔 첫 /.test(debutPart), false, '김민석 has no 데뷔 첫 label');
  assert.match(page, /2023-04-01 잠실 두산전\(롯데/);
  // 첫 기록 rows are boxed cards (.pa-debut), not thin divider lines.
  assert.ok(page.includes('<ul class="pa-list pa-youngest pa-debut" data-player-debut>'));
  assert.ok(html.includes('.pa-list.pa-debut{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:4px 0 0;border-top:0}'));
  assert.ok(html.includes('.pa-list.pa-debut>li{display:block;margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--card);box-shadow:0 1px 2px rgba(20,20,60,.05)}'));
  assert.ok(html.includes('@media(min-width:1024px){.pa-list.pa-debut{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}}'));
  // 최연소 기록·역대·최초·최다 기록도 같은 둥근 카드 박스(.pa-list.pa-youngest)를 쓴다.
  assert.ok(html.includes('.pa-list.pa-youngest{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:4px 0 0;border-top:0}'));
  assert.ok(html.includes('.pa-list.pa-youngest>li{display:block;margin:0;padding:12px 14px;border:1px solid var(--line);border-radius:14px;background:var(--card);box-shadow:0 1px 2px rgba(20,20,60,.05)}'));
  assert.ok(html.includes('@media(min-width:1024px){.pa-list.pa-youngest{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}}'));
  assert.ok(html.indexOf('.pa-list.pa-youngest{') < html.indexOf('.pa-list.pa-debut{'), '공용 최연소 카드 박스 규칙이 첫 기록 전용 규칙보다 먼저');
  assert.ok(html.includes('<ul class="pa-list pa-youngest" data-player-youngest>'));
  assert.ok(html.includes('<ul class="pa-list pa-youngest" data-player-special>'));
});

ok('첫 기록 카드: 2줄 기본 + 필요할 때만 짧은 핵심 메모(≤22자), 긴 상세 설명은 카드에 표시하지 않는다', () => {
  const page = pageFor('김민석');
  const part = page.slice(page.indexOf('data-player-debut'), page.indexOf('</ul>', page.indexOf('data-player-debut')));
  assert.equal(part.includes('두산 5-6 SSG'), false, '긴 점수·상세 설명 숨김');
  assert.equal(part.includes('1회초 1번 좌익수 선발 첫 타석'), false, '긴 상세 설명 숨김');
  // 원본 상세는 <template id="debut_records_data">에 그대로 남아 있다.
  const raw = debut.players.find(p => p.player === '김민석').records[0];
  assert.match(raw.detail, /두산 이적 후 개막전 1번 타자 좌익수 선발 · 4타수 2안타/);
  // 2줄 구조: (팀뱃지 + 기록명 + 나이) / (날짜·상대·구장 + 경기 보기 ›), 필요할 때만 메모 한 줄.
  assert.ok(part.includes('<div class="pa-young-head"><span class="pa-tag pa-tag-bears">두산</span><b>이적 첫 선발 출전</b><span class="pa-young-age">만 20세 10개월 13일</span></div><div class="pa-sub"><span>2025.03.22 · SSG · 인천(문학)</span></div><div class="pa-sub pa-debut-note">1번 좌익수 선발</div>'));
  // 자명한 기록은 메모 없이 2줄만.
  assert.ok(part.includes('<b>이적 첫 2루타</b><span class="pa-young-age">만 20세 11개월 13일</span></div><div class="pa-sub"><span>2025.04.22 · 키움 · 고척</span></div></li>'));
  const notes = [...part.matchAll(/<div class="pa-sub pa-debut-note">([^<]*)<\/div>/g)].map(m => m[1]);
  assert.ok(notes.length > 0 && notes.length < 12, '메모는 유용한 기록에만');
  for (const note of notes) assert.ok([...note].length <= 22, `메모 22자 이하: ${note}`);
  assert.ok(notes.includes('개막전 1번 타자 좌익수 선발'));
  assert.ok(notes.includes('1회초 · 앤더슨 삼진'));
  // 템플릿 데이터의 short는 모두 22자 이하.
  for (const p of debut.players) for (const r of p.records) {
    if (r.short !== undefined) assert.ok(typeof r.short === 'string' && [...r.short].length <= 22, `${p.player} ${r.recordType} short`);
  }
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

ok('첫 기록 카드 → 그 날 경기 기록 점프: 경기 ID 있는 카드만 링크(경기 보기 ›), 전 소속은 비클릭', () => {
  loadArchiveEvents([2007, 2009, 2016, 2020, 2021, 2024, 2025]);
  const minseok = pageFor('김민석');
  assert.match(minseok, /<li class="pa-young-row pa-debut-card"><a class="pa-debut-link" href="#\/\?date=2025-03-22&amp;game=20250322OBSK0" data-debut-game="20250322OBSK0" aria-label="이적 첫 타석 2025\.03\.22 SSG 경기 기록 보기" title="이 날 경기 기록 보기">/);
  assert.ok(minseok.includes('<span class="pa-debut-go">경기 보기 ›</span>'));
  assert.equal((minseok.match(/pa-debut-card/g) || []).length, 12, '김민석 12건 모두 경기 링크');
  assert.equal((minseok.match(/href="#\/\?date=\d{4}-\d{2}-\d{2}&amp;game=\d{8}[A-Z0-9]+"/g) || []).length, 12);
  // 한 경기에 여러 기록이 있어도 각 카드가 같은 경기 링크를 쓴다 (김민석 2025-03-22 7건).
  assert.equal((minseok.match(/data-debut-game="20250322OBSK0"/g) || []).length, 7);

  // 더블헤더는 카드마다 그 경기(DH1/DH2)를 연다.
  const jeon = pageFor('전다민');
  assert.ok(jeon.includes('data-debut-game="20240421WOOB1"'));
  assert.ok(jeon.includes('data-debut-game="20240421WOOB2"'));
  assert.ok(jeon.includes('data-debut-game="20240704LTOB0"'));

  const park = pageFor('박준순');
  assert.ok(park.includes('data-debut-game="20250413OBLG0"'));

  const yang = pageFor('양의지');
  assert.ok(yang.includes('href="#/?date=2007-07-22&amp;game=20070722LGOB0"'));

  // 전 소속(박동원 넥센·배정대 KT)은 두산 아카이브에 경기가 없어 비클릭으로 렌더한다.
  for (const [name, date] of [['박동원', '2010-06-17'], ['배정대', '2015-03-29']]) {
    const entry = archCtx.playerArchiveDebutEntry({ name, role: 'hitter' });
    const out = archCtx.playerArchiveDebutHTML(entry);
    assert.ok(out.includes(date.replaceAll('-', '.')));
    assert.equal(out.includes('pa-debut-card'), false, `${name} non-clickable`);
    assert.equal(out.includes('data-debut-game'), false, `${name} no dead link`);
    assert.equal(out.includes('경기 보기'), false, `${name} no 경기 보기 affordance`);
    assert.match(out, /<li class="pa-young-row"><div class="pa-young-head">/);
  }

  // 게임 ID가 없는 기록은 아카이브 이벤트가 있어도 링크하지 않는다.
  const noGame = archCtx.playerArchiveDebutHTML({ records: [{ recordType: '데뷔전', date: '2010-06-17', opponent: 'SK', detail: 'x', team: '두산' }] });
  assert.equal(noGame.includes('pa-debut-card'), false);
  archiveRepoEvents = [];
  assert.equal(pageFor('김민석').includes('pa-debut-card'), false, 'no archive events loaded → non-clickable');
});

ok('첫 기록 카드 점프 wiring: 게임 파라미터 → openIds로 경기 카드 펼침, Back 스크롤 복원, 데이터 늦게 와도 route2에서 처리', () => {
  assert.ok(html.includes("const gameParam=S(routeParams.get('game'));"));
  assert.ok(html.includes('const focusGame=debutArchiveEvent(gameParam);'));
  assert.ok(html.includes('if(focusGame){openIds.add(focusGame.id);'));
  assert.ok(html.includes("if(debutFocusGameId){const focusGame=debutArchiveEvent(debutFocusGameId);if(focusGame){debutFocusGameId='';requestAnimationFrame(()=>scrollDebutGameEvent(focusGame.id));}}"));
  assert.ok(html.includes("history.replaceState({...(history.state||{}),bearstatScrollY:window.scrollY},'')"));
  assert.ok(html.includes('const savedScroll=(()=>{try{const y=history.state&&history.state.bearstatScrollY;'));
  assert.ok(html.includes('window.scrollTo(0,savedScroll===null?0:savedScroll);syncThemeControls();'));
  assert.ok(html.includes("const debutFocusEvent=debutFocusGameId&&r==='home'?debutArchiveEvent(debutFocusGameId):null;if(debutFocusEvent)openIds.add(debutFocusEvent.id);"));
  assert.ok(html.includes('if(debutFocusEvent){debutFocusGameId=\'\';requestAnimationFrame(()=>scrollDebutGameEvent(debutFocusEvent.id));}'));
  // 스타일: 클릭 카드 호버 리프트·cursor pointer·포커스 링
  assert.ok(html.includes('.pa-debut-card:hover{border-color:var(--acc);box-shadow:0 5px 14px rgba(20,20,60,.10);transform:translateY(-1px)}'));
  assert.ok(html.includes('.pa-debut .pa-debut-link{display:block;padding:12px 14px;border-radius:inherit;color:inherit;text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent}'));
  assert.ok(html.includes('.pa-debut-go{margin-left:auto;font-size:11px;font-weight:800;color:var(--acc);white-space:nowrap}'));
});

ok('데뷔 · 첫 기록 empty hiding: 천현재 (no debut data) and undefined roles hide the section', () => {
  const page = pageFor('천현재');
  assert.equal(page.includes('data-player-debut'), false);
  assert.equal(page.includes('<h2>첫 기록</h2>'), false);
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
