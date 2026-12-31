const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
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

// 11 Futures clubs and the opponent strings that appear in futures data / schedules.
const SLUGS = {
  'KIA': 'kia', '기아': 'kia', 'KIA 타이거즈': 'kia',
  '삼성': 'samsung', '삼성 라이온즈': 'samsung',
  '한화': 'hanwha', '한화 이글스': 'hanwha',
  'NC': 'nc', 'NC 다이노스': 'nc', 'NC 다이노스 C팀': 'nc', '엔씨': 'nc',
  'SSG': 'ssg', 'SSG 랜더스': 'ssg',
  'KT': 'kt', 'KT 위즈': 'kt',
  '고양': 'kiwoom', '고양 히어로즈': 'kiwoom', '키움': 'kiwoom', '키움 히어로즈': 'kiwoom',
  '롯데': 'lotte', '롯데 자이언츠': 'lotte',
  'LG': 'lg', 'LG 트윈스': 'lg',
  '울산': 'ulsan', '울산 웨일즈': 'ulsan',
  '상무': 'sangmu', '상무 피닉스': 'sangmu',
};
const TEAMS = [
  ['kia', 'KIA 타이거즈'], ['samsung', '삼성 라이온즈'], ['hanwha', '한화 이글스'], ['nc', 'NC 다이노스'],
  ['ssg', 'SSG 랜더스'], ['kt', 'KT 위즈'], ['kiwoom', '고양 히어로즈'], ['lotte', '롯데 자이언츠'],
  ['lg', 'LG 트윈스'], ['ulsan', '울산 웨일즈'], ['sangmu', '상무 피닉스'],
];

// 1. Futures opponent mapping: 11 clubs + all known aliases.
ok('futuresOpponentMascot maps all 11 Futures clubs and their opponent aliases', () => {
  const mascot = opp => { const r = vm.runInContext(`futuresOpponentMascot(${JSON.stringify(opp)})`, ctx); return r && r.slug; };
  for (const [opp, slug] of Object.entries(SLUGS)) assert.equal(mascot(opp), slug, opp);
  for (const opp of ['두산', 'OB', '해태', 'SK', '넥센', '히어로즈', '빙그레', '현대', '', null, undefined]) {
    const r = vm.runInContext(`futuresOpponentMascot(${JSON.stringify(opp ?? null)})`, ctx);
    assert.equal(r, null, String(opp));
  }
  const label = opp => vm.runInContext(`futuresOpponentMascot(${JSON.stringify(opp)}).label`, ctx);
  assert.equal(label('고양'), '고양 히어로즈');
  assert.equal(label('울산 웨일즈'), '울산 웨일즈');
  assert.equal(label('상무'), '상무 피닉스');
});

// 2. Every Futures mascot PNG exists (base + red home outline + navy away outline) with clean frame.
ok('futures mascot PNG assets exist for all 11 clubs (original, -home, -away)', () => {
  for (const [slug] of TEAMS) {
    for (const suffix of ['', '-home', '-away']) {
      const file = path.join(root, 'assets', 'team-mascots', 'futures', `${slug}${suffix}.png`);
      assert.ok(fs.existsSync(file), file);
      assert.ok(fs.statSync(file).size > 5000, file + ' is not empty');
      const bytes = fs.readFileSync(file);
      assert.equal(bytes.slice(1, 4).toString('ascii'), 'PNG', file + ' is a PNG');
      const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
      assert.equal(width, suffix ? 160 : 128, file + ' width');
      assert.equal(height, suffix ? 160 : 128, file + ' height');
    }
  }
});

