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

const esc = v => String(v === undefined || v === null ? '' : v).trim().replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const S = v => (v === undefined || v === null ? '' : String(v).trim());
const plain = v => JSON.parse(JSON.stringify(v));

function makeContext(players, year = 2026) {
  const ctx = vm.createContext({
    careerCatalog: () => ({ players }),
    TODAY: new Date(year, 11, 20),
    esc,
    S,
  });
  vm.runInContext(functionSource('careerClubHistory') + '\n' + functionSource('careerClubHistoryHTML'), ctx);
  return ctx;
}

const templateMatch = html.match(/<template id="career_catalog_data">([\s\S]*?)<\/template>/);
assert.ok(templateMatch, 'career catalog template');
const realPlayers = JSON.parse(templateMatch[1]).players;
const real = makeContext(realPlayers);
const findReal = (name, role) => realPlayers.find(p => p.name === name && p.role === role);

// --- 1. 실제 카탈로그: 양의지·강승호·박찬호 소속 이력 ---------------------------------

ok('양의지: 2007, 2010–2018 두산 → 2019–2022 NC → 2023–2026 두산', () => {
  const history = real.careerClubHistory('양의지', 'hitter');
  assert.ok(history);
  assert.equal(history.text, '2007, 2010–2018 두산 → 2019–2022 NC → 2023–2026 두산');
  assert.deepEqual(plain(history.stints.map(s => s.team)), ['두산', 'NC', '두산']);
  assert.deepEqual(plain(history.stints.map(s => s.yearsText)), ['2007, 2010–2018', '2019–2022', '2023–2026']);
});

ok('강승호: 2016–2017 LG → 2018–2019 SK → 2021–2026 두산', () => {
  const history = real.careerClubHistory('강승호', 'hitter');
  assert.ok(history);
  assert.equal(history.text, '2016–2017 LG → 2018–2019 SK → 2021–2026 두산');
});

ok('박찬호: 2014–2016, 2019–2025 KIA → 2026 두산', () => {
  const history = real.careerClubHistory('박찬호', 'hitter');
  assert.ok(history);
  assert.equal(history.text, '2014–2016, 2019–2025 KIA → 2026 두산');
});

ok('과거 구단명(OB·청보·삼미 등)은 원래 이름 그대로 순서대로 표시한다', () => {
  const history = real.careerClubHistory('감사용', 'pitcher');
  assert.ok(history);
  assert.equal(history.text, '1982–1984 삼미 → 1985 청보 → 1986 OB');
});

ok('별칭(강길룡→강길용)으로도 소속 이력을 찾는다', () => {
  const history = real.careerClubHistory('강길룡', 'pitcher');
  assert.ok(history);
  assert.equal(history.text, '1991–1993 쌍방울 → 1994–1998 OB → 1999 두산');
});

ok('p.raw가 2025년까지인데 bearsSeasons에만 2026이 있는 선수는 2026 두산을 이어 붙인다', () => {
  const p = findReal('강승호', 'hitter');
  assert.ok(p && !p.raw.includes('2026'), 'raw ends before 2026');
  assert.ok((p.bearsSeasons || []).includes(2026), 'bearsSeasons has 2026');
  const history = real.careerClubHistory('강승호', 'hitter');
  assert.equal(history.stints.at(-1).team, '두산');
  assert.equal(history.stints.at(-1).yearsText, '2021–2026');
});

// --- 2. 동명이인·모호(p.ambiguous) 항목은 오표시하지 않는다 ---------------------------

ok('모호 항목(강영수·정재훈 투수)은 소속 이력을 만들지 않는다', () => {
  for (const [name, role] of [['강영수', 'hitter'], ['정재훈', 'pitcher'], ['이원재', 'pitcher'], ['이상훈', 'pitcher']]) {
    const entries = realPlayers.filter(p => p.name === name && p.role === role);
    assert.ok(entries.some(p => p.ambiguous) || new Set(entries.map(p => p.playerId)).size > 1, name + ' ambiguous fixture');
    assert.equal(real.careerClubHistory(name, role), null, name + ' returns null');
    assert.equal(real.careerClubHistoryHTML(name, role), '', name + ' renders no block');
  }
});

