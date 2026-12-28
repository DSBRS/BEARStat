// 등번호 탭 선수 이름 검색 → 시즌과 무관하게 그 선수의 실제 등번호 카드 표시,
// 선수 아카이브(#/numbers?player=…) 링크, 숫자 검색·빈 검색 시 기존 시즌 보기 유지.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const readTemplate = id => JSON.parse(html.match(new RegExp(`<template id="${id}">([\\s\\S]*?)<\\/template>`))[1]);
const jersey = readTemplate('jersey_number_data');
const catalog = readTemplate('career_catalog_data');

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const ctx = vm.createContext({
  jerseyData: () => jersey,
  jerseySeason: String(jersey.maxYear), jerseyRange: 'all', jerseyQuery: '', jerseyOpen: null, jerseyPlayerOpen: '',
  addedCareerPlayers: [],
  careerCatalog: () => catalog,
  S: x => String(x ?? ''),
  esc,
  jerseySVG: (number, name) => `<svg class="jersey-icon" data-jersey-number="${number}" data-jersey-name="${name}"></svg>`
});
const start = html.indexOf('function jerseyAssignments(');
const end = html.indexOf('function refreshJerseyGrid(');
assert.ok(start > 0 && end > start, 'jersey script block found');
vm.runInContext(html.slice(start, end), ctx);

const setQuery = (season, query) => { ctx.jerseySeason = season; ctx.jerseyRange = 'all'; ctx.jerseyQuery = query; };
const resultsFor = (season, query) => { setQuery(season, query); return ctx.jerseyResultsHTML(); };
const viewFor = (season, query) => { setQuery(season, query); return ctx.jerseyView(); };
const cardCount = markup => (markup.match(/class="jersey-player-card"/g) || []).length;
const articleBlocks = markup => markup.split('<article class="jersey-search-player"').slice(1);

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

// 1. 핵심: 2026년을 선택한 채 '유희관'을 검색하면 2026년 현재 주인(최승용 28·이병헌 29)이 아니라
//    유희관 본인의 실제 등번호(29·28) 카드가 나온다.
ok('2026년 시즌 + 유희관 검색 → 유희관 본인 등번호 29·28 카드만 표시(최승용·이병헌 숨김)', () => {
  const r = resultsFor('2026', '유희관');
  assert.ok(r.includes('<h2>검색된 선수 등번호</h2>'), 'dedicated heading');
  assert.ok(r.includes('>2개 번호</span>'), 'count label');
  assert.equal(r.includes('2026년 등번호 배정'), false, 'season heading is replaced during player search');
  assert.equal(r.includes('최승용'), false, '2026 owner 최승용 not shown');
  assert.equal(r.includes('이병헌'), false, '2026 owner 이병헌 not shown');
  assert.equal(cardCount(r), 2, 'two own jersey cards');
  assert.ok(r.includes('data-player-search-key="유희관"'));
  assert.ok(r.includes('data-jersey-open="29"') && r.includes('data-jersey-open="28"'));
  assert.ok(r.includes('data-jersey-number="29" data-jersey-name="유희관"'), 'jersey SVG No.29 유희관');
  assert.ok(r.includes('data-jersey-number="28" data-jersey-name="유희관"'), 'jersey SVG No.28 유희관');
  assert.ok(r.includes('<b>No. 29</b><span>2009 · 2013–2021</span>'), 'No.29 period');
  assert.ok(r.includes('<b>No. 28</b><span>2010</span>'), 'No.28 period');
  assert.ok(r.includes('href="#/numbers?player=유희관"'), 'archive link');
  assert.ok(r.includes('선수 아카이브 보기'), 'archive button label');
  assert.ok(r.includes('2개 번호 · 2009–2021'), 'player summary range');
  // 입력 즉시 갱신되는 뷰 전체(jerseyView)에서도 같고 검색창·시즌 선택은 그대로 남는다.
  const page = viewFor('2026', '유희관');
  assert.ok(page.includes('<div id="jersey-results">'));
  assert.ok(page.includes('value="유희관"'));
  assert.ok(page.includes('aria-controls="jersey-results"'));
  assert.ok(page.includes('id="jersey-season"'));
  assert.equal(page.includes('최승용'), false);
  assert.equal(page.includes('이병헌'), false);
});

