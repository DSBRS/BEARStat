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
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const formatOPS = value => Number.isFinite(value) ? value.toFixed(3) : '—';

// --- 1. 템플릿 데이터: 2022~2025 시즌 구종 데이터 ------------------------------------------

const tplMatch = html.match(/<template id="pitch_arsenal_data">([\s\S]*?)<\/template>/);
assert.ok(tplMatch, 'pitch_arsenal_data template exists');
const pitchData = JSON.parse(tplMatch[1]);
const YEARS = ['2025', '2024', '2023', '2022'];

ok('seasons에 2026과 함께 2025·2024·2023·2022가 모두 병합되어 있다', () => {
  assert.deepEqual(Object.keys(pitchData.seasons).sort(), ['2022', '2023', '2024', '2025', '2026']);
  for (const y of YEARS) {
    const season = pitchData.seasons[y];
    assert.ok(season, y + ' season');
    assert.ok(season.source.includes(y + ' 정규시즌'), y + ' source');
    assert.equal(season.updatedAt, '2026-12-21', y + ' updatedAt');
    assert.ok(season.note.includes('마지막 투구 구종'), y + ' note');
    assert.ok(Array.isArray(season.batters) && season.batters.length > 0, y + ' batters');
    assert.ok(Array.isArray(season.pitchers) && season.pitchers.length > 0, y + ' pitchers');
  }
});

ok('2026 시즌 데이터는 그대로 유지된다(배정대 2026 KT 포함 26명, 투수 28명)', () => {
  const s = pitchData.seasons['2026'];
  assert.equal(s.batters.length, 26);
  assert.equal(s.pitchers.length, 28);
  const bae = s.batters.find(b => b.name === '배정대');
  assert.ok(bae && bae.teamNote === '2026 KT' && bae.playerId === '64166');
});

const PITCH_NAMES = ['직구', '슬라이더', '커브', '체인지업', '포크', '투심', '커터', '스위퍼', '슬러브', '너클볼'];

for (const y of YEARS) {
  ok(y + ' 타자: 모든 타자의 구종 항목이 채워지고 상대비율 합계가 약 100%, 타율이 안타/타수와 일치한다', () => {
    const batters = pitchData.seasons[y].batters;
    for (const b of batters) {
      assert.ok(b.name && b.playerId, y + ' name/id');
      assert.ok(b.pitches.length >= 1, b.name + ' pitches');
      const usage = b.pitches.reduce((n, x) => n + x.usage, 0);
      assert.ok(Math.abs(usage - 100) <= 0.8, b.name + ' usage sum ' + usage);
      for (const item of b.pitches) {
        assert.ok(PITCH_NAMES.includes(item.pitch), b.name + ' ' + item.pitch);
        assert.ok(Number.isFinite(item.pitchesSeen) && item.pitchesSeen > 0, b.name + ' ' + item.pitch + ' pitchesSeen');
        assert.ok(Number.isFinite(item.swingRate), b.name + ' ' + item.pitch + ' swingRate');
        if (item.swingRate > 0) assert.ok(Number.isFinite(item.whiffRate), b.name + ' ' + item.pitch + ' whiffRate');
        else assert.equal(item.whiffRate, null, '스윙 0이면 헛스윙률 없음(—)');
        if (item.atBats > 0) assert.ok(Math.abs(item.avg - item.hits / item.atBats) <= 0.00051, b.name + ' ' + item.pitch + ' avg');
        else assert.equal(item.avg, null, b.name + ' ' + item.pitch + ' 타수 0이면 타율 없음');
      }
    }
  });

  ok(y + ' 투수: 두산 전체가 있고 모든 투수의 구사율 합계 100%, 평균구속·피안타율·피OPS가 채워진다', () => {
    const pitchers = pitchData.seasons[y].pitchers;
    const team = pitchers.find(p => p.name === '두산 전체');
    assert.ok(team, '두산 전체');
    assert.equal(pitchers.filter(p => p.name !== '두산 전체').length, pitchers.length - 1);
    for (const p of pitchers) {
      assert.ok(p.name && p.pitches.length >= 1, p.name);
      const usage = p.pitches.reduce((n, x) => n + x.usage, 0);
      assert.ok(Math.abs(usage - 100) <= 0.8, p.name + ' usage sum ' + usage);
      for (const item of p.pitches) {
        assert.ok(PITCH_NAMES.includes(item.pitch), p.name + ' ' + item.pitch);
        assert.ok(item.pitches > 0, p.name + ' ' + item.pitch + ' pitches');
        assert.ok(Number.isFinite(item.avgVelocity) && item.avgVelocity > 90, p.name + ' ' + item.pitch + ' avgVelocity');
        assert.ok(Number.isInteger(item.maxVelocity) && item.maxVelocity >= item.avgVelocity, p.name + ' ' + item.pitch + ' maxVelocity');
        if (item.atBats > 0) {
          assert.ok(Math.abs(item.avgAgainst - item.hits / item.atBats) <= 0.00051, p.name + ' ' + item.pitch + ' avgAgainst');
          assert.ok(item.slgAgainst >= 0 && item.slgAgainst <= 4, p.name + ' ' + item.pitch + ' slgAgainst');
          assert.ok(Math.abs(item.opsAgainst - (item.obpAgainst + item.slgAgainst)) <= 0.002, p.name + ' ' + item.pitch + ' OPS');
        }
      }
    }
  });
}

