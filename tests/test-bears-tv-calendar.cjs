const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dataDir = path.join(root, 'data', 'bears-tv');
const iconDir = path.join(root, 'assets', 'bears-tv-icons');
const CAT_ORDER = ['fancam', 'aftergame', 'hustle', 'doreon', 'highlight', 'pitch', 'live', 'shorts', 'other'];
const CAT_LABELS = { fancam: '잠실직캠', aftergame: '애프터게임', hustle: '허슬플레이', doreon: '두런두런', highlight: '하이라이트', pitch: '시구', live: '라이브', shorts: '숏츠', other: '기타' };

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
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth === 0) return lines.slice(start, i + 1).join('\n');
  }
  throw new Error('function close not found: ' + name);
}

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const esc = v => S(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

/* ---------- data/bears-tv archive ---------- */
const indexPath = path.join(dataDir, 'index.json');
assert.ok(fs.existsSync(indexPath), 'data/bears-tv/index.json exists');
const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
const yearFiles = fs.readdirSync(dataDir).filter(f => /^\d{4}\.json$/.test(f)).map(f => f.slice(0, 4)).sort();
const yearNums = Object.keys(index.years).map(Number).sort((a, b) => a - b);
const archiveRows = [];
const archiveIds = new Set();

ok('index.json describes the BEARS TV channel, totals, and 9 category counts', () => {
  assert.equal(index.channelId, 'UCsebzRfMhwYfjeBIxNX1brg');
  assert.equal(index.handle, '@bearstv1982');
  assert.ok(!Number.isNaN(Date.parse(index.updatedAt)), 'updatedAt is a timestamp');
  assert.ok(Number.isInteger(index.total) && index.total > 7000, 'total is the full archive size');
  assert.ok(yearNums.length >= 12, 'archive spans 2015~2027');
  assert.equal(yearNums[0], 2015);
  assert.equal(yearNums[yearNums.length - 1], 2027);
  assert.deepEqual(yearFiles, yearNums.map(String), 'one {YYYY}.json per year in index.json and no stale year files');
  assert.deepEqual(Object.keys(index.categories), CAT_ORDER, 'nine categories in display order');
  assert.equal(Object.values(index.categories).reduce((a, b) => a + b, 0), index.total, 'category counts add up to total');
  assert.equal(index.categories.shorts, 1420, 'official Shorts playlist (UUSH…) count');
  assert.equal(index.categories.live, 568, 'official Live playlist (UULV…) count');
  assert.ok(index.categories.highlight > 0 && index.categories.fancam > 0 && index.categories.other > 0);
  assert.ok(Number.isInteger(index.playerTaggedCount) && index.playerTaggedCount > 3000 && index.playerTaggedCount < index.total, 'playerTaggedCount counts videos with matched Doosan players');
});

ok('year files are compact [videoId, YYYY-MM-DD, HH:MM, title, category(, players)] tuples sorted newest-first', () => {
  for (const y of yearNums) {
    const rows = JSON.parse(fs.readFileSync(path.join(dataDir, `${y}.json`), 'utf8'));
    assert.ok(Array.isArray(rows));
    assert.equal(rows.length, index.years[String(y)], `${y} count matches index.years`);
    let prev = null;
    for (const row of rows) {
      assert.ok(Array.isArray(row) && (row.length === 5 || row.length === 6), 'tuple of five (or six with players)');
      const [id, date, time, title, cat] = row;
      assert.match(id, /^[A-Za-z0-9_-]{11}$/, 'videoId ' + id);
      assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(date.slice(0, 4), String(y), 'date year matches file');
      assert.match(time, /^[0-2]\d:[0-5]\d$/);
      assert.ok(typeof title === 'string' && title.length > 0, 'title present');
      assert.ok(title !== 'Deleted video' && title !== 'Private video', 'no private/deleted placeholder');
      assert.ok(CAT_ORDER.includes(cat), 'known category code: ' + cat);
      if (row.length === 6) {
        const players = row[5];
        assert.ok(Array.isArray(players) && players.length > 0, 'sixth element is a non-empty player list');
        for (const p of players) {
          assert.ok(typeof p === 'string' && p.length >= 2 && p === p.trim(), 'player name: ' + p);
          assert.ok(!/\s{2,}/.test(p), 'player name spacing: ' + p);
          assert.notEqual(p, '라이트', 'no 라이트 from 하이라이트');
          assert.notEqual(p, '레이어', 'no 레이어 from 플레이어');
        }
        assert.equal(new Set(players).size, players.length, 'players unique per row: ' + id);
        assert.ok(players.length <= 40, 'reasonable player count: ' + id);
      }
      const key = date + ' ' + time;
      if (prev !== null) assert.ok(key <= prev, `newest-first order breaks at ${id} (${key})`);
      prev = key;
      archiveRows.push(row);
    }
  }
  const tagged = archiveRows.filter(r => r.length === 6);
  assert.ok(tagged.length > 3000, 'player-tagged rows exist');
  assert.equal(tagged.length, index.playerTaggedCount, 'playerTaggedCount matches rows with a sixth element');
});

ok('player chips: no 하이라이트→라이트 or 플레이어→레이어 leak, and clean examples exist', () => {
  // A 하이라이트 video without any player names keeps the 5-element tuple.
  assert.ok(archiveRows.some(r => r[4] === 'highlight' && r.length === 5), 'untagged highlight rows keep five elements');
  const allPlayers = new Set();
  for (const r of archiveRows) if (r.length === 6) for (const p of r[5]) allPlayers.add(p);
  assert.ok(!allPlayers.has('라이트') && !allPlayers.has('레이어'), 'substring collisions never became players');
  assert.ok(allPlayers.has('김택연') && allPlayers.has('양의지'), 'star players are tagged');
  assert.ok(allPlayers.size > 250, 'wide Doosan player coverage: ' + allPlayers.size);
  // Nobody outside the Doosan PLAYER ARCHIVE number data can be a chip.
  const jersey = JSON.parse(html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/)[1]);
  const archiveNames = new Set(jersey.records.map(r => String(r.name).normalize('NFC')));
  const babyNames = new Set(['이하민', '이한나', '박새얀', '박이얀', '양소윤', '양소율', '정은우', '박하솜', '호세 수아레즈']);
  const plain = [...allPlayers].filter(p => !archiveNames.has(p) && !babyNames.has(p));
  assert.ok(plain.length <= 5, 'at most a few catalogue-only names without a number-archive profile: ' + plain.join(','));
});

