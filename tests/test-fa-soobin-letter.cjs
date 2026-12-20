const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// Every inline script must still parse before anything else is checked.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

// 0. index.html 첫 줄 주석과 LF 줄바꿈을 유지한다.
ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html은 LF 줄바꿈이어야 합니다');
});

// 1. 손편지 이미지가 저장소 assets에 포함되어 있다.
const assetPath = path.join(root, 'assets', 'fa-soobin-letter-20261218.jpg');
ok('letter photo is bundled in assets', () => {
  assert.ok(fs.existsSync(assetPath), 'assets/fa-soobin-letter-20261218.jpg가 있어야 합니다');
  const buf = fs.readFileSync(assetPath);
  assert.ok(buf.length > 100000, '손편지 사진이 빈 파일이 아니어야 합니다');
  assert.equal(buf[0], 0xff);
  assert.equal(buf[1], 0xd8);
});

// 1-1. 손글씨 누끼 PNG: 투명 배경, 진한 잉크, 배경·줄무늬·워터마크 없음.
const handPath = path.join(root, 'assets', 'fa-soobin-handwriting-20261218.png');
function decodePngRgba(file) {
  const buf = fs.readFileSync(file);
  assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  assert.equal(buf[24], 8, 'bit depth 8');
  assert.equal(buf[25], 6, 'RGBA color type 6');
  const zlib = require('node:zlib');
  const idats = [];
  for (let off = 8; off < buf.length;) {
    const len = buf.readUInt32BE(off), type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IDAT') idats.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const bpp = 4, stride = width * bpp;
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let recon;
      if (filter === 0) recon = v;
      else if (filter === 1) recon = v + a;
      else if (filter === 2) recon = v + b;
      else if (filter === 3) recon = v + ((a + b) >> 1);
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); recon = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      else throw new Error('PNG filter ' + filter);
      out[y * stride + x] = recon & 0xff;
    }
  }
  return { width, height, data: out };
}
ok('handwriting cutout is a transparent-background PNG with intact dark ink', () => {
  assert.ok(fs.existsSync(handPath), 'assets/fa-soobin-handwriting-20261218.png가 있어야 합니다');
  const png = decodePngRgba(handPath);
  assert.equal(png.width, 617);
  assert.equal(png.height, 140);
  const alphaAt = (x, y) => png.data[(y * png.width + x) * 4 + 3];
  for (const [x, y] of [[0, 0], [png.width - 1, 0], [0, png.height - 1], [png.width - 1, png.height - 1], [5, png.height - 5]]) {
    assert.equal(alphaAt(x, y), 0, `배경 모서리는 투명해야 합니다 (${x},${y})`);
  }
  let transparent = 0, opaque = 0, solid = 0;
  let inkR = 0, inkG = 0, inkB = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const a = png.data[i + 3];
    if (a === 0) transparent++;
    if (a > 0) opaque++;
    if (a > 220) { solid++; inkR += png.data[i]; inkG += png.data[i + 1]; inkB += png.data[i + 2]; }
  }
  assert.ok(transparent > png.width * png.height * 0.5, '배경(편지지·줄·워터마크)은 투명해야 합니다');
  assert.ok(solid > 4000, '글씨 획이 남아 있어야 합니다');
  assert.ok(inkR / solid < 110 && inkG / solid < 110 && inkB / solid < 110, '잉크는 진한 색이어야 합니다');
  assert.ok(png.width / png.height > 4, '두 줄의 자필 서명 비율을 유지해야 합니다');
});

