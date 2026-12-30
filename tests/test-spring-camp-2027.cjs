// 2027 스프링캠프(호주 시드니 1차, 2027-01-25 ~ 2027-02-15) 달력 일정과 달력 칸 스캠 곰돌이 배지 검증.
// 공식 포스터(DOOSAN BEARS 2027 SPRING CAMP FULL SQUAD SCHEDULE): Blacktown International Sportspark,
// 오전 09:00–13:00 · 야간 18:00–21:00(현지 시간 AEDT), 휴식일(OFF) 5일, 마지막 날(2/15) 오전 훈련 후 출국(DEPART).
const fs = require('node:fs');
const vm = require('node:vm');
const zlib = require('node:zlib');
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
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// --- 1. CLUB_EVENTS: 22 camp days ------------------------------------------------------
const clubSource = html.slice(html.indexOf('const CLUB_EVENTS=['), html.indexOf('const NATIONAL_TEAM_GAMES='));
const club = vm.runInNewContext(clubSource.replace(/^const CLUB_EVENTS=/, '').trim().replace(/;$/, ''));
// 2차 미야자키 구춘대회 games (campStage:'miyazaki') are verified in test-miyazaki-guchun-2027.cjs.
const camp = club.filter(e => e.type === 'camp' && e.campStage !== 'miyazaki');

ok('CLUB_EVENTS has exactly 22 camp events, one per day 2027-01-25..2027-02-15', () => {
  assert.equal(camp.length, 22, 'camp event count');
  const dates = [];
  for (let d = new Date(Date.UTC(2027, 0, 25)); d <= new Date(Date.UTC(2027, 1, 15)); d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }
  assert.equal(dates.length, 22);
  assert.deepEqual(Array.from(camp, e => e.date), dates, 'camp dates in order');
  assert.deepEqual(Array.from(camp, e => e.id), dates.map((ds, i) => `club-springcamp-${ds.replaceAll('-', '')}-${46 + i}`), 'ids follow the club event sequence');
  for (const e of camp) {
    assert.equal(e.notificationCategory, 'camp', e.id + ' notificationCategory');
    assert.equal(e.time, undefined, e.id + ' has no single session time');
    assert.equal(e.place, 'Blacktown International Sportspark (호주 시드니)', e.id + ' place');
    assert.equal(e.venue, 'Blacktown International Sportspark (호주 시드니)', e.id + ' venue');
  }
});

ok('camp day kinds: 16 training days, 5 OFF days, 2/15 depart (last day)', () => {
  const off = Array.from(camp, e => e.campDay === 'off' ? e.date : null).filter(Boolean);
  assert.deepEqual(off, ['2027-01-28', '2027-02-01', '2027-02-05', '2027-02-09', '2027-02-13'], 'OFF dates');
  const depart = camp.filter(e => e.campDay === 'depart');
  assert.deepEqual(Array.from(depart, e => e.date), ['2027-02-15'], 'depart date');
  assert.equal(camp.filter(e => e.campDay === 'train').length, 16, 'training day count');
});

ok('titles number each day and mark OFF / DEPART days', () => {
  camp.forEach((e, i) => {
    const n = i + 1;
    assert.ok(e.title.startsWith('2027 스프링캠프 (호주 시드니 1차) ' + n + '일차'), e.id + ' title: ' + e.title);
    if (e.campDay === 'off') assert.ok(e.title.includes('휴식일 (OFF)'), e.id + ' OFF title');
    if (e.campDay === 'depart') assert.ok(e.title.includes('출국 (DEPART)'), e.id + ' depart title');
    if (e.campDay === 'train') assert.ok(!e.title.includes('OFF') && !e.title.includes('DEPART'), e.id + ' plain title');
  });
});

