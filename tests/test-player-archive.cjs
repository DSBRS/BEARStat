// PLAYER ARCHIVE (#/numbers?player=...) — eyebrow, birthday, Doosan years, awards,
// 베어스 통산 달성 기록, 최연소 기록, 다음 달성 기록(doosan-milestones), 개인기록 보기.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const readTemplate = id => JSON.parse(html.match(new RegExp(`<template id="${id}">([\\s\\S]*?)<\\/template>`))[1]);
const jersey = readTemplate('jersey_number_data');
const catalog = readTemplate('career_catalog_data');
const milestones = readTemplate('doosan_milestones_data');
const milestoneFile = JSON.parse(fs.readFileSync(path.join(root, 'data', 'doosan-milestones.json'), 'utf8'));
assert.deepEqual(milestones, milestoneFile, 'inline doosan_milestones_data matches data/doosan-milestones.json');
const debut = readTemplate('debut_records_data');
assert.equal(debut.players.length, 32, 'debut_records_data players');
assert.equal(debut.players.reduce((n, p) => n + p.records.length, 0), 256, 'debut_records_data records');

const kvFile = fs.readdirSync(path.join(root, 'data')).find(n => /^kv-metadata-[0-9a-f]{16}\.json$/.test(n));
assert.ok(kvFile, 'archive kv-metadata shard exists');
const kv = JSON.parse(fs.readFileSync(path.join(root, 'data', kvFile), 'utf8'));
const managedAwards = kv.find(row => row.key === 'bearstat_awards_v1').body;
assert.equal(managedAwards.length, 306, 'public archive awards');

