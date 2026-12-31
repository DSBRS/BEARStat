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
const esc = v => S(v).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));
const lineOf = needle => { const i = html.indexOf(needle); assert.ok(i >= 0, 'line found: ' + needle); return html.slice(i, html.indexOf('\n', i) + 1); };
const cancelConst = lineOf('const CANCEL_ICONS=');
const cancelIconLine = lineOf('function cancellationIcon(');
const calendarSource = cancelConst + cancelIconLine + html.slice(html.indexOf('function calendarIconSVG('), html.indexOf("document.addEventListener('toggle',ev=>{if(ev.target.id==='calendar_legend')"));
const ctx = vm.createContext({ S, esc, isCancelled, document: { addEventListener() {} } });
vm.runInContext(calendarSource.replace(/^let calendarCategory=/m, 'var calendarCategory=').replace(/^let calendarLegendOpen=/m, 'var calendarLegendOpen='), ctx);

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
const bboxOf = (img) => {
  let minX = img.width, maxX = -1, minY = img.height, maxY = -1, opaque = 0;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] > 8) { opaque++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  }
  return { minX, maxX, minY, maxY, opaque };
};
const assertCleanBase = (img, label) => {
  assert.equal(img.width, 128, label + ' width'); assert.equal(img.height, 128, label + ' height');
  assert.equal(img.data[3], 0, label + ' top-left transparent');
  assert.equal(img.data[(img.width - 1) * 4 + 3], 0, label + ' top-right transparent');
  assert.equal(img.data[((img.height - 1) * img.width) * 4 + 3], 0, label + ' bottom-left transparent');
  assert.equal(img.data[((img.height - 1) * img.width + img.width - 1) * 4 + 3], 0, label + ' bottom-right transparent');
  const b = bboxOf(img);
  assert.ok(b.opaque > 4000, label + ' has visible artwork (' + b.opaque + ')');
  assert.ok(b.minX >= 4 && b.maxX <= 123 && b.minY >= 4 && b.maxY <= 123, `${label} fits inside the 128 canvas (${b.minX}-${b.maxX}, ${b.minY}-${b.maxY})`);
  assert.ok(Math.max(b.maxX - b.minX + 1, b.maxY - b.minY + 1) >= 100, `${label} is not cropped too small`);
  return b;
};

const POSTSEASON = [
  ['WC', 'wc', '와일드카드', '와일드카드'],
  ['준PO', 'jpo', '준플레이오프', '준플레이오프'],
  ['PO', 'po', '플레이오프', '플레이오프'],
  ['KS', 'ks', '한국시리즈', '한국시리즈'],
];
const STAGE = { WC: '와일드카드', 준PO: '준플레이오프', PO: '플레이오프', KS: '한국시리즈' };
const SIDES = [['home', '-home', 'home', '홈'], ['away', '-away', 'away', '원정'], ['', '', 'neutral', '경기']];
const VARIANTS = [['futures-bear', 'futures'], ['postseason-bears', 'wc'], ['postseason-bears', 'jpo'], ['postseason-bears', 'po'], ['postseason-bears', 'ks']];

// 1. Base PNGs: transparent 128px icons with artwork inside the 4-124 frame.
ok('postseason, Futures and champion base PNGs are clean transparent 128px icons', () => {
  for (const [dir, slug] of [...VARIANTS, ['postseason-bears', 'regular-champion'], ['postseason-bears', 'ks-champion']]) {
    assertCleanBase(decode(path.join(root, 'assets', dir, slug + '.png')), slug);
  }
});