ok('시즌별 대표 선수 기준값이 기존 2026 데이터와 같은 형식으로 들어 있다', () => {
  const refs = [
    ['2025', '양의지', '직구', { usage: 44.6, avg: 0.307, atBats: 189, hits: 58, homeRuns: 10, obp: 0.391, slg: 0.508 }, 1917, 8],
    ['2024', '정수빈', '직구', { usage: 41.6, avg: 0.35, atBats: 223, hits: 78, homeRuns: 4, obp: 0.447, slg: 0.475 }, 2494, 7],
    ['2023', '양석환', '직구', { usage: 33.2, avg: 0.231, atBats: 182, hits: 42, homeRuns: 8, obp: 0.3, slg: 0.412 }, 2309, 7],
    ['2022', '김재환', '직구', { usage: 36.2, avg: 0.357, atBats: 143, hits: 51, homeRuns: 15, obp: 0.473, slg: 0.734 }, 2032, 7],
  ];
  for (const [y, name, pitch, exp, seen, count] of refs) {
    const p = pitchData.seasons[y].batters.find(b => b.name === name);
    assert.ok(p, y + ' ' + name);
    assert.equal(p.totalPitchesSeen, seen, y + ' ' + name + ' totalPitchesSeen');
    assert.equal(p.pitches.length, count, y + ' ' + name + ' pitch count');
    const item = p.pitches.find(x => x.pitch === pitch);
    assert.ok(item, y + ' ' + name + ' ' + pitch);
    assert.equal(item.usage, exp.usage, y + ' usage');
    assert.equal(item.atBats, exp.atBats, y + ' atBats');
    assert.equal(item.hits, exp.hits, y + ' hits');
    assert.equal(item.homeRuns, exp.homeRuns, y + ' homeRuns');
    assert.equal(item.avg.toFixed(3), exp.avg.toFixed(3), y + ' avg');
    assert.equal(item.obp.toFixed(3), exp.obp.toFixed(3), y + ' obp');
    assert.equal(item.slg.toFixed(3), exp.slg.toFixed(3), y + ' slg');
  }
  const pRefs = [
    ['2025', '곽빈', 1794, 47.5, 151.4, 0.287, 0.803],
    ['2024', '곽빈', 2884, 42.9, 148.4, 0.287, 0.785],
    ['2023', '곽빈', 2222, 43.2, 147.6, 0.251, 0.692],
    ['2022', '곽빈', 2563, 46.0, 147.4, 0.297, 0.851],
  ];
  for (const [y, name, total, usage, velo, avgAgainst, ops] of pRefs) {
    const p = pitchData.seasons[y].pitchers.find(x => x.name === name);
    assert.ok(p, y + ' ' + name);
    assert.equal(p.totalPitches, total, y + ' totalPitches');
    const item = p.pitches.find(x => x.pitch === '직구');
    assert.equal(item.usage, usage, y + ' usage');
    assert.equal(item.avgVelocity, velo, y + ' avgVelocity');
    assert.equal(item.avgAgainst.toFixed(3), avgAgainst.toFixed(3), y + ' avgAgainst');
    assert.equal(item.opsAgainst.toFixed(3), ops.toFixed(3), y + ' opsAgainst');
  }
});