// 3. Decode PNG and verify: transparent corners, character not cut off, thin 7-8px silhouette rim.
ok('futures base PNGs are transparent and outlined PNGs keep a thin 7-8px silhouette rim', () => {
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
    const baseFile = path.join(root, 'assets', 'team-mascots', 'futures', `${slug}.png`);
    const base = decode(baseFile);
    assert.equal(base.data[3], 0, slug + ' top-left transparent');
    assert.equal(base.data[(base.width - 1) * 4 + 3], 0, slug + ' top-right transparent');
    assert.equal(base.data[((base.height - 1) * base.width) * 4 + 3], 0, slug + ' bottom-left transparent');
    let minX = base.width, maxX = -1, minY = base.height, maxY = -1;
    for (let y = 0; y < base.height; y++) for (let x = 0; x < base.width; x++) {
      if (base.data[(y * base.width + x) * 4 + 3] > 8) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
    assert.ok(minX >= 4 && maxX <= 123 && minY >= 4 && maxY <= 123, `${slug} fits inside the 128 canvas (${minX}-${maxX}, ${minY}-${maxY})`);
    assert.ok(Math.max(maxX - minX + 1, maxY - minY + 1) >= 100, `${slug} is not cropped too small (${maxX - minX + 1}x${maxY - minY + 1})`);
    for (const suffix of ['-home', '-away']) {
      const img = decode(path.join(root, 'assets', 'team-mascots', 'futures', `${slug}${suffix}.png`));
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
      assert.ok(median >= 5 && median <= 9.5, `${slug}${suffix} rim median ${median}px should be 7-8px`);
    }
  }
});

const fgame = (extra) => ({ type: 'futures', date: '2026-05-16', opp: 'NC', homeAway: 'home', stage: '', ...extra });

// 4. Futures games draw the clean baby mascot with a corner H/A badge instead of the F letter.
ok('futures home/away games draw the clean baby mascot with a corner H/A badge instead of the F letter', () => {
  const home = ctx.calendarMarks([fgame({ opp: 'NC', homeAway: 'home' })]);
  assert.ok(home.includes('cal-mark mascot-badge club-side home'), 'home badge class with corner H badge');
  assert.ok(home.includes('data-mascot-league="futures"'), 'futures league marker');
  assert.ok(home.includes('<img class="mascot-img" src="./assets/team-mascots/futures/nc.png"'), 'clean home baby PNG (no outline)');
  assert.ok(!/-home\.png|-away\.png/.test(home), 'no outlined variant on the baby mascot');
  assert.ok(home.includes('data-mascot="NC 다이노스"'));
  assert.ok(home.includes('title="퓨처스리그 홈 · NC 다이노스"'));
  assert.ok(!home.includes('calendar-letter-mark'), 'no F letter for matched futures game');

  const away = ctx.calendarMarks([fgame({ opp: '고양', homeAway: 'away' })]);
  assert.ok(away.includes('cal-mark mascot-badge club-side away'), 'away badge class with corner A badge');
  assert.ok(away.includes('src="./assets/team-mascots/futures/kiwoom.png"'), 'clean away baby PNG (no outline)');
  assert.ok(away.includes('title="퓨처스리그 원정 · 고양 히어로즈"'));

  const neutral = ctx.calendarMarks([fgame({ opp: '울산 웨일즈', homeAway: '' })]);
  assert.ok(neutral.includes('mascot-badge neutral'));
  assert.ok(neutral.includes('src="./assets/team-mascots/futures/ulsan.png"'), 'base PNG without badge when home/away is unknown');
  assert.ok(!neutral.includes('club-side'), 'no H/A badge when home/away is unknown');
  assert.ok(neutral.includes('title="퓨처스리그 경기 · 울산 웨일즈"'));

  for (const [opp, slug, label] of [['상무', 'sangmu', '상무 피닉스'], ['상무 피닉스', 'sangmu', '상무 피닉스'], ['KT', 'kt', 'KT 위즈'], ['LG', 'lg', 'LG 트윈스'], ['NC 다이노스 C팀', 'nc', 'NC 다이노스']]) {
    const m = ctx.calendarMarks([fgame({ opp, homeAway: 'home' })]);
    assert.ok(m.includes(`src="./assets/team-mascots/futures/${slug}.png"`), opp + ' clean baby PNG');
    assert.ok(m.includes('club-side home'), opp + ' corner H badge');
    assert.ok(m.includes(`data-mascot="${label}"`), opp + ' label');
  }
  // Known club slugs always render the clean PNG; an unknown slug falls back to the outlined PNG.
  assert.ok(vm.runInContext('futuresMascotImg("kt","home")', ctx).includes('src="./assets/team-mascots/futures/kt.png"'), 'known futures club renders clean PNG');
  assert.ok(vm.runInContext('futuresMascotImg("legacy","away")', ctx).includes('src="./assets/team-mascots/futures/legacy-away.png"'), 'missing clean PNG falls back to outlined PNG');
});

