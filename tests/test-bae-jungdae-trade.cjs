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

// --- 0. 2026-12-21 계약 달력 일정: 배정대 합류 환영, 팝업·배너 없음 -------------------

const newsStart = html.indexOf('const BEARS_CLUB_NEWS=[');
const newsEnd = html.indexOf('\n];\n', newsStart) + 4;
const newsFnStart = html.indexOf('function bearsClubNewsEvents(', newsEnd);
const newsFnEnd = html.indexOf('\n}\n', newsFnStart) + 3;
assert.ok(newsStart > 0 && newsEnd > 4 && newsFnStart > 0 && newsFnEnd > 3, 'BEARS_CLUB_NEWS found');
const newsCtx = vm.createContext({});
vm.runInContext(html.slice(newsStart, newsEnd) + '\n' + html.slice(newsFnStart, newsFnEnd), newsCtx);
const clubNewsEvents = ds => newsCtx.bearsClubNewsEvents(ds);

ok('2026-12-21 달력: 배정대 사인 앤드 트레이드 합류 환영 일정이 박동원과 함께 2건이다', () => {
  const events = clubNewsEvents('2026-12-21');
  assert.equal(events.length, 2);
  const bae = events.filter(e => e.title.includes('배정대'));
  assert.equal(bae.length, 1);
  assert.equal(bae[0].id, 'club-news-2026-12-21-1');
  assert.equal(bae[0].time, '');
  assert.equal(bae[0].type, 'contract');
  assert.equal(bae[0].title, '배정대 선수의 합류를 환영합니다.');
  assert.equal(bae[0].desc, '사인 앤드 트레이드 · KT에 김기연·천현재 이적 (3년 최대 14억 원 승계)');
  assert.ok(!bae[0].detailId, '배정대 일정에는 팝업·손편지 연결 detailId가 없다');
  const park = events.filter(e => e.title.includes('박동원'));
  assert.equal(park.length, 1);
  assert.equal(park[0].title, '박동원 선수의 합류를 환영합니다.');
});

ok('2026-12-21 배정대 합류 축하 팝업·배너는 추가하지 않았다', () => {
  assert.equal(html.includes('FA_BAE'), false);
  assert.equal(html.includes('fa-bae'), false);
  assert.equal(html.includes('data-fa-bae'), false);
  assert.equal(/배정대/.test(functionSource('faSoobinModalHTML')), false, '정수빈 팝업에 배정대가 섞이지 않는다');
  assert.equal(/배정대/.test(functionSource('faSoobinBannerHTML')), false, '정수빈 배너에 배정대가 섞이지 않는다');
  assert.equal(clubNewsEvents('2026-12-21').every(e => e.type === 'contract'), true, '달력 일정은 contract 계열만');
});

// --- 1. 생일 명단: 김기연·천현재 2027 제외, 배정대 2027 추가 -------------------------

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const bdStart = html.indexOf('const BEARS_HARU_BIRTHDAYS=');
const bdEnd = html.indexOf('\n', bdStart);
const bdFnStart = html.indexOf('function bearsBirthdayName(');
const bdFnEnd = html.indexOf('\n}\n', html.indexOf('function bearsBirthdayEvents(', bdFnStart)) + 3;
const bdCtx = vm.createContext({ S });
vm.runInContext(html.slice(bdStart, bdEnd) + '\n' + html.slice(bdFnStart, bdFnEnd), bdCtx);
const birthdayPlayers = vm.runInContext('BEARS_HARU_BIRTHDAYS', bdCtx);
const birthdayEvents = ds => bdCtx.bearsBirthdayEvents(ds);

ok('김기연(66112)은 2027 생일이 빠지고 2024~2026만 남는다', () => {
  const p = birthdayPlayers.find(x => x.id === '66112');
  assert.ok(p && p.n === '김기연' && p.b === '1997-09-07');
  assert.deepEqual([...p.y], [2024, 2025, 2026]);
  // 2027-09-07에 남아 있던 박지훈도 2026-12-27 LG 보상선수 이적으로 2027 생일이 빠졌고, 2026 생일은 남는다.
  assert.equal(birthdayEvents('2027-09-07').length, 0);
  assert.equal(birthdayEvents('2026-09-07')[0].title, '박지훈 · 김기연 선수 생일');
});

