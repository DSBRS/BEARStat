const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const scheduleRows = JSON.parse(fs.readFileSync(path.join(root, 'data', 'kbo-schedule-2027.json'), 'utf8'));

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

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const scheduleEvents = scheduleRows.map(row => ({ ...row.body }));

// Shared opening-day helper bundle.
const helperBundle = [
  constSource('S'), constSource('isExhibition'), constSource('OPENING_DAY_DATE'),
  functionSource('isOpeningDayGame'), functionSource('openingDayBadgeHTML'), functionSource('openingDayCellMark')
].join('\n');

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

ok('isOpeningDayGame identifies only 2027-03-20 두산 vs KT as the 2027 opener', () => {
  const ctx = vm.createContext({});
  vm.runInContext(helperBundle, ctx);
  const opening = scheduleEvents[0];
  assert.equal(opening.kboGameId, '20270320OBKT0');
  assert.equal(opening.date, '2027-03-20');
  assert.equal(opening.opp, 'KT');
  assert.equal(opening.homeAway, 'away');
  assert.equal(opening.venue, '수원 케이티 위즈 파크');
  assert.equal(ctx.isOpeningDayGame(opening), true);
  assert.equal(ctx.isOpeningDayGame({ ...opening, kboGameId: '', id: 'kbo-20270320OBKT0' }), true, 'kbo- prefixed id still identifies the opener');
  assert.equal(scheduleEvents.filter(ctx.isOpeningDayGame).length, 1, 'only one opening-day game in the 2027 slate');
  assert.equal(ctx.isOpeningDayGame(scheduleEvents[1]), false, '03-21 is not opening day');
  assert.equal(ctx.isOpeningDayGame({ ...opening, type: 'club' }), false, 'non-KBO event on the same date is not the opener');
  assert.equal(ctx.isOpeningDayGame({ ...opening, stage: '시범경기' }), false, 'exhibition game on the same date is not the opener');
  assert.equal(ctx.isOpeningDayGame({ ...opening, seriesId: '1' }), false, 'seriesId 1 exhibition is not the opener');
  assert.equal(ctx.isOpeningDayGame({ type: 'kbo', date: '2026-03-20', kboGameId: '20260320OBKT0' }), false, 'other season opener dates are not 2027 opener');
  assert.equal(ctx.isOpeningDayGame(null), false);
  assert.equal(ctx.isOpeningDayGame(undefined), false);
});

ok('opening-day badge and calendar cell mark markup carry 개막전', () => {
  const ctx = vm.createContext({});
  vm.runInContext(helperBundle, ctx);
  const badge = ctx.openingDayBadgeHTML();
  assert.ok(badge.includes('class="opening-badge"'));
  assert.ok(badge.includes('개막전'));
  assert.ok(badge.includes('aria-label="개막전"'));
  const cell = ctx.openingDayCellMark([scheduleEvents[0]]);
  assert.ok(cell.includes('class="cal-opening-mark"'));
  assert.ok(cell.includes('개막전'));
  assert.equal(ctx.openingDayCellMark([scheduleEvents[1]]), '', 'other dates have no opening mark');
  assert.equal(ctx.openingDayCellMark([]), '', 'empty day has no opening mark');
});