// 5. Unknown futures fall back to the baseball baby bear; cancelled futures and other event types keep their marks.
ok('unknown futures use the baby bear fallback; cancelled, edu, postseason and KBO mascots keep their behavior', () => {
  const unknown = ctx.calendarMarks([fgame({ opp: '미지의팀' })]);
  assert.ok(unknown.includes('cal-mark mascot-badge futures-mascot-badge home'), 'unknown futures opponent uses the Futures baby bear fallback');
  assert.ok(unknown.includes('src="./assets/futures-bear/futures-home.png"'), 'fallback uses the baseball baby bear');
  assert.ok(unknown.includes('data-mascot="퓨처스리그 아기곰"') && unknown.includes('title="퓨처스리그 홈 · 아기곰"'));
  assert.ok(!unknown.includes('calendar-letter-mark'), 'no F letter for the futures fallback bear');
  assert.ok(!unknown.includes('club-side'), 'the fallback bear is not a club mascot, so no H/A corner badge');
  const cancelled = ctx.calendarMarks([fgame({ opp: 'NC', status: 'cancelled', cancelReason: '우천' })]);
  assert.ok(cancelled.includes('cancellation') && !cancelled.includes('mascot-badge'), 'cancelled keeps cancellation icon');
  assert.ok(cancelled.includes('data-icon="☂"'));
  const edu = ctx.calendarMarks([{ type: 'edu', date: '2026-05-16', opp: 'NC', homeAway: 'home', stage: '' }]);
  assert.ok(edu.includes('edu-mascot-badge') && edu.includes('src="./assets/edu-mascot/study-home.png"') && !edu.includes('calendar-letter-mark'), 'edu shows the studying bear instead of M');
  const kbo = ctx.calendarMarks([{ type: 'kbo', date: '2026-05-16', opp: 'NC', homeAway: 'home', stage: '' }]);
  assert.ok(kbo.includes('src="./assets/team-mascots/nc.png"') && kbo.includes('data-mascot-league="kbo"'), 'KBO still uses the clean 1군 mascot');
  for (const [stage, symbol] of [['와일드카드', 'WC'], ['준플레이오프', '준PO'], ['플레이오프', 'PO'], ['한국시리즈', 'KS']]) {
    const post = ctx.calendarMarks([{ type: 'kbo', date: '2026-05-16', opp: 'NC', homeAway: 'home', stage }]);
    assert.ok(post.includes('mascot-badge postseason-mascot-badge home') && post.includes(`data-postseason="${symbol}"`), stage + ' shows the postseason bear ' + symbol);
    assert.ok(!post.includes('calendar-letter-mark'), stage + ' letter replaced by the bear');
  }
  const national = ctx.calendarMarks([{ type: 'national', date: '2026-05-16' }, fgame({ opp: 'LG', homeAway: 'home' })]);
  assert.ok(national.includes('cal-mark national-flag') && national.includes('futures/lg.png'), 'national flag and futures mascot coexist');
});

