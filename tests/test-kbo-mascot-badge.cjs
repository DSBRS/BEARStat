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

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));
const lineOf = needle => { const i = html.indexOf(needle); assert.ok(i >= 0, 'line found: ' + needle); return html.slice(i, html.indexOf('\n', i) + 1); };
const cancelConst = lineOf('const CANCEL_ICONS=');
const cancelIconLine = lineOf('function cancellationIcon(');
const calendarSource = cancelConst + cancelIconLine + html.slice(html.indexOf('function calendarIconSVG('), html.indexOf("document.addEventListener('toggle',ev=>{if(ev.target.id==='calendar_legend')"));
const ctx = vm.createContext({ S, esc, isCancelled, document: { addEventListener() {} } });
vm.runInContext(calendarSource.replace(/^let calendarCategory=/m, 'var calendarCategory=').replace(/^let calendarLegendOpen=/m, 'var calendarLegendOpen='), ctx);

const SLUGS = { KIA: 'kia', 기아: 'kia', 삼성: 'samsung', 한화: 'hanwha', NC: 'nc', SSG: 'ssg', KT: 'kt', kt: 'kt', 키움: 'kiwoom', 롯데: 'lotte', LG: 'lg' };
const TEAMS = [['kia', 'KIA 타이거즈'], ['samsung', '삼성 라이온즈'], ['hanwha', '한화 이글스'], ['nc', 'NC 다이노스'], ['ssg', 'SSG 랜더스'], ['kt', 'KT 위즈'], ['kiwoom', '키움 히어로즈'], ['lotte', '롯데 자이언츠'], ['lg', 'LG 트윈스']];

// 1. Mascot mapping for current KBO clubs (short code, Korean name, full club name) -> PNG slug.
ok('kboOpponentMascot maps all 9 current KBO clubs and their aliases to PNG slugs', () => {
  const mascot = opp => { const r = vm.runInContext(`kboOpponentMascot(${JSON.stringify(opp)})`, ctx); return r && r.slug; };
  for (const [opp, slug] of Object.entries(SLUGS)) assert.equal(mascot(opp), slug, opp);
  for (const [opp, slug] of [['KIA 타이거즈', 'kia'], ['기아 타이거즈', 'kia'], ['삼성 라이온즈', 'samsung'], ['한화 이글스', 'hanwha'], ['NC 다이노스', 'nc'], ['SSG 랜더스', 'ssg'], ['KT 위즈', 'kt'], ['키움 히어로즈', 'kiwoom'], ['롯데 자이언츠', 'lotte'], ['LG 트윈스', 'lg']]) {
    assert.equal(mascot(opp), slug, opp);
  }
});

// 2. Past clubs and unknown opponents keep the existing K mark.
ok('kboOpponentMascot returns null for past clubs and unknown opponents', () => {
  for (const opp of ['해태', '빙그레', 'MBC', 'OB', 'SK', '넥센', '우리', '히어로즈', '현대', '태평양', '청보', '삼미', '쌍방울', '두산', '', null, undefined]) {
    const r = vm.runInContext(`kboOpponentMascot(${JSON.stringify(opp ?? null)})`, ctx);
    assert.equal(r, null, String(opp));
  }
});

// 3. Every mascot PNG asset exists (original + red home outline + navy away outline).
ok('team-mascots PNG assets exist for all 9 clubs (original, -home, -away)', () => {
  for (const [slug] of TEAMS) {
    for (const suffix of ['', '-home', '-away']) {
      const file = path.join(root, 'assets', 'team-mascots', `${slug}${suffix}.png`);
      assert.ok(fs.existsSync(file), file);
      assert.ok(fs.statSync(file).size > 1000, file + ' is not empty');
      const bytes = fs.readFileSync(file);
      assert.equal(bytes.slice(1, 4).toString('ascii'), 'PNG', file + ' is a PNG');
    }
  }
});

const game = (extra) => ({ type: 'kbo', date: '2027-04-04', opp: 'NC', homeAway: 'home', title: '두산 vs NC', stage: '', ...extra });

