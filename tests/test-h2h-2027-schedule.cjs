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

// Top-level function at column 0: a one-liner ends on its own line, otherwise the
// closing line is a lone '}' at column 0 (nested templates inside the body are not scanned).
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

function assignmentSource(target) {
  const start = html.indexOf('\n' + target + '=function(');
  assert.ok(start >= 0, 'assignment found: ' + target);
  const begin = start + 1;
  let i = html.indexOf('{', begin), depth = 0, quote = null;
  while (i < html.length) {
    const c = html[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return html.slice(begin, i + 1) + ';'; }
    i++;
  }
  throw new Error('unbalanced assignment ' + target);
}

(async () => {
  // 0. index.html keeps the first-line comment and LF line endings.
  ok('index.html keeps first-line comment and LF endings', () => {
    assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
    assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
  });

  // 1. The bundled 2027 schedule is the full 135-game regular-season slate vs all 9 opponents.
  const scheduleEvents = scheduleRows.map(row => ({ ...row.body }));
  ok('kbo-schedule-2027.json holds 135 KBO regular-season games vs 9 opponents', () => {
    assert.equal(scheduleRows.length, 135);
    assert.equal(scheduleEvents.length, 135);
    const byOpp = {};
    for (const e of scheduleEvents) {
      assert.equal(e.type, 'kbo');
      assert.equal(e.status, 'scheduled');
      assert.equal(e.stage, '');
      assert.ok(e.score == null);
      assert.ok(/^2027-\d{2}-\d{2}$/.test(e.date));
      byOpp[e.opp] = (byOpp[e.opp] || 0) + 1;
    }
    const teams = ['LG', 'KT', 'SSG', 'NC', 'KIA', '롯데', '삼성', '한화', '키움'];
    assert.deepEqual(Object.keys(byOpp).sort(), [...teams].sort());
    for (const team of teams) assert.equal(byOpp[team], 15, team + ' has 15 games');
    assert.equal(scheduleEvents[0].date, '2027-03-20');
    assert.equal(scheduleEvents[scheduleEvents.length - 1].date, '2027-08-29');
    // 2027 Doosan/LG home games move from 서울종합운동장 야구장 to 잠실주경기장; the final row is 08.29 NC 홈.
    const last = scheduleEvents[scheduleEvents.length - 1];
    assert.equal(last.opp, 'NC');
    assert.equal(last.homeAway, 'home');
    assert.equal(last.venue, '잠실주경기장');
    assert.equal(last.place, '잠실주경기장');
    const jamsil = scheduleEvents.filter(e => e.venue === '잠실주경기장' || e.place === '잠실주경기장');
    assert.equal(jamsil.length, 78, '78 Doosan/LG home games use 잠실주경기장');
    for (const e of jamsil) {
      assert.equal(e.venue, '잠실주경기장', e.date + ' venue');
      assert.equal(e.place, '잠실주경기장', e.date + ' place');
    }
    const roadVenues = ['수원 케이티 위즈 파크', '인천 SSG 랜더스필드', '고척 스카이돔', '사직 야구장', '대전 한화생명 볼파크', '창원NC파크', '광주-기아 챔피언스 필드', '대구 삼성 라이온즈 파크'];
    for (const e of scheduleEvents) {
      assert.ok(e.venue === '잠실주경기장' || roadVenues.includes(e.venue), e.date + ' venue ' + e.venue);
      assert.ok(e.place === '잠실주경기장' || roadVenues.includes(e.place), e.date + ' place ' + e.place);
      assert.ok(!/서울종합운동장|잠실야구장/.test(e.venue + e.place), e.date + ' keeps no old Jamsil label');
    }
  });

  // Shared VM context loader for the h2h view functions.
  const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
  const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sourceBundle = [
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

  function makeH2hContext(events) {
    const ctx = vm.createContext({
      KBO_OFFICIAL_RANK_BY_YEAR: {}, esc,
      Repo: { all: () => events },
      TODAY: new Date('2026-12-19T00:00:00'),
      TS: '2026-12-19',
      standingsDisplayData: () => ({ rows: [] }),
      rescheduleNoticeHTML: () => ''
    });
    vm.runInContext(sourceBundle, ctx);
    vm.runInContext("let h2hPeriod='season';let h2hYear=2026;let h2hOpponent='';let h2hYearPicked=false;", ctx);
    return ctx;
  }

  const sample2026 = [
    { type: 'kbo', id: 'kbo-20260625OBKT0', kboGameId: '20260625OBKT0', date: '2026-06-25', opp: 'KT', homeAway: 'home', title: '두산 vs KT', venue: '서울종합운동장 야구장', place: '서울종합운동장 야구장', time: '18:30', status: 'final', statusText: '경기 종료', score: { d: 5, v: 3 }, stage: '' },
    { type: 'kbo', id: 'kbo-20261220OBLG0', kboGameId: '20261220OBLG0', date: '2026-12-20', opp: 'LG', homeAway: 'home', title: '두산 vs LG', venue: '서울종합운동장 야구장', place: '서울종합운동장 야구장', time: '', status: 'scheduled', statusText: '경기 예정', score: null, stage: '' }
  ];
  const eventsWith2027 = [...sample2026, ...scheduleEvents];
  const ctx = makeH2hContext(eventsWith2027);
  const render = (year, opponent, period = 'season') => {
    vm.runInContext(`h2hPeriod=${JSON.stringify(period)};h2hYear=${year};h2hOpponent=${JSON.stringify(opponent)};h2hYearPicked=true;`, ctx);
    return vm.runInContext('h2hView()', ctx);
  };
  const teamKeys = ['LG', 'KT', 'SSG', 'NC', 'KIA', '롯데', '삼성', '한화', '키움'];

  // 2. Default entry stays on 2026 as the main season; 2027 is listed first only as an option.
  ok('default h2h view keeps 2026 selected and offers 2027 as the first year chip', () => {
    const out = render(2026, '');
    const i2027 = out.indexOf('data-h2h-year="2027"');
    const i2026 = out.indexOf('data-h2h-year="2026"');
    assert.ok(i2027 > 0 && i2026 > 0, '2027 and 2026 year chips must exist');
    assert.ok(i2027 < i2026, '2027 chip must come before 2026');
    assert.ok(out.includes('class="chip on" data-h2h-year="2026"'));
    assert.ok(!out.includes('class="chip on" data-h2h-year="2027"'));
    assert.ok(out.includes('상대팀을 선택하세요.'), '2026 without an opponent keeps the existing placeholder');
    assert.ok(!out.includes('>전체</button>'), 'the 전체 chip only belongs to a future season');
    assert.ok(!out.includes('135경기'));
    for (const team of teamKeys) assert.ok(out.includes(`data-h2h-team="${team}"`), 'team chip ' + team);
  });

  // 3. Selecting 2027 shows the whole 135-game schedule by month with the 전체 chip selected.
  ok('2027 탭 without an opponent lists all 135 games by month', () => {
    const out = render(2027, '');
    assert.ok(out.includes('class="chip on" data-h2h-year="2027"'));
    assert.ok(out.includes('class="chip on" data-h2h-team="" aria-pressed="true">전체</button>'));
    assert.ok(out.includes('2027 시즌 일정 · 두산베어스'));
    assert.ok(out.includes('135경기'));
    assert.ok(out.includes('3월 20일 ~ 8월 29일'));
    for (const [month, games] of [[3, 10], [4, 26], [5, 26], [6, 26], [7, 22], [8, 25]]) {
      assert.ok(out.includes(`<h2>${month}월 · ${games}경기</h2>`), month + '월 heading');
    }
    assert.equal((out.match(/<div class="ev">/g) || []).length, 135, '135 schedule rows');
    assert.ok(out.includes('>03.20<'));
    assert.ok(out.includes('KT위즈 <span class="tag">원정</span>'));
    assert.ok(out.includes('위즈파크'));
    assert.ok(out.includes('>08.29<'));
    assert.ok(out.includes('NC다이노스 <span class="tag">홈</span>'));
    assert.ok(out.includes('잠실주경기장'));
    assert.ok(!out.includes('잠실야구장'));
    assert.ok(!out.includes('서울종합운동장 야구장'));
    const lastRow = out.split('<div class="ev">').find(r => r.includes('>08.29<'));
    assert.ok(lastRow, '08.29 NC 홈 row exists');
    assert.ok(lastRow.includes('NC다이노스 <span class="tag">홈</span>'));
    assert.ok(lastRow.includes('잠실주경기장'), '08.29 NC 홈 row venue is 잠실주경기장');
    assert.ok(!out.includes('상대팀을 선택하세요.'));
    // Every opponent team chip is still available next to 전체.
    for (const team of teamKeys) assert.ok(out.includes(`data-h2h-team="${team}"`), 'team chip ' + team);
  });

  // 4. Choosing an opponent in 2027 shows the 0-0-0 season card and that team's 15 remaining games.
  ok('2027 KT view shows 0승 0무 0패 card and 15 remaining games', () => {
    const out = render(2027, 'KT');
    assert.ok(out.includes('2027 시즌 상대전적 · 두산베어스 vs KT위즈'));
    assert.ok(out.includes('0승 0무 0패'));
    assert.ok(out.includes('승률 .000'));
    assert.ok(out.includes('class="chip on" data-h2h-team="KT"'));
    assert.ok(out.includes('진행된 경기가 없습니다.'));
    assert.ok(out.includes('<h2>남은 일정</h2>'));
    assert.equal((out.match(/<div class="ev">/g) || []).length, 15, '15 KT games in 2027');
    assert.ok(out.includes('>03.20<'));
    assert.ok(out.includes('두산 원정'));
    assert.ok(out.includes('두산 홈'));
    assert.ok(out.includes('위즈파크 · KT 위즈'));
    assert.ok(!out.includes('제1구장'), 'no 제1구장 suffix for primary home venues');
    assert.ok(out.includes('잠실주경기장 · 두산 홈구장'));
    assert.ok(!out.includes('공동 홈구장'));
    assert.ok(!out.includes('두산 베어스·LG 트윈스'));
    assert.ok(!out.includes('잠실야구장'));
    assert.equal((out.match(/잠실주경기장 · 두산 홈구장/g) || []).length, 9, '9 KT games at Doosan home show 잠실주경기장 · 두산 홈구장');
    assert.ok(!out.includes('시간 미정'), 'future-season rows use home/away instead of 시간 미정');
    assert.ok(out.includes('취소된 경기가 없습니다.'));
  });

  // 4-1. 2027 LG view: Doosan home games show 두산 홈구장, LG home games show LG 홈구장 (no 공동 홈구장).
  ok('2027 LG view shows 두산 홈구장 for Doosan home games and LG 홈구장 for LG home games', () => {
    const out = render(2027, 'LG');
    assert.ok(out.includes('2027 시즌 상대전적 · 두산베어스 vs LG트윈스'));
    assert.equal((out.match(/<div class="ev">/g) || []).length, 15);
    assert.equal((out.match(/잠실주경기장 · 두산 홈구장/g) || []).length, 6, '6 Doosan home games vs LG');
    assert.equal((out.match(/잠실주경기장 · LG 홈구장/g) || []).length, 9, '9 LG home games');
    assert.ok(!out.includes('공동 홈구장'));
    assert.ok(!out.includes('두산 베어스·LG 트윈스'));
    assert.ok(!out.includes('잠실야구장'));
    assert.ok(!out.includes('제1구장'));
  });

  // 5. Existing 2026 behavior is unchanged: completed game count and 시간 미정 for a time-less game.
  ok('2026 opponent views keep the previous behavior', () => {
    const kt = render(2026, 'KT');
    assert.ok(kt.includes('2026 시즌 상대전적 · 두산베어스 vs KT위즈'));
    assert.ok(kt.includes('1승 0무 0패'));
    assert.ok(kt.includes('5:3 <span class="res W"'));
    assert.ok(kt.includes('잠실야구장'));
    assert.ok(kt.includes('잠실야구장 · 두산 홈구장'));
    assert.ok(kt.includes('두산 홈구장'));
    assert.ok(!kt.includes('공동 홈구장'));
    assert.ok(!kt.includes('두산 베어스·LG 트윈스'));
    assert.ok(!kt.includes('135경기'));
    const lg = render(2026, 'LG');
    assert.ok(lg.includes('2026 시즌 상대전적 · 두산베어스 vs LG트윈스'));
    assert.ok(lg.includes('시간 미정'), 'non-future rows keep 시간 미정');
    assert.ok(!lg.includes('>전체</button>'));
  });

  // 5-1. Default season stays on the completed season until the next season actually starts.
  ok('default season follows the completed season before the new season starts', () => {
    const make = (today, events, officialYears) => {
      const c = vm.createContext({ KBO_OFFICIAL_RANK_BY_YEAR: {}, esc, Repo: { all: () => events }, TODAY: today, TS: today.toISOString().slice(0, 10), standingsDisplayData: () => ({ rows: [] }), rescheduleNoticeHTML: () => '' });
      vm.runInContext(sourceBundle, c);
      vm.runInContext('h2hOfficialSeason=function(y){return ' + JSON.stringify(officialYears) + '.includes(y)?{rows:TEAMS.map((n,i)=>({n,rank:i+1}))}:null;};', c);
      vm.runInContext("let h2hPeriod='season';let h2hYear=1999;let h2hOpponent='';let h2hYearPicked=false;", c);
      return c;
    };
    const played2026 = [{ type: 'kbo', id: 'kbo-20260625OBKT0', kboGameId: '20260625OBKT0', date: '2026-06-25', opp: 'KT', homeAway: 'home', venue: '서울종합운동장 야구장', time: '18:30', status: 'final', score: { d: 5, v: 3 }, stage: '' }, ...scheduleEvents];
    // 2027-01-15, before the 2027 season starts: 2026 stays the main year and 2027 opens on its full schedule.
    const jan = make(new Date('2027-01-15T00:00:00'), scheduleEvents, [2026]);
    vm.runInContext('h2hView()', jan);
    assert.equal(vm.runInContext('h2hYear', jan), 2026, 'January 2027 still defaults to 2026');
    assert.equal(vm.runInContext("h2hScheduleOnlySeason(2027)", jan), true, '2027 shows its full schedule before the season starts');
    assert.equal(vm.runInContext("h2hScheduleOnlySeason(2026)", jan), false);
    vm.runInContext('h2hYear=2027;h2hYearPicked=true;', jan);
    const scheduled2027 = vm.runInContext('h2hView()', jan);
    assert.ok(scheduled2027.includes('135경기'));
    assert.ok(scheduled2027.includes('class="chip on" data-h2h-team="" aria-pressed="true">전체</button>'));
    // Once a 2027 game has a result, 2027 becomes the main season and the schedule-only view turns off.
    const played2027 = [{ ...scheduleEvents[0], status: 'final', score: { d: 4, v: 2 } }, ...scheduleEvents.slice(1)];
    const apr = make(new Date('2027-04-01T00:00:00'), [...played2026, ...played2027], [2026]);
    vm.runInContext('h2hView()', apr);
    assert.equal(vm.runInContext('h2hYear', apr), 2027, 'during the 2027 season 2027 is the default');
    assert.equal(vm.runInContext('h2hScheduleOnlySeason(2027)', apr), false);
    // A manually picked year is never overwritten by the default.
    const picked = make(new Date('2027-01-15T00:00:00'), scheduleEvents, [2026]);
    vm.runInContext('h2hYear=2027;h2hYearPicked=true;h2hView()', picked);
    assert.equal(vm.runInContext('h2hYear', picked), 2027);
  });

  // 5-2. Jamsil venue normalization: 2027~2031 (temporary ballpark) vs legacy years.
  ok('normalizeH2hVenue maps Jamsil to 잠실주경기장 for 2027~2031 and keeps 잠실야구장 otherwise', () => {
    const norm = (v, d) => vm.runInContext(`normalizeH2hVenue(${JSON.stringify(v)},${JSON.stringify(d)})`, ctx);
    assert.equal(norm('서울종합운동장 야구장', '2027-03-28'), '잠실주경기장');
    assert.equal(norm('잠실야구장', '2027-05-01'), '잠실주경기장');
    assert.equal(norm('잠실주경기장', '2027-05-01'), '잠실주경기장');
    assert.equal(norm('서울종합운동장 야구장', '2031-09-30'), '잠실주경기장');
    assert.equal(norm('잠실주경기장', '2032-04-01'), '잠실주경기장');
    assert.equal(norm('서울올림픽주경기장', '2026-05-01'), '잠실주경기장');
    assert.equal(norm('서울종합운동장 야구장', '2026-05-01'), '잠실야구장');
    assert.equal(norm('잠실야구장', '2026-05-01'), '잠실야구장');
    assert.equal(norm('서울종합운동장 야구장', '2032-03-27'), '잠실야구장');
    assert.equal(norm('서울종합운동장 야구장', ''), '잠실야구장');
  });

  // 5-3. Jamsil affiliation/labels: 두산 홈구장 / LG 홈구장 only, never 공동 홈구장, in every year.
  ok('Jamsil home games are labeled 두산 홈구장 and LG home games LG 홈구장 in all years', () => {
    const aff = (n, y, ha = '', opp = '') => vm.runInContext(`h2hVenueAffiliation(${JSON.stringify(n)},${y},${JSON.stringify(ha)},${JSON.stringify(opp)})`, ctx);
    const lbl = o => vm.runInContext(`h2hVenueGameLabel(${JSON.stringify(o)})`, ctx);
    assert.equal(aff('잠실주경기장', 2027, 'home', 'KT'), '두산 홈구장');
    assert.equal(aff('잠실주경기장', 2027, 'away', 'LG'), 'LG 홈구장');
    assert.equal(aff('잠실야구장', 2026, 'home', 'KT'), '두산 홈구장');
    assert.equal(aff('잠실야구장', 2026, 'away', 'LG'), 'LG 홈구장');
    assert.equal(aff('잠실야구장', 2019, 'home', 'LG'), '두산 홈구장');
    assert.equal(aff('잠실야구장', 2019, 'away', 'LG'), 'LG 홈구장');
    assert.equal(aff('잠실주경기장', 2027), '두산 홈구장');
    assert.equal(aff('잠실야구장', 2026), '두산 홈구장');
    assert.equal(aff('위즈파크', 2027, 'away', 'KT'), 'KT 위즈');
    assert.equal(aff('랜더스필드', 2026), 'SSG 랜더스');
    assert.equal(aff('사직야구장', 2026), '롯데 자이언츠');
    assert.equal(aff('고척돔', 2026), '넥센/키움 히어로즈');
    assert.equal(aff('라이온즈파크', 2026), '삼성 라이온즈');
    assert.equal(aff('챔피언스필드', 2026), 'KIA 타이거즈');
    assert.equal(aff('창원NC파크', 2026), 'NC 다이노스');
    assert.equal(aff('대전 한화생명 볼파크', 2026), '한화 이글스');
    assert.equal(aff('대구시민운동장 야구장', 2010), '삼성 라이온즈');
    assert.equal(aff('수원야구장', 2003), '현대 유니콘스');
    assert.equal(aff('무등야구장', 2005), 'KIA 타이거즈');
    assert.equal(aff('포항야구장', 2026), '삼성 라이온즈 · 제2구장');
    assert.equal(aff('울산문수야구장', 2026), '롯데 자이언츠 · 제2구장');
    assert.equal(aff('마산야구장', 2010), '롯데 자이언츠 · 제2구장');
    assert.equal(aff('군산월명야구장', 2020), 'KIA 타이거즈 · 제2구장');
    assert.equal(aff('청주야구장', 2020), '한화 이글스 · 제2구장');
    assert.equal(aff('전주종합경기장 야구장', 1985), '해태 타이거즈 · 제2구장');
    assert.equal(aff('춘천', 1983), '삼미 슈퍼스타즈 · 제2구장');
    assert.equal(aff('수원야구장', 1990), '태평양 돌핀스 · 제2구장');
    for (const [n, y] of [['위즈파크', 2026], ['사직야구장', 2026], ['고척돔', 2026], ['라이온즈파크', 2026]]) assert.ok(!aff(n, y).includes('제1구장'), n + ' keeps no 제1구장');
    assert.ok(!lbl({ venue: '수원 케이티 위즈 파크', date: '2027-03-20', homeAway: 'away', opp: 'KT' }).includes('제1구장'));
    assert.equal(lbl({ venue: '수원 케이티 위즈 파크', date: '2027-03-20', homeAway: 'away', opp: 'KT' }), '두산 원정 · KT 위즈');
    assert.equal(lbl({ venue: '포항야구장', date: '2026-05-01', homeAway: 'away', opp: '삼성' }), '두산 원정 · 삼성 라이온즈 · 제2구장');
    for (const s of [aff('잠실주경기장', 2027, 'home', 'KT'), aff('잠실야구장', 2026, 'home', 'KT'), aff('잠실야구장', 2019)]) assert.ok(!/공동 홈구장|두산 베어스·LG 트윈스/.test(s), s);
    assert.equal(lbl({ venue: '잠실주경기장', date: '2027-05-01', homeAway: 'home', opp: 'SSG' }), '두산 홈구장');
    assert.equal(lbl({ venue: '잠실주경기장', date: '2027-05-01', homeAway: 'away', opp: 'LG' }), 'LG 홈구장');
    assert.equal(lbl({ venue: '잠실야구장', date: '2019-05-01', homeAway: 'home', opp: 'LG' }), '두산 홈구장');
    assert.equal(lbl({ venue: '잠실야구장', date: '2019-05-01', homeAway: 'away', opp: 'LG' }), 'LG 홈구장');
    assert.equal(lbl({ venue: '잠실야구장', date: '2026-06-25', homeAway: 'home', opp: 'KT' }), '두산 홈구장');
  });

  // 5-4. Completed-season venue summary cards and per-game rows never show 공동 홈구장.
  ok('completed-season 잠실야구장 venue summary and game rows show 두산 홈구장 / LG 홈구장', () => {
    const events2019 = [
      { type: 'kbo', id: 'kbo-20190501OBLG0', kboGameId: '20190501OBLG0', date: '2019-05-01', opp: 'LG', homeAway: 'home', title: '두산 vs LG', venue: '잠실야구장', place: '잠실야구장', time: '18:30', status: 'final', statusText: '경기 종료', score: { d: 4, v: 2 }, stage: '' },
      { type: 'kbo', id: 'kbo-20190502OBLG0', kboGameId: '20190502OBLG0', date: '2019-05-02', opp: 'LG', homeAway: 'away', title: '두산 vs LG', venue: '잠실야구장', place: '잠실야구장', time: '18:30', status: 'final', statusText: '경기 종료', score: { d: 1, v: 5 }, stage: '' },
      { type: 'kbo', id: 'kbo-20190503OBKT0', kboGameId: '20190503OBKT0', date: '2019-05-03', opp: 'KT', homeAway: 'home', title: '두산 vs KT', venue: '잠실야구장', place: '잠실야구장', time: '18:30', status: 'final', statusText: '경기 종료', score: { d: 3, v: 3 }, stage: '' }
    ];
    const c = makeH2hContext(events2019);
    vm.runInContext("h2hPeriod='season';h2hYear=2019;h2hOpponent='LG';h2hYearPicked=true;", c);
    const out = vm.runInContext('h2hView()', c);
    assert.ok(out.includes('2019 시즌 상대전적 · 두산베어스 vs LG트윈스'));
    assert.ok(out.includes('1승 0무 1패'));
    assert.ok(!out.includes('공동 홈구장'));
    assert.ok(!out.includes('두산 베어스·LG 트윈스'));
    const summary = out.slice(0, out.indexOf('<h2>진행된 경기</h2>'));
    assert.equal((summary.match(/잠실야구장<\/div>/g) || []).length, 2, 'two 잠실야구장 venue summary cards (Doosan home / LG home)');
    assert.equal((summary.match(/두산 홈구장/g) || []).length, 1);
    assert.equal((summary.match(/LG 홈구장/g) || []).length, 1);
    assert.equal((out.match(/잠실야구장 · 두산 홈구장/g) || []).length, 1);
    assert.equal((out.match(/잠실야구장 · LG 홈구장/g) || []).length, 1);
  });

  // 6. Career totals keep using completed official seasons only (1982..TODAY year), never 2027.
  ok('h2hCareerRecord stays capped at the current year', () => {
    const careerCtx = vm.createContext({ KBO_OFFICIAL_RANK_BY_YEAR: {}, esc, Repo: { all: () => [] }, TODAY: new Date('2026-12-19T00:00:00'), TS: '2026-12-19', requested: [] });
    vm.runInContext(sourceBundle, careerCtx);
    vm.runInContext('h2hOfficialSeason=function(y){requested.push(y);return null;};', careerCtx);
    const result = vm.runInContext("h2hCareerRecord('KT')", careerCtx);
    assert.equal(Math.min(...careerCtx.requested), 1982);
    assert.equal(Math.max(...careerCtx.requested), 2026);
    assert.ok(!careerCtx.requested.includes(2027));
    assert.ok(!result.missing.includes(2027));
  });

  // 7. The season-year click handler accepts 2027 through h2hSeasonYears() and rejects invalid years.
  ok('year chip click handler accepts 2027 and rejects unknown years', () => {
    const handlerStart = html.indexOf("  const yearButton=ev.target.closest('[data-h2h-year]');");
    assert.ok(handlerStart > 0, 'year handler found');
    const handlerEnd = html.indexOf("  const periodButton=ev.target.closest('[data-h2h-period]');", handlerStart);
    assert.ok(handlerEnd > handlerStart);
    const snippet = html.slice(handlerStart, handlerEnd);
    assert.ok(!snippet.includes('TODAY.getFullYear()'), 'year click must not be capped at TODAY.getFullYear()');
    assert.ok(snippet.includes('h2hSeasonYears()'));
    const app = { calls: 0 };
    const clickCtx = vm.createContext({
      h2hSeasonYears: () => [2027, 2026, 2025],
      route2: () => { app.calls++; }
    });
    vm.runInContext("let h2hPeriod='career';let h2hYear=2026;let h2hOpponent='KT';let h2hYearPicked=false;function handleH2hYear(ev){" + snippet + '}', clickCtx);
    const click = year => clickCtx.handleH2hYear({ target: { closest: () => ({ dataset: { h2hYear: String(year) } }) } });
    click(2027);
    assert.deepEqual([...vm.runInContext('[h2hYear,h2hPeriod,h2hOpponent,h2hYearPicked]', clickCtx)], [2027, 'season', '', true]);
    assert.equal(app.calls, 1);
    click(2031);
    assert.deepEqual([...vm.runInContext('[h2hYear,h2hPeriod,h2hOpponent,h2hYearPicked]', clickCtx)], [2027, 'season', '', true]);
    assert.equal(app.calls, 1, 'invalid year clicks are ignored');
    click(2026);
    assert.deepEqual([...vm.runInContext('[h2hYear,h2hPeriod,h2hOpponent,h2hYearPicked]', clickCtx)], [2026, 'season', '', true]);
    assert.equal(app.calls, 2);
  });

  // 8. Without Supabase (SB is null / static-archive-only), the 2027 schedule still joins Repo.all().
  ok('Repo.all merges KBO_SCHEDULE_2027 even when KBO_AUTO is empty', () => {
    const repoCtx = vm.createContext({
      S, isCancelled: () => false, ticketSiteName: () => '', withHaruHistoricalDecision: e => e,
      Repo: {}, CUSTOM: [], KBO_AUTO: [], KBO_SCHEDULE_2027: scheduleEvents.slice(), FUTURES_AUTO: [], FUTURES_STATIC_EVENTS: [], HIDDEN_AUTO_IDS: [],
      mergedEventCache: null, KBO_MERGE_WARNINGS: '', _manualAll: () => []
    });
    vm.runInContext(functionSource('mergeEvents') + '\n' + assignmentSource('Repo.all'), repoCtx);
    const all = repoCtx.Repo.all();
    assert.equal(all.length, 135, 'SB-null mode still exposes the 135-game 2027 schedule');
    assert.equal(all[0].kboGameId, '20270320OBKT0');
    assert.equal(all[0].type, 'kbo');
    // Supabase/static archive already carrying the same games must not duplicate them.
    vm.runInContext('KBO_AUTO=KBO_SCHEDULE_2027.slice();mergedEventCache=null;', repoCtx);
    assert.equal(repoCtx.Repo.all().length, 135);
    // Cache invalidates when the schedule array arrives after the first render.
    vm.runInContext('KBO_AUTO=[];KBO_SCHEDULE_2027=[];mergedEventCache=null;', repoCtx);
    assert.equal(repoCtx.Repo.all().length, 0);
    vm.runInContext('KBO_SCHEDULE_2027=' + JSON.stringify(scheduleEvents), repoCtx);
    assert.equal(repoCtx.Repo.all().length, 135, 'mergedEventCache refreshes when KBO_SCHEDULE_2027 changes');
  });

  // 9. The 2027 schedule loader fills KBO_SCHEDULE_2027 by itself (no SB dependency).
  {
    const loadCtx = vm.createContext({
      S, URL,
      location: { href: 'https://dsbrs.github.io/BEARStat/' },
      KBO_SCHEDULE_2027: [],
      rerenderCalls: 0,
      fetch: () => Promise.resolve({ ok: true, json: async () => scheduleRows }),
      rerender() { loadCtx.rerenderCalls++; }
    });
    vm.runInContext(functionSource('kboSchedule2027Event') + '\n' + constSource('kboSchedule2027Promise'), loadCtx);
    const rowsPromise = vm.runInContext('kboSchedule2027Promise', loadCtx);
    const rows = await rowsPromise;
    assert.equal(rows.length, 135);
    const loaded = vm.runInContext('KBO_SCHEDULE_2027', loadCtx);
    assert.equal(loaded.length, 135);
    assert.equal(loaded[0].kboGameId, '20270320OBKT0');
    assert.equal(loaded[0].type, 'kbo');
    assert.equal(loaded[0].status, 'scheduled');
    assert.equal(loaded[0].statusText, '경기 예정');
    assert.equal(loaded[0].opp, 'KT');
    assert.equal(loaded[0].homeAway, 'away');
    assert.equal(loaded[0].venue, '수원 케이티 위즈 파크');
    assert.equal(loaded[0].date, '2027-03-20');
    assert.equal(loadCtx.rerenderCalls, 1);
    checks++;
    console.log(`h2h 2027 schedule tests passed: ${checks} checks`);
  }
})().catch(error => { console.error(error); process.exit(1); });
