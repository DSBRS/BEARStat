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

// --- 0. index.html 첫 줄 주석과 LF 줄바꿈을 유지한다. ---

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html은 LF 줄바꿈이어야 합니다');
});

// --- 1. 2026-12-21 계약 달력 일정: 박동원 FA 계약, 팝업·배너 없음 ---------------------

const newsStart = html.indexOf('const BEARS_CLUB_NEWS=[');
const newsEnd = html.indexOf('\n];\n', newsStart) + 4;
const newsFnStart = html.indexOf('function bearsClubNewsEvents(', newsEnd);
const newsFnEnd = html.indexOf('\n}\n', newsFnStart) + 3;
assert.ok(newsStart > 0 && newsEnd > 4 && newsFnStart > 0 && newsFnEnd > 3, 'BEARS_CLUB_NEWS found');
const newsCtx = vm.createContext({});
vm.runInContext(html.slice(newsStart, newsEnd) + '\n' + html.slice(newsFnStart, newsFnEnd), newsCtx);
const clubNewsEvents = ds => newsCtx.bearsClubNewsEvents(ds);

ok('2026-12-21 달력: 2027 FA 3호 박동원 영입 (4년 최대 50억 원) 합류 환영 일정 1건', () => {
  const events = clubNewsEvents('2026-12-21').filter(e => e.title.includes('박동원'));
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'contract');
  assert.equal(events[0].title, '박동원 선수의 합류를 환영합니다.');
  assert.equal(events[0].desc, '2027 FA 3호 · 두산 베어스 영입 (4년 최대 50억 원) · 보상선수 박지훈 이적 (현금 5억 원 포함)');
  assert.ok(/보상선수/.test(events[0].desc) && /박지훈/.test(events[0].desc) && /현금 5억 원/.test(events[0].desc));
  assert.ok(!events[0].detailId, '박동원 일정에는 손편지·팝업 연결 detailId가 없다');
  assert.ok(!html.includes('박동원 선수의 FA 계약을 축하합니다.'), '옛 축하 문구는 남지 않는다');
});

ok('2026-12-21 박동원 FA 축하 팝업·배너는 추가하지 않았다', () => {
  assert.equal(html.includes('FA_PARK'), false);
  assert.equal(html.includes('fa-park'), false);
  assert.equal(html.includes('data-fa-park'), false);
  assert.equal(/박동원/.test(functionSource('faSoobinModalHTML')), false, '정수빈 팝업에 박동원이 섞이지 않는다');
  assert.equal(/박동원/.test(functionSource('faSoobinBannerHTML')), false, '정수빈 배너에 박동원이 섞이지 않는다');
  // 기존 정수빈 팝업·배너 조건(2026-12-18)은 그대로다.
  assert.ok(html.includes("const FA_SOOBIN_DAY='2026-12-18';"));
  const soobin = clubNewsEvents('2026-12-18');
  assert.equal(soobin.length, 1);
  assert.equal(soobin[0].detailId, 'fa-soobin-20261218');
});

// --- 2. 생일 명단: 박동원 2027 추가 (1990-04-07) -------------------------------------

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const bdStart = html.indexOf('const BEARS_HARU_BIRTHDAYS=');
const bdEnd = html.indexOf('\n', bdStart);
const bdFnStart = html.indexOf('function bearsBirthdayName(');
const bdFnEnd = html.indexOf('\n}\n', html.indexOf('function bearsBirthdayEvents(', bdFnStart)) + 3;
const bdCtx = vm.createContext({ S });
vm.runInContext(html.slice(bdStart, bdEnd) + '\n' + html.slice(bdFnStart, bdFnEnd), bdCtx);
const birthdayPlayers = vm.runInContext('BEARS_HARU_BIRTHDAYS', bdCtx);
const birthdayEvents = ds => bdCtx.bearsBirthdayEvents(ds);

ok('박동원(79365)은 1990-04-07, y [2027], 태그 없는 생일 항목으로 추가된다', () => {
  const list = birthdayPlayers.filter(x => x.n === '박동원');
  assert.equal(list.length, 1);
  const p = list[0];
  assert.equal(p.id, '79365');
  assert.equal(p.b, '1990-04-07');
  assert.deepEqual([...p.y], [2027]);
  assert.ok(!p.tag, '평문 제목: tag 없음');
});

ok('2027-04-07은 박동원 단독 생일로 평문 제목이다', () => {
  const events = birthdayEvents('2027-04-07');
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 'birthday-2027-04-07');
  assert.equal(events[0].title, '박동원 선수 생일');
  assert.equal(events[0].desc, '박동원 선수의 생일입니다!');
  assert.deepEqual([...events[0].players], ['박동원']);
});