// 2. Outlined variants exist only for the 5 league bears, with 7-8px red/navy silhouette rims.
ok('home/away outline PNGs exist for WC·준PO·PO·KS and Futures bear with #D32F2F / #142B5F 7-8px rims', () => {
  const PAD = 16;
  for (const [dir, slug] of VARIANTS) {
    const base = decode(path.join(root, 'assets', dir, slug + '.png'));
    for (const [suffix, rgb] of [['-home', [211, 47, 47]], ['-away', [20, 43, 95]]]) {
      const file = path.join(root, 'assets', dir, slug + suffix + '.png');
      assert.ok(fs.existsSync(file), file);
      const img = decode(file);
      assert.equal(img.width, 160, slug + suffix + ' width'); assert.equal(img.height, 160, slug + suffix + ' height');
      assert.equal(img.data[3], 0, slug + suffix + ' top-left transparent');
      assert.equal(img.data[(159 * 160 + 159) * 4 + 3], 0, slug + suffix + ' bottom-right transparent');
      let colorCount = 0;
      for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) {
        const i = (y * 160 + x) * 4;
        if (img.data[i + 3] > 200 && Math.abs(img.data[i] - rgb[0]) <= 3 && Math.abs(img.data[i + 1] - rgb[1]) <= 3 && Math.abs(img.data[i + 2] - rgb[2]) <= 3) colorCount++;
      }
      assert.ok(colorCount > 600, slug + suffix + ' outline uses expected color (' + colorCount + ')');
      const ext = [];
      for (let y = PAD + 6; y < PAD + base.height - 5; y += 3) {
        let bMin = -1, bMax = -1, oMin = -1, oMax = -1;
        for (let x = 0; x < 160; x++) {
          const bx = x - PAD;
          if (bx >= 0 && bx < base.width && base.data[((y - PAD) * base.width + bx) * 4 + 3] > 8) { if (bMin < 0) bMin = x; bMax = x; }
          if (img.data[(y * 160 + x) * 4 + 3] > 128) { if (oMin < 0) oMin = x; oMax = x; }
        }
        if (bMin < 0) continue;
        assert.ok(oMin <= bMin && oMax >= bMax, `${slug}${suffix} outline surrounds the bear`);
        ext.push(bMin - oMin, oMax - bMax);
      }
      ext.sort((a, b) => a - b);
      const median = ext[Math.floor(ext.length / 2)];
      assert.ok(median >= 5 && median <= 9.5, `${slug}${suffix} rim median ${median}px should be 7-8px`);
    }
  }
});

// 3. Champion ribbon bears use the original artwork only: no home/away outline variants.
ok('champion bears are base-only (no -home/-away outline variants) with opaque ribbon artwork', () => {
  const dir = path.join(root, 'assets', 'postseason-bears');
  for (const slug of ['regular-champion', 'ks-champion']) {
    for (const suffix of ['-home', '-away']) assert.ok(!fs.existsSync(path.join(dir, slug + suffix + '.png')), 'no outline variant: ' + slug + suffix);
    const b = bboxOf(decode(path.join(dir, slug + '.png')));
    assert.ok(b.opaque > 6000, slug + ' artwork is substantial (' + b.opaque + ')');
  }
});

const kgame = extra => ({ type: 'kbo', date: '2024-10-15', opp: 'NC', homeAway: 'home', title: '두산 vs NC', stage: '', ...extra });

// 4. WC / 준PO / PO / KS KBO games draw the matching bear with red/navy/neutral variants instead of letters.
ok('WC·준PO·PO·KS KBO games draw the matching postseason bear instead of the letter mark', () => {
  for (const [mark, slug, label] of POSTSEASON) {
    for (const [side, suffix, cls, where] of SIDES) {
      const marks = ctx.calendarMarks([kgame({ stage: STAGE[mark], homeAway: side })]);
      assert.ok(marks.includes(`cal-mark mascot-badge postseason-mascot-badge ${cls}`), mark + '/' + side + ' badge class');
      assert.ok(marks.includes(`src="./assets/postseason-bears/${slug}${suffix}.png"`), mark + '/' + side + ' PNG');
      assert.ok(marks.includes(`data-mascot="${label}"`) && marks.includes('data-mascot-league="postseason"') && marks.includes(`data-postseason="${mark}"`), mark + '/' + side + ' data attrs');
      assert.ok(marks.includes(`title="${label} ${where}"`) && marks.includes(`aria-label="${label} ${where}"`), mark + '/' + side + ' title');
      assert.ok(!marks.includes('calendar-letter-mark'), mark + '/' + side + ' no letter');
      assert.ok(!marks.includes('team-mascots'), mark + '/' + side + ' no opponent club mascot');
      assert.ok(!/-home\.png"|-away\.png"/.test(marks) || suffix !== '', 'outline only for home/away');
    }
  }
});

