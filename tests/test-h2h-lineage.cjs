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

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const sourceBundle = [
  constSource('S'), constSource('RL'),
  constSource('hasScore'), constSource('isExhibition'), constSource('OPENING_DAY_DATE'), constSource('isCancelled'), constSource('isLiveGame'), constSource('result'),
  functionSource('isOpeningDayGame'), functionSource('openingDayBadgeHTML'),
  constSource('TEAMS'), constSource('TEAM_DISPLAY_NAMES'), constSource('H2H_OFFICIAL_LABELS'), constSource('H2H_LINEAGE_GROUPS'),
  functionSource('teamDisplayName'), functionSource('isPostseasonRecord'), functionSource('recordRegularGame'),
  functionSource('h2hTeamKey'), functionSource('h2hGameTeam'), functionSource('h2hRegularGames'), functionSource('h2hOfficialSeason'),
  functionSource('h2hLineageGroup'), functionSource('h2hLineageMembers'), functionSource('h2hLineageNote'), functionSource('h2hCareerMerged'),
  functionSource('h2hCareerTeams'), functionSource('h2hSeasonTeams'), functionSource('h2hCareerRecord'), functionSource('h2hCareerYearRange'), functionSource('h2hSetCareerMerge'),
  functionSource('h2hCounts'), functionSource('h2hCountText'),
  functionSource('h2hSeasonYears'), functionSource('h2hScheduleOnlySeason'), functionSource('h2hDefaultYear'), functionSource('ensureH2hOpponentSelection'),
  functionSource('normalizeH2hVenue'), functionSource('h2hVenueAffiliation'), functionSource('h2hHomeAwayLabel'), functionSource('h2hVenueGameLabel'),
  functionSource('seasonOpponentTeams'), functionSource('rankedOpponentTeams'), functionSource('h2hView')
].join('\n');

// ---- Synthetic official seasons (1982~2026) with Doosan's record against each opponent name ----
// A valid KBO_OFFICIAL_RANK_BY_YEAR snapshot needs Doosan's matchup row to add up and every
// opponent's reverse row to mirror it, which is exactly what h2hOfficialSeason validates.
function season(year, own, pairs) {
  let w = 0, l = 0, d = 0;
  const rows = [];
  const ownMatchups = {};
  const rest = {};
  let rank = 2;
  for (const [opp, [ow, ol, od]] of Object.entries(pairs)) {
    rows.push({ rank: rank++, n: opp, g: ow + ol + od, w: ol, l: ow, d: od });
    ownMatchups[opp] = { w: ow, l: ol, d: od };
    rest[opp] = { [own]: { w: ol, l: ow, d: od } };
    w += ow; l += ol; d += od;
  }
  rows.unshift({ rank: 1, n: own, g: w + l + d, w, l, d });
  return { schemaVersion: 1, source: 'kbo', scope: 'regular-season', season: year, rows, matchups: { [own]: ownMatchups, ...rest } };
}