// --- 3. 발행 알림 피드 data/notification-events.json ---------------------------------

const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
const feedBirthdays = new Map(feed.events.filter(e => e.type === 'birthday').map(e => [e.date, e]));

ok('발행 피드: 2027-04-07 박동원 생일 포함', () => {
  const shared = feedBirthdays.get('2027-04-07');
  assert.ok(shared);
  assert.equal(shared.title, '박동원 선수 생일');
  assert.equal(shared.desc, '박동원 선수의 생일입니다!');
  assert.deepEqual(shared.players, ['박동원']);
  const named = feed.events.filter(e => e.type === 'birthday' && (e.title.includes('박동원') || e.players.includes('박동원')));
  assert.deepEqual(named.map(e => e.date), ['2027-04-07']);
});

ok('발행 피드는 index.html의 생일 명단에서 재생성한 것과 같다', () => {
  const { execFileSync } = require('node:child_process');
  const out = path.join(require('node:os').tmpdir(), 'bearstat-notification-events-park-test-' + process.pid + '.json');
  try {
    execFileSync('python3', [path.join(root, 'scripts', 'export-notification-events.py'), '--output', out, '--today', '2026-12-21'], { cwd: root, stdio: 'pipe' });
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), feed);
  } finally {
    try { fs.unlinkSync(out); } catch {}
  }
});

// --- 4. 생년월일 맵(BEARS_RECORD_IDENTITIES) -----------------------------------------

const identities = JSON.parse(html.match(/const BEARS_RECORD_IDENTITIES=(\{.*?\});\n/)[1]);

ok('BEARS_RECORD_IDENTITIES에 hitter-79365 박동원 생년월일이 있다', () => {
  assert.equal(identities['hitter-79365'], '박동원|1990년 04월 07일');
});

// --- 5. career_catalog_data 박동원 항목 ----------------------------------------------

const catalog = JSON.parse(html.match(/<template id="career_catalog_data">([\s\S]*?)<\/template>/)[1]);
const realPlayers = catalog.players;
const park = realPlayers.find(p => p.name === '박동원' && p.role === 'hitter');