// 4. Regular-season KBO games draw the clean (outline-free) mascot with a corner H/A badge instead of the K letter.
ok('regular-season home/away games draw the clean mascot with a corner H/A badge instead of the K letter', () => {
  const home = ctx.calendarMarks([game({ opp: 'NC', homeAway: 'home' })]);
  assert.ok(home.includes('cal-mark mascot-badge club-side home'), 'home badge class with corner H badge');
  assert.ok(home.includes('<img class="mascot-img" src="./assets/team-mascots/nc.png"'), 'clean home mascot PNG (no outline)');
  assert.ok(!/-home\.png|-away\.png/.test(home), 'no outlined variant on the mascot');
  assert.ok(home.includes('data-mascot="NC 다이노스"'));
  assert.ok(home.includes('title="KBO 홈 · NC 다이노스"'));
  assert.ok(!home.includes('calendar-letter-mark'), 'no K letter for matched regular-season game');
  const away = ctx.calendarMarks([game({ opp: '키움', homeAway: 'away' })]);
  assert.ok(away.includes('cal-mark mascot-badge club-side away'), 'away badge class with corner A badge');
  assert.ok(away.includes('<img class="mascot-img" src="./assets/team-mascots/kiwoom.png"'), 'clean away mascot PNG (no outline)');
  assert.ok(!/-home\.png|-away\.png/.test(away), 'no outlined variant on the away mascot');
  assert.ok(away.includes('title="KBO 원정 · 키움 히어로즈"'));
  assert.ok(!away.includes('calendar-letter-mark'));
  const unknown = ctx.calendarMarks([game({ opp: 'LG', homeAway: '' })]);
  assert.ok(unknown.includes('mascot-badge neutral'));
  assert.ok(unknown.includes('src="./assets/team-mascots/lg.png"'), 'base PNG without badge when home/away is unknown');
  assert.ok(!unknown.includes('club-side'), 'no H/A badge when home/away is unknown');
  // Clean PNG is preferred whenever it exists; an unknown slug still falls back to the outlined PNG.
  assert.ok(vm.runInContext('kboMascotImg("kt","away")', ctx).includes('src="./assets/team-mascots/kt.png"'), 'known club always renders clean PNG');
  assert.ok(vm.runInContext('kboMascotImg("legacy","home")', ctx).includes('src="./assets/team-mascots/legacy-home.png"'), 'missing clean PNG falls back to outlined PNG');
});

// 5. Same-side doubleheader against two opponents keeps both mascots separate.
ok('two opponents on one day with the same side keep two badges', () => {
  const marks = ctx.calendarMarks([game({ opp: 'LG', homeAway: 'home' }), game({ opp: 'KIA', homeAway: 'home' })]);
  assert.ok(marks.includes('src="./assets/team-mascots/lg.png"') && marks.includes('src="./assets/team-mascots/kia.png"'), 'two clean club mascots');
  assert.equal((marks.match(/mascot-badge/g) || []).length, 2);
  assert.equal((marks.match(/club-side/g) || []).length, 2, 'each club mascot gets its own corner badge');
});

// 6. Cancellations and past-club opponents keep their existing marks; postseason and unknown futures now use bears.
ok('cancelled games and past-club opponents are unchanged; postseason and unknown futures use their bears', () => {
  const cancelled = ctx.calendarMarks([game({ status: 'cancelled', cancelReason: '우천' })]);
  assert.ok(cancelled.includes('cancellation') && !cancelled.includes('mascot-badge'), 'cancelled keeps cancellation icon');
  assert.ok(cancelled.includes('data-icon="☂"'));
  for (const [stage, symbol] of [['와일드카드', 'WC'], ['준플레이오프', '준PO'], ['플레이오프', 'PO'], ['한국시리즈', 'KS']]) {
    const post = ctx.calendarMarks([game({ stage })]);
    assert.ok(post.includes('mascot-badge postseason-mascot-badge home'), stage + ' shows the postseason bear');
    assert.ok(!post.includes('club-side'), stage + ' postseason bear gets no H/A corner badge');
    assert.ok(post.includes(`data-postseason="${symbol}"`), stage + ' keeps ' + symbol + ' marker');
    assert.ok(!post.includes('calendar-letter-mark'), stage + ' no longer shows the letter');
  }
  const futures = ctx.calendarMarks([{ type: 'futures', date: '2027-04-04', opp: '미지의팀', homeAway: 'home', stage: '' }]);
  assert.ok(futures.includes('futures-mascot-badge home') && futures.includes('src="./assets/futures-bear/futures-home.png"'), 'unknown futures opponent uses the Futures baby bear');
  assert.ok(!futures.includes('calendar-letter-mark'), 'no F letter for the futures fallback bear');
  assert.ok(!futures.includes('club-side'), 'the fallback bear is not a club mascot, so no H/A corner badge');
  const edu = ctx.calendarMarks([{ type: 'edu', date: '2027-04-04', opp: 'NC', homeAway: 'home', stage: '' }]);
  assert.ok(edu.includes('edu-mascot-badge') && edu.includes('src="./assets/edu-mascot/study-home.png"') && !edu.includes('calendar-letter-mark'), 'education league shows the studying bear instead of M');
  assert.ok(!edu.includes('club-side'), 'the studying bear keeps its outline and gets no H/A corner badge');
  for (const opp of ['해태', 'SK', '넥센', '히어로즈', '빙그레', 'MBC', 'OB', '현대', '쌍방울']) {
    const legacy = ctx.calendarMarks([game({ opp, homeAway: 'home' })]);
    assert.ok(legacy.includes('<b class="calendar-letter-mark">K</b>'), opp + ' keeps K');
    assert.ok(!legacy.includes('mascot-badge'), opp + ' shows no mascot');
  }
});