ok('counts match, ids are unique across every year, and month + category totals add up', () => {
  assert.equal(archiveRows.length, index.total, 'sum of year files equals index.total');
  const catCounts = {};
  for (const row of archiveRows) {
    assert.ok(!archiveIds.has(row[0]), 'duplicate videoId ' + row[0]);
    archiveIds.add(row[0]);
    catCounts[row[4]] = (catCounts[row[4]] || 0) + 1;
  }
  for (const key of CAT_ORDER) assert.equal(catCounts[key], index.categories[key], `${key} count matches index.categories`);
  assert.equal(archiveIds.size, index.total);
  const monthCounts = {};
  for (const row of archiveRows) { const k = row[1].slice(0, 7); monthCounts[k] = (monthCounts[k] || 0) + 1; }
  assert.deepEqual(monthCounts, index.months);
  assert.equal(Object.values(index.months).reduce((a, b) => a + b, 0), index.total);
  const monthKeys = Object.keys(index.months).sort();
  assert.equal(monthKeys[0], '2015-02');
  assert.equal(monthKeys[monthKeys.length - 1], '2027-01');
});

ok('classification follows the priority: official shorts/live first, then title keywords (spacing ignored)', () => {
  // Every shorts / live row in the year files is tagged from the official playlists (no title guessing needed).
  assert.equal(archiveRows.filter(r => r[4] === 'shorts').length, 1420);
  assert.equal(archiveRows.filter(r => r[4] === 'live').length, 568);
  // Title-rule categories always satisfy their keywords.
  const has = (title, words) => { const t = title.replace(/\s+/g, '').toLowerCase(); return words.some(w => t.includes(w)); };
  for (const [id, , , title, cat] of archiveRows) {
    if (cat === 'fancam') assert.ok(has(title, ['잠실직캠', '덕아웃캠', '직캠']), 'fancam title ' + id + ' ' + title);
    if (cat === 'aftergame') assert.ok(has(title, ['애프터게임']), 'aftergame title ' + id);
    if (cat === 'hustle') assert.ok(has(title, ['허슬플레이', '수훈']), 'hustle title ' + id);
    if (cat === 'doreon') assert.ok(has(title, ['두런두런']), 'doreon title ' + id);
    if (cat === 'pitch') assert.ok(has(title, ['시구', '시타']), 'pitch title ' + id);
    if (cat === 'highlight') assert.ok(has(title, ['하이라이트', '경기영상', '1분베어스', '정규시즌', '정규리그', '포스트시즌', '한국시리즈', '플레이오프', '준플레이오프', '와일드카드', '시범경기']), 'highlight title ' + id);
  }
  assert.ok(archiveRows.every(r => r[4] !== 'other' || !has(r[3], ['잠실직캠', '직캠', '애프터게임', '허슬플레이', '두런두런', '하이라이트'])), 'other rows carry none of the title keywords');
});

ok('KST conversion: 2027 New Year uploads land on 2027-01-01 and the archive starts 2015-02-26', () => {
  const rows2027 = JSON.parse(fs.readFileSync(path.join(dataDir, '2027.json'), 'utf8'));
  assert.deepEqual(rows2027.map(r => r[1]), ['2027-01-02', '2027-01-02', '2027-01-02', '2027-01-01', '2027-01-01']);
  const newYear = rows2027.filter(r => r[1] === '2027-01-01');
  assert.equal(newYear[0][0], 'ElCf2xbG1Io');
  assert.equal(newYear[0][2], '08:00');
  const rows2015 = JSON.parse(fs.readFileSync(path.join(dataDir, '2015.json'), 'utf8'));
  assert.equal(rows2015[rows2015.length - 1][1], '2015-02-26');
});

