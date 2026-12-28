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

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

ok('schedule view toggle has exactly two icon buttons (3-bar list and calendar) with no middle 2-bar icon', () => {
  const toggle = functionSource('schedViewToggleHTML');
  assert.ok(toggle.includes('data-schedview="${key}"'), 'buttons carry data-schedview');
  assert.ok(toggle.includes("item('cal','달력')") && toggle.includes("item('list','일정 카드 목록')"), 'calendar then list');
  assert.ok(toggle.indexOf("item('cal','달력')") < toggle.indexOf("item('list','일정 카드 목록')"), 'calendar button sits on the left of the list button');
  assert.ok(toggle.includes('aria-pressed="${schedView===key?\'true\':\'false\'}"'), 'aria-pressed reflects the active view');
  assert.ok(toggle.includes('role="group" aria-label="일정 보기 방식"'));
  const icons = /const SCHED_VIEW_ICONS=\{([\s\S]*?)\n\};/.exec(html);
  assert.ok(icons, 'icon table present');
  assert.equal((icons[1].match(/<svg\b/g) || []).length, 2, 'exactly two SVG icons');
  assert.equal((icons[1].match(/<rect x="3\.4"/g) || []).length, 3, 'list icon draws three rounded bars');
  assert.ok(!icons[1].includes('<rect x="3.4" y="10.15" width="17.2" height="8"'), 'no two-bar variant');
  assert.ok(html.includes('data-schedview="list"') === false, 'buttons are rendered from the table, not hard-coded');
});

ok('default view is the existing calendar and the choice persists in localStorage', () => {
  assert.ok(html.includes("let schedView='cal';"), 'calendar is the default');
  assert.ok(html.includes("localStorage.getItem('bearstat_sched_view')"), 'reads the saved view');
  assert.ok(functionSource('rememberSchedView').includes("localStorage.setItem('bearstat_sched_view',view)"));
  assert.ok(functionSource('calendar').includes("if(typeof schedView==='string'&&schedView==='list')return `<div class=\"card sched-list-card\">${calhead}${schedListHTML(y,m)}</div>`;"));
  assert.ok(functionSource('calendar').includes('<div class="grid">'), 'calendar grid stays intact');
  const clickStart = html.indexOf("const t=ev.target.closest('[data-careerpitchdetail]");
const clickEnd = html.indexOf("document.addEventListener('change'", clickStart);
assert.ok(clickStart > 0 && clickEnd > clickStart, 'main click handler found');
const click = html.slice(clickStart, clickEnd);
  assert.ok(click.includes("[data-schedview]"), 'click selector includes the toggle');
  assert.ok(click.includes("else if(t.dataset.schedview!==undefined){if(['list','cal'].includes(t.dataset.schedview)&&schedView!==t.dataset.schedview){schedView=t.dataset.schedview;openIds.clear();schedListResetTop=true;rememberSchedView(schedView);keep()}}"), 'click handler switches the view');
});