ok('2025년 특수 구종(슬러브·너클볼)이 원형 그대로 보존된다', () => {
  const s = pitchData.seasons['2025'];
  const kang = s.batters.find(b => b.name === '강승호');
  const slurb1 = kang.pitches.find(x => x.pitch === '슬러브');
  assert.ok(slurb1, '강승호 슬러브');
  assert.equal(slurb1.pitchesSeen, 1);
  assert.equal(slurb1.usage, 0.1);
  assert.equal(slurb1.atBats, 0);
  assert.equal(slurb1.whiffRate, null);
  const park = s.batters.find(b => b.name === '박준순');
  const slurb2 = park.pitches.find(x => x.pitch === '슬러브');
  assert.ok(slurb2, '박준순 슬러브');
  assert.equal(slurb2.atBats, 1);
  assert.equal(slurb2.avg, 0);
  const oh = s.batters.find(b => b.name === '오명진');
  assert.ok(oh.pitches.find(x => x.pitch === '너클볼'), '오명진 너클볼');
  const park22 = pitchData.seasons['2022'].batters.find(b => b.name === '박세혁');
  assert.ok(park22.pitches.find(x => x.pitch === '너클볼'), '2022 박세혁 너클볼');
});

// --- 2. 화면 렌더링: 개인기록 구종 탭 + 선수 상세창 섹션 ---------------------------------

function makeContext({ kind = 'hitter', year = 2025, period = 'season', league = 'kbo', sheet = null } = {}) {
  const ctx = vm.createContext({
    S, esc, formatOPS,
    recLeague: league, recPeriod: period, recYear: year, recKind: kind,
    playerSheet: sheet,
    TODAY: new Date(2026, 11, 21),
    document: { getElementById: id => (id === 'pitch_arsenal_data' ? { textContent: tplMatch[1] } : null) },
    recordTabs: () => '<div class="tabs"></div>',
    historyCollectionNote: () => '',
    playerSheetHTML: () => '',
    recordSeasonLabel: () => '',
    recordLeagueLabel: () => 'KBO',
    recordRoster: () => [],
    recordFilterGames: () => [],
  });
  const src = [
    'pitchTypeNumber', 'pitchRate3Text', 'pitchPercentText', 'pitchCountText', 'pitchVelocityText',
    'pitchTypeRows', 'pitchTypeTableHTML', 'pitchTypePlayerHeadingHTML', 'pitchTypeRecordsView', 'playerPitchTypeSheetSection',
  ].map(functionSource).join('\n');
  vm.runInContext(src, ctx);
  return ctx;
}

const ctxFor = {};
for (const y of YEARS) {
  ctxFor[y] = { hitter: makeContext({ kind: 'hitter', year: +y }), pitcher: makeContext({ kind: 'pitcher', year: +y }) };
}

ok('구종 렌더링 코드가 2026을 하드코딩하지 않고 recYear로 seasons[String(recYear)]를 조회한다', () => {
  for (const name of ['pitchTypeRows', 'pitchTypeRecordsView', 'playerPitchTypeSheetSection']) {
    const src = functionSource(name);
    assert.ok(!src.includes('2026'), name + ' has no hardcoded 2026');
    assert.ok(!src.includes('seasons.2026') && !src.includes("seasons['2026']"), name + ' no direct 2026 season access');
  }
  assert.ok(functionSource('pitchTypeRows').includes('raw?.seasons?.[String(recYear)]'), 'recYear keyed lookup');
});