/* ---------- 9 custom icon PNGs ---------- */
ok('assets/bears-tv-icons holds nine 192x192 RGBA PNGs named after the category codes', () => {
  const files = fs.readdirSync(iconDir).filter(f => f.endsWith('.png')).sort();
  assert.deepEqual(files, CAT_ORDER.map(k => k + '.png').sort());
  for (const key of CAT_ORDER) {
    const buf = fs.readFileSync(path.join(iconDir, key + '.png'));
    assert.equal(buf.toString('ascii', 1, 4), 'PNG', key + ' is a PNG');
    assert.equal(buf.readUInt32BE(16), 192, key + ' width 192');
    assert.equal(buf.readUInt32BE(20), 192, key + ' height 192');
    assert.equal(buf[25], 6, key + ' is RGBA (transparent background)');
    assert.ok(buf.length > 20000, key + ' has real artwork');
  }
});

/* ---------- index.html: [ 경기 일정 | 베어스티비 ] toggle ---------- */
ok('toggle is [ 경기 일정 | 베어스티비 ] and defaults to 경기 일정', () => {
  assert.ok(html.includes('let bearsTvMode=false'), 'bearsTvMode starts as false (경기 일정)');
  assert.ok(!html.includes("localStorage.setItem('bearstat_bears_tv"), 'TV mode is not persisted; a fresh load stays on 경기 일정');
  const toggle = functionSource('bearsTvModeToggleHTML');
  assert.ok(toggle.includes("item('sched','경기 일정',!bearsTvMode)"));
  assert.ok(toggle.includes("item('tv','베어스티비',bearsTvMode)"));
  assert.ok(toggle.indexOf("item('sched'") < toggle.indexOf("item('tv'"), '경기 일정 sits on the left');
  assert.ok(toggle.includes('class="seg-toggle btv-mode-toggle"'), 'crisp rounded segmented control');
  assert.ok(toggle.includes('aria-pressed="${on?\'true\':\'false\'}"'));
  assert.ok(html.includes('<style id="bearstat-bears-tv-calendar">'), 'style block present');
  assert.ok(html.includes('.btv-mode-bar+.calendar-header-row{margin-top:0}'), 'schedule header row keeps its layout');
});

ok('vm: toggle marks 경기 일정 active by default and 베어스티비 active in TV mode', () => {
  const off = vm.createContext({ bearsTvMode: false });
  vm.runInContext(functionSource('bearsTvModeToggleHTML'), off);
  const a = off.bearsTvModeToggleHTML();
  assert.ok(a.includes('data-btv-mode="sched" class="on" aria-pressed="true">경기 일정</button>'));
  assert.ok(a.includes('data-btv-mode="tv" class="" aria-pressed="false">베어스티비</button>'));
  const on = vm.createContext({ bearsTvMode: true });
  vm.runInContext(functionSource('bearsTvModeToggleHTML'), on);
  const b = on.bearsTvModeToggleHTML();
  assert.ok(b.includes('data-btv-mode="sched" class="" aria-pressed="false">경기 일정</button>'));
  assert.ok(b.includes('data-btv-mode="tv" class="on" aria-pressed="true">베어스티비</button>'));
});

ok('home() keeps the schedule calendar as default and swaps in the 베어스티비 section only in TV mode', () => {
  const src = functionSource('home');
  assert.ok(src.includes('${bearsTvModeToggleHTML()}'), 'toggle sits in the calendar column');
  assert.ok(src.includes("${bearsTvMode?'':scheduleSearchHTML()}${bearsTvModeToggleHTML()}"), 'schedule search is hidden in TV mode');
  assert.ok(src.includes('${bearsTvMode?bearsTvSectionHTML():`<div class="calendar-header-row">${calendarLegendHTML()}${schedViewToggleHTML()}</div>'), 'legend + view toggle are hidden in TV mode, default path unchanged');
  assert.ok(src.includes("bearsTvMode?'':`${schedView==='list'?'':`<h2>"), 'selected-day schedule panel is hidden in TV mode');
  const cal = functionSource('calendar');
  assert.ok(cal.includes('<div class="grid">') && cal.includes('class="calhead"'));
  assert.ok(!cal.includes('bearsTv'), 'calendar() does not know about TV mode');
});

ok('TV mode lazy-loads data/bears-tv/index.json and {YYYY}.json once, cached in memory', () => {
  assert.ok(html.includes("const BEARS_TV_BASE='./data/bears-tv/',BEARS_TV_MIN_MONTH='2014-08';"));
  const loadIndex = functionSource('bearsTvLoadIndex');
  assert.ok(loadIndex.includes("fetch(BEARS_TV_BASE+'index.json',{cache:'no-store'})"));
  assert.ok(loadIndex.includes('if(bearsTvIndex||bearsTvIndexLoading)return;'), 'index is loaded once');
  const ensureYear = functionSource('bearsTvEnsureYear');
  assert.ok(ensureYear.includes('if(bearsTvYearCache.has(year))return true;'), 'year data is cached in memory');
  assert.ok(ensureYear.includes("fetch(BEARS_TV_BASE+year+'.json',{cache:'no-store'})"));
  assert.ok(ensureYear.includes('if(bearsTvIndex&&bearsTvIndex.years&&!Object.hasOwn(bearsTvIndex.years,String(year))){bearsTvYearCache.set(year,[]);bearsTvDayCache.delete(year);return true}'), 'a year before the archive (2014) is an empty calendar without a network request');
  assert.ok(ensureYear.includes('if(bearsTvIndex&&bearsTvIndex.years&&!Object.hasOwn(bearsTvIndex.years,String(year))){bearsTvYearCache.set(year,[]);bearsTvDayCache.delete(year)}else bearsTvYearErrors.add(year);'), 'a year before the archive (2014) is an empty calendar, not an error');
  const setMode = functionSource('bearsTvSetMode');
  assert.ok(setMode.includes('if(bearsTvMode===on)return;'));
  assert.ok(!functionSource('home').includes('bearsTvLoadIndex('), 'default 경기 일정 load does not fetch the archive');
  assert.ok(!functionSource('calendar').includes('bears-tv'));
});

