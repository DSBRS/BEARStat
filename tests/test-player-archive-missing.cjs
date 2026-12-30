// PLAYER ARCHIVE 누락 선수 등록 검증:
// 개명 선수 현재 이름 전환(+개명 전 이름), 등번호 누락 보완(김환조·이규환),
// 등번호 미정 선수(2027 FA·트레이드·2차 드래프트·신인/육성 입단) 아카이브 등록, 동명이인 분리.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const readTemplate = id => JSON.parse(html.match(new RegExp(`<template id="${id}">([\\s\\S]*?)<\\/template>`))[1]);
const jersey = readTemplate('jersey_number_data');
const catalog = readTemplate('career_catalog_data');
const milestones = readTemplate('doosan_milestones_data');
const debut = readTemplate('debut_records_data');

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

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const ctx = vm.createContext({ console });
for (const name of ['BEARS_HARU_BIRTHDAYS', 'BEAR_AWARD_CATEGORIES', 'MILESTONE_METRICS', 'CAREER_STEPS', 'SEASON_STREAK_METRICS', 'BEARS_COMPLETED_SEASON_GAMES', 'BEAR_BUILTIN_AWARDS', 'BEARS_ALUMNI_HISTORY']) {
  const decl = extractDecl(html, `const ${name}=`);
  vm.runInContext(`globalThis.${name}=${decl.slice(`const ${name}=`.length)};`, ctx);
}
for (const name of ['YOUNGEST_RECORDS', 'SPECIAL_RECORDS']) {
  const decl = extractDecl(html, `const ${name}=`);
  vm.runInContext(`globalThis.${name}=${decl.slice(`const ${name}=`.length)};`, ctx);
}
Object.assign(ctx, {
  jerseyData: () => jersey,
  jerseySeason: String(jersey.maxYear), jerseyRange: 'all', jerseyQuery: '', jerseyOpen: null, jerseyPlayerOpen: '',
  addedCareerPlayers: [], careerCatalog: () => catalog,
  S: x => String(x ?? ''), esc,
  jerseySVG: (number, name) => `<svg class="jersey-icon" data-jersey-number="${number}" data-jersey-name="${name}"></svg>`,
  BEAR_MANAGED_AWARDS: [],
  Repo: { all: () => [] },
  orderedStreakGames: () => [],
  completedGameValues: () => ({}),
  bearsArchivePlayerIsCurrent: () => false,
  TODAY: new Date('2026-12-30T12:00:00+09:00'),
  document: { getElementById: id => (id === 'doosan_milestones_data' ? { content: { textContent: JSON.stringify(milestones) } } : id === 'debut_records_data' ? { content: { textContent: JSON.stringify(debut) } } : id === 'jersey_number_data' ? { content: { textContent: JSON.stringify(jersey) } } : id === 'career_catalog_data' ? { content: { textContent: JSON.stringify(catalog) } } : null) }
});
vm.runInContext(extractDecl(html, 'function completedHistoryStats'), ctx);
vm.runInContext(extractDecl(html, 'function milestoneDisplay'), ctx);
vm.runInContext(extractDecl(html, 'function playerAwardRole'), ctx);
const scriptStart = html.indexOf('function jerseyAssignments(');
const scriptEnd = html.indexOf('function jerseyModalHTML(');
assert.ok(scriptStart > 0 && scriptEnd > scriptStart, 'jersey script block found');
vm.runInContext(html.slice(scriptStart, scriptEnd), ctx);

const search = q => { ctx.jerseySeason = String(jersey.maxYear); ctx.jerseyRange = 'all'; ctx.jerseyQuery = q; return ctx.jerseySearchPlayers(); };
const pageFor = key => { vm.runInContext(`jerseyPlayerOpen=${JSON.stringify(key)}`, ctx); return ctx.jerseyPlayerView(); };

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

ok('기존 1,630개 기간 + 신규 등번호 2건 + 등번호 미정 22명 = 1,654건', () => {
  const pending = jersey.records.filter(r => r.pending);
  assert.equal(pending.length, 22, '등번호 미정 22명');
  assert.equal(jersey.records.length, 1654);
  assert.ok(pending.every(r => r.number === '' && r.period.endsWith('~')));
  assert.equal(jersey.excluded.length, 0, '김환조 모순 기록은 바로잡아 등록');
});

ok('개명 선수 6명: 현재 이름으로 등번호 이력이 보이고 개명 전 이름도 검색·표시된다', () => {
  const renamed = { '김태영': ['김상현', 4], '변시원': ['변진수', 3], '채원후': ['채지선', 5], '전루건': ['전창민', 3], '이태오': ['이동원', 4], '김건국': ['김용성', 1] };
  for (const [now, [old, count]] of Object.entries(renamed)) {
    assert.equal(jersey.records.filter(r => r.name === now).length, count, `${now} 기간`);
    assert.equal(jersey.records.some(r => r.name === old), false, `${old} 옛 이름 기록 없음`);
    assert.deepEqual([].concat(jersey.formerNames[now]), [old], `${now} 개명 전 이름`);
    const cur = search(now), prev = search(old);
    assert.equal(cur.total, 1, `${now} 검색`);
    assert.equal(prev.total, 1, `${old} 검색`);
    assert.equal(cur.players[0].key, now);
    assert.equal(prev.players[0].key, now, `${old} 검색도 ${now}로 이동`);
    const page = pageFor(now);
    assert.ok(page.includes(`<h1>${now}</h1>`));
    assert.ok(page.includes('개명 전 이름') && page.includes(`<span class="pa-value">${old}</span>`), `${now} 개명 전 이름 표시`);
  }
  assert.ok(pageFor('김태영').includes('4개 번호 · 2001–2013'));
  assert.ok(pageFor('채원후').includes('4개 번호 · 2015–2021'));
  assert.ok(pageFor('전루건').includes('3개 번호 · 2019–2022'));
  assert.ok(pageFor('이태오').includes('4개 번호 · 2012–2021'));
});

