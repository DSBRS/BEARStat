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

const plain = v => JSON.parse(JSON.stringify(v));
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

// ---------------------------------------------------------------
// 1. Link helpers (context, availability, player/opponent buttons)
// ---------------------------------------------------------------
const helperNames = [
  'starterDisplayName', 'lineupPositionLabel', 'gameLinkContext', 'gameLinkContextMatches',
  'gameRecordNameSet', 'playerGameRecordAvailable', 'gamePlayerLinkHTML', 'opponentMatchupTeamKey',
  'opponentMatchupLinkHTML', 'lineupEntriesFrom', 'gameLineupData', 'lineupTeamHTML', 'gameLineupHTML'
];
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = value => S(value).replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
const helperSource = [
  'const S=' + S.toString() + ';', 'const esc=' + esc.toString() + ';', constSource('LINEUP_POSITION_LABELS'), ...helperNames.map(functionSource)
].join('\n');

const obHitters = [
  {order: 1, position: '유', name: '박찬호', teamId: 'OB'},
  {order: 2, position: '三', name: '안재석', teamId: 'OB'},
  {order: 3, position: '지', name: '세베리노', teamId: 'OB'},
  {order: 4, position: '포', name: '양의지', teamId: 'OB'},
  {order: 4, position: '포', name: '윤준호', teamId: 'OB'},
  {order: 5, position: '좌', name: '김민석', teamId: 'OB'},
  {order: 6, position: '二', name: '강승호', teamId: 'OB'},
  {order: 7, position: '一', name: '양석환', teamId: 'OB'},
  {order: 8, position: '우', name: '조수행', teamId: 'OB'},
  {order: 8, position: '타', name: '박지훈', teamId: 'OB'},
  {order: 9, position: '중', name: '정수빈', teamId: 'OB'}
];
const lgHitters = [
  {order: 1, position: '중', name: '박해민', teamId: 'LG'},
  {order: 2, position: '좌', name: '송찬의', teamId: 'LG'},
  {order: 3, position: '一', name: '오스틴', teamId: 'LG'},
  {order: 4, position: '지', name: '문정빈', teamId: 'LG'},
  {order: 5, position: '三', name: '문보경', teamId: 'LG'},
  {order: 6, position: '우', name: '이재원', teamId: 'LG'},
  {order: 6, position: '우', name: '홍창기', teamId: 'LG'},
  {order: 7, position: '유', name: '구본혁', teamId: 'LG'},
  {order: 8, position: '포', name: '박동원', teamId: 'LG'},
  {order: 9, position: '二', name: '이영빈', teamId: 'LG'},
  {order: 9, position: '타', name: '손용준', teamId: 'LG'},
  {order: 9, position: '二', name: '신민재', teamId: 'LG'}
];
const batLine = name => ({name, atBats: 3, hits: 1, doubles: 0, triples: 0, homeRuns: 0, stolenBases: 0});

const regular2026 = {
  type: 'kbo', date: '2026-10-07', opp: 'LG', homeAway: 'away', kboGameId: '20261007OBLG0',
  starter: '최민석', oppStarter: '임찬규', score: {d: 5, v: 7}, stage: '', headerNo: 0,
  batting: obHitters.map(p => batLine(p.name)),
  pitching: [{name: '최민석', starter: true}, {name: '이용찬'}],
  kbo: {
    hitters: [obHitters, lgHitters],
    pitchers: [[{name: '최민석', teamId: 'OB'}], [{name: '임찬규', teamId: 'LG'}]]
  }
};
const wildcard2026 = {
  type: 'kbo', date: '2026-10-14', opp: 'LG', homeAway: 'away', kboGameId: '20261014OBLG0',
  starter: '곽빈', oppStarter: '카라스코', score: {d: 1, v: 4}, stage: '와일드카드', kbo: {seriesId: 4},
  batting: [batLine('양의지')], pitching: [{name: '곽빈', starter: true}]
};
const futures2026 = {
  type: 'futures', date: '2026-03-20', opp: 'LG', homeAway: 'away', kboGameId: '20260320OBLG0',
  starter: '김지윤', oppStarter: '이상영', score: {d: 2, v: 3}, stage: '',
  batting: [batLine('김대한')], pitching: [{name: '김지윤', starter: true}]
};
const otherYear2025 = {
  type: 'kbo', date: '2025-05-01', opp: 'LG', homeAway: 'home', kboGameId: '20250501LGOB0',
  starter: '곽빈', oppStarter: '임찬규', score: {d: 3, v: 2}, stage: '',
  batting: [batLine('양의지')], pitching: [{name: '곽빈', starter: true}]
};
const games = [regular2026, wildcard2026, futures2026, otherYear2025];