// 6. Two futures games on one day keep two separate baby mascots; 3 marks keep spacing classes.
ok('two futures opponents on one day keep two separate baby badges and birthday icon coexists', () => {
  const marks = ctx.calendarMarks([fgame({ opp: '울산', homeAway: 'home' }), fgame({ opp: '상무', homeAway: 'home' })]);
  assert.ok(marks.includes('futures/ulsan.png') && marks.includes('futures/sangmu.png'));
  assert.equal((marks.match(/data-mascot-league="futures"/g) || []).length, 2);
  assert.equal((marks.match(/club-side home/g) || []).length, 2, 'both baby mascots keep their own corner H badge');
  const three = ctx.calendarMarks([{ type: 'kbo', date: '2026-05-16', opp: 'LG', homeAway: 'home', stage: '' }, fgame({ opp: 'NC', homeAway: 'home' }), { type: 'birthday', date: '2026-05-16' }]);
  assert.equal((three.match(/class="cal-mark /g) || []).length, 3, 'three marks in the cell');
  assert.ok(three.includes('mascot-badge club-side home') && three.includes('futures/nc.png') && three.includes('cal-mark birthday-ball'));
});

// 7. Legend lists the 11 Futures baby mascots without changing the 9 KBO legend items.
ok('calendarLegendHTML adds the Futures baby mascot list with all 11 clubs', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  assert.ok(legend.includes('calendar-legend-futures'));
  assert.ok(legend.includes('<b>퓨처스리그 아기 마스코트</b>'));
  assert.equal((legend.match(/calendar-legend-futures-item/g) || []).length, 11);
  for (const [slug, label] of TEAMS) {
    assert.ok(legend.includes(`<span class="mascot-badge neutral"><img class="mascot-img" src="./assets/team-mascots/futures/${slug}.png" alt="" aria-hidden="true" draggable="false"></span><span>${label}</span>`), label + ' futures legend item');
  }
  assert.equal((legend.match(/calendar-legend-mascot-item/g) || []).length, 9, 'KBO legend items unchanged');
});

// 8. Compact marker spacing: 1px gap and no horizontal margins so 2-3 icons sit snugly in the centre.
ok('calendar marks use tight 1px spacing with no side margins and shrink 3-icon rows', () => {
  const block = html.slice(html.indexOf('<style id="calendar-marker-compact-fix">'), html.indexOf('</style>', html.indexOf('<style id="calendar-marker-compact-fix">')));
  assert.ok(/\.cal-marks\{[^}]*gap:1px!important/.test(block), 'gap is 1px');
  assert.ok(/max-width:calc\(100% - 2px\)!important/.test(block), 'marks may use the cell width minus 2px');
  assert.ok(!/gap:4px/.test(block), 'old 4px gap removed');
  assert.ok(/\.cal-mark\{[^}]*margin-left:0!important[^}]*margin-right:0!important/.test(block), 'no side margins on marks');
  assert.ok(block.includes('.cal-marks:has(> .cal-mark:nth-child(3)){gap:0.5px!important;}'), '3-icon row uses 0.5px gap');
  assert.ok(/\.cal-marks:has\(> \.cal-mark:nth-child\(3\)\) \.cal-mark\.mascot-badge\{width:15px;height:15px;\}/.test(block), '3-icon row shrinks mascot badge to 15px');
  assert.ok(/\.cal-marks:has\(> \.cal-mark:nth-child\(3\)\) \.cal-mark\.birthday-ball img\{width:13px;height:13px;\}/.test(block), '3-icon row shrinks birthday icon to 13px');
  // Badge size stays 18px in the base rule; the rim comes from the PNG.
  const mascotBlock = html.slice(html.indexOf('<style id="bearstat-kbo-mascot-badge">'), html.indexOf('</style>', html.indexOf('<style id="bearstat-kbo-mascot-badge">')));
  assert.ok(/\.cal-mark\.mascot-badge\{[^}]*width:18px[^}]*height:18px/.test(mascotBlock));
  assert.ok(mascotBlock.includes('.calendar-legend-futures{') && mascotBlock.includes('.calendar-legend-futures-item'));
});

console.log(`futures mascot badge: ${checks} checks passed`);
