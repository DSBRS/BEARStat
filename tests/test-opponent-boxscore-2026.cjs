// 2026 시즌 상대팀 타자·투수 박스스코어: 별도 아카이브(data/opp-boxscores-2026.json)와
// 경기 상세의 [두산 | 상대팀] 세그먼트 토글을 검증한다.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const oppData = JSON.parse(fs.readFileSync(path.join(root, 'data', 'opp-boxscores-2026.json'), 'utf8'));
const archiveFile = fs.readdirSync(path.join(root, 'data')).find(name => /^kbo_game_records-2026-[a-f0-9]+\.json$/.test(name));
assert.ok(archiveFile, '2026 kbo_game_records archive exists');
const archive = JSON.parse(fs.readFileSync(path.join(root, 'data', archiveFile), 'utf8'));

// Every inline script must still parse.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = value => S(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const finalKboGames = archive.filter(row => {
  const body = row.body || {};
  const stage = body.stage || '';
  const score = body.score || {};
  return body.type === 'kbo' && body.status === 'final' && ['', '와일드카드'].includes(stage)
    && S(score.d) !== '' && S(score.v) !== '';
});
const excludedGames = archive.filter(row => {
  const body = row.body || {};
  if (body.type !== 'kbo') return false;
  const stage = body.stage || '';
  return !(body.status === 'final' && ['', '와일드카드'].includes(stage));
});

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

ok('opp-boxscores-2026.json covers all 145 regular-season/postseason final games from the archive', () => {
  assert.equal(oppData.schemaVersion, 1);
  assert.equal(oppData.season, 2026);
  assert.equal(oppData.count, 145);
  assert.equal(finalKboGames.length, 145, '144 regular-season + 1 wildcard final games');
  assert.deepEqual(Object.keys(oppData.games).sort(), finalKboGames.map(row => row.game_id).sort());
  assert.equal(Object.keys(oppData.games).length, 145);
  assert.ok(excludedGames.length > 0, 'cancelled/scheduled/exhibition games exist and are excluded');
  for (const row of excludedGames) assert.ok(!oppData.games[row.game_id], `excluded game must not be in opponent archive: ${row.game_id}`);
});

ok('every archived opponent boxscore has complete batter and pitcher lines matching the source archive', () => {
  for (const row of finalKboGames) {
    const saved = oppData.games[row.game_id];
    const body = row.body;
    const kbo = body.kbo || {};
    const srcBatters = (kbo.hitters || []).flat().filter(p => p && p.teamId && p.teamId !== 'OB');
    const srcPitchers = (kbo.pitchers || []).flat().filter(p => p && p.teamId && p.teamId !== 'OB');
    assert.equal(saved.date, body.date);
    assert.equal(saved.opp, body.opp);
    assert.ok(saved.oppTeamId && saved.oppTeamId !== 'OB');
    assert.equal(saved.batting.length, srcBatters.length, `${row.game_id}: batter count`);
    assert.equal(saved.pitching.length, srcPitchers.length, `${row.game_id}: pitcher count`);
    assert.ok(saved.batting.length > 0 && saved.pitching.length > 0, `${row.game_id}: both sides present`);
    assert.deepEqual(saved.batting.map(p => p.name), srcBatters.map(p => p.name));
    assert.deepEqual(saved.pitching.map(p => p.name), srcPitchers.map(p => p.name));
    for (const p of saved.batting) {
      assert.ok(S(p.name)); assert.ok(Number.isFinite(p.atBats)); assert.ok(Number.isFinite(p.hits));
      assert.ok(Number.isFinite(p.doubles)); assert.ok(Number.isFinite(p.triples));
      assert.ok(Number.isFinite(p.homeRuns)); assert.ok(Number.isFinite(p.stolenBases));
    }
    for (const p of saved.pitching) {
      assert.ok(S(p.name)); assert.ok(S(p.innings) !== '', `${row.game_id}: pitcher innings`);
      assert.ok(Number.isFinite(p.earnedRuns)); assert.ok(Number.isFinite(p.hits));
      assert.ok(Number.isFinite(p.strikeouts)); assert.ok(Number.isFinite(p.walks));
    }
  }
  const sample = oppData.games['20260920OBKT0'];
  assert.equal(sample.opp, 'KT');
  const jang = sample.batting.find(p => p.name === '장준원');
  assert.deepEqual({ atBats: jang.atBats, hits: jang.hits, homeRuns: jang.homeRuns, rbi: jang.rbi }, { atBats: 4, hits: 2, homeRuns: 2, rbi: 5 });
  const ko = sample.pitching.find(p => p.name === '고영표');
  assert.deepEqual({ innings: ko.innings, earnedRuns: ko.earnedRuns, strikeouts: ko.strikeouts, hits: ko.hits }, { innings: '7', earnedRuns: 1, strikeouts: 4, hits: 3 });
});

