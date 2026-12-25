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

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

function functionSource(name) {
  const lines = html.split('\n');
  const start = lines.findIndex(line => line.startsWith('function ' + name + '('));
  assert.ok(start >= 0, 'function found: ' + name);
  if (lines[start].endsWith('}')) return lines[start];
  const close = lines.findIndex((line, i) => i > start && line === '}');
  assert.ok(close > start, 'function close found: ' + name);
  return lines.slice(start, close + 1).join('\n');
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

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

ok('date range UI hooks exist and records() enters the range view', () => {
  for (const hook of ['data-recordrange', 'data-range-start', 'data-range-end', 'data-rangepreset', 'data-rangeapply', 'data-rangereset']) {
    assert.ok(html.includes(hook), hook);
  }
  assert.ok(functionSource('records').includes('if(recRange.active)return recordsDateRangeView();'));
  assert.ok(functionSource('recordTableStart').includes('minNameWidth'));
  assert.ok(functionSource('recordTabs').includes('dateRangeEntryHTML()'));
  assert.ok(html.includes('${recordScopeTabs()}${careerRosterBasisNote()}${dateRangeEntryHTML()}'));
});

ok('date range panel stacks date inputs on mobile and drops the helper hint', () => {
  const panel = functionSource('dateRangePanelHTML');
  assert.ok(panel.includes('<div class="range-year-field"><span class="range-field-label">기준 연도</span>${recordYearMenu()}</div>'));
  assert.ok(panel.includes('<div class="range-dates">'));
  assert.ok(panel.includes('class="range-date-field"'));
  assert.ok(!panel.includes('anchorNote'), 'helper hint removed from panel');
  assert.ok(!html.includes('프리셋은 이 날짜를 끝으로 계산해요'), 'helper hint text removed');
  const css = /<style id="bearstat-record-range-ui">([\s\S]*?)<\/style>/.exec(html);
  assert.ok(css, 'range UI style block present');
  assert.ok(css[1].includes('.range-year-field{display:block;min-width:0;max-width:100%;margin:0}'));
  assert.ok(css[1].includes('.range-field-label{display:block;margin:0;font-size:12px;color:var(--sub);font-weight:600'));
  assert.ok(css[1].includes('.range-year-field .record-menu-slot{margin-top:4px;max-width:100%}'));
  assert.ok(css[1].includes('grid-template-columns:minmax(0,1fr) auto minmax(0,1fr)'));
  assert.ok(css[1].includes('grid-template-columns:minmax(0,1fr);gap:8px'));
  assert.ok(css[1].includes('@media(max-width:480px)'));
  assert.ok(css[1].includes('min-width:0'));
  assert.ok(css[1].includes('-webkit-appearance:none'));
  assert.ok(css[1].includes('min-height:44px'));
});

// ---------------------------------------------------------------
// Shared context for the pure date helpers and aggregators
// ---------------------------------------------------------------
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const names = v => [...new Set(S(v).split(/[,，、\n]+/).map(x => x.trim()).filter(Boolean))];
const hasScore = e => { const c = e && e.score; if (!c) return false; const a = S(c.d), b = S(c.v); return a !== '' && b !== '' && !isNaN(+a) && !isNaN(+b); };
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));
const isExhibition = e => !!e && (S(e.stage).replace(/\s/g, '') === '시범경기' || S(e.kbo?.seriesId ?? e.seriesId) === '1');

const FUNCTIONS = [
  'recordNumber', 'recordEtcCount', 'opsSourceNumber', 'opsBattingLine', 'verifiedGameBattingFields',
  'verifiedBattingPlays', 'verifiedRelayBattingStat', 'verifiedSacrificeFlies', 'cachedPlayerRelay',
  'recordRegularGame', 'isPostseasonRecord', 'dateRangePostStageMatches', 'dateRangeGameIncluded',
  'aggregateDateRangeHitters', 'aggregateDateRangePitchers', 'appearanceOuts', 'verifiedMatchupPlays',
  'verifiedPitcherPlays', 'verifiedPitcherHitBatters', 'pitcherWalksAllowed', 'formatPitchOuts',
  'pitchEraValue', 'pitchWhipValue', 'dateRangeShiftDays', 'dateRangeYears', 'dateRangeValidate',
  'dateRangePresetBounds', 'dateRangeRate3Text', 'formatOPS', 'dateRangeHitterTotals', 'dateRangePitcherTotalMarkup'
];