const seasonSpecs = {
  1982: ['OB', { 'MBC': [5, 3, 0], '삼미': [4, 4, 0], '해태': [3, 5, 1], '삼성': [2, 6, 0], '롯데': [6, 2, 0] }],
  1985: ['OB', { 'MBC': [4, 4, 0], '청보': [5, 3, 0], '해태': [2, 6, 0], '삼성': [4, 4, 0], '롯데': [5, 3, 0] }],
  1986: ['OB', { 'MBC': [6, 2, 0], '청보': [3, 5, 0], '빙그레': [4, 4, 0], '해태': [3, 5, 0], '삼성': [4, 4, 0], '롯데': [5, 3, 0] }],
  1988: ['OB', { 'MBC': [4, 4, 0], '태평양': [5, 3, 0], '빙그레': [3, 5, 0], '해태': [4, 4, 0], '삼성': [5, 3, 0], '롯데': [4, 4, 0] }],
  1989: ['OB', { 'MBC': [5, 3, 0], '해태': [4, 4, 0], '빙그레': [3, 5, 0], '태평양': [4, 4, 0], '삼성': [5, 3, 0], '롯데': [4, 4, 0] }],
  1990: ['OB', { 'LG': [5, 3, 0], '해태': [4, 4, 0], '빙그레': [3, 5, 0], '태평양': [6, 2, 0], '삼성': [4, 4, 0], '롯데': [5, 3, 0] }],
  1991: ['OB', { 'LG': [4, 4, 0], '해태': [5, 3, 0], '빙그레': [4, 4, 0], '태평양': [3, 5, 0], '삼성': [3, 5, 0], '롯데': [4, 4, 0], '쌍방울': [6, 2, 0] }],
  1994: ['OB', { 'LG': [3, 5, 0], '해태': [4, 4, 0], '한화': [5, 3, 0], '태평양': [4, 4, 0], '삼성': [5, 3, 0], '롯데': [3, 5, 0], '쌍방울': [4, 4, 0] }],
  1996: ['OB', { 'LG': [5, 3, 0], '해태': [3, 5, 0], '한화': [4, 4, 0], '현대': [5, 3, 0], '삼성': [4, 4, 0], '롯데': [3, 5, 0], '쌍방울': [5, 3, 0] }],
  2000: ['두산', { 'LG': [4, 4, 0], '해태': [5, 3, 0], '한화': [4, 4, 0], '현대': [3, 5, 0], '삼성': [5, 3, 0], '롯데': [4, 4, 0], 'SK': [6, 2, 0] }],
  2001: ['두산', { 'LG': [5, 3, 0], 'KIA': [4, 4, 0], '한화': [5, 3, 0], '현대': [4, 4, 0], '삼성': [3, 5, 0], '롯데': [5, 3, 0], 'SK': [4, 4, 0] }],
  2007: ['두산', { 'LG': [4, 4, 0], 'KIA': [5, 3, 0], '한화': [4, 4, 0], '현대': [3, 5, 0], '삼성': [5, 3, 0], '롯데': [4, 4, 0], 'SK': [4, 4, 0] }],
  2008: ['두산', { 'LG': [4, 4, 0], 'KIA': [5, 3, 0], '한화': [3, 5, 0], '우리': [4, 4, 0], '삼성': [5, 3, 0], '롯데': [4, 4, 0], 'SK': [3, 5, 0] }],
  2009: ['두산', { 'LG': [5, 3, 0], 'KIA': [3, 5, 0], '한화': [4, 4, 0], '히어로즈': [5, 3, 0], '삼성': [4, 4, 0], '롯데': [5, 3, 0], 'SK': [4, 4, 0] }],
  2010: ['두산', { 'LG': [4, 4, 0], 'KIA': [5, 3, 0], '한화': [4, 4, 0], '넥센': [3, 5, 0], '삼성': [5, 3, 0], '롯데': [3, 5, 0], 'SK': [5, 3, 0] }],
  2013: ['두산', { 'LG': [5, 3, 0], 'KIA': [4, 4, 0], '한화': [3, 5, 0], '넥센': [4, 4, 0], '삼성': [4, 4, 0], '롯데': [5, 3, 0], 'SK': [3, 5, 0], 'NC': [4, 4, 0] }],
  2015: ['두산', { 'LG': [6, 2, 0], 'KIA': [5, 3, 0], '한화': [4, 4, 0], '넥센': [5, 3, 0], '삼성': [4, 4, 0], '롯데': [5, 3, 0], 'SK': [4, 4, 0], 'NC': [4, 4, 0], 'KT': [5, 3, 0] }],
  2019: ['두산', { 'LG': [5, 3, 0], 'KIA': [4, 4, 0], '한화': [5, 3, 0], '키움': [3, 5, 0], '삼성': [5, 3, 0], '롯데': [4, 4, 0], 'SK': [4, 4, 0], 'NC': [5, 3, 0], 'KT': [4, 4, 0] }],
  2021: ['두산', { 'LG': [4, 4, 0], 'KIA': [5, 3, 0], '한화': [4, 4, 0], '키움': [5, 3, 0], '삼성': [4, 4, 0], '롯데': [4, 4, 0], 'SSG': [5, 3, 0], 'NC': [3, 5, 0], 'KT': [4, 4, 0] }],
  2026: ['두산', { 'LG': [5, 3, 0], 'KIA': [4, 4, 0], '한화': [5, 3, 0], '키움': [4, 4, 0], '삼성': [3, 5, 0], '롯데': [5, 3, 0], 'SSG': [4, 4, 0], 'NC': [5, 3, 0], 'KT': [4, 4, 0] }]
};
const official = {};
for (const [year, [own, pairs]] of Object.entries(seasonSpecs)) official[year] = season(+year, own, pairs);

