// 2001~2026 KBO + 2024~2026 퓨처스 상대팀 타자·투수 박스스코어 아카이브 검증.
// - 연도별 별도 파일(data/opp-boxscores-{2001..2026}.json, data/opp-boxscores-futures-{2024,2025,2026}.json)
// - 원본 아카이브(kbo_game_records / futures_game_records)와 행 단위 일치
// - 경기 상세 [두산 | 상대팀] 토글 렌더링, 연도별 지연 로딩(한 경기에 한 파일만 요청)
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dataDir = path.join(root, 'data');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dataFiles = fs.readdirSync(dataDir);

// Every inline script must still parse.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = value => S(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const KBO_STAGES = ['', '와일드카드', '준플레이오프', '플레이오프', '한국시리즈'];
const KBO_YEARS = Array.from({ length: 26 }, (_, i) => 2001 + i);

const sourceFile = (prefix, year) => {
  const name = dataFiles.find(n => new RegExp(`^${prefix}-${year}-[a-f0-9]+\\.json$`).test(n));
  assert.ok(name, `${prefix}-${year} archive exists`);
  return JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));
};
const readOpp = name => JSON.parse(fs.readFileSync(path.join(dataDir, name), 'utf8'));

function expectedOpponentRows(body) {
  const kbo = body.kbo || {};
  if (!Array.isArray(kbo.hitters) || !Array.isArray(kbo.pitchers)) return null;
  const hitters = kbo.hitters.flat().filter(p => p && p.teamId && p.teamId !== 'OB');
  const pitchers = kbo.pitchers.flat().filter(p => p && p.teamId && p.teamId !== 'OB');
  return { hitters, pitchers };
}
function isValidGame(body, league) {
  if (body.type !== league || body.status !== 'final') return false;
  const stage = body.stage || '';
  if (league === 'kbo' && !KBO_STAGES.includes(stage)) return false;
  const score = body.score || {};
  if (S(score.d) === '' || S(score.v) === '') return false;
  const opp = expectedOpponentRows(body);
  if (!opp || !opp.hitters.length || !opp.pitchers.length) return false;
  const ids = new Set([...opp.hitters, ...opp.pitchers].map(p => p.teamId));
  if (ids.size !== 1) return false;
  if (!opp.pitchers.some(p => S(p.innings) !== '')) return false;
  if (S(body.date) === '') return false;
  return true;
}

const kboTotals = { games: 0, batters: 0, pitchers: 0, skipped: 0 };