function buildContext({ games = [], relayRows = [] } = {}) {
  const relay = new Map(relayRows.map(row => [row.gameId, row]));
  const ctx = vm.createContext({
    S, names, hasScore, isCancelled, isExhibition,
    Repo: { all: () => [] }, isLiveGame: () => false,
    SITUATION_RELAY_CACHE: relay,
    RELAY_PLAYER_CACHE: new Map(),
    VERIFIED_GAME_BATTING_FIELDS: {},
    STATIC_RELAY_START_YEAR: 2016,
    TS: '2026-12-25',
    MAX_DATE_RANGE_YEARS: 3,
    matchupPlayerBlocked: () => false
  });
  vm.runInContext([
    constSource('RECORD_POST_STAGES'), constSource('OPS_FIELDS'), constSource('SPLIT_ALIASES'), constSource('relayPlayerKey'),
    ...FUNCTIONS.map(functionSource)
  ].join('\n'), ctx);
  return { ctx, games };
}

const { ctx } = buildContext();

// ---------------------------------------------------------------
// 1. Date helpers, validation, presets
// ---------------------------------------------------------------
ok('dateRangeShiftDays crosses month and leap boundaries', () => {
  assert.equal(ctx.dateRangeShiftDays('2026-03-01', -1), '2026-02-28');
  assert.equal(ctx.dateRangeShiftDays('2024-03-01', -1), '2024-02-29');
  assert.equal(ctx.dateRangeShiftDays('2026-10-15', -13), '2026-10-02');
  assert.equal(ctx.dateRangeShiftDays('2026-12-31', 1), '2027-01-01');
  assert.equal(ctx.dateRangeShiftDays('not-a-date', 1), '');
});

ok('dateRangeYears lists every season in order', () => {
  assert.deepEqual(plain(ctx.dateRangeYears('2025-09-01', '2026-04-30')), ['2025', '2026']);
  assert.deepEqual(plain(ctx.dateRangeYears('2024-10-01', '2026-04-30')), ['2024', '2025', '2026']);
  assert.deepEqual(plain(ctx.dateRangeYears('', '2026-04-30')), []);
});

ok('dateRangeValidate handles missing, swapped, pre-2001, over-long and future dates', () => {
  assert.equal(ctx.dateRangeValidate('', '2026-06-30').ok, false);
  assert.equal(ctx.dateRangeValidate('2026-06-31', '2026-07-01').ok, false);
  const swapped = ctx.dateRangeValidate('2026-06-30', '2026-06-01');
  assert.equal(swapped.ok, true); assert.equal(swapped.start, '2026-06-01'); assert.equal(swapped.end, '2026-06-30'); assert.equal(swapped.swapped, true);
  const early = ctx.dateRangeValidate('2000-12-31', '2001-04-01');
  assert.equal(early.ok, false); assert.match(early.error, /2001년/);
  const long = ctx.dateRangeValidate('2023-01-01', '2026-04-30');
  assert.equal(long.ok, false); assert.match(long.error, /최대 3개 시즌/);
  const okay = ctx.dateRangeValidate('2025-09-01', '2026-04-30');
  assert.equal(okay.ok, true); assert.equal(okay.start, '2025-09-01'); assert.equal(okay.end, '2026-04-30');
  const future = ctx.dateRangeValidate('2026-11-01', '2026-12-31');
  assert.equal(future.ok, true); assert.equal(future.end, '2026-12-25');
  assert.equal(ctx.dateRangeValidate('2027-01-01', '2027-01-10').ok, false);
});