ok('regular-season helpers and 135-game 2027 counts stay unchanged', () => {
  const bundle = [
    constSource('S'), constSource('RL'),
    constSource('hasScore'), constSource('isExhibition'), constSource('OPENING_DAY_DATE'), constSource('isCancelled'), constSource('isLiveGame'), constSource('result'),
    functionSource('isOpeningDayGame'), functionSource('openingDayBadgeHTML'),
    constSource('TEAMS'), constSource('TEAM_DISPLAY_NAMES'), constSource('H2H_OFFICIAL_LABELS'),
    functionSource('teamDisplayName'), functionSource('isPostseasonRecord'), functionSource('recordRegularGame'),
    functionSource('h2hTeamKey'), functionSource('h2hGameTeam'), functionSource('h2hRegularGames'), functionSource('h2hOfficialSeason'),
    functionSource('h2hSeasonTeams'), functionSource('h2hCareerRecord'), functionSource('h2hCareerYearRange'), functionSource('h2hCounts'), functionSource('h2hCountText'),
    functionSource('h2hSeasonYears'), functionSource('h2hScheduleOnlySeason'), functionSource('h2hDefaultYear'), functionSource('ensureH2hOpponentSelection'),
    functionSource('normalizeH2hVenue'), functionSource('h2hVenueAffiliation'), functionSource('h2hHomeAwayLabel'), functionSource('h2hVenueGameLabel'),
    functionSource('seasonOpponentTeams'), functionSource('rankedOpponentTeams'), functionSource('h2hView')
  ].join('\n');
  const sample2026 = [
    { type: 'kbo', id: 'kbo-20260625OBKT0', kboGameId: '20260625OBKT0', date: '2026-06-25', opp: 'KT', homeAway: 'home', title: '두산 vs KT', venue: '서울종합운동장 야구장', place: '서울종합운동장 야구장', time: '18:30', status: 'final', statusText: '경기 종료', score: { d: 5, v: 3 }, stage: '' }
  ];
  const ctx = vm.createContext({
    KBO_OFFICIAL_RANK_BY_YEAR: {}, esc,
    Repo: { all: () => [...sample2026, ...scheduleEvents] },
    TODAY: new Date('2026-12-20T00:00:00'), TS: '2026-12-20',
    standingsDisplayData: () => ({ rows: [] }), rescheduleNoticeHTML: () => ''
  });
  vm.runInContext(bundle, ctx);
  vm.runInContext("let h2hPeriod='season';let h2hYear=2027;let h2hOpponent='';let h2hYearPicked=true;", ctx);

  const opening = scheduleEvents[0];
  const isExhibition = vm.runInContext('isExhibition', ctx);
  assert.equal(isExhibition(opening), false);
  assert.equal(ctx.isPostseasonRecord(opening), false);
  assert.equal(ctx.recordRegularGame(opening), true);
  assert.ok(scheduleEvents.every(e => ctx.recordRegularGame(e) && !isExhibition(e) && !ctx.isPostseasonRecord(e)), 'all 135 2027 games stay regular-season games');
  const regular2027 = ctx.h2hRegularGames().filter(e => e.date.startsWith('2027'));
  assert.equal(regular2027.length, 135, '2027 regular-season count stays 135');
  assert.equal(regular2027.filter(ctx.isOpeningDayGame).length, 1);
  assert.equal(regular2027.filter(e => e.date.startsWith('2026')).length, 0);

  const all2027 = ctx.h2hView();
  assert.ok(all2027.includes('2027 시즌 일정 · 두산베어스'));
  assert.ok(all2027.includes('135경기'));
  assert.ok(all2027.includes('<h2>3월 · 10경기</h2>'));
  assert.equal((all2027.match(/<div class="ev">/g) || []).length, 135, 'all 135 schedule rows still render');
  assert.equal((all2027.match(/class="opening-badge"/g) || []).length, 1, 'only the opener row shows the badge');
  const openingRow = all2027.split('<div class="ev">').find(row => row.includes('>03.20<'));
  assert.ok(openingRow, '03.20 row exists');
  assert.ok(openingRow.includes('class="opening-badge"') && openingRow.includes('개막전'));
  assert.ok(openingRow.includes('KT위즈 <span class="tag">원정</span>'));
  assert.ok(openingRow.includes('위즈파크'));

  vm.runInContext("h2hYear=2027;h2hOpponent='KT';h2hYearPicked=true;", ctx);
  const kt2027 = ctx.h2hView();
  assert.ok(kt2027.includes('2027 시즌 상대전적 · 두산베어스 vs KT위즈'));
  assert.ok(kt2027.includes('0승 0무 0패'));
  assert.equal((kt2027.match(/<div class="ev">/g) || []).length, 15, '15 KT games in 2027');
  assert.equal((kt2027.match(/class="opening-badge"/g) || []).length, 1, 'one opener badge in KT 2027 list');
  const ktOpening = kt2027.split('<div class="ev">').find(row => row.includes('>03.20<'));
  assert.ok(ktOpening.includes('class="opening-badge"') && ktOpening.includes('개막전'));
  assert.ok(ktOpening.includes('두산 원정'));
  assert.ok(ktOpening.includes('위즈파크 · KT 위즈'));

  // 2026 and other 2027 dates keep no opening badge.
  vm.runInContext("h2hYear=2026;h2hOpponent='KT';h2hYearPicked=true;", ctx);
  assert.ok(!ctx.h2hView().includes('opening-badge'), '2026 view has no opening badge');
  vm.runInContext("h2hYear=2027;h2hOpponent='LG';h2hYearPicked=true;", ctx);
  assert.ok(!ctx.h2hView().includes('opening-badge'), 'other 2027 opponents have no opening badge');
});