// Expected totals computed straight from the specs, independent of the app's lineage code.
function expectedFor(members) {
  const set = new Set(members), count = { W: 0, L: 0, D: 0 }, years = [];
  for (const year of Object.keys(seasonSpecs).map(Number).sort((a, b) => a - b)) {
    const [, pairs] = seasonSpecs[year];
    for (const [name, [w, l, d]] of Object.entries(pairs)) {
      if (!set.has(name)) continue;
      count.W += w; count.L += l; count.D += d; years.push(year);
    }
  }
  return { count, years };
}

function makeGame(date, opp, homeAway, venue, d, v, extra = {}) {
  const compact = date.replace(/-/g, '');
  return { type: 'kbo', id: `kbo-${compact}OB${opp}0`, kboGameId: `${compact}OB${opp}0`, date, opp, homeAway, title: `두산 vs ${opp}`, venue, place: venue, time: '18:30', status: 'final', statusText: '경기 종료', score: { d, v }, stage: '', ...extra };
}

const games = [
  // LG lineage: MBC (1986) + LG (1990, 2024)
  makeGame('1986-04-05', 'MBC', 'home', '서울종합운동장 야구장', 3, 0),
  makeGame('1986-04-06', 'MBC', 'away', '서울종합운동장 야구장', 3, 5),
  makeGame('1990-04-18', 'LG', 'away', '서울종합운동장 야구장', 4, 2),
  makeGame('1990-07-31', 'LG', 'home', '서울종합운동장 야구장', 8, 6),
  makeGame('2024-05-01', 'LG', 'home', '잠실야구장', 1, 2),
  makeGame('2024-05-02', 'KT', 'home', '잠실야구장', 3, 2),
  // Hyundai lineage: 청보 (1986), 태평양 (1988), 현대 (1996, 2003)
  makeGame('1986-05-01', '청보', 'away', '숭의야구장', 4, 2),
  makeGame('1988-06-01', '태평양', 'away', '숭의야구장', 1, 3),
  makeGame('1996-07-01', '현대', 'away', '수원야구장', 5, 4),
  makeGame('2003-08-01', '현대', 'home', '서울종합운동장 야구장', 6, 2),
  makeGame('2004-05-01', '삼성', 'home', '잠실야구장', 2, 1)
];

function makeContext(events = games) {
  const ctx = vm.createContext({
    KBO_OFFICIAL_RANK_BY_YEAR: official, esc,
    Repo: { all: () => events },
    TODAY: new Date('2026-12-19T00:00:00'),
    TS: '2026-12-19',
    standingsDisplayData: () => ({ rows: [] }),
    rescheduleNoticeHTML: () => ''
  });
  vm.runInContext(sourceBundle, ctx);
  vm.runInContext("let h2hPeriod='career';let h2hCareerMerge=false;let h2hYear=2026;let h2hOpponent='';let h2hYearPicked=true;", ctx);
  return ctx;
}