ok('toggle sits in the calendar header row without touching the month navigation', () => {
  assert.ok(html.includes('<div class="calendar-header-row">${calendarLegendHTML()}${schedViewToggleHTML()}</div>\n  ${calendar()}'), 'row wraps the legend and toggle above the calendar card');
  const css = /<style id="bearstat-schedule-view-toggle">([\s\S]*?)<\/style>/.exec(html);
  assert.ok(css, 'style block present');
  assert.ok(css[1].includes('.calendar-header-row{position:relative;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin:24px 0 10px}'));
  assert.ok(css[1].includes('.sched-view-toggle button.on{background:var(--card);color:var(--ink)'));
  assert.ok(css[1].includes('.sched-view-toggle button.on svg *{fill:currentColor;stroke:none}'), 'active icon is solid');
  assert.ok(css[1].includes('.sched-view-toggle button svg *{fill:none;stroke:currentColor;'), 'inactive icon is outline');
  // 목록 모드: 달 전체를 끝까지 펼치고(내부 스크롤 없음), 연·월 머리(.calhead)는 상단에 고정한다.
  assert.ok(css[1].includes('.sched-list-scroll{display:flex;flex-direction:column;gap:10px;padding:2px 1px 4px}'), 'list flows full length');
  assert.ok(!/\.sched-list-scroll\{[^}]*max-height/.test(css[1]), 'list has no inner max-height');
  assert.ok(!/\.sched-list-scroll\{[^}]*overflow-y/.test(css[1]), 'list has no inner scroll');
  assert.ok(css[1].includes('.sched-list-card{padding-top:0}'));
  assert.ok(css[1].includes('.sched-list-card .calhead{position:-webkit-sticky;position:sticky;top:env(safe-area-inset-top,0px);z-index:9;margin:0 -16px 8px;padding:14px 16px 10px;background:var(--card);border-bottom:1px solid var(--line);'), 'month header sticks below the safe area with an opaque card background');
  assert.ok(css[1].includes('@media(min-width:1024px){.sched-list-card .calhead{border-radius:14px 14px 0 0}.desktop-home-grid:has(.sched-list-card){grid-template-columns:minmax(0,1fr)}}'), 'desktop list spans full width without a duplicate day column');
  assert.ok(css[1].includes('.cal-mark.special-mark{'), '스페셜 매치 달력 마크 스타일이 있다');
  assert.ok(css[1].includes('.calendar-header-row:has(.calendar-legend[open]){display:block}'), 'opened legend keeps full width');
  // The month navigation markup is unchanged.
  assert.ok(functionSource('calendar').includes('<button class="ib" data-m="-1">‹</button>') && functionSource('calendar').includes('<select id="calendar_jump_month"'));
});

ok('list mode omits the bottom selected-day panel; calendar mode keeps it', () => {
  const src = functionSource('home');
  assert.ok(src.includes("${schedView==='list'?'':`<h2>${sd.getMonth()+1}월 ${sd.getDate()}일 ("), '선택한 날짜 패널은 목록 모드에서만 빠진다');
  assert.ok(src.includes("<div class=\"empty\">일정이 없습니다.</div>'}</div>`}"), '달력 모드의 선택일 카드는 그대로');
});

ok('list mode month changes return to the top of the list card (sticky header stays in view)', () => {
  const route = functionSource('route2');
  assert.ok(html.includes('let schedListResetTop=false,schedListMonthReset=false;'), 'month reset flag exists');
  assert.ok(route.includes("const listReset=schedView==='list'&&schedListResetTop&&schedListMonthReset;schedListMonthReset=false;"), 'list month reset is detected before the flag clears');
  assert.ok(route.includes("if(listReset){const card=document.querySelector('.sched-list-card');if(card){const safe=parseFloat(getComputedStyle(document.documentElement).paddingTop)||0;window.scrollTo({left:x,top:Math.max(0,card.getBoundingClientRect().top+window.scrollY-safe),behavior:'instant'})}}"), 'list month change scrolls to the list card top below the safe area');
  const keep = html.slice(html.indexOf('const keep=()=>{'), html.indexOf('const keep=()=>{') + 700);
  assert.ok(keep.includes("listReset=schedView==='list'&&schedListResetTop&&schedListMonthReset;") && keep.includes('if(!listReset)scrollTo(0,y)'), 'keep does not undo the list reset scroll; calendar mode keeps its scroll');
});

// Shared context for the card list renderers.
const events = [
  { id: 'kbo-20260401', type: 'kbo', date: '2026-04-01', time: '18:30', title: '두산 vs 삼성', opp: '삼성', venue: '대구', homeAway: 'away', score: null, status: 'final' },
  { id: 'fut-20260401', type: 'futures', date: '2026-04-01', time: '13:00', title: '퓨처스리그', opp: '고양', venue: '이천(두산)', homeAway: 'home' },
  { id: 'birth-20260404', type: 'birthday', date: '2026-04-04', time: '', title: '김선수 생일' }
];
let filter = 'all';
const ctx = vm.createContext({
  S, esc, pad, TODAY: new Date('2026-04-02T00:00:00'), TS: '2026-04-02', sel: '2026-04-02',
  calendarCategory: 'all', CALENDAR_FILTERS: [['all', '전체'], ['kbo', 'KBO'], ['birthday', '선수 생일']],
  calendarCategoryMatch: e => true,
  calendarEventsOnDate: ds => events.filter(e => e.date === ds),
  calendarMarks: list => `<span class="cal-marks">${list.map(e => `<i class="cal-mark" data-type="${e.type}"></i>`).join('')}</span>`,
  evRow: e => `<div class="ev" data-id="${e.id}">${esc(e.title)}</div>`
});
vm.runInContext([
  functionSource('schedListGroupsForMonth'), functionSource('schedListDayHTML'), functionSource('schedListHTML')
].join('\n'), ctx);

