const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// Every inline script must still parse.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

const S = value => value == null ? '' : String(value).trim();
const esc = value => S(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

const mmStart = html.indexOf('const MILESTONE_METRICS={');
const mmEnd = html.indexOf('function milestoneSeasonGames(', mmStart);
assert.ok(mmStart > 0 && mmEnd > mmStart, 'MILESTONE_METRICS block found');
const displayStart = html.indexOf('function milestoneDisplay(');
const displayEnd = html.indexOf('\nfunction milestoneRows(', displayStart);
const unitStart = html.indexOf('function milestoneRecordUnit(');
const unitEnd = html.indexOf('\nfunction milestoneCards(', unitStart);
const blockStart = html.indexOf("let youngestScope='all'");
const blockEnd = html.indexOf('function milestonesView(){', blockStart);
const menuStart = html.indexOf('function milestoneCompetitionMenu()');
const menuEnd = html.indexOf('\n', menuStart);
assert.ok(displayStart > 0 && displayEnd > displayStart && unitStart > 0 && unitEnd > unitStart, 'milestone display helpers found');
assert.ok(blockStart > 0 && blockEnd > blockStart && menuStart > 0 && menuEnd > menuStart, 'youngest and record chase block found');

const CURRENT = {
  hitter: {
    정수빈: { g: 1953, hit: 1714, d2: 233, d3: 95, hr: 49, sb: 373, runs: 1068 },
    양의지: { g: 2098, hit: 2080, d2: 371, hr: 305, rbi: 1274, runs: 987 },
    조수행: { sb: 199 },
    박찬호: { runs: 599, sb: 220 },
    강승호: { hr: 69 },
    김민석: { hr: 9 },
    양석환: { hr: 170 },
    박준순: { hit: 194, g: 189 }
  },
  pitcher: {
    박치국: { h: 87, g: 493, strikeouts: 401, ipOuts: 1403 },
    김택연: { s: 47, g: 179, strikeouts: 230, ipOuts: 564 },
    이용찬: { w: 68, s: 174, strikeouts: 870 },
    이영하: { w: 66, s: 35, strikeouts: 676, ipOuts: 2611 },
    곽빈: { w: 58, g: 179, strikeouts: 824, ipOuts: 2528 },
    최승용: { ipOuts: 1440 },
    이병헌: { h: 39 }
  }
};
const careerKey = (role, name) => 'bears_career_' + role + '_' + encodeURIComponent(name);
const CAREER_BASELINES = {};
for (const role of ['hitter', 'pitcher']) {
  for (const [name, stats] of Object.entries(CURRENT[role])) {
    CAREER_BASELINES[careerKey(role, name)] = { schemaVersion: 2, name, role, baselineYear: 2025, baseline: { ...stats } };
  }
}
const seedPlayers = [
  { name: '정수빈', role: 'hitter', baseline: { g: 1953, hit: 1714, d2: 233, d3: 95, hr: 49, sb: 373, runs: 1068 } },
  { name: '양의지', role: 'hitter', baseline: { g: 1579, hit: 1514, d2: 266, hr: 202, rbi: 877, runs: 698 } },
  { name: '박치국', role: 'pitcher', baseline: { h: 87, g: 493, strikeouts: 401, ipOuts: 1403 } }
];

const ctx = vm.createContext({
  S, esc, careerKey, baselineKey: careerKey, CAREER_BASELINES,
  TODAY: new Date('2026-12-18T18:00:00+09:00'),
  Repo: { all: () => [] },
  rosterForYear: () => [
    ...Object.keys(CURRENT.hitter).map(n => ({ n, t: 'hitter' })),
    ...Object.keys(CURRENT.pitcher).map(n => ({ n, t: 'pitcher' }))
  ],
  milestoneSeasonRows: () => ({ rows: [], events: [], missing: false }),
  seasonSpecialMemo: (key, calculate) => calculate(),
  BEARS_FRANCHISE_SEED: { baselineYear: 2025, players: seedPlayers },
  milestoneCompetition: 'regular', milestoneScope: 'career', milestoneRole: 'hitter', milestoneMetric: 'all', milestoneListMode: 'upcoming'
});
vm.runInContext([
  html.slice(mmStart, mmEnd),
  html.slice(displayStart, displayEnd),
  html.slice(unitStart, unitEnd),
  html.slice(menuStart, menuEnd),
  html.slice(blockStart, blockEnd)
].join('\n'), ctx);

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

vm.runInContext('Object.assign(globalThis,{YOUNGEST_RECORDS,RECORD_CHASES,UPCOMING_EXCLUDED_PLAYERS,MILESTONE_METRICS});', ctx);
const metrics = ctx.MILESTONE_METRICS;
const setYoungest = (scope, role) => vm.runInContext(`youngestScope='${scope}';youngestRole='${role}';`, ctx);

// 1. Competition menu gains the youngest records tab.
ok('competition menu offers youngest records', () => {
  const menu = ctx.milestoneCompetitionMenu();
  assert.match(menu, /data-milecompetition="youngest"/);
  assert.match(menu, /최연소 기록/);
  assert.match(menu, /data-milecompetition="regular"/);
  assert.match(menu, /data-milecompetition="postseason"/);
  assert.ok(html.includes("if(milestoneCompetition==='youngest')return youngestRecordsView()"));
  assert.ok(html.includes("['regular','postseason','youngest'].includes(t.dataset.milecompetition)"));
  assert.ok(html.includes('[data-youngestscope],[data-youngestrole]'));
  assert.ok(html.includes("['all','bears','kbo'].includes(t.dataset.youngestscope)"));
  assert.ok(html.includes("['all','hitter','pitcher'].includes(t.dataset.youngestrole)"));
});

// 2. Youngest data has both club records (hitter/pitcher) and KBO records held by Bears players.
ok('youngest dataset structure', () => {
  const y = ctx.YOUNGEST_RECORDS;
  assert.equal(y.asOf, '2026-12-18');
  assert.equal(y.bears.hitter.length, 8);
  assert.equal(y.bears.pitcher.length, 10);
  assert.equal(y.kbo.length, 12);
  for (const row of [...y.bears.hitter, ...y.bears.pitcher]) {
    for (const field of ['record', 'name', 'age', 'date', 'detail', 'basis']) assert.ok(S(row[field]), field);
  }
  for (const row of y.kbo) {
    assert.ok(['hitter', 'pitcher'].includes(row.role), row.name);
    for (const field of ['record', 'name', 'age', 'date', 'detail', 'basis']) assert.ok(S(row[field]), field);
  }
  assert.ok(y.kbo.some(r => r.name === '김택연' && r.record === '최연소 10세이브' && r.badge === 'KBO 1위'));
  assert.ok(y.kbo.some(r => r.name === '김봉수' && r.age.includes('16세 4개월 20일')));
  assert.ok(y.kbo.some(r => r.name === '정수근' && r.record === '통산 400도루 최연소'));
  assert.ok(y.bears.hitter.some(r => r.name === '정수근 · 고영민' && r.age === '18세 2개월 26일'));
  assert.ok(y.bears.pitcher.some(r => r.name === '박명환' && r.record === '최연소 완봉'));
  assert.ok(y.outside.length >= 5);
});

// 3. Youngest view filters and renders verified rows without inventing any.
ok('youngest view renders both sections', () => {
  setYoungest('all', 'all');
  const out = ctx.youngestRecordsView();
  assert.match(out, /구단\(OB·두산\) 최연소 · 타자/);
  assert.match(out, /구단\(OB·두산\) 최연소 · 투수/);
  assert.match(out, /KBO 리그 최연소 · 두산·OB 선수 보유/);
  assert.match(out, /최연소 홈런/);
  assert.match(out, /정수빈/);
  assert.match(out, /김택연/);
  assert.match(out, /김봉수/);
  assert.match(out, /참고 · KBO 전체 최연소 중 다른 구단 보유/);
  assert.match(out, /기준일 2026\.12\.18/);
  assert.doesNotMatch(out, /undefined/);
});
ok('youngest view filters by scope and role', () => {
  setYoungest('kbo', 'hitter');
  const kboHitter = ctx.youngestRecordsView();
  assert.doesNotMatch(kboHitter, /<h2>구단\(OB·두산\) 최연소/);
  assert.match(kboHitter, /KBO 리그 최연소 · 두산·OB 선수 보유/);
  assert.match(kboHitter, /정수근/);
  assert.match(kboHitter, /박준순/);
  assert.doesNotMatch(kboHitter, /김봉수/);
  assert.doesNotMatch(kboHitter, /김택연/);

  setYoungest('bears', 'pitcher');
  const bearsPitcher = ctx.youngestRecordsView();
  assert.match(bearsPitcher, /구단\(OB·두산\) 최연소 · 투수/);
  assert.doesNotMatch(bearsPitcher, /구단\(OB·두산\) 최연소 · 타자/);
  assert.doesNotMatch(bearsPitcher, /KBO 리그 최연소 · 두산·OB 선수 보유/);
  assert.match(bearsPitcher, /김명제/);
  assert.match(bearsPitcher, /박명환/);
  assert.doesNotMatch(bearsPitcher, /정수근/);
});

// 4. Upcoming record chases: notes' 2027 entries, with dynamic current totals.
ok('record chase data and totals match the notes', () => {
  const chases = ctx.RECORD_CHASES;
  assert.equal(chases.length, 41);
  for (const c of chases) {
    assert.ok(['career', 'bears'].includes(c.scope), c.n);
    assert.ok(['hitter', 'pitcher'].includes(c.role), c.n);
    assert.ok(metrics[c.role].some(m => m.key === c.metric), `${c.n} ${c.metric}`);
    assert.ok(Number.isFinite(c.current) && Number.isFinite(c.target) && c.target > c.current, `${c.n} ${c.metric}`);
    if (c.newTarget) assert.ok(c.newTarget > c.target);
    assert.ok(!ctx.UPCOMING_EXCLUDED_PLAYERS.includes(c.n), `${c.n} must not be in upcoming chases`);
  }
  assert.deepEqual([...ctx.UPCOMING_EXCLUDED_PLAYERS].sort(), ['김명신', '손아섭', '홍건희'].sort());
  for (const role of ['hitter', 'pitcher']) {
    const totals = ctx.milestoneCareerTotals(role);
    for (const c of chases.filter(c => c.scope === 'career' && c.role === role)) {
      assert.equal(totals.get(c.n)[c.metric], c.current, `${c.n} ${c.metric} current`);
    }
  }
  const franchise = ctx.milestoneFranchiseTotals('hitter');
  for (const c of chases.filter(c => c.scope === 'bears')) assert.equal(franchise.get(c.n)[c.metric], c.current, `${c.n} bears ${c.metric}`);
});

const chaseFor = (name, metric) => ctx.recordChaseRows().filter(r => r.n === name && r.metric.key === metric);

ok('career hitter chases include every flagged target', () => {
  ctx.milestoneScope = 'career'; ctx.milestoneRole = 'hitter'; ctx.milestoneMetric = 'all'; ctx.milestoneListMode = 'upcoming';
  const rows = ctx.recordChaseRows();
  const find = (name, metric) => rows.find(r => r.n === name && r.metric.key === metric);
  assert.equal(find('정수빈', 'd3').target, 100);
  assert.equal(find('정수빈', 'd3').newTarget, 101);
  assert.equal(find('정수빈', 'd3').remaining, 5);
  assert.equal(find('정수빈', 'd3').newRemaining, 6);
  assert.equal(find('정수빈', 'd3').title, 'KBO 통산 최다 3루타');
  assert.equal(find('정수빈', 'hr').remaining, 1);
  assert.equal(find('양의지', 'g').remaining, 2);
  assert.equal(find('양의지', 'runs').remaining, 13);
  assert.equal(find('양의지', 'hit').remaining, 20);
  assert.equal(find('양의지', 'hr').target, 312);
  assert.equal(find('양의지', 'hr').remaining, 7);
  assert.equal(find('조수행', 'sb').remaining, 1);
  assert.equal(find('박찬호', 'runs').remaining, 1);
  assert.equal(find('강승호', 'hr').remaining, 1);
  assert.equal(find('김민석', 'hr').remaining, 1);
  assert.equal(find('박준순', 'hit').remaining, 6);
  assert.ok(rows.every(r => r.role === 'hitter' && r.scope === 'career'));
});

ok('pitcher chases include the flagged milestones', () => {
  ctx.milestoneScope = 'career'; ctx.milestoneRole = 'pitcher'; ctx.milestoneMetric = 'all'; ctx.milestoneListMode = 'upcoming';
  const rows = ctx.recordChaseRows();
  const find = (name, metric, target) => rows.find(r => r.n === name && r.metric.key === metric && r.target === target);
  assert.equal(find('박치국', 'h', 90).remaining, 3);
  assert.equal(find('박치국', 'h', 100).remaining, 13);
  assert.equal(find('박치국', 'g', 500).remaining, 7);
  assert.equal(find('김택연', 's', 50).remaining, 3);
  assert.equal(find('곽빈', 'w', 60).remaining, 2);
  assert.equal(find('곽빈', 'strikeouts', 900).remaining, 76);
  assert.equal(find('이영하', 'w', 70).remaining, 4);
  assert.equal(find('이영하', 'strikeouts', 700).remaining, 24);
  assert.equal(find('이용찬', 'w', 70).remaining, 2);
  assert.equal(find('이용찬', 's', 200).remaining, 26);
});

ok('imminent mode keeps only one-away records', () => {
  ctx.milestoneScope = 'career'; ctx.milestoneRole = 'hitter'; ctx.milestoneMetric = 'all'; ctx.milestoneListMode = 'imminent';
  const rows = ctx.recordChaseRows();
  assert.ok(rows.length > 0);
  assert.ok(rows.every(r => r.remaining === 1));
  assert.deepEqual(Array.from(rows, r => r.n), ['정수빈', '조수행', '박찬호', '강승호', '김민석']);
});

ok('bears scope carries the franchise doubles chase', () => {
  ctx.milestoneScope = 'bears'; ctx.milestoneRole = 'hitter'; ctx.milestoneMetric = 'all'; ctx.milestoneListMode = 'upcoming';
  const rows = ctx.recordChaseRows();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].n, '양의지');
  assert.equal(rows[0].metric.key, 'd2');
  assert.equal(rows[0].current, 266);
  assert.equal(rows[0].target, 294);
  assert.equal(rows[0].remaining, 28);
  assert.match(rows[0].detail, /공동 2위\(허경민·김재환 269\)/);
  assert.match(rows[0].detail, /타이\(김동주 293\)/);
});