// 5. Cancelled postseason keeps the cancellation bear; filters still match the stage.
ok('cancelled postseason games keep the cancellation bear and stage filters still match', () => {
  const c = ctx.calendarMarks([kgame({ stage: '한국시리즈', status: 'cancelled', cancelReason: '우천' })]);
  assert.ok(c.includes('cancellation-badge') && c.includes('cancel-icons/rain.png') && !c.includes('postseason-mascot-badge'), 'cancelled KS uses the rain bear');
  const K = (stage, cat) => vm.runInContext(`calendarCategoryMatch(${JSON.stringify({ type: 'kbo', stage })}, ${JSON.stringify(cat)})`, ctx);
  for (const [cat, stage] of [['wc', '와일드카드'], ['jpo', '준플레이오프'], ['po', '플레이오프'], ['ks', '한국시리즈']]) {
    assert.ok(K(stage, cat), cat + ' matches ' + stage);
    assert.ok(!K('정규시즌', cat), cat + ' ignores regular season');
  }
});

// 6. Futures fallback: unmatched/past opponents draw the baseball baby bear with home/away/neutral variants.
ok('unmatched or past Futures opponents draw the Futures baby bear instead of the F letter', () => {
  for (const opp of ['경찰청', '히어로즈', '넥센', 'SK', '미지의팀']) {
    for (const [side, suffix, cls, where] of SIDES) {
      const marks = ctx.calendarMarks([{ type: 'futures', date: '2026-05-16', opp, homeAway: side, stage: '' }]);
      assert.ok(marks.includes(`cal-mark mascot-badge futures-mascot-badge ${cls}`), opp + '/' + side + ' badge class');
      assert.ok(marks.includes(`src="./assets/futures-bear/futures${suffix}.png"`), opp + '/' + side + ' PNG');
      assert.ok(marks.includes('data-mascot="퓨처스리그 아기곰"') && marks.includes('data-mascot-league="futures"'), opp + '/' + side + ' data attrs');
      assert.ok(marks.includes(`title="퓨처스리그 ${where} · 아기곰"`), opp + '/' + side + ' title');
      assert.ok(!marks.includes('calendar-letter-mark'), opp + '/' + side + ' no F letter');
    }
  }
  const matched = ctx.calendarMarks([{ type: 'futures', date: '2026-05-16', opp: 'NC', homeAway: 'home', stage: '' }]);
  assert.ok(matched.includes('src="./assets/team-mascots/futures/nc.png"') && matched.includes('club-side home') && !matched.includes('futures-bear/'), 'matched club keeps its own clean baby mascot with a corner H badge');
  const cancelled = ctx.calendarMarks([{ type: 'futures', date: '2026-05-16', opp: '경찰청', homeAway: 'home', stage: '', status: 'cancelled', cancelReason: '우천' }]);
  assert.ok(cancelled.includes('cancellation-badge') && !cancelled.includes('futures-bear/'), 'cancelled futures keeps the cancellation bear');
});