ok('천현재(52208)는 2027 생일이 빠지고 2022·2024~2026만 남는다', () => {
  const p = birthdayPlayers.find(x => x.id === '52208');
  assert.ok(p && p.n === '천현재' && p.b === '1999-07-05');
  assert.deepEqual([...p.y], [2022, 2024, 2025, 2026]);
  assert.equal(birthdayEvents('2027-07-05').length, 0);
});

ok('배정대(64166)는 1995-06-12, y [2027], 태그 없는 생일 항목으로 추가된다', () => {
  const list = birthdayPlayers.filter(x => x.n === '배정대');
  assert.equal(list.length, 1);
  const p = list[0];
  assert.equal(p.id, '64166');
  assert.equal(p.b, '1995-06-12');
  assert.deepEqual([...p.y], [2027]);
  assert.ok(!p.tag, '평문 제목: tag 없음');
});

ok('2027-06-12는 배정대·정원진 공동 생일로 평문 제목, 정원진만 괄호 설명', () => {
  const events = birthdayEvents('2027-06-12');
  assert.equal(events.length, 1);
  assert.equal(events[0].title, '배정대 · 정원진 선수 생일');
  assert.equal(events[0].desc, '배정대, 정원진(2027 육성 입단) 선수의 생일입니다!');
  assert.deepEqual([...events[0].players], ['배정대', '정원진']);
});

// --- 2. 발행 알림 피드 data/notification-events.json ---------------------------------

const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
const feedBirthdays = new Map(feed.events.filter(e => e.type === 'birthday').map(e => [e.date, e]));

ok('발행 피드: 2027-06-12 배정대 생일 포함, 2027년 김기연·천현재 생일 제외', () => {
  const shared = feedBirthdays.get('2027-06-12');
  assert.ok(shared);
  assert.equal(shared.title, '배정대 · 정원진 선수 생일');
  assert.equal(shared.desc, '배정대, 정원진(2027 육성 입단) 선수의 생일입니다!');
  assert.deepEqual(shared.players, ['배정대', '정원진']);
  assert.equal(feedBirthdays.has('2027-07-05'), false, '천현재 2027 생일 없음');
  assert.equal(feedBirthdays.has('2027-09-07'), false, '박지훈 2027 생일 없음 (2026-12-27 LG 보상선수 이적)');
  const named = feed.events.filter(e => e.type === 'birthday' && (e.title.includes('배정대') || e.players.includes('배정대')));
  assert.deepEqual(named.map(e => e.date), ['2027-06-12']);
  for (const e of feedBirthdays.values()) {
    if (e.date.startsWith('2027-')) {
      assert.ok(!e.players.includes('김기연'), '김기연 2027 생일 없음: ' + e.date);
      assert.ok(!e.players.includes('천현재'), '천현재 2027 생일 없음: ' + e.date);
      assert.ok(!e.players.includes('박지훈'), '박지훈 2027 생일 없음: ' + e.date);
    }
  }
});

ok('발행 피드는 index.html의 생일 명단에서 재생성한 것과 같다', () => {
  const { execFileSync } = require('node:child_process');
  const out = path.join(require('node:os').tmpdir(), 'bearstat-notification-events-test-' + process.pid + '.json');
  try {
    execFileSync('python3', [path.join(root, 'scripts', 'export-notification-events.py'), '--output', out, '--today', '2026-12-21'], { cwd: root, stdio: 'pipe' });
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), feed);
  } finally {
    try { fs.unlinkSync(out); } catch {}
  }
});

// --- 3. 생년월일 맵(BEARS_RECORD_IDENTITIES) -----------------------------------------

const identities = JSON.parse(html.match(/const BEARS_RECORD_IDENTITIES=(\{.*?\});\n/)[1]);