const ctx = vm.createContext({
  TODAY: new Date('2026-12-22T12:00:00+09:00'),
  Repo: { all: () => games },
  recordRenderMemo: (key, fn) => fn(),
  isCancelled: e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason)),
  hasScore: e => !!(e && e.score && String(e.score.d ?? '') !== '' && String(e.score.v ?? '') !== '' && !isNaN(+e.score.d) && !isNaN(+e.score.v)),
  isExhibition: e => String(e.stage || '') === '시범경기' || String(e.kbo?.seriesId ?? e.seriesId ?? '') === '1',
  isPostseasonRecord: e => {
    const raw = e.kbo?.seriesId ?? e.seriesId;
    const id = raw === undefined || raw === null || raw === '' ? null : Number(raw);
    const stage = String(e.stage || '').replace(/\s/g, '');
    return [3, 4, 5, 7].includes(id) || ['와일드카드', '준플레이오프', '플레이오프', '한국시리즈'].includes(stage);
  },
  RECORD_POST_STAGES: [['all', '전체'], ['4', '와일드카드'], ['3', '준플레이오프'], ['5', '플레이오프'], ['7', '한국시리즈']],
  seasonOpponentTeams: year => {
    const y = Number(year);
    return ['삼성', '롯데', y <= 1989 ? 'MBC' : 'LG', y <= 2001 ? '해태' : 'KIA', '키움', '한화', 'SSG', 'NC', 'KT', '현대'];
  },
  h2hTeamKey: value => {
    const compact = String(value ?? '').replace(/\s+/g, '');
    return ({엘지: 'LG', kt: 'KT', 케이티: 'KT', 기아: 'KIA'})[compact] || compact;
  },
  teamDisplayName: value => ({
    LG: 'LG트윈스', KT: 'KT위즈', KIA: 'KIA타이거즈', NC: 'NC다이노스', SSG: 'SSG랜더스',
    키움: '키움히어로즈', 한화: '한화이글스', 삼성: '삼성라이온즈', 롯데: '롯데자이언츠'
  })[value] || String(value ?? ''),
  bearsTeamNameForEvent: e => Number(String(e?.date || '').slice(0, 4)) <= 1998 ? 'OB베어스' : '두산베어스'
});
vm.runInContext(helperSource, ctx);

ok('gameLinkContext resolves season, postseason and futures context from the game', () => {
  assert.deepEqual(plain(ctx.gameLinkContext(regular2026)), {year: 2026, league: 'kbo', season: 'regular', postStage: 'all'});
  assert.deepEqual(plain(ctx.gameLinkContext(wildcard2026)), {year: 2026, league: 'kbo', season: 'postseason', postStage: '4'});
  assert.deepEqual(plain(ctx.gameLinkContext(futures2026)), {year: 2026, league: 'futures', season: 'regular', postStage: 'all'});
});

ok('gameLinkContextMatches keeps regular, postseason, futures and year apart', () => {
  const reg = ctx.gameLinkContext(regular2026);
  assert.equal(ctx.gameLinkContextMatches(regular2026, reg), true);
  assert.equal(ctx.gameLinkContextMatches(wildcard2026, reg), false, 'postseason is not regular season');
  assert.equal(ctx.gameLinkContextMatches(futures2026, reg), false, 'futures is not kbo');
  assert.equal(ctx.gameLinkContextMatches(otherYear2025, reg), false, 'other year is excluded');
  const post = ctx.gameLinkContext(wildcard2026);
  assert.equal(ctx.gameLinkContextMatches(wildcard2026, post), true);
  assert.equal(ctx.gameLinkContextMatches(regular2026, post), false);
});