// 7. Birthday-icon days keep both the birthday ball and the mascot badge.
ok('birthday days keep the birthday icon next to the mascot badge', () => {
  const marks = ctx.calendarMarks([game({ date: '2027-04-28', opp: '한화', homeAway: 'home' }), { type: 'birthday', date: '2027-04-28', title: '선수 생일' }]);
  assert.equal((marks.match(/cal-mark /g) || []).length, 2, 'two marks in the cell');
  assert.ok(marks.includes('cal-mark birthday-ball'));
  assert.ok(marks.includes('cal-mark mascot-badge club-side home'));
  assert.ok(marks.includes('hanwha.png'));
});

// 8. Legend explains the H/A corner badges and lists the 9 clean club mascots.
ok('calendarLegendHTML includes the mascot legend with H/A badge key and all 9 clubs', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  assert.ok(legend.includes('calendar-legend-mascots'));
  assert.ok(legend.includes('<b>상대 구단 마스코트</b>'));
  assert.ok(legend.includes('홈 · H 뱃지'));
  assert.ok(legend.includes('원정 · A 뱃지'));
  for (const old of ['빨간 테두리', '네이비 테두리', '파란 테두리']) assert.ok(!legend.includes(old), 'old outline wording removed: ' + old);
  assert.ok(legend.includes('mascot-badge home club-side') && legend.includes('mascot-badge away club-side'), 'legend preview shows the real H/A badges');
  assert.ok(legend.includes('src="./assets/team-mascots/kia.png"'), 'clean legend sample PNG');
  assert.ok(!legend.includes('kia-home.png') && !legend.includes('kia-away.png'), 'legend uses no outlined mascot PNG');
  for (const [slug, label] of TEAMS) {
    assert.ok(legend.includes(`<span class="mascot-badge neutral"><img class="mascot-img" src="./assets/team-mascots/${slug}.png" alt="" aria-hidden="true" draggable="false"></span><span>${label}</span>`), label + ' legend item');
  }
  assert.equal((legend.match(/calendar-legend-mascot-item/g) || []).length, 9);
});

// 9. The mascot itself is outline-free; a small circular H/A badge sits on its top-right corner.
ok('mascot badge CSS adds a circular H/A corner badge to the clean mascot with no outline filter', () => {
  const block = html.slice(html.indexOf('<style id="bearstat-kbo-mascot-badge">'), html.indexOf('</style>', html.indexOf('<style id="bearstat-kbo-mascot-badge">')));
  assert.ok(!/border:\s*1(\.\d+)?px solid/.test(block), 'no border box on the mascot');
  const baseRule = (block.match(/\.mascot-badge\{[^}]*\}/) || [''])[0];
  assert.ok(baseRule.includes('background:none') && baseRule.includes('border:0') && baseRule.includes('border-radius:0'), 'transparent, no ring on the mascot');
  assert.ok(/\.cal-mark\.mascot-badge\{[^}]*width:18px[^}]*height:18px/.test(block), 'calendar badge size 18px');
  assert.ok(/\.calendar-legend-mascots \.mascot-badge\{[^}]*width:24px[^}]*height:24px/.test(block), 'legend badge size 24px');
  assert.ok(/\.mascot-badge\.club-side\{position:relative;--side-badge-size:9px;--side-badge-font:6px;--side-badge-off:-1\.5px\}/.test(block), 'corner badge sized for the 18px calendar mascot');
  const ring = (block.match(/\.mascot-badge\.club-side::after\{[^}]*\}/) || [''])[0];
  assert.ok(ring.includes('position:absolute;top:var(--side-badge-off);right:var(--side-badge-off)'), 'anchored to the top-right corner');
  assert.ok(ring.includes('border-radius:50%') && ring.includes('color:#fff') && ring.includes('box-shadow:0 0 0 1.2px #fff'), 'circular white-ringed badge with white text');
  assert.ok(ring.includes('width:var(--side-badge-size);height:var(--side-badge-size)') && ring.includes('font-size:var(--side-badge-font)'), 'size follows the context variables');
  assert.ok(block.includes('.mascot-badge.club-side.home::after{content:"H";background:#D32F2F}'), 'home is a red #D32F2F H circle');
  assert.ok(block.includes('.mascot-badge.club-side.away::after{content:"A";background:#142B5F}'), 'away is a navy #142B5F A circle');
  assert.ok(block.includes('@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .mascot-badge.club-side.away::after{background:#2563EB}}'), 'dark-mode away badge uses a bright blue');
  assert.ok(block.includes(':root[data-theme="dark"] .mascot-badge.club-side.away::after{background:#2563EB}') && block.includes(':root[data-theme="light"] .mascot-badge.club-side.away::after{background:#142B5F}'), 'explicit theme overrides');
  assert.ok(/\.cal-marks:has\(> \.cal-mark:nth-child\(3\)\) \.mascot-badge\.club-side\{--side-badge-size:7\.6px;--side-badge-font:5\.1px;--side-badge-off:-1\.2px\}/.test(block), '3-icon rows shrink the corner badge');
  assert.ok(block.includes('.sched-day-head .cal-marks .mascot-badge.club-side{--side-badge-size:10.5px;--side-badge-font:7px;--side-badge-off:-2px}'), 'schedule card head badge size');
  assert.ok(block.includes('.calendar-legend-mascots .mascot-badge.club-side{--side-badge-size:12.5px;--side-badge-font:8.2px;--side-badge-off:-2.4px}'), 'legend key badge size');
  assert.ok(!/filter:brightness|drop-shadow/.test(block), 'no silhouette filter');
  // White badge letter contrast for every background (WCAG >= 4.5:1).
  const lum = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrastWhite = hex => (1.05 / (lum(hex) + 0.05));
  for (const [name, hex] of [['home red', '#D32F2F'], ['away navy', '#142B5F'], ['dark away blue', '#2563EB']]) {
    assert.ok(contrastWhite(hex) >= 4.5, `${name} ${hex} white-text contrast ${contrastWhite(hex).toFixed(2)} should be >= 4.5`);
  }
});

