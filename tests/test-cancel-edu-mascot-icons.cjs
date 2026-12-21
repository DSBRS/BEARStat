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
const esc = v => S(v).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));
const lineOf = needle => { const i = html.indexOf(needle); assert.ok(i >= 0, 'line found: ' + needle); return html.slice(i, html.indexOf('\n', i) + 1); };
const cancelConst = lineOf('const CANCEL_ICONS=');
const cancelIconLine = lineOf('function cancellationIcon(');
const calendarSource = cancelConst + cancelIconLine + html.slice(html.indexOf('function calendarIconSVG('), html.indexOf("document.addEventListener('toggle',ev=>{if(ev.target.id==='calendar_legend')"));
const ctx = vm.createContext({ S, esc, isCancelled, document: { addEventListener() {} } });
vm.runInContext(calendarSource.replace(/^let calendarCategory=/m, 'var calendarCategory=').replace(/^let calendarLegendOpen=/m, 'var calendarLegendOpen='), ctx);
vm.runInContext(lineOf('const cancellationMessage='), ctx);

const CANCEL_SLUGS = ['rain', 'ground', 'heat', 'snow', 'wind', 'dust', 'yellowdust', 'other'];
const CANCEL_LABELS = ['우천 취소', '그라운드 사정 취소', '폭염 취소', '폭설 취소', '강풍 취소', '미세먼지 취소', '황사 취소', '기타 사유 취소'];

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

