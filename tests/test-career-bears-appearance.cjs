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

// --- 1. 통산·베어스통산: OB·두산 1군 출전 0경기 선수 제외 --------------------------------

const catalogPlayers = [
  { name: '신민재', role: 'hitter', bearsSeasons: [], bearsBaseline: null },
  { name: '양의지', role: 'hitter', bearsSeasons: [2024, 2025, 2026], bearsBaseline: { g: 1444 } },
  { name: '박찬호', role: 'hitter', bearsSeasons: [2026], bearsBaseline: null },
  { name: '강승호', role: 'hitter', bearsSeasons: [2021, 2022, 2023, 2024, 2025, 2026], bearsBaseline: { g: 629 } },
  { name: '김경원', role: 'pitcher', bearsSeasons: [1993, 1994, 1995, 1996, 1997, 1998], bearsBaseline: null },
  { name: '조영상', role: 'pitcher', bearsSeasons: [1993], bearsBaseline: null },
  { name: '육성신인', role: 'hitter', bearsSeasons: [], bearsBaseline: null },
  { name: '기준대기', role: 'pitcher', bearsSeasons: [], bearsBaseline: null },
  { name: '영시즌', role: 'hitter', bearsSeasons: [], bearsBaseline: null },
  { name: '타구단', role: 'hitter', bearsSeasons: [], bearsBaseline: null },
  { name: '타구단투수', role: 'pitcher', bearsSeasons: [], bearsBaseline: null },
  { name: '무기록', role: 'pitcher', bearsSeasons: [], bearsBaseline: null },
  { name: '포스트만', role: 'hitter', bearsSeasons: [], bearsBaseline: null },
];
const baselineKey = (role, name, scope = 'career') => scope === 'bears'
  ? 'bears_franchise_' + role + '_' + encodeURIComponent(name)
  : 'bears_career_' + role + '_' + encodeURIComponent(name);
const savedBaselines = {
  // 베어스 기준 저장값(g>0)은 출전 선수로 인정
  [baselineKey('pitcher', '기준대기', 'bears')]: { role: 'pitcher', name: '기준대기', baseline: { g: 5 }, baselineYear: 2025 },
  // 베어스 기준 저장값이 g=0이면 출전 기록이 아니다
  [baselineKey('hitter', '영시즌', 'bears')]: { role: 'hitter', name: '영시즌', baseline: { g: 0 }, baselineYear: 2025 },
  // 통산(career) 저장값만으로는 베어스 출전으로 보지 않는다
  [baselineKey('hitter', '타구단', 'career')]: { role: 'hitter', name: '타구단', baseline: { g: 12 }, baselineYear: 2025 },
  [baselineKey('pitcher', '타구단투수', 'career')]: { role: 'pitcher', name: '타구단투수', baseline: { g: 30 }, baselineYear: 2025 },
};
const games = [
  { batting: [{ name: '박찬호' }, { name: '강승호' }], pitching: [] },
  { batting: [], pitching: [{ name: '조영상' }] },
  { batting: [], pitching: [] }, // box score 없는 경기
];

const ctx = vm.createContext({
  careerCatalog: () => ({ players: catalogPlayers }),
  CAREER_BASELINES: savedBaselines,
  baselineKey,
  S: v => (v === undefined || v === null ? '' : String(v).trim()),
});
vm.runInContext(functionSource('bearsCareerAppearanceNames'), ctx);

ok('헬퍼: 정규시즌 기준 OB·두산 1군 출전 선수만 모은다', () => {
  const hitters = ctx.bearsCareerAppearanceNames('hitter', games, null);
  for (const name of ['양의지', '박찬호', '강승호']) assert.ok(hitters.has(name), 'kept ' + name);
  for (const name of ['신민재', '육성신인', '영시즌', '타구단']) assert.ok(!hitters.has(name), 'excluded ' + name);
  assert.ok(!hitters.has('김경원'), 'role separation: pitcher-only entry is not added to hitters');

  const pitchers = ctx.bearsCareerAppearanceNames('pitcher', games, null);
  for (const name of ['김경원', '조영상', '기준대기']) assert.ok(pitchers.has(name), 'kept ' + name);
  for (const name of ['타구단투수']) assert.ok(!pitchers.has(name), 'excluded ' + name);
});

ok('헬퍼: 1982~2000년처럼 박스스코어가 없어도 KBO OB·두산 출전 시즌(bearsSeasons)이 있으면 남긴다', () => {
  const pitchers = ctx.bearsCareerAppearanceNames('pitcher', [], null);
  assert.ok(pitchers.has('김경원'));
  assert.ok(pitchers.has('조영상'));
  assert.ok(pitchers.has('기준대기'), 'saved bears baseline g>0 counts without a game box score');
  assert.ok(!pitchers.has('무기록'), 'no games, no bearsSeasons and no bears baseline -> excluded');
});

