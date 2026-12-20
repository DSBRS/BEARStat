const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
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

function constSource(name) {
  const re = new RegExp('\\nconst ' + name + '\\s*=');
  const m = re.exec(html);
  assert.ok(m, 'const found: ' + name);
  const start = m.index + 1;
  let i = html.indexOf('=', start) + 1, depth = 0, quote = null;
  while (i < html.length) {
    const c = html[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && depth === 0) return html.slice(start, i + 1);
    i++;
  }
  throw new Error('unterminated ' + name);
}

const S = value => value == null ? '' : String(value).trim();
const recordNumber = (p, keys) => { for (const k of keys) if (p && p[k] !== undefined && p[k] !== null && p[k] !== '') return +p[k]; return null; };
const ipOuts = value => {
  const text = String(value ?? '').trim(); if (!text) return null;
  if (text.includes('/')) { const parts = text.split(/\s+/); if (parts.length === 1) { const [a, b] = parts[0].split('/'); return Math.round(+a * 3 / +b); } const [w, f] = [parts[0], parts[1].split('/')]; return +w * 3 + Math.round(+f[0] * 3 / +f[1]); }
  return Math.round(+text * 3);
};

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

ok('POSTSEASON_BASELINE holds 1982~2009 KBO official OB postseason totals per stage', () => {
  const ctx = vm.createContext({});
  vm.runInContext(constSource('POSTSEASON_BASELINE'), ctx);
  const B = vm.runInContext('POSTSEASON_BASELINE', ctx);
  assert.equal(B.throughYear, 2009);
  assert.ok(B.source.includes('koreabaseball.com'));
  for (const stage of ['all', '3', '5', '7']) for (const role of ['hitter', 'pitcher']) assert.ok(B.stages[stage][role] && Object.keys(B.stages[stage][role]).length > 0, stage + ' ' + role);
  // 'all' must equal the sum of 준플레이오프(3) + 플레이오프(5) + 한국시리즈(7).
  for (const role of ['hitter', 'pitcher']) {
    for (const [name, all] of Object.entries(B.stages.all[role])) {
      for (const key of Object.keys(all)) {
        const sum = ['3', '5', '7'].reduce((acc, st) => acc + (B.stages[st][role][name]?.[key] || 0), 0);
        assert.equal(all[key], sum, name + '.' + key);
      }
    }
  }
  // Spot check against KBO record room totals (김동주 한국시리즈 through 2009, 황태환 1982 KS/PO).
  assert.deepEqual({ ...B.stages['7'].hitter['김동주'] }, { g: 21, pa: 88, ab: 75, hit: 27, d2: 7, d3: 0, hr: 1, rbi: 11, sb: 2, cs: 0, bb: 10, hbp: 2, strikeouts: 11, gdp: 2, errors: 6, runs: 10, tb: 37 });
  assert.deepEqual({ ...B.stages.all.hitter['김동주'] }, { g: 66, pa: 285, ab: 237, hit: 65, d2: 10, d3: 0, hr: 6, rbi: 31, sb: 4, cs: 0, bb: 39, hbp: 5, strikeouts: 48, gdp: 3, errors: 11, runs: 31, tb: 93 });
  assert.deepEqual({ ...B.stages.all.pitcher['박철순'] }, { g: 6, cg: 1, sho: 0, w: 2, l: 0, s: 2, h: 0, tbf: 111, ipOuts: 82, hits: 23, homeRuns: 1, bb: 11, hbp: 0, strikeouts: 14, runs: 9, er: 8 });
  assert.equal(B.stages.all.hitter['김현수'].g, 29, '2001~2009 only; 2010+ games are added separately');
  assert.equal(B.stages.all.hitter['양의지'], undefined, 'debut after 2009');
});