ok('BEARS_RECORD_IDENTITIES에 hitter-64166 배정대 생년월일이 있다', () => {
  assert.equal(identities['hitter-64166'], '배정대|1995년 06월 12일');
});

// --- 4. career_catalog_data 배정대 항목 ----------------------------------------------

const catalog = JSON.parse(html.match(/<template id="career_catalog_data">([\s\S]*?)<\/template>/)[1]);
const realPlayers = catalog.players;
const bae = realPlayers.find(p => p.name === '배정대' && p.role === 'hitter');

ok('카탈로그: 배정대는 KT 11시즌(2015~2016, 2018~2026) 타자 항목이다', () => {
  assert.ok(bae, '배정대 in catalog');
  assert.equal(bae.playerId, '64166');
  assert.equal(bae.birth, '1995년 06월 12일');
  assert.equal(bae.hasRecord, true);
  assert.equal(bae.bearsSafe, false);
  assert.equal(bae.ambiguous, false);
  assert.deepEqual(bae.teams, ['KT']);
  assert.equal(bae.lastDoosanYear, null);
  assert.equal(bae.baselineYear, 2026);
  assert.equal(bae.careerListOnly, true);
  assert.deepEqual(bae.bearsSeasons, []);
  assert.ok(!bae.bearsBaseline, '두산 기준 기록 없음');
  assert.deepEqual(bae.missingSF, [2020, 2022]);
  assert.deepEqual(bae.careerSeasons, [2015, 2016, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  const lines = bae.raw.split('\n');
  assert.equal(lines[0], '연도 팀명 AVG G PA AB R H 2B 3B HR TB RBI SB CS BB HBP SO GDP SLG OBP E');
  assert.equal(lines.length, 12);
  assert.deepEqual(lines.slice(1).map(line => line.split(' ')[0]), ['2015', '2016', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  for (const line of lines.slice(1)) {
    const tokens = line.split(' ');
    assert.equal(tokens.length, 22, line);
    assert.equal(tokens[1], 'KT');
  }
});

ok('카탈로그: raw 연도별 합계가 baseline(1047경기 … sf 29)과 일치한다', () => {
  const keys = ['g', 'pa', 'ab', 'runs', 'hit', 'd2', 'd3', 'hr', 'tb', 'rbi', 'sb', 'cs', 'bb', 'hbp', 'strikeouts', 'gdp', 'errors'];
  const sums = Object.fromEntries(keys.map(k => [k, 0]));
  for (const line of bae.raw.split('\n').slice(1)) {
    const t = line.split(' ');
    const values = [...t.slice(3, 19), t[21]].map(Number);
    keys.forEach((k, i) => { sums[k] += values[i]; });
  }
  assert.deepEqual(sums, Object.fromEntries(keys.map(k => [k, bae.baseline[k]])));
  assert.deepEqual(bae.baseline, {
    g: 1047, pa: 3236, ab: 2817, runs: 416, hit: 727, d2: 138, d3: 11, hr: 43, tb: 1016,
    rbi: 339, sb: 96, cs: 41, bb: 313, hbp: 40, strikeouts: 758, gdp: 36, errors: 23, sf: 29,
  });
});

// --- 5. 통산 필터: KBO 통산에는 표시, 베어스통산에는 0경기로 제외 -------------------

const careerCtx = vm.createContext({
  careerCatalog: () => ({ players: realPlayers, baselineYear: 2025 }),
  POSTSEASON_BASELINE: { throughYear: 2009 },
  regularCareerGames: () => [],
  rosterForYear: () => [],
  recKind: 'hitter', recScope: 'career',
  postseasonBaselineMap: () => ({}),
  baselineKey: (role, name, scope = 'career') => scope === 'bears'
    ? 'bears_franchise_' + role + '_' + encodeURIComponent(name)
    : 'bears_career_' + role + '_' + encodeURIComponent(name),
  CAREER_BASELINES: {},
  CAREER_INPUT_FIELDS: {
    hitter: ['g', 'pa', 'ab', 'runs', 'hit', 'd2', 'd3', 'hr', 'tb', 'rbi', 'sb', 'cs', 'bb', 'hbp', 'strikeouts', 'gdp', 'errors', 'sf'].map(key => ({ key, label: key })),
    pitcher: ['g', 'cg', 'sho', 'w', 'l', 's', 'h', 'tbf', 'ipOuts', 'hits', 'homeRuns', 'bb', 'hbp', 'strikeouts', 'runs', 'er'].map(key => ({ key, label: key })),
  },
  TODAY: new Date(2026, 11, 21),
  S,
});
vm.runInContext([
  'catalogCareerBaseline', 'resolvedCareerBaseline', 'careerRates', 'bearsCareerAppearanceNames',
  'careerListExceptionNames', 'personalRegularCareerRows',
].map(functionSource).join('\n'), careerCtx);

ok('catalogCareerBaseline: 배정대 KBO 기준연도는 2026, 베어스 기준은 없다', () => {
  const career = careerCtx.catalogCareerBaseline('hitter', '배정대', 'career');
  assert.ok(career);
  assert.equal(career.baselineYear, 2026);
  assert.equal(career.baseline.g, 1047);
  assert.equal(careerCtx.catalogCareerBaseline('hitter', '배정대', 'bears'), null);
});

ok('출전 필터: 배정대는 OB·두산 출전 선수 집합에는 없고 careerListOnly 예외에만 있다', () => {
  const names = careerCtx.bearsCareerAppearanceNames('hitter', [], null);
  assert.equal(names.has('배정대'), false);
  const exceptions = careerCtx.careerListExceptionNames('hitter');
  assert.equal(exceptions.has('배정대'), true);
  assert.equal(exceptions.has('신민재'), false);
});

ok('personalRegularCareerRows: KBO 통산에는 배정대가 1047경기·타율 .258·출루율 .338·장타율 .361로 나온다', () => {
  careerCtx.recScope = 'career';
  const rows = careerCtx.personalRegularCareerRows('hitter', false);
  const row = rows.find(r => r.n === '배정대');
  assert.ok(row, '배정대 in KBO 통산');
  assert.equal(row.stats.g, 1047);
  assert.equal(row.stats.hit, 727);
  assert.equal(row.stats.sf, 29);
  assert.equal(row.rates.avg, '0.258');
  assert.equal(row.rates.obp, '0.338');
  assert.equal(row.rates.slg, '0.361');
  assert.equal(row.missingBaseline, false);
  assert.equal(rows.find(r => r.n === '신민재'), undefined, '기존 0경기 제외는 유지');
});

ok('personalRegularCareerRows: 베어스통산과 포스트시즌 통산에는 배정대가 나오지 않는다', () => {
  careerCtx.recScope = 'bears';
  const bears = careerCtx.personalRegularCareerRows('hitter', false);
  assert.equal(bears.find(r => r.n === '배정대'), undefined);
  careerCtx.recScope = 'career';
  const post = careerCtx.personalRegularCareerRows('hitter', true);
  assert.equal(post.find(r => r.n === '배정대'), undefined);
});

// --- 6. 선수 상세창 소속 이력 ---------------------------------------------------------

const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clubCtx = vm.createContext({ careerCatalog: () => ({ players: realPlayers }), TODAY: new Date(2026, 11, 21), esc, S });
vm.runInContext(functionSource('careerClubHistory') + '\n' + functionSource('careerClubHistoryHTML'), clubCtx);

ok('소속 이력: 배정대는 2015–2016, 2018–2026 KT로 표시된다', () => {
  const history = clubCtx.careerClubHistory('배정대', 'hitter');
  assert.ok(history);
  assert.equal(history.text, '2015–2016, 2018–2026 KT');
  assert.equal(history.stints.length, 1);
  assert.equal(history.stints[0].team, 'KT');
  const out = clubCtx.careerClubHistoryHTML('배정대', 'hitter');
  assert.ok(out.includes('<span class="career-club-years">2015–2016, 2018–2026</span><b>KT</b>'));
  assert.ok(!out.includes('두산'));
});

console.log(`배정대 생일·통산·소속 이력 + 김기연·천현재 생일 제외: ${checks} checks passed`);
