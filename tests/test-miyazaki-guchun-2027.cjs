// 2027 미야자키 구춘대회(球春みやざきベースボールゲームズ) 3경기와 2차 미야자키 곰돌이 달력 배지 검증.
// 공식 발표(2026-12-18, NPB·미야자키시 관광 사이트): 전 경기 무료 입장.
//   2/20(토) 13:00 埼玉西武 - 斗山  난고 스타디움(南郷スタジアム)
//   2/24(수) 13:00 福岡ソフトバンク - 斗山  아이비 스타디움(アイ・ホーム アイビースタジアム)
//   2/26(금) 13:00 千葉ロッテ - 斗山  코알라의 마치 스타디움(都城運動公園)
// 구단이 2차 미야자키 캠프 훈련·출국 일정은 아직 발표하지 않아 확정된 3경기만 등록한다.
const fs = require('node:fs');
const vm = require('node:vm');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// --- 1. CLUB_EVENTS: three confirmed Miyazaki games only ---------------------------------
const clubSource = html.slice(html.indexOf('const CLUB_EVENTS=['), html.indexOf('const NATIONAL_TEAM_GAMES='));
const club = vm.runInNewContext(clubSource.replace(/^const CLUB_EVENTS=/, '').trim().replace(/;$/, ''));
const miyazaki = club.filter(e => e.type === 'camp' && e.campStage === 'miyazaki');
const sydney = club.filter(e => e.type === 'camp' && e.campStage !== 'miyazaki');
const expected = [
  { date: '2027-02-20', id: 'club-miyazaki-20270220-68', opp: '사이타마 세이부 라이온즈', venue: '난고 스타디움 (南郷スタジアム)' },
  { date: '2027-02-24', id: 'club-miyazaki-20270224-69', opp: '후쿠오카 소프트뱅크 호크스', venue: '아이비 스타디움 (アイ・ホーム アイビースタジアム)' },
  { date: '2027-02-26', id: 'club-miyazaki-20270226-70', opp: '치바 롯데 마린즈', venue: '코알라의 마치 스타디움 (都城運動公園)' }
];

ok('CLUB_EVENTS has exactly 3 Miyazaki games on 2/20, 2/24, 2/26 at 13:00', () => {
  assert.equal(miyazaki.length, 3, 'Miyazaki game count');
  assert.deepEqual(Array.from(miyazaki, e => e.date), expected.map(x => x.date), 'dates');
  assert.deepEqual(Array.from(miyazaki, e => e.id), expected.map(x => x.id), 'ids follow the club event sequence');
  miyazaki.forEach((e, i) => {
    const x = expected[i];
    assert.equal(e.type, 'camp', e.id + ' type');
    assert.equal(e.notificationCategory, 'camp', e.id + ' notificationCategory');
    assert.equal(e.campDay, 'game', e.id + ' campDay');
    assert.equal(e.homeAway, 'away', e.id + ' away game');
    assert.equal(e.time, '13:00', e.id + ' first pitch');
    assert.equal(e.opp, x.opp, e.id + ' opponent');
    assert.equal(e.place, x.venue, e.id + ' place');
    assert.equal(e.venue, x.venue, e.id + ' venue');
    assert.ok(e.title.startsWith('2027 미야자키 구춘대회 vs ' + x.opp), e.id + ' title: ' + e.title);
    assert.ok(e.desc.includes('球春みやざきベースボールゲームズ'), e.id + ' official name');
    assert.ok(e.desc.includes('13:00 경기 시작'), e.id + ' start time in detail');
    assert.ok(e.desc.includes('전 경기 무료 입장'), e.id + ' free admission');
    assert.ok(e.desc.includes('원정'), e.id + ' away');
    assert.ok(e.desc.includes('구단 미발표'), e.id + ' no invented camp schedule');
  });
});

ok('no unconfirmed Miyazaki camp/off days were invented and the Sydney camp is untouched', () => {
  assert.equal(sydney.length, 22, 'Sydney camp days stay 22');
  assert.equal(club.filter(e => e.date >= '2027-02-16' && e.date <= '2027-03-19').length, 3, 'only the 3 confirmed games before opening day');
  assert.ok(sydney.every(e => e.campDay !== 'game'), 'Sydney days keep train/off/depart');
});