function careerContext(role, games, roster) {
  const ctx = vm.createContext({
    S, recordNumber, names: v => S(v).split(/[,，、\n]+/).map(x => x.trim()).filter(Boolean),
    recKind: role, recScope: 'career', recSeason: 'postseason', recPostStage: 'all',
    TODAY: new Date(2026, 11, 19), TS: '2026-12-19',
    Repo: { all: () => games },
    regularCareerGames: post => post ? games : [],
    rosterForYear: () => roster || [],
    CAREER_BASELINES: {}, baselineKey: (r, n, s) => r + ':' + n + ':' + s,
    careerCatalog: () => ({ players: [], baselineYear: 2025 }),
    resolvedCareerBaseline: () => null,
    careerRates: () => ({}),
    CAREER_INPUT_FIELDS: {
      hitter: ['g', 'pa', 'ab', 'runs', 'hit', 'd2', 'd3', 'hr', 'tb', 'rbi', 'sb', 'cs', 'bb', 'hbp', 'strikeouts', 'gdp', 'errors', 'sf'].map(key => ({ key, label: key })),
      pitcher: ['g', 'cg', 'sho', 'w', 'l', 's', 'h', 'tbf', 'ipOuts', 'hits', 'homeRuns', 'bb', 'hbp', 'strikeouts', 'runs', 'er'].map(key => ({ key, label: key }))
    },
    CAREER_GAME_FIELDS: {
      hitter: { runs: ['runs'], rbi: ['rbi'], sb: ['stolenBases', 'sb'], cs: ['caughtStealing', 'cs'], strikeouts: ['strikeouts', 'strikeOuts', 'so'], gdp: ['groundedIntoDoublePlay', 'gdp'], errors: ['errors'] },
      pitcher: { tbf: ['battersFaced', 'tbf'], hits: ['hits'], homeRuns: ['homeRuns'], strikeouts: ['strikeouts'], runs: ['runs'], er: ['earnedRuns', 'er'], cg: ['completeGames', 'cg'], sho: ['shutouts', 'sho'] }
    },
    opsBattingLine: (e, a) => ({ ab: a.atBats ?? null, hit: a.hits ?? null, d2: a.doubles ?? null, d3: a.triples ?? null, hr: a.homeRuns ?? null, tb: (a.hits || 0) + (a.doubles || 0) + 2 * (a.triples || 0) + 3 * (a.homeRuns || 0), bb: a.walks ?? null, hbp: a.hitByPitch ?? null, sf: a.sacrificeFlies ?? null }),
    battingDoublePlays: () => null,
    careerBoxExtras: () => ({ strikeouts: null, cs: null, errors: 0 }),
    careerPitcherBoxExtras: (e, name) => ({ hbp: null, cg: 0, sho: 0 }),
    careerPlateAppearances: (e, a) => (a.atBats || 0) + (a.walks || 0) + (a.hitByPitch || 0) + (a.intentionalWalks || 0),
    appearanceOuts: a => ipOuts(a.innings)
  });
  vm.runInContext(constSource('POSTSEASON_BASELINE') + '\n' + functionSource('postseasonBaselineMap') + '\n' + functionSource('bearsCareerAppearanceNames') + '\n' + functionSource('personalRegularCareerRows'), ctx);
  return ctx;
}

const historicalScoreOnly = { type: 'kbo', date: '1982-10-09', kboGameId: '19821009SSOB0', stage: '한국시리즈', seriesId: 7, kbo: { seriesId: 7 }, status: 'final', score: { d: 7, v: 6 }, batting: [], pitching: [] };
const scoreOnly2012 = { type: 'kbo', date: '2012-10-08', kboGameId: '20121008LTOB0', stage: '준플레이오프', seriesId: 3, kbo: { seriesId: 3 }, status: 'final', score: { d: 5, v: 8 }, batting: [], pitching: [] };
const game2010 = {
  type: 'kbo', date: '2010-10-07', kboGameId: '20101007OBSS0', stage: '플레이오프', kbo: { seriesId: 5 }, status: 'final', score: { d: 5, v: 6 }, pitching: [], manualOverride: false,
  batting: [
    { name: '김동주', atBats: 4, hits: 2, doubles: 1, triples: 0, homeRuns: 0, runs: 1, rbi: 2, walks: 1, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0 },
    { name: '신인선수', atBats: 3, hits: 1, doubles: 0, triples: 0, homeRuns: 1, runs: 1, rbi: 1, walks: 0, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0 }
  ]
};

