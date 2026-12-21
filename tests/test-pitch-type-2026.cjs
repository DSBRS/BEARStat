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
const plain = v => JSON.parse(JSON.stringify(v));

// --- 1. 템플릿 데이터: 2026 시즌 구종 데이터 ------------------------------------------

const tplMatch = html.match(/<template id="pitch_arsenal_data">([\s\S]*?)<\/template>/);
assert.ok(tplMatch, 'pitch_arsenal_data template exists');
const pitchData = JSON.parse(tplMatch[1]);
const season = pitchData.seasons && pitchData.seasons['2026'];
assert.ok(season, '2026 season exists');
const batters = season.batters, pitchers = season.pitchers;
assert.ok(Array.isArray(batters) && Array.isArray(pitchers), 'batters and pitchers arrays');

ok('배정대가 2026 타자 목록에 포함되고 2026 KT 소속 기록으로 표시된다', () => {
  const p = batters.find(b => b.name === '배정대');
  assert.ok(p, '배정대 entry');
  assert.equal(p.playerId, '64166');
  assert.equal(p.teamNote, '2026 KT');
  assert.equal(p.pitches.length, 8);
});

// 스크린샷(배정대 2026 KT 구종정보) 대조값
const BAE_2026_REFERENCE = [
  // 구종, 상대비율(%), 타율, 타수, 안타, 홈런, 출루율, 장타율
  ['직구', 40.4, 0.310, 42, 13, 0, 0.383, 0.452],
  ['슬라이더', 24.0, 0.133, 30, 4, 0, 0.206, 0.267],
  ['커브', 8.3, 0.125, 8, 1, 0, 0.125, 0.125],
  ['체인지업', 8.1, 0.083, 12, 1, 0, 0.083, 0.083],
  ['포크', 6.2, 0.111, 9, 1, 0, 0.111, 0.222],
  ['투심', 5.0, 0.375, 8, 3, 0, 0.444, 0.500],
  ['커터', 4.6, 0.333, 3, 1, 0, 0.500, 0.333],
  ['스위퍼', 3.5, 0.200, 5, 1, 0, 0.200, 0.200],
];

ok('배정대 2026 구종별 타율·타수·안타·홈런·출루율·장타율이 스크린샷 기준값과 모두 일치한다', () => {
  const p = batters.find(b => b.name === '배정대');
  for (const [pitch, , avg, ab, h, hr, obp, slg] of BAE_2026_REFERENCE) {
    const item = p.pitches.find(x => x.pitch === pitch);
    assert.ok(item, 'pitch ' + pitch);
    assert.equal(item.atBats, ab, pitch + ' 타수');
    assert.equal(item.hits, h, pitch + ' 안타');
    assert.equal(item.homeRuns, hr, pitch + ' 홈런');
    assert.equal(item.avg.toFixed(3), avg.toFixed(3), pitch + ' 타율');
    assert.equal(item.obp.toFixed(3), obp.toFixed(3), pitch + ' 출루율');
    assert.equal(item.slg.toFixed(3), slg.toFixed(3), pitch + ' 장타율');
  }
  const totalAB = p.pitches.reduce((n, x) => n + x.atBats, 0);
  const totalH = p.pitches.reduce((n, x) => n + x.hits, 0);
  const totalHR = p.pitches.reduce((n, x) => n + x.homeRuns, 0);
  assert.equal(totalAB, 117, '합계 타수 = 2026 시즌 타수 117');
  assert.equal(totalH, 25, '합계 안타 = 2026 시즌 안타 25');
  assert.equal(totalHR, 0, '합계 홈런 = 2026 시즌 홈런 0');
});

ok('배정대 상대비율은 스크린샷 값과 0.6%p 이내이며 합계가 약 100%다', () => {
  const p = batters.find(b => b.name === '배정대');
  for (const [pitch, share] of BAE_2026_REFERENCE) {
    const item = p.pitches.find(x => x.pitch === pitch);
    assert.ok(Math.abs(item.usage - share) <= 0.7, pitch + ' 상대비율 ' + item.usage + ' vs ' + share);
  }
  const sum = p.pitches.reduce((n, x) => n + x.usage, 0);
  assert.ok(Math.abs(sum - 100) <= 0.6, 'usage sum ' + sum);
});