// --- 2. Calendar cell badge: Miyazaki bear PNG -------------------------------------------
const lineOf = needle => { const i = html.indexOf(needle); assert.ok(i >= 0, 'line found: ' + needle); return html.slice(i, html.indexOf('\n', i) + 1); };
const cancelConst = lineOf('const CANCEL_ICONS=');
const cancelIconLine = lineOf('function cancellationIcon(');
const calendarSource = cancelConst + cancelIconLine + html.slice(html.indexOf('function calendarIconSVG('), html.indexOf("document.addEventListener('toggle',ev=>{if(ev.target.id==='calendar_legend')"));
const ctx = vm.createContext({ S, esc, isCancelled, document: { addEventListener() {} } });
vm.runInContext(calendarSource.replace(/^let calendarCategory=/m, 'var calendarCategory=').replace(/^let calendarLegendOpen=/m, 'var calendarLegendOpen='), ctx);

ok('each Miyazaki game day shows the Miyazaki bear badge with a game label instead of the Sydney camp bear', () => {
  for (const e of miyazaki) {
    const marks = ctx.calendarMarks([e], true);
    assert.ok(marks.includes('class="cal-mark camp-mark miyazaki-mark"'), e.date + ' miyazaki-mark class');
    assert.ok(marks.includes('data-camp="game"'), e.date + ' game state');
    assert.ok(marks.includes('src="./assets/calendar-bears/miyazaki.png"'), e.date + ' miyazaki.png used');
    assert.ok(marks.includes('alt="" aria-hidden="true" draggable="false"'), e.date + ' decorative img attrs');
    assert.ok(marks.includes('title="미야자키 구춘대회 경기"') && marks.includes('aria-label="미야자키 구춘대회 경기"'), e.date + ' label');
    assert.ok(!marks.includes('calendar-bears/camp.png'), e.date + ' Sydney bear not used');
    assert.ok(!marks.includes('cal-mark circle'), e.date + ' no 기타 일정 dot');
    assert.equal((marks.match(/cal-mark camp-mark/g) || []).length, 1, e.date + ' one camp mark');
  }
});

ok('Sydney camp days keep the camp.png badge and never get the Miyazaki badge', () => {
  const marks = ctx.calendarMarks(sydney.filter(e => e.date === '2027-01-25'), true);
  assert.ok(marks.includes('src="./assets/calendar-bears/camp.png"'));
  assert.ok(!marks.includes('miyazaki-mark') && !marks.includes('miyazaki.png'));
});

ok('camp badge CSS still fits the 18px bear badge and dims only OFF days', () => {
  assert.ok(html.includes('.cal-mark.camp-mark{width:18px;height:18px;display:inline-grid;place-items:center;overflow:visible;font-size:0}'), 'camp badge 18px');
  assert.ok(html.includes('.cal-mark.camp-mark[data-camp="off"]{opacity:.45}'), 'OFF dimmed (game days stay full opacity)');
  assert.ok(html.includes('.cal-marks:has(> .cal-mark:nth-child(3)) .cal-mark.camp-mark{width:15px;height:15px;}'), '3-icon row shrinks the badge');
});

// --- 3. Legend, filter, list card ---------------------------------------------------------
ok('CALENDAR legend and filters include 2차 미야자키 구춘대회 with the Miyazaki bear', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  const at = legend.indexOf('data-calfilter="miyazaki"');
  assert.ok(at > 0, 'miyazaki filter button present');
  assert.ok(legend.indexOf('data-calfilter="camp"') < at, 'miyazaki button follows 스프링캠프 in the top grid');
  const button = legend.slice(at, legend.indexOf('</button>', at));
  assert.ok(button.includes('./assets/calendar-bears/miyazaki.png'), 'legend miyazaki bear src');
  assert.ok(button.includes('mascot-badge neutral calendar-bear-legend-badge'), 'same legend badge wrapper');
  assert.ok(button.includes('<span>2차 미야자키 구춘대회</span>'), 'legend label');
  const filters = vm.runInContext('CALENDAR_FILTERS', ctx);
  assert.ok(filters.some(([key, label]) => key === 'miyazaki' && label === '2차 미야자키 구춘대회'), 'CALENDAR_FILTERS miyazaki');
  assert.equal(ctx.calendarCategoryMatch({ type: 'camp', notificationCategory: 'camp', campStage: 'miyazaki' }, 'miyazaki'), true);
  assert.equal(ctx.calendarCategoryMatch({ type: 'camp', notificationCategory: 'camp', campDay: 'train' }, 'miyazaki'), false);
  assert.equal(ctx.calendarCategoryMatch({ type: 'camp', notificationCategory: 'camp', campStage: 'miyazaki' }, 'camp'), true);
  assert.equal(ctx.calendarCategoryMatch({ type: 'camp', notificationCategory: 'camp', campStage: 'miyazaki' }, 'other'), false);
});