// 2. 현재 선수 양의지 → 25·32 두 번호와 기간, 아카이브 링크
ok('양의지 검색 → No.25·No.32 카드 + #/numbers?player=양의지 링크', () => {
  const r = resultsFor('2026', '양의지');
  assert.ok(r.includes('검색된 선수 등번호'));
  assert.equal(cardCount(r), 2);
  assert.ok(r.includes('data-jersey-number="25" data-jersey-name="양의지"'));
  assert.ok(r.includes('data-jersey-number="32" data-jersey-name="양의지"'));
  assert.ok(r.includes('<b>No. 25</b><span>2010–2018 · 2023–현재</span>'));
  assert.ok(r.includes('<b>No. 32</b><span>2006–2007</span>'));
  assert.ok(r.includes('href="#/numbers?player=양의지"'));
  assert.equal(r.includes('2026년 등번호 배정'), false);
  assert.equal(r.includes('2026 시즌'), false, 'season owner captions not shown');
});

// 3. 다른 시즌을 골라도 검색은 아카이브 전체 기준(2015년 선택 + 유희관 → 그대로 29·28)
ok('시즌 선택과 무관하게 전체 아카이브에서 선수를 찾는다(2015년 + 유희관)', () => {
  const r = resultsFor('2015', '유희관');
  assert.ok(r.includes('data-player-search-key="유희관"'));
  assert.equal(cardCount(r), 2);
  assert.ok(r.includes('<b>No. 29</b><span>2009 · 2013–2021</span>'));
  assert.ok(r.includes('<b>No. 28</b><span>2010</span>'));
  assert.equal(r.includes('2015년 등번호 배정'), false);
});

// 4. 현재 선수 김민석 → 2025–현재 No.2 카드
ok('김민석 검색 → No.2 · 2025–현재 카드 1장', () => {
  const r = resultsFor('2026', '김민석');
  assert.equal(cardCount(r), 1);
  assert.ok(r.includes('data-jersey-number="2" data-jersey-name="김민석"'));
  assert.ok(r.includes('<b>No. 2</b><span>2025–현재</span>'));
  assert.ok(r.includes('href="#/numbers?player=김민석"'));
  assert.equal(r.includes('최승용'), false);
});

// 5. 숫자 검색은 기존 시즌 보기 그대로: 29 → 2026 시즌 이병헌 카드
ok('숫자 29 검색 → 2026년 시즌 배정 보기로 29번 이병헌 카드', () => {
  const r = resultsFor('2026', '29');
  assert.ok(r.includes('<h2>2026년 등번호 배정</h2>'));
  assert.equal(r.includes('검색된 선수 등번호'), false);
  assert.equal(r.includes('유희관'), false);
  assert.equal(r.includes('class="jersey-player-card"'), false);
  assert.ok(r.includes('data-jersey-open="29"'));
  assert.ok(r.includes('data-jersey-number="29" data-jersey-name="이병헌"'));
  assert.ok(r.includes('<span>2026 시즌</span>'));
});

// 6. 숫자 검색 54 → 영구결번 카드 그대로
ok('숫자 54 검색 → 영구결번 김영신 카드 그대로', () => {
  const r = resultsFor('2026', '54');
  assert.ok(r.includes('2026년 등번호 배정'));
  assert.ok(r.includes('data-jersey-open="54"'));
  assert.ok(r.includes('is-retired'));
  assert.ok(r.includes('data-jersey-name="김영신"'));
  assert.ok(r.includes('<span>영구결번</span>'));
});

// 7. 빈 검색 → 기존 시즌 보기와 완전히 동일
ok('빈 검색 → 기존 시즌 보기 마크업 그대로', () => {
  const r = resultsFor('2026', '');
  assert.ok(r.includes('<h2>2026년 등번호 배정</h2>'));
  assert.equal(r.includes('검색된 선수 등번호'), false);
  assert.ok(r.includes(`<div class="jersey-grid" id="jersey-grid">${ctx.jerseyGridHTML()}</div>`), 'season grid unchanged');
  assert.ok(r.includes('data-jersey-number="28" data-jersey-name="최승용"'));
  assert.ok(r.includes('data-jersey-number="29" data-jersey-name="이병헌"'));
  assert.equal(cardCount(r), 0);
  assert.equal((r.match(/class="jersey-item[\s"]/g) || []).length, ctx.jerseyDisplayCards().length);
  // 공백만 입력해도 빈 검색으로 취급
  const blank = resultsFor('2026', '   ');
  assert.ok(blank.includes('<h2>2026년 등번호 배정</h2>'));
});

// 8. 이름이 아카이브에 없으면 기존 빈 결과 안내
ok('아카이브에 없는 이름 → 기존 빈 결과 안내(선수 검색 섹션 없음)', () => {
  const r = resultsFor('2026', '없는선수');
  assert.equal(r.includes('검색된 선수 등번호'), false);
  assert.ok(r.includes('2026년 등번호 배정'));
  assert.ok(r.includes('검색 결과가 없어요'));
});