// 10. Outlined PNGs keep a thin silhouette rim: ~7-8 source px on the 160px canvas (under 1 CSS px at 18px display).
ok('home/away outline PNGs are 160x160 with a thin 7-8px source rim', () => {
  const zlib = require('node:zlib');
  const decode = (file) => {
    const buf = fs.readFileSync(file);
    assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', file + ' is a PNG');
    const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
    assert.equal(buf[24], 8, file + ' 8-bit'); assert.equal(buf[25], 6, file + ' RGBA'); assert.equal(buf[28], 0, file + ' non-interlaced');
    const idat = []; let off = 8;
    while (off < buf.length) {
      const len = buf.readUInt32BE(off); const type = buf.slice(off + 4, off + 8).toString('ascii');
      if (type === 'IDAT') idat.push(buf.slice(off + 8, off + 8 + len));
      off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.concat(idat)); const bpp = 4; const stride = width * bpp; const out = Buffer.alloc(height * stride);
    for (let y = 0; y < height; y++) {
      const ft = raw[y * (stride + 1)]; const src = raw.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? out[y * stride + x - bpp] : 0; const b = y > 0 ? out[(y - 1) * stride + x] : 0; const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
        let v = src[x];
        if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
        else if (ft === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c); }
        out[y * stride + x] = v & 255;
      }
    }
    return { width, height, data: out };
  };
  const PAD = 16;
  for (const [slug] of TEAMS) {
    const base = decode(path.join(root, 'assets', 'team-mascots', `${slug}.png`));
    assert.equal(base.width, 128, slug + ' base is 128px');
    for (const suffix of ['-home', '-away']) {
      const img = decode(path.join(root, 'assets', 'team-mascots', `${slug}${suffix}.png`));
      assert.equal(img.width, 160, slug + suffix + ' width'); assert.equal(img.height, 160, slug + suffix + ' height');
      const ext = [];
      for (let y = PAD + 6; y < PAD + base.height - 5; y += 3) {
        let bMin = -1, bMax = -1, oMin = -1, oMax = -1;
        for (let x = 0; x < img.width; x++) {
          const bx = x - PAD;
          if (bx >= 0 && bx < base.width && base.data[((y - PAD) * base.width + bx) * 4 + 3] > 8) { if (bMin < 0) bMin = x; bMax = x; }
          if (img.data[(y * img.width + x) * 4 + 3] > 128) { if (oMin < 0) oMin = x; oMax = x; }
        }
        if (bMin < 0) continue;
        assert.ok(oMin <= bMin && oMax >= bMax, slug + suffix + ' outline surrounds the mascot');
        ext.push(bMin - oMin, oMax - bMax);
      }
      ext.sort((p, q) => p - q);
      const median = ext[Math.floor(ext.length / 2)];
      assert.ok(median >= 5 && median <= 9.5, `${slug}${suffix} rim median ${median}px should be 7-8px (was 13px)`);
    }
  }
});

console.log(`kbo mascot badge: ${checks} checks passed`);
