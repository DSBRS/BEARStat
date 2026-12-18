const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const start = html.indexOf('const FUTURES_HIDDEN_HITTER_STATS=');
const end = html.indexOf('\nfunction situationRecords(', start);
assert.ok(start > 0 && end > start, 'futures career helper block found');
const ctx = vm.createContext({});
vm.runInContext(html.slice(start, end), ctx);

const keys = cols => cols.map(([k]) => k);
let checks = 0;

const hitterCols = [['n','선수'],['g','경기'],['pa','타석'],['ab','타수'],['hit','안타'],['avg','타율'],['ops','OPS'],['rbi','타점'],['d2','2루타'],['d3','3루타'],['hr','홈런'],['sb','도루'],['runs','득점'],['bb','볼넷'],['hbp','사구'],['obp','출루율'],['tb','루타'],['slg','장타율'],['cs','도루 실패'],['strikeouts','삼진'],['gdp','병살타'],['errors','실책'],['sf','희생플라이']];
const futuresHitter = ctx.recordCareerColumnsForLeague(hitterCols, 'futures', 'hitter', 'main');
assert.deepEqual(keys(futuresHitter), ['n','g','pa','ab','hit','avg','rbi','d2','d3','hr','sb','runs','bb','hbp','tb','slg']);
for (const hidden of ['ops','obp','cs','strikeouts','gdp','errors','sf']) assert.ok(!keys(futuresHitter).includes(hidden), hidden);
assert.equal(hitterCols.length, 23, 'source hitter column list is not mutated');
checks++;

for (const league of ['kbo', 'edu', 'national']) {
  assert.deepEqual(keys(ctx.recordCareerColumnsForLeague(hitterCols, league, 'hitter', 'main')), keys(hitterCols), league);
  checks++;
}

const pitcherPitchingCols = [['n','선수'],['g','등판'],['ipOuts','이닝'],['era','평균자책점'],['hits','피안타'],['homeRuns','피홈런'],['strikeouts','탈삼진'],['bb','볼넷'],['hbp','사구'],['runs','실점'],['er','자책점'],['tbf','상대 타자'],['cg','완투'],['sho','완봉']];
const pitcherResultCols = [['n','선수'],['g','등판'],['w','승리'],['l','패전'],['s','세이브'],['h','홀드'],['wpct','승률']];
const futuresPitcher = ctx.recordCareerColumnsForLeague(pitcherPitchingCols, 'futures', 'pitcher', 'pitching');
assert.deepEqual(keys(futuresPitcher), ['n','g','ipOuts','era','hits','homeRuns','strikeouts','runs','er','tbf']);
for (const hidden of ['bb','hbp','cg','sho']) assert.ok(!keys(futuresPitcher).includes(hidden), hidden);
assert.deepEqual(keys(ctx.recordCareerColumnsForLeague(pitcherResultCols, 'futures', 'pitcher', 'result')), keys(pitcherResultCols));
assert.deepEqual(keys(ctx.recordCareerColumnsForLeague(pitcherPitchingCols, 'kbo', 'pitcher', 'pitching')), keys(pitcherPitchingCols));
assert.equal(pitcherPitchingCols.length, 14, 'source pitcher column list is not mutated');
checks += 4;

// The player detail sheet hides the same all-empty stats; the tab only affects the pitcher table.
assert.deepEqual([...ctx.futuresCareerHiddenStats('futures', 'hitter')], ['ops','obp','cs','strikeouts','gdp','errors','sf']);
assert.deepEqual([...ctx.futuresCareerHiddenStats('futures', 'pitcher')], ['bb','hbp','cg','sho']);
assert.deepEqual([...ctx.futuresCareerHiddenStats('futures', 'pitcher', 'pitching')], ['bb','hbp','cg','sho']);
assert.deepEqual([...ctx.futuresCareerHiddenStats('futures', 'pitcher', 'result')], []);
assert.deepEqual([...ctx.futuresCareerHiddenStats('kbo', 'hitter')], []);
assert.deepEqual([...ctx.futuresCareerHiddenStats('kbo', 'pitcher')], []);
checks += 6;

// A hidden sort key falls back safely; visible keys stay selected.
assert.deepEqual({...ctx.recordSortForColumns({k:'ops', dir:'desc'}, futuresHitter)}, {k:'avg', dir:'desc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'cs', dir:'asc'}, futuresHitter)}, {k:'avg', dir:'desc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'slg', dir:'asc'}, futuresHitter)}, {k:'slg', dir:'asc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'cg', dir:'desc'}, futuresPitcher)}, {k:'g', dir:'desc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'strikeouts', dir:'asc'}, futuresPitcher)}, {k:'strikeouts', dir:'asc'});
checks += 5;

// Source wiring checks for the career table and player sheet.
assert.ok(html.includes("let cols=recordCareerColumnsForLeague([['n','선수'],...personalCareerColumns()],recLeague,recKind,recKind==='pitcher'?recPitchTab:'main');"));
assert.ok(html.includes('recSort=recordSortForColumns(recSort,cols);'));
assert.ok(html.includes("const hidden=futuresCareerHiddenStats(recLeague,recKind);"));
assert.ok(html.includes("const fields=[...CAREER_INPUT_FIELDS[recKind].map(m=>[m.key,m.label]),...rateFields].filter(([key])=>!hidden.includes(key))"));
checks += 4;

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}
checks++;
console.log(`futures career columns: ${checks} checks passed (empty career columns hidden for futures only)`);