ok('dateRangePresetBounds anchors presets to the selected season last game', () => {
  const first = '2026-03-28', last = '2026-10-15';
  assert.deepEqual(plain(ctx.dateRangePresetBounds('7d', first, last)), { start: '2026-10-09', end: '2026-10-15' });
  assert.deepEqual(plain(ctx.dateRangePresetBounds('14d', first, last)), { start: '2026-10-02', end: '2026-10-15' });
  assert.deepEqual(plain(ctx.dateRangePresetBounds('30d', first, last)), { start: '2026-09-16', end: '2026-10-15' });
  assert.deepEqual(plain(ctx.dateRangePresetBounds('all', first, last)), { start: first, end: last });
  // Short season: never start before the season's first game.
  assert.deepEqual(plain(ctx.dateRangePresetBounds('30d', '2026-10-10', '2026-10-15')), { start: '2026-10-10', end: '2026-10-15' });
  assert.equal(ctx.dateRangePresetBounds('14d', first, ''), null);
  assert.equal(ctx.dateRangePresetBounds('unknown', first, last), null);
});

// ---------------------------------------------------------------
// 2. Pitching helpers: outs / ERA / WHIP / 0 IP safety
// ---------------------------------------------------------------
ok('formatPitchOuts converts out counts to baseball innings without float drift', () => {
  assert.equal(ctx.formatPitchOuts(0), '0');
  assert.equal(ctx.formatPitchOuts(1), '0.1');
  assert.equal(ctx.formatPitchOuts(2), '0.2');
  assert.equal(ctx.formatPitchOuts(3), '1');
  assert.equal(ctx.formatPitchOuts(4), '1.1');
  assert.equal(ctx.formatPitchOuts(5), '1.2');
  assert.equal(ctx.formatPitchOuts(23), '7.2');
  assert.equal(ctx.formatPitchOuts(46), '15.1');
  assert.equal(ctx.formatPitchOuts(null), '—');
  assert.equal(ctx.formatPitchOuts(undefined), '—');
});

ok('ERA and WHIP keep 0-out and missing value safety (no NaN/Infinity)', () => {
  assert.equal(ctx.pitchEraValue(1, 9), 3); // 1 ER over 3.0 IP
  assert.equal(ctx.pitchEraValue(3, 0), null);
  assert.equal(ctx.pitchEraValue(0, 23).toFixed(2), '0.00');
  assert.equal(ctx.pitchEraValue(null, 9), null);
  assert.equal(ctx.pitchWhipValue(5, 2, 9), 7 / 3);
  assert.equal(ctx.pitchWhipValue(5, 2, 0), null);
  assert.equal(ctx.pitchWhipValue(null, 2, 9), null);
});

// ---------------------------------------------------------------
// 3. Game inclusion: date window, competition, cancelled/exhibition
// ---------------------------------------------------------------
const regularGame = (date, extra = {}) => ({ type: 'kbo', date, stage: '정규시즌', status: 'final', score: { d: 5, v: 3 }, kbo: { seriesId: 0 }, ...extra });
ok('dateRangeGameIncluded filters by date and regular/postseason competition', () => {
  const inside = regularGame('2026-04-01');
  assert.equal(ctx.dateRangeGameIncluded(inside, '2026-04-01', '2026-04-30'), true);
  assert.equal(ctx.dateRangeGameIncluded(inside, '2026-04-02', '2026-04-30'), false);
  assert.equal(ctx.dateRangeGameIncluded(regularGame('2026-04-01', { stage: '시범경기' }), '2026-04-01', '2026-04-30'), false);
  assert.equal(ctx.dateRangeGameIncluded(regularGame('2026-04-01', { kbo: { seriesId: 1 } }), '2026-04-01', '2026-04-30'), false);
  assert.equal(ctx.dateRangeGameIncluded(regularGame('2026-04-01', { cancelled: true }), '2026-04-01', '2026-04-30'), false);
  assert.equal(ctx.dateRangeGameIncluded(regularGame('2026-04-01', { score: null }), '2026-04-01', '2026-04-30'), false);
  const post = regularGame('2026-10-20', { stage: '한국시리즈', kbo: { seriesId: 7 } });
  assert.equal(ctx.dateRangeGameIncluded(post, '2026-10-01', '2026-10-31', 'regular'), false);
  assert.equal(ctx.dateRangeGameIncluded(post, '2026-10-01', '2026-10-31', 'postseason', '7'), true);
  assert.equal(ctx.dateRangeGameIncluded(post, '2026-10-01', '2026-10-31', 'postseason', '5'), false);
  assert.equal(ctx.dateRangeGameIncluded(post, '2026-10-01', '2026-10-31', 'all'), true);
  // Multi-year window includes games on both sides of the new year.
  assert.equal(ctx.dateRangeGameIncluded(regularGame('2025-09-20'), '2025-09-01', '2026-04-30'), true);
  assert.equal(ctx.dateRangeGameIncluded(regularGame('2026-04-30'), '2025-09-01', '2026-04-30'), true);
});