ok('postseason career rows add 1982~2009 official baseline to 2010+ box scores and ignore score-only historical games', () => {
  const ctx = careerContext('hitter', [historicalScoreOnly, scoreOnly2012, game2010], [{ n: '현역선수', t: 'hitter' }]);
  const rows = ctx.personalRegularCareerRows('hitter', true);
  const byName = Object.fromEntries(rows.map(r => [r.n, r]));
  assert.ok(!byName['현역선수'], 'players without any postseason appearance are hidden');
  const kim = byName['김동주'];
  assert.ok(kim, 'baseline + 2010 participant present');
  assert.equal(kim.stats.g, 67);
  assert.equal(kim.stats.pa, 285 + 5);
  assert.equal(kim.stats.ab, 237 + 4);
  assert.equal(kim.stats.hit, 65 + 2);
  assert.equal(kim.stats.d2, 10 + 1);
  assert.equal(kim.stats.hr, 6);
  assert.equal(kim.stats.tb, 93 + 3);
  assert.equal(kim.stats.rbi, 31 + 2);
  assert.equal(kim.stats.runs, 31 + 1);
  assert.equal(kim.stats.bb, 39 + 1);
  assert.equal(kim.stats.sf, null, 'fields without official baseline stay unverified');
  assert.equal(kim.baselineYear, 2009);
  assert.equal(kim.missingBaseline, false);
  const rookie = byName['신인선수'];
  assert.ok(rookie, '2010+ only player present');
  assert.equal(rookie.stats.g, 1); assert.equal(rookie.stats.ab, 3); assert.equal(rookie.stats.hit, 1); assert.equal(rookie.stats.hr, 1); assert.equal(rookie.stats.tb, 4);
  const yoon = byName['윤동균'];
  assert.ok(yoon, '1982~2009 baseline-only player present');
  assert.equal(yoon.stats.g, 15); assert.equal(yoon.stats.hit, 18); assert.equal(yoon.stats.runs, 12);
  assert.ok(rows.every(r => r.stats.hit !== null), 'missing box score games (1982 score-only, 2012 uncollected) never wipe totals to null');
});

ok('postseason pitcher rows use official baselines and 2010+ pitching lines', () => {
  const game = {
    type: 'kbo', date: '2010-10-07', kboGameId: '20101007OBSS0', stage: '플레이오프', kbo: { seriesId: 5, doosanDecisions: { winP: '이혜천', loseP: '', saveP: '', holdP: '' } }, status: 'final', score: { d: 5, v: 6 }, batting: [], manualOverride: false,
    pitching: [{ name: '이혜천', innings: '5 1/3', hits: 4, homeRuns: 0, walks: 2, strikeouts: 5, runs: 1, earnedRuns: 1, battersFaced: 22, starter: true, result: '승' }]
  };
  const ctx = careerContext('pitcher', [{ ...historicalScoreOnly, batting: [], pitching: [] }, game], [{ n: '현역투수', t: 'pitcher' }]);
  const rows = ctx.personalRegularCareerRows('pitcher', true);
  const byName = Object.fromEntries(rows.map(r => [r.n, r]));
  assert.ok(!byName['현역투수']);
  const lee = byName['이혜천'];
  assert.ok(lee);
  assert.equal(lee.stats.g, 42); assert.equal(lee.stats.w, 6); assert.equal(lee.stats.ipOuts, 137 + 16);
  assert.equal(lee.stats.hits, 41 + 4); assert.equal(lee.stats.strikeouts, 39 + 5); assert.equal(lee.stats.bb, 23 + 2);
  assert.equal(lee.stats.runs, 28 + 1); assert.equal(lee.stats.er, 18 + 1);
  const park = byName['박철순'];
  assert.ok(park, 'baseline-only pitcher present');
  assert.equal(park.stats.g, 6); assert.equal(park.stats.s, 2); assert.equal(park.stats.ipOuts, 82);
  assert.ok(rows.every(r => r.stats.g > 0));
});

ok('postseason baseline map follows the stage filter and 통합 uses all postseason stages', () => {
  const ctx = careerContext('hitter', [], []);
  ctx.recSeason = 'postseason'; ctx.recPostStage = '5';
  assert.equal(ctx.postseasonBaselineMap('hitter')['김동주'].g, 35);
  ctx.recPostStage = '7';
  assert.equal(ctx.postseasonBaselineMap('hitter')['김동주'].g, 21);
  ctx.recPostStage = '4';
  assert.deepEqual({ ...ctx.postseasonBaselineMap('hitter') }, {});
  ctx.recSeason = 'all'; ctx.recPostStage = '5';
  assert.equal(ctx.postseasonBaselineMap('hitter')['김동주'].g, 66);
});

