const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const constLine = html.match(/const FUTURES_HIDDEN_HITTER_STATS=\[[^\]]*\];/)[0];
const start = html.indexOf('function recordColumnsForLeague(');
const end = html.indexOf('function futuresHidesHitterStat(', start);
const endLine = html.indexOf('\n', end);
const ctx = vm.createContext({});
vm.runInContext(`${constLine}\n${html.slice(start, endLine)}`, ctx);

const hitterCols = [['n','선수'],['ab','타수'],['hit','안타'],['avg','타율'],['phAvg','대타타율'],['ops','OPS'],['rbi','타점'],['d2','2루'],['d3','3루'],['hr','홈런'],['sb','도루'],['runs','득점'],['bb','볼넷(4구)'],['hbp','사구'],['ibb','고의4구'],['so','삼진'],['gdp','병살타'],['sf','희플']];
const keys = cols => cols.map(([k]) => k);
let checks = 0;

// Futures hitter main table drops the five columns that are — for every player.
const futures = ctx.recordColumnsForLeague(hitterCols, 'futures', 'hitter', 'main');
assert.deepEqual(keys(futures), ['n','ab','hit','avg','rbi','d2','d3','hr','sb','runs','bb','hbp','ibb']);
for (const hidden of ['phAvg','ops','so','gdp','sf']) assert.ok(!keys(futures).includes(hidden), hidden);
assert.equal(hitterCols.length, 18, 'source column list is not mutated');
checks++;

// Every other league, role, and tab keeps the existing columns.
for (const league of ['kbo', 'edu', 'national']) {
  assert.deepEqual(keys(ctx.recordColumnsForLeague(hitterCols, league, 'hitter', 'main')), keys(hitterCols), league);
  checks++;
}
const pitcherCols = [['n','선수'],['g','경기'],['era','평균자책점'],['fourBalls','4사구'],['runs','실점']];
for (const tab of ['pitching', 'result']) {
  assert.deepEqual(ctx.recordColumnsForLeague(pitcherCols, 'futures', 'pitcher', tab), pitcherCols);
  checks++;
}
const orderCols = [['n','선수'],['o1','1번'],['o2','2번']];
assert.equal(ctx.recordColumnsForLeague(orderCols, 'futures', 'hitter', 'order'), orderCols);
assert.equal(ctx.recordColumnsForLeague(orderCols, 'futures', 'hitter', 'defense'), orderCols);
checks += 2;

// A hidden sort key falls back to the default average sort; visible keys and name sorting stay.
assert.deepEqual({...ctx.recordSortForColumns({k:'ops', dir:'desc'}, futures)}, {k:'avg', dir:'desc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'so', dir:'asc'}, futures)}, {k:'avg', dir:'desc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'avg', dir:'asc'}, futures)}, {k:'avg', dir:'asc'});
assert.deepEqual({...ctx.recordSortForColumns({k:'n', dir:'asc'}, futures)}, {k:'n', dir:'asc'});
assert.equal(ctx.recordSortForColumns(null, futures), null);
checks += 5;

// The futures player sheet hides the same five all-empty stat boxes only for futures hitters.
assert.equal(ctx.futuresHidesHitterStat('futures'), true, 'futures sheet hides all five');
assert.equal(ctx.futuresHidesHitterStat('kbo'), false, 'kbo sheet hides none');
assert.equal(ctx.futuresHidesHitterStat('futures', undefined), true);
for (const stat of ['phAvg','ops','so','gdp','sf']) {
  assert.equal(ctx.futuresHidesHitterStat('futures', stat), true, stat);
  assert.equal(ctx.futuresHidesHitterStat('kbo', stat), false, `kbo ${stat}`);
  checks += 2;
}
for (const stat of ['avg','ab','hit','rbi','d2','d3','hr','sb','bb','hbp','ibb','runs']) {
  assert.equal(ctx.futuresHidesHitterStat('futures', stat), false, stat);
  checks++;
}

// Source wiring checks for the season table, sort fallback, and player sheet.
assert.ok(html.includes('cols=recordColumnsForLeague(cols,recLeague,recKind,recBatTab);'));
assert.ok(html.includes("if(recLeague==='futures'&&recKind==='hitter'&&recBatTab==='main')recSort=recordSortForColumns(recSort,cols);"));
assert.ok(html.includes('const hideFuturesEmpty=futuresHidesHitterStat(recLeague);'));
assert.equal((html.match(/\$\{hideFuturesEmpty\?'':`/g) || []).length, 5, 'five hitter stat boxes are conditional');
checks += 3;

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}
checks++;
console.log(`futures columns: ${checks} checks passed (5 empty columns hidden for futures hitters only)`);
