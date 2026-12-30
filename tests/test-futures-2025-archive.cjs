// 2025 퓨처스리그 기록 아카이브(data/futures_game_records-2025-*.json)와
// 상대팀 박스스코어(data/opp-boxscores-futures-2025.json), 정적 로더, 경기 상세 [두산 | 상대팀] 토글 검증.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dataDir = path.join(root, 'data');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dataFiles = fs.readdirSync(dataDir);
const archiveName = dataFiles.find(n => /^futures_game_records-2025-[a-f0-9]{16}\.json$/.test(n));
assert.ok(archiveName, '2025 futures archive exists');
const rows = JSON.parse(fs.readFileSync(path.join(dataDir, archiveName), 'utf8'));
const archiveName2024 = dataFiles.find(n => /^futures_game_records-2024-[a-f0-9]{16}\.json$/.test(n));
assert.ok(archiveName2024, '2024 futures archive exists');
const rows2024 = JSON.parse(fs.readFileSync(path.join(dataDir, archiveName2024), 'utf8'));
const opp = JSON.parse(fs.readFileSync(path.join(dataDir, 'opp-boxscores-futures-2025.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8'));

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };
const okAsync = async (label, fn) => { try { await fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = value => S(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const finals = rows.filter(r => r.body.status === 'final');
const cancelled = rows.filter(r => r.body.status === 'cancelled');

ok('2025 archive has 121 Doosan Futures games: 98 finished + 23 cancelled, 2025-03-14 ~ 2025-09-25', () => {
  assert.equal(rows.length, 121);
  assert.equal(finals.length, 98);
  assert.equal(cancelled.length, 23);
  assert.equal(new Set(rows.map(r => r.game_id)).size, 121);
  assert.equal(rows[0].date, '2025-03-14');
  assert.equal(rows[rows.length - 1].date, '2025-09-25');
  assert.deepEqual([...new Set(rows.map(r => r.date.slice(0, 4)))], ['2025']);
  const cancelReasons = {};
  for (const r of cancelled) cancelReasons[r.body.statusText] = (cancelReasons[r.body.statusText] || 0) + 1;
  assert.equal(cancelReasons['우천취소'], 10);
  assert.equal(cancelReasons['그라운드사정'], 9);
  assert.equal(cancelReasons['폭염취소'], 2);
  assert.equal(cancelReasons['강설취소'], 1);
  assert.equal(cancelReasons['기타'], 1);
});

ok('every row keeps the futures archive shape (id, kbo ids, opp, title, homeAway, season/series)', () => {
  for (const r of rows) {
    const b = r.body;
    assert.equal(r.game_id.length, 13);
    assert.equal(b.id, 'futures-' + r.game_id);
    assert.equal(b.kboGameId, r.game_id);
    assert.equal(b.kbo.gameId, r.game_id);
    assert.equal(b.kbo.leagueId, 2);
    assert.equal(b.kbo.seriesId, 0);
    assert.equal(b.kbo.seasonId, 2025);
    assert.equal(b.kbo.parserVersion, 'futures-2.0.0');
    assert.ok(b.kbo.sourceUrl.includes('BoxScore.aspx?gameId=' + r.game_id));
    assert.equal(b.type, 'futures');
    assert.equal(b.source, 'futures');
    assert.equal(b.stage, '');
    assert.equal(b.title, '두산 vs ' + b.opp);
    assert.ok(['home', 'away'].includes(b.homeAway));
    assert.ok(['LG', 'SSG', 'KT', 'NC', '롯데', '삼성', 'KIA', '한화', '상무', '고양', '울산'].includes(b.opp), b.opp);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(b.date));
  }
});

ok('participant teams are away-first and Doosan (OB) sides match the top-level batting/pitching', () => {
  for (const r of rows) {
    const b = r.body;
    if (b.status !== 'final') continue;
    const away = b.kbo.hitters[0][0].teamId, home = b.kbo.hitters[1][0].teamId;
    assert.ok(away !== 'OB' ? home === 'OB' : away === 'OB', r.game_id + ': Doosan must be one side');
    assert.equal(b.homeAway, home === 'OB' ? 'home' : 'away');
    const obIdx = home === 'OB' ? 1 : 0;
    assert.equal(b.kbo.pitchers[0][0].teamId, away);
    assert.equal(b.kbo.pitchers[1][0].teamId, home);
    assert.deepEqual(b.batting, b.kbo.hitters[obIdx]);
    assert.deepEqual(b.pitching, b.kbo.pitchers[obIdx]);
    assert.ok(b.batting.length > 0 && b.pitching.length > 0);
    assert.ok(b.kbo.hitters[1 - obIdx].every(p => p.teamId !== 'OB'));
    assert.ok(b.kbo.pitchers[1 - obIdx].every(p => p.teamId !== 'OB'));
  }
});

ok('pitcher/batter rows carry numeric stats and decisions belong to the right side', () => {
  const sum = (list, key) => list.reduce((acc, p) => acc + p[key], 0);
  let obBatCount = 0, obPitCount = 0, oppBatCount = 0, oppPitCount = 0, nullSteals = 0;
  for (const r of rows) {
    const b = r.body;
    if (b.status !== 'final') continue;
    const obIdx = b.homeAway === 'home' ? 1 : 0;
    const oppHitters = b.kbo.hitters[1 - obIdx], oppPitchers = b.kbo.pitchers[1 - obIdx];
    obBatCount += b.batting.length; obPitCount += b.pitching.length;
    oppBatCount += oppHitters.length; oppPitCount += oppPitchers.length;
    assert.ok(Number.isInteger(b.score.d) && Number.isInteger(b.score.v));
    assert.equal(sum(b.batting, 'hits'), b.kbo.teamHits.d, r.game_id + ' Doosan hits');
    assert.equal(sum(oppHitters, 'hits'), b.kbo.teamHits.v, r.game_id + ' opponent hits');
    assert.equal(b.hits.split(', ').filter(Boolean).length, sum(b.batting, 'hits'));
    for (const side of [b.batting, oppHitters]) {
      for (const p of side) {
        for (const k of ['atBats', 'hits', 'doubles', 'triples', 'homeRuns', 'walks', 'hitByPitch', 'intentionalWalks', 'runs', 'rbi', 'order']) {
          assert.ok(Number.isInteger(p[k]) && p[k] >= 0, `${r.game_id} ${p.name} ${k}`);
        }
        assert.ok(p.stolenBases === null || (Number.isInteger(p.stolenBases) && p.stolenBases >= 0));
        if (p.stolenBases === null) nullSteals++;
        assert.ok(p.doubles + p.triples + p.homeRuns <= p.hits, `${r.game_id} ${p.name} extra-base hits > hits`);
        assert.ok(p.order >= 1 && p.order <= 9, `${r.game_id} ${p.name} order`);
      }
    }
    for (const side of [b.pitching, oppPitchers]) {
      for (const p of side) {
        assert.ok(S(p.innings) !== '', `${r.game_id} ${p.name} innings`);
        for (const k of ['hits', 'homeRuns', 'fourBalls', 'strikeouts', 'runs', 'earnedRuns', 'pitches', 'battersFaced', 'atBatsAgainst']) {
          assert.ok(Number.isInteger(p[k]) && p[k] >= 0, `${r.game_id} ${p.name} ${k}`);
        }
        assert.ok(p.walks === null && p.hitByPitch === null);
        assert.ok(p.era === null || Number.isFinite(p.era));
        assert.ok(['', '승', '패', '세', '홀드', '무'].includes(p.result), `${r.game_id} ${p.name} result ${p.result}`);
      }
    }
    // decisions: doosanDecisions keeps only Doosan players; top-level copies the scorebook result.
    const obHitterNames = new Set(b.batting.map(p => p.name));
    const obPitcherNames = new Set(b.pitching.map(p => p.name));
    const d = b.kbo.doosanDecisions;
    for (const field of ['winP', 'loseP', 'saveP', 'holdP']) {
      if (d[field]) for (const n of d[field].split(', ')) assert.ok(obPitcherNames.has(n), `${r.game_id} ${field} ${n}`);
    }
    if (d.gwRbi) assert.ok(obHitterNames.has(d.gwRbi), `${r.game_id} gwRbi ${d.gwRbi}`);
    assert.ok(b.starter === '' || b.pitching.some(p => p.name === b.starter && p.starter));
    assert.ok(b.oppStarter === '' || oppPitchers.some(p => p.name === b.oppStarter && p.starter));
    assert.ok(b.kbo.etc && Object.hasOwn(b.kbo.etc, '심판') && Object.hasOwn(b.kbo.etc, '결승타'));
    assert.equal(b.kbo.gameWinningHit, b.kbo.etc['결승타']);
    if (b.kbo.etc['결승타'] === '없음') assert.equal(b.gwRbi, '');
    assert.ok(Array.isArray(b.hrEntries));
    for (const h of b.hrEntries) {
      assert.ok(h.player && Number.isInteger(h.inning) && h.inning >= 1 && Number.isInteger(h.runs) && h.runs >= 1);
      assert.ok(b.homeRuns.includes(`${h.player} ${h.inning}회 ${h.runs}점`));
    }
    if (!b.kbo.etc['홈런']) assert.equal(b.homeRuns, '');
  }
  assert.equal(obBatCount, 1300);
  assert.equal(obPitCount, 532);
  assert.equal(oppBatCount, 1300);
  assert.equal(oppPitCount, 510);
  assert.equal(nullSteals, 2);
});

ok('cancelled games carry no score/boxscore and keep the KBO cancellation reason', () => {
  for (const r of cancelled) {
    const b = r.body;
    assert.equal(b.status, 'cancelled');
    assert.equal(b.score, null);
    assert.deepEqual(b.batting, []);
    assert.deepEqual(b.pitching, []);
    assert.deepEqual(b.hrEntries, []);
    assert.ok(b.statusText);
    assert.ok(!Object.hasOwn(b.kbo, 'hitters'));
    assert.ok(!Object.hasOwn(b.kbo, 'pitchers'));
  }
});

ok('opp-boxscores-futures-2025.json covers the 98 finished games and matches the source rows', () => {
  assert.equal(opp.schemaVersion, 1);
  assert.equal(opp.season, 2025);
  assert.equal(opp.league, 'futures');
  assert.equal(opp.generatedAt, '2026-12-29');
  assert.equal(opp.count, 98);
  assert.deepEqual(Object.keys(opp.games).sort(), finals.map(r => r.game_id).sort());
  const byId = Object.fromEntries(rows.map(r => [r.game_id, r.body]));
  let batters = 0, pitchers = 0;
  for (const [gid, g] of Object.entries(opp.games)) {
    const b = byId[gid];
    const obIdx = b.homeAway === 'home' ? 1 : 0;
    const oppHitters = b.kbo.hitters[1 - obIdx], oppPitchers = b.kbo.pitchers[1 - obIdx];
    assert.equal(g.date, b.date);
    assert.equal(g.opp, b.opp);
    assert.equal(g.homeAway, b.homeAway);
    assert.equal(g.stage, '');
    assert.equal(g.oppTeamId, oppHitters[0].teamId);
    assert.equal(g.batting.length, oppHitters.length, gid + ' batters');
    assert.equal(g.pitching.length, oppPitchers.length, gid + ' pitchers');
    assert.deepEqual(g.batting.map(p => p.name), oppHitters.map(p => p.name));
    assert.deepEqual(g.pitching.map(p => p.name), oppPitchers.map(p => p.name));
    for (const p of g.pitching) assert.ok(S(p.innings) !== '');
    batters += g.batting.length; pitchers += g.pitching.length;
  }
  assert.equal(batters, 1300);
  assert.equal(pitchers, 510);
  const home = opp.games['20250314LGOB0'];
  assert.equal(home.opp, 'LG');
  assert.equal(home.homeAway, 'home');
  assert.equal(home.batting[0].name, '김현종');
  assert.equal(home.pitching[0].name, '김주온');
  assert.equal(home.pitching[0].innings, '6');
  // a 0-inning pitcher's dashes stay null
  assert.equal(opp.games['20250510OBSS2'].pitching.find(p => p.name === '진희성').innings, '0');
  assert.equal(opp.games['20250510OBSS2'].pitching.find(p => p.name === '진희성').walks, null);
  for (const g of Object.values(opp.games)) assert.ok(S(g.date).startsWith('2025'));
  assert.ok(!dataFiles.some(n => /^opp-boxscores-futures-(all|history)/.test(n)));
});

ok('2025 archive stays outside manifest.json so the Supabase public export cannot collide with it', () => {
  assert.equal(manifest.tables.futures_game_records.count, 127);
  assert.equal(manifest.tables.futures_game_records.shards.length, 1);
  assert.match(manifest.tables.futures_game_records.shards[0].file, /^futures_game_records-2026-2ae8672d31b00984\.json$/);
  assert.ok(!manifest.tables.futures_game_records.shards.some(s => s.file === archiveName));
  const futuresShards = JSON.stringify(manifest.tables.futures_game_records);
  assert.ok(!futuresShards.includes('2025'), 'futures manifest stays 2026-only');
});

// ---- static loader (vm) ----
const loaderStart = html.indexOf('const FUTURES_STATIC_SOURCES=');
const loaderEnd = html.indexOf('async function loadFuturesProgress(){', loaderStart);
assert.ok(loaderStart > 0 && loaderEnd > loaderStart, 'static futures loader found');
const loaderSrc = html.slice(loaderStart, loaderEnd);
assert.ok(loaderSrc.includes(archiveName), 'loader points to the content-addressed 2025 file');
assert.ok(html.includes('()=>loadFuturesStaticArchive(),'));

function makeLoader(fetchImpl) {
  const ctx = vm.createContext({
    S, URL, location: { href: 'https://dsbrs.github.io/BEARStat/' }, AbortSignal,
    fetch: fetchImpl,
    rerender: () => { ctx.__rerenders = (ctx.__rerenders || 0) + 1; },
    futuresEvent: row => (row && row.body && row.body.type === 'futures' && row.body.kbo && row.body.kbo.parserVersion) ? row.body : null,
  });
  vm.runInContext(loaderSrc, ctx);
  return ctx;
}

(async () => {
  await okAsync('static loader fetches the 2024 and 2025 archives once, validates count/season, and exposes 248 events', async () => {
    const fetched = [];
    const ctx = makeLoader(url => {
      fetched.push(String(url));
      const u = String(url);
      return Promise.resolve({ ok: true, json: () => Promise.resolve(u.endsWith(archiveName2024) ? rows2024 : rows) });
    });
    const events = await ctx.loadFuturesStaticArchive();
    assert.equal(events.length, 248);
    assert.deepEqual(fetched, ['https://dsbrs.github.io/BEARStat/data/' + archiveName2024, 'https://dsbrs.github.io/BEARStat/data/' + archiveName]);
    assert.equal(vm.runInContext('FUTURES_STATIC_EVENTS.length', ctx), 248);
    assert.equal(vm.runInContext('FUTURES_STATIC_DONE', ctx), true);
    assert.ok(ctx.__rerenders >= 1);
    await ctx.loadFuturesStaticArchive();
    assert.equal(fetched.length, 2, 'second call reuses the loaded archive');
    assert.equal(events.filter(e => e.status === 'final').length, 194);
    assert.equal(events.filter(e => e.status === 'cancelled').length, 54);
    assert.equal(events[0].id, 'futures-20240326OBLG0');
    assert.equal(events.find(e => e.date === '2025-03-14').id, 'futures-20250314LGOB0');
  });

  await okAsync('static loader rejects a truncated or wrong-season payload without marking itself done', async () => {
    let fetched = 0;
    const ctx = makeLoader(() => {
      fetched++;
      return Promise.resolve({ ok: true, json: () => Promise.resolve(rows.slice(0, 120)) });
    });
    const events = await ctx.loadFuturesStaticArchive();
    assert.equal(events.length, 0);
    assert.equal(vm.runInContext('FUTURES_STATIC_DONE', ctx), false);
    assert.equal(fetched, 2);
    const wrongSeason = rows.map(r => ({ ...r, date: r.date.replace('2025', '2024'), body: { ...r.body, date: r.body.date.replace('2025', '2024'), kbo: { ...r.body.kbo, seasonId: 2024 } } }));
    const ctx2 = makeLoader(() => Promise.resolve({ ok: true, json: () => Promise.resolve(wrongSeason) }));
    assert.equal((await ctx2.loadFuturesStaticArchive()).length, 0);
  });

  // ---- detail() rendering + lazy opp-boxscore fetch (same harness as the KBO/Futures archive test) ----
  const detailSrc = html.slice(html.indexOf('function detail(e){'), html.indexOf('function gamePitchingTable(e){'));
  const pitchSrc = html.slice(html.indexOf('function gamePitchingTable(e){'), html.indexOf('function batterTable('));
  const batterSrc = html.slice(html.indexOf('function batterTable('), html.indexOf('function seriesBattingForGame('));
  assert.ok(detailSrc.includes('function detail(e){') && detailSrc.includes('function ensureOppBoxscores(key){'));

  function makeCtx(payloads = {}) {
    const fetched = [];
    const ctx = vm.createContext({
      S, esc,
      hasScore: e => { const c = e && e.score; if (!c) return false; const a = S(c.d), b = S(c.v); return a !== '' && b !== '' && !isNaN(+a) && !isNaN(+b); },
      isCancelled: e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason)),
      isOpeningDayGame: () => false, openingDayBadgeHTML: () => '', bearsTeamNameForEvent: () => '두산베어스',
      teamDisplayName: value => S(value) || '', starterDisplayName: value => S(value),
      gamePlayerLinkHTML: (e, name) => `<button class="playerlink" data-gameplayer="${esc(name)}">${esc(name)}</button>`,
      opponentMatchupLinkHTML: (e, name) => `<button class="opplink" data-opp-link="${esc(name)}">${esc(name)}</button>`,
      parseHrEntries: () => [], gameVideoLinks: () => [], resultBearHTML: () => '', gameLineupHTML: () => [],
      rescheduleNoticeHTML: () => '', cancellationMessage: () => '취소 경기',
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
      location: { href: 'https://dsbrs.github.io/BEARStat/#/' }, URL,
      fetch: url => {
        const u = String(url); fetched.push(u);
        const name = u.split('/').pop();
        const payload = typeof payloads === 'function' ? payloads(name, u) : payloads[name];
        if (payload === undefined) return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
        return Promise.resolve({ ok: true, json: () => Promise.resolve(payload) });
      },
      rerender: () => { ctx.__rerenders = (ctx.__rerenders || 0) + 1; },
      openIds: new Set(['open-game'])
    });
    vm.runInContext(detailSrc + '\n' + pitchSrc + '\n' + batterSrc, ctx);
    ctx.__fetched = fetched;
    return ctx;
  }

  const evHome = { ...finals[0].body, id: 'futures-' + finals[0].game_id, type: 'futures' }; // 20250314LGOB0 (home, vs LG)
  const evCancelled = { ...cancelled[0].body, id: 'futures-' + cancelled[0].game_id, type: 'futures' };
  const ev2023 = { ...evHome, id: 'futures-20230314LGOB0', kboGameId: '20230314LGOB0', kbo: { ...evHome.kbo, gameId: '20230314LGOB0' }, date: '2023-03-14' };

  await okAsync('2025 game detail defaults to 두산, then the [두산 | LG] toggle renders opponent tables as plain text', async () => {
    const ctx = makeCtx({ 'opp-boxscores-futures-2025.json': opp });
    const out = ctx.detail(evHome);
    assert.ok(out.includes('class="seg-toggle game-box-toggle"'));
    assert.ok(out.includes('aria-pressed="true">두산</button>'));
    assert.ok(out.includes('aria-pressed="false">LG</button>'));
    assert.ok(out.includes('data-gbe="futures-20250314LGOB0"'));
    assert.ok(out.includes('두산 타자') && out.includes('두산 투수'));
    assert.ok(!out.includes('LG 타자'));
    assert.deepEqual(ctx.__fetched, ['https://dsbrs.github.io/BEARStat/data/opp-boxscores-futures-2025.json']);
    await ctx.ensureOppBoxscores('futures-2025');
    assert.equal(vm.runInContext("Object.keys(OPP_BOXSCORES['futures-2025']).length", ctx), 98);
    ctx.detail(evHome);
    assert.equal(ctx.__fetched.length, 1, 'second view of the same game does not refetch');
    vm.runInContext("gameBoxScoreSides['futures-20250314LGOB0']='opp'", ctx);
    const oppOut = ctx.detail(evHome);
    assert.ok(oppOut.includes('data-game-boxside="opp"'));
    assert.ok(oppOut.includes('aria-pressed="true">LG</button>'));
    assert.ok(oppOut.includes('LG 타자') && oppOut.includes('LG 투수'));
    assert.ok(!oppOut.includes('두산 타자'));
    assert.ok(oppOut.includes('<span class="gamename">김현종</span>'), 'opponent batter name is plain text');
    assert.ok(oppOut.includes('<span class="gamename">김주온</span>'), 'opponent pitcher name is plain text');
    // 김주온: 6 IP (18 outs), 1 ER -> 1.50
    assert.ok(oppOut.includes('>1.50<'));
    assert.ok(oppOut.includes('<td>6</td>'));
    const box = oppOut.slice(oppOut.indexOf('class="game-boxscore"'));
    assert.ok(!box.includes('class="gamelink"') && !box.includes('class="playerlink"') && !box.includes('class="gamebatter-alt"'));
    assert.ok(!box.includes('data-gamebatter=') && !box.includes('data-opp-link='), 'no links on the opponent side');
    vm.runInContext("gameBoxScoreSides['futures-20250314LGOB0']='doosan'", ctx);
    assert.ok(ctx.detail(evHome).includes('두산 타자'));
    assert.ok(!ctx.detail(evHome).includes('LG 타자'));
  });

  await okAsync('cancelled 2025 games and pre-2024 futures games never show the toggle or fetch', async () => {
    const ctx = makeCtx({ 'opp-boxscores-futures-2025.json': opp });
    assert.equal(evCancelled.status, 'cancelled');
    assert.ok(!ctx.detail(evCancelled).includes('game-box-toggle'));
    assert.ok(!ctx.detail(ev2023).includes('game-box-toggle'));
    assert.deepEqual(ctx.__fetched, [], 'no archive fetch for excluded games');
  });

  await okAsync('2025 game without a saved opp row falls back to its own kbo boxscore', async () => {
    const ctx = makeCtx({ 'opp-boxscores-futures-2025.json': { schemaVersion: 1, season: 2025, league: 'futures', games: {} } });
    const out = ctx.detail(evHome);
    assert.ok(out.includes('game-box-toggle') && out.includes('aria-pressed="false">LG</button>'));
    await ctx.ensureOppBoxscores('futures-2025');
    vm.runInContext("gameBoxScoreSides['futures-20250314LGOB0']='opp'", ctx);
    const oppOut = ctx.detail(evHome);
    assert.ok(oppOut.includes('LG 타자') && oppOut.includes('<span class="gamename">김현종</span>'));
  });

  console.log(`futures 2025 archive tests passed: ${checks} checks (121 games: 98 finished, 23 cancelled; opp 98 games / 1300 batters / 510 pitchers; static loader also loads 2024 127 games)`);
})().catch(e => { console.error(e.stack || e); process.exit(1); });