// 9. 동명이인 김동주: 타자(98218)·투수(51230) 분리 유지
ok('김동주 검색 → 타자(98218) 18번 / 투수(51230) 30·102·41·4번 분리', () => {
  const r = resultsFor('2026', '김동주');
  const blocks = articleBlocks(r);
  assert.equal(blocks.length, 2, 'two person blocks');
  const hitter = blocks.find(b => b.includes('data-player-search-key="김동주|hitter|98218"'));
  const pitcher = blocks.find(b => b.includes('data-player-search-key="김동주|pitcher|51230"'));
  assert.ok(hitter && pitcher, 'homonym keys split like PLAYER ARCHIVE');
  assert.ok(hitter.includes('jersey-search-role">타자<'));
  assert.ok(pitcher.includes('jersey-search-role">투수<'));
  assert.equal(cardCount(hitter), 1);
  assert.ok(hitter.includes('data-jersey-open="18"') && hitter.includes('No. 18'));
  assert.equal(hitter.includes('data-jersey-open="41"'), false, 'pitcher number not in hitter block');
  assert.ok(hitter.includes('href="#/numbers?player=김동주|hitter|98218"'));
  assert.equal(cardCount(pitcher), 4);
  for (const number of ['30', '102', '41', '4']) assert.ok(pitcher.includes(`data-jersey-open="${number}"`), `pitcher No.${number}`);
  assert.ok(pitcher.includes('href="#/numbers?player=김동주|pitcher|51230"'));
  assert.equal(pitcher.includes('data-jersey-open="18"'), false, 'hitter number not in pitcher block');
  assert.ok(r.includes('2명 · 5개 번호'));
});

// 10. 부분 이름·외국인 마킹 이름 검색
ok('부분 이름(유희)·마킹 이름(우즈) 검색도 같은 선수 카드로 이어진다', () => {
  const partial = resultsFor('2026', '유희');
  assert.ok(partial.includes('data-player-search-key="유희관"'));
  assert.equal(cardCount(partial), 2);
  const marked = resultsFor('2026', '우즈');
  assert.ok(marked.includes('data-player-search-key="타이론 우즈"'));
  assert.ok(marked.includes('href="#/numbers?player=타이론 우즈"'));
  assert.ok(marked.includes('data-jersey-name="우즈"'), 'jersey marking uses short name');
});

// 11. 한 글자처럼 결과가 많을 때는 일부만 보여 주고 더 입력하라고 안내
ok('결과가 많으면 상위 12명만 보여 주고 전체 인원·안내 문구를 표시', () => {
  setQuery('2026', '김');
  const result = ctx.jerseySearchPlayers();
  assert.ok(result.total > 12, 'many matches');
  assert.equal(result.players.length, 12, 'capped list');
  const r = ctx.jerseyResultsHTML();
  assert.ok(r.includes(`전체 ${result.total}명 중 12명`));
  assert.ok(r.includes('이름을 더 입력해 주세요'));
  assert.equal(articleBlocks(r).length, 12);
});

// 12. 배선: 입력 시 #jersey-results 갱신, 링크는 해시 라우트로 PLAYER ARCHIVE 연결
ok('검색 입력 갱신과 아카이브 해시 링크가 index.html에 배선돼 있다', () => {
  assert.ok(html.includes('<div id="jersey-results">${jerseyResultsHTML()}</div>'));
  assert.ok(html.includes("function refreshJerseyGrid(){const box=document.getElementById('jersey-results');if(box)box.innerHTML=jerseyResultsHTML()}"));
  assert.ok(html.includes("document.addEventListener('input',event=>{if(event.target.id==='jersey-search'){jerseyQuery=event.target.value;refreshJerseyGrid()}});"));
  assert.ok(html.includes('href="${href}">선수 아카이브 보기'));
  assert.ok(html.includes('const href=`#/numbers?player=${esc(player.key)}`;'));
  assert.ok(html.includes("const playerParam=routeParams.get('player'),numberParam=routeParams.get('number');"));
  assert.ok(html.includes("jerseyPlayerOpen=playerParam||'';jerseyPlayerFrom=null;jerseyOpen=numberParam!==null?numberParam:null;"));
  // 검색 결과 링크에는 data-jersey-person을 붙이지 않아 해시(#/numbers?player=…)로 이동한다.
  const helperStart = html.indexOf('function jerseySearchPlayerHTML(');
  const helperEnd = html.indexOf('\nfunction jerseySearchResultsHTML(');
  assert.ok(helperStart > 0 && helperEnd > helperStart);
  assert.equal(html.slice(helperStart, helperEnd).includes('data-jersey-person'), false);
});

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}
console.log(`등번호 선수 검색: ${checks} checks passed`);