/* ---------- 9 category chips + icons ---------- */
ok('category table lists the 9 categories in chip order with icons under assets/bears-tv-icons', () => {
  assert.ok(html.includes("const BEARS_TV_CATS=[['fancam','잠실직캠','잠실직캠'],['aftergame','애프터게임','애프터게임'],['hustle','허슬플레이','허슬플레이 시상식'],['doreon','두런두런','두런두런'],['highlight','하이라이트','경기 하이라이트'],['pitch','시구','시구'],['live','라이브','라이브'],['shorts','숏츠','숏츠'],['other','기타','기타']];"));
  assert.ok(html.includes('icon:`./assets/bears-tv-icons/${key}.png`'));
  const chips = functionSource('bearsTvCatChipsHTML');
  assert.ok(chips.includes("chip('all','전체',false)"), '전체 chip first');
  assert.ok(chips.includes('BEARS_TV_CATS.map(([key,label])=>chip(key,label,true))'), 'then the 9 icon chips');
  assert.ok(chips.includes('data-btv-cat="${key}"') && chips.includes('aria-pressed='));
  assert.ok(html.includes('.btv-chips{display:flex;align-items:center;gap:6px;') && html.includes('overflow-x:auto'), 'horizontally scrollable single row');
  assert.ok(functionSource('bearsTvSectionHTML').includes('${bearsTvCatChipsHTML()}${bearsTvSearchBoxHTML()}${bearsTvCalendarHTML()}'), 'chips sit at the top of the TV view');
  assert.ok(html.includes('if(t.dataset.btvCat!==undefined){const key=t.dataset.btvCat;if(key!==\'all\'&&!BEARS_TV_CAT[key])return;'), 'chip clicks are handled');
});

ok('vm: chips render 전체 + 9 icon chips with the active one highlighted', () => {
  const ctx = vm.createContext({
    bearsTvCat: 'fancam', esc, BEARS_TV_CAT: Object.fromEntries(CAT_ORDER.map(k => [k, { key: k, chip: CAT_LABELS[k], name: CAT_LABELS[k], icon: `./assets/bears-tv-icons/${k}.png` }])),
    BEARS_TV_CATS: [['fancam', '잠실직캠', '잠실직캠'], ['aftergame', '애프터게임', '애프터게임'], ['hustle', '허슬플레이', '허슬플레이 시상식'], ['doreon', '두런두런', '두런두런'], ['highlight', '하이라이트', '경기 하이라이트'], ['pitch', '시구', '시구'], ['live', '라이브', '라이브'], ['shorts', '숏츠', '숏츠'], ['other', '기타', '기타']],
    bearsTvIndex: { categories: Object.fromEntries(CAT_ORDER.map(k => [k, 100])) }
  });
  vm.runInContext([functionSource('bearsTvCatInfo'), functionSource('bearsTvCatIconHTML'), functionSource('bearsTvCatChipsHTML')].join('\n'), ctx);
  const out = ctx.bearsTvCatChipsHTML();
  const labels = [...out.matchAll(/<span>([^<]+)<\/span><\/button>/g)].map(m => m[1]);
  assert.deepEqual(labels, ['전체', '잠실직캠', '애프터게임', '허슬플레이', '두런두런', '하이라이트', '시구', '라이브', '숏츠', '기타']);
  assert.equal((out.match(/<img class="btv-cat-ico"/g) || []).length, 9, 'nine icon previews');
  for (const k of CAT_ORDER) assert.ok(out.includes(`./assets/bears-tv-icons/${k}.png`), 'icon for ' + k);
  assert.ok(out.includes('class="btv-chip on" data-btv-cat="fancam" aria-pressed="true"'), 'active chip marked');
  assert.ok(out.includes('class="btv-chip" data-btv-cat="all" aria-pressed="false"'));
});