ok('헬퍼: 포스트시즌 기준은 포스트시즌 출전·시리즈 합계(g>0)로 판별한다', () => {
  const postBaseline = { 포스트만: { g: 2 }, 신민재: { g: 0 } };
  const hitters = ctx.bearsCareerAppearanceNames('hitter', [], postBaseline);
  assert.ok(hitters.has('포스트만'));
  assert.ok(!hitters.has('신민재'));
  const noPost = ctx.bearsCareerAppearanceNames('hitter', [], { 포스트만: { g: 0 } });
  assert.ok(!noPost.has('포스트만'), 'g=0 post series total is not an appearance');
});

ok('personalRegularCareerRows가 통산·베어스통산 행을 출전 선수로 거른다', () => {
  const src = functionSource('personalRegularCareerRows');
  assert.ok(src.includes('const bearsNames=bearsCareerAppearanceNames(role,games,postBaseline);'));
  assert.ok(src.includes('const appeared=rows.filter(r=>bearsNames.has(r.n)||(careerOnly&&careerOnly.has(r.n)));'));
  assert.ok(src.includes('return post?appeared.filter(r=>Number.isFinite(r.stats.g)&&r.stats.g>0):appeared;'));
  assert.equal(html.split('function bearsCareerAppearanceNames(').length - 1, 1, 'helper defined once');
});

ok('실제 카탈로그: 신민재는 베어스 출전 시즌이 없고, 양의지·박찬호·강승호는 있다', () => {
  const m = html.match(/<template id="career_catalog_data">([\s\S]*?)<\/template>/);
  assert.ok(m, 'career catalog template');
  const players = JSON.parse(m[1]).players;
  const find = (name, role) => players.find(p => p.name === name && p.role === role);
  const shin = find('신민재', 'hitter');
  assert.ok(shin, '신민재 in catalog');
  assert.equal((shin.bearsSeasons || []).length, 0, '신민재 bearsSeasons empty');
  assert.ok(!shin.bearsBaseline, '신민재 has no bearsBaseline');
  for (const [name, role] of [['양의지', 'hitter'], ['박찬호', 'hitter'], ['강승호', 'hitter']]) {
    const p = find(name, role);
    assert.ok(p, name + ' in catalog');
    assert.ok((p.bearsSeasons || []).length > 0, name + ' bearsSeasons');
  }
  const kim = find('김경원', 'pitcher');
  assert.ok(kim && (kim.bearsSeasons || []).length > 0 && !kim.bearsBaseline, '김경원 pitcher kept via bearsSeasons');
});

// --- 2. 퓨처스리그: 통산 칩 숨기고 시즌만 표시 ------------------------------------------

const tabsCtx = vm.createContext({ recLeague: 'kbo', recScope: 'career' });
vm.runInContext(functionSource('recordScopeTabs'), tabsCtx);
const strip = s => s.replace(/<[^>]+>/g, '|');

ok('KBO에서는 시즌 | 통산 | 베어스통산 칩을 모두 표시한다', () => {
  tabsCtx.recLeague = 'kbo'; tabsCtx.recScope = 'career';
  const out = tabsCtx.recordScopeTabs();
  assert.deepEqual(strip(out).split('|').filter(Boolean), ['시즌', '통산', '베어스통산']);
  assert.ok(out.includes('data-recordscope="season"') && out.includes('data-recordscope="career"') && out.includes('data-recordscope="bears"'));
  assert.ok(/class="chip on" data-recordscope="career"/.test(out), 'career selected');
});

ok('퓨처스리그에서는 통산 칩 없이 시즌 칩만 표시한다', () => {
  tabsCtx.recLeague = 'futures'; tabsCtx.recScope = 'season';
  const out = tabsCtx.recordScopeTabs();
  assert.deepEqual(strip(out).split('|').filter(Boolean), ['시즌']);
  assert.ok(out.includes('data-recordscope="season"'));
  assert.ok(!out.includes('data-recordscope="career"') && !out.includes('data-recordscope="bears"'));
  assert.ok(!out.includes('통산'));
  assert.ok(/class="chip on" data-recordscope="season"/.test(out), 'season selected');
});

ok('KBO가 아닌 다른 리그(교육리그 등)는 기존 시즌 | 통산 칩을 유지한다', () => {
  tabsCtx.recLeague = 'edu'; tabsCtx.recScope = 'season';
  assert.deepEqual(strip(tabsCtx.recordScopeTabs()).split('|').filter(Boolean), ['시즌', '통산']);
});

ok('rleague를 futures로 바꾸면 recScope를 season으로 강제하고, 퓨처스에서는 통산 클릭을 막는다', () => {
  assert.ok(html.includes("recLeague=t.dataset.rleague;if(recLeague!=='kbo')recScope='season';recSort=null;"));
  assert.ok(!html.includes("if(recLeague!=='kbo'&&recScope==='bears')recScope='career';"), 'old bears->career switch removed');
  assert.ok(html.includes("&&!(recLeague==='futures'&&t.dataset.recordscope!=='season')"));
  assert.ok(functionSource('records').includes("if(recLeague==='futures'&&recScope!=='season')recScope='season';"));
});

console.log(`career Bears appearance filter + futures scope tabs: ${checks} checks passed`);