ok('every season 2001~2026 has its own opp-boxscores file and all games match the source archive', () => {
  for (const year of KBO_YEARS) {
    const payload = readOpp(`opp-boxscores-${year}.json`);
    assert.equal(payload.schemaVersion, 1);
    assert.equal(payload.season, year);
    assert.equal(payload.league, 'kbo');
    assert.equal(payload.generatedAt, '2026-12-29');
    const rows = sourceFile('kbo_game_records', year);
    const expected = rows.filter(r => isValidGame(r.body, 'kbo'));
    const excluded = rows.filter(r => (r.body || {}).type === 'kbo' && !isValidGame(r.body, 'kbo'));
    assert.equal(payload.count, expected.length, `${year}: count`);
    assert.equal(Object.keys(payload.games).length, expected.length);
    assert.deepEqual(Object.keys(payload.games).sort(), expected.map(r => r.game_id).sort(), `${year}: game ids`);
    for (const row of excluded) assert.ok(!payload.games[row.game_id], `${year}: excluded game present: ${row.game_id}`);
    let batters = 0, pitchers = 0;
    for (const row of expected) {
      const body = row.body;
      const saved = payload.games[row.game_id];
      const opp = expectedOpponentRows(body);
      assert.equal(saved.date, body.date);
      const expectedOpp = S(body.opp) || (opp.hitters[0].teamId === 'WO' ? '우리' : '');
      assert.equal(saved.opp, expectedOpp, `${year} ${row.game_id}: opp`);
      assert.equal(saved.stage, body.stage || '');
      assert.equal(saved.homeAway, body.homeAway || '');
      assert.ok(saved.oppTeamId && saved.oppTeamId !== 'OB');
      assert.equal(saved.batting.length, opp.hitters.length, `${year} ${row.game_id}: batters`);
      assert.equal(saved.pitching.length, opp.pitchers.length, `${year} ${row.game_id}: pitchers`);
      assert.deepEqual(saved.batting.map(p => p.name), opp.hitters.map(p => p.name));
      assert.deepEqual(saved.pitching.map(p => p.name), opp.pitchers.map(p => p.name));
      for (const p of saved.batting) {
        for (const k of ['atBats', 'hits', 'doubles', 'triples', 'homeRuns', 'stolenBases']) assert.ok(Number.isFinite(p[k]), `${row.game_id} ${p.name}: ${k}`);
      }
      for (const p of saved.pitching) {
        assert.ok(S(p.innings) !== '', `${row.game_id} ${p.name}: innings`);
        for (const k of ['hits', 'runs', 'earnedRuns']) assert.ok(Number.isFinite(p[k]), `${row.game_id} ${p.name}: ${k}`);
        for (const k of ['walks', 'hitByPitch']) assert.ok(p[k] === null || p[k] === undefined || Number.isFinite(p[k]), `${row.game_id} ${p.name}: ${k}`);
      }
      batters += saved.batting.length; pitchers += saved.pitching.length;
    }
    kboTotals.games += payload.count; kboTotals.batters += batters; kboTotals.pitchers += pitchers; kboTotals.skipped += excluded.length;
    if (year <= 2025) assert.ok(excluded.every(r => r.body.stage === '시범경기' || (year === 2025 && r.game_id === '20250928LTOB0')), `${year}: only exhibition / incomplete boxscore skipped`);
  }
  assert.equal(kboTotals.games, 3578, 'KBO 2001~2026 games (3433 + 145)');
  assert.equal(kboTotals.batters, 45313);
  assert.equal(kboTotals.pitchers, 15589);
  assert.equal(kboTotals.skipped, 183, '168 exhibition (156 + 12) + 1 incomplete innings + 13 cancelled + 1 scheduled');
});

ok('2009 Woori Heroes rows derive opp 이름 우리 and postseason games are included', () => {
  const p2009 = readOpp('opp-boxscores-2009.json');
  assert.equal(p2009.games['20090414WOOB0'].opp, '우리');
  assert.equal(p2009.games['20090414WOOB0'].oppTeamId, 'WO');
  const p2015 = readOpp('opp-boxscores-2015.json');
  const series = Object.values(p2015.games).filter(g => g.stage === '한국시리즈');
  assert.equal(series.length, 5, '2015 Korean Series games archived');
  const p2010 = readOpp('opp-boxscores-2010.json');
  assert.equal(Object.values(p2010.games).filter(g => g.stage === '준플레이오프').length, 5);
});

ok('2026 Futures archive covers all 104 finished games and excludes 23 cancelled games', () => {
  const payload = readOpp('opp-boxscores-futures-2026.json');
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.season, 2026);
  assert.equal(payload.league, 'futures');
  const rows = sourceFile('futures_game_records', 2026);
  const expected = rows.filter(r => isValidGame(r.body, 'futures'));
  const cancelled = rows.filter(r => r.body.status === 'cancelled');
  assert.equal(rows.length, 127);
  assert.equal(cancelled.length, 23);
  assert.equal(expected.length, 104);
  assert.equal(payload.count, 104);
  assert.deepEqual(Object.keys(payload.games).sort(), expected.map(r => r.game_id).sort());
  for (const row of cancelled) assert.ok(!payload.games[row.game_id], `cancelled game present: ${row.game_id}`);
  let batters = 0, pitchers = 0;
  for (const row of expected) {
    const saved = payload.games[row.game_id];
    const opp = expectedOpponentRows(row.body);
    assert.equal(saved.opp, row.body.opp);
    assert.equal(saved.date, row.body.date);
    assert.equal(saved.batting.length, opp.hitters.length);
    assert.equal(saved.pitching.length, opp.pitchers.length);
    batters += saved.batting.length; pitchers += saved.pitching.length;
  }
  assert.equal(batters, 1311);
  assert.equal(pitchers, 538);
  const opening = payload.games['20260320OBLG0'];
  assert.equal(opening.opp, 'LG');
  assert.equal(opening.date, '2026-03-20');
  assert.equal(opening.homeAway, 'away');
  assert.equal(opening.batting[0].name, '김현종');
  assert.equal(opening.pitching[0].name, '이상영');
  assert.equal(opening.pitching[0].innings, '5');
  // nulls from the source remain null so the screen shows '—' like the Doosan table.
  const nullGame = payload.games['20260415OBKT0'];
  assert.equal(nullGame.opp, 'KT');
  assert.equal(nullGame.batting.find(p => p.name === '김민혁').stolenBases, null);
  assert.equal(nullGame.pitching.find(p => p.name === '이상우').walks, null);
  assert.equal(nullGame.pitching.find(p => p.name === '이상우').hitByPitch, null);
});