// ---------------------------------------------------------------
// 4. Synthetic aggregation: hitter/pitcher totals, 0 AB / 0 IP safety
// ---------------------------------------------------------------
const syntheticRoster = [
  { n: '강타자', t: 'hitter' }, { n: '영타자', t: 'hitter' }, { n: '무타석', t: 'hitter' }, { n: '근사타자', t: 'hitter' },
  { n: '박투수', t: 'pitcher' }, { n: '최투수', t: 'pitcher' }, { n: '무투수', t: 'pitcher' }
];
const syntheticGames = [
  {
    type: 'kbo', date: '2026-04-01', kboGameId: '20260401OBLG0', stage: '정규시즌', status: 'final', score: { d: 5, v: 3 },
    kbo: { seriesId: 0, doosanDecisions: { winP: '박투수', loseP: '', saveP: '', holdP: '', gwRbi: '' } },
    batting: [
      { name: '강타자', atBats: 4, hits: 2, doubles: 1, triples: 0, homeRuns: 1, walks: 1, intentionalWalks: 0, hitByPitch: 1, stolenBases: 1, rbi: 2, runs: 2, strikeouts: 1, sacrificeFlies: 1 },
      { name: '영타자', atBats: 0, hits: 0, doubles: 0, triples: 0, homeRuns: 0, walks: 1, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0, rbi: 0, runs: 1, strikeouts: 0, sacrificeFlies: 1 },
      { name: '무타석', atBats: 0, hits: 0, doubles: 0, triples: 0, homeRuns: 0, walks: 0, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0, rbi: 0, runs: 0, strikeouts: 0 },
      { name: '근사타자', atBats: 2, hits: 1, doubles: 1, triples: 0, homeRuns: 0, walks: 1, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0, rbi: 1, runs: 1, strikeouts: 1 }
    ],
    pitching: [
      { name: '박투수', starter: true, innings: '6.0', hits: 5, homeRuns: 1, walks: 1, hitByPitch: 0, strikeouts: 7, runs: 2, earnedRuns: 2 },
      { name: '최투수', starter: false, innings: '0', hits: 0, homeRuns: 0, walks: 0, strikeouts: 0, runs: 0, earnedRuns: 0 }
    ]
  },
  {
    type: 'kbo', date: '2026-04-05', kboGameId: '20260405OBLG0', stage: '정규시즌', status: 'final', score: { d: 2, v: 1 },
    kbo: { seriesId: 0, doosanDecisions: { winP: '', loseP: '', saveP: '', holdP: '박투수', gwRbi: '' } },
    batting: [
      { name: '강타자', atBats: 3, hits: 1, doubles: 0, triples: 1, homeRuns: 0, walks: 1, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0, rbi: 1, runs: 1, strikeouts: 2, sacrificeFlies: 0 },
      { name: '영타자', atBats: 0, hits: 0, doubles: 0, triples: 0, homeRuns: 0, walks: 0, intentionalWalks: 0, hitByPitch: 0, stolenBases: 0, rbi: 0, runs: 0, strikeouts: 0, sacrificeFlies: 0 }
    ],
    pitching: [
      { name: '박투수', starter: false, innings: '1.2', hits: 1, homeRuns: 0, walks: 1, hitByPitch: 0, strikeouts: 2, runs: 1, earnedRuns: 1 },
      { name: '무투수', starter: false, innings: '0', hits: 0, homeRuns: 0, walks: 0, strikeouts: 0, runs: 0, earnedRuns: 0 }
    ]
  }
];