ok('Doosan starter and batter links carry the record sheet context', () => {
  const starter = ctx.gamePlayerLinkHTML(regular2026, '최민석', 'pitcher');
  assert.ok(starter.startsWith('<button type="button" class="gamelink"'), starter);
  assert.ok(starter.includes('data-player-record="최민석"'));
  assert.ok(starter.includes('data-record-role="pitcher"'));
  assert.ok(starter.includes('data-record-year="2026"'));
  assert.ok(starter.includes('data-record-league="kbo"'));
  assert.ok(starter.includes('data-record-season="regular"'));
  assert.ok(starter.includes('data-record-poststage="all"'));
  const batter = ctx.gamePlayerLinkHTML(regular2026, '박찬호', 'hitter');
  assert.ok(batter.includes('data-player-record="박찬호"') && batter.includes('data-record-role="hitter"'));
  const postStarter = ctx.gamePlayerLinkHTML(wildcard2026, '곽빈', 'pitcher');
  assert.ok(postStarter.includes('data-record-season="postseason"') && postStarter.includes('data-record-poststage="4"'));
  const futuresStarter = ctx.gamePlayerLinkHTML(futures2026, '김지윤', 'pitcher');
  assert.ok(futuresStarter.includes('data-record-league="futures"') && futuresStarter.includes('data-record-year="2026"'));
  const futuresBatter = ctx.gamePlayerLinkHTML(futures2026, '김대한', 'hitter');
  assert.ok(futuresBatter.includes('data-record-league="futures"'));
});

ok('players with no record in the game context render as plain text instead of a dead button', () => {
  const plain = ctx.gamePlayerLinkHTML(regular2026, '신인선수', 'pitcher');
  assert.equal(plain, '<span class="gamename">신인선수</span>');
  assert.ok(!plain.includes('data-player-record'));
  assert.equal(ctx.gamePlayerLinkHTML(regular2026, '', 'pitcher'), '');
  assert.equal(ctx.gamePlayerLinkHTML(regular2026, undefined, 'hitter'), '');
});

ok('opponent links carry team, year and the opponentKind mode (pitcher vs batter)', () => {
  const pitcher = ctx.opponentMatchupLinkHTML(regular2026, '임찬규', 'hitter');
  assert.ok(pitcher.startsWith('<button type="button" class="gamelink opp"'), pitcher);
  assert.ok(pitcher.includes('data-opp-matchup="임찬규"'));
  assert.ok(pitcher.includes('data-opp-matchup-team="LG"'));
  assert.ok(pitcher.includes('data-opp-matchup-year="2026"'));
  assert.ok(pitcher.includes('data-opp-matchup-kind="hitter"'), 'opponent pitcher opens the 타자(우리 타자 vs 상대팀 투수) view');
  const batter = ctx.opponentMatchupLinkHTML(regular2026, '박해민', 'pitcher');
  assert.ok(batter.includes('data-opp-matchup="박해민"'));
  assert.ok(batter.includes('data-opp-matchup-kind="pitcher"'), 'opponent batter opens the 투수(우리 투수 vs 상대팀 타자) view');
  const edu = {type: 'edu', date: '2026-10-07', opp: '세이부 라이온즈'};
  assert.equal(ctx.opponentMatchupLinkHTML(edu, '스가이 신야', 'hitter'), '<span class="gamename">스가이 신야</span>', 'non-KBO opponent has no 상대전적');
  assert.equal(ctx.opponentMatchupLinkHTML({type: 'kbo', date: '2026-10-07', opp: 'LG'}, '', 'hitter'), '');
});

// ---------------------------------------------------------------
// 2. Lineup section (kbo.hitters, upcoming lineup fields, batters)
// ---------------------------------------------------------------
ok('gameLineupData splits kbo.hitters into Doosan and opponent lineups with order runs', () => {
  const data = ctx.gameLineupData(regular2026);
  assert.equal(data.doosan.length, obHitters.length);
  assert.equal(data.opp.length, lgHitters.length);
  assert.deepEqual(plain(data.doosan[0]), {name: '박찬호', order: 1, position: '유', teamId: 'OB'});
  assert.ok(data.doosan.some(p => p.name === '윤준호' && p.order === 4), 'substitute keeps his batting order slot');
  assert.deepEqual(plain(data.opp[0]), {name: '박해민', order: 1, position: '중', teamId: 'LG'});
  assert.equal(ctx.gameLineupData({type: 'edu', date: '2026-10-07', opp: '세이부 라이온즈', starter: '박신지'}), null);
});