// 2. 2026-12-18 정수빈 FA 계약 일정에 상세 연결(detailId)이 붙는다.
const newsStart = html.indexOf('const BEARS_CLUB_NEWS=[');
const newsEnd = html.indexOf('\n\nlet dateIndexSource=', newsStart);
assert.ok(newsStart > 0 && newsEnd > newsStart, 'BEARS_CLUB_NEWS block found');
const newsCtx = vm.createContext({});
vm.runInContext(html.slice(newsStart, newsEnd), newsCtx);
vm.runInContext('Object.assign(globalThis,{BEARS_CLUB_NEWS,bearsClubNewsEvents});', newsCtx);
const news = newsCtx.BEARS_CLUB_NEWS;
const soobinNews = news.find(item => item.date === '2026-12-18');
ok('2026-12-18 FA card links to the letter detail', () => {
  assert.ok(soobinNews, '2026-12-18 정수빈 FA 계약 일정이 있어야 합니다');
  assert.equal(soobinNews.type, 'contract');
  assert.equal(soobinNews.title, '정수빈 선수의 FA 계약을 축하합니다. 🎉');
  assert.equal(soobinNews.desc, '2027 FA 2호 · 두산 베어스 잔류 (4년 총액 44억 원)');
  assert.equal(soobinNews.detailId, 'fa-soobin-20261218');
  const events = newsCtx.bearsClubNewsEvents('2026-12-18');
  assert.equal(events.length, 1);
  assert.equal(events[0].detailId, 'fa-soobin-20261218');
  assert.equal(events[0].id, 'club-news-2026-12-18-0');
});
ok('only the 2026-12-18 Soobin card has a detailId', () => {
  const withDetail = news.filter(item => item.detailId);
  assert.equal(withDetail.length, 1);
  assert.equal(withDetail[0].date, '2026-12-18');
  const yang = news.find(item => item.date === '2026-11-17');
  assert.ok(yang, '2026-11-17 양의지 FA 일정은 그대로 있습니다');
  assert.ok(!yang.detailId, '다른 FA 일정에는 손편지 버튼이 붙지 않아야 합니다');
  assert.equal(newsCtx.bearsClubNewsEvents('2026-11-17')[0].detailId, '');
});

// 3. 달력 일정 카드(evRow)가 2026-12-18 카드에만 '자세히 보기' 버튼을 그린다.
const rowStart = html.indexOf('function showUpcomingScheduleTime(');
const rowEnd = html.indexOf('function calendarIconSVG(', rowStart);
assert.ok(rowStart > 0 && rowEnd > rowStart, 'evRow block found');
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
  clubMatchRecordHTML: () => '',
  openIds,
  TS: '2026-12-18',
  TODAY: new Date('2026-12-18T20:00:00+09:00'),
  TYPES: { ticket: '티켓 예매', club: '구단 행사', contract: '계약', etc: '기타' },
  // The slice above also carries a page-level keydown listener; only evRow is exercised here.
  document: { addEventListener() {}, querySelector() { return null; } },
  CLUB_MATCH_RECORDS: {}
});
vm.runInContext(html.slice(rowStart, rowEnd), rowCtx);
const soobinEvent = newsCtx.bearsClubNewsEvents('2026-12-18')[0];
const soobinRow = rowCtx.evRow(soobinEvent);
ok('calendar card renders the detail button for Soobin FA', () => {
  assert.ok(soobinRow.includes('<button type="button" class="ev-detail-btn" data-fa-letter-open>자세히 보기</button>'), '자세히 보기 버튼이 type=button으로 나와야 합니다');
  assert.ok(soobinRow.includes('정수빈 선수의 FA 계약을 축하합니다. 🎉'));
  assert.ok(soobinRow.includes('2027 FA 2호 · 두산 베어스 잔류 (4년 총액 44억 원)'));
  assert.ok(soobinRow.includes('<span class="tag">계약</span>'));
  assert.ok(!soobinRow.includes('data-x='), '계약 카드는 펼침 카드가 아니라 그대로 두어야 합니다');
  assert.ok(!soobinRow.includes('role="button"'));
});
const yangEvent = newsCtx.bearsClubNewsEvents('2026-11-17')[0];
const yangRow = rowCtx.evRow(yangEvent);
ok('other FA cards keep their old layout without the button', () => {
  assert.ok(!yangRow.includes('data-fa-letter-open'));
  assert.ok(!yangRow.includes('자세히 보기'));
  assert.ok(yangRow.includes('양의지 선수의 FA 계약을 축하합니다. 🎉'));
  assert.ok(yangRow.includes('2027 FA 1호 · 두산 베어스 잔류'));
  assert.ok(yangRow.includes('<span class="tag">계약</span>'));
});
const clubRow = rowCtx.evRow({ id: 'club-1', type: 'club', date: '2026-12-20', title: '곰들의 모임', desc: '12:00 선수단 팬 사인회' });
ok('expandable club cards still render their 상세 보기 control', () => {
  assert.ok(!clubRow.includes('data-fa-letter-open'));
  assert.ok(clubRow.includes('data-x="club-1"'));
  assert.ok(clubRow.includes('상세 보기 ▾'));
  assert.ok(clubRow.includes('class="ev tap"'));
});