(async () => {
  const ctx = makeContext();
  const j = expr => vm.runInContext(expr, ctx);
  const render = (opponent, { period = 'career', merge = false, year = 2026 } = {}) => {
    vm.runInContext(`h2hPeriod=${JSON.stringify(period)};h2hCareerMerge=${merge};h2hYear=${year};h2hOpponent=${JSON.stringify(opponent)};h2hYearPicked=true;`, ctx);
    return j('h2hView()');
  };

  // 1. Lineage group mapping (keys, display spellings, members, note text).
  ok('lineage groups map every approved franchise predecessor and never merge unrelated clubs', () => {
    const group = key => j(`h2hLineageGroup(${JSON.stringify(key)})`);
    for (const k of ['MBC', 'LG', '엘지', 'MBC 청룡', 'LG 트윈스']) assert.equal(group(k), 'LG', k);
    for (const k of ['해태', 'KIA', '기아', '해태 타이거즈']) assert.equal(group(k), 'KIA', k);
    for (const k of ['빙그레', '한화', '빙그레 이글스']) assert.equal(group(k), '한화', k);
    for (const k of ['SK', 'SSG', 'SK 와이번스', 'SSG 랜더스']) assert.equal(group(k), 'SSG', k);
    for (const k of ['우리', '히어로즈', '넥센', '키움', '우리 히어로즈', '넥센 히어로즈', '키움 히어로즈']) assert.equal(group(k), '키움', k);
    for (const k of ['삼미', '청보', '태평양', '현대', '삼미 슈퍼스타즈', '청보 핀토스', '태평양 돌핀스', '현대 유니콘스']) assert.equal(group(k), '현대', k);
    for (const k of ['삼성', '롯데', 'NC', 'KT', '쌍방울']) assert.equal(group(k), k);
    assert.deepEqual([...j("h2hLineageMembers('LG')")], ['MBC', 'LG']);
    assert.deepEqual([...j("h2hLineageMembers('키움')")], ['우리', '히어로즈', '넥센', '키움']);
    assert.deepEqual([...j("h2hLineageMembers('현대')")], ['삼미', '청보', '태평양', '현대']);
    assert.deepEqual([...j("h2hLineageMembers('쌍방울')")], ['쌍방울']);
    assert.equal(j("h2hLineageNote('LG')"), 'MBC 청룡 포함');
    assert.equal(j("h2hLineageNote('KIA')"), '해태 타이거즈 포함');
    assert.equal(j("h2hLineageNote('한화')"), '빙그레 이글스 포함');
    assert.equal(j("h2hLineageNote('SSG')"), 'SK 와이번스 포함');
    assert.equal(j("h2hLineageNote('키움')"), '우리 히어로즈·히어로즈·넥센 히어로즈 포함');
    assert.equal(j("h2hLineageNote('현대')"), '삼미 슈퍼스타즈·청보 핀토스·태평양 돌핀스 포함');
    assert.equal(j("h2hLineageNote('쌍방울')"), '');
    assert.equal(j("h2hLineageNote('삼성')"), '');
    // 쌍방울 stays separate from SK (1991~1999) and does not join any group.
    assert.notEqual(group('쌍방울'), group('SK'));
  });

  // 2. Career records: grouped stays per name, merged adds every predecessor's official seasons.
  ok('h2hCareerRecord merges only the approved lineages and matches official sums year by year', () => {
    const cases = {
      LG: ['MBC', 'LG'], KIA: ['해태', 'KIA'], 한화: ['빙그레', '한화'], SSG: ['SK', 'SSG'],
      키움: ['우리', '히어로즈', '넥센', '키움'], 현대: ['삼미', '청보', '태평양', '현대']
    };
    for (const [key, members] of Object.entries(cases)) {
      const merged = j(`h2hCareerRecord(${JSON.stringify(key)},{mergeLineage:true})`);
      const expected = expectedFor(members);
      assert.deepEqual(JSON.parse(JSON.stringify(merged.count)), expected.count, key + ' count');
      assert.deepEqual([...merged.years], expected.years, key + ' years');
      assert.equal(merged.team, key);
      assert.deepEqual([...merged.members], members);
      // Grouped view folds per-name rows back to the same merged total.
      let sum = { W: 0, L: 0, D: 0 }, sumYears = [];
      for (const m of members) {
        const grouped = j(`h2hCareerRecord(${JSON.stringify(m)})`);
        sum.W += grouped.count.W; sum.L += grouped.count.L; sum.D += grouped.count.D;
        sumYears = sumYears.concat([...grouped.years]);
      }
      assert.deepEqual(sum, expected.count, key + ' grouped parts sum');
      assert.deepEqual(sumYears.sort((a, b) => a - b), expected.years, key + ' grouped years union');
      // Asking with a predecessor name returns the same merged group total.
      assert.deepEqual(JSON.parse(JSON.stringify(j(`h2hCareerRecord(${JSON.stringify(members[0])},{mergeLineage:true})`).count)), expected.count, key + ' by predecessor');
    }
    // Single-name clubs keep their own totals in merged mode.
    for (const single of ['삼성', '롯데', 'NC', 'KT', '쌍방울']) {
      const grouped = j(`h2hCareerRecord(${JSON.stringify(single)})`);
      const merged = j(`h2hCareerRecord(${JSON.stringify(single)},{mergeLineage:true})`);
      assert.deepEqual(JSON.parse(JSON.stringify(merged.count)), JSON.parse(JSON.stringify(grouped.count)), single);
      assert.deepEqual([...merged.members], [single]);
    }
    // Grouped call (no option) is unchanged: LG excludes MBC and MBC excludes LG.
    const lg = j("h2hCareerRecord('LG')"), mbc = j("h2hCareerRecord('MBC')");
    assert.deepEqual(JSON.parse(JSON.stringify(lg.count)), expectedFor(['LG']).count);
    assert.deepEqual(JSON.parse(JSON.stringify(mbc.count)), expectedFor(['MBC']).count);
    assert.ok(lg.years.every(y => y >= 1990));
    assert.ok(mbc.years.every(y => y <= 1989));
    // Career merge still stops at the current year (no 2027).
    for (const key of Object.keys(cases)) {
      const rec = j(`h2hCareerRecord(${JSON.stringify(key)},{mergeLineage:true})`);
      assert.ok(Math.max(...rec.years) <= 2026 && !rec.missing.includes(2027), key + ' capped at 2026');
    }
  });

  // 3. Team list: merged mode shows one chip per franchise, grouped mode keeps old names.
  ok('h2hCareerTeams lists franchise keys in merged mode and all historical names in grouped mode', () => {
    assert.deepEqual([...j('h2hCareerTeams(true)')], ['LG', 'KT', 'SSG', 'NC', 'KIA', '롯데', '삼성', '한화', '키움', '쌍방울', '현대']);
    const grouped = [...j('h2hCareerTeams(false)')];
    for (const name of ['MBC', 'LG', '해태', 'KIA', '빙그레', '한화', 'SK', 'SSG', '우리', '히어로즈', '넥센', '키움', '삼미', '청보', '태평양', '현대', '쌍방울', '삼성', '롯데', 'NC', 'KT']) {
      assert.ok(grouped.includes(name), 'grouped keeps ' + name);
    }
    const merged = [...j('h2hCareerTeams(true)')];
    for (const old of ['MBC', '해태', '빙그레', 'SK', '우리', '히어로즈', '넥센', '삼미', '청보', '태평양']) {
      assert.ok(!merged.includes(old), 'merged hides ' + old);
    }
    assert.ok(!merged.includes('두산'));
  });

  // 4. Toggling maps the selected opponent into the new grouping without dropping it.
  ok('h2hSetCareerMerge maps the selected opponent into the new grouping', () => {
    const run = (opp, merge) => {
      vm.runInContext(`h2hPeriod='career';h2hCareerMerge=false;h2hOpponent=${JSON.stringify(opp)};h2hSetCareerMerge(${merge});`, ctx);
      return j('h2hOpponent');
    };
    assert.equal(run('MBC', true), 'LG');
    assert.equal(run('해태', true), 'KIA');
    assert.equal(run('빙그레', true), '한화');
    assert.equal(run('SK', true), 'SSG');
    assert.equal(run('우리', true), '키움');
    assert.equal(run('히어로즈', true), '키움');
    assert.equal(run('넥센', true), '키움');
    assert.equal(run('삼미', true), '현대');
    assert.equal(run('청보', true), '현대');
    assert.equal(run('태평양', true), '현대');
    assert.equal(run('쌍방울', true), '쌍방울');
    assert.equal(run('LG', true), 'LG');
    // Back to grouped: the franchise key is still a valid historical name.
    assert.equal(run('LG', false), 'LG');
    assert.equal(run('현대', false), '현대');
    assert.equal(run('', true), '');
    // An opponent that does not exist in the career data is cleared rather than kept.
    assert.equal(run('없는팀', true), '');
  });

  // 5. Career merged view: LG = MBC + LG games, venues, title and note.
  ok('merged LG career view adds MBC games and shows the lineage note', () => {
    const out = render('LG', { merge: true });
    assert.ok(out.includes('통산 상대전적(전신 합산) · 두산베어스 vs LG트윈스'));
    assert.ok(out.includes('MBC 청룡 포함'));
    const rec = j("h2hCareerRecord('LG',{mergeLineage:true})");
    assert.ok(out.includes(`<div class="big">${rec.count.W}승 ${rec.count.D}무 ${rec.count.L}패`), 'official merged count in the big card');
    assert.ok(out.includes('class="chip on" data-h2h-lineage="merge"'));
    assert.ok(!out.includes('class="chip on" data-h2h-lineage="separate"'));
    assert.ok(out.includes('data-h2h-team="LG"') && out.includes('data-h2h-team="현대"'));
    assert.ok(!out.includes('data-h2h-team="MBC"'), 'merged team chips hide MBC');
    assert.ok(!out.includes('data-h2h-team="현대유니콘스"'));
    // Games: 2 MBC + 3 LG = 5 completed; the KT game stays out.
    const doneSection = out.slice(out.indexOf('<h2>진행된 경기</h2>'), out.indexOf('<h2>남은 일정</h2>'));
    assert.equal((doneSection.match(/<div class="ev">/g) || []).length, 5, 'MBC and LG completed games combined');
    assert.ok(doneSection.includes('>1986<') && doneSection.includes('>1990<') && doneSection.includes('>2024<'));
    assert.ok(doneSection.includes('3:5') && doneSection.includes('3:0'), 'MBC-era scores included');
    assert.ok(!doneSection.includes('3:2'), 'unrelated KT game excluded');
    // Venue summary: Jamsil home (3) and away (2), all labeled 두산 홈구장 / LG 홈구장 (MBC away counts as LG home).
    const summary = out.slice(0, out.indexOf('<h2>진행된 경기</h2>'));
    assert.equal((summary.match(/잠실야구장<\//g) || []).length, 2, 'two Jamsil venue cards (Doosan home / LG home)');
    assert.ok(summary.includes('2승 0무 1패'), 'Doosan home Jamsil card: 1986 MBC W, 1990 LG W, 2024 LG L');
    assert.ok(summary.includes('1승 0무 1패'), 'LG home Jamsil card: 1990 LG W, 1986 MBC L');
    assert.ok(summary.includes('LG 홈구장'), 'away Jamsil games (incl. 1986 MBC) are labeled LG 홈구장');
    assert.ok(!summary.includes('MBC 청룡 · 제1구장') && !summary.includes('공동 홈구장'), 'no shared-home label in merged LG view');
  });

  // 6. Career merged view: 현대 = 삼미 + 청보 + 태평양 + 현대.
  ok('merged 현대 career view includes 청보·태평양·현대 games and venues', () => {
    const out = render('현대', { merge: true });
    assert.ok(out.includes('통산 상대전적(전신 합산) · 두산베어스 vs 현대유니콘스'));
    assert.ok(out.includes('삼미 슈퍼스타즈·청보 핀토스·태평양 돌핀스 포함'));
    const rec = j("h2hCareerRecord('현대',{mergeLineage:true})");
    assert.ok(out.includes(`<div class="big">${rec.count.W}승 ${rec.count.D}무 ${rec.count.L}패`));
    assert.ok(out.includes('class="chip on" data-h2h-lineage="merge"'));
    assert.ok(out.includes('data-h2h-team="현대"'));
    assert.ok(!out.includes('data-h2h-team="청보"') && !out.includes('data-h2h-team="태평양"') && !out.includes('data-h2h-team="삼미"'));
    const doneSection = out.slice(out.indexOf('<h2>진행된 경기</h2>'), out.indexOf('<h2>남은 일정</h2>'));
    assert.equal((doneSection.match(/<div class="ev">/g) || []).length, 4, '청보·태평양·현대 games combined');
    assert.ok(doneSection.includes('>1986<') && doneSection.includes('>1988<') && doneSection.includes('>1996<') && doneSection.includes('>2003<'));
    assert.ok(!doneSection.includes('2004'), 'unrelated 삼성 game excluded');
    const summary = out.slice(0, out.indexOf('<h2>진행된 경기</h2>'));
    assert.ok(summary.includes('숭의야구장'));
    assert.ok(summary.includes('두산 원정 · 청보 핀토스'));
    assert.ok(summary.includes('두산 원정 · 태평양 돌핀스'));
    assert.ok(summary.includes('수원야구장'));
    assert.ok(summary.includes('두산 원정 · 현대 유니콘스 · 제2구장'));
    assert.ok(summary.includes('두산 홈구장'));
    // 숭의야구장 combines 1986 청보 (W) and 1988 태평양 (L): 1승 0무 1패.
    const sungui = summary.split('<div class="ev"').find(r => r.includes('숭의야구장'));
    assert.ok(sungui && sungui.includes('1승 0무 1패'), '숭의야구장 venue card aggregates both franchises');
  });

  // 7. Existing grouped career view stays exactly as before (no lineage merge).
  ok('grouped career view keeps MBC and LG separate with the 구단명별 chip selected', () => {
    const lg = render('LG', { merge: false });
    assert.ok(lg.includes('통산 상대전적 · 두산베어스 vs LG트윈스'));
    assert.ok(!lg.includes('전신 합산) ·'));
    assert.ok(!lg.includes('MBC 청룡 포함'));
    assert.ok(lg.includes('class="chip on" data-h2h-lineage="separate"'));
    assert.ok(!lg.includes('class="chip on" data-h2h-lineage="merge"'));
    assert.ok(lg.includes('data-h2h-team="MBC"'), 'grouped career list keeps MBC');
    const doneLg = lg.slice(lg.indexOf('<h2>진행된 경기</h2>'), lg.indexOf('<h2>남은 일정</h2>'));
    assert.equal((doneLg.match(/<div class="ev">/g) || []).length, 3, 'only LG games');
    assert.ok(!doneLg.includes('>1986<'));
    const recLg = j("h2hCareerRecord('LG')");
    assert.ok(lg.includes(`<div class="big">${recLg.count.W}승 ${recLg.count.D}무 ${recLg.count.L}패`));

    const mbc = render('MBC', { merge: false });
    assert.ok(mbc.includes('통산 상대전적 · 두산베어스 vs MBC청룡'));
    const doneMbc = mbc.slice(mbc.indexOf('<h2>진행된 경기</h2>'), mbc.indexOf('<h2>남은 일정</h2>'));
    assert.equal((doneMbc.match(/<div class="ev">/g) || []).length, 2, 'only MBC games');
    assert.ok(doneMbc.includes('>1986<'));
    const recMbc = j("h2hCareerRecord('MBC')");
    assert.ok(mbc.includes(`<div class="big">${recMbc.count.W}승 ${recMbc.count.D}무 ${recMbc.count.L}패`));

    // 쌍방울 stays a standalone career team in both modes (no games in this fixture, but the chip is there).
    const standalone = render('', { merge: true });
    assert.ok(standalone.includes('data-h2h-team="쌍방울"'));
    assert.ok(standalone.includes('상대팀을 선택하세요.'));
  });

  // 8. Career summary card shows the record period: open-ended for active clubs, closed range for defunct ones.
  ok('career summary card shows the franchise record period from the official seasons', () => {
    const rangeOf = (opp, merge) => j(`h2hCareerYearRange(h2hCareerRecord(${JSON.stringify(opp)},{mergeLineage:${merge}}))`);
    assert.equal(rangeOf('LG', true), '1982년 ~');
    assert.equal(rangeOf('LG', false), '1990년 ~');
    assert.equal(rangeOf('MBC', false), '1982년 ~ 1989년');
    assert.equal(rangeOf('현대', true), '1982년 ~ 2007년');
    assert.equal(rangeOf('키움', true), '2008년 ~');
    assert.equal(rangeOf('NC', true), '2013년 ~');
    assert.equal(rangeOf('KT', true), '2015년 ~');
    assert.equal(rangeOf('해태', false), '1982년 ~ 2000년');
    assert.equal(rangeOf('KIA', false), '2001년 ~');
    assert.equal(rangeOf('우리', false), '2008년');
    assert.equal(j('h2hCareerYearRange(null)'), '');
    assert.equal(j("h2hCareerYearRange({years:[]})"), '');

    const lgMerged = render('LG', { merge: true });
    assert.ok(lgMerged.includes('class="h2h-career-meta"'));
    assert.ok(lgMerged.includes('기록 기간 <b>1982년 ~</b>'));
    assert.ok(lgMerged.includes('<span>MBC 청룡 포함</span>'), 'lineage note shares the meta line');

    const lgGrouped = render('LG', { merge: false });
    assert.ok(lgGrouped.includes('기록 기간 <b>1990년 ~</b>'));
    assert.ok(!lgGrouped.includes('MBC 청룡 포함'));

    const mbc = render('MBC', { merge: false });
    assert.ok(mbc.includes('기록 기간 <b>1982년 ~ 1989년</b>'));

    const hyundai = render('현대', { merge: true });
    assert.ok(hyundai.includes('기록 기간 <b>1982년 ~ 2007년</b>'));
    assert.ok(hyundai.includes('<span>삼미 슈퍼스타즈·청보 핀토스·태평양 돌핀스 포함</span>'));

    const woory = render('우리', { merge: false });
    assert.ok(woory.includes('기록 기간 <b>2008년</b>'));
    assert.ok(!woory.includes('2008년 ~'), 'single-season club shows one year without a tilde');

    const seasonOut = render('LG', { period: 'season', year: 2024 });
    assert.ok(!seasonOut.includes('h2h-career-meta') && !seasonOut.includes('기록 기간'), 'season view keeps no record period');
  });

  // 9. Season tab never shows the lineage toggle and is unaffected by the career merge flag.
  ok('season view has no lineage toggle even when the career merge flag is on', () => {
    const out = render('LG', { period: 'season', merge: true, year: 2024 });
    assert.ok(!out.includes('data-h2h-lineage'), 'no lineage chips in season view');
    assert.ok(out.includes('2024 시즌 상대전적 · 두산베어스 vs LG트윈스'));
    const done = out.slice(out.indexOf('<h2>진행된 경기</h2>'), out.indexOf('<h2>남은 일정</h2>'));
    assert.equal((done.match(/<div class="ev">/g) || []).length, 1, '2024 LG only, no MBC games in a season view');
    assert.ok(out.includes('data-h2h-team="LG"') && out.includes('data-h2h-team="KT"') && out.includes('data-h2h-team="NC"'));
    // Season team list still uses the season's official teams (no historical MBC/SK chips).
    assert.ok(!out.includes('data-h2h-team="MBC"'));
    assert.ok(out.includes('data-h2h-year="2024"'));
  });

  // 9. The lineage chip click handler switches the mode and re-renders; season ignores it.
  ok('lineage chip click handler toggles merge and calls route2 only in career mode', () => {
    const start = html.indexOf("  const lineageButton=ev.target.closest('[data-h2h-lineage]');");
    assert.ok(start > 0, 'lineage click handler found');
    const nextLine = html.indexOf('\n', start);
    const end = html.indexOf('\n', nextLine + 1);
    const snippet = html.slice(start, end);
    assert.ok(snippet.includes('h2hSetCareerMerge') && snippet.includes("h2hPeriod==='career'"));
    const app = { calls: 0, merges: [] };
    const clickCtx = vm.createContext({
      h2hPeriod: 'career',
      h2hSetCareerMerge: v => { app.merges.push(v); },
      route2: () => { app.calls++; }
    });
    vm.runInContext('function handleLineage(ev){' + snippet + '}', clickCtx);
    const click = (ctx2, value) => vm.runInContext(`handleLineage({target:{closest:s=>({dataset:{h2hLineage:${JSON.stringify(value)}}})}})`, ctx2);
    click(clickCtx, 'merge');
    assert.deepEqual(app.merges, [true]);
    assert.equal(app.calls, 1);
    click(clickCtx, 'separate');
    assert.deepEqual(app.merges, [true, false]);
    assert.equal(app.calls, 2);
    clickCtx.h2hPeriod = 'season';
    click(clickCtx, 'merge');
    assert.deepEqual(app.merges, [true, false], 'season mode ignores lineage clicks');
    assert.equal(app.calls, 2);
  });

  console.log(`h2h lineage tests passed: ${checks} checks`);
})().catch(error => { console.error(error); process.exit(1); });