ok('2024 Futures archive covers all 96 finished games and excludes 31 cancelled games', () => {
  const payload = readOpp('opp-boxscores-futures-2024.json');
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.season, 2024);
  assert.equal(payload.league, 'futures');
  const rowsF = sourceFile('futures_game_records', 2024);
  const expectedF = rowsF.filter(r => isValidGame(r.body, 'futures'));
  const cancelledF = rowsF.filter(r => r.body.status === 'cancelled');
  assert.equal(rowsF.length, 127);
  assert.equal(cancelledF.length, 31);
  assert.equal(expectedF.length, 96);
  assert.equal(payload.count, 96);
  assert.deepEqual(Object.keys(payload.games).sort(), expectedF.map(r => r.game_id).sort());
  for (const row of cancelledF) assert.ok(!payload.games[row.game_id], `cancelled game present: ${row.game_id}`);
  let battersF = 0, pitchersF = 0;
  for (const row of expectedF) {
    const saved = payload.games[row.game_id];
    const opp = expectedOpponentRows(row.body);
    assert.equal(saved.opp, row.body.opp);
    assert.equal(saved.date, row.body.date);
    assert.equal(saved.batting.length, opp.hitters.length);
    assert.equal(saved.pitching.length, opp.pitchers.length);
    battersF += saved.batting.length; pitchersF += saved.pitching.length;
  }
  assert.equal(battersF, 1306);
  assert.equal(pitchersF, 447);
  const opening = payload.games['20240327OBLG1'];
  assert.equal(opening.opp, 'LG');
  assert.equal(opening.date, '2024-03-27');
  assert.equal(opening.homeAway, 'away');
  assert.equal(opening.batting[0].name, '안익훈');
  assert.equal(opening.pitching[0].name, '김영준');
  assert.equal(opening.pitching[0].innings, '5');
});

ok('each season file only contains its own season (one lazy file per year, no combined blob)', () => {
  for (const year of KBO_YEARS) {
    const payload = readOpp(`opp-boxscores-${year}.json`);
    for (const g of Object.values(payload.games)) assert.ok(S(g.date).startsWith(String(year)), `${year}: ${g.date}`);
  }
  for (const year of [2024, 2025, 2026]) {
    const futures = readOpp(`opp-boxscores-futures-${year}.json`);
    for (const g of Object.values(futures.games)) assert.ok(S(g.date).startsWith(String(year)), `futures ${year}: ${g.date}`);
  }
  assert.ok(!dataFiles.some(n => /^opp-boxscores-(all|history|kbo)/.test(n)), 'no combined archive file');
});

// ---- detail() rendering + lazy loading context ----
const detailSrc = html.slice(html.indexOf('function detail(e){'), html.indexOf('function gamePitchingTable(e){'));
const pitchSrc = html.slice(html.indexOf('function gamePitchingTable(e){'), html.indexOf('function batterTable('));
const batterSrc = html.slice(html.indexOf('function batterTable('), html.indexOf('function seriesBattingForGame('));
assert.ok(detailSrc.includes('function detail(e){') && detailSrc.includes('function ensureOppBoxscores(key){'));
assert.ok(pitchSrc.includes('function gamePitchingTable(e){') && batterSrc.includes('function batterTable('));