/* ---------- calendar cells, video cards ---------- */
ok('calendar cells show up to 3 distinct category icons and a tiny count badge when more than one upload', () => {
  const cal = functionSource('bearsTvCalendarHTML');
  assert.ok(cal.includes('<span class="btv-day-icos">${order.slice(0,3).map(k=>bearsTvCatIconHTML(k)).join(\'\')}</span>'), 'category icons in the cell');
  assert.ok(cal.includes('<span class="btv-date">${d.getDate()}</span>${n>1?`<span class="btv-day-total">${n}</span>`:\'\'}'), 'date + count badge only when n>1');
  assert.ok(cal.includes('rows=bearsTvRowsFor(dayMap.get(ds)||[])'), 'cells respect the active category');
  assert.ok(html.includes('@media(max-width:1023px){.btv-day-icos .btv-cat-ico:nth-child(3){display:none}}'), 'mobile keeps 2 icons per cell');
  assert.ok(html.includes('.btv-day-icos .btv-cat-ico{width:20px;height:20px}'), 'mobile icon size fits the 46px cell');
  assert.ok(html.includes('.btv-day-total{display:inline-flex;') && html.includes('min-width:14px;height:14px'), 'tiny count badge');
  assert.ok(cal.includes('이달 업로드 <b>${monthCount}</b>개 · 전체 <b>${total.toLocaleString(\'ko-KR\')}</b>개'), 'monthly summary line (전체)');
  assert.ok(cal.includes('<b>${esc(catInfo.chip)}</b> · 이달 <b>${monthCount}</b>개 · 전체 <b>${catTotal.toLocaleString(\'ko-KR\')}</b>개'), 'monthly summary line (category)');
  assert.ok(cal.includes('inRange=cellMonth>=BEARS_TV_MIN_MONTH&&cellMonth<=bearsTvLatestMonth()'), 'days outside the archive range are disabled');
  assert.ok(cal.includes("${cur<=min?' disabled':''}") && cal.includes("${cur>=max?' disabled':''}"), 'prev/next disabled at bounds');
  assert.ok(html.includes("if(bearsTvMode){ev.target.blur();bearsTvJump(y,m);return;}"), 'year/month selects route to the TV calendar while in TV mode');
  assert.ok(functionSource('bearsTvJump').includes("if(key<min)key=min;if(key>max)key=max;"), 'jump clamps into range');
});

ok('video cards: mqdefault thumbnail (lazy), escaped title, timestamp, category icon pill, new-tab link', () => {
  const card = functionSource('bearsTvVideoHTML');
  assert.ok(card.includes('https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg'));
  assert.ok(card.includes('loading="lazy"'));
  assert.ok(card.includes('data-btv-thumb="${esc(id)}"'), 'thumbnail carries the id for the fallback handler');
  assert.ok(card.includes('href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}"'));
  assert.ok(card.includes('target="_blank" rel="noopener"'));
  assert.ok(card.includes('${esc(title)}') && card.includes('${esc(date)} ${esc(time)}'));
  assert.ok(card.includes('<span class="btv-cat">${bearsTvCatIconHTML(cat.key)}<span>${esc(cat.name)}</span></span>'), 'category icon + label pill next to the time');
  assert.ok(card.includes('<div class="btv-video">') && card.includes('<a class="btv-title" href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener">${esc(title)}</a>'), 'card is a div with a stretched title link (chips are siblings, not nested in <a>)');
  assert.ok(card.includes('${players}') && functionSource('bearsTvPlayersHTML').includes('data-btv-player="${esc(name)}"'), 'player chips are rendered under the meta row');
  assert.ok(html.includes('.btv-title::after{content:\'\';position:absolute;inset:0;border-radius:10px}'), 'stretched link covers the whole card');
  assert.ok(html.includes('.btv-players{display:flex;flex-wrap:wrap;gap:4px;position:relative;z-index:1}'), 'chips sit above the stretched link');
  assert.ok(html.includes("img.dataset.btvStep='1';img.src=`https://i.ytimg.com/vi/${encodeURIComponent(img.dataset.btvThumb)}/hqdefault.jpg`"), 'broken thumbnail falls back to hqdefault');
  assert.ok(html.includes("img.parentElement.classList.add('is-broken')"), 'then to a placeholder');
});