for (const y of YEARS) {
  ok(y + ' 타자 구종별 기록 탭: 컬럼·선수 수·대표 값이 데이터대로 렌더링된다', () => {
    const batters = pitchData.seasons[y].batters;
    const view = ctxFor[y].hitter.pitchTypeRecordsView();
    for (const col of ['구종', '상대비율', '타율', '타수', '안타', '홈런', '출루율', '장타율', '스윙률', '헛스윙률']) {
      assert.ok(view.includes('>' + col + '</th>'), 'column ' + col);
    }
    assert.ok(!view.includes('2026년 KBO'), y + ' does not fall back to 2026');
    assert.equal((view.match(/data-player="/g) || []).length, batters.length, y + ' clickable batters');
    assert.ok(!view.includes('구종 데이터가 아직 없습니다'), y + ' has data');
    const ref = {
      '2025': ['양의지', ['>44.6%<', '>.307<', '>189<', '>58<', '>10<', '>.391<', '>.508<']],
      '2024': ['정수빈', ['>41.6%<', '>.350<', '>223<', '>78<', '>4<', '>.447<', '>.475<']],
      '2023': ['양석환', ['>33.2%<', '>.231<', '>182<', '>42<', '>8<', '>.300<', '>.412<']],
      '2022': ['김재환', ['>36.2%<', '>.357<', '>143<', '>51<', '>15<', '>.473<', '>.734<']],
    }[y];
    assert.ok(view.includes(`data-player="${ref[0]}"`), y + ' ' + ref[0] + ' clickable');
    for (const token of ref[1]) assert.ok(view.includes(token), y + ' ' + ref[0] + ' token ' + token);
  });

  ok(y + ' 투수 구종 분석 탭: 컬럼·선수 수·대표 값이 데이터대로 렌더링된다', () => {
    const pitchers = pitchData.seasons[y].pitchers.filter(p => p.name !== '두산 전체');
    const view = ctxFor[y].pitcher.pitchTypeRecordsView();
    for (const col of ['구종', '구사율', '평균구속', '피안타율', '피출루율', '피장타율', '피OPS']) {
      assert.ok(view.includes('>' + col + '</th>'), 'column ' + col);
    }
    assert.equal((view.match(/data-player="/g) || []).length, pitchers.length, y + ' clickable pitchers');
    assert.ok(!view.includes('data-player="두산 전체"'), '두산 전체는 목록에서 제외');
    assert.ok(view.includes('data-player="곽빈"'), y + ' 곽빈 clickable');
    assert.equal((view.match(/data-player="곽빈"/g) || []).length, 1, y + ' 곽빈 once');
    const ref = {
      '2025': ['151.4 km/h', '47.5%', '.287', '.803'],
      '2024': ['148.4 km/h', '42.9%', '.287', '.785'],
      '2023': ['147.6 km/h', '43.2%', '.251', '.692'],
      '2022': ['147.4 km/h', '46.0%', '.297', '.851'],
    }[y];
    for (const token of ref) assert.ok(view.includes(token), y + ' 곽빈 token ' + token);
  });
}

ok('2025 슬러브·너클볼이 타자 표에서 깨짐 없이 표시되고 값이 없으면 —로 표시된다', () => {
  const view = ctxFor['2025'].hitter.pitchTypeRecordsView();
  assert.ok(view.includes('<td>슬러브</td>'), '슬러브 cell');
  assert.ok(view.includes('<td>너클볼</td>'), '너클볼 cell');
  const slurbRows = [...view.matchAll(/<tr><td>슬러브<\/td>(.*?)<\/tr>/g)].map(m => m[1]);
  assert.equal(slurbRows.length, 2, '슬러브 rows (강승호·박준순)');
  // 강승호 슬러브: 투구 1개, 타수 0 → 상대비율 0.1%, 타율·출루율·장타율·헛스윙률 —
  assert.ok(slurbRows[0].includes('<td>0.1%</td><td>—</td><td>0</td><td>0</td><td>0</td><td>—</td><td>—</td><td>0%</td><td>—</td>'), '강승호 슬러브 row: ' + slurbRows[0]);
  // 박준순 슬러브: 타수 1, 안타 0, 스윙 1개 → 타율 .000, 출루율 .000, 장타율 .000, 스윙률 100%, 헛스윙률 0%
  assert.ok(slurbRows[1].includes('<td>0.1%</td><td>.000</td><td>1</td><td>0</td><td>0</td><td>.000</td><td>.000</td><td>100%</td><td>0%</td>'), '박준순 슬러브 row: ' + slurbRows[1]);
  assert.ok(view.includes('<td>너클볼</td><td>0.1%</td><td>—</td>'), '오명진 너클볼 row (스윙 0, 타수 0)');
});

ok('선수 상세창 구종 섹션: 2025 양의지·2022 김재환·2024 정수빈·2023 양석환과 투수 4개 시즌이 모두 표시된다', () => {
  const refs = [
    ['2025', '양의지', ['>44.6%<', '>.307<', '>189<', '>.391<', '>.508<'], '2025시즌 KBO'],
    ['2024', '정수빈', ['>41.6%<', '>.350<', '>223<', '>.447<', '>.475<'], '2024시즌 KBO'],
    ['2023', '양석환', ['>33.2%<', '>.231<', '>182<', '>.300<', '>.412<'], '2023시즌 KBO'],
    ['2022', '김재환', ['>36.2%<', '>.357<', '>143<', '>.473<', '>.734<'], '2022시즌 KBO'],
  ];
  for (const [y, name, tokens, footer] of refs) {
    const section = ctxFor[y].hitter.playerPitchTypeSheetSection(name, 'hitter');
    assert.ok(section.includes('구종별 기록') && section.includes('상대비율') && section.includes('장타율'), y + ' ' + name + ' section');
    assert.ok(section.includes(footer), y + ' footer ' + footer);
    for (const token of tokens) assert.ok(section.includes(token), y + ' ' + name + ' ' + token);
  }
  for (const [y, name, tokens] of [
    ['2025', '곽빈', ['151.4 km/h', '47.5%', '.287', '.803']],
    ['2024', '곽빈', ['148.4 km/h', '42.9%', '.287', '.785']],
    ['2023', '곽빈', ['147.6 km/h', '43.2%', '.251', '.692']],
    ['2022', '곽빈', ['147.4 km/h', '46.0%', '.297', '.851']],
  ]) {
    const section = ctxFor[y].pitcher.playerPitchTypeSheetSection(name, 'pitcher');
    assert.ok(section.includes('구종 분석') && section.includes('피안타율') && section.includes('피OPS'), y + ' ' + name + ' section');
    assert.ok(section.includes(y + '시즌 KBO'), y + ' footer');
    for (const token of tokens) assert.ok(section.includes(token), y + ' ' + name + ' ' + token);
  }
  const kang = ctxFor['2025'].hitter.playerPitchTypeSheetSection('강승호', 'hitter');
  assert.ok(kang.includes('<td>슬러브</td>'), '강승호 상세창 슬러브');
});

ok('2021년처럼 데이터가 없는 연도는 구종 탭에 안내 문구만 나오고 상세창 구종 섹션은 숨겨진다', () => {
  for (const year of [2021, 2020]) {
    const h = makeContext({ kind: 'hitter', year });
    const p = makeContext({ kind: 'pitcher', year });
    const hv = h.pitchTypeRecordsView();
    assert.ok(hv.includes(year + '년 KBO 구종 데이터가 아직 없습니다'), year + ' 안내 문구');
    assert.ok(!hv.includes('<table'), year + ' no table');
    assert.ok(!hv.includes('data-player="'), year + ' no players');
    assert.equal(h.playerPitchTypeSheetSection('양의지', 'hitter'), '', year + ' hitter section hidden');
    assert.equal(p.playerPitchTypeSheetSection('곽빈', 'pitcher'), '', year + ' pitcher section hidden');
    assert.ok(p.pitchTypeRecordsView().includes(year + '년 KBO 구종 데이터가 아직 없습니다'), year + ' pitcher 안내');
  }
  // 다른 리그·기간도 여전히 숨김
  const futures = makeContext({ kind: 'hitter', year: 2025, league: 'futures' });
  assert.equal(futures.playerPitchTypeSheetSection('양의지', 'hitter'), '', 'futures hidden');
  const half = makeContext({ kind: 'hitter', year: 2025, period: 'firsthalf' });
  assert.equal(half.playerPitchTypeSheetSection('양의지', 'hitter'), '', 'non-season hidden');
});

ok('선수 상세창 구종 섹션 연결은 그대로 유지된다', () => {
  assert.ok(html.includes("${playerPitchTypeSheetSection(playerSheet,'hitter')}"), 'hitter sheet section wired');
  assert.ok(html.includes("${playerPitchTypeSheetSection(playerSheet,'pitcher')}"), 'pitcher sheet section wired');
  assert.ok(html.includes("const pitchSection=playerPitchTypeSheetSection(playerSheet,'hitter');"), 'pitch-only sheet fallback');
});

console.log(`pitch type 2022-2025: ${checks} checks passed`);