function makeCtx(payloads = {}) {
  const fetched = [];
  const ctx = vm.createContext({
    S, esc,
    hasScore: e => { const c = e && e.score; if (!c) return false; const a = S(c.d), b = S(c.v); return a !== '' && b !== '' && !isNaN(+a) && !isNaN(+b); },
    isCancelled: e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason)),
    isOpeningDayGame: () => false,
    openingDayBadgeHTML: () => '',
    bearsTeamNameForEvent: () => '두산베어스',
    teamDisplayName: value => S(value) || '',
    starterDisplayName: value => S(value),
    gamePlayerLinkHTML: (e, name) => `<button class="playerlink" data-gameplayer="${esc(name)}">${esc(name)}</button>`,
    opponentMatchupLinkHTML: (e, name) => `<button class="opplink" data-opp-link="${esc(name)}">${esc(name)}</button>`,
    parseHrEntries: () => [],
    gameVideoLinks: () => [],
    resultBearHTML: () => '',
    gameLineupHTML: () => '',
    rescheduleNoticeHTML: () => '',
    cancellationMessage: () => '취소 경기',
    gameBatterNameLinkHTML: (game, p) => `<button class="gamelink" data-gamebatter="${esc(p.name)}">${esc(p.name)}</button>`,
    gamePlayerSeasonLinkHTML: (game, name) => `<button class="gamebatter-alt" data-player-record="${esc(name)}">시즌</button>`,
    appearanceOuts: p => {
      const ip = S(p.innings ?? p.inningsPitched ?? p.ip);
      const frac = ip.match(/^(?:(\d+)\s+)?([12])\/3$/), dec = ip.match(/^(\d+)(?:\.([012]))?$/);
      return frac ? (+frac[1] || 0) * 3 + (+frac[2]) : dec ? +dec[1] * 3 + (+dec[2] || 0) : null;
    },
    recordNumber: (p, keys) => {
      for (const k of keys) { const v = p?.[k]; if (v !== null && v !== undefined && S(v) !== '' && Number.isFinite(+v) && +v >= 0) return +v; }
      return null;
    },
    location: { href: 'https://dsbrs.github.io/BEARStat/#/' },
    URL,
    fetch: url => {
      const u = String(url); fetched.push(u);
      const name = u.split('/').pop();
      const payload = typeof payloads === 'function' ? payloads(name, u) : payloads[name];
      if (payload === undefined) return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
      if (payload && typeof payload.then === 'function') return payload.then(p => ({ ok: true, json: () => Promise.resolve(p) }));
      return Promise.resolve({ ok: true, json: () => Promise.resolve(payload) });
    },
    rerender: () => { ctx.__rerenders = (ctx.__rerenders || 0) + 1; },
    openIds: new Set(['open-game'])
  });
  vm.runInContext(detailSrc + '\n' + pitchSrc + '\n' + batterSrc, ctx);
  ctx.__fetched = fetched;
  return ctx;
}

const kbo2015Rows = sourceFile('kbo_game_records', 2015);
const row2015 = kbo2015Rows.find(r => r.game_id === '20150405OBLT0');
const ev2015 = { ...row2015.body, id: 'kbo-20150405OBLT0', type: 'kbo' };
const row2019 = sourceFile('kbo_game_records', 2019).find(r => r.game_id === '20190604OBHT0');
const ev2019 = { ...row2019.body, id: 'kbo-20190604OBHT0', type: 'kbo' };
const futuresRows = sourceFile('futures_game_records', 2026);
const rowFutures = futuresRows.find(r => r.game_id === '20260320OBLG0');
const evFutures = { ...rowFutures.body, id: 'futures-20260320OBLG0', type: 'futures' };
const rowFuturesNull = futuresRows.find(r => r.game_id === '20260415OBKT0');
const evFuturesNull = { ...rowFuturesNull.body, id: 'futures-20260415OBKT0', type: 'futures' };
const futures2025Rows = sourceFile('futures_game_records', 2025);
const rowFutures2025 = futures2025Rows.find(r => r.game_id === '20250314LGOB0');
const evFutures2025 = { ...rowFutures2025.body, id: 'futures-20250314LGOB0', type: 'futures' };
const futures2024Rows = sourceFile('futures_game_records', 2024);
const rowFutures2024 = futures2024Rows.find(r => r.game_id === '20240327OBLG1');
const evFutures2024 = { ...rowFutures2024.body, id: 'futures-20240327OBLG1', type: 'futures' };