ok('vm: player chips render as buttons linked to PLAYER ARCHIVE, plain text without profile, +N beyond 8', () => {
  const ctx = vm.createContext({
    esc, S, BEARS_TV_PLAYER_LIMIT: 8,
    BEARS_TV_PLAYER_ALIAS: { '이하민': '이영하', '이한나': '이영하', '박새얀': '박찬호', '박이얀': '박찬호', '양소윤': '양의지', '양소율': '양의지', '정은우': '정수빈' },
    jerseyData: () => ({ records: [] }),
    jerseyPersonHistory: name => (['김택연', '양의지', '정수빈', '이영하', '박찬호'].includes(name) ? [{ name }] : [])
  });
  vm.runInContext([functionSource('bearsTvPlayerProfile'), functionSource('bearsTvPlayersHTML')].join('\n'), ctx);
  assert.equal(ctx.bearsTvPlayersHTML(['id', '2026-12-21', '18:30', 'title', 'other']), '', 'five-element row has no chips');
  const two = ctx.bearsTvPlayersHTML(['id', '2026-12-21', '18:30', 'title', 'other', ['박동원', '양의지']]);
  assert.ok(two.startsWith('<span class="btv-players">'), 'chip row wrapper');
  assert.ok(two.includes('<button type="button" class="btv-player" data-btv-player="양의지" aria-label="양의지 선수 프로필 보기">양의지</button>'), 'profile-backed chip is a button');
  assert.ok(two.includes('<span class="btv-player is-plain">박동원</span>'), 'chip without a number-archive profile stays plain text');
  assert.ok(!two.includes('data-btv-player="박동원"'), 'no link for a player without a profile');
  const junior = ctx.bearsTvPlayersHTML(['id', '2026-07-17', '21:43', 'title', 'other', ['이영하', '이하민', '이한나', '박찬호', '박새얀', '박이얀', '양의지', '양소윤', '양소율', '정수빈', '정은우', '박하솜']]);
  assert.ok(junior.includes('<button type="button" class="btv-player" data-btv-player="이영하" aria-label="이하민 (이영하) 선수 프로필 보기">이하민</button>'), 'baby chip opens the father profile');
  assert.ok(junior.includes('<button type="button" class="btv-player" data-btv-player="박찬호" aria-label="박이얀 (박찬호) 선수 프로필 보기">박이얀</button>'), 'father alias kept for both children');
  assert.ok(junior.includes('<span class="btv-player is-more" title="양소율, 정수빈, 정은우, 박하솜" aria-label="선수 4명 더">+4</span>'), 'all 12 names kept, first 8 shown +4');
  const babyOnly = ctx.bearsTvPlayersHTML(['id', '2026-07-17', '21:43', 'title', 'other', ['이하민', '박하솜']]);
  assert.ok(babyOnly.includes('<span class="btv-player is-plain">박하솜</span>') && !babyOnly.includes('data-btv-player="박하솜"'), '박하솜 (NC 박민우 daughter) has no profile and stays plain');
  const many = ctx.bearsTvPlayersHTML(['id', '2026-12-21', '18:30', 'title', 'other', ['김택연', '김민석', '양의지', '박찬호', '정수빈', '안재석', '박준순', '조수행', '곽빈', '최승용', '김재환']]);
  assert.equal((many.match(/class="btv-player"/g) || []).length + (many.match(/is-plain/g) || []).length, 8, 'only the first 8 chips show');
  assert.ok(many.includes('<span class="btv-player is-more" title="곽빈, 최승용, 김재환" aria-label="선수 3명 더">+3</span>'), 'remaining players collapse into a +N pill');
});

ok('vm: archive month bounds and auto-select of the latest upload date (respecting the category filter)', () => {
  const rows2027 = [['b', '2027-01-01', '08:00', 'B', 'shorts'], ['a', '2027-01-01', '00:00', 'A', 'other']];
  const plugin = () => {
    const ctx = vm.createContext({
      BEARS_TV_MIN_MONTH: '2014-08', TS: '2027-01-02', pad, bearsTvCat: 'all',
      bearsTvLatestMonth: () => '2027-01',
      bearsTvView: new Date(2027, 0, 1), bearsTvSel: '', bearsTvIndex: { total: 2, months: { '2027-01': 2 }, years: { 2027: 2 } },
      bearsTvYearCache: new Map([[2027, rows2027]]), bearsTvDayCache: new Map(), bearsTvEnsureYear: () => true
    });
    vm.runInContext([functionSource('bearsTvMinDate'), functionSource('bearsTvMaxDate'), functionSource('bearsTvClampMonth'), functionSource('bearsTvDayMap'), functionSource('bearsTvRowsFor'), functionSource('bearsTvAutoSelect')].join('\n'), ctx);
    return ctx;
  };
  const ctx = plugin();
  assert.equal(ctx.bearsTvClampMonth(new Date(2014, 2, 1)).getMonth(), 7, '2014-03 clamps to 2014-08');
  assert.equal(ctx.bearsTvClampMonth(new Date(2014, 0, 1)).getFullYear(), 2014);
  assert.equal(ctx.bearsTvClampMonth(new Date(2027, 4, 1)).getMonth(), 0, 'future months clamp to the latest archive month');
  ctx.bearsTvAutoSelect();
  assert.equal(ctx.bearsTvSel, '2027-01-01');
  ctx.bearsTvView = new Date(2018, 9, 1);
  ctx.bearsTvSel = '';
  ctx.bearsTvYearCache.set(2018, [['c', '2018-10-07', '12:00', 'C', 'other'], ['d', '2018-10-19', '09:30', 'D', 'fancam'], ['e', '2018-10-19', '21:00', 'E', 'shorts'], ['f', '2018-09-30', '10:00', 'F', 'fancam']]);
  ctx.bearsTvAutoSelect();
  assert.equal(ctx.bearsTvSel, '2018-10-19', 'latest upload date in the viewed month');
  ctx.bearsTvCat = 'fancam';
  ctx.bearsTvAutoSelect();
  assert.equal(ctx.bearsTvSel, '2018-10-19', 'filtered category keeps the latest matching date');
  ctx.bearsTvYearCache.get(2018).push(['g', '2018-10-25', '12:00', 'G', 'pitch']);
  ctx.bearsTvAutoSelect();
  assert.equal(ctx.bearsTvSel, '2018-10-19', '10-25 has only another category, so it is skipped');
});