ok('카탈로그: 박동원은 넥센·키움·KIA·LG 15시즌(2010, 2013~2026) 타자 항목이다', () => {
  assert.ok(park, '박동원 in catalog');
  assert.equal(park.playerId, '79365');
  assert.equal(park.birth, '1990년 04월 07일');
  assert.equal(park.hasRecord, true);
  assert.equal(park.bearsSafe, false);
  assert.equal(park.ambiguous, false);
  assert.deepEqual(park.teams, ['KIA', 'LG', '넥센', '키움']);
  assert.equal(park.lastDoosanYear, null);
  assert.equal(park.baselineYear, 2026);
  assert.equal(park.careerListOnly, true);
  assert.deepEqual(park.bearsSeasons, []);
  assert.ok(!park.bearsBaseline, '두산 기준 기록 없음');
  assert.deepEqual(park.missingSF, []);
  assert.deepEqual(park.careerSeasons, [2010, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  const lines = park.raw.split('\n');
  assert.equal(lines[0], '연도 팀명 AVG G PA AB R H 2B 3B HR TB RBI SB CS BB HBP SO GDP SLG OBP E');
  assert.equal(lines.length, 16);
  assert.deepEqual(lines.slice(1).map(line => line.split(' ')[0]), ['2010', '2013', '2014', '2015', '2016', '2017', '2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  assert.deepEqual(lines.slice(1).map(line => line.split(' ')[1]), ['넥센', '넥센', '넥센', '넥센', '넥센', '넥센', '넥센', '키움', '키움', '키움', 'KIA', 'LG', 'LG', 'LG', 'LG']);
  for (const line of lines.slice(1)) assert.equal(line.split(' ').length, 22, line);
});

ok('카탈로그: raw 연도별 합계가 baseline(1553경기 … sf 45)과 일치한다', () => {
  const keys = ['g', 'pa', 'ab', 'runs', 'hit', 'd2', 'd3', 'hr', 'tb', 'rbi', 'sb', 'cs', 'bb', 'hbp', 'strikeouts', 'gdp', 'errors'];
  const sums = Object.fromEntries(keys.map(k => [k, 0]));
  for (const line of park.raw.split('\n').slice(1)) {
    const t = line.split(' ');
    const values = [...t.slice(3, 19), t[21]].map(Number);
    keys.forEach((k, i) => { sums[k] += values[i]; });
  }
  assert.deepEqual(sums, Object.fromEntries(keys.map(k => [k, park.baseline[k]])));
  assert.deepEqual(park.baseline, {
    g: 1553, pa: 5198, ab: 4516, runs: 606, hit: 1147, d2: 219, d3: 6, hr: 190, tb: 1948,
    rbi: 751, sb: 16, cs: 6, bb: 501, hbp: 63, strikeouts: 1093, gdp: 132, errors: 80, sf: 45,
  });
  // KBO 공식 전제 검산: PA = AB + BB + HBP + SF + SH (SH 73)
  assert.equal(park.baseline.pa, park.baseline.ab + park.baseline.bb + park.baseline.hbp + park.baseline.sf + 73);
});

// --- 6. 통산 필터: KBO 통산에는 표시, 베어스통산에는 0경기로 제외 -------------------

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

ok('catalogCareerBaseline: 박동원 KBO 기준연도는 2026, 베어스 기준은 없다', () => {
  const career = careerCtx.catalogCareerBaseline('hitter', '박동원', 'career');
  assert.ok(career);
  assert.equal(career.baselineYear, 2026);
  assert.equal(career.baseline.g, 1553);
  assert.equal(career.baseline.sf, 45);
  assert.equal(careerCtx.catalogCareerBaseline('hitter', '박동원', 'bears'), null);
});

ok('출전 필터: 박동원은 OB·두산 출전 선수 집합에는 없고 careerListOnly 예외에만 있다', () => {
  const names = careerCtx.bearsCareerAppearanceNames('hitter', [], null);
  assert.equal(names.has('박동원'), false);
  const exceptions = careerCtx.careerListExceptionNames('hitter');
  assert.equal(exceptions.has('박동원'), true);
  assert.equal(exceptions.has('신민재'), false);
});

ok('personalRegularCareerRows: KBO 통산에는 박동원이 1553경기·타율 .254·출루율 .334·장타율 .431·OPS .765로 나온다', () => {
  careerCtx.recScope = 'career';
  const rows = careerCtx.personalRegularCareerRows('hitter', false);
  const row = rows.find(r => r.n === '박동원');
  assert.ok(row, '박동원 in KBO 통산');
  assert.equal(row.stats.g, 1553);
  assert.equal(row.stats.hit, 1147);
  assert.equal(row.stats.hr, 190);
  assert.equal(row.stats.rbi, 751);
  assert.equal(row.stats.sf, 45);
  assert.equal(row.rates.avg, '0.254');
  assert.equal(row.rates.obp, '0.334');
  assert.equal(row.rates.slg, '0.431');
  assert.equal(row.rates.ops, '0.765');
  assert.equal(row.missingBaseline, false);
});

ok('personalRegularCareerRows: 베어스통산과 포스트시즌 통산에는 박동원이 나오지 않는다', () => {
  careerCtx.recScope = 'bears';
  const bears = careerCtx.personalRegularCareerRows('hitter', false);
  assert.equal(bears.find(r => r.n === '박동원'), undefined);
  careerCtx.recScope = 'career';
  const post = careerCtx.personalRegularCareerRows('hitter', true);
  assert.equal(post.find(r => r.n === '박동원'), undefined);
});

// --- 7. 선수 상세창 소속 이력 ---------------------------------------------------------

const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clubCtx = vm.createContext({ careerCatalog: () => ({ players: realPlayers }), TODAY: new Date(2026, 11, 21), esc, S });
vm.runInContext(functionSource('careerClubHistory') + '\n' + functionSource('careerClubHistoryHTML'), clubCtx);

ok('소속 이력: 박동원은 2010, 2013–2018 넥센 → 2019–2021 키움 → 2022 KIA → 2023–2026 LG로 표시된다', () => {
  const history = clubCtx.careerClubHistory('박동원', 'hitter');
  assert.ok(history);
  assert.equal(history.text, '2010, 2013–2018 넥센 → 2019–2021 키움 → 2022 KIA → 2023–2026 LG');
  assert.equal(history.stints.length, 4);
  assert.deepEqual([...history.stints.map(s => s.team)], ['넥센', '키움', 'KIA', 'LG']);
  const out = clubCtx.careerClubHistoryHTML('박동원', 'hitter');
  assert.ok(out.includes('<span class="career-club-years">2010, 2013–2018</span><b>넥센</b>'));
  assert.ok(out.includes('<span class="career-club-years">2019–2021</span><b>키움</b>'));
  assert.ok(out.includes('<span class="career-club-years">2022</span><b>KIA</b>'));
  assert.ok(out.includes('<span class="career-club-years">2023–2026</span><b>LG</b>'));
  assert.ok(!out.includes('두산'));
});

console.log(`박동원 FA 달력·생일·KBO 통산·소속 이력: ${checks} checks passed`);