const payloads = {
  'opp-boxscores-2015.json': readOpp('opp-boxscores-2015.json'),
  'opp-boxscores-2019.json': readOpp('opp-boxscores-2019.json'),
  'opp-boxscores-2026.json': readOpp('opp-boxscores-2026.json'),
  'opp-boxscores-futures-2026.json': readOpp('opp-boxscores-futures-2026.json'),
  'opp-boxscores-futures-2025.json': readOpp('opp-boxscores-futures-2025.json'),
  'opp-boxscores-futures-2024.json': readOpp('opp-boxscores-futures-2024.json')
};

const asyncChecks = [];
const okAsync = (label, fn) => { asyncChecks.push(async () => { try { await fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } }); };

okAsync('lazy loader fetches one season file per opened game and validates schema', async () => {
  const ctx = makeCtx(payloads);
  const out = ctx.detail(ev2015);
  assert.ok(out.includes('class="seg-toggle game-box-toggle"'));
  assert.ok(out.includes('aria-pressed="true">두산</button>'));
  assert.ok(out.includes('aria-pressed="false">롯데</button>'));
  assert.ok(out.includes('두산 타자') && out.includes('두산 투수'));
  assert.deepEqual(ctx.__fetched, ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-2015.json']);
  await ctx.ensureOppBoxscores('2015');
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES).join(',')", ctx), '2015');
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES['2015']).length", ctx), 152);
  assert.ok(ctx.__rerenders >= 1, 'open game rerenders when the archive arrives');
  ctx.detail(ev2015);
  assert.equal(ctx.__fetched.length, 1, 'second detail() does not refetch');
  // 2019 opens its own file only.
  ctx.detail(ev2019);
  assert.deepEqual(ctx.__fetched.slice(1), ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-2019.json']);
  await ctx.ensureOppBoxscores('2019');
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES).sort().join(',')", ctx), '2015,2019');
  // Futures opens the futures file only.
  ctx.detail(evFutures);
  assert.deepEqual(ctx.__fetched.slice(2), ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-futures-2026.json']);
  await ctx.ensureOppBoxscores('futures-2026');
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES).sort().join(',')", ctx), '2015,2019,futures-2026');
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES['futures-2026']).length", ctx), 104);
  // 2026 KBO uses its own file.
  ctx.detail({ ...ev2015, date: '2026-09-20', kboGameId: '20260920OBKT0', id: 'kbo-20260920OBKT0', kbo: {} });
  assert.deepEqual(ctx.__fetched.slice(3), ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-2026.json']);
});

okAsync('lazy loader rejects a payload whose league/season does not match, and dedupes pending fetches', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const ctx = makeCtx(name => {
    if (name === 'opp-boxscores-2010.json') return gate.then(() => ({ schemaVersion: 1, season: 2010, league: 'futures', games: { x: {} } }));
    return { schemaVersion: 1, season: 1999, league: 'kbo', games: { y: {} } };
  });
  const p1 = ctx.ensureOppBoxscores('2010');
  const p2 = ctx.ensureOppBoxscores('2010');
  assert.equal(ctx.__fetched.length, 1, 'pending fetch is shared');
  release();
  await Promise.all([p1, p2]);
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES).length", ctx), 0, 'wrong league payload is ignored');
  await ctx.ensureOppBoxscores('2011');
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES).length", ctx), 0, 'wrong season payload is ignored');
});