ok('descriptions label local time (AEDT) and sessions; OFF has no session and 2/15 trains in the morning then departs', () => {
  for (const e of camp) {
    assert.ok(e.desc.includes('현지 시간(AEDT)'), e.id + ' local time label');
    assert.ok(e.desc.includes('시간·날짜는 구단 사정에 따라 변경될 수 있음'), e.id + ' change notice');
    if (e.campDay === 'train') {
      assert.ok(e.desc.includes('훈련일'), e.id + ' training label');
      assert.ok(e.desc.includes('오전 09:00–13:00 · 야간 18:00–21:00'), e.id + ' session times');
    } else if (e.campDay === 'off') {
      assert.ok(e.desc.includes('휴식일 (OFF) · 훈련 없음'), e.id + ' OFF desc');
      assert.ok(!e.desc.includes('09:00'), e.id + ' OFF has no session time');
    } else {
      assert.ok(e.desc.includes('오전 09:00–13:00 훈련 후 출국 (DEPART)'), e.id + ' depart desc');
    }
  }
});

// --- 2. Calendar cell badge: camp bear PNG --------------------------------------------
const lineOf = needle => { const i = html.indexOf(needle); assert.ok(i >= 0, 'line found: ' + needle); return html.slice(i, html.indexOf('\n', i) + 1); };
const cancelConst = lineOf('const CANCEL_ICONS=');
const cancelIconLine = lineOf('function cancellationIcon(');
const calendarSource = cancelConst + cancelIconLine + html.slice(html.indexOf('function calendarIconSVG('), html.indexOf("document.addEventListener('toggle',ev=>{if(ev.target.id==='calendar_legend')"));
const ctx = vm.createContext({ S, esc, isCancelled, document: { addEventListener() {} } });
vm.runInContext(calendarSource.replace(/^let calendarCategory=/m, 'var calendarCategory=').replace(/^let calendarLegendOpen=/m, 'var calendarLegendOpen='), ctx);

ok('training day cell: camp bear PNG badge with 훈련일 label, no generic dot/mark', () => {
  const marks = ctx.calendarMarks(camp.filter(e => e.date === '2027-01-25'), true);
  assert.ok(marks.includes('class="cal-mark camp-mark"'), 'camp-mark class');
  assert.ok(marks.includes('data-camp="train"'), 'train state');
  assert.ok(marks.includes('src="./assets/calendar-bears/camp.png"'), 'camp.png used');
  assert.ok(marks.includes('alt="" aria-hidden="true" draggable="false"'), 'decorative img attrs');
  assert.ok(marks.includes('title="스프링캠프 훈련일"') && marks.includes('aria-label="스프링캠프 훈련일"'), 'label');
  assert.ok(!marks.includes('cal-mark circle'), 'no 기타 일정 dot');
  assert.ok(!marks.includes('club-mark'), 'no 구단 행사 mark');
  assert.equal((marks.match(/camp-mark/g) || []).length, 1, 'one camp mark per day');
});

ok('OFF day cell: same bear badge with off state; depart day with depart state', () => {
  const off = ctx.calendarMarks(camp.filter(e => e.date === '2027-01-28'), true);
  assert.ok(off.includes('data-camp="off"') && off.includes('title="스프링캠프 휴식일 (OFF)"'), 'OFF mark');
  assert.ok(off.includes('src="./assets/calendar-bears/camp.png"'), 'OFF uses camp.png');
  const depart = ctx.calendarMarks(camp.filter(e => e.date === '2027-02-15'), true);
  assert.ok(depart.includes('data-camp="depart"') && depart.includes('title="스프링캠프 출국 (DEPART)"'), 'depart mark');
});

