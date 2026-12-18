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
const esc = value => S(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

// 1. Wiring: career stat boxes use the same hstat/pstat keys as the single-season sheet,
//    and every career click keeps only one detail open.
ok('career box mappings and wiring', () => {
  assert.ok(html.includes("const CAREER_HITTER_HISTORY_STATS={ab:'ab',hit:'hit',rbi:'rbi',d2:'d2',d3:'d3',hr:'hr',sb:'sb',strikeouts:'so',gdp:'gdp',bb:'bb',hbp:'hbp',runs:'runs',sf:'sf'};"));
  assert.ok(html.includes("const CAREER_PITCHER_HISTORY_STATS={g:'games',w:'w',l:'l',s:'s',h:'h',ipOuts:'ip',hits:'hits',homeRuns:'homeRuns',strikeouts:'strikeouts',bb:'walks',hbp:'hitByPitch',runs:'runs',er:'earnedRuns'};"));
  assert.ok(html.includes('data-hstat') && html.includes('data-pstat'));
  assert.ok(html.includes("if(careerPitchDetailStat){playerHistoryStat=null;pitcherHistoryStat=null}keep()"));
  assert.ok(html.includes("if(playerHistoryStat==='phAvg')startPinchHitHistory();careerPitchDetailStat=null;keep()"));
  assert.ok(html.includes("pitcherHistoryStat=pitcherHistoryStat===t.dataset.pstat?null:t.dataset.pstat;careerPitchDetailStat=null;keep()"));
  assert.ok(html.includes("recScope=t.dataset.recordscope;recSort=null;playerSheet=null;playerHistoryStat=null;pitcherHistoryStat=null;careerPitchDetailStat=null;keep()"));
});

// 2. Career hitter/pitcher stat boxes.
function sheetContext(role, league) {
  const ctx = vm.createContext({
    S, esc, recKind: role, recScope: 'career', recLeague: league, playerSheet: '양의지',
    recSeason: 'regular', recPostStage: 'all', playerHistoryStat: null, pitcherHistoryStat: null, careerPitchDetailStat: null,
    CAREER_INPUT_FIELDS: {}, futuresCareerHiddenStats: () => league === 'futures' && role === 'pitcher' ? ['bb', 'hbp', 'cg', 'sho'] : [],
    recordSeasonLabel: () => '정규시즌', careerScopeLabel: () => league === 'kbo' ? '통산' : '통산',
    careerCoverageNote: () => '', careerDetailHTML: () => '', personalCareerDisplay: (row, key) => String(row.stats[key] ?? '—'),
    personalCareerRows: () => [{
      n: '양의지',
      stats: { g: 1, pa: 2, ab: 3, runs: 4, hit: 5, d2: 6, d3: 7, hr: 8, tb: 9, rbi: 10, sb: 11, cs: 12, bb: 13, hbp: 14, strikeouts: 15, gdp: 16, errors: 17, sf: 18, cg: 19, sho: 20, w: 21, l: 22, s: 23, h: 24, tbf: 25, ipOuts: 26, hits: 27, homeRuns: 28, er: 29, avg: '1', ops: '2', slg: '3', obp: '4', era: '5', wpct: '6' }
    }]
  });
  vm.runInContext(constSource('CAREER_HITTER_HISTORY_STATS') + '\n' + constSource('CAREER_PITCHER_HISTORY_STATS') + '\n' +
    functionSource('personalCareerSheetHTML') + '\n' + "const CAREER_INPUT_FIELDS={hitter:[['g','경기 수'],['pa','타석'],['ab','타수'],['runs','득점'],['hit','안타'],['d2','2루타'],['d3','3루타'],['hr','홈런'],['tb','루타'],['rbi','타점'],['sb','도루'],['cs','도루 실패'],['bb','볼넷'],['hbp','사구'],['strikeouts','삼진'],['gdp','병살타'],['errors','실책'],['sf','희생플라이']],pitcher:[['g','등판 수'],['cg','완투'],['sho','완봉'],['w','승리'],['l','패전'],['s','세이브'],['h','홀드'],['tbf','상대 타자 수'],['ipOuts','이닝'],['hits','피안타'],['homeRuns','피홈런'],['bb','볼넷'],['hbp','사구'],['strikeouts','탈삼진'],['runs','실점'],['er','자책점']]};for(const r of Object.keys(CAREER_INPUT_FIELDS))CAREER_INPUT_FIELDS[r]=CAREER_INPUT_FIELDS[r].map(([key,label])=>({key,label,unit:'개'}));", ctx);
  return ctx;
}

ok('hitter career sheet maps boxes to hstat keys', () => {
  const ctx = sheetContext('hitter', 'kbo');
  const out = ctx.personalCareerSheetHTML();
  const keys = [...out.matchAll(/data-hstat="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(keys, ['ab', 'runs', 'hit', 'd2', 'd3', 'hr', 'rbi', 'sb', 'bb', 'hbp', 'so', 'gdp', 'sf']);
  for (const m of out.matchAll(/data-hstat="([^"]+)"/g)) assert.ok(m[0] && out.slice(Math.max(0, m.index - 120), m.index).includes('statclick'), 'statclick class on ' + m[1]);
  assert.ok(!out.includes('data-pstat'));
  assert.ok(!out.includes('data-careerpitchdetail'));
});

ok('pitcher career sheet maps boxes to pstat keys and keeps cg/sho', () => {
  const ctx = sheetContext('pitcher', 'kbo');
  const out = ctx.personalCareerSheetHTML();
  const keys = [...out.matchAll(/data-pstat="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(keys, ['games', 'w', 'l', 's', 'h', 'ip', 'hits', 'homeRuns', 'walks', 'hitByPitch', 'strikeouts', 'runs', 'earnedRuns']);
  assert.deepEqual([...out.matchAll(/data-careerpitchdetail="([^"]+)"/g)].map(m => m[1]), ['cg', 'sho']);
  assert.ok(out.includes('<div class="orderbox"><b>25</b><span>상대 타자 수</span></div>'), 'tbf box is not clickable');
  assert.ok(out.includes('<div class="orderbox"><b>5</b><span>평균자책점</span></div>'), 'rate box is not clickable');
});

ok('futures career sheets keep previous clickable behavior', () => {
  const hitter = sheetContext('hitter', 'futures').personalCareerSheetHTML();
  assert.ok(!hitter.includes('data-hstat') && !hitter.includes('data-pstat'));
  const pitcher = sheetContext('pitcher', 'futures').personalCareerSheetHTML();
  assert.ok(!pitcher.includes('data-pstat'));
  assert.deepEqual([...pitcher.matchAll(/data-careerpitchdetail="([^"]+)"/g)].map(m => m[1]), ['g', 'w', 'l', 's', 'h']);
});

// 3. Game record dates include the year in career scope, and season scope stays MM.DD.
ok('historyCardHeader shows full year date only when asked', () => {
  const ctx = vm.createContext({
    S, esc, recLeague: 'kbo',
    historyCalendarEvent: row => row.event || row,
    teamDisplayName: v => v === 'NC' ? 'NC다이노스' : v
  });
  vm.runInContext(functionSource('historyCardHeader'), ctx);
  const row = { date: '2026-08-18', opp: 'NC', homeAway: 'away', kboGameId: '20260818OBNC0' };
  const career = ctx.historyCardHeader(row, '1개', true);
  assert.match(career, /2026\.08\.18 · vs NC다이노스/);
  assert.match(career, /원정/);
  assert.match(career, />1개</);
  const season = ctx.historyCardHeader(row, '1개', false);
  assert.match(season, /08\.18 · vs NC다이노스/);
  assert.ok(!season.includes('2026.08.18'));
});

// 4. Career games only include 2001+ box-score games for the chosen competition.
ok('careerGameRecordGames filters to 2001- box-score games, competition and newest first', () => {
  const games = [
    { type: 'kbo', date: '2000-09-30', kboGameId: '20000930OBSK0', opp: 'SK', stage: '', seriesId: 0, status: 'final', score: { d: 1, v: 2 }, batting: [{ name: '양의지' }] },
    { type: 'kbo', date: '2001-04-05', kboGameId: '20010405HTOB0', opp: 'KIA', stage: '', seriesId: 0, status: 'final', score: { d: 6, v: 5 }, batting: [{ name: '양의지' }] },
    { type: 'kbo', date: '2026-03-10', kboGameId: '20260310OBSS0', opp: 'SSG', stage: '시범경기', seriesId: 1, status: 'final', score: { d: 1, v: 2 }, batting: [{ name: '양의지' }] },
    { type: 'kbo', date: '2026-10-07', kboGameId: '20261007OBLG5', opp: 'LG', stage: '플레이오프', seriesId: 5, status: 'final', score: { d: 3, v: 2 }, batting: [{ name: '양의지' }] },
    { type: 'kbo', date: '2026-10-12', kboGameId: '20261012LTOB0', opp: 'LG', stage: '', seriesId: 0, status: 'final', score: { d: 2, v: 1 }, batting: [{ name: '양의지' }] },
    { type: 'kbo', date: '2026-10-12', kboGameId: '20261012LTOB0', opp: 'LG', stage: '', seriesId: 0, status: 'final', score: { d: 2, v: 1 }, batting: [{ name: '양의지' }] },
    { type: 'kbo', date: '2027-04-01', kboGameId: '20270401OBLG0', opp: 'LG', stage: '', seriesId: 0, status: 'scheduled' },
    { type: 'futures', date: '2026-05-01', kboGameId: '20260501OBSS0', opp: 'SSG', stage: '', seriesId: 0, status: 'final', score: { d: 1, v: 1 }, batting: [{ name: '양의지' }] }
  ];
  const ctx = vm.createContext({
    S, Repo: { all: () => games }, TODAY: new Date(2026, 11, 18), TS: '2026-12-18',
    recSeason: 'regular', recPostStage: 'all',
    hasScore: e => !!(e.score && e.score.d !== '' && e.score.v !== ''),
    isCancelled: e => e.status === 'cancelled',
    isExhibition: e => e.stage === '시범경기' || String(e.seriesId) === '1',
    isPostseasonRecord: e => [3, 4, 5, 7].includes(+e.seriesId) || ['와일드카드', '준플레이오프', '플레이오프', '한국시리즈'].includes(e.stage),
    recordPostStageMatches: () => true,
    recordRegularGame: e => (+e.seriesId === 0) && (!e.stage || e.stage === '정규시즌'),
    recordRenderMemo: (key, fn) => fn()
  });
  vm.runInContext('const CAREER_GAME_HISTORY_START_YEAR=2001;\n' + functionSource('careerGameRecordGames'), ctx);
  const regular = ctx.careerGameRecordGames();
  assert.deepEqual([...regular.map(e => e.kboGameId)], ['20261012LTOB0', '20010405HTOB0']);
  ctx.recSeason = 'postseason';
  assert.deepEqual([...ctx.careerGameRecordGames().map(e => e.kboGameId)], ['20261007OBLG5']);
  ctx.recSeason = 'all';
  assert.deepEqual([...ctx.careerGameRecordGames().map(e => e.kboGameId)], ['20261012LTOB0', '20261007OBLG5', '20010405HTOB0']);
});

// 5. statHistory/pitcherStatHistory accept a game list so career rows are not cut to recYear.
ok('statHistory uses the supplied career games instead of recYear', () => {
  const games = [
    { type: 'kbo', date: '2001-04-05', kboGameId: '20010405HTOB0', opp: 'KIA', homeAway: 'home', status: 'final', score: { d: 1, v: 0 }, batting: [{ name: '테스트', homeRuns: 1, atBats: 4, hits: 2, doubles: 0, triples: 0, runs: 1, rbi: 2, walks: 0, hitByPitch: 0, intentionalWalks: 0, stolenBases: 0 }], hrEntries: [{ player: '테스트', inning: 2, runs: 1 }] },
    { type: 'kbo', date: '2026-08-18', kboGameId: '20260818OBNC0', opp: 'NC', homeAway: 'away', status: 'final', score: { d: 2, v: 1 }, batting: [{ name: '테스트', homeRuns: 1, atBats: 4, hits: 1, doubles: 0, triples: 0, runs: 1, rbi: 1, walks: 0, hitByPitch: 0, intentionalWalks: 0, stolenBases: 0 }], hrEntries: [{ player: '테스트', inning: 5, runs: 1 }] }
  ];
  const ctx = vm.createContext({
    S, recYear: 2026, recLeague: 'kbo', recSeason: 'regular', recPostStage: 'all',
    Repo: { all: () => [] }, hasScore: () => true, isCancelled: () => false,
    parseHrEntries: e => e.hrEntries || [],
    opsBattingLine: (e, p) => ({ ab: p.atBats, hit: p.hits, d2: p.doubles, d3: p.triples, hr: p.homeRuns, bb: p.walks, hbp: p.hitByPitch, sf: null }),
    battingDoublePlays: () => null,
    verifiedRelayBattingStat: () => null,
    rosterForYear: () => []
  });
  vm.runInContext(functionSource('statHistory') + '\n' + functionSource('hitterRecordHistoryRows'), ctx);
  const rows = ctx.statHistory('테스트', 'hr', games);
  assert.equal(rows.length, 2);
  assert.deepEqual([...rows.map(r => r.date)], ['2026-08-18', '2001-04-05']);
  assert.equal(rows[0].detail, '5회 · 1점 홈런');
  assert.equal(rows[1].detail, '2회 · 1점 홈런');
  const grouped = ctx.hitterRecordHistoryRows('테스트', 'hr', games);
  assert.equal(grouped.length, 2);
  assert.equal(grouped.reduce((sum, r) => sum + r.count, 0), 2);
});

ok('pitcherStatHistory reads career games and decisions from the archive', () => {
  const games = [
    { type: 'kbo', date: '2005-06-01', kboGameId: '20050601OBLG0', opp: 'LG', homeAway: 'home', status: 'final', score: { d: 3, v: 2 }, pitching: [{ name: '테스트', innings: '6', runs: 2, earnedRuns: 2, hits: 5, homeRuns: 1, walks: 1, strikeouts: 4 }], kbo: { doosanDecisions: { winP: '테스트', loseP: '', saveP: '', holdP: '' } } },
    { type: 'kbo', date: '2026-05-01', kboGameId: '20260501OBSS0', opp: 'SSG', homeAway: 'away', status: 'final', score: { d: 1, v: 4 }, pitching: [{ name: '테스트', innings: '5 2/3', runs: 1, earnedRuns: 1, hits: 4, homeRuns: 0, walks: 2, strikeouts: 7 }], kbo: { doosanDecisions: { winP: '', loseP: '', saveP: '', holdP: '테스트' } } }
  ];
  const ctx = vm.createContext({
    S, names: v => [...new Set(S(v).split(/[,，、\n]+/).map(x => x.trim()).filter(Boolean))],
    recYear: 2026, recLeague: 'kbo', recSeason: 'regular', recPostStage: 'all',
    Repo: { all: () => [] }, hasScore: () => true, isCancelled: () => false,
    appearanceRole: p => p.starter === false ? 'relief' : 'start',
    recordNumber: (p, keys) => { for (const k of keys) if (p && p[k] !== undefined && p[k] !== null && p[k] !== '') return +p[k]; return null; }
  });
  vm.runInContext(functionSource('pitcherStatHistory'), ctx);
  const wins = ctx.pitcherStatHistory('테스트', 'w', 'all', games);
  assert.deepEqual([...wins.map(r => r.date)], ['2005-06-01']);
  const holds = ctx.pitcherStatHistory('테스트', 'h', 'all', games);
  assert.deepEqual([...holds.map(r => r.date)], ['2026-05-01']);
  const strikeouts = ctx.pitcherStatHistory('테스트', 'strikeouts', 'all', games);
  assert.deepEqual([...strikeouts.map(r => r.value)], [7, 4]);
  const gamesRows = ctx.pitcherStatHistory('테스트', 'games', 'all', games);
  assert.equal(gamesRows.length, 2);
});

// 6. Career history cards: year date, coverage note, unknown relay text and no remote Supabase call.
ok('historyHTML renders career cards and only primes static relays', () => {
  const relayCalls = [];
  const ctx = vm.createContext({
    S, esc, recLeague: 'kbo', recYear: 2026, recSeason: 'regular', recPostStage: 'all', recScope: 'career',
    playerSheet: '테스트', playerHistoryStat: 'hit', hitterRecordRelayJob: null,
    SUPABASE_URL: 'https://example.supabase.co',
    TODAY: new Date(2026, 11, 18), TS: '2026-12-18',
    careerGameRecordGames: () => [{ kboGameId: '20260818OBNC0', date: '2026-08-18', opp: 'NC', homeAway: 'away' }],
    hitterRecordHistoryRows: () => [{ event: { kboGameId: '20260818OBNC0', date: '2026-08-18', opp: 'NC', homeAway: 'away' }, date: '2026-08-18', opp: 'NC', count: 2, detail: '', details: [] }],
    startHitterRecordRelay: (name, stat, rows, career) => { relayCalls.push([name, stat, career]); },
    hitterRecordPlays: () => null,
    cachedPlayerRelay: () => null,
    hitterRecordPitchers: () => '투수 미확인',
    historyCalendarEvent: row => row.event || row,
    teamDisplayName: v => v,
    careerBoxScoreCoverageText: () => '2001~2026년 두산 정규시즌 경기 박스스코어 기준'
  });
  vm.runInContext(functionSource('historyCardHeader') + '\n' + functionSource('historyHTML'), ctx);
  const out = ctx.historyHTML('테스트', true);
  assert.match(out, /안타 경기별 기록/);
  assert.match(out, /총 2개/);
  assert.match(out, /2001~2026년 두산 정규시즌 경기 박스스코어 기준 · 통산 합계와 다를 수 있어요\./);
  assert.match(out, /2026\.08\.18 · vs NC/);
  assert.match(out, /이닝·결과 미확인/);
  assert.match(out, /투수 미확인/);
  assert.deepEqual(relayCalls, [['테스트', 'hit', true]]);
  const careerRelay = functionSource('startHitterRecordRelay').split('if(career){')[1].split('if(!SUPABASE_URL)')[0];
  assert.ok(careerRelay.includes('primeStaticRelays(ids)'), 'career relay job primes static relay archives');
  for (const remote of ['primePlayerRelay', 'readSituationRelay', 'relayJSON', 'fetch(']) assert.ok(!careerRelay.includes(remote), 'no Supabase call in career relay job: ' + remote);
  assert.ok(careerRelay.includes("isCareerScope()"));
});

// 7. Pitcher career history card.
ok('pitcherHistoryHTML renders year date and coverage note', () => {
  const ctx = vm.createContext({
    S, esc, pitcherHistoryStat: 'w', pitcherHistoryRole: 'all', recLeague: 'kbo', recScope: 'career',
    careerGameRecordGames: () => [],
    pitcherStatHistory: () => [{ event: { date: '2026-08-29', opp: '키움', homeAway: 'home' }, date: '2026-08-29', opp: '키움', value: 1, detail: '2자책 · 평균자책점 3.00', summary: '6이닝 · 2실점', role: 'start' }],
    historyCalendarEvent: row => row.event || row,
    teamDisplayName: v => v,
    careerBoxScoreCoverageText: () => '2001~2026년 두산 정규시즌 경기 박스스코어 기준'
  });
  vm.runInContext(functionSource('historyCardHeader') + '\n' + functionSource('pitcherHistoryHTML'), ctx);
  const out = ctx.pitcherHistoryHTML('테스트', true);
  assert.match(out, /승리 경기별 기록/);
  assert.match(out, /총 1경기/);
  assert.match(out, /2026\.08\.29 · vs 키움/);
  assert.match(out, /홈/);
  assert.match(out, /선발/);
  assert.match(out, /6이닝 · 2실점/);
  assert.match(out, /통산 합계와 다를 수 있어요/);
});

// 8. Static archives that career detail relies on are present for 2001-2026 and 2016-2026.
ok('static box score and relay archives cover the expected years', () => {
  const dataDir = path.join(root, 'data');
  const files = fs.readdirSync(dataDir);
  for (let year = 2001; year <= 2026; year++) assert.ok(files.some(f => f.startsWith('kbo_game_records-' + year + '-')), 'box score archive ' + year);
  for (let year = 2016; year <= 2026; year++) assert.ok(files.some(f => f === 'kbo-relay-' + year + '.json'), 'relay archive ' + year);
  assert.ok(!files.some(f => f.startsWith('kbo_game_records-2000-')), 'no 2000 box score archive');
});

console.log(`career game history: ${checks} checks passed`);
