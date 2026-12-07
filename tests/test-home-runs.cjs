const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}
const ctx = vm.createContext({
  S: x => x == null ? '' : String(x).trim(),
  TODAY: new Date('2026-12-07T00:00:00+09:00'),
  rosterForYear: () => []
});
for (const name of ['hrPlayerAndNumbers', 'officialHrEntries', 'parseHrEntries']) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start > 0, `${name} exists`);
  const end = html.indexOf('\nfunction ', start + 1);
  vm.runInContext(html.slice(start, end), ctx);
}
let checks = 0;

// 1. The reported game: two homers by one batter must keep their own numbers.
const reported = {
  date: '2026-05-14',
  homeRuns: '양의지3호 2회 2점\n양의지3호 7회 1점',
  hrEntries: [
    { player: '양의지3호', inning: 2, runs: 2 },
    { player: '양의지3호', inning: 7, runs: 1 }
  ],
  kbo: { etc: { 홈런: '양의지3호4호(2회2점 7회1점 황동하)' } }
};
assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHrEntries(reported))), [
  { player: '양의지', no: 3, inning: 2, runs: 2 },
  { player: '양의지', no: 4, inning: 7, runs: 1 }
]);
checks++;

// 2. A three-homer inning spread and a second batter in the same summary.
const triple = {
  date: '2014-06-06',
  kbo: { etc: { 홈런: '강정호15호16호17호(2회2점 4회2점 7회1점 볼스테드 김강률 최병욱) 박병호22호23호(3회2점 5회1점 볼스테드 오현택) 오재원4호(9회3점 김동준)' } }
};
assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHrEntries(triple))), [
  { player: '강정호', no: 15, inning: 2, runs: 2 },
  { player: '강정호', no: 16, inning: 4, runs: 2 },
  { player: '강정호', no: 17, inning: 7, runs: 1 },
  { player: '박병호', no: 22, inning: 3, runs: 2 },
  { player: '박병호', no: 23, inning: 5, runs: 1 },
  { player: '오재원', no: 4, inning: 9, runs: 3 }
]);
checks++;

// 3. Without the official summary the stored rows still lose the repeated number: repair it.
assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHrEntries({
  date: '2026-05-14',
  hrEntries: [{ player: '양의지3호', inning: 2, runs: 2 }, { player: '양의지3호', inning: 7, runs: 1 }]
}))), [
  { player: '양의지', no: 3, inning: 2, runs: 2 },
  { player: '양의지', no: 4, inning: 7, runs: 1 }
]);
checks++;

// 4. A single homer keeps its own number.
assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHrEntries({
  date: '2026-03-12',
  kbo: { etc: { 홈런: '정수빈1호(5회1점 오석주)' } }
}))), [{ player: '정수빈', no: 1, inning: 5, runs: 1 }]);
checks++;

// 5. Plain text rows (no KBO block) still parse, and the number survives the name strip.
ctx.rosterForYear = () => [{ n: '양의지', t: 'hitter' }];
assert.deepEqual(JSON.parse(JSON.stringify(ctx.parseHrEntries({
  date: '2026-05-14',
  homeRuns: '양의지3호 2회 2점\n양의지4호 7회 1점'
}))), [
  { player: '양의지', no: 3, inning: 2, runs: 2 },
  { player: '양의지', no: 4, inning: 7, runs: 1 }
]);
checks++;
ctx.rosterForYear = () => [];

// 6. Every archived game with a multi-homer batter now numbers them apart and keeps real names.
const dataDir = path.join(__dirname, '..', 'data');
const shards = fs.readdirSync(dataDir).filter(f => /^kbo_game_records-\d{4}-/.test(f));
let multiHomerGames = 0;
for (const file of shards) {
  for (const row of JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'))) {
    const body = row.body || {};
    const lines = String(body.homeRuns || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const players = new Set(lines.map(x => (x.match(/^[가-힣]+/) || [''])[0]).filter(Boolean));
    if (![...players].some(name => lines.filter(x => x.startsWith(name)).length > 1)) continue;
    multiHomerGames++;
    const entries = ctx.parseHrEntries(body);
    const byPlayer = new Map();
    for (const entry of entries) {
      assert.ok(!/\d/.test(entry.player), `${row.game_id}: name keeps no home run number (${entry.player})`);
      byPlayer.set(entry.player, [...(byPlayer.get(entry.player) || []), entry.no]);
    }
    for (const [name, numbers] of byPlayer) {
      if (numbers.length < 2) continue;
      for (let i = 1; i < numbers.length; i++) {
        assert.equal(numbers[i], numbers[i - 1] + 1, `${row.game_id}: ${name} home run numbers ${numbers.join(',')}`);
      }
      assert.ok(numbers.every(Boolean), `${row.game_id}: ${name} numbers known`);
    }
  }
}
assert.ok(multiHomerGames > 200, `scanned multi-homer games (${multiHomerGames})`);
checks++;

// 7. The game detail row shows the home run number in front of the inning.
assert.ok(html.includes("`${esc(x.player)}${x.no?esc(String(x.no))+'호':''} ${x.inning}회 ${x.runs}점`"), 'detail row shows the number');
checks++;

console.log(`home runs: ${checks} checks passed (${multiHomerGames} multi-homer games scanned)`);
