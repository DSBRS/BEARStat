// 2024 퓨처스리그 기록 아카이브(data/futures_game_records-2024-*.json)와
// 상대팀 박스스코어(data/opp-boxscores-futures-2024.json), 정적 로더·스테일 샤드 보호 검증.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dataDir = path.join(root, 'data');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dataFiles = fs.readdirSync(dataDir);
const archiveName = dataFiles.find(n => /^futures_game_records-2024-[a-f0-9]{16}\.json$/.test(n));
assert.ok(archiveName, '2024 futures archive exists');
const rows = JSON.parse(fs.readFileSync(path.join(dataDir, archiveName), 'utf8'));
const opp = JSON.parse(fs.readFileSync(path.join(dataDir, 'opp-boxscores-futures-2024.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf8'));

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };

const finals = rows.filter(r => r.body.status === 'final');
const cancelled = rows.filter(r => r.body.status === 'cancelled');

ok('2024 archive has 127 Doosan Futures games: 96 finished + 31 cancelled, 2024-03-26 ~ 2024-10-04', () => {
  assert.equal(rows.length, 127);
  assert.equal(finals.length, 96);
  assert.equal(cancelled.length, 31);
  assert.equal(new Set(rows.map(r => r.game_id)).size, 127);
  assert.equal(rows[0].date, '2024-03-26');
  assert.equal(rows[rows.length - 1].date, '2024-10-04');
  assert.deepEqual([...new Set(rows.map(r => r.date.slice(0, 4)))], ['2024']);
  const cancelReasons = {};
  for (const r of cancelled) cancelReasons[r.body.statusText] = (cancelReasons[r.body.statusText] || 0) + 1;
  assert.equal(cancelReasons['우천취소'], 18);
  assert.equal(cancelReasons['그라운드사정'], 13);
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
    assert.equal(b.kbo.seasonId, 2024);
    assert.equal(b.kbo.parserVersion, 'futures-2.0.0');
    assert.ok(b.kbo.sourceUrl.includes('BoxScore.aspx?gameId=' + r.game_id));
    assert.equal(b.type, 'futures');
    assert.equal(b.source, 'futures');
    assert.equal(b.stage, '');
    assert.equal(b.title, '두산 vs ' + b.opp);
    assert.ok(['home', 'away'].includes(b.homeAway));
    assert.ok(['LG', 'SSG', 'KT', 'NC', '롯데', '삼성', 'KIA', '한화', '상무', '고양'].includes(b.opp), b.opp);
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

ok('totals: Doosan batters 1287 / pitchers 425, opponent batters 1306 / pitchers 447', () => {
  let obBat = 0, obPit = 0, oppBat = 0, oppPit = 0;
  for (const r of rows) {
    const b = r.body;
    if (b.status !== 'final') continue;
    const obIdx = b.homeAway === 'home' ? 1 : 0;
    obBat += b.batting.length; obPit += b.pitching.length;
    oppBat += b.kbo.hitters[1 - obIdx].length; oppPit += b.kbo.pitchers[1 - obIdx].length;
  }
  assert.equal(obBat, 1287);
  assert.equal(obPit, 425);
  assert.equal(oppBat, 1306);
  assert.equal(oppPit, 447);
});

ok('scores are integers and Team hits match batting hits sums', () => {
  const sum = (list, key) => list.reduce((acc, p) => acc + p[key], 0);
  for (const r of rows) {
    const b = r.body;
    if (b.status !== 'final') continue;
    const obIdx = b.homeAway === 'home' ? 1 : 0;
    assert.ok(Number.isInteger(b.score.d) && Number.isInteger(b.score.v), r.game_id);
    assert.equal(sum(b.batting, 'hits'), b.kbo.teamHits.d, r.game_id + ' Doosan hits');
    assert.equal(sum(b.kbo.hitters[1 - obIdx], 'hits'), b.kbo.teamHits.v, r.game_id + ' opponent hits');
    for (const p of [...b.batting, ...b.kbo.hitters[1 - obIdx]]) {
      for (const k of ['atBats', 'hits', 'doubles', 'triples', 'homeRuns', 'walks', 'hitByPitch', 'intentionalWalks', 'runs', 'rbi', 'order']) {
        assert.ok(Number.isInteger(p[k]) && p[k] >= 0, `${r.game_id} ${p.name} ${k}`);
      }
    }
    for (const p of [...b.pitching, ...b.kbo.pitchers[1 - obIdx]]) {
      assert.ok(S(p.innings) !== '', `${r.game_id} ${p.name} innings`);
      for (const k of ['hits', 'homeRuns', 'fourBalls', 'strikeouts', 'runs', 'earnedRuns', 'pitches', 'battersFaced', 'atBatsAgainst']) {
        assert.ok(Number.isInteger(p[k]) && p[k] >= 0, `${r.game_id} ${p.name} ${k}`);
      }
    }
  }
});

ok('opp-boxscores-futures-2024.json covers the 96 finished games and matches the source rows', () => {
  assert.equal(opp.schemaVersion, 1);
  assert.equal(opp.season, 2024);
  assert.equal(opp.league, 'futures');
  assert.equal(opp.count, 96);
  assert.deepEqual(Object.keys(opp.games).sort(), finals.map(r => r.game_id).sort());
  let batters = 0, pitchers = 0;
  for (const r of finals) {
    const b = r.body, g = opp.games[r.game_id];
    const oppIdx = b.homeAway === 'home' ? 0 : 1;
    assert.equal(g.date, b.date);
    assert.equal(g.opp, b.opp);
    assert.equal(g.homeAway, b.homeAway);
    assert.deepEqual(g.batting.map(p => p.name), b.kbo.hitters[oppIdx].map(p => p.name));
    assert.deepEqual(g.pitching.map(p => p.name), b.kbo.pitchers[oppIdx].map(p => p.name));
    batters += g.batting.length; pitchers += g.pitching.length;
  }
  assert.equal(batters, 1306);
  assert.equal(pitchers, 447);
  const opening = opp.games['20240327OBLG1'];
  assert.equal(opening.opp, 'LG');
  assert.equal(opening.batting[0].name, '안익훈');
  assert.equal(opening.pitching[0].name, '김영준');
  assert.equal(opening.pitching[0].innings, '5');
});

ok('2024 archive stays outside manifest.json and is protected from the stale-shard pruner', () => {
  assert.equal(manifest.tables.futures_game_records.count, 127);
  assert.equal(manifest.tables.futures_game_records.shards.length, 1);
  assert.match(manifest.tables.futures_game_records.shards[0].file, /^futures_game_records-2026-2ae8672d31b00984\.json$/);
  const futuresShards = JSON.stringify(manifest.tables.futures_game_records);
  assert.ok(!futuresShards.includes('2024'), 'futures manifest stays 2026-only');
  assert.ok(!dataFiles.includes('opp-boxscores-futures-2024.json') === false);
  const exporter = fs.readFileSync(path.join(root, 'scripts', 'export-public-records.py'), 'utf8');
  assert.ok(exporter.includes("'" + archiveName + "'"), 'STATIC_SHARDS protects the 2024 archive');
  assert.ok(exporter.includes("'futures_game_records-2025-883d52eee6dca076.json'"), 'STATIC_SHARDS keeps the 2025 archive');
});

ok('index.html registers the 2024 archive in FUTURES_STATIC_SOURCES and allows 2024 opp boxscores', () => {
  const src = html.slice(html.indexOf('const FUTURES_STATIC_SOURCES='), html.indexOf('\n', html.indexOf('const FUTURES_STATIC_SOURCES=')));
  const sources = vm.runInNewContext('(' + src.slice('const FUTURES_STATIC_SOURCES='.length).replace(/;$/, '') + ')');
  assert.equal(JSON.stringify(sources), JSON.stringify([
    { year: 2024, file: 'data/' + archiveName, count: 127 },
    { year: 2025, file: 'data/futures_game_records-2025-883d52eee6dca076.json', count: 121 },
  ]));
  const scope = html.slice(html.indexOf('function oppBoxscoreArchive(e){'), html.indexOf('function gameOpponentBoxscore(e){'));
  assert.ok(scope.includes('fy>=2024&&fy<=2026'), '2024~2026 futures scope');
});

console.log(`futures 2024 archive tests passed: ${checks} checks (127 games: 96 finished, 31 cancelled; opp 96 games / 1306 batters / 447 pitchers)`);