ok('2015 game: switching [두산 | 상대팀] renders opponent lines as plain text with no links', () => {
  const ctx = makeCtx(payloads);
  vm.runInContext("OPP_BOXSCORES['2015']=__payload", Object.assign(ctx, { __payload: payloads['opp-boxscores-2015.json'].games }));
  vm.runInContext("gameBoxScoreSides['20150405OBLT0']='opp'", ctx);
  const out = ctx.detail(ev2015);
  assert.ok(out.includes('data-game-boxside="opp"'));
  assert.ok(out.includes('class="chip on" data-gbs="opp"'));
  assert.ok(out.includes('aria-pressed="true">롯데</button>'));
  assert.ok(out.includes('롯데 타자') && out.includes('롯데 투수'));
  assert.ok(!out.includes('두산 타자') && !out.includes('두산 투수'));
  assert.ok(out.includes('<span class="gamename">황재균</span>'), 'opponent batter plain text');
  assert.ok(out.includes('<span class="gamename">송승준</span>'), 'opponent pitcher plain text');
  const box = out.slice(out.indexOf('class="game-boxscore"'));
  assert.ok(!box.includes('class="gamelink"') && !box.includes('class="playerlink"') && !box.includes('class="gamebatter-alt"'));
  assert.ok(!box.includes('data-gamebatter=') && !box.includes('data-opp-link='), 'no links on the opponent side');
  // 송승준: 5 1/3 innings (16 outs), 3 ER -> 3*27/16 = 5.06
  assert.ok(out.includes('>5.06<'), 'ERA computed from innings/earnedRuns');
  assert.ok(out.includes('<td>5.1</td>'), 'innings pitched shown');
  vm.runInContext("gameBoxScoreSides['20150405OBLT0']='doosan'", ctx);
  assert.ok(ctx.detail(ev2015).includes('두산 타자'));
  assert.ok(!ctx.detail(ev2015).includes('롯데 타자'));
});

ok('2019 game and 2026 Futures game render opponent batter/pitcher tables with plain names', () => {
  const ctx = makeCtx(payloads);
  vm.runInContext("OPP_BOXSCORES['2019']=__p19", Object.assign(ctx, { __p19: payloads['opp-boxscores-2019.json'].games }));
  vm.runInContext("OPP_BOXSCORES['futures-2026']=__pf", Object.assign(ctx, { __pf: payloads['opp-boxscores-futures-2026.json'].games }));

  const out19 = ctx.detail(ev2019);
  assert.ok(out19.includes('aria-pressed="false">KIA</button>'));
  vm.runInContext("gameBoxScoreSides['20190604OBHT0']='opp'", ctx);
  const opp19 = ctx.detail(ev2019);
  assert.ok(opp19.includes('KIA 타자') && opp19.includes('KIA 투수'));
  assert.ok(opp19.includes('<span class="gamename">김주찬</span>'));

  // Futures: default 두산, with a 두산 | LG toggle.
  const outF = ctx.detail(evFutures);
  assert.ok(outF.includes('aria-pressed="true">두산</button>'), 'futures defaults to 두산');
  assert.ok(outF.includes('data-gbe="futures-20260320OBLG0"'));
  assert.ok(outF.includes('aria-pressed="false">LG</button>'));
  assert.ok(outF.includes('두산 타자') && outF.includes('두산 투수'));
  assert.ok(!outF.includes('LG 타자'));
  assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES).sort().join(',')", ctx), '2019,futures-2026');
  vm.runInContext("gameBoxScoreSides['futures-20260320OBLG0']='opp'", ctx);
  const oppF = ctx.detail(evFutures);
  assert.ok(oppF.includes('data-game-boxside="opp"'));
  assert.ok(oppF.includes('LG 타자') && oppF.includes('LG 투수'));
  assert.ok(oppF.includes('<span class="gamename">김현종</span>'));
  assert.ok(oppF.includes('<span class="gamename">이상영</span>'));
  assert.ok(oppF.includes('<td>5</td>'), 'futures innings shown');
  // 이상영: 5 IP, 3 ER -> 5.40
  assert.ok(oppF.includes('>5.40<'));
  const boxF = oppF.slice(oppF.indexOf('class="game-boxscore"'));
  assert.ok(!boxF.includes('class="gamelink"') && !boxF.includes('class="playerlink"'), 'futures opponent names are not linked');
  // A futures game with null stolenBases shows '—' like the Doosan table.
  vm.runInContext("gameBoxScoreSides['futures-20260415OBKT0']='opp'", ctx);
  const oppNull = ctx.detail(evFuturesNull);
  assert.ok(oppNull.includes('KT 타자') && oppNull.includes('KT 투수'));
  const minhyeok = oppNull.slice(oppNull.indexOf('<span class="gamename">김민혁</span>'));
  assert.ok(minhyeok.includes('>—<'), 'null stolenBases renders as — on the opponent table');
  // State keys are separated between KBO and Futures.
  assert.equal(vm.runInContext("gameBoxscoreStateKey({type:'kbo',kboGameId:'X'})+'|'+gameBoxscoreStateKey({type:'futures',kboGameId:'X'})", ctx), 'X|futures-X');
});