// --- 3. 합성 자료: 시즌 중 이적·갭·2026 이어 붙이기·중복 방지 -------------------------

const synthetic = [
  {
    name: '이적생', role: 'hitter', playerId: '1', hasRecord: true, ambiguous: false, bearsSeasons: [],
    raw: '연도 팀명 AVG G\n2020 키움 0.250 10\n2020 SSG 0.300 5\n2021 SSG 0.310 90',
  },
  {
    name: '갭선수', role: 'hitter', playerId: '2', hasRecord: true, ambiguous: false, bearsSeasons: [2026],
    raw: '연도 팀명 AVG G\n2007 두산 0.000 3\n2010 두산 0.267 127\n2011 두산 0.301 119',
  },
  {
    name: '이탈선수', role: 'hitter', playerId: '3', hasRecord: true, ambiguous: false, bearsSeasons: [2025],
    raw: '연도 팀명 AVG G\n2024 두산 0.300 100\n2025 두산 0.290 100',
  },
  {
    name: '신인선수', role: 'pitcher', playerId: '4', hasRecord: true, ambiguous: false, bearsSeasons: [2026],
    raw: '연도 팀명 ERA G',
  },
  {
    name: '이미2026', role: 'hitter', playerId: '5', hasRecord: true, ambiguous: false, bearsSeasons: [2026],
    raw: '연도 팀명 AVG G\n2025 두산 0.300 100\n2026 두산 0.310 50',
  },
  {
    name: '모호인', role: 'hitter', playerId: '6', hasRecord: true, ambiguous: true, bearsSeasons: [2026],
    raw: '연도 팀명 AVG G\n2025 두산 0.300 100',
  },
  {
    name: '위험팀', role: 'hitter', playerId: '7', hasRecord: true, ambiguous: false, bearsSeasons: [],
    raw: '연도 팀명 AVG G\n2021 <b>팀 0.300 10',
  },
];
const synth = makeContext(synthetic);

ok('같은 연도 2개 구단 행은 순서대로 표시한다', () => {
  const history = synth.careerClubHistory('이적생', 'hitter');
  assert.equal(history.text, '2020 키움 → 2020–2021 SSG');
  assert.deepEqual(plain(history.stints.map(s => s.team)), ['키움', 'SSG']);
});

ok('같은 구단이 중간 연도 공백을 두고 이어지면 한 구단 칩에 구간을 쉼표로 묶는다', () => {
  assert.equal(synth.careerClubHistory('갭선수', 'hitter').text, '2007, 2010–2011, 2026 두산');
});

ok('bearsSeasons에 현재 연도(2026)가 없으면 2026을 덧붙이지 않는다', () => {
  assert.equal(synth.careerClubHistory('이탈선수', 'hitter').text, '2024–2025 두산');
});

ok('raw 연도 행이 없고 bearsSeasons에 2026만 있으면 2026 두산을 보여 준다', () => {
  assert.equal(synth.careerClubHistory('신인선수', 'pitcher').text, '2026 두산');
});

ok('raw에 이미 2026 행이 있으면 중복으로 붙이지 않는다', () => {
  const history = synth.careerClubHistory('이미2026', 'hitter');
  assert.equal(history.text, '2025–2026 두산');
  assert.equal(history.stints[0].years.filter(y => y === 2026).length, 1);
});

ok('모호 항목과 자료 없는 선수는 null', () => {
  assert.equal(synth.careerClubHistory('모호인', 'hitter'), null);
  assert.equal(synth.careerClubHistory('없는선수', 'hitter'), null);
});

// --- 4. HTML 표시와 상세창 삽입 위치 --------------------------------------------------