// ---- detail() rendering context ----
const detailSrc = html.slice(html.indexOf('function detail(e){'), html.indexOf('function gamePitchingTable(e){'));
assert.ok(detailSrc.length > 0 && detailSrc.includes('function detail(e){'), 'detail source slice');
const pitchSrc = html.slice(html.indexOf('function gamePitchingTable(e){'), html.indexOf('function batterTable('));
const batterSrc = html.slice(html.indexOf('function batterTable('), html.indexOf('function seriesBattingForGame('));
assert.ok(pitchSrc.includes('function gamePitchingTable(e){') && batterSrc.includes('function batterTable('));

function makeCtx() {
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
    }
  });
  vm.runInContext(detailSrc + '\n' + pitchSrc + '\n' + batterSrc, ctx);
  return ctx;
}

const archiveByGame = Object.fromEntries(archive.map(row => [row.game_id, row.body]));
const sampleBody = archiveByGame['20260920OBKT0'];
const sampleGame = { ...sampleBody, id: 'kbo-20260920OBKT0' };

ok('경기 상세 defaults to 두산 boxscores and shows a .seg-toggle with 두산 | KT', () => {
  const ctx = makeCtx();
  const out = ctx.detail(sampleGame);
  assert.ok(out.includes('class="seg-toggle game-box-toggle"'), 'seg-toggle toggle present');
  assert.ok(out.includes('data-gbs="doosan"') && out.includes('data-gbs="opp"'));
  assert.ok(out.includes('aria-pressed="true">두산</button>'));
  assert.ok(out.includes('aria-pressed="false">KT</button>'));
  assert.ok(out.includes('두산 타자') && out.includes('두산 투수'));
  assert.ok(out.includes('박신지') && out.includes('양석환'));
  assert.ok(!out.includes('KT 타자') && !out.includes('KT 투수'), 'opponent tables stay hidden by default');
  assert.ok(!out.includes('<span class="gamename">고영표</span>'), 'opponent pitcher table hidden by default');
  assert.ok(out.indexOf('game-box-toggle') < out.indexOf('두산 타자'), 'toggle sits above the boxscore tables');
});

ok('switching the toggle to 상대팀 shows opponent batter and pitcher lines as plain text', () => {
  const ctx = makeCtx();
  vm.runInContext('gameBoxScoreSides["20260920OBKT0"]="opp"', ctx);
  const out = ctx.detail(sampleGame);
  assert.ok(out.includes('data-game-boxside="opp"'));
  assert.ok(out.includes('class="chip on" data-gbs="opp"') && out.includes('aria-pressed="true">KT</button>'));
  assert.ok(out.includes('aria-pressed="false">두산</button>'));
  assert.ok(out.includes('KT 타자') && out.includes('KT 투수'));
  assert.ok(!out.includes('두산 타자') && !out.includes('두산 투수'));
  assert.ok(out.includes('<span class="gamename">장준원</span>'), 'opponent batter plain text');
  assert.ok(out.includes('<span class="gamename">고영표</span>'), 'opponent pitcher plain text');
  const box = out.slice(out.indexOf('class="game-boxscore"'));
  assert.ok(!box.includes('data-gamebatter="장준원"'), 'no Doosan game-sheet links for opponent batters');
  assert.ok(!box.includes('data-player-record="장준원"'), 'no season links for opponent batters');
  assert.ok(!box.includes('data-gamebatter="고영표"') && !box.includes('data-opp-link="고영표"'), 'no links for opponent pitchers');
  assert.ok(!box.includes('class="gamelink"') && !box.includes('class="playerlink"'), 'no linked names on opponent side');
  assert.ok(out.includes('>1.29<'), 'ERA computed for 고영표: 1 ER over 7 IP');
  assert.ok(out.includes('<td>7</td>'), 'innings shown');
  // Back to 두산 restores the original default view.
  vm.runInContext('gameBoxScoreSides["20260920OBKT0"]="doosan"', ctx);
  assert.equal(ctx.detail(sampleGame), makeCtx().detail(sampleGame));
});