ok('vm: selected-day card list, category filter, empty day message, and title search results', () => {
  const rows2027 = [
    ['ElCf2xbG1Io', '2027-01-01', '08:00', '새천년건강체조2027 [베어스티비]', 'other'],
    ['0WTuUro9ruc', '2027-01-01', '00:00', '두산베어스 선수단의 2027 <새해> 인사 & "도착"', 'shorts']
  ];
  const ctx = vm.createContext({
    S, esc, pad, BEARS_TV_PLAYER_LIMIT: 8,
    jerseyData: () => ({ records: [] }), jerseyPersonHistory: () => [],
    bearsTvView: new Date(2027, 0, 1), bearsTvSel: '2027-01-01', bearsTvQuery: '', bearsTvSearchLimit: 30, bearsTvCat: 'all',
    bearsTvIndex: { total: 2, categories: { other: 1, shorts: 1 } },
    bearsTvYearCache: new Map([[2027, rows2027]]),
    bearsTvDayCache: new Map(), bearsTvEnsureYear: () => true,
    BEARS_TV_CAT: Object.fromEntries(CAT_ORDER.map(k => [k, { key: k, chip: CAT_LABELS[k], name: { ...CAT_LABELS, hustle: '허슬플레이 시상식', highlight: '경기 하이라이트' }[k], icon: `./assets/bears-tv-icons/${k}.png` }]))
  });
  vm.runInContext([functionSource('bearsTvCatInfo'), functionSource('bearsTvCatIconHTML'), functionSource('bearsTvDayMap'), functionSource('bearsTvRowsFor'), functionSource('bearsTvPlayerProfile'), functionSource('bearsTvPlayersHTML'), functionSource('bearsTvVideoHTML'), functionSource('bearsTvDayResultsHTML'), functionSource('bearsTvSearchHaystack'), functionSource('bearsTvSearchResultsHTML')].join('\n'), ctx);
  const day = ctx.bearsTvDayResultsHTML();
  assert.ok(day.includes('<b>1월 1일 <span class="btv-dow">(금)</span></b>'), 'date header');
  assert.ok(day.includes('업로드 2개'));
  assert.equal((day.match(/class="btv-video"/g) || []).length, 2);
  assert.ok(day.includes('ElCf2xbG1Io/mqdefault.jpg') && day.includes('0WTuUro9ruc/mqdefault.jpg'));
  assert.ok(day.includes('&lt;새해&gt;') && day.includes('&quot;도착&quot;'), 'titles are HTML-escaped');
  assert.ok(day.includes('2027-01-01 08:00'), 'timestamp shown');
  assert.ok(day.includes('<span class="btv-cat"><img class="btv-cat-ico" src="./assets/bears-tv-icons/other.png" alt="" aria-hidden="true" draggable="false"><span>기타</span></span>'), 'category pill on card 1');
  assert.ok(day.includes('<span>숏츠</span></span>'), 'category pill on card 2');
  // Category filter narrows the day list.
  ctx.bearsTvCat = 'shorts';
  const onlyShorts = ctx.bearsTvDayResultsHTML();
  assert.equal((onlyShorts.match(/class="btv-video"/g) || []).length, 1);
  assert.ok(onlyShorts.includes('0WTuUro9ruc') && onlyShorts.includes('숏츠 1개'));
  ctx.bearsTvCat = 'all';
  // A date with no uploads shows the graceful empty state.
  ctx.bearsTvSel = '2027-01-02';
  const empty = ctx.bearsTvDayResultsHTML();
  assert.ok(empty.includes('이 날은 업로드된 영상이 없어요.') && empty.includes('업로드 0개'));
  assert.ok(!empty.includes('class="btv-video"'));
  ctx.bearsTvCat = 'fancam';
  assert.ok(ctx.bearsTvDayResultsHTML().includes('이 날은 잠실직캠 영상이 없어요.'));
  ctx.bearsTvCat = 'all';
  // Title search filters the viewed year's videos (and the active category).
  ctx.bearsTvQuery = '건강체조';
  const found = ctx.bearsTvSearchResultsHTML('건강체조');
  assert.ok(found.includes('‘건강체조’ 검색 결과') && found.includes('2027년 · 1개'));
  assert.equal((found.match(/class="btv-video"/g) || []).length, 1);
  assert.ok(found.includes('ElCf2xbG1Io'));
  const none = ctx.bearsTvSearchResultsHTML('없는검색어');
  assert.ok(none.includes('2027년에는 일치하는 영상이 없어요.'));
  ctx.bearsTvCat = 'shorts';
  ctx.bearsTvQuery = '건강체조';
  assert.ok(ctx.bearsTvSearchResultsHTML('건강체조').includes('숏츠 · 2027년 · 0개'), 'search respects the category filter');
  // Search box + text input listener are wired.
  const box = functionSource('bearsTvSearchBoxHTML');
  assert.ok(box.includes('id="btv_search_query"') && box.includes('data-btv-search-clear'));
  assert.ok(html.includes("if(ev.target.id!=='btv_search_query')return;") && html.includes('if(bearsTvMode)bearsTvRefreshResults();'), 'typing filters instantly without losing focus');
});