ok('gameLineupHTML renders both teams, starters 1-9 with positions, substitutes and clickable names', () => {
  const out = ctx.gameLineupHTML(regular2026);
  assert.ok(out.startsWith('<div class="starter-lineup" data-starter-lineup'), out.slice(0, 120));
  assert.ok(out.includes('data-lineup-team="doosan"') && out.includes('data-lineup-team="opp"'));
  assert.ok(out.includes('<div class="lineup-team-name">두산베어스</div>'));
  assert.ok(out.includes('<div class="lineup-team-name">LG트윈스</div>'));
  // 9 starters per team, substitutes separated.
  assert.equal((out.match(/class="lineup-row"/g) || []).length, 18);
  assert.ok(out.includes('<div class="lineup-row" data-lineup-order="1"><span class="lineup-order">1</span><span class="lineup-pos">유격</span><button type="button" class="gamelink" data-player-record="박찬호"'));
  assert.ok(out.includes('<div class="lineup-row" data-lineup-order="1"><span class="lineup-order">1</span><span class="lineup-pos">중견</span><button type="button" class="gamelink opp" data-opp-matchup="박해민"'));
  assert.ok(out.includes('data-opp-matchup-kind="pitcher"'), 'opponent lineup batter opens the 상대팀 타자 matchup');
  assert.ok(out.includes('data-player-record="양의지"') && out.includes('<span class="lineup-pos">포수</span>'));
  // Substitutes live under the 교체 block, not as extra 1-9 rows.
  const subsAt = out.indexOf('data-lineup-subs');
  assert.ok(subsAt > 0);
  assert.ok(out.slice(subsAt).includes('data-player-record="윤준호"') && out.slice(subsAt).includes('data-player-record="박지훈"'));
  assert.ok(out.slice(subsAt).includes('data-opp-matchup="홍창기"') && out.slice(subsAt).includes('data-opp-matchup="신민재"'));
});

ok('lineup data also reads upcoming game lineup fields (lineup / oppLineup / batters)', () => {
  const upcoming = {
    type: 'kbo', date: '2027-03-20', opp: 'KT', homeAway: 'away', kboGameId: '20270320OBKT0',
    status: 'scheduled', starter: '', oppStarter: '', batting: [], pitching: [],
    lineup: ['정수빈', '박찬호', '양의지'], oppLineup: ['김민혁', '강백호']
  };
  const data = ctx.gameLineupData(upcoming);
  assert.deepEqual(plain(data.doosan.map(p => p.name)), ['정수빈', '박찬호', '양의지']);
  assert.deepEqual(plain(data.doosan.map(p => p.order)), [1, 2, 3]);
  assert.deepEqual(plain(data.opp.map(p => p.name)), ['김민혁', '강백호']);
  const out = ctx.gameLineupHTML(upcoming);
  assert.ok(out.includes('data-starter-lineup'));
  // No 2027 games exist in the stub, so Doosan names stay plain until records arrive; opponent names stay links.
  assert.ok(out.includes('<span class="gamename">정수빈</span>'), 'scheduled Doosan batter without a record is not a dead link');
  assert.ok(out.includes('data-opp-matchup="김민혁"') && out.includes('data-opp-matchup-kind="pitcher"'));
  // Object lineups with order/position and a combined batters list with teamId also work.
  const objectLineup = ctx.gameLineupData({
    type: 'kbo', date: '2027-03-20', opp: 'KT',
    lineup: [{name: '정수빈', order: 1, position: '중'}, {name: '박찬호', order: 2, position: '유'}],
    oppLineup: [{name: '김민혁', order: 1, position: '중'}]
  });
  assert.deepEqual(plain(objectLineup.doosan[0]), {name: '정수빈', order: 1, position: '중', teamId: ''});
  const batSplit = ctx.gameLineupData({
    type: 'kbo', date: '2027-03-20', opp: 'KT',
    batters: [{name: '정수빈', teamId: 'OB', order: 1, position: '중'}, {name: '김민혁', teamId: 'KT', order: 1, position: '중'}]
  });
  assert.deepEqual(plain(batSplit.doosan.map(p => p.name)), ['정수빈']);
  assert.deepEqual(plain(batSplit.opp.map(p => p.name)), ['김민혁']);
});