function extractDecl(source, prefix) {
  const i = source.indexOf(prefix);
  assert.ok(i >= 0, `missing declaration ${prefix}`);
  let j = i + prefix.length;
  while (j < source.length && !'[{'.includes(source[j])) j++;
  const open = source[j];
  const close = open === '[' ? ']' : '}';
  let depth = 0, str = null, escp = false;
  for (; j < source.length; j++) {
    const c = source[j];
    if (str) {
      if (escp) escp = false;
      else if (c === '\\') escp = true;
      else if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { str = c; continue; }
    if (c === open) depth++;
    else if (c === close) { depth--; if (depth === 0) return source.slice(i, j + 1); }
  }
  throw Error(`unclosed ${prefix}`);
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const ctx = vm.createContext({ console });
for (const name of ['BEARS_HARU_BIRTHDAYS', 'BEAR_AWARD_CATEGORIES', 'MILESTONE_METRICS', 'CAREER_STEPS', 'SEASON_STREAK_METRICS', 'BEARS_COMPLETED_SEASON_GAMES', 'BEAR_BUILTIN_AWARDS', 'BEARS_ALUMNI_HISTORY']) {
  const decl = extractDecl(html, `const ${name}=`);
  vm.runInContext(`globalThis.${name}=${decl.slice(`const ${name}=`.length)};`, ctx);
}
const youngestDecl = extractDecl(html, 'const YOUNGEST_RECORDS=');
vm.runInContext(`globalThis.YOUNGEST_RECORDS=${youngestDecl.slice('const YOUNGEST_RECORDS='.length)};`, ctx);
const specialDecl = extractDecl(html, 'const SPECIAL_RECORDS=');
vm.runInContext(`globalThis.SPECIAL_RECORDS=${specialDecl.slice('const SPECIAL_RECORDS='.length)};`, ctx);

Object.assign(ctx, {
  jerseyData: () => jersey,
  jerseySeason: String(jersey.maxYear), jerseyRange: 'all', jerseyQuery: '', jerseyOpen: null, jerseyPlayerOpen: '',
  addedCareerPlayers: [], careerCatalog: () => catalog,
  S: x => String(x ?? ''), esc,
  jerseySVG: (number, name) => `<svg class="jersey-icon" data-jersey-number="${number}" data-jersey-name="${name}"></svg>`,
  BEAR_MANAGED_AWARDS: managedAwards,
  Repo: { all: () => [] },
  orderedStreakGames: () => [],
  completedGameValues: () => ({}),
  bearsArchivePlayerIsCurrent: () => false,
  TODAY: new Date('2026-12-28T15:59:40+09:00'),
  document: { getElementById: id => (id === 'doosan_milestones_data' ? { content: { textContent: JSON.stringify(milestones) } } : id === 'debut_records_data' ? { content: { textContent: JSON.stringify(debut) } } : null) }
});
vm.runInContext(extractDecl(html, 'function completedHistoryStats'), ctx);
vm.runInContext(extractDecl(html, 'function milestoneDisplay'), ctx);
vm.runInContext(extractDecl(html, 'function playerAwardRole'), ctx);
const scriptStart = html.indexOf('function jerseyAssignments(');
const scriptEnd = html.indexOf('function jerseyModalHTML(');
assert.ok(scriptStart > 0 && scriptEnd > scriptStart, 'jersey script block found');
vm.runInContext(html.slice(scriptStart, scriptEnd), ctx);

const pageFor = key => {
  vm.runInContext(`jerseyPlayerOpen=${JSON.stringify(key)}`, ctx);
  return ctx.jerseyPlayerView();
};
const profileFor = key => {
  const rows = ctx.jerseyPersonHistory(key);
  return { profile: ctx.playerArchiveProfile(key, rows), rows };
};
const awardTitles = key => { const { profile, rows } = profileFor(key); return Array.from(ctx.playerArchiveAwards(profile, rows), item => `${item.year} ${ctx.playerArchiveAwardLabel(item)}`); };
const careerTargets = key => { const { profile } = profileFor(key); return Array.from(ctx.playerArchiveCareerMilestones(profile), r => `${r.metric.key}:${r.target}`); };
const youngestRecords = key => { const { profile } = profileFor(key); return Array.from(ctx.playerArchiveYoungest(profile), r => `${r.scope}|${r.record}`); };
const upcomingTargets = key => { const { profile } = profileFor(key); return Array.from(ctx.playerArchiveUpcomingMilestones(profile), r => `${r.label}:${r.target}/${r.remnant}`); };

let checks = 0;
const ok = (label, fn) => { fn(); checks++; };

// 1. Eyebrow / route
ok('선수 페이지 eyebrow는 PLAYER ARCHIVE, 기존 #/numbers?player=… 경로는 그대로 동작한다', () => {
  const page = pageFor('김민석');
  assert.ok(page.includes('<p>PLAYER ARCHIVE</p>'), 'PLAYER ARCHIVE eyebrow');
  assert.equal(page.includes('NUMBER ARCHIVE'), false, '선수 페이지에 NUMBER ARCHIVE 없음');
  assert.ok(html.includes("const playerParam=routeParams.get('player'),numberParam=routeParams.get('number');"));
  assert.ok(html.includes("jerseyPlayerOpen=playerParam||'';jerseyPlayerFrom=null;jerseyOpen=numberParam!==null?numberParam:null;"));
  assert.ok(html.includes('if(jerseyPlayerOpen&&jerseyPersonHistory(jerseyPlayerOpen).length)return jerseyPlayerView()+jerseyModalHTML();'));
  // 번호 모달의 NUMBER ARCHIVE 표기는 유지
  assert.ok(html.includes('<p>NUMBER ARCHIVE</p><h2 id="jersey-dialog-title">'));
});

// 2. Header / profile — 김민석
ok('김민석: 생년월일·만 나이, 2025–현재(헤더·카드 일치), 개인기록 보기 버튼, 수상 1건', () => {
  const page = pageFor('김민석');
  assert.ok(page.includes('<h1>김민석</h1>'));
  assert.ok(page.includes('1개 번호 · 2025–현재'), 'header summary uses 현재');
  assert.equal(page.includes('2025–2026'), false, '헤더/카드의 2025–현재와 2025–2026 불일치 제거');
  assert.ok(page.includes('<b>No. 2</b><span>2025–현재</span>'), 'card period matches header');
  assert.ok(page.includes('생년월일') && page.includes('2004.05.09<small>만 22세</small>'));
  assert.ok(page.includes('두산 활동 연도') && page.includes('<span class="pa-value">2025–현재</span>'));
  assert.ok(page.includes('data-player-archive-records="김민석" data-player-archive-role="hitter"'), '개인기록 보기 link');
  assert.ok(page.includes('개인기록 보기'));
  assert.ok(page.includes('<h2>수상 내역</h2><span>1건</span>'));
  assert.ok(page.includes('월간 캡스플레이 9~10월'));
  assert.equal(page.includes('<h2>달성 기록</h2>'), false, 'Repr 빈 휴식: 달성 기록 없음');
  assert.ok(page.includes('<h2>첫 기록</h2>'), '김민석 첫 기록 섹션');
  // 개인기록 보기 버튼 → 개인기록의 선수 상세 시트로 이동
  assert.ok(html.includes("const archiveRecord=event.target.closest('[data-player-archive-records]');if(archiveRecord){event.preventDefault();event.stopPropagation();desktopOpenRecords(archiveRecord.dataset.playerArchiveRecords,archiveRecord.dataset.playerArchiveRole);return;}"));
});

// 3. 양의지 — full layout
ok('양의지: 15건 수상, 통산 10항목, 다음 6항목, 생년월일 1987.06.05 만 39세', () => {
  const page = pageFor('양의지');
  assert.ok(page.includes('<h1>양의지</h1>'));
  assert.ok(page.includes('2개 번호 · 2006–현재'));
  assert.ok(page.includes('1987.06.05<small>만 39세</small>'));
  assert.ok(page.includes('<h2>수상 내역</h2><span>15건</span>'));
  assert.ok(page.includes('포수 골든글러브') && page.includes('한국시리즈 MVP') && page.includes('<b>타격왕</b><span class="pa-val">0.337</span>'));
  assert.deepEqual(awardTitles('양의지').length, 15);
  assert.ok(page.includes('<h2>달성 기록</h2><span>특별 4 · 베어스 통산 10 · 다음 6</span>'));
  assert.ok(page.includes('<h3 class="pa-subhead">역대 · 최초 · 최다 기록</h3>'));
  assert.ok(page.includes('포수 최고령 통산 2000안타') && page.includes('포수 최고령 통산 300홈런'));
  const specialList = page.slice(page.indexOf('data-player-special'), page.indexOf('</ul>', page.indexOf('data-player-special')));
  assert.ok(specialList.length > 0 && specialList.includes('포수 최고령 통산 2000안타'));
  assert.equal(specialList.includes('↗'), false, 'special record source row hidden');
  assert.equal(specialList.includes('출처:'), false, 'special record source label hidden');
  assert.equal(specialList.includes('href="http'), false, 'special record source link hidden');
  assert.ok(page.includes('<h2>첫 기록</h2>') && page.includes('2007.07.21'));
  assert.ok(page.includes('<h3 class="pa-subhead">베어스 통산 달성 기록<small>OB·두산 소속 누적</small></h3>'));
  assert.equal(page.includes('<h3 class="pa-subhead">통산 달성 기록'), false, '구 통산 달성 기록 라벨 제거');
  assert.ok(page.includes('1,400 안타') && page.includes('2,200 루타') && page.includes('600 4사구'));
  assert.equal(page.includes('<h3 class="pa-subhead">최연소 기록'), false, '양의지에게 최연소 기록 섹션 없음');
  assert.ok(page.includes('<h3 class="pa-subhead">다음 달성 기록'));
  assert.ok(page.includes('<b>2,100 경기출장</b>') && page.includes('3 경기 남음'));
  assert.ok(page.includes('현재 2,097 경기'));
  assert.ok(page.includes('14개 남음') && page.includes('현재 986개'));
  assert.deepEqual(careerTargets('양의지'), ['hit:1400', 'd2:240', 'hr:170', 'rbi:700', 'runs:600', 'g:1400', 'bb:400', 'fourBalls:600', 'hbp:120', 'tb:2200']);
  assert.deepEqual(upcomingTargets('양의지'), ['경기출장:2100/3', '득점:1000/14', '안타:2100/21', '타점:1300/26', '홈런:350/45', '루타:3500/111']);
});

// 4. 박지훈 — transferred player
ok('박지훈(이적): 2020–2026, –현재 없음, 수상 1건·통산 100경기, 다음/최연소 없음', () => {
  const page = pageFor('박지훈');
  assert.ok(page.includes('<h1>박지훈</h1>'));
  assert.ok(page.includes('4개 번호 · 2020–2026'));
  assert.equal(/[–~]현재/.test(page), false, '박지훈에게 –현재 표시 없음');
  assert.ok(page.includes('2000.09.07<small>만 26세</small>'));
  assert.ok(page.includes('<h2>수상 내역</h2><span>1건</span>') && page.includes('리얼글러브 퓨처스리그 우수선수상'));
  assert.ok(page.includes('<h2>달성 기록</h2><span>베어스 통산 1</span>'));
  assert.ok(page.includes('<b>100 경기</b>') && page.includes('<span>2025년</span>'));
  assert.equal(page.includes('<h3 class="pa-subhead">다음 달성 기록'), false);
  assert.equal(page.includes('<h3 class="pa-subhead">최연소 기록'), false);
  assert.deepEqual(careerTargets('박지훈'), ['g:100']);
  assert.deepEqual(upcomingTargets('박지훈'), []);
  assert.deepEqual(youngestRecords('박지훈'), []);
});

// 5. 김택연 — 최연소 세이브 + 통산 + 다음
ok('김택연: 최연소 10세이브·전구단 상대 세이브(KBO 1위), 통산 40세이브 등 4항목, 다음 50세이브 3개 남음, 수상 5건', () => {
  const page = pageFor('김택연');
  assert.ok(page.includes('<h1>김택연</h1>'));
  assert.ok(page.includes('<h2>달성 기록</h2><span>특별 2 · 최연소 2 · 베어스 통산 4 · 다음 1</span>'));
  assert.ok(page.includes('고졸 신인 최다 세이브') && page.includes('KBO 신인상 최다 득표'));
  assert.ok(page.includes('<h2>첫 기록</h2><span>5건 · 기준 2026.10.12</span>'));
  assert.ok(page.includes('<h3 class="pa-subhead">최연소 기록'));
  assert.ok(page.includes('<span class="pa-tag">KBO 1위</span><b>최연소 10세이브</b><span class="pa-young-age">19세 1개월 20일</span>'));
  assert.ok(page.includes('<b>최연소 전구단 상대 세이브</b>'));
  assert.ok(page.includes('기준 2026.12.18'));
  assert.ok(page.includes('<b>40 세이브</b>') && page.includes('<b>100 탈삼진</b>') && page.includes('<b>100 경기 등판</b>') && page.includes('<b>100 이닝</b>'));
  assert.ok(page.includes('<b>50 세이브</b>') && page.includes('현재 47개') && page.includes('3개 남음'));
  assert.ok(page.includes('<h2>수상 내역</h2><span>5건</span>'));
  assert.deepEqual(careerTargets('김택연'), ['s:40', 'strikeouts:100', 'g:100', 'ipOuts:300']);
  assert.deepEqual(youngestRecords('김택연'), ['kbo|최연소 10세이브', 'kbo|최연소 전구단 상대 세이브']);
  assert.deepEqual(upcomingTargets('김택연'), ['세이브:50/3']);
});

ok('홍민규: 구단 최연소 세이브(18세 7개월 13일) — 수상 없음 섹션 숨김', () => {
  const page = pageFor('홍민규');
  assert.ok(page.includes('최연소 세이브'));
  assert.ok(page.includes('<span class="pa-tag pa-tag-bears">구단 최연소</span>'));
  assert.ok(page.includes('18세 7개월 13일'));
  assert.equal(page.includes('<h2>수상 내역</h2>'), false);
  assert.deepEqual(youngestRecords('홍민규'), ['bears|최연소 세이브']);
});

// 6. Awards filtering (Doosan only, no coaches/amateurs, homonyms guarded)
ok('수상 내역: 동명이인·코치·아마추어·다른 구단 시절을 거르고 두산 소속 수상만 남긴다', () => {
  assert.deepEqual(awardTitles('김동주|hitter|98218'), ['2009 준PO MVP', '2008 3루수 골든글러브', '2007 3루수 골든글러브', '2007 출루율왕', '2003 지명타자 골든글러브', '2003 타격왕', '2000 3루수 골든글러브']);
  assert.deepEqual(awardTitles('김동주|pitcher|51230'), ['2022 리얼글러브 퓨처스리그 우수선수상']);
  assert.equal(awardTitles('정재훈').length, 4, '정재훈 선수 수상 4건');
  assert.equal(awardTitles('정재훈').some(t => t.includes('지도자상')), false, '지도자상(코치) 제외');
  assert.deepEqual(awardTitles('김태형'), [], '감독상만 있는 김태형은 수상 내역 없음');
  assert.deepEqual(awardTitles('김대한'), [], '2018 아마추어 MVP는 두산 소속 수상이 아님');
  assert.deepEqual(awardTitles('제환유'), ['2026 리얼글러브 퓨처스리그 우수선수상']);
  assert.equal(awardTitles('김현수').length, 12, '김현수(1988) 수상 12건');
  assert.deepEqual(awardTitles('김현수').filter(t => t.startsWith('2015 ')).length, 2);
  assert.equal(awardTitles('홍성흔').length, 6);
  assert.equal(awardTitles('장원준').length, 4, '장원준 투수 수상 4건');
  assert.equal(awardTitles('김재환').length, 11);
  assert.deepEqual(awardTitles('박건우'), ['2017 조아제약 프로야구대상 헤포스상', '2016 플레이어스 초이스 기량발전상']);
  assert.deepEqual(awardTitles('스캇 프록터'), ['2012 세이브 포인트 1위 · 비공식 · 공동 1위']);
  assert.equal(awardTitles('양의지').filter(t => t.startsWith('2019 ') || t.startsWith('2020 ') || t.startsWith('2021 ') || t.startsWith('2022 ')).length, 0, 'NC 시절 연도 없음');
});

// 7. Homonym birthday guards
ok('동명이인: 김동주(타자 1976.02.03 / 투수 2002.02.14), 김현수(1988.01.12), 정재훈(1980.01.01)', () => {
  assert.ok(pageFor('김동주|hitter|98218').includes('1976.02.03'));
  assert.ok(pageFor('김동주|hitter|98218').includes('1개 번호 · 1998–2014'));
  assert.ok(pageFor('김동주|pitcher|51230').includes('2002.02.14'));
  assert.ok(pageFor('김현수').includes('1988.01.12'));
  assert.equal(pageFor('김현수').includes('1984.01.19'), false);
  assert.ok(pageFor('정재훈').includes('1980.01.01'));
  assert.equal(pageFor('정재훈').includes('1981.05.06'), false);
  assert.equal(ctx.playerArchiveBirthHTML(ctx.BEARS_HARU_BIRTHDAYS.find(x => x.n === '이병현')), '02.22<small>출생연도 미확인</small>');
  assert.equal(ctx.playerArchiveAge('0001-02-22'), null);
});

// 8. Empty sections hidden
ok('천현재: 수상·달성 기록 모두 비어 두 섹션을 숨기고, –현재 표시 없음', () => {
  const page = pageFor('천현재');
  assert.ok(page.includes('<h1>천현재</h1>'));
  assert.ok(page.includes('5개 번호 · 2022–2026'));
  assert.equal(/[–~]현재/.test(page), false);
  assert.equal(page.includes('>현재<'), false);
  assert.equal(page.includes('<h2>수상 내역</h2>'), false);
  assert.equal(page.includes('<h2>달성 기록</h2>'), false);
  assert.equal(page.includes('data-player-debut'), false, '천현재 데뷔·첫 기록 섹션 숨김');
  assert.equal(page.includes('<h2>첫 기록</h2>'), false);
  assert.equal(page.includes('data-player-profile'), true);
  assert.ok(page.includes('1999.07.05<small>만 27세</small>'));
});

// 9. Misc data edges
ok('개인기록 링크는 경력 기록이 있는 선수에게만, 다음 달성 기록은 playerId로만 매칭', () => {
  assert.ok(pageFor('김민석').includes('data-player-archive-records="김민석"'));
  const bongsu = pageFor('김봉수');
  assert.equal(bongsu.includes('data-player-archive-records'), false);
  assert.ok(bongsu.includes('생년월일') && bongsu.includes('1979.08.19<small>만 47세</small>'), '김봉수 PLAYER ARCHIVE 생년월일·만 나이');
  assert.deepEqual(Array.from(profileFor('김봉수').profile.birthday.y), [1996, 1997, 1998, 1999], '김봉수 생일 연도는 OB 시절만(현역 알림 없음)');
  assert.deepEqual(upcomingTargets('김민석'), [], '김민석은 doosan-milestones에 없음');
  const { profile } = profileFor('김동주|hitter|98218');
  assert.equal(profile.pid, '98218');
  const hitter = pageFor('김동주|hitter|98218');
  assert.equal(hitter.includes('리얼글러브 퓨처스리그 우수선수상'), false, '김동주 투수 수상이 타자 페이지에 새지 않음');
  assert.equal(hitter.includes('No. 41'), false);
  assert.ok(hitter.includes('구단 통산 최다 타점') && hitter.includes('구단 통산 최다 2루타'), '김동주 타자 특별 기록');
  const pitcher = pageFor('김동주|pitcher|51230');
  assert.equal(pitcher.includes('data-player-special'), false, '동명이인 투수 김동주에게 타자 특별 기록이 새지 않음');
  assert.equal(pitcher.includes('구단 통산 최다 타점'), false);
});

console.log(`PLAYER ARCHIVE (선수 아카이브): ${checks} checks passed`);