ok('aggregateDateRangeHitters sums counting stats and computes AVG/OBP/SLG/OPS (SF counted)', () => {
  const rows = ctx.aggregateDateRangeHitters(syntheticGames, syntheticRoster);
  const r = rows.find(x => x.n === '강타자');
  assert.ok(r);
  assert.equal(r.g, 2); assert.equal(r.ab, 7); assert.equal(r.hit, 3);
  assert.equal(r.d2, 1); assert.equal(r.d3, 1); assert.equal(r.hr, 1);
  assert.equal(r.rbi, 3); assert.equal(r.runs, 3); assert.equal(r.bb, 2); assert.equal(r.hbp, 1); assert.equal(r.sb, 1); assert.equal(r.so, 3);
  assert.equal(r.sf, 1); assert.equal(r.sfKnown, true); assert.equal(r.soKnown, true);
  assert.ok(Math.abs(r.avg - 3 / 7) < 1e-12);
  assert.ok(Math.abs(r.slg - 9 / 7) < 1e-12); // TB = 3 + 1 + 2 + 3
  assert.ok(Math.abs(r.obp - 6 / 11) < 1e-12); // (3+2+1)/(7+2+1+1)
  assert.ok(Math.abs(r.ops - (6 / 11 + 9 / 7)) < 1e-12);
});

ok('0 at-bat hitters never produce NaN/Infinity and display safely', () => {
  const rows = ctx.aggregateDateRangeHitters(syntheticGames, syntheticRoster);
  const zero = rows.find(x => x.n === '무타석');
  assert.equal(zero.ab, 0); assert.equal(zero.avg, null); assert.equal(zero.obp, null); assert.equal(zero.slg, null); assert.equal(zero.ops, null);
  for (const key of ['avg', 'obp', 'slg', 'ops']) assert.ok(zero[key] === null || Number.isFinite(zero[key]), key);
  assert.equal(ctx.dateRangeRate3Text(null), '—');
  assert.equal(ctx.formatOPS(null), '—');
  const noHit = rows.find(x => x.n === '영타자');
  assert.equal(noHit.ab, 0); assert.equal(noHit.avg, null); assert.equal(noHit.slg, null); assert.equal(noHit.ops, null);
  assert.ok(Math.abs(noHit.obp - 0.5) < 1e-12); // (0+1+0)/(0+1+0+1)
  assert.equal(noHit.sf, 1);
});

ok('hitters without SF records use the SF-free OBP approximation and flag it', () => {
  const rows = ctx.aggregateDateRangeHitters(syntheticGames, syntheticRoster);
  const r = rows.find(x => x.n === '근사타자');
  assert.equal(r.sfKnown, false); assert.equal(r.sf, null); assert.equal(r.obpApprox, true);
  assert.ok(Math.abs(r.obp - 2 / 3) < 1e-12); // (1+1+0)/(2+1+0), SF excluded
  assert.ok(Math.abs(r.slg - 1) < 1e-12); // 2B = TB 2 / AB 2
  assert.ok(Math.abs(r.ops - (2 / 3 + 1)) < 1e-12);
});

