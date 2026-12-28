// 달성 기록 개인 / 팀 전환 — 기본 '개인' 탭, 팀 탭 전환, 특별 기록(박철순 22연승 ·
// 14경기 연속 팀 무실책 · 잠실 홈경기 9경기 연속 매진), PLAYER ARCHIVE 연결.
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

const S = value => value == null ? '' : String(value).trim();
const esc = value => S(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

// Special records block: from `let milestoneKind='personal';` through milestonesView().
const start = html.indexOf("let milestoneKind='personal';");
const end = html.indexOf('\nfunction milestonesUpcomingView(){', start);
assert.ok(start > 0 && end > start, 'special records + personal/team toggle block found');

let upcomingMode = 'upcoming';
let seasonComplete = false;
const ctx = vm.createContext({
  S, esc, console,
  milestoneCompetition: 'regular', milestoneScope: 'career', milestoneRole: 'hitter', milestoneMetric: 'all', milestoneListMode: 'upcoming',
  doosanRegularSeasonComplete: () => seasonComplete,
  milestoneCompetitionMenu: () => '<div class="chips" data-test="competition-menu">COMPETITION_MENU</div>',
  milestoneListTabs: () => '<div class="chips" data-test="list-tabs">LIST_TABS</div>',
  milestonesCompletedView: () => '<div class="brand"><div class="logo">달성 기록</div></div><div class="completed-marker">COMPLETED_VIEW</div>',
  milestonesUpcomingView: () => '<div class="brand"><div class="logo">달성 기록</div></div><div class="upcoming-marker">UPCOMING_VIEW</div>',
  youngestRecordsView: () => '<div class="brand"><div class="logo">달성 기록</div></div>YOUNGEST_VIEW',
  postseasonRecordsView: () => '<div class="brand"><div class="logo">달성 기록</div></div>POSTSEASON_VIEW'
});
vm.runInContext(html.slice(start, end), ctx);

const kind = () => vm.runInContext('milestoneKind', ctx);
const setKind = value => vm.runInContext(`milestoneKind=${JSON.stringify(value)};`, ctx);

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

// 1. Default is the personal tab; the segmented toggle is a two-button switch.
ok('default tab is 개인 and the toggle offers 개인/팀', () => {
  assert.equal(kind(), 'personal');
  const toggle = ctx.milestoneKindToggle();
  assert.match(toggle, /class="seg-toggle milestone-kind-toggle" role="group" aria-label="달성 기록 개인·팀 전환"/);
  assert.match(toggle, /data-milekind="personal"[^>]*class="on"[^>]*aria-pressed="true">개인</);
  assert.match(toggle, /data-milekind="team"[^>]*class=""[^>]*aria-pressed="false">팀</);
  assert.ok(html.includes('let milestoneKind=\'personal\';'));
  assert.ok(html.includes("if(milestoneCompetition!=='regular')milestoneCompetition='regular'"));
  // Click wiring
  assert.ok(html.includes('[data-milekind],[data-milescope],[data-milerole],[data-milemetric]'));
  assert.ok(html.includes("else if(t.dataset.milekind){if(['personal','team'].includes(t.dataset.milekind))"));
});

// 2. milestonesView() keeps personal views intact, and the team tab swaps the menu.
ok('personal view renders competition menu + list tabs + toggle', () => {
  setKind('personal');
  vm.runInContext("milestoneCompetition='regular';milestoneScope='career';milestoneRole='hitter';milestoneMetric='all';milestoneListMode='upcoming';", ctx);
  const out = ctx.milestonesView();
  assert.match(out, /class="seg-toggle milestone-kind-toggle"/);
  assert.match(out, /class="on"[^>]*aria-pressed="true">개인</);
  assert.match(out, /COMPETITION_MENU/);
  assert.match(out, /LIST_TABS/);
  assert.match(out, /UPCOMING_VIEW/);
  assert.doesNotMatch(out, /COMPLETED_VIEW/);
});

ok('team tab switches the toggle, forces team role and hides the competition menu', () => {
  setKind('team');
  vm.runInContext("milestoneScope='bears';milestoneRole='hitter';milestoneMetric='hit';milestoneListMode='upcoming';", ctx);
  const out = ctx.milestonesView();
  assert.equal(kind(), 'team');
  assert.equal(ctx.milestoneRole, 'team');
  assert.equal(ctx.milestoneScope, 'career');
  assert.match(out, /data-milekind="team"[^>]*class="on"[^>]*aria-pressed="true">팀</);
  assert.match(out, /data-milekind="personal"[^>]*class=""[^>]*aria-pressed="false">개인</);
  assert.doesNotMatch(out, /COMPETITION_MENU/);
  assert.match(out, /LIST_TABS/);
  assert.match(out, /UPCOMING_VIEW/);
});

ok('team season view uses completed records once the regular season is complete', () => {
  seasonComplete = true;
  setKind('team');
  vm.runInContext("milestoneScope='season';milestoneListMode='upcoming';", ctx);
  const out = ctx.milestonesView();
  assert.equal(ctx.milestoneListMode, 'completed');
  assert.match(out, /COMPLETED_VIEW/);
  assert.doesNotMatch(out, /UPCOMING_VIEW/);
  seasonComplete = false;
});

// 3. Personal special records: 박철순 22연승 + link to PLAYER ARCHIVE.
const dataStart = html.indexOf('const SPECIAL_RECORDS=');
const dataEnd = html.indexOf('\nfunction milestoneKindToggle()', dataStart);
assert.ok(dataStart > 0 && dataEnd > dataStart, 'SPECIAL_RECORDS declaration found');
const SPECIAL_RECORDS = vm.runInNewContext(`${html.slice(dataStart, dataEnd).trim()}; SPECIAL_RECORDS`);

ok('박철순 22연승 is wired to the verified 1982 dates and the player archive link', () => {
  assert.ok(Array.isArray(SPECIAL_RECORDS.personal) && SPECIAL_RECORDS.personal.length >= 1);
  assert.ok(Array.isArray(SPECIAL_RECORDS.team) && SPECIAL_RECORDS.team.length >= 2);
  const park = SPECIAL_RECORDS.personal.find(r => r.name === '박철순');
  assert.ok(park, '박철순 record exists');
  assert.equal(park.badge, 'KBO 최다');
  assert.equal(park.record, 'KBO 최다 연승');
  assert.equal(park.value, '22연승');
  assert.equal(park.when, '1982시즌');
  assert.equal(park.team, 'OB 베어스');
  assert.equal(park.startDate, '1982-04-10');
  assert.equal(park.endDate, '1982-09-18');
  assert.equal(park.period, '1982.04.10 ~ 1982.09.18');
  assert.match(park.detail, /1982\.04\.10 전주 해태전 구원승/);
  assert.match(park.detail, /1982\.09\.18 대전 롯데전 완투승/);
  assert.match(park.detail, /선발승 15·구원승 7/);
  assert.match(park.detail, /1982\.09\.22 잠실 롯데전 3-4 패/);
  assert.match(park.source, /^https:\/\//);
  for (const field of ['badge', 'record', 'name', 'value', 'period', 'detail', 'source']) assert.ok(S(park[field]), field);

  // Verified against the 1982 archive: those two games exist on those dates.
  const eventsDir = path.join(root, 'data');
  const events1982 = fs.readdirSync(eventsDir).filter(f => f.startsWith('events-1982-') && f.endsWith('.json'));
  assert.equal(events1982.length, 1);
  const games = JSON.parse(fs.readFileSync(path.join(eventsDir, events1982[0]), 'utf8')).map(w => w.body || w);
  assert.ok(games.some(g => g.date === '1982-04-10' && g.opp === '해태'), '1982-04-10 해태전 in archive');
  assert.ok(games.some(g => g.date === '1982-09-18' && g.opp === '롯데'), '1982-09-18 롯데전 in archive');
  assert.ok(games.some(g => g.date === '1982-09-22' && g.opp === '롯데' && g.score && g.score.d === 3 && g.score.v === 4), '1982-09-22 3-4 loss in archive');
});

ok('personal special record section renders and links to #/numbers?player=박철순', () => {
  setKind('personal');
  const out = ctx.specialRecordsSection('personal');
  assert.match(out, /data-special-records="personal"/);
  assert.match(out, /<h2>역대 · 최초 · 최다 개인 기록<\/h2>/);
  assert.match(out, /박철순/);
  assert.match(out, /KBO 최다/);
  assert.match(out, /KBO 최다 연승/);
  assert.match(out, /<b>22연승<\/b>/);
  assert.match(out, /1982시즌 OB 베어스/);
  assert.match(out, /1982\.04\.10 ~ 1982\.09\.18/);
  assert.match(out, /href="#\/numbers\?player=박철순"/);
  assert.match(out, /data-special-record="park-chulsoon-22-wins"/);
  assert.doesNotMatch(out, /undefined/);
  assert.doesNotMatch(out, /14경기 연속 팀 무실책/);
  // Per-card source link row is hidden in the UI (source stays in SPECIAL_RECORDS data).
  assert.doesNotMatch(out, /↗/);
  assert.doesNotMatch(out, /출처:/);
  assert.doesNotMatch(out, /href="http/);
  assert.match(out, /<span class="special-record-who" style="display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;min-width:0">/);
  // The underlying source fields remain in the data for traceability.
  const park = SPECIAL_RECORDS.personal.find(r => r.id === 'park-chulsoon-22-wins');
  assert.match(park.source, /^https:\/\//);
  assert.ok(S(park.sourceLabel));
});

ok('multi-player special card (정수빈 · 조수행) wraps both names and the dot in one tight inline-flex span', () => {
  const r = SPECIAL_RECORDS.personal.find(x => x.id === 'sp-39');
  assert.ok(r, 'sp-39 exists');
  const card = ctx.specialRecordCard(r, 'personal');
  assert.match(card, /<div class="milestone-head"><span class="special-record-who"[^>]*><a class="playerlink" style="font-size:17px" href="#\/numbers\?player=정수빈">정수빈<\/a><span aria-hidden="true" style="color:var\(--sub\)">·<\/span><a class="playerlink" style="font-size:17px" href="#\/numbers\?player=조수행">조수행<\/a><\/span><span class="tag" style="font-size:11px;font-weight:700;margin-right:0;flex-shrink:0">KBO 최초<\/span><\/div>/);
  // No bare text node / separator directly inside the flex head between the two player links.
  const head = card.slice(card.indexOf('<div class="milestone-head">'), card.indexOf('<div class="milestone-goal">'));
  assert.equal((head.match(/class="playerlink"/g) || []).length, 2);
  assert.equal(head.includes('</a> · <a'), false, 'separator is not a loose flex child');
  assert.doesNotMatch(card, /↗|출처:|href="http/);
});

// 4. Team special records: 14경기 연속 팀 무실책 + 잠실 홈경기 9경기 연속 매진.
ok('team special records contain the two verified 2026 records', () => {
  const errorless = SPECIAL_RECORDS.team.find(r => r.record === '14경기 연속 팀 무실책');
  const sellout = SPECIAL_RECORDS.team.find(r => r.record === '잠실 홈경기 9경기 연속 매진');
  assert.ok(errorless && sellout, 'both team records exist');
  assert.equal(errorless.badge, 'KBO 최초');
  assert.equal(errorless.value, '14경기');
  assert.equal(errorless.period, '2026.04.15 ~ 2026.04.30');
  assert.equal(errorless.startDate, '2026-04-15');
  assert.equal(errorless.endDate, '2026-04-30');
  assert.match(errorless.detail, /2026\.04\.15 인천 SSG전 ~ 2026\.04\.30 잠실 삼성전 8-5 승/);
  assert.match(errorless.detail, /종전 13경기 4회\(2002 삼성, 2021·2023 두산, 2024 키움\)/);
  assert.match(errorless.source, /newsis\.com/);

  assert.equal(sellout.badge, '구단 최다');
  assert.equal(sellout.value, '9경기');
  assert.equal(sellout.period, '2026.04.30');
  assert.equal(sellout.endDate, '2026-04-30');
  assert.match(sellout.detail, /2026\.04\.30 잠실 삼성전/);
  assert.match(sellout.detail, /단일시즌 최다 연속 매진/);
  assert.match(sellout.source, /yna\.co\.kr/);
});

ok('team special record section renders both cards without personal records', () => {
  const out = ctx.specialRecordsSection('team');
  assert.match(out, /data-special-records="team"/);
  assert.match(out, /<h2>OB · 두산 팀 최초 · 최다 · 연속 기록<\/h2>/);
  assert.match(out, /KBO 최초/);
  assert.match(out, /14경기 연속 팀 무실책/);
  assert.match(out, /<b>14경기<\/b>/);
  assert.match(out, /2026\.04\.15 ~ 2026\.04\.30/);
  assert.match(out, /2026\.04\.30 잠실 삼성전 8-5 승/);
  assert.match(out, /종전 13경기 4회\(2002 삼성, 2021·2023 두산, 2024 키움\)/);
  assert.match(out, /구단 최다/);
  assert.match(out, /잠실 홈경기 9경기 연속 매진/);
  assert.match(out, /<b>9경기<\/b>/);
  assert.match(out, /2026\.04\.30/);
  assert.match(out, /data-special-record="team-14-games-errorless"/);
  assert.match(out, /data-special-record="team-jamsil-9-sellouts"/);
  assert.match(out, /두산 베어스/);
  assert.doesNotMatch(out, /박철순/);
  assert.doesNotMatch(out, /href="#\/numbers/);
  assert.doesNotMatch(out, /undefined/);
  assert.doesNotMatch(out, /↗|출처:|href="http/);
  assert.ok(SPECIAL_RECORDS.team.every(r => S(r.sourceLabel)));
});

// 5. Views: completed keeps the special block; upcoming/imminent never show SPECIAL_RECORDS.
ok('upcoming/completed views wire the toggle, team-only scope, and the special block only for completed', () => {
  const upStart = html.indexOf('function milestonesUpcomingView(){');
  const upEnd = html.indexOf('\nconst CAREER_STEPS=', upStart);
  const up = html.slice(upStart, upEnd);
  assert.ok(up.includes("milestoneKind==='team'?[['season','시즌'],['career','통산']]:[['season','시즌'],['career','통산'],['bears','베어스']]"));
  assert.ok(up.includes("milestoneKind==='team'?'':`<div class=\"seg-toggle\" role=\"group\" aria-label=\"달성 기록 타자 투수\" style=\"margin-bottom:12px\">${[['hitter','타자'],['pitcher','투수']].map("));
  // 달성 예정·달성 임박 화면에는 역대·최초·최다(SPECIAL_RECORDS) 섹션이 나오면 안 된다.
  assert.equal(up.includes('specialRecordsSection('), false, 'upcoming/imminent view must not render SPECIAL_RECORDS');
  assert.equal(up.includes('data-special-records'), false, 'upcoming/imminent view has no special-records markup');

  const cpStart = html.indexOf('function milestonesCompletedView(){');
  const cpEnd = html.indexOf('\nconst RECORD_AUTHORITY=', cpStart);
  const cp = html.slice(cpStart, cpEnd);
  assert.ok(cp.includes("milestoneKind==='team'?[['season','시즌'],['career','통산']]:[['season','시즌'],['career','통산'],['bears','베어스']]"));
  assert.ok(cp.includes("milestoneKind==='team'?'':`<div class=\"seg-toggle\" role=\"group\" aria-label=\"달성 기록 타자 투수\" style=\"margin-bottom:12px\">${[['hitter','타자'],['pitcher','투수']].map("));
  assert.ok(cp.includes("milestoneKind==='team'?specialRecordsSection('team'):specialRecordsSection('personal')"));
  // The personal role chips no longer offer 팀 — that lives in the 팀 tab.
  assert.equal(up.includes("['hitter','타자'],['pitcher','투수'],['team','팀']"), false);
  assert.equal(cp.includes("['hitter','타자'],['pitcher','투수'],['team','팀']"), false);
});

ok('youngest and postseason personal views keep their existing content and add the toggle + special block', () => {
  const yStart = html.indexOf('function youngestRecordsView(){');
  const yEnd = html.indexOf('\nconst UPCOMING_EXCLUDED_PLAYERS=', yStart);
  const y = html.slice(yStart, yEnd);
  assert.ok(y.includes('${milestoneKindToggle()}${milestoneCompetitionMenu()}'));
  assert.ok(y.includes("${specialRecordsSection('personal')}"));
  assert.ok(y.includes('구단(OB·두산) 최연소'));
  assert.ok(y.includes("data-youngestscope"));
  assert.ok(y.includes("data-youngestrole"));

  const pStart = html.indexOf('function postseasonRecordsView(){');
  const pEnd = html.indexOf('\n}', pStart) + 2;
  const p = html.slice(pStart, pEnd);
  assert.ok(p.includes('${milestoneKindToggle()}${milestoneCompetitionMenu()}'));
  assert.ok(p.includes("${postRecordMode==='completed'?specialRecordsSection('personal'):''}"), 'postseason shows SPECIAL_RECORDS only on 달성 완료');
  assert.equal(p.includes("${specialRecordsSection('personal')}"), false, 'postseason must gate SPECIAL_RECORDS behind 달성 완료');
  assert.ok(p.includes('data-psmode'));
  assert.ok(p.includes('KBO 포스트시즌 기준'));

  // Team view never offers the 개인 전용 competition menu; personal keeps it.
  const vStart = html.indexOf('function milestonesView(){');
  const vEnd = html.indexOf('\nfunction milestonesUpcomingView(){', vStart);
  const v = html.slice(vStart, vEnd);
  assert.ok(v.includes("if(milestoneKind==='team')return milestonesTeamView()"));
  assert.ok(v.includes('milestoneKindToggle()+milestoneCompetitionMenu()+milestoneListTabs()'));
  assert.ok(html.includes("if(milestoneKind==='team')return milestonesTeamView()"));
  // Home near-milestone jump also lands on the right tab.
  assert.ok(html.includes("milestoneKind=target.dataset.homeNearRole==='team'?'team':'personal';"));
});

// 5b. Shared segmented toggle style (.seg-toggle) replaces plain chips for compact mode rows.
ok('segmented toggle style: shared .seg-toggle CSS and compact mode rows use it', () => {
  assert.ok(html.includes('.seg-toggle,.milestone-kind-toggle{display:inline-flex;align-items:center;gap:2px'));
  assert.ok(html.includes('.seg-toggle button,.seg-toggle .chip,.milestone-kind-toggle button{'));
  assert.ok(html.includes('.seg-toggle button.on,.seg-toggle .chip.on,.milestone-kind-toggle button.on{background:var(--card)'));
  // 달성 기록 rows: 개인|팀, 정규시즌|포스트시즌|최연소 기록, 시즌|통산|베어스, 타자|투수, 달성 예정|달성 임박|달성 완료
  setKind('personal');
  assert.ok(html.includes("function milestoneCompetitionMenu(){return `<div class=\"seg-toggle\" role=\"group\" aria-label=\"달성 기록 대회 선택\" style=\"margin-bottom:14px\">${[['regular','정규시즌'],['postseason','포스트시즌'],['youngest','최연소 기록']]"));
  assert.ok(html.includes("class=\"chip${milestoneCompetition===key?' on':''}\" data-milecompetition=\"${key}\""));
  assert.ok(html.includes("function milestoneListTabs(){return `<div class=\"seg-toggle\" role=\"group\" aria-label=\"달성 기록 목록\" style=\"margin-bottom:14px\">"));
  const scopeRow = '<div class="seg-toggle" role="group" aria-label="달성 기록 기준" style="margin-bottom:12px">';
  const roleRow = '<div class="seg-toggle" role="group" aria-label="달성 기록 타자 투수" style="margin-bottom:12px">';
  assert.equal(html.split(scopeRow).length - 1, 2, '시즌|통산|베어스(팀: 시즌|통산) rows x2');
  assert.equal(html.split(roleRow).length - 1, 2, '달성 기록 타자|투수 rows x2');
  // No chips row for the milestone scope/role rows remains.
  assert.equal(html.includes('<div class="chips" style="margin-bottom:12px">${(milestoneKind==='), false);
  assert.equal(html.includes('<div class="chips" style="margin-bottom:12px">${[[\'hitter\',\'타자\'],['), false);
  // 개인기록: 투수|타자 segmented toggle (no longer rewritten into a dropdown on mobile)
  assert.ok(html.includes('<div class="seg-toggle personal-kind-tabs" role="group" aria-label="개인기록 투수 타자 선택">'));
  assert.ok(html.includes('<div class="seg-toggle" role="group" aria-label="개인기록 기준" style="margin-bottom:14px">'));
  assert.ok(html.includes('<div class="seg-toggle" role="group" aria-label="개인기록 경기 유형" style="margin-bottom:12px">'));
  assert.ok(html.includes('<div class="seg-toggle" role="group" aria-label="개인기록 리그" style="margin-bottom:12px">'));
  // Segmented containers do not use class="chips", so recordMenuLayout leaves them as buttons.
  assert.equal(/class="seg-toggle[^"]*"[^>]*>[^<]*<button[^>]*class="chip/.test(html), true);
  assert.ok(html.includes('html=html.replace(/<div class="chips"'));
  assert.ok(html.includes("inside.includes('data-recordscope=')||inside.includes('data-milescope=')"));
  // Long/dynamic rows stay chips (10-team rows, 5-option postseason mode, metrics rows).
  assert.ok(html.includes('<div class="chips" style="margin-bottom:14px">${[{key:'));
});

// 6. PLAYER ARCHIVE reflects the same single SPECIAL_RECORDS array for 박철순.
ok('player archive reads 박철순 22연승 from the shared SPECIAL_RECORDS array', () => {
  const fnStart = html.indexOf('function playerArchiveSpecialRecords(profile){');
  const fnEnd = html.indexOf('\nfunction playerArchiveCareerMilestones(profile){', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart, 'playerArchiveSpecialRecords found');
  const ctx2 = vm.createContext({ S, esc, SPECIAL_RECORDS, jerseyMarkingName: name => name });
  vm.runInContext(html.slice(fnStart, fnEnd), ctx2);
  const rows = ctx2.playerArchiveSpecialRecords({ name: '박철순' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].record, 'KBO 최다 연승');
  assert.equal(rows[1].id, 'sp-37');
  assert.equal(rows[1].record, '구단 한 시즌 최다승');
  assert.deepEqual(Array.from(ctx2.playerArchiveSpecialRecords({ name: '김민석' })), []);
  const list = ctx2.playerArchiveSpecialHTML(rows);
  assert.match(list, /data-player-special/);
  assert.match(list, /KBO 최다/);
  assert.match(list, /KBO 최다 연승 22연승/);
  assert.match(list, /1982\.04\.10 ~ 1982\.09\.18/);
  // Wired into the PLAYER ARCHIVE page.
  assert.ok(html.includes('const special=playerArchiveSpecialRecords(profile);'));
  assert.ok(html.includes('playerArchiveSpecialHTML(special)'));
  assert.ok(html.includes("if(special.length)milestoneMeta.push(`특별 ${special.length}`);"));
  assert.ok(html.includes("if(career.length)milestoneMeta.push(`베어스 통산 ${career.length}`);"));
  assert.ok(html.includes('<h3 class="pa-subhead">베어스 통산 달성 기록<small>OB·두산 소속 누적</small></h3>'));
  assert.ok(html.includes('<h3 class="pa-subhead">역대 · 최초 · 최다 기록</h3>'));
  assert.ok(html.includes('(special.length||youngest.length||career.length||upcoming.length)'));
});

// 7. Conventions.
ok('repository conventions', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n<!DOCTYPE html>'));
  assert.ok(!html.includes('\r'));
});

console.log(`milestones personal/team + special records: ${checks} checks passed`);