ok('cancelled, exhibition, unstarted and out-of-range games never show the toggle or fetch; Futures 2024~2025 are included', () => {
  const ctx = makeCtx(payloads);
  const cancelled = { ...evFutures, status: 'cancelled', score: null, id: 'futures-20260404OBSM0', kboGameId: '20260404OBSM0' };
  assert.ok(!ctx.detail(cancelled).includes('game-box-toggle'));
  const exhibition = { ...ev2015, id: 'kbo-20150310OBLT0', kboGameId: '20150310OBLT0', stage: '시범경기' };
  assert.ok(!ctx.detail(exhibition).includes('game-box-toggle'), 'exhibition excluded');
  const unstarted = { ...ev2015, id: 'kbo-20150406OBLT0', kboGameId: '20150406OBLT0', score: null };
  assert.ok(!ctx.detail(unstarted).includes('game-box-toggle'), 'unstarted excluded');
  const y2000 = { ...ev2015, id: 'kbo-20000405OBLT0', kboGameId: '20000405OBLT0', date: '2000-04-05' };
  assert.ok(!ctx.detail(y2000).includes('game-box-toggle'), 'pre-2001 excluded');
  const y2027 = { ...ev2015, id: 'kbo-20270405OBLT0', kboGameId: '20270405OBLT0', date: '2027-04-05' };
  assert.ok(!ctx.detail(y2027).includes('game-box-toggle'), 'post-2026 excluded');
  assert.deepEqual(ctx.__fetched, [], 'no archive fetch for excluded games');
  // Futures 2025 opens its own season file and gets the [두산 | 상대팀] toggle.
  const out25 = ctx.detail(evFutures2025);
  assert.ok(out25.includes('game-box-toggle'), 'Futures 2025 included');
  assert.ok(out25.includes('aria-pressed="true">두산</button>'));
  assert.ok(out25.includes('aria-pressed="false">LG</button>'));
  assert.deepEqual(ctx.__fetched, ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-futures-2025.json']);
  const out24 = ctx.detail(evFutures2024);
  assert.ok(out24.includes('game-box-toggle'), 'Futures 2024 included');
  assert.ok(out24.includes('aria-pressed="true">두산</button>'));
  assert.ok(out24.includes('aria-pressed="false">LG</button>'));
  assert.deepEqual(ctx.__fetched, ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-futures-2025.json', 'https://dsbrs.github.io/BEARStat/data/opp-boxscores-futures-2024.json']);
  const futures2023 = { ...evFutures2024, id: 'futures-20230320OBLG0', kboGameId: '20230320OBLG0', date: '2023-03-20' };
  assert.ok(!ctx.detail(futures2023).includes('game-box-toggle'), 'Futures scope is 2024~2026');
  const noInnings = { ...ev2015, id: 'kbo-20250928LTOB0', kboGameId: '20250928LTOB0', date: '2025-09-28', kbo: { hitters: [[{ name: 'A', teamId: 'OB' }], [{ name: 'B', teamId: 'LT' }]], pitchers: [[{ name: 'C', teamId: 'OB' }], [{ name: 'D', teamId: 'LT', result: '' }]] } };
  assert.ok(!ctx.detail(noInnings).includes('game-box-toggle'), 'incomplete pitching boxscore excluded');
  // In-range year still checks its season archive once, but the skipped game has no row.
  assert.deepEqual(ctx.__fetched.slice(2), ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-2025.json']);
});

(async () => {
  for (const fn of asyncChecks) await fn();
  console.log(`opponent boxscore archive tests passed: ${checks} checks (KBO 2001~2026 ${kboTotals.games} games, Futures 2024 96 / 2025 98 / 2026 104 games)`);
})().catch(e => { console.error(e.stack || e); process.exit(1); });