ok('camp badge CSS matches the 18px bear badge and dims OFF days', () => {
  assert.ok(html.includes('.cal-mark.camp-mark{width:18px;height:18px;display:inline-grid;place-items:center;overflow:visible;font-size:0}'), 'camp badge 18px');
  assert.ok(html.includes('.cal-mark.camp-mark .mascot-img{display:block;width:100%;height:100%;object-fit:contain;max-width:none;pointer-events:none;user-select:none;-webkit-user-drag:none}'), 'camp img contain');
  assert.ok(html.includes('.cal-mark.camp-mark[data-camp="off"]{opacity:.45}'), 'OFF dimmed');
  assert.ok(html.includes('.cal-marks:has(> .cal-mark:nth-child(3)) .cal-mark.camp-mark{width:15px;height:15px;}'), '3-icon row shrinks camp badge');
  assert.ok(html.includes('.sched-day-head .cal-marks .cal-mark.camp-mark{width:20px;height:20px}'), 'schedule list header 20px');
});

// --- 3. Legend, filter, search, list card --------------------------------------------
ok('CALENDAR legend and filters include 스프링캠프 with the camp bear', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  const at = legend.indexOf('data-calfilter="camp"');
  assert.ok(at > 0, 'camp filter button present');
  const button = legend.slice(at, legend.indexOf('</button>', at));
  assert.ok(button.includes('./assets/calendar-bears/camp.png'), 'legend camp bear src');
  assert.ok(button.includes('mascot-badge neutral calendar-bear-legend-badge'), 'same legend badge wrapper');
  assert.ok(button.includes('<span>스프링캠프</span>'), 'legend label');
  const filters = vm.runInContext('CALENDAR_FILTERS', ctx);
  assert.ok(filters.some(([key, label]) => key === 'camp' && label === '스프링캠프'), 'CALENDAR_FILTERS camp');
  assert.equal(ctx.calendarCategoryMatch({ type: 'camp', notificationCategory: 'camp' }, 'camp'), true);
  assert.equal(ctx.calendarCategoryMatch({ type: 'camp', notificationCategory: 'camp' }, 'other'), false);
  assert.equal(ctx.calendarCategoryMatch({ type: 'club' }, 'other'), true);
});