ok('metric filter and team role narrow the chase list', () => {
  ctx.milestoneScope = 'career'; ctx.milestoneRole = 'hitter'; ctx.milestoneMetric = 'd3'; ctx.milestoneListMode = 'upcoming';
  assert.deepEqual(Array.from(ctx.recordChaseRows(), r => r.n), ['정수빈']);
  ctx.milestoneRole = 'team'; ctx.milestoneMetric = 'all';
  assert.equal(ctx.recordChaseRows().length, 0);
});

ok('chase card renders tie and new record counts', () => {
  ctx.milestoneScope = 'career'; ctx.milestoneRole = 'hitter'; ctx.milestoneMetric = 'd3'; ctx.milestoneListMode = 'upcoming';
  const card = ctx.recordChaseCard(ctx.recordChaseRows()[0]);
  assert.match(card, /KBO 통산 최다 3루타/);
  assert.match(card, /<b>100<\/b> 3루타까지/);
  assert.match(card, /타이 · 신기록 101/);
  assert.match(card, /현재 95 3루타/);
  assert.match(card, /5 3루타 남음 · 신기록 6 3루타/);
  assert.match(card, /1위 전준호 100개\(2008\)/);
  ctx.milestoneMetric = 'all';
  const inn = ctx.recordChaseCard(ctx.recordChaseRows().find(r => r.n === '곽빈' && r.metric.key === 'ipOuts') || (() => { ctx.milestoneRole = 'pitcher'; return ctx.recordChaseRows().find(r => r.n === '곽빈' && r.metric.key === 'ipOuts'); })());
  assert.match(inn, /57 1\/3 이닝 남음/);
});

// 5. The upcoming view wires chases in, hides duplicates and excludes departed players.
ok('upcoming view wiring', () => {
  const start = html.indexOf('function milestonesUpcomingView(){');
  const end = html.indexOf('\nfunction milestonesView', start) > start ? html.indexOf('\nconst CAREER_STEPS=', start) : -1;
  const body = html.slice(start, end);
  assert.ok(body.includes("chases=recordChaseRows(),covered=new Set(chases.map(r=>r.n+'|'+r.metric.key))"));
  assert.ok(body.includes('UPCOMING_EXCLUDED_PLAYERS.includes(r.n)'));
  assert.ok(body.includes("!covered.has(r.n+'|'+r.metric.key)"));
  assert.match(body, /<h2>대기록 도전<\/h2>/);
  assert.match(body, /\$\{chaseHTML\}\$\{rows\.length\?/);
});
ok('repository conventions', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n<!DOCTYPE html>'));
  assert.ok(!html.includes('\r'));
});

console.log(`milestones youngest/record chases: ${checks} checks passed`);