ok('game detail, batter table, card and schedule row wire the new links', () => {
  const detailSrc = html.slice(html.indexOf('function detail(e){'), html.indexOf('function gamePitchingTable(e){'));
  assert.ok(detailSrc.includes("gamePlayerLinkHTML(e,stName,'pitcher')"));
  assert.ok(detailSrc.includes("opponentMatchupLinkHTML(e,ostName,'hitter')"));
  assert.ok(detailSrc.includes('out+=gameLineupHTML(e);'));
  const batterSrc = html.slice(html.indexOf('function batterTable('), html.indexOf('function seriesBattingForGame('));
  assert.ok(batterSrc.includes('gameBatterNameLinkHTML(game,p)') && batterSrc.includes("gamePlayerSeasonLinkHTML(game,p.name,'hitter')"), 'batter table wires the name to the game sheet and the small button to the season record');
  assert.ok(!batterSrc.includes('>당일</button>'), 'the old 당일 button label is gone');
  const batterNameLink = functionSource('gameBatterNameLinkHTML');
  assert.ok(batterNameLink.includes('class="gamelink"') && batterNameLink.includes('data-gamebatter=') && batterNameLink.includes('data-gamedate='), 'player name opens that game\'s batting sheet');
  assert.ok(batterNameLink.includes('>${name}</button>'));
  const seasonLink = functionSource('gamePlayerSeasonLinkHTML');
  assert.ok(seasonLink.includes('class="gamebatter-alt"') && seasonLink.includes('data-player-record=') && seasonLink.includes('data-record-year="${ctx.year}"'), '시즌 button opens the player season record for that game year');
  assert.ok(seasonLink.includes('>시즌</button>'));
  assert.ok(seasonLink.includes("role==='pitcher'?'pitcher':'hitter'"));
  const cardSrc = html.slice(html.indexOf('function gameCard('), html.indexOf('function showUpcomingScheduleTime('));
  assert.ok(cardSrc.includes("gamePlayerLinkHTML(e,st,'pitcher')"));
  assert.ok(cardSrc.includes("opponentMatchupLinkHTML(e,ost,'hitter')"));
  const evSrc = html.slice(html.indexOf('function evRow('), html.indexOf('function evInfoLines('));
  assert.ok(evSrc.includes("gamePlayerLinkHTML(e,starterDisplayName(e.starter),'pitcher')"));
  const pitchSrc = html.slice(html.indexOf('function gamePitchingTable('), html.indexOf('function batterTable('));
  assert.ok(pitchSrc.includes("gamePlayerLinkHTML(e,p.name,'pitcher')"));
});

// ---------------------------------------------------------------
// 3. Opponent link intent (#/opponent state)
// ---------------------------------------------------------------
const opponentBase = {
  TODAY: new Date('2026-12-22T12:00:00+09:00'),
  S, esc,
  opponentKind: 'hitter', opponentYear: 2026, opponentSeason: 'regular', opponentPostStage: 'all',
  h2h: '', opponentPlayerTarget: null, opponentLinkIntent: null, opponentLinkNotice: null,
  opponentMatchupSort: null, opponentMatchupJob: null, opponentRelayJob: null, opponentPitcherRelayJob: null,
  opponentDefenseJob: null, oppHistorySheet: null, matchupsStarted: 0, choices: [],
  opponentAvailableYears: () => [2026, 2025],
  seasonOpponentTeams: year => ['LG', 'KT', '키움', 'KIA'],
  opponentPlayerChoices: () => opponentBase.choices,
  startOpponentMatchups: () => { opponentBase.matchupsStarted++; },
  isOpponentPlayerMatchup: () => !!(opponentBase.opponentPlayerTarget && opponentBase.opponentPlayerTarget.opp === opponentBase.h2h && opponentBase.opponentPlayerTarget.role === opponentBase.opponentKind),
  teamDisplayName: ctx.teamDisplayName
};
const oppCtx = vm.createContext(opponentBase);
vm.runInContext([functionSource('applyOpponentLinkIntent'), functionSource('opponentLinkNoticeHTML')].join('\n'), oppCtx);
const resetOpponent = () => {
  opponentBase.opponentKind = 'hitter'; opponentBase.opponentYear = 2026; opponentBase.opponentSeason = 'regular';
  opponentBase.opponentPostStage = 'all'; opponentBase.h2h = ''; opponentBase.opponentPlayerTarget = null;
  opponentBase.opponentLinkIntent = null; opponentBase.opponentLinkNotice = null; opponentBase.matchupsStarted = 0;
};