ok('TYPES has camp:스프링캠프 and schedule search knows the camp category', () => {
  assert.ok(/const TYPES=\{[^\n]*camp:'스프링캠프'/.test(html), 'TYPES.camp');
  assert.ok(html.includes("['camp','스프링캠프']"), 'search category');
  const fnSource = html.slice(html.indexOf('function scheduleSearchCategoryKey('), html.indexOf('const scheduleSearchNormalize='));
  const sctx = vm.createContext({ S });
  vm.runInContext(fnSource, sctx);
  assert.equal(sctx.scheduleSearchCategoryKey({ type: 'camp' }), 'camp');
});

ok('list card: 스프링캠프 tag, no invented start time, description collapses into 상세 보기', () => {
  const rowSource = html.slice(html.indexOf('function showUpcomingScheduleTime('), html.indexOf('function calendarIconSVG('));
  const openIds = new Set();
  const rowCtx = vm.createContext({
    S, esc, isCancelled, hasScore: () => false, isLiveGame: () => false, isOpeningDayGame: () => false,
    openingDayBadgeHTML: () => '', rescheduleNoticeHTML: () => '', result: () => 'W', RL: { W: '승', L: '패', D: '무' },
    gameTitleWithHeader: e => e.title, starterDisplayName: x => S(x), nationalScoreHTML: () => '', gamePlayerLinkHTML: () => '',
    openIds, TS: '2026-12-30', TODAY: new Date('2026-12-30T00:00:00'),
    TYPES: { camp: '스프링캠프' }, document: { addEventListener() {}, querySelector() { return null; } }, CLUB_MATCH_RECORDS: {}
  });
  vm.runInContext(rowSource, rowCtx);
  const e = camp.find(x => x.id === 'club-springcamp-20270125-46');
  const collapsed = rowCtx.evRow(e);
  assert.ok(collapsed.includes('<span class="tag">스프링캠프</span>'), 'camp tag');
  assert.ok(!collapsed.includes('event-start-time') && !collapsed.includes('--:--'), 'no fake time chip');
  assert.ok(collapsed.includes('상세 보기 ▾') && !collapsed.includes('오전 09:00'), 'collapsed hides sessions');
  openIds.add(e.id);
  const opened = rowCtx.evRow(e);
  assert.ok(opened.includes('aria-expanded="true"') && opened.includes('오전 09:00–13:00 · 야간 18:00–21:00'), 'expanded shows sessions');
  assert.ok(opened.includes('Blacktown International Sportspark (호주 시드니)'), 'venue shown');
  openIds.clear();
});

// --- 4. Push feed: Sydney camp has no start time, so it never becomes a push reminder --
ok('notification-events.json carries no Sydney camp reminders (only the timed Miyazaki games)', () => {
  const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
  assert.deepEqual(feed.events.filter(e => e.type === 'camp').map(e => e.date), ['2027-02-20', '2027-02-24', '2027-02-26']);
  assert.ok(!feed.events.some(e => String(e.id).startsWith('club-springcamp-')), 'no Sydney camp push events');
});

// --- 5. Asset: camp.png is a 192x192 RGBA bear with only the outer white removed -----
function decodePng(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', 'PNG signature');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.equal(buf[24], 8, '8-bit'); assert.equal(buf[25], 6, 'RGBA');
  const chunks = [];
  for (let p = 8; p < buf.length;) {
    const len = buf.readUInt32BE(p), type = buf.slice(p + 4, p + 8).toString('ascii');
    if (type === 'IDAT') chunks.push(buf.slice(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const bpp = 4, stride = w * bpp, out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.slice(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0, b = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      if (filter === 1) line[x] = (line[x] + a) & 255;
      else if (filter === 2) line[x] = (line[x] + b) & 255;
      else if (filter === 3) line[x] = (line[x] + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        line[x] = (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    line.copy(out, y * stride); prev = line;
  }
  return { w, h, data: out };
}

ok('assets/calendar-bears/camp.png is 192x192 RGBA with a clear outer background and intact interior whites', () => {
  const png = decodePng(path.join(root, 'assets', 'calendar-bears', 'camp.png'));
  assert.equal(png.w, 192); assert.equal(png.h, 192);
  const at = (x, y) => { const i = (y * 192 + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]]; };
  for (const [x, y] of [[0, 0], [191, 0], [0, 191], [191, 191], [96, 0], [0, 96]]) assert.equal(at(x, y)[3], 0, `outer corner/edge ${x},${y} transparent`);
  let transparent = 0, opaque = 0, semi = 0, whiteOpaque = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const [r, g, b, a] = [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]];
    if (a === 0) transparent++;
    else if (a === 255) { opaque++; if (r >= 235 && g >= 235 && b >= 235) whiteOpaque++; }
    else semi++;
  }
  assert.ok(transparent > 192 * 192 * 0.45, 'outer background removed: transparent ' + transparent);
  assert.ok(opaque > 192 * 192 * 0.25, 'bear kept opaque: ' + opaque);
  assert.ok(semi > 100 && semi < opaque, 'anti-aliased rim present: ' + semi);
  assert.ok(whiteOpaque > 400, 'enclosed whites (face, clouds, sails, plane) stay opaque: ' + whiteOpaque);
  // Content sits inside margins like the other 192px calendar bears (bbox ~10..182).
  let minX = 192, maxX = -1, minY = 192, maxY = -1;
  for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) if (at(x, y)[3] > 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  assert.ok(minX >= 8 && minX <= 12 && maxX >= 179 && maxX <= 184, `horizontal margins ${minX}..${maxX}`);
  assert.ok(minY >= 8 && maxY <= 184, `vertical margins ${minY}..${maxY}`);
  assert.ok(maxX - minX >= 160, 'content fills the canvas like other calendar bears');
});

console.log(`2027 스프링캠프 달력·스캠 곰돌이: ${checks} checks passed`);