ok('card list groups the same month data by date, in chronological order', () => {
  const groups = vm.runInContext('schedListGroupsForMonth(2026,3)', ctx);
  assert.deepEqual(Array.from(groups, g => g.ds), ['2026-04-01', '2026-04-04']);
  assert.deepEqual(Array.from(groups[0].events, e => e.id), ['fut-20260401', 'kbo-20260401'], 'sorted by time inside a day');
  assert.equal(groups[1].events.length, 1);
});

ok('each date group shows date + weekday header, marks and the shared event rows', () => {
  const out = ctx.schedListHTML(2026, 3);
  assert.ok(out.includes('<div class="sched-list-scroll">'));
  assert.ok(out.includes('4월 1일 <span class="sched-day-week">(수)</span>'));
  assert.ok(out.includes('4월 4일 <span class="sched-day-week">(토)</span>'));
  assert.ok(out.includes('<span class="sched-day-today">오늘</span>') === false, 'today badge only on today with events');
  assert.ok(!out.includes('class="sched-day today"'), 'today without events gets no highlighted card');
  assert.ok(!out.includes('data-schedday="2026-04-02"'), 'no empty card is inserted for today without events');
  assert.ok(out.includes('<span class="sched-day-count">2개</span>') && out.includes('<span class="sched-day-count">1개</span>'));
  assert.ok(out.includes('<span class="cal-marks">'), 'day marks from the calendar (mascots / birthday / ticket …)');
  assert.ok(out.includes('<div class="ev" data-id="fut-20260401">') && out.includes('<div class="ev" data-id="kbo-20260401">'), 'reuses evRow');
  assert.ok(out.includes('data-schedday="2026-04-01"'));
  assert.ok(!out.includes('data-schedday="2026-04-03"'), 'days without events are skipped');
  // Sunday weekday color follows the calendar.
  const sunday = ctx.schedListDayHTML({ ds: '2026-04-05', day: 5, date: new Date(2026, 3, 5), events: [events[2]] });
  assert.ok(sunday.includes('class="sched-day-week sun">(일)</span>'));
});

ok('today card gets the highlight border and 오늘 badge only when today already has events', () => {
  const todayCtx = vm.createContext({
    S, esc, pad, TODAY: new Date('2026-04-01T00:00:00'), TS: '2026-04-01',
    calendarCategory: 'all', CALENDAR_FILTERS: [['all', '전체'], ['kbo', 'KBO'], ['birthday', '선수 생일']],
    calendarCategoryMatch: e => true,
    calendarEventsOnDate: ds => events.filter(e => e.date === ds),
    calendarMarks: list => `<span class="cal-marks">${list.map(e => `<i class="cal-mark" data-type="${e.type}"></i>`).join('')}</span>`,
    evRow: e => `<div class="ev" data-id="${e.id}">${esc(e.title)}</div>`
  });
  vm.runInContext([
    functionSource('schedListGroupsForMonth'), functionSource('schedListDayHTML'), functionSource('schedListHTML')
  ].join('\n'), todayCtx);
  const out = todayCtx.schedListHTML(2026, 3);
  assert.ok(out.includes('<section class="sched-day today" data-schedday="2026-04-01">'), 'today with events is highlighted');
  assert.ok(out.includes('<span class="sched-day-date">4월 1일 <span class="sched-day-week">(수)</span></span><span class="sched-day-today">오늘</span>'), '오늘 badge sits next to the date header');
  assert.equal((out.match(/class="sched-day-today"/g) || []).length, 1, 'only the today card gets the badge');
  assert.ok(!out.includes('<section class="sched-day today" data-schedday="2026-04-04">'), 'other days stay normal');
  const css = /<style id="bearstat-schedule-view-toggle">([\s\S]*?)<\/style>/.exec(html);
  assert.ok(css && css[1].includes('.sched-day.today{box-shadow:inset 0 0 0 1.5px var(--navy)}'), 'today card uses the 1.5px accent border');
  assert.ok(css[1].includes('.sched-day-today{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;background:var(--navy);color:var(--bg);'), '오늘 pill uses theme tokens for light and dark contrast');
});

