const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>\"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c]));
const isCancelled = e => !!(e && (e.cancelled === true || e.status === 'cancelled' || e.cancelReason));
const events = [];
const ctx = vm.createContext({
  S, esc, isCancelled, encodeURIComponent,
  recordRenderMemo: (key, fn) => fn(), Repo: { all: () => events },
  isPublicScheduleEvent: () => true, gameTitleWithHeader: e => e.title || '두산베어스 vs 삼성라이온즈'
});
const source = html.slice(html.indexOf('function validScheduleDate('), html.indexOf('function rescheduleEditorHTML('));
vm.runInContext(source, ctx);

const decode = (file) => {
  const buf = fs.readFileSync(file);
  assert.equal(buf.slice(1, 4).toString('ascii'), 'PNG', file + ' is a PNG');
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  assert.equal(buf[24], 8); assert.equal(buf[25], 6); assert.equal(buf[28], 0);
  const idat = []; let off = 8;
  while (off < buf.length) { const len = buf.readUInt32BE(off); const type = buf.slice(off + 4, off + 8).toString('ascii'); if (type === 'IDAT') idat.push(buf.slice(off + 8, off + 8 + len)); off += 12 + len; }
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

// 1. Two clean transparent 128px icons, no label pills or decoration leftovers.
ok('postponed and tbd bear PNGs exist as clean transparent 128px icons', () => {
  const dir = path.join(root, 'assets', 'reschedule-icons');
  assert.equal(fs.readdirSync(dir).filter(f => f.endsWith('.png')).length, 2);
  for (const slug of ['postponed', 'tbd']) {
    const file = path.join(dir, slug + '.png');
    assert.ok(fs.existsSync(file), file);
    assert.ok(fs.statSync(file).size > 5000, file + ' not empty');
    const img = decode(file);
    assert.equal(img.width, 128); assert.equal(img.height, 128);
    assert.equal(img.data[3], 0, slug + ' top-left transparent');
    assert.equal(img.data[(127 * 128 + 127) * 4 + 3], 0, slug + ' bottom-right transparent');
    for (let x = 0; x < 128; x++) assert.equal(img.data[(127 * 128 + x) * 4 + 3], 0, slug + ' bottom padding stays transparent (no pill)');
    let minX = 128, maxX = -1, minY = 128, maxY = -1, opaque = 0;
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if (img.data[(y * 128 + x) * 4 + 3] > 8) { opaque++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    assert.ok(opaque > 3000, slug + ' has visible artwork');
    assert.ok(minX >= 4 && maxX <= 123 && minY >= 4 && maxY <= 123, `${slug} fits in 128 canvas (${minX}-${maxX}, ${minY}-${maxY})`);
    assert.ok(Math.max(maxX - minX + 1, maxY - minY + 1) >= 100, `${slug} fills the canvas`);
  }
});

// 2. Confirmed reschedule uses the 경기 순연 bear inline.
ok('confirmed reschedule notice uses the postponed bear instead of the ↻ glyph', () => {
  const htmlKnown = ctx.rescheduleNoticeHTML({ type: 'kbo', date: '2026-08-07', cancelled: true, cancelReason: '폭염' });
  assert.ok(htmlKnown.includes('src="./assets/reschedule-icons/postponed.png"'), 'postponed icon');
  assert.ok(htmlKnown.includes('class="reschedule-icon-img"') && htmlKnown.includes('reschedule-notice'));
  assert.ok(htmlKnown.includes('2026.10.03로 재편성') && htmlKnown.includes('→'));
  assert.ok(htmlKnown.includes('href="#/?date=2026-10-03"'), 'link intact');
  assert.ok(!htmlKnown.includes('↻'), 'old arrow glyph removed');
  const manual = ctx.rescheduleNoticeHTML({ type: 'kbo', date: '2026-05-01', cancelled: true, reschedule: { date: '2026-06-01', time: '18:00', headerNo: 2 } });
  assert.ok(manual.includes('postponed.png') && manual.includes('2026.06.01로 재편성 · 18:00 · DH2'));
});

// 3. Unknown reschedule date uses the 추후 일정 안내 bear inline.
ok('unknown reschedule date uses the tbd bear with 재편성일 미정', () => {
  const htmlTbd = ctx.rescheduleNoticeHTML({ type: 'kbo', date: '2026-06-01', cancelled: true, cancelReason: '우천' });
  assert.ok(htmlTbd.includes('src="./assets/reschedule-icons/tbd.png"'), 'tbd icon');
  assert.ok(htmlTbd.includes('class="reschedule-icon-img"') && htmlTbd.includes('재편성일 미정'));
  assert.ok(!htmlTbd.includes('postponed.png') && !htmlTbd.includes('↻'));
  const invalid = ctx.rescheduleNoticeHTML({ type: 'kbo', date: '2026-06-01', cancelled: true, reschedule: { date: '2026-13-40' } });
  assert.ok(invalid.includes('tbd.png') && invalid.includes('재편성일 미정'), 'invalid manual date falls back to tbd');
  const national = ctx.rescheduleNoticeHTML({ type: 'national', date: '2026-06-01', cancelled: true });
  assert.ok(national.includes('tbd.png'), 'national cancellation also gets tbd bear');
});

// 4. Non-cancelled/non-applicable events keep empty notice.
ok('non-cancelled and non-KBO/national events have no reschedule notice', () => {
  assert.equal(ctx.rescheduleNoticeHTML({ type: 'kbo', date: '2026-05-20', status: 'final' }), '');
  assert.equal(ctx.rescheduleNoticeHTML({ type: 'futures', date: '2026-05-20', cancelled: true, cancelReason: '우천' }), '');
  assert.equal(ctx.rescheduleNoticeHTML({ type: 'edu', date: '2026-10-09', cancelled: true, cancelReason: '그라운드 사정' }), '');
  assert.equal(ctx.rescheduleNoticeHTML(null), '');
});

// 5. Date-detail reschedule arrivals heading also uses the postponed bear.
ok('reschedule arrivals heading uses the postponed bear', () => {
  events.length = 0;
  events.push({ type: 'kbo', date: '2026-08-07', title: '두산베어스 vs 삼성라이온즈', cancelled: true, cancelReason: '폭염' });
  const arrivals = ctx.rescheduleArrivalsHTML('2026-10-03');
  assert.ok(arrivals.includes('src="./assets/reschedule-icons/postponed.png"'), 'postponed icon in arrivals heading');
  assert.ok(arrivals.includes('재편성 안내') && arrivals.includes('2026.08.07 취소 경기에서 재편성'));
  assert.ok(!arrivals.includes('↻'), 'old arrow glyph removed from arrivals');
});

// 6. H2H remaining games cancelRow uses rescheduleNoticeHTML, and inline icon CSS is 20px flex-aligned.
ok('cancelRow calls rescheduleNoticeHTML and reschedule icon CSS is inline 20px', () => {
  assert.ok(html.includes("const cancelRow=e=>`<div class=\"ev\">") && html.includes('${rescheduleNoticeHTML(e)}</div></div>`'), 'cancelRow uses rescheduleNoticeHTML');
  const css = html.slice(html.indexOf('.reschedule-notice{'), html.indexOf('.reschedule-arrivals{padding'));
  assert.ok(css.includes('.reschedule-icon-img{display:block;width:20px;height:20px;object-fit:contain'), '20px icon');
  assert.ok(/\.reschedule-notice a\{[^}]*display:inline-flex[^}]*align-items:center/.test(css), 'anchor is inline-flex');
  assert.ok(/\.reschedule-notice>span\{[^}]*display:inline-flex[^}]*align-items:center/.test(css), 'pending span is inline-flex');
  assert.ok(css.includes('.reschedule-arrivals>b{display:inline-flex;align-items:center;gap:6px}'), 'arrivals heading aligned');
});

console.log(`reschedule bear icons: ${checks} checks passed`);