ok('opponent archive file is used even when event.kbo boxscore is missing', () => {
  const ctx = makeCtx();
  ctx.__oppGames = oppData.games;
  vm.runInContext("OPP_BOXSCORES['2026']=__oppGames", ctx);
  const noKbo = { ...sampleGame, kbo: {} };
  const out = ctx.detail(noKbo);
  assert.ok(out.includes('game-box-toggle') && out.includes('>KT</button>'));
  vm.runInContext('gameBoxScoreSides["20260920OBKT0"]="opp"', ctx);
  const oppOut = ctx.detail(noKbo);
  assert.ok(oppOut.includes('KT 타자') && oppOut.includes('장준원') && oppOut.includes('고영표'));
});

ok('scope stays on 2001~2026 KBO regular/postseason 2026: exhibition, cancelled and out-of-range games have no toggle', () => {
  const ctx = makeCtx();
  const exhibition = { ...archiveByGame['20260312WOOB0'], id: 'kbo-20260312WOOB0' };
  assert.equal(exhibition.stage, '시범경기');
  assert.ok(!ctx.detail(exhibition).includes('game-box-toggle'), 'exhibition keeps existing view');
  const cancelled = { ...archiveByGame['20260409WOOB0'], id: 'kbo-20260409WOOB0' };
  assert.ok(!ctx.detail(cancelled).includes('game-box-toggle'), 'cancelled game has no boxscore toggle');
  const y2000 = { ...sampleGame, date: '2000-09-20', kboGameId: '20000920OBKT0', id: 'kbo-20000920OBKT0' };
  const y2027 = { ...sampleGame, date: '2027-09-20', kboGameId: '20270920OBKT0', id: 'kbo-20270920OBKT0' };
  assert.ok(!ctx.detail(y2000).includes('game-box-toggle'), 'pre-2001 game keeps existing view');
  assert.ok(!ctx.detail(y2027).includes('game-box-toggle'), 'post-2026 game keeps existing view');
  const playoff = { ...sampleGame, id: 'kbo-20260920OBKT0', stage: '한국시리즈' };
  assert.ok(ctx.detail(playoff).includes('game-box-toggle'), 'postseason games are included');
  const y2025 = { ...sampleGame, date: '2025-09-20', kboGameId: '20250920OBKT0', id: 'kbo-20250920OBKT0', kbo: {} };
  ctx.__oppGames = oppData.games;
  vm.runInContext("OPP_BOXSCORES['2026']=__oppGames", ctx);
  assert.ok(!ctx.detail(y2025).includes('game-box-toggle'), 'the 2026 archive does not apply to 2025');
  assert.ok(!ctx.detail(exhibition).includes('game-box-toggle'), 'exhibition still excluded even with file loaded');
});

ok('toggle click handler, lazy loader, and styling are wired', () => {
  assert.ok(html.includes('[data-schedview],[data-gbs]'));
  assert.ok(html.includes("else if(t.dataset.gbs!==undefined){const side=t.dataset.gbs;if(['doosan','opp'].includes(side)){gameBoxScoreSides[S(t.dataset.gbe)]=side;keep()}}"));
  assert.ok(detailSrc.includes('ensureOppBoxscores(archive.key);'));
  assert.ok(detailSrc.includes('function ensureOppBoxscores(key){'));
  assert.ok(detailSrc.includes("futuresKey=String(key).match(/^futures-(\\d{4})$/)"));
  assert.ok(detailSrc.includes("file:`data/opp-boxscores-futures-${fyear}.json`,season:fyear,league:'futures'"));
  assert.ok(detailSrc.includes('file:`data/opp-boxscores-${key}.json`'));
  assert.ok(detailSrc.includes("fetch(new URL(spec.file,new URL('.',location.href)),{cache:'no-cache'})"));
  assert.ok(html.includes('.game-box-toggle.seg-toggle{margin:14px 0 0;max-width:100%}'));
  assert.ok(html.includes('.game-box-toggle.seg-toggle button{min-width:64px}'));
  assert.ok(detailSrc.includes('data-gbe="${esc(boxKey)}"') && detailSrc.includes('data-gbs="${key}"'));
  assert.ok(batterSrc.includes('gameBatterNameLinkHTML(game,p)') && batterSrc.includes("gamePlayerSeasonLinkHTML(game,p.name,'hitter')"));
  assert.ok(pitchSrc.includes("gamePlayerLinkHTML(e,p.name,'pitcher')"));
});

console.log(`2026 opponent boxscore tests passed: ${checks} checks (${oppData.count} games, ${oppData.games ? 'archive seed' : 'no archive'})`);