// 1. Eight unified cancel bears are transparent 128px PNGs, with no league/venue outline variants.
ok('eight unified cancel bear PNGs exist as clean transparent 128px icons', () => {
  const dir = path.join(root, 'assets', 'cancel-icons');
  assert.equal(fs.readdirSync(dir).filter(f => f.endsWith('.png')).length, 8, 'exactly 8 cancel PNGs');
  for (const slug of CANCEL_SLUGS) {
    for (const suffix of ['-home', '-away']) assert.ok(!fs.existsSync(path.join(dir, slug + suffix + '.png')), 'no venue variant: ' + slug + suffix);
    const file = path.join(dir, slug + '.png');
    assert.ok(fs.existsSync(file), file);
    assert.ok(fs.statSync(file).size > 5000, file + ' is not empty');
    const img = decode(file);
    assert.equal(img.width, 128, slug + ' width'); assert.equal(img.height, 128, slug + ' height');
    assert.equal(img.data[3], 0, slug + ' top-left transparent');
    assert.equal(img.data[(img.width - 1) * 4 + 3], 0, slug + ' top-right transparent');
    assert.equal(img.data[((img.height - 1) * img.width) * 4 + 3], 0, slug + ' bottom-left transparent');
    let minX = 128, maxX = -1, minY = 128, maxY = -1, opaque = 0;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
      if (img.data[(y * 128 + x) * 4 + 3] > 8) { opaque++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
    assert.ok(opaque > 2500, slug + ' has visible artwork');
    assert.ok(minX >= 4 && maxX <= 123 && minY >= 4 && maxY <= 123, `${slug} fits inside the 128 canvas (${minX}-${maxX}, ${minY}-${maxY})`);
    assert.ok(Math.max(maxX - minX + 1, maxY - minY + 1) >= 100, `${slug} is not cropped too small`);
  }
});

// 2. Reason mapping covers all 8 causes, spacing variants and unspecified/other reasons.
ok('cancellationSlug maps all eight reasons plus rain/unknown aliases', () => {
  const pairs = [['우천', 'rain'], ['우천 취소', 'rain'], ['강우', 'rain'], ['rain', 'rain'], ['그라운드 사정', 'ground'], ['그라운드사정', 'ground'], ['폭염', 'heat'], ['폭염취소', 'heat'], ['폭설', 'snow'], ['강풍', 'wind'], ['미세먼지', 'dust'], ['황사', 'yellowdust'], ['기타 사유', 'other'], ['', 'other'], ['안개', 'other']];
  for (const [reason, slug] of pairs) assert.equal(vm.runInContext(`cancellationSlug(${JSON.stringify(reason)})`, ctx), slug, reason || '(empty)');
  assert.equal(vm.runInContext("cancellationIcon('그라운드사정')", ctx), '⛈');
});

const game = (extra) => ({ type: 'kbo', date: '2026-05-20', opp: 'NC', homeAway: 'home', title: '두산 vs NC', stage: '', ...extra });

// 3. Calendar cancellation marks use the unified bear PNG without league letters or home/away outlines.
ok('cancelled KBO, Futures and Edu games all draw the same reason bear PNG', () => {
  for (const type of ['kbo', 'futures', 'edu']) {
    for (const side of ['home', 'away', '']) {
      const marks = ctx.calendarMarks([game({ type, homeAway: side, status: 'cancelled', cancelReason: '우천' })]);
      assert.ok(marks.includes('cal-mark cancellation-badge'), type + '/' + side + ' badge class');
      assert.ok(marks.includes('data-icon="☂"'), type + '/' + side + ' data-icon kept');
      assert.ok(marks.includes('data-cancel="rain"'), type + '/' + side + ' slug');
      assert.ok(marks.includes('src="./assets/cancel-icons/rain.png"'), type + '/' + side + ' unified rain PNG');
      assert.ok(!/-home\.png|-away\.png/.test(marks), 'no home/away variant');
      assert.ok(!marks.includes('mascot-badge'), 'no opponent mascot badge');
      assert.ok(!marks.includes('calendar-letter-mark'), 'no league letter (K/F/M)');
      assert.ok(marks.includes('우천 취소'), 'title keeps reason');
    }
  }
});

// 4. Same cancellation reason on one day is shown once, even across leagues and sides; title keeps all context.
ok('same-day duplicate cancellation reasons collapse into one mark with league/side context in title', () => {
  const events = [
    game({ type: 'kbo', homeAway: 'home', status: 'cancelled', cancelReason: '우천' }),
    game({ type: 'futures', homeAway: 'away', status: 'cancelled', cancelReason: '우천 취소' }),
    game({ type: 'edu', homeAway: 'home', status: 'cancelled', cancelReason: '우천' }),
  ];
  const marks = ctx.calendarMarks(events);
  assert.equal((marks.match(/cancellation-badge/g) || []).length, 1, 'one rain icon for the date');
  assert.equal((marks.match(/cancel-icons\/rain\.png/g) || []).length, 1, 'one rain PNG');
  assert.ok(marks.includes('KBO 홈'), 'KBO home context');
  assert.ok(marks.includes('퓨처스리그 원정'), 'Futures away context');
  assert.ok(marks.includes('교육리그 홈'), 'Edu home context');
  assert.ok(marks.includes('우천 취소'), 'reason kept');
});

// 5. Distinct cancellation reasons, including unspecified/other, remain separate marks.
ok('different cancellation reasons show separate bears and unspecified/other share the other bear once', () => {
  const marks = ctx.calendarMarks([game({ type: 'kbo', status: 'cancelled', cancelReason: '우천' }), game({ type: 'futures', status: 'cancelled', cancelReason: '폭설' })]);
  assert.equal((marks.match(/cancellation-badge/g) || []).length, 2);
  assert.ok(marks.includes('cancel-icons/rain.png') && marks.includes('cancel-icons/snow.png'));
  const other = ctx.calendarMarks([game({ type: 'kbo', status: 'cancelled', cancelReason: '' }), game({ type: 'futures', status: 'cancelled', cancelReason: '기타 사유' })]);
  assert.equal((other.match(/cancellation-badge/g) || []).length, 1, 'both map to the other bear');
  assert.ok(other.includes('cancel-icons/other.png'));
  assert.ok(other.includes('경기 취소 (사유 미지정)') && other.includes('기타 사유 취소'), 'both labels kept in title');
  const storedWithSuffix = ctx.calendarMarks([game({ type: 'edu', status: 'cancelled', cancelReason: '그라운드 사정 취소' })]);
  assert.ok(storedWithSuffix.includes('그라운드 사정 취소"') && !storedWithSuffix.includes('취소 취소'), 'trailing 취소 in stored reason is not duplicated in title');
});

// 6. Non-cancelled Edu games use the studying bear with home/away outline or neutral base.
ok('non-cancelled Edu games draw the studying bear with red home / navy away / neutral artwork', () => {
  const home = ctx.calendarMarks([{ type: 'edu', date: '2026-10-08', opp: '하야테', homeAway: 'home', stage: '' }]);
  assert.ok(home.includes('cal-mark mascot-badge edu-mascot-badge home'), 'home edu class');
  assert.ok(home.includes('src="./assets/edu-mascot/study-home.png"'), 'home outline PNG');
  assert.ok(home.includes('data-mascot="공부하는 곰돌이"') && home.includes('data-mascot-league="edu"'));
  assert.ok(home.includes('교육리그 홈') && !home.includes('calendar-letter-mark'), 'title and no M letter');
  const away = ctx.calendarMarks([{ type: 'edu', date: '2026-10-07', opp: '세이부', homeAway: 'away', stage: '' }]);
  assert.ok(away.includes('cal-mark mascot-badge edu-mascot-badge away') && away.includes('src="./assets/edu-mascot/study-away.png"') && away.includes('교육리그 원정'));
  const neutral = ctx.calendarMarks([{ type: 'edu', date: '2026-10-07', opp: '세이부', homeAway: '', stage: '' }]);
  assert.ok(neutral.includes('cal-mark mascot-badge edu-mascot-badge neutral') && neutral.includes('src="./assets/edu-mascot/study.png"'));
  const cancelled = ctx.calendarMarks([{ type: 'edu', date: '2026-10-09', opp: '오릭스', homeAway: 'away', stage: '', status: 'cancelled', cancelReason: '그라운드 사정' }]);
  assert.ok(cancelled.includes('cancellation-badge') && cancelled.includes('cancel-icons/ground.png') && !cancelled.includes('study-away.png'), 'cancelled edu uses cancel bear');
});

// 7. Studying bear assets: 128px base, 160px home/away, thin 7-8px rim, correct outline colors.
ok('studying bear assets keep transparent base and 7-8px red/navy silhouette rims', () => {
  const dir = path.join(root, 'assets', 'edu-mascot');
  const base = decode(path.join(dir, 'study.png'));
  assert.equal(base.width, 128); assert.equal(base.height, 128);
  assert.equal(base.data[3], 0, 'top-left transparent');
  assert.equal(base.data[(127 * 128 + 127) * 4 + 3], 0, 'bottom-right transparent');
  for (const [suffix, rgb] of [['-home', [211, 47, 47]], ['-away', [20, 43, 95]]]) {
    const img = decode(path.join(dir, 'study' + suffix + '.png'));
    assert.equal(img.width, 160); assert.equal(img.height, 160);
    const PAD = 16, ext = []; let colorCount = 0;
    for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) {
      const i = (y * 160 + x) * 4;
      if (img.data[i + 3] > 200 && Math.abs(img.data[i] - rgb[0]) <= 3 && Math.abs(img.data[i + 1] - rgb[1]) <= 3 && Math.abs(img.data[i + 2] - rgb[2]) <= 3) colorCount++;
    }
    assert.ok(colorCount > 600, suffix + ' outline uses expected color');
    for (let y = PAD + 6; y < PAD + base.height - 5; y += 3) {
      let bMin = -1, bMax = -1, oMin = -1, oMax = -1;
      for (let x = 0; x < 160; x++) {
        const bx = x - PAD;
        if (bx >= 0 && bx < 128 && base.data[((y - PAD) * 128 + bx) * 4 + 3] > 8) { if (bMin < 0) bMin = x; bMax = x; }
        if (img.data[(y * 160 + x) * 4 + 3] > 128) { if (oMin < 0) oMin = x; oMax = x; }
      }
      if (bMin < 0) continue;
      assert.ok(oMin <= bMin && oMax >= bMax, 'outline surrounds the studying bear');
      ext.push(bMin - oMin, oMax - bMax);
    }
    ext.sort((a, b) => a - b);
    const median = ext[Math.floor(ext.length / 2)];
    assert.ok(median >= 5 && median <= 9.5, suffix + ' rim median ' + median + 'px should be 7-8px');
  }
});