ok('vm: a six-element row shows player chips on the day list and is found by player-name search', () => {
  const rows2026 = [
    ['cGx6PnS75No', '2026-12-30', '18:00', '하얀 진돗개만 보면 캐치캐치를 추는 야구선수가 있다..? | 2026 사랑의 연탄 나눔', 'other', ['이영하', '양의지']],
    ['fSFg8SSNBhI', '2026-12-21', '18:30', '새로운 안방마님 합류! #박동원 FA 계약 인터뷰🎤', 'other', ['박동원']],
    ['XXXXYYYYZZZ', '2026-12-20', '10:00', '평범한 영상 제목', 'other']
  ];
  const ctx = vm.createContext({
    S, esc, pad, BEARS_TV_PLAYER_LIMIT: 8,
    jerseyData: () => ({ records: [] }), jerseyPersonHistory: name => (['이영하', '양의지', '박동원'].includes(name) ? [{ name }] : []),
    bearsTvView: new Date(2026, 11, 1), bearsTvSel: '2026-12-30', bearsTvQuery: '', bearsTvSearchLimit: 30, bearsTvCat: 'all',
    bearsTvIndex: { total: 3, categories: { other: 3 } },
    bearsTvYearCache: new Map([[2026, rows2026]]), bearsTvDayCache: new Map(), bearsTvEnsureYear: () => true,
    BEARS_TV_CAT: Object.fromEntries(CAT_ORDER.map(k => [k, { key: k, chip: CAT_LABELS[k], name: { ...CAT_LABELS, hustle: '허슬플레이 시상식', highlight: '경기 하이라이트' }[k], icon: `./assets/bears-tv-icons/${k}.png` }]))
  });
  vm.runInContext([functionSource('bearsTvCatInfo'), functionSource('bearsTvCatIconHTML'), functionSource('bearsTvDayMap'), functionSource('bearsTvRowsFor'), functionSource('bearsTvPlayerProfile'), functionSource('bearsTvPlayersHTML'), functionSource('bearsTvVideoHTML'), functionSource('bearsTvDayResultsHTML'), functionSource('bearsTvSearchHaystack'), functionSource('bearsTvSearchResultsHTML')].join('\n'), ctx);
  const day = ctx.bearsTvDayResultsHTML();
  assert.equal((day.match(/class="btv-video"/g) || []).length, 1, 'one video on the selected day');
  assert.ok(day.includes('data-btv-player="이영하"') && day.includes('data-btv-player="양의지"'), 'player chips sit on the card');
  assert.ok(day.indexOf('data-btv-player="이영하"') > day.indexOf('class="btv-video"'), 'chips render inside the card');
  // Player-name search finds the title-less hit, matches nfc/nfd text, and still respects category.
  ctx.bearsTvQuery = '양의지';
  const byPlayer = ctx.bearsTvSearchResultsHTML('양의지');
  assert.ok(byPlayer.includes('2026년 · 1개') && byPlayer.includes('cGx6PnS75No'), 'search matches a player chip name that is absent from the title');
  assert.ok(ctx.bearsTvSearchResultsHTML('박동원').includes('fSFg8SSNBhI'), 'title name still matches');
  assert.ok(ctx.bearsTvSearchResultsHTML('박동원').includes('1개'), 'the two-element row is not double counted');
  assert.ok(ctx.bearsTvSearchResultsHTML('안재석').includes('2026년에는 일치하는 영상이 없어요.'), 'unknown name matches nothing');
  assert.ok(ctx.bearsTvSearchResultsHTML('양의지 연탄').includes('cGx6PnS75No'), 'all terms must match across title + players');
  ctx.bearsTvCat = 'shorts';
  assert.ok(ctx.bearsTvSearchResultsHTML('양의지').includes('숏츠 · 2026년 · 0개'), 'player search respects the category filter');
  // Card markup is a plain div + stretched title link; the chip is a sibling button.
  ctx.bearsTvCat = 'all';
  const card = day;
  assert.ok(card.includes('<div class="btv-video">') && card.includes('<a class="btv-title" href="https://www.youtube.com/watch?v=cGx6PnS75No" target="_blank" rel="noopener">'), 'stretched title link');
  assert.ok(!card.includes('<button type="button" class="btv-player" data-btv-player="이영하" aria-label="이영하 선수 프로필 보기">이영하</button></a>'), 'chips are not nested inside the anchor');
});

ok('TV controls are handled by a dedicated click listener', () => {
  assert.ok(html.includes("const t=ev.target.closest('[data-btv-mode],[data-btv-cat],[data-btv-d],[data-btv-m],[data-btv-retry],[data-btv-retry-year],[data-btv-more],[data-btv-search-clear],[data-btv-player]');"));
  assert.ok(html.includes("if(t.dataset.btvMode!==undefined){const on=t.dataset.btvMode==='tv';if(on===bearsTvMode)return;bearsTvSetMode(on);route2();return}"));
  assert.ok(html.includes("if(t.dataset.btvPlayer!==undefined){const name=t.dataset.btvPlayer;if(bearsTvPlayerProfile(name)){ev.preventDefault();ev.stopPropagation();location.hash='#/numbers?player='+encodeURIComponent(name)}return}"), 'chip click opens the PLAYER ARCHIVE profile route');
  assert.ok(functionSource('bearsTvSearchBoxHTML').includes('placeholder="${year}년 제목·선수 검색"'), 'search placeholder mentions players');
});

console.log(`bears tv calendar: ${checks} checks passed (archive ${index.total} videos, ${yearNums[0]}~${yearNums[yearNums.length - 1]}; categories ${JSON.stringify(index.categories)})`);