ok('aggregateDateRangePitchers sums outs as integers and formats IP / ERA / WHIP', () => {
  const rows = ctx.aggregateDateRangePitchers(syntheticGames, syntheticRoster);
  const r = rows.find(x => x.n === '박투수');
  assert.ok(r);
  assert.equal(r.g, 2); assert.equal(r.ipOuts, 23); assert.equal(r.ip, '7.2');
  assert.equal(r.h, 6); assert.equal(r.hr, 1); assert.equal(r.bb, 2); assert.equal(r.so, 9); assert.equal(r.r, 3); assert.equal(r.er, 3);
  assert.equal(r.w, 1); assert.equal(r.l, 0); assert.equal(r.sv, 0); assert.equal(r.hld, 1);
  assert.equal(r.era.toFixed(2), '3.52');
  assert.equal(r.whip.toFixed(2), '1.04');
  assert.equal(r.hbp, 0);
});

ok('0-inning pitchers keep IP "0" and ERA/WHIP "—" without NaN', () => {
  const rows = ctx.aggregateDateRangePitchers(syntheticGames, syntheticRoster);
  const zero = rows.find(x => x.n === '최투수');
  assert.equal(zero.ip, '0'); assert.equal(zero.era, null); assert.equal(zero.whip, null);
  const unknownHbp = rows.find(x => x.n === '무투수');
  assert.equal(unknownHbp.ip, '0'); assert.equal(unknownHbp.era, null); assert.equal(unknownHbp.whip, null);
  assert.equal(unknownHbp.hbp, null); // no HBP record and no relay => unknown, never guessed
});

ok('hitter and pitcher total rows recompute rates from summed totals', () => {
  const hitters = ctx.aggregateDateRangeHitters(syntheticGames, syntheticRoster);
  const totals = ctx.dateRangeHitterTotals(hitters);
  assert.equal(totals.avg, '.444'); // (3+0+0+1)/(7+0+0+2) = 4/9
  assert.equal(totals.sf, '—'); // one hitter has unknown SF
  const pitchers = ctx.aggregateDateRangePitchers(syntheticGames, syntheticRoster);
  const cols = [['n', '선수'], ['g', '경기'], ['w', '승'], ['l', '패'], ['sv', '세이브'], ['hld', '홀드'], ['ip', '이닝'], ['era', '평균자책'], ['whip', 'WHIP'], ['h', '피안타'], ['hr', '피홈런'], ['bb', '볼넷'], ['hbp', '사구'], ['so', '탈삼진'], ['r', '실점'], ['er', '자책']];
  const markup = ctx.dateRangePitcherTotalMarkup(pitchers, cols);
  assert.ok(markup.includes('7.2'));
  assert.ok(markup.includes('3.52'));
  assert.ok(markup.includes('1.04'));
  assert.ok(!/NaN|Infinity/.test(markup));
});

// ---------------------------------------------------------------
// 5. Real archive spot check: 2026-09-01 ~ 2026-09-30 regular season
// ---------------------------------------------------------------
function archiveFilePath(prefix) {
  const dir = path.join(root, 'data');
  const file = fs.readdirSync(dir).find(name => name.startsWith(prefix));
  assert.ok(file, 'archive file found: ' + prefix);
  return path.join(dir, file);
}
const raw2026 = JSON.parse(fs.readFileSync(archiveFilePath('kbo_game_records-2026-'), 'utf8'));
const relay2026 = JSON.parse(fs.readFileSync(path.join(root, 'data', 'kbo-relay-2026.json'), 'utf8'));
const games2026 = raw2026.map(row => { const b = row.body; return { ...b, type: 'kbo', source: b.source || 'kbo', status: b.status || 'final' }; });
const realCtx = buildContext({ games: games2026, relayRows: relay2026 }).ctx;

const sept = games2026.filter(e => realCtx.dateRangeGameIncluded(e, '2026-09-01', '2026-09-30', 'regular', 'all'));
const realRoster = [...new Map(sept.flatMap(e => [
  ...(e.batting || []).map(p => ({ n: p.name, t: 'hitter' })),
  ...(e.pitching || []).map(p => ({ n: p.name, t: 'pitcher' }))
]).map(p => [p.n, p])).values()];
const realHitters = realCtx.aggregateDateRangeHitters(sept, realRoster);
const realPitchers = realCtx.aggregateDateRangePitchers(sept, realRoster);