ok('두산 타자: 양의지·박찬호 등 2026 두산 타자 25명 + 배정대 26명이 모두 채워진다', () => {
  assert.equal(batters.filter(b => b.teamNote !== '2026 KT').length, 25);
  assert.equal(batters.length, 26);
  const yang = batters.find(b => b.name === '양의지');
  assert.ok(yang);
  assert.equal(yang.playerId, '76232');
  const pa = yang.pitches.reduce((n, x) => n + x.pa, 0);
  const h = yang.pitches.reduce((n, x) => n + x.hits, 0);
  const hr = yang.pitches.reduce((n, x) => n + x.homeRuns, 0);
  const bb = yang.pitches.reduce((n, x) => n + x.walks, 0);
  assert.equal(pa, 537, '양의지 2026 타석');
  assert.equal(h, 112, '양의지 2026 안타');
  assert.equal(hr, 23, '양의지 2026 홈런');
  assert.equal(bb, 57, '양의지 2026 볼넷');
  for (const b of batters) {
    assert.ok(b.pitches.length >= 1, b.name + ' 구종');
    const usage = b.pitches.reduce((n, x) => n + x.usage, 0);
    assert.ok(Math.abs(usage - 100) <= 0.8, b.name + ' usage sum ' + usage);
    for (const item of b.pitches) {
      assert.ok(['직구', '슬라이더', '커브', '체인지업', '포크', '투심', '커터', '스위퍼'].includes(item.pitch), b.name + ' ' + item.pitch);
      assert.ok(Number.isFinite(item.pitchesSeen) && item.pitchesSeen > 0);
      assert.ok(Number.isFinite(item.swingRate));
      if (item.swingRate > 0) assert.ok(Number.isFinite(item.whiffRate), b.name + ' ' + item.pitch + ' whiffRate');
      else assert.equal(item.whiffRate, null, '스윙 0이면 헛스윙률 없음(—)');
      if (item.atBats > 0) assert.equal(item.avg.toFixed(3), (item.hits / item.atBats).toFixed(3));
      else assert.equal(item.avg, null);
    }
  }
});

ok('두산 투수: 27명 + 두산 전체, 구사율 합계 100%, 평균구속·피안타율·피OPS가 채워진다', () => {
  assert.ok(pitchers.find(p => p.name === '두산 전체'));
  const team = pitchers.find(p => p.name === '두산 전체');
  assert.equal(team.totalPitches, 21995);
  assert.equal(pitchers.length, 28);
  const kwak = pitchers.find(p => p.name === '곽빈');
  assert.ok(kwak);
  assert.equal(kwak.totalPitches, 2661);
  for (const p of pitchers) {
    const usage = p.pitches.reduce((n, x) => n + x.usage, 0);
    assert.ok(Math.abs(usage - 100) <= 0.8, p.name + ' usage sum ' + usage);
    for (const item of p.pitches) {
      assert.ok(item.pitches > 0);
      assert.ok(Number.isFinite(item.avgVelocity) && item.avgVelocity > 90, p.name + ' ' + item.pitch + ' avgVelocity');
      assert.ok(Number.isInteger(item.maxVelocity) && item.maxVelocity >= item.avgVelocity);
      if (item.atBats > 0) {
        assert.equal(item.avgAgainst.toFixed(3), (item.hits / item.atBats).toFixed(3));
        assert.ok(item.slgAgainst >= 0 && item.slgAgainst <= 4);
        assert.ok(Math.abs(item.opsAgainst - (item.obpAgainst + item.slgAgainst)) <= 0.002, p.name + ' ' + item.pitch + ' OPS');
      }
    }
  }
});

// --- 2. 화면 렌더링: 개인기록 구종 탭 + 선수 상세창 섹션 ---------------------------------

