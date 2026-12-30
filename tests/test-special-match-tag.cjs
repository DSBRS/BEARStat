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

function functionSource(name) {
  const lines = html.split('\n');
  const start = lines.findIndex(line => line.startsWith('function ' + name + '('));
  assert.ok(start >= 0, 'function found: ' + name);
  if (lines[start].endsWith('}')) return lines[start];
  const close = lines.findIndex((line, i) => i > start && line === '}');
  assert.ok(close > start, 'function close found: ' + name);
  return lines.slice(start, close + 1).join('\n');
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// --- 0. TYPES: special:'스페셜 매치' ---------------------------------------------------

ok('TYPES에 special: 스페셜 매치가 있다', () => {
  const m = /const TYPES=\{[^\n]*\};/.exec(html);
  assert.ok(m, 'TYPES found');
  assert.ok(m[0].includes("special:'스페셜 매치'"));
  assert.ok(m[0].includes("club:'구단 행사'"), '기존 구단 행사 라벨도 유지');
});

// --- 1. CLUB_EVENTS: 12/4 전야제, 12/5 본경기, 12/6 제너레이션 매치 -> special ----------

const clubSource = html.slice(html.indexOf('const CLUB_EVENTS=['), html.indexOf('const NATIONAL_TEAM_GAMES='));
const club = vm.runInNewContext(clubSource.replace(/^const CLUB_EVENTS=/, '').trim().replace(/;$/, ''));
const specialIds = ['club-hanildream-20261204-42', 'club-hanildream-20261205-43', 'club-generationmatch-20261206-45'];

ok('한일 드림 플레이어즈 게임 전야제·본경기, 더 제너레이션 매치가 special 타입이다', () => {
  const expected = {
    'club-hanildream-20261204-42': ['2026-12-04', '18:30', '2026 한일 드림 플레이어즈 게임 전야제'],
    'club-hanildream-20261205-43': ['2026-12-05', '14:00', '2026 한일 드림 플레이어즈 게임 본경기'],
    'club-generationmatch-20261206-45': ['2026-12-06', '18:30', '2026 더 제너레이션 매치']
  };
  for (const id of specialIds) {
    const e = club.find(x => x.id === id);
    assert.ok(e, id + ' in CLUB_EVENTS');
    assert.equal(e.type, 'special', id + ' type');
    assert.equal(e.notificationCategory, 'special', id + ' notificationCategory');
    assert.deepEqual([e.date, e.time, e.title], expected[id], id + ' date/time/title');
    assert.equal(e.place, '서울 고척스카이돔', id + ' place');
  }
});

ok('구단 행사(club)로 남은 CLUB_EVENTS는 곰들의 모임뿐이다', () => {
  const clubTyped = club.filter(e => e.type === 'club' && e.date >= '2026-01-01');
  assert.deepEqual(Array.from(clubTyped, e => e.id), ['club-bearsmeeting-20261128-38']);
});

// --- 2. 달력 마크: special-mark, 구단 행사·기타 점 없음 ----------------------------------

const markSource = html.slice(html.indexOf('function ticketMarkSVG('), html.indexOf('let calendarCategory='));
const markCtx = vm.createContext({
  S: x => (x == null ? '' : String(x)),
  esc: x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  isCancelled: () => false,
  calendarIconSVG: sym => `<svg data-icon="${sym}"></svg>`
});
vm.runInContext(markSource, markCtx);

ok('12/4·12/5·12/6 달력 칸에는 스페셜 매치 ✦ 마크 하나가 그려지고, 구단 행사·기타 점은 없다', () => {
  for (const date of ['2026-12-04', '2026-12-05', '2026-12-06']) {
    const marks = markCtx.calendarMarks(club.filter(e => e.date === date), true);
    assert.ok(marks.includes('cal-mark special-mark'), date + ' special mark');
    assert.ok(marks.includes('data-icon="✦"'), date + ' sparkle icon');
    assert.ok(marks.includes('title="스페셜 매치"') && marks.includes('aria-label="스페셜 매치"'), date + ' label');
    assert.equal((marks.match(/special-mark/g) || []).length, 1, date + ' one mark per day');
    assert.ok(!marks.includes('club-mark'), date + ' no 구단 행사 mark');
    assert.ok(!marks.includes('cal-mark circle'), date + ' no 기타 일정 dot');
  }
});

// --- 3. 일정 카드(목록·상세): 스페셜 매치 배지와 접히는 상세 ------------------------------

const rowSource = html.slice(html.indexOf('function showUpcomingScheduleTime('), html.indexOf('function calendarIconSVG('));
const openIds = new Set();
const rowCtx = vm.createContext({
  S: x => (x == null ? '' : String(x)),
  esc: x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  isCancelled: () => false,
  hasScore: () => false,
  isLiveGame: () => false,
  isOpeningDayGame: () => false,
  openingDayBadgeHTML: () => '',
  rescheduleNoticeHTML: () => '',
  result: () => 'W',
  RL: { W: '승', L: '패', D: '무' },
  gameTitleWithHeader: e => e.title,
  starterDisplayName: x => (x == null ? '' : String(x)),
  nationalScoreHTML: () => '',
  gamePlayerLinkHTML: () => '',
  openIds,
  TS: '2026-12-28',
  TODAY: new Date('2026-12-28T00:00:00'),
  TYPES: { ticket: '티켓 예매', club: '구단 행사', special: '스페셜 매치' },
  document: { addEventListener() {}, querySelector() { return null; } },
  CLUB_MATCH_RECORDS: {}
});
vm.runInContext(rowSource, rowCtx);

ok('일정 카드: 타입 배지가 스페셜 매치로 보이고, 안내문은 눌러서 펼친다', () => {
  const e = club.find(x => x.id === 'club-hanildream-20261204-42');
  const collapsed = rowCtx.evRow(e);
  assert.ok(collapsed.includes('<span class="tag">스페셜 매치</span>'), '스페셜 매치 배지');
  assert.ok(!collapsed.includes('구단 행사'), '구단 행사 배지가 아니다');
  assert.ok(collapsed.includes('data-x="club-hanildream-20261204-42"') && collapsed.includes('aria-expanded="false"'));
  assert.ok(collapsed.includes('상세 보기 ▾'));
  assert.ok(!collapsed.includes('고척 골든벨'), '접힌 카드에는 긴 안내문이 나오지 않는다');
  openIds.add(e.id);
  const opened = rowCtx.evRow(e);
  assert.ok(opened.includes('aria-expanded="true"') && opened.includes('고척 골든벨'), '펼치면 상세 안내가 보인다');
  openIds.clear();
});

// --- 4. 분류 필터·범례·검색 -----------------------------------------------------------

const filterSource = html.slice(html.indexOf('const CALENDAR_FILTERS='), html.indexOf('function calendarEventsOnDate('));
const filterCtx = vm.createContext({ calendarCategory: 'all' });
vm.runInContext(filterSource, filterCtx);

ok('CALENDAR_FILTERS에 [special, 스페셜 매치]가 있고, 기타 분류에서는 special이 빠진다', () => {
  const filters = vm.runInContext('CALENDAR_FILTERS', filterCtx);
  assert.ok(filters.some(([key, label]) => key === 'special' && label === '스페셜 매치'));
  assert.equal(filterCtx.calendarCategoryMatch({ type: 'special', notificationCategory: 'special' }, 'special'), true);
  assert.equal(filterCtx.calendarCategoryMatch({ type: 'club' }, 'special'), false);
  assert.equal(filterCtx.calendarCategoryMatch({ type: 'special', notificationCategory: 'special' }, 'other'), false);
  assert.equal(filterCtx.calendarCategoryMatch({ type: 'club' }, 'other'), true);
  assert.equal(filterCtx.calendarCategoryMatch({ type: 'special' }, 'all'), true);
});

ok('범례에 스페셜 매치 필터 버튼이 있다', () => {
  assert.ok(html.includes("${filterButton('special',calendarLegendIcon('✦'),'스페셜 매치')}"));
});

ok('일정 검색 분류에도 스페셜 매치가 있다', () => {
  assert.ok(html.includes("['special','스페셜 매치']"));
  const fn = functionSource('scheduleSearchCategoryKey');
  const ctx = vm.createContext({ S: x => (x == null ? '' : String(x)) });
  vm.runInContext(fn, ctx);
  assert.equal(ctx.scheduleSearchCategoryKey({ type: 'special' }), 'special');
  assert.equal(ctx.scheduleSearchCategoryKey({ type: 'club' }), 'club');
  assert.equal(ctx.scheduleSearchCategoryKey({ type: 'etc' }), 'etc');
});

// --- 5. 발행 피드 data/notification-events.json · data/schedules.json ----------------

const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
const archive = JSON.parse(fs.readFileSync(path.join(root, 'data', 'schedules.json'), 'utf8'));

ok('notification-events.json: 12/4·12/5·12/6 일정이 special 타입·스페셜 매치 알림으로 들어 있다', () => {
  for (const id of specialIds) {
    const e = feed.events.find(x => x.id === id);
    assert.ok(e, id + ' in feed');
    assert.equal(e.type, 'special', id + ' feed type');
    assert.equal(e.notificationCategory, 'special', id + ' feed category');
    assert.equal(e.desc, club.find(x => x.id === id).desc, id + ' feed desc matches index.html');
  }
  const clubFeed = feed.events.filter(e => e.type === 'club');
  assert.deepEqual(clubFeed.map(e => e.id), ['club-bearsmeeting-20261128-38']);
});

ok('schedules.json: 스페셜 매치가 남아 있으면 special 타입이고, 구단 행사(club)로 남은 일정이 없다', () => {
  // schedules.json은 오늘 기준 앞뒤 일정만 내보내므로(12-06은 지난 일정) 남아 있을 때만 타입을 확인한다.
  for (const id of specialIds) {
    const e = archive.events.find(x => x.id === id);
    if (!e) continue;
    assert.equal(e.type, 'special');
    assert.equal(e.notificationCategory, 'special');
  }
  const clubArchive = archive.events.filter(x => x.type === 'club');
  assert.equal(clubArchive.length, 0, 'schedules.json에 구단 행사로 남은 일정이 없다');
});

// --- 6. 푸시 분류: 사이트와 워커가 같은 special 키를 안다 -------------------------------

ok('사이트 PUSH_CATEGORY_GROUPS와 워커 NOTIFICATION_KEYS·LABELS에 special이 있다', () => {
  assert.ok(html.includes("['special','스페셜 매치 알림','스페셜 매치 시작 전']"));
  const worker = fs.readFileSync(path.join(root, 'bearstat-cloudflare-worker.js'), 'utf8');
  const keys = /const NOTIFICATION_KEYS=\[([^\]]*)\]/.exec(worker)[1];
  assert.ok(keys.includes("'special'"));
  assert.ok(worker.includes("special:'스페셜 매치'"));
});

ok('관리자 종류 선택에도 스페셜 매치·스프링캠프가 있다', () => {
  assert.ok(html.includes("['kbo','futures','national','club','special','camp','fan','broadcast','radio','ticket','edu','etc']"));
});

console.log(`스페셜 매치 태그 적용: ${checks} checks passed`);