// 4. 손편지 상세 시트: 배지·계약 조건·사진·전문 6문단과 강조 문구, 자필 손글씨 카드는 없다.
const LETTER_LINES = [
  '안녕하세요, 두산베어스 정수빈입니다.',
  '먼저 이렇게 다시 두산베어스의 정수빈으로 인사드릴 수 있게 되어 너무나 기쁘고 또 감개무량합니다.',
  '이번 계약을 진행하는 동안 팬분들께 정말 많은 응원과 메시지를 받았습니다.',
  '누군가에게 내가 이렇게 필요한 사람이구나, 내가 정말 과분한 사랑을 받고 있구나, 나는 참 복이 많은 사람이구나.. 제가 왜 두산베어스에서 야구인생을 마무리하고 싶은지, 또 왜 두산베어스에 남아야만 하는지 다시 한번 알게 되었습니다. 많이 부족한 저를 항상 응원해 주시고 사랑해 주셔서 진심으로 감사드립니다.',
  '그 사랑에 저 다운 모습으로 보답하겠습니다. 유니폼을 벗는 마지막 날까지 팬분들이 저에게 기대하시는 투혼과 허슬을 보여드리겠습니다.',
  '최강 10번 타자가 외쳐주시는 제 이름을 다시 들을 수 있다는 생각에 벌써부터 내년 시즌이 기다려집니다. 새로운 잠실야구장에서 팬분들과 함께 또 다른 추억을 쌓을 수 있도록 이번 겨울도 최선을 다해 준비해서 좋은 모습 보여드리겠습니다.'
];
const LETTER_CLOSING = '- 앞으로도 저는, 여전히 두산베어스 정수빈 입니다. 감사합니다.';
const LETTER_CLOSING_EMPHASIS = '두산베어스 정수빈';
const letterStart = html.indexOf('const FA_SOOBIN_LETTER_ID=');
const letterEnd = html.indexOf('\nfunction openFaLetterModal(){', letterStart);
assert.ok(letterStart > 0 && letterEnd > letterStart, 'letter constants and HTML found');
const letterCtx = vm.createContext({
  esc: x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
});
vm.runInContext(html.slice(letterStart, letterEnd), letterCtx);
const letterHtml = letterCtx.faSoobinLetterHTML();
ok('letter modal header shows date badge and contract terms', () => {
  assert.ok(letterHtml.includes('class="fa-letter-backdrop" data-fa-letter-backdrop'));
  assert.ok(letterHtml.includes('role="dialog" aria-modal="true" aria-labelledby="fa_letter_title"'));
  assert.ok(letterHtml.includes('<span class="fa-letter-badge">2026.12.18 · 정수빈 FA 잔류</span>'));
  assert.ok(letterHtml.includes('<h2 class="fa-letter-title" id="fa_letter_title">정수빈 선수의 손편지</h2>'));
  assert.ok(letterHtml.includes('4년 총액 44억 원 <span>(계약금 20억 · 연봉 총액 12억 · 인센티브 12억)</span>'));
  assert.ok(letterHtml.includes('<button type="button" class="fa-letter-close" data-fa-letter-close aria-label="손편지 닫기">×</button>'));
});
ok('letter modal shows the photo and full text without typos', () => {
  assert.ok(letterHtml.includes('<figure class="fa-letter-photo"><img src="assets/fa-soobin-letter-20261218.jpg" alt="두산베어스 정수빈 선수의 FA 잔류 자필 손편지" width="1206" height="1603" decoding="async"></figure>'), '손편지 사진이 본문에 들어갑니다');
  for (let i = 0; i < LETTER_LINES.length; i++) {
    if (i === 4) continue;
    if (i === 5) continue;
    assert.ok(letterHtml.includes(`<p>${LETTER_LINES[i]}</p>`), 'missing paragraph: ' + LETTER_LINES[i].slice(0, 24));
  }
  assert.equal((letterHtml.match(/<p>/g) || []).length, 5, '일반 문단 5개(5·6번째는 강조 처리)');
  assert.ok(letterHtml.includes(`<p class="fa-letter-strong">${LETTER_LINES[4]}</p>`), '5번째 문단은 강조 문단이어야 합니다');
  assert.ok(letterHtml.includes(`<p>${LETTER_LINES[5].replace('최강 10번 타자', '<strong class="fa-letter-em">최강 10번 타자</strong>')}</p>`), '6번째 문단의 최강 10번 타자 구절이 강조되어야 합니다');
  assert.equal((letterHtml.match(/class="fa-letter-em"/g) || []).length, 2, '구절 강조는 최강 10번 타자와 마지막 줄 두산베어스 정수빈 두 곳');
  const closingEmphasized = LETTER_CLOSING.replace(LETTER_CLOSING_EMPHASIS, `<strong class="fa-letter-em">${LETTER_CLOSING_EMPHASIS}</strong>`);
  assert.ok(letterHtml.includes(`<blockquote class="fa-letter-quote">${closingEmphasized}</blockquote>`), '마지막 줄은 두산베어스 정수빈 부분만 굵게 강조하고 앞뒤는 일반 문구로 둡니다');
  const closingMatch = letterHtml.match(/<blockquote class="fa-letter-quote">([\s\S]*?)<\/blockquote>/);
  assert.ok(closingMatch, '마지막 줄 blockquote가 있어야 합니다');
  assert.equal(closingMatch[1].replace(/<[^>]+>/g, ''), LETTER_CLOSING, '마지막 줄 문구는 그대로 유지되어야 합니다');
  const closingEm = closingMatch[1].match(/<strong class="fa-letter-em">([^<]+)<\/strong>/g) || [];
  assert.equal(closingEm.length, 1, '마지막 줄 안의 강조는 한 곳뿐이어야 합니다');
  assert.equal(closingEm[0], `<strong class="fa-letter-em">${LETTER_CLOSING_EMPHASIS}</strong>`, '마지막 줄에서는 두산베어스 정수빈만 강조합니다');
  const firstEm = letterHtml.indexOf('fa-letter-em');
  const quoteAt = letterHtml.indexOf('fa-letter-quote');
  assert.ok(letterHtml.indexOf('fa-letter-strong') < firstEm && firstEm < quoteAt && quoteAt < letterHtml.lastIndexOf('fa-letter-em'), '강조 순서: 5번째 문단 → 최강 10번 타자 → 마지막 줄 두산베어스 정수빈');
  assert.ok(!letterHtml.includes('fa-letter-hand'), '자필 손글씨 카드는 넣지 않습니다');
  assert.ok(!letterHtml.includes('fa-soobin-handwriting'), '손편지 시트에는 손글씨 누끼를 넣지 않습니다');
  assert.ok(!letterHtml.includes('<figcaption'), '캡션을 붙이지 않습니다');
  assert.ok(!letterHtml.includes('정수빈 선수 자필'));
  // 사이트 공통 곰 아이콘 장식이 손편지 본문 글자를 건드리지 않도록 SKIP에 넣는다.
  assert.equal((html.match(/,\.fa-letter-text'/g) || []).length, 2, '두 곰 아이콘 장식 모두 손편지 본문을 건너뛰어야 합니다');
  const visibleText = letterHtml.replace(/<[^>]+>/g, '');
  assert.ok(!/[&][a-z]+;/.test(visibleText), 'escaped markup should not leak into text');
});
ok('letter photo is framed for light and dark themes', () => {
  assert.match(html, /\.fa-letter-photo\{[^}]*padding:8px[^}]*border-radius:16px[^}]*background:#fff/);
  assert.match(html, /\.fa-letter-photo img\{[^}]*width:100%;height:auto;border-radius:10px/);
  assert.match(html, /\.fa-letter-sheet\{[^}]*background:var\(--card\)[^}]*color:var\(--ink\)/);
  // 일반 본문과 마지막 줄 앞뒤는 얇고 부드러운 톤(#4b5563/400, 다크 #cbd5e1/400)으로 두고, 강조 문단·구절과 마지막 줄의 두산베어스 정수빈은 배경 박스·왼쪽 선 없이 두산 네이비(#1A1748)와 굵은 볼드(800)로 한다.
  assert.match(html, /\.fa-letter-text p:not\(\.fa-letter-strong\)\{font-weight:400;color:#4b5563\}/);
  assert.match(html, /\.fa-letter-strong\{[^}]*font-weight:800;color:#1A1748\}/);
  assert.match(html, /\.fa-letter-em\{[^}]*font-weight:800;color:#1A1748\}/);
  assert.match(html, /\.fa-letter-quote\{[^}]*padding:0;border:0;background:none;color:#4b5563;font-size:14px;font-weight:400;line-height:1\.85\}/);
  assert.ok(!/\.fa-letter-quote\{[^}]*(background:var|border-left)/.test(html), '마지막 줄에 배경·왼쪽 선이 남으면 안 됩니다');
  assert.ok(!/\.fa-letter-quote\{[^}]*font-weight:800/.test(html), '마지막 줄 전체를 굵게 강조하지 않습니다');
  assert.ok(!/\.fa-letter-strong\{[^}]*(background|border-left|padding)/.test(html), '강조 문단은 배경 없이 색·굵기만으로 강조합니다');
  assert.ok(html.includes(':root[data-theme="dark"] .fa-letter-text p:not(.fa-letter-strong),:root[data-theme="dark"] .fa-letter-quote{font-weight:400;color:#cbd5e1}'), '다크 모드 일반 본문과 마지막 줄 앞뒤는 밝은 회색 톤으로 읽기 쉽게 둡니다');
  assert.ok(html.includes(':root[data-theme="dark"] .fa-letter-strong,:root[data-theme="dark"] .fa-letter-em{color:#ffffff}'), '다크 모드에서는 강조 부분만 선명한 화이트로 둡니다');
  assert.ok(html.includes('@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .fa-letter-text p:not(.fa-letter-strong),:root:not([data-theme="light"]) .fa-letter-quote{font-weight:400;color:#cbd5e1}}'), '시스템 다크 모드에서도 일반 본문과 마지막 줄 앞뒤는 밝은 회색 톤입니다');
  assert.ok(html.includes('@media(prefers-color-scheme:dark){:root:not([data-theme="light"]) .fa-letter-strong,:root:not([data-theme="light"]) .fa-letter-em{color:#ffffff}}'), '시스템 다크 모드에서도 강조 부분만 선명한 화이트입니다');
  assert.ok(!html.includes(':root[data-theme="dark"] .fa-letter-quote{color:#ffffff}') && !html.includes(':root[data-theme="dark"] .fa-letter-em,:root[data-theme="dark"] .fa-letter-quote{color:#ffffff}'), '다크 모드에서 마지막 줄 전체를 화이트로 강조하지 않습니다');
  assert.ok(!html.includes('.fa-letter-hand'), '손글씨 카드 스타일은 정리했습니다');
  // 팝업 손글씨는 종이색 배경·테두리 없이 남색 배경 위에 하얗게 뜨는 누끼여야 한다.
  assert.match(html, /\.fa-modal-hand\{margin:2px 0 0\}/);
  assert.ok(!/\.fa-modal-hand\{[^}]*(background|border|box-shadow)/.test(html), '팝업 손글씨 카드에 배경·테두리·그림자가 없어야 합니다');
  assert.match(html, /\.fa-modal-hand img\{[^}]*width:100%;max-width:360px;height:auto[^}]*filter:brightness\(0\) invert\(1\)/);
  // 데스크톱은 사진 왼쪽·본문 오른쪽 2단.
  assert.match(html, /\.fa-letter-body\{display:grid;grid-template-columns:330px minmax\(0,1fr\);align-items:start;gap:26px/);
});

// 5. 축하 팝업에도 손편지로 바로 가는 버튼이 있다.
const popupStart = html.indexOf('function faSoobinModalHTML(){');
const popupEnd = html.indexOf('\nfunction faSoobinConfetti(', popupStart);
assert.ok(popupStart > 0 && popupEnd > popupStart, 'faSoobinModalHTML found');
const popupCtx = vm.createContext({});
vm.runInContext(html.slice(popupStart, popupEnd), popupCtx);
const popupHtml = popupCtx.faSoobinModalHTML();
ok('celebration popup offers 손편지 자세히 보기', () => {
  assert.ok(popupHtml.includes('<button type="button" class="fa-modal-letter" data-fa-letter-open>'), '팝업에 손편지 버튼이 있어야 합니다');
  assert.ok(popupHtml.includes('손편지 자세히 보기'));
  assert.ok(popupHtml.includes('data-fa-soobin-record'));
  assert.ok(popupHtml.includes('오늘 그만 보기'));
  assert.ok(popupHtml.indexOf('data-fa-letter-open') < popupHtml.indexOf('fa-modal-actions'));
  assert.ok(popupHtml.includes('<figure class="fa-modal-hand"><img src="assets/fa-soobin-handwriting-20261218.png"'), '팝업에도 실제 손글씨 누끼가 들어갑니다');
  assert.ok(popupHtml.includes('alt="— 앞으로도 저는, 여전히 두산베어스 정수빈 입니다. 감사합니다."'));
  assert.ok(!popupHtml.includes('<figcaption'), '팝업 손글씨 카드에는 자필 캡션을 붙이지 않습니다');
  assert.ok(!popupHtml.includes('손편지 자필'));
  assert.ok(popupHtml.includes('<blockquote class="fa-modal-quote"><span>“영원히, 잠실아이돌”</span></blockquote>'), '인용구에는 잠실아이돌 한 줄만 남습니다');
  assert.ok(!popupHtml.includes('그 소중한'), '두 번째 인용구는 빠집니다');
  assert.ok(popupHtml.indexOf('fa-modal-hand') > popupHtml.indexOf('fa-modal-quote') && popupHtml.indexOf('fa-modal-hand') < popupHtml.indexOf('data-fa-letter-open'), '손글씨는 인용구 아래, 손편지 버튼 위에 놓입니다');
});

// 6. 열기·닫기 동작: 시트 열기, 중복 방지, 닫기 시 스크롤 잠금 해제, 팝업 위에 겹쳤을 때 해제 조건.
const logicStart = html.indexOf('let faLetterModalHost=null;');
const logicEnd = html.indexOf("\naddEventListener('hashchange',()=>{closeFaLetterModal();", logicStart);
assert.ok(logicStart > 0 && logicEnd > logicStart, 'open/close functions found');
function letterSandbox(extra = {}) {
  const classes = new Set();
  const appended = [];
  const focused = [];
  let removed = 0;
  const sheet = { focus: opts => focused.push(opts) };
  const node = { querySelector: sel => (sel === '.fa-letter-sheet' ? sheet : null), remove: () => { removed++; } };
  const documentStub = {
    createElement: () => ({ innerHTML: '', content: { get firstElementChild() { return node; } } }),
    body: { appendChild: el => { appended.push(el); } },
    documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } }
  };
  const ctx = vm.createContext({
    esc: x => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    document: documentStub,
    faSoobinModalHost: null,
    faYangModalHost: null,
    ...extra
  });
  vm.runInContext(html.slice(letterStart, logicEnd), ctx);
  return { ctx, classes, appended, focused, get removed() { return removed; } };
}
ok('openFaLetterModal opens once, focuses the sheet and locks scroll', () => {
  const box = letterSandbox();
  vm.runInContext('openFaLetterModal();openFaLetterModal();', box.ctx);
  assert.equal(box.appended.length, 1, '두 번 눌러도 시트는 하나만 열려야 합니다');
  assert.ok(box.classes.has('fa-modal-open'));
  assert.equal(box.focused.length, 1);
  assert.equal(box.focused[0].preventScroll, true);
  vm.runInContext('closeFaLetterModal();', box.ctx);
  assert.equal(box.removed, 1);
  assert.ok(!box.classes.has('fa-modal-open'), '닫으면 스크롤 잠금을 풀어야 합니다');
  vm.runInContext('closeFaLetterModal();', box.ctx);
  assert.equal(box.removed, 1, '이미 닫힌 뒤에는 다시 지우지 않습니다');
});
ok('closing the letter keeps scroll locked while the celebration popup is still open', () => {
  const box = letterSandbox();
  vm.runInContext('faSoobinModalHost={};openFaLetterModal();closeFaLetterModal();', box.ctx);
  assert.ok(box.classes.has('fa-modal-open'), '팝업이 열려 있으면 잠금이 유지되어야 합니다');
  vm.runInContext('faSoobinModalHost=null;openFaLetterModal();closeFaLetterModal();', box.ctx);
  assert.ok(!box.classes.has('fa-modal-open'), '팝업 없이 시트만 닫히면 잠금을 풀어야 합니다');
});

// 7. 클릭·Escape·뒤로가기 연결과 겹침 순서.
ok('click, Escape and hashchange wiring close the letter cleanly', () => {
  assert.ok(html.includes("if(event.target.closest('[data-fa-letter-open]')){event.preventDefault();openFaLetterModal();return}"), '자세히 보기 클릭 연결');
  assert.ok(html.includes("const letterBackdrop=event.target.closest('[data-fa-letter-backdrop]');"), '배경 클릭 감지');
  assert.ok(html.includes("if(letterBackdrop&&(event.target===letterBackdrop||event.target.closest('[data-fa-letter-close]'))){event.preventDefault();closeFaLetterModal();return}"), '배경·× 클릭 닫기');
  const escapeLetter = html.indexOf("event.key==='Escape'&&faLetterModalHost");
  const escapeSoobin = html.indexOf("event.key==='Escape'&&faSoobinModalHost");
  assert.ok(escapeLetter > 0 && escapeSoobin > escapeLetter, 'Escape는 손편지 시트를 먼저 닫아야 합니다');
  assert.ok(html.includes("},true);\ndocument.addEventListener('keydown',event=>{if(event.key==='Escape'&&faSoobinModalHost"), '손편지 Escape는 캡처 단계에서 처리해 팝업까지 같이 닫히지 않아야 합니다');
  assert.ok(html.includes("addEventListener('hashchange',()=>{closeFaLetterModal();"), '홈을 벗어나면 시트를 닫습니다');
});
ok('letter sheet sits above the celebration popup and confetti', () => {
  const z = sel => Number((html.match(new RegExp(sel.replace(/[.]/g, '\\.') + '\\{[^}]*z-index:(\\d+)')) || [])[1]);
  const letterZ = z('.fa-letter-backdrop');
  const confettiZ = z('.fa-confetti');
  const modalZ = z('.fa-modal-backdrop');
  assert.ok(letterZ > confettiZ && confettiZ > modalZ, `z-index order expected letter ${letterZ} > confetti ${confettiZ} > popup ${modalZ}`);
  assert.ok(html.includes('html.fa-modal-open{overflow:hidden}'), '스크롤 잠금 규칙이 있어야 합니다');
});

console.log(`FA Soobin letter: ${checks} checks passed`);