ok('recordPostStageMatches trusts kbo.seriesId over a stale stage label', () => {
  const ctx = vm.createContext({
    S, recSeason: 'postseason', recPostStage: '3',
    RECORD_POST_STAGES: [['all', '전체'], ['4', '와일드카드'], ['3', '준플레이오프'], ['5', '플레이오프'], ['7', '한국시리즈']]
  });
  vm.runInContext(functionSource('recordPostStageMatches'), ctx);
  assert.equal(ctx.recordPostStageMatches({ stage: '한국시리즈', kbo: { seriesId: 3 } }), true);
  assert.equal(ctx.recordPostStageMatches({ stage: '한국시리즈', kbo: { seriesId: 7 } }), false);
  assert.equal(ctx.recordPostStageMatches({ stage: '준플레이오프' }), true, 'label fallback for events without seriesId');
  assert.equal(ctx.recordPostStageMatches({ stage: '한국시리즈' }), false);
  ctx.recPostStage = '7';
  assert.equal(ctx.recordPostStageMatches({ stage: '한국시리즈', kbo: { seriesId: 3 } }), false);
  assert.equal(ctx.recordPostStageMatches({ stage: '한국시리즈', kbo: { seriesId: 7 } }), true);
  ctx.recSeason = 'all'; ctx.recPostStage = '3';
  assert.equal(ctx.recordPostStageMatches({ stage: '한국시리즈', kbo: { seriesId: 7 } }), true);
});

ok('kbo_game_records archive: manifest hashes, series stages, and the 2013 playoff games', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'data/manifest.json'), 'utf8'));
  const table = manifest.tables.kbo_game_records;
  let total = 0; const postseason = {}; const allIds = new Set();
  for (const shard of table.shards) {
    assert.match(shard.file, /^kbo_game_records-(\d{4})-[0-9a-f]{16}\.json$/);
    const bytes = fs.readFileSync(path.join(root, 'data', shard.file));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), shard.sha256, 'sha256 ' + shard.file);
    const rows = JSON.parse(bytes.toString('utf8'));
    assert.equal(rows.length, shard.count, 'count ' + shard.file);
    total += rows.length;
    for (const row of rows) {
      allIds.add(row.game_id);
      const b = row.body, series = b.kbo?.seriesId;
      if ([3, 4, 5, 7].includes(series)) {
        const expected = { 3: '준플레이오프', 4: '와일드카드', 5: '플레이오프', 7: '한국시리즈' }[series];
        assert.equal(b.stage, expected, row.game_id + ' stage matches seriesId');
        postseason[row.game_id] = b;
      }
    }
  }
  assert.equal(total, table.count);
  assert.equal(table.count, 3766);
  const scored = Object.values(postseason).filter(b => b.score);
  assert.equal(scored.length, 94, '94 OB postseason box-score games 2010~2026 (KBO official schedule)');
  for (const [id, score] of [['20131016OBLG0', { d: 4, v: 2 }], ['20131017OBLG0', { d: 0, v: 2 }], ['20131019LGOB0', { d: 5, v: 4 }], ['20131020LGOB0', { d: 5, v: 1 }]]) {
    const b = postseason[id];
    assert.ok(b, 'missing 2013 PO game added: ' + id);
    assert.equal(b.stage, '플레이오프');
    assert.equal(b.kbo.seriesId, 5);
    assert.deepEqual(b.score, score);
    assert.ok(b.batting.length > 0 && b.pitching.length > 0, 'box score present ' + id);
  }
  assert.ok(allIds.has('20131016OBLG0') && allIds.has('20131017OBLG0') && allIds.has('20131019LGOB0') && allIds.has('20131020LGOB0'));
  // No 준플레이오프 game remains labeled 한국시리즈 anywhere (events archive included).
  for (const shard of manifest.tables.events.shards) {
    for (const row of JSON.parse(fs.readFileSync(path.join(root, 'data', shard.file), 'utf8'))) {
      const b = row.body;
      if (b.type === 'kbo' && [3, 4, 5, 7].includes(b.seriesId)) {
        assert.equal(b.stage, { 3: '준플레이오프', 4: '와일드카드', 5: '플레이오프', 7: '한국시리즈' }[b.seriesId], row.id);
      }
    }
  }
});

ok('repository conventions', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n<!DOCTYPE html>'));
  assert.ok(!html.includes('\r'));
});

console.log(`postseason career: ${checks} checks passed`);