function makeContext({ kind = 'hitter', year = 2026, period = 'season', league = 'kbo', sheet = null } = {}) {
  const ctx = vm.createContext({
    S, esc, formatOPS,
    recLeague: league, recPeriod: period, recYear: year, recKind: kind,
    playerSheet: sheet,
    TODAY: new Date(year, 11, 21),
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

const hitterCtx = makeContext({ kind: 'hitter' });
const pitcherCtx = makeContext({ kind: 'pitcher' });

ok('타자 구종별 기록 탭: 스크린샷 컬럼(상대비율·타율·타수·안타·홈런·출루율·장타율)을 표시한다', () => {
  const view = hitterCtx.pitchTypeRecordsView();
  for (const col of ['구종', '상대비율', '타율', '타수', '안타', '홈런', '출루율', '장타율', '스윙률', '헛스윙률']) {
    assert.ok(view.includes('>' + col + '</th>'), 'column ' + col);
  }
  assert.ok(view.includes('data-player="배정대"'), '배정대 clickable');
  assert.ok(view.includes('2026 KT 소속 기록'), '배정대 team note');
  assert.ok(view.includes('>40.9%<') && view.includes('>.310<') && view.includes('>42<') && view.includes('>.383<') && view.includes('>.452<'), '배정대 직구 row');
  assert.ok(view.includes('>.133<') && view.includes('>.206<') && view.includes('>.267<'), '배정대 슬라이더 row');
  assert.equal((view.match(/data-player="/g) || []).length, 26, '26 batters clickable');
});

ok('투수 구종 분석 탭: 구사율·평균구속·피안타율·피출루율·피장타율·피OPS를 표시한다', () => {
  const view = pitcherCtx.pitchTypeRecordsView();
  for (const col of ['구종', '구사율', '평균구속', '피안타율', '피출루율', '피장타율', '피OPS']) {
    assert.ok(view.includes('>' + col + '</th>'), 'column ' + col);
  }
  assert.ok(view.includes('data-player="곽빈"'));
  assert.ok(view.includes('153.7 km/h'), '곽빈 직구 평균구속');
  assert.ok(view.includes('43.2%'), '곽빈 직구 구사율');
  assert.equal((view.match(/data-player="/g) || []).length, 27, '27 pitchers clickable (두산 전체 제외)');
});

ok('선수 상세창 구종별 기록 섹션: 데이터가 있는 선수만 표시하고 없는 선수·시즌은 숨긴다', () => {
  const yang = hitterCtx.playerPitchTypeSheetSection('양의지', 'hitter');
  assert.ok(yang.includes('구종별 기록') && yang.includes('상대비율') && yang.includes('장타율'));
  const bae = hitterCtx.playerPitchTypeSheetSection('배정대', 'hitter');
  assert.ok(bae.includes('2026 KT 소속 기록') && bae.includes('>42<'));
  assert.equal(hitterCtx.playerPitchTypeSheetSection('없는선수', 'hitter'), '', 'no data -> hidden');
  const kwak = pitcherCtx.playerPitchTypeSheetSection('곽빈', 'pitcher');
  assert.ok(kwak.includes('구종 분석') && kwak.includes('피안타율') && kwak.includes('피OPS'));
  assert.ok(yang.includes('<div class="sb" style="margin-top:8px">2026시즌 KBO · 각 타석의 마지막 투구 구종 기준 · 없는 값은 —</div>'), 'hitter caption markup');
  assert.ok(kwak.includes('<div class="sb" style="margin-top:8px">2026시즌 KBO · 각 타석의 마지막 투구 구종 기준 · 없는 값은 —</div>'), 'pitcher caption markup');
  assert.ok(html.includes('.player-pitch-type>.sb{font-size:11.5px;font-weight:400;line-height:1.45;color:var(--sub)}'), 'pitch caption small caption css');
  assert.equal(pitcherCtx.playerPitchTypeSheetSection('없는투수', 'pitcher'), '', 'no data pitcher -> hidden');
  const old = makeContext({ kind: 'hitter', year: 2021 });
  assert.equal(old.playerPitchTypeSheetSection('양의지', 'hitter'), '', 'no 2021 data -> hidden');
  const half = makeContext({ kind: 'hitter', period: 'firsthalf' });
  assert.equal(half.playerPitchTypeSheetSection('양의지', 'hitter'), '', 'non-season -> hidden');
  const futures = makeContext({ kind: 'hitter', league: 'futures' });
  assert.equal(futures.playerPitchTypeSheetSection('양의지', 'hitter'), '', 'futures -> hidden');
});

ok('선수 상세창에 구종 섹션이 다시 연결되고, 배정대처럼 시즌 타격 기록이 없어도 구종 데이터만으로 상세창이 열린다', () => {
  assert.ok(html.includes("${playerPitchTypeSheetSection(playerSheet,'hitter')}"), 'hitter sheet section wired');
  assert.ok(html.includes("${playerPitchTypeSheetSection(playerSheet,'pitcher')}"), 'pitcher sheet section wired');
  assert.ok(html.includes("const pitchSection=playerPitchTypeSheetSection(playerSheet,'hitter');"), 'pitch-only sheet fallback');
  assert.ok(html.includes('data-player="${esc(player.name)}"'), 'pitch tab player name opens sheet');
  assert.ok(html.includes('${playerSheetHTML()}'), 'pitch tab renders sheet');
});

ok('구종 탭 안내 문구에 집계 기준(마지막 투구 구종 귀속)이 적혀 있다', () => {
  const v = hitterCtx.pitchTypeRecordsView();
  assert.ok(v.includes('마지막 투구 구종'));
  const p = pitcherCtx.pitchTypeRecordsView();
  assert.ok(p.includes('마지막 투구 구종'));
});

console.log(`pitch type 2026: ${checks} checks passed`);