ok('opponent starter link opens #/opponent with the team and opposing pitcher selected', () => {
  resetOpponent();
  opponentBase.choices = ['임찬규', '박해민', '김진수'];
  opponentBase.opponentLinkIntent = {name: '임찬규', team: 'LG', year: 2026, kind: 'hitter'};
  oppCtx.applyOpponentLinkIntent('opponent');
  assert.equal(oppCtx.opponentKind, 'hitter');
  assert.equal(oppCtx.h2h, 'LG');
  assert.equal(oppCtx.opponentYear, 2026);
  assert.equal(oppCtx.opponentSeason, 'all');
  assert.equal(oppCtx.opponentPostStage, 'all');
  assert.deepEqual(JSON.parse(JSON.stringify(oppCtx.opponentPlayerTarget)), {name: '임찬규', opp: 'LG', role: 'hitter'});
  assert.equal(oppCtx.opponentLinkNotice, null);
  assert.equal(opponentBase.matchupsStarted, 1, 'matchup relay loading starts right away');
});

ok('opponent batter link opens #/opponent in the 투수(상대팀 타자) mode with the batter selected', () => {
  resetOpponent();
  opponentBase.choices = ['임찬규', '박해민', '김진수'];
  opponentBase.opponentLinkIntent = {name: '박해민', team: 'LG', year: 2026, kind: 'pitcher'};
  oppCtx.applyOpponentLinkIntent('opponent');
  assert.equal(oppCtx.opponentKind, 'pitcher');
  assert.equal(oppCtx.h2h, 'LG');
  assert.deepEqual(JSON.parse(JSON.stringify(oppCtx.opponentPlayerTarget)), {name: '박해민', opp: 'LG', role: 'pitcher'});
  assert.equal(oppCtx.opponentLinkNotice, null);
  assert.equal(opponentBase.matchupsStarted, 1);
});

ok('a pitcher or batter missing from the matchup list still moves to the team and shows a notice', () => {
  resetOpponent();
  opponentBase.choices = ['임찬규', '박해민'];
  opponentBase.opponentLinkIntent = {name: '이상영', team: 'LG', year: 2026, kind: 'hitter'};
  oppCtx.applyOpponentLinkIntent('opponent');
  assert.equal(oppCtx.h2h, 'LG');
  assert.equal(oppCtx.opponentKind, 'hitter');
  assert.equal(oppCtx.opponentPlayerTarget, null, 'no broken empty matchup target');
  assert.equal(opponentBase.matchupsStarted, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(oppCtx.opponentLinkNotice)), {name: '이상영', team: 'LG', year: 2026, kind: 'hitter'});
  const notice = oppCtx.opponentLinkNoticeHTML();
  assert.ok(notice.includes('data-opponent-link-notice') && notice.includes('이상영') && notice.includes('LG트윈스'));
  // Changing the filters hides the stale notice; picking a player also hides it.
  oppCtx.opponentKind = 'pitcher';
  assert.equal(oppCtx.opponentLinkNoticeHTML(), '');
  oppCtx.opponentKind = 'hitter';
  oppCtx.opponentPlayerTarget = {name: '임찬규', opp: 'LG', role: 'hitter'};
  assert.equal(oppCtx.opponentLinkNoticeHTML(), '');
});

ok('opponent intent is only applied on the opponent route with a pending intent', () => {
  resetOpponent();
  opponentBase.choices = ['임찬규'];
  oppCtx.applyOpponentLinkIntent('opponent');
  assert.equal(oppCtx.h2h, '', 'no pending intent leaves state untouched');
  opponentBase.opponentLinkIntent = {name: '임찬규', team: 'LG', year: 2026, kind: 'hitter'};
  oppCtx.applyOpponentLinkIntent('records');
  assert.equal(oppCtx.h2h, '', 'other routes ignore the pending intent');
  assert.ok(oppCtx.opponentLinkIntent, 'pending intent kept for the opponent route');
  // Out-of-range year keeps the current opponent year; unknown team clears the team.
  resetOpponent();
  opponentBase.opponentLinkIntent = {name: '임찬규', team: '세이부라이온즈', year: 1999, kind: 'hitter'};
  oppCtx.applyOpponentLinkIntent('opponent');
  assert.equal(oppCtx.opponentYear, 2026);
  assert.equal(oppCtx.h2h, '');
  assert.equal(oppCtx.opponentPlayerTarget, null);
  assert.equal(oppCtx.opponentLinkNotice, null);
});