ok('소속 이력 HTML: 라벨·칩·화살표를 만들고 구단명을 이스케이프한다', () => {
  const out = real.careerClubHistoryHTML('양의지', 'hitter');
  assert.ok(out.includes('data-career-clubs'), 'container attribute');
  assert.ok(out.includes('<span class="career-clubs-label">소속 이력</span>'), 'label text');
  assert.equal((out.match(/class="career-club"/g) || []).length, 3, 'one chip per stint');
  assert.equal((out.match(/career-club-arrow/g) || []).length, 2, 'arrows between stints');
  assert.ok(out.includes('<span class="career-club-years">2007, 2010–2018</span><b>두산</b>'), 'years + team chip');
  const risky = synth.careerClubHistoryHTML('위험팀', 'hitter');
  assert.ok(risky.includes('&lt;b&gt;팀'), 'team name escaped');
  assert.ok(!risky.includes('<b>팀'), 'raw tag not injected');
});

ok('상세창: 소속 이력은 선수명/서브타이틀 바로 아래, 활동 기간 위에 들어간다', () => {
  const src = functionSource('playerSheetHTML');
  assert.ok(src.includes('header=>header+careerClubHistoryHTML(playerSheet,recKind)+careerActivityHTML(playerSheet,recKind)'));
  const sheetHead = '<div class="sheetback" data-sheetback><div class="sheet"><div class="sheetbar"></div><div class="sheethead"><div><b>양의지</b><div class="sb">KBO 정규시즌 · KBO 통산 개인기록</div></div><button class="sheetclose" data-sheetclose>×</button></div><div class="note">note</div></div></div>';
  const ctx = vm.createContext({
    playerSheet: '양의지', recKind: 'hitter',
    isCareerScope: () => true,
    personalCareerSheetHTML: () => sheetHead,
    playerSheetBaseHTML: () => sheetHead,
    careerClubHistoryHTML: () => '<div data-career-clubs>소속 이력</div>',
    careerActivityHTML: () => '<div data-career-activity>활동 기간</div>',
    addPlayerMilestonesToSheet: html => html,
    addPlayerAwardsToSheet: html => html,
  });
  vm.runInContext(functionSource('playerSheetHTML'), ctx);
  const out = ctx.playerSheetHTML();
  const iHead = out.indexOf('</button></div>');
  const iClubs = out.indexOf('data-career-clubs');
  const iActivity = out.indexOf('data-career-activity');
  const iNote = out.indexOf('class="note"');
  assert.ok(iHead > 0 && iHead < iClubs && iClubs < iActivity && iActivity < iNote, `order head(${iHead}) clubs(${iClubs}) activity(${iActivity}) note(${iNote})`);
  ctx.isCareerScope = () => false;
  assert.ok(!ctx.playerSheetHTML().includes('data-career-clubs'), 'season sheet has no club history block');
});

ok('CSS는 테마 변수(--chip, --ink, --sub)를 써서 라이트/다크 모두 대응한다', () => {
  const css = html.match(/\.career-clubs\{[^}]+\}/);
  assert.ok(css, '.career-clubs rule exists');
  for (const token of ['.career-clubs-list{', '.career-club-step{', '.career-club{', '.career-club-years{', '.career-club b{', '.career-club-arrow{']) {
    assert.ok(html.includes(token), 'css rule ' + token);
  }
  assert.ok(/flex-wrap:wrap/.test(html.match(/\.career-clubs-list\{[^}]+\}/)[0]), 'chips wrap');
  assert.ok(html.match(/\.career-club\{[^}]+\}/)[0].includes('background:var(--chip)'));
  assert.ok(html.match(/\.career-club b\{[^}]+\}/)[0].includes('color:var(--ink)'));
  assert.ok(html.match(/\.career-club-years\{[^}]+\}/)[0].includes('color:var(--sub)'));
});

console.log(`career club history (소속 이력): ${checks} checks passed`);