ok('list card: 스프링캠프 tag, 13:00 time chip, detail collapses until 상세 보기', () => {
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
  const e = miyazaki[0];
  const collapsed = rowCtx.evRow(e);
  assert.ok(collapsed.includes('<span class="tag">스프링캠프</span>'), 'camp tag');
  assert.ok(collapsed.includes('<div class="event-start-time">13:00</div>'), '13:00 start time chip');
  assert.ok(collapsed.includes('2027 미야자키 구춘대회 vs 사이타마 세이부 라이온즈'), 'title');
  assert.ok(collapsed.includes('상세 보기 ▾') && !collapsed.includes('전 경기 무료 입장'), 'collapsed hides detail');
  openIds.add(e.id);
  const opened = rowCtx.evRow(e);
  assert.ok(opened.includes('aria-expanded="true"'), 'expanded state');
  assert.ok(opened.includes('전 경기 무료 입장') && opened.includes('球春みやざきベースボールゲームズ'), 'expanded shows free admission and competition name');
  assert.ok(opened.includes('난고 스타디움 (南郷スタジアム)'), 'venue shown');
  openIds.clear();
});

// --- 4. Push feed: timed Miyazaki games are exported, untimed Sydney days are not --------
ok('notification-events.json exports only the three timed Miyazaki games as camp entries', () => {
  const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
  const campFeed = feed.events.filter(e => e.type === 'camp');
  assert.deepEqual(campFeed.map(e => [e.date, e.time, e.id]), expected.map(x => [x.date, '13:00', x.id]));
  assert.ok(campFeed.every(e => e.notificationCategory === 'camp' && e.title.includes('미야자키 구춘대회')), 'camp feed entries');
  assert.ok(!feed.events.some(e => String(e.id).startsWith('club-springcamp-')), 'Sydney camp days stay out of push feed');
});

// --- 5. Asset: miyazaki.png is a 192x192 RGBA bear with only the outer white removed -----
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

ok('assets/calendar-bears/miyazaki.png is 192x192 RGBA: outer background (incl. the sky gap) transparent, interior whites kept', () => {
  const png = decodePng(path.join(root, 'assets', 'calendar-bears', 'miyazaki.png'));
  assert.equal(png.w, 192); assert.equal(png.h, 192);
  const at = (x, y) => { const i = (y * 192 + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]]; };
  for (const [x, y] of [[0, 0], [191, 0], [0, 191], [191, 191], [96, 0], [0, 96]]) assert.equal(at(x, y)[3], 0, `outer corner/edge ${x},${y} transparent`);
  // The palm tree closed off one sky gap (between bear cheek and trunk); it is background too.
  assert.equal(at(122, 108)[3] < 40, true, 'enclosed sky gap is transparent');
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
  assert.ok(whiteOpaque > 200, 'enclosed whites stay opaque: ' + whiteOpaque);
  // Cap logo and the white flower next to the mango stay solid.
  assert.ok(at(86, 68)[3] >= 250 && Math.min(...at(86, 68).slice(0, 3)) >= 235, 'bear cap logo stays opaque white');
  assert.ok(at(60, 128)[3] >= 250 && Math.min(...at(60, 128).slice(0, 3)) >= 225, 'white flower stays opaque');
  // Content sits inside margins like camp.png (bbox ~10..182 wide).
  let minX = 192, maxX = -1, minY = 192, maxY = -1;
  for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) if (at(x, y)[3] > 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  assert.ok(minX >= 8 && minX <= 12 && maxX >= 179 && maxX <= 184, `horizontal margins ${minX}..${maxX}`);
  assert.ok(minY >= 8 && maxY <= 184, `vertical margins ${minY}..${maxY}`);
  assert.ok(maxX - minX >= 160, 'content fills the canvas like other calendar bears');
});

console.log(`2027 미야자키 구춘대회 달력·미야자키 곰돌이: ${checks} checks passed`);