// ---------------------------------------------------------------
// 4. Record sheet intent (records route state)
// ---------------------------------------------------------------
const recordBase = {
  TODAY: new Date('2026-12-22T12:00:00+09:00'),
  desktopQuery: '곽빈', CAREER_HISTORY_PAGE_SIZE: 30,
  RECORD_POST_STAGES: [['all', '전체'], ['4', '와일드카드'], ['3', '준플레이오프'], ['5', '플레이오프'], ['7', '한국시리즈']],
  recKind: 'hitter', recScope: 'season', recSeason: 'regular', recPostStage: 'all', recPeriod: 'season',
  recLeague: 'kbo', recYear: 2026, recSort: {k: 'avg', dir: 'desc'}, recBatTab: 'main', recPitchTab: 'pitching',
  playerSheet: null, playerHistoryStat: null, pitcherHistoryStat: null, playerOrderHistory: null,
  playerMilestoneScope: 'career', pitcherHistoryRole: 'all', playerDefensePosition: null,
  careerPitchDetailStat: null, careerHistoryLimit: 0, playerTableSearch: {records: '검색중', opponent: ''},
  desktopRecordIntent: null, gameRecordIntent: null
};
const recCtx = vm.createContext(recordBase);
vm.runInContext(functionSource('applyDesktopRecordIntent'), recCtx);

ok('game record intent opens the season record sheet in the game year and league', () => {
  Object.assign(recordBase, {
    recKind: 'hitter', recScope: 'career', recSeason: 'all', recPostStage: '7', recPeriod: 'week',
    recLeague: 'kbo', recYear: 2024, recSort: {k: 'hr', dir: 'asc'}, recBatTab: 'situation',
    playerSheet: null, playerMilestoneScope: 'career', playerTableSearch: {records: '남아있는검색', opponent: ''},
    desktopRecordIntent: null,
    gameRecordIntent: {name: '최민석', role: 'pitcher', year: 2026, league: 'kbo', season: 'regular', postStage: 'all'}
  });
  recCtx.applyDesktopRecordIntent('records');
  assert.equal(recCtx.recKind, 'pitcher');
  assert.equal(recCtx.recScope, 'season');
  assert.equal(recCtx.recSeason, 'regular');
  assert.equal(recCtx.recPostStage, 'all');
  assert.equal(recCtx.recPeriod, 'season');
  assert.equal(recCtx.recLeague, 'kbo');
  assert.equal(recCtx.recYear, 2026);
  assert.equal(recCtx.recSort, null);
  assert.equal(recCtx.recBatTab, 'main');
  assert.equal(recCtx.recPitchTab, 'pitching');
  assert.equal(recCtx.playerSheet, '최민석');
  assert.equal(recCtx.playerMilestoneScope, 'season');
  assert.equal(recCtx.playerTableSearch.records, '', 'opening from a game does not leave a stale table filter');
  assert.equal(recCtx.gameRecordIntent, null, 'intent consumed once');
});

ok('batter, postseason and futures record intents keep their own context', () => {
  Object.assign(recordBase, {gameRecordIntent: {name: '박찬호', role: 'hitter', year: 2026, league: 'kbo', season: 'regular', postStage: 'all'}});
  recCtx.applyDesktopRecordIntent('records');
  assert.equal(recCtx.recKind, 'hitter');
  assert.equal(recCtx.playerSheet, '박찬호');
  assert.equal(recCtx.recLeague, 'kbo');
  assert.equal(recCtx.recYear, 2026);

  Object.assign(recordBase, {gameRecordIntent: {name: '곽빈', role: 'pitcher', year: 2026, league: 'kbo', season: 'postseason', postStage: '4'}});
  recCtx.applyDesktopRecordIntent('records');
  assert.equal(recCtx.recSeason, 'postseason');
  assert.equal(recCtx.recPostStage, '4');
  assert.equal(recCtx.playerSheet, '곽빈');

  Object.assign(recordBase, {gameRecordIntent: {name: '김지윤', role: 'pitcher', year: 2025, league: 'futures', season: 'regular', postStage: 'all'}});
  recCtx.applyDesktopRecordIntent('records');
  assert.equal(recCtx.recLeague, 'futures');
  assert.equal(recCtx.recYear, 2025);
  assert.equal(recCtx.recSeason, 'regular');
  assert.equal(recCtx.recPostStage, 'all');
  assert.equal(recCtx.playerSheet, '김지윤');
});