ok('an empty month shows the minimal empty-state message', () => {
  const out = ctx.schedListHTML(2026, 4);
  assert.ok(out.includes('<div class="sched-list-empty"><b>5월에는 등록된 일정이 없어요.</b>다른 달을 선택해 보세요.</div>'));
  assert.ok(!out.includes('sched-day-head'));
});

ok('the active calendar filter is carried into the card list with a note', () => {
  const filtered = vm.createContext({
    S, esc, pad, TODAY: new Date('2026-04-02T00:00:00'), TS: '2026-04-02',
    calendarCategory: 'birthday', CALENDAR_FILTERS: [['all', '전체'], ['kbo', 'KBO'], ['birthday', '선수 생일']],
    calendarEventsOnDate: ds => events.filter(e => e.date === ds && e.type === 'birthday'),
    calendarMarks: list => `<span class="cal-marks">${list.map(e => `<i class="cal-mark" data-type="${e.type}"></i>`).join('')}</span>`,
    evRow: e => `<div class="ev" data-id="${e.id}">${esc(e.title)}</div>`
  });
  vm.runInContext([
    functionSource('schedListGroupsForMonth'), functionSource('schedListDayHTML'), functionSource('schedListHTML')
  ].join('\n'), filtered);
  const out = filtered.schedListHTML(2026, 3);
  assert.ok(out.includes('<div class="sched-list-status"><span class="tag">선수 생일</span>일정만 보고 있어요</div>'));
  assert.ok(!out.includes('data-id="kbo-20260401"'), 'other categories stay out of the list');
  assert.ok(out.includes('data-schedday="2026-04-04"'));
  assert.ok(filtered.schedListHTML(2026, 4).includes('<div class="sched-list-empty"><b>5월에는 등록된 일정이 없어요.</b>다른 분류를 골라 보세요.</div>'), 'empty month under a filter suggests another filter');
});

ok('switching months or views resets only the card list scroll, and expanding a card keeps it', () => {
  const route = functionSource('route2');
  assert.ok(route.includes("'.recscroll','.sched-list-scroll'"), 'route2 preserves the list scroll position');
  assert.ok(route.includes("if(schedListResetTop){schedListResetTop=false;document.querySelectorAll('.sched-list-scroll').forEach(el=>{el.scrollTop=0})}"), 'list returns to top on month/view change');
  const clickStart = html.indexOf("const t=ev.target.closest('[data-careerpitchdetail]");
const clickEnd = html.indexOf("document.addEventListener('change'", clickStart);
assert.ok(clickStart > 0 && clickEnd > clickStart, 'main click handler found');
const click = html.slice(clickStart, clickEnd);
  assert.ok(click.includes("else view=new Date(view.getFullYear(),view.getMonth()+m,1);schedListResetTop=true;schedListMonthReset=true;keep()}"), 'month arrows reset the list scroll');
  assert.ok(html.includes('view=new Date(y,m-1,1);sel=ymd(view);ev.target.blur();schedListResetTop=true;schedListMonthReset=true;route2();'), 'year/month selects reset the list scroll');
  assert.ok(!click.includes('schedListResetTop=true;openIds'), 'expanding a card does not reset the scroll');
  assert.ok(!click.includes('schedListMonthReset=true;rememberSchedView'), 'view toggle keeps the page position');
});

console.log(`schedule view toggle: ${checks} checks passed`);