ok('김환조(38, 1997~1998) · 이규환(34, 2012) 누락 등번호 보완', () => {
  assert.ok(pageFor('김환조').includes('1개 번호 · 1997–1998'));
  assert.ok(pageFor('김환조').includes('1974.02.10'));
  assert.ok(pageFor('이규환').includes('1개 번호 · 2012'));
  assert.equal(jersey.records.some(r => r.number === '38' && r.name === '김환조'), true);
  assert.equal(jersey.records.some(r => r.number === '34' && r.name === '이규환'), true);
});

ok('등번호 미정 등록: 박동원·배정대·이상혁 + 2027 신인 11명·육성 8명', () => {
  const names = jersey.records.filter(r => r.pending).map(r => r.name);
  for (const n of ['박동원', '배정대', '이상혁', '김지우', '설재민', '정현우', '이석영', '조한결', '김도윤', '박준서', '김동환', '이민준', '김준우', '이승민', '김도균', '김윤석', '이병현', '이승재', '장현빈', '정원진', '정진우', '홍은성']) {
    assert.ok(names.includes(n), `${n} 등록`);
  }
  assert.equal(names.filter(n => ['김지우', '설재민', '정현우', '이석영', '조한결', '김도윤', '박준서', '김동환', '이민준', '김준우', '이승민'].includes(n)).length, 11, '2027 신인 11명');
  assert.equal(names.filter(n => ['김도균', '김윤석', '이병현', '이승재', '장현빈', '정원진', '정진우', '홍은성'].includes(n)).length, 8, '2027 육성 8명');
  const park = search('박동원');
  assert.equal(park.total, 1);
  assert.ok(park.players[0].rows.some(r => r.pending));
  const page = pageFor('박동원');
  assert.ok(page.includes('등번호 미정 · 2027~'));
  assert.ok(page.includes('1990.04.07'));
  assert.ok(page.includes('data-player-pending') && page.includes('아직 등번호가 정해지지 않았어요'));
  assert.ok(page.includes('2027 FA 영입'));
  assert.ok(page.includes('data-player-archive-records="박동원"'), '개인기록 보기 링크');
  assert.equal(page.includes('data-player-pending-note'), false);
  assert.ok(pageFor('배정대').includes('2027 KT 트레이드'));
  assert.ok(pageFor('이상혁|hitter|52704').includes('등번호 미정 · 2026~'));
  assert.ok(pageFor('이상혁|hitter|52704').includes('2001.09.14'), '이상혁 생년월일');
  assert.ok(pageFor('김지우').includes('2027 신인 드래프트 1라운드'));
  assert.ok(pageFor('김지우').includes('01.07<small>출생연도 미확인</small>'));
});

ok('동명이인 2027 신인(김도윤·김도균·이승민)은 기존 선수와 합쳐지지 않는다', () => {
  const doyun = search('김도윤');
  assert.equal(doyun.total, 2, '김도윤 2명');
  const keys = Array.from(doyun.players, p => p.key).sort();
  assert.deepEqual(keys, ['김도윤', '김도윤|pitcher|rookie2027'].sort());
  assert.ok(pageFor('김도윤').includes('4개 번호 · 2021–2025') && pageFor('김도윤').includes('2002.06.28'));
  assert.equal(pageFor('김도윤').includes('등번호 미정'), false, '기존 김도윤 페이지에 2027 신인이 섞이지 않음');
  const rookie = pageFor('김도윤|pitcher|rookie2027');
  assert.ok(rookie.includes('등번호 미정 · 2027~') && rookie.includes('07.28') && rookie.includes('2027 신인 드래프트 6라운드'));
  assert.equal(rookie.includes('개인기록 보기'), false, '2027 신인은 기존 김도윤 개인기록과 연결되지 않음');
  assert.equal(search('김도균').total, 2);
  assert.equal(search('이승민').total, 2);
  assert.ok(pageFor('이승민').includes('3개 번호 · 2018–2020'));
});

ok('등번호 미정 선수는 시즌 등번호판·번호 이력에 끼어들지 않는다', () => {
  ctx.jerseyQuery = ''; ctx.jerseySeason = String(jersey.maxYear); ctx.jerseyRange = 'all';
  assert.equal(ctx.jerseyResultCountLabel(), '118개 번호 · 122명');
  assert.equal(ctx.jerseyHistory('').length, 0);
  const docs = ctx.jerseySourcesHTML();
  assert.ok(docs.includes('1,632개 기간'), '등번호 사용 이력 1,632건');
  assert.ok(docs.includes('등번호가 아직 정해지지 않은 선수 22명'));
  assert.equal(docs.includes('날짜가 모순되는 기록'), false, '제외 기록 0건 문구 없음');
});

console.log(`PLAYER ARCHIVE 누락 선수 등록: ${checks} checks passed`);