// 8. Legend lists the studying bear in the Edu filter and all eight cancel bears by reason.
ok('calendar legend shows the studying bear and all eight reason bears', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  assert.ok(legend.includes('data-calfilter="edu"'), 'Edu filter exists');
  assert.ok(legend.includes('src="./assets/edu-mascot/study.png"'), 'Edu legend shows studying bear');
  assert.ok(legend.includes('취소 아이콘은 사유별 곰돌이로 구분해요.'), 'new cancel legend heading');
  assert.ok(!legend.includes('취소 아이콘의 글자로 리그를 구분해요.'), 'old league-letter heading removed');
  assert.ok(!legend.includes('calendar-cancel-leagues'), 'old K/F/M cancel league key removed');
  assert.equal((legend.match(/calendar-cancel-row/g) || []).length, 8, 'eight cancel legend rows');
  for (let i = 0; i < CANCEL_SLUGS.length; i++) {
    assert.ok(legend.includes(`src="./assets/cancel-icons/${CANCEL_SLUGS[i]}.png"`), CANCEL_SLUGS[i] + ' legend icon');
    assert.ok(legend.includes(CANCEL_LABELS[i]), CANCEL_LABELS[i] + ' legend label');
  }
});

// 9. Detail modal message uses the same bear icon, and compact/cancel CSS follows the mascot badge pattern.
ok('cancel message uses the bear icon and CSS sizes badges like mascot marks', () => {
  const msg = vm.runInContext("cancellationMessage({ cancelReason: '우천' })", ctx);
  assert.ok(msg.includes('class="cancel-message-icon"') && msg.includes('cancel-icons/rain.png') && msg.includes('우천으로 인해 취소되었습니다.'));
  const blank = vm.runInContext("cancellationMessage({})", ctx);
  assert.ok(blank.includes('cancel-icons/other.png') && blank.includes('이 경기는 취소되었습니다.'));
  const block = html.slice(html.indexOf('<style id="bearstat-cancel-edu-mascot-icons">'), html.indexOf('</style>', html.indexOf('<style id="bearstat-cancel-edu-mascot-icons">')));
  assert.ok(/\.cal-mark\.cancellation-badge\{[^}]*width:18px[^}]*height:18px/.test(block), '18px cancel badge');
  assert.ok(block.includes('.cancel-icon-img{display:block;width:100%;height:100%;object-fit:contain'), 'contain image');
  assert.ok(block.includes('.cancel-message-icon'), 'message icon style');
  assert.ok(!/filter:brightness|drop-shadow/.test(block), 'no CSS filter');
  const compact = html.slice(html.indexOf('<style id="calendar-marker-compact-fix">'), html.indexOf('</style>', html.indexOf('<style id="calendar-marker-compact-fix">')));
  assert.ok(compact.includes('.cal-mark.cancellation-badge{width:15px;height:15px;}'), '3-mark row shrinks cancel badge to 15px');
});

console.log(`cancel & edu mascot icons: ${checks} checks passed`);