ok('desktop search intent keeps its 베어스통산 sheet behavior', () => {
  Object.assign(recordBase, {
    recKind: 'pitcher', recScope: 'season', recSeason: 'regular', recLeague: 'futures', recYear: 2025,
    playerMilestoneScope: 'season', playerTableSearch: {records: '', opponent: ''},
    desktopRecordIntent: {name: '양의지', role: 'hitter'}, gameRecordIntent: null
  });
  recCtx.applyDesktopRecordIntent('records');
  assert.equal(recCtx.recKind, 'hitter');
  assert.equal(recCtx.recScope, 'bears');
  assert.equal(recCtx.recSeason, 'regular');
  assert.equal(recCtx.recLeague, 'kbo');
  assert.equal(recCtx.playerSheet, '양의지');
  assert.equal(recCtx.playerMilestoneScope, 'bears');
  assert.equal(recCtx.playerTableSearch.records, '양의지');
});

ok('record intent ignores other routes', () => {
  Object.assign(recordBase, {recYear: 2024, playerSheet: null, gameRecordIntent: {name: '최민석', role: 'pitcher', year: 2026, league: 'kbo', season: 'regular', postStage: 'all'}});
  recCtx.applyDesktopRecordIntent('home');
  assert.equal(recCtx.recYear, 2024);
  assert.equal(recCtx.playerSheet, null);
  assert.ok(recCtx.gameRecordIntent, 'pending intent waits for the records route');
});

// ---------------------------------------------------------------
// 5. Wiring & styles
// ---------------------------------------------------------------
ok('click wiring sends player links to records and opponent links to the opponent tab', () => {
  const handler = html.slice(html.indexOf("const recordLink=ev.target.closest('[data-player-record]')"), html.indexOf("const t=ev.target.closest('[data-careerpitchdetail]"));
  assert.ok(handler.includes('openGamePlayerRecord(recordLink.dataset.playerRecord,recordLink.dataset.recordRole'));
  assert.ok(handler.includes('openOpponentMatchup(matchupLink.dataset.oppMatchup'));
  assert.ok(handler.includes('ev.preventDefault()') && handler.includes('ev.stopPropagation()'));
  const openPlayer = functionSource('openGamePlayerRecord');
  assert.ok(openPlayer.includes("location.hash='#/records'") && openPlayer.includes('gameRecordIntent='));
  const openOpponent = functionSource('openOpponentMatchup');
  assert.ok(openOpponent.includes("location.hash='#/opponent'") && openOpponent.includes('opponentLinkIntent='));
  const routeStart = html.indexOf('function route(){');
  const routeSrc = html.slice(routeStart, html.indexOf("document.addEventListener('input',ev=>{if(ev.target.matches('[data-careerinput]'))updateCareerRates()});", routeStart));
  assert.ok(routeSrc.includes('applyOpponentLinkIntent(r);'), 'route applies the pending opponent intent');
  assert.ok(routeSrc.indexOf('applyDesktopRecordIntent(r);') < routeSrc.indexOf('applyOpponentLinkIntent(r);'));
  assert.ok(routeSrc.includes("if(r!=='records')gameRecordIntent=null") && routeSrc.includes("if(r!=='opponent')opponentLinkIntent=null"));
  const viewSrc = html.slice(html.indexOf('function opponentStatsView(){'), html.indexOf('function adminCalendar('));
  assert.equal((viewSrc.match(/opponentLinkNoticeHTML\(\)/g) || []).length, 2, 'notice shown on the pitcher tab and hitter team view');
});

ok('link styles use theme variables and keep a comfortable touch target', () => {
  const linkCss = (/\.gamelink\{[^}]*\}/.exec(html) || [''])[0];
  assert.ok(linkCss.includes('color:var(--navy)') && linkCss.includes('min-height:28px'));
  assert.ok(linkCss.includes('text-decoration:underline'));
  assert.ok(html.includes('.starter-lineup{display:grid;grid-template-columns:1fr 1fr'));
  assert.ok(html.includes('.gamebatter-alt{'));
  assert.ok(html.includes('.gamelink.opp{text-decoration:none}'), 'opponent links have no default underline');
  assert.ok(html.includes('@media(hover:hover){.gamelink.opp:hover{text-decoration:underline;'), 'opponent links keep a subtle hover underline');
  assert.ok(html.includes('data-starter-lineup'));
});

console.log(`starter lineup links: ${checks} checks passed`);