// 7. Championship marks: ribbon bears replace the old star / star+V marks.
ok('regular-season and Korean Series championship days draw the ribbon bears (no outline) and keep titles', () => {
  const regular = ctx.calendarMarks([{ type: 'championship', date: '2016-09-22', title: '정규시즌 우승' }]);
  assert.ok(regular.includes('cal-mark champion-bear-badge regular-champion-badge') && regular.includes('data-champion="regular"'), 'regular badge class');
  assert.ok(regular.includes('src="./assets/postseason-bears/regular-champion.png"'), 'regular champion PNG');
  assert.ok(!/-home\.png|-away\.png/.test(regular), 'no outline variant for champion bear');
  assert.ok(regular.includes('title="정규시즌 우승 확정일"') && regular.includes('aria-label="정규시즌 우승 확정일"'), 'regular title');
  const league = ctx.calendarMarks([{ type: 'championship', date: '1982-06-23', title: '전기리그 우승' }]);
  assert.ok(league.includes('title="전기리그 우승 확정일"') && league.includes('regular-champion.png'), 'league title keeps its own wording');
  const ks = ctx.calendarMarks([{ type: 'ks-championship', date: '2019-10-26', title: '한국시리즈 우승' }]);
  assert.ok(ks.includes('cal-mark champion-bear-badge ks-champion-badge') && ks.includes('data-champion="ks"') && ks.includes('data-ks-v="6"'), 'KS champion badge class');
  assert.ok(ks.includes('src="./assets/postseason-bears/ks-champion.png"') && !/-home\.png|-away\.png/.test(ks), 'KS champion PNG without outline');
  assert.ok(ks.includes('title="한국시리즈 V6"') && ks.includes('aria-label="한국시리즈 V6"'), 'KS title keeps the V count');
  assert.ok(!ks.includes('championship-star') && !ks.includes('championship-v'), 'old star / star+V marks removed');
  // Clinching day: the KS game bear and the champion ribbon bear sit side by side as two marks.
  const clinch = ctx.calendarMarks([kgame({ date: '2019-10-26', stage: '한국시리즈', homeAway: 'away' }), { type: 'ks-championship', date: '2019-10-26', title: '한국시리즈 우승' }]);
  assert.equal((clinch.match(/class="cal-mark /g) || []).length, 2, 'two marks on the clinching day');
  assert.ok(clinch.includes('postseason-bears/ks-away.png') && clinch.includes('postseason-bears/ks-champion.png'), 'KS game bear + champion bear');
});

// 8. Legend: postseason stages, Futures filter and anniversaries all use the new bears.
ok('calendar legend shows postseason, Futures and champion bears instead of letters and stars', () => {
  const legend = vm.runInContext('calendarLegendHTML()', ctx);
  for (const [mark, slug, label] of POSTSEASON) {
    const key = mark === 'WC' ? 'wc' : mark === '준PO' ? 'jpo' : mark === 'PO' ? 'po' : 'ks';
    assert.ok(legend.includes(`postseason-legend-badge"><img class="mascot-img postseason-mascot-img" src="./assets/postseason-bears/${slug}.png"`), mark + ' legend icon');
    assert.ok(legend.includes(`data-calfilter="${key}"`), mark + ' filter button');
    assert.ok(legend.includes(`<span>${label}</span>`), mark + ' legend label');
  }
  assert.ok(legend.includes('data-calfilter="futures"') && legend.includes('futures-legend-badge') && legend.includes('src="./assets/futures-bear/futures.png"'), 'Futures filter uses the baby bear');
  assert.ok(!legend.includes('calendar-letter-legend">F<'), 'F letter gone from legend');
  assert.ok(!legend.includes('calendar-letter-legend">K<'), 'K letter replaced by the pitching bear');
  assert.ok(legend.includes('data-calfilter="kbo"') && legend.includes('src="./assets/calendar-bears/kbo.png"'), 'KBO filter uses the new pitching bear');
  assert.ok(legend.includes('champion-legend-badge') && legend.includes('src="./assets/postseason-bears/regular-champion.png"'), 'regular champion legend icon');
  assert.ok(legend.includes('src="./assets/postseason-bears/ks-champion.png"'), 'KS champion legend icon');
  assert.ok(!legend.includes('championship-star') && !legend.includes('championship-v'), 'old star / V legend icons gone');
  assert.ok(legend.includes('data-calfilter="championship"') && legend.includes('data-calfilter="ks-championship"'), 'championship filters kept');
});

// 9. CSS: champion bear badges match mascot sizing and shrink in 3-icon rows.
ok('champion/postseason bear CSS sizes marks like mascots and shrinks 3-icon rows', () => {
  const block = html.slice(html.indexOf('<style id="bearstat-postseason-futures-champion-bears">'), html.indexOf('</style>', html.indexOf('<style id="bearstat-postseason-futures-champion-bears">')));
  assert.ok(/\.cal-mark\.champion-bear-badge\{[^}]*width:18px[^}]*height:18px/.test(block), '18px champion bear badge');
  assert.ok(block.includes('.cal-mark.champion-bear-badge .mascot-img{display:block;width:100%;height:100%;object-fit:contain'), 'contain image rule');
  assert.ok(block.includes('.postseason-legend-badge') && block.includes('.futures-legend-badge') && block.includes('.champion-legend-badge'), 'legend badge sizes');
  assert.ok(!/filter:brightness|drop-shadow/.test(block), 'no CSS filter');
  const compact = html.slice(html.indexOf('<style id="calendar-marker-compact-fix">'), html.indexOf('</style>', html.indexOf('<style id="calendar-marker-compact-fix">')));
  assert.ok(compact.includes('.cal-mark.champion-bear-badge{width:15px;height:15px;}'), '3-mark row shrinks champion bear badge to 15px');
});

console.log(`postseason/champion bears: ${checks} checks passed`);