ok('calendar() puts the 개막전 mark only in the 2027-03-20 cell', () => {
  const ctx = vm.createContext({
    S, TODAY: new Date('2027-03-01T00:00:00'), TS: '2027-03-20', sel: '2027-03-20',
    view: new Date(2027, 2, 1), Repo: { all: () => scheduleEvents }, BEARS_MILITARY_SERVICE: [],
    calendarEventsOnDate: ds => scheduleEvents.filter(e => e.date === ds),
    calendarMarks: () => '<span class="cal-marks"></span>'
  });
  vm.runInContext([
    constSource('pad'), constSource('ymd'), constSource('addDays'), helperBundle, functionSource('calendar')
  ].join('\n'), ctx);
  const out = ctx.calendar();
  assert.equal((out.match(/class="cal-opening-mark"/g) || []).length, 1, 'single opening mark in the month');
  assert.equal((out.match(/ has-opening"/g) || []).length, 1, 'single opening-day cell');
  const cell = out.split('<button ').find(c => c.includes('data-d="2027-03-20"'));
  assert.ok(cell && cell.includes('has-opening'), '3/20 cell has opening class');
  assert.ok(cell.includes('class="cal-opening-mark"') && cell.includes('개막전'), '3/20 cell has opening mark');
  assert.ok(cell.includes('20<span'), 'date number still renders before the mark');
  for (const ds of ['2027-03-19', '2027-03-21', '2027-03-27']) {
    const other = out.split('<button ').find(c => c.includes(`data-d="${ds}"`));
    assert.ok(other && !other.includes('cal-opening-mark') && !other.includes('has-opening'), ds + ' has no opening mark');
  }
});

ok('schedule card evRow and expanded detail show opening badge only for the opener', () => {
  const rowStart = html.indexOf('function showUpcomingScheduleTime(');
  const rowEnd = html.indexOf('function calendarIconSVG(', rowStart);
  assert.ok(rowStart > 0 && rowEnd > rowStart);
  const detailStart = html.indexOf('function detail(');
  const detailEnd = html.indexOf('function gamePitchingTable(', detailStart);
  assert.ok(detailStart > 0 && detailEnd > detailStart);
  const detailSource = html.slice(detailStart, detailEnd);
  const openIds = new Set();
  const ctx = vm.createContext({
    S, esc, isCancelled: () => false, hasScore: () => false, isLiveGame: () => false,
    rescheduleNoticeHTML: () => '', result: () => 'W', RL: { W: '승', L: '패', D: '무' },
    gameTitleWithHeader: e => e.title, starterDisplayName: x => (x == null ? '' : String(x)),
    teamDisplayName: S, bearsTeamNameForEvent: () => '두산베어스',
    nationalScoreHTML: () => '', clubMatchRecordHTML: () => '', openIds,
    gamePlayerLinkHTML: () => '', opponentMatchupLinkHTML: () => '', gameLineupHTML: () => '',
    TS: '2027-03-01', TODAY: new Date('2027-03-01T00:00:00'),
    TYPES: { kbo: 'KBO' }, document: { addEventListener() {}, querySelector() { return null; } },
    CLUB_MATCH_RECORDS: {}
  });
  vm.runInContext(helperBundle + '\n' + detailSource + '\n' + html.slice(rowStart, rowEnd), ctx);
  const opening = scheduleEvents[0], nextDay = scheduleEvents[1];
  const collapsed = ctx.evRow(opening);
  assert.ok(collapsed.includes('class="opening-badge"') && collapsed.includes('개막전'), 'collapsed card shows badge');
  assert.ok(collapsed.includes('두산 vs KT'), 'card keeps 두산 vs KT title');
  assert.ok(!ctx.evRow(nextDay).includes('opening-badge'), '03-21 card has no opening badge');
  assert.ok(ctx.detail(opening).includes('opening-detail-head') && ctx.detail(opening).includes('개막전'));
  assert.ok(ctx.detail(opening).includes('2027 시즌 첫 경기'));
  assert.ok(!ctx.detail(nextDay).includes('opening-badge'));
  openIds.add(opening.id);
  const opened = ctx.evRow(opening);
  assert.ok(opened.includes('opening-detail-head') && opened.includes('개막전'), 'expanded detail shows badge');
  assert.equal((opened.match(/class="opening-badge"/g) || []).length, 2, 'card header and detail each show one badge');
});

ok('opening badge styling uses theme CSS variables', () => {
  const style = html.slice(html.indexOf('<style id="bearstat-opening-day-mark">'), html.indexOf('</style>', html.indexOf('<style id="bearstat-opening-day-mark">')));
  assert.ok(style.includes('.opening-badge{') && style.includes('.d .cal-opening-mark{'));
  assert.ok(style.includes('var(--acc)') && style.includes('var(--card)'), 'uses theme variables');
  assert.ok(style.includes('.d.has-opening .cal-marks{bottom:3px}'), 'opening cell lowers the mascot row 1px so the corner H/A badge clears the 개막전 pill');
  assert.ok(style.includes('prefers-color-scheme:dark') && style.includes(':root[data-theme="dark"]'), 'has dark-mode rules');
});

console.log(`opening-day mark tests passed: ${checks} checks`);