ok('real 2026 September range selects 20 regular-season Doosan games', () => {
  assert.equal(sept.length, 20);
  assert.ok(sept.every(e => e.date >= '2026-09-01' && e.date <= '2026-09-30'));
  assert.ok(sept.some(e => e.date === '2026-09-30'));
  assert.equal(sept.filter(e => e.stage === '시범경기').length, 0);
  assert.ok(sept.every(e => e.type === 'kbo'));
});

ok('real 2026 September hitter totals match the archived box scores (with static relay SF/SO)', () => {
  const kang = realHitters.find(r => r.n === '강승호');
  assert.ok(kang, '강승호 in September');
  assert.equal(kang.g, 16); assert.equal(kang.ab, 34); assert.equal(kang.hit, 12);
  assert.equal(kang.avg.toFixed(3), '0.353');
  assert.equal(kang.obp.toFixed(3), '0.476');
  assert.equal(kang.slg.toFixed(3), '0.441');
  assert.equal(kang.ops.toFixed(3), '0.917');
  assert.equal(kang.sf, 0); assert.equal(kang.sfKnown, true); assert.equal(kang.so, 10); assert.equal(kang.soKnown, true);
  const kim = realHitters.find(r => r.n === '김민석');
  assert.ok(kim);
  assert.equal(kim.g, 19); assert.equal(kim.ab, 68); assert.equal(kim.hit, 22);
  assert.equal(kim.avg.toFixed(3), '0.324'); assert.equal(kim.ops.toFixed(3), '0.859');
  // Independent sum: every archived September batting line adds up to the same AB/H totals.
  const ab = sept.reduce((sum, e) => sum + (e.batting || []).reduce((n, p) => n + (+p.atBats || 0), 0), 0);
  const hit = sept.reduce((sum, e) => sum + (e.batting || []).reduce((n, p) => n + (+p.hits || 0), 0), 0);
  assert.equal(realHitters.reduce((n, r) => n + r.ab, 0), ab);
  assert.equal(realHitters.reduce((n, r) => n + r.hit, 0), hit);
  for (const r of realHitters) for (const key of ['avg', 'obp', 'slg', 'ops']) assert.ok(r[key] === null || Number.isFinite(r[key]), r.n + ' ' + key);
});

ok('real 2026 September pitcher totals use integer outs for IP, ERA and WHIP', () => {
  const lee = realPitchers.find(r => r.n === '이영하');
  assert.ok(lee, '이영하 in September');
  assert.equal(lee.g, 10); assert.equal(lee.ipOuts, 28); assert.equal(lee.ip, '9.1');
  assert.equal(lee.era.toFixed(2), '0.96'); assert.equal(lee.whip.toFixed(2), '1.39');
  assert.equal(lee.h, 7); assert.equal(lee.bb, 6); assert.equal(lee.so, 17); assert.equal(lee.sv, 3); assert.equal(lee.hbp, 2);
  const kwak = realPitchers.find(r => r.n === '곽빈');
  assert.ok(kwak);
  assert.equal(kwak.g, 2); assert.equal(kwak.ipOuts, 42); assert.equal(kwak.ip, '14');
  assert.equal(kwak.era.toFixed(2), '1.29'); assert.equal(kwak.whip.toFixed(2), '0.79'); assert.equal(kwak.so, 17);
  for (const r of realPitchers) {
    assert.ok(r.outs === undefined || Number.isInteger(r.outs), 'outs stay integer');
    assert.ok(!/NaN|Infinity/.test(`${r.ip} ${r.era} ${r.whip}`), r.n);
  }
  // Independent check: total outs equal the sum of appearanceOuts over September pitching lines.
  const outs = sept.reduce((sum, e) => sum + (e.pitching || []).reduce((n, p) => n + realCtx.appearanceOuts(p), 0), 0);
  assert.equal(realPitchers.reduce((n, r) => n + r.ipOuts, 0), outs);
});

console.log(`record date-range (hitter + pitcher) tests: ${checks} checks passed`);
function plain(value) { return JSON.parse(JSON.stringify(value)); }
