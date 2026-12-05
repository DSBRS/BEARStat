const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// 모든 인라인 스크립트가 문법 오류 없이 파싱되는지 먼저 확인한다.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

const S = x => String(x ?? '');
const ctx = vm.createContext({ S });
const start = html.indexOf('const NAVER_SERIES_PREFIX=');
const end = html.indexOf('function detail(e){');
assert.ok(start > 0 && end > start, 'naverGameVideoUrl block not found');
vm.runInContext(html.slice(start, end), ctx);
const url = ctx.naverGameVideoUrl;
const NAVER = 'https://m.sports.naver.com/game/';

let checks = 0;
const eq = (label, event, expected) => {
  assert.equal(url(event), expected, label);
  checks++;
};

// 정규시즌·시범경기: 2015년 이하 접미사 없음, 2016년부터 연도 4자리.
eq('2007 정규시즌은 링크 없음', { type: 'kbo', date: '2007-06-23', kboGameId: '20070623HTOB0' }, '');
eq('2008 정규시즌', { type: 'kbo', date: '2008-06-21', kboGameId: '20080621OBHT0' }, NAVER + '20080621OBHT0/video');
eq('2009 정규시즌', { type: 'kbo', date: '2009-06-25', kboGameId: '20090625OBLT0' }, NAVER + '20090625OBLT0/video');
eq('2010 정규시즌', { type: 'kbo', date: '2010-06-25', kboGameId: '20100625HTOB0' }, NAVER + '20100625HTOB0/video');
eq('2015 정규시즌', { type: 'kbo', date: '2015-06-12', kboGameId: '20150612NCOB0' }, NAVER + '20150612NCOB0/video');
eq('2016 정규시즌', { type: 'kbo', date: '2016-06-21', kboGameId: '20160621KTOB0' }, NAVER + '20160621KTOB02016/video');
eq('2023 정규시즌', { type: 'kbo', date: '2023-06-25', kboGameId: '20230625OBWO0' }, NAVER + '20230625OBWO02023/video');
eq('2024 정규시즌', { type: 'kbo', date: '2024-06-12', kboGameId: '20240612HHOB0' }, NAVER + '20240612HHOB02024/video');
eq('2025 정규시즌', { type: 'kbo', date: '2025-06-14', kboGameId: '20250614WOOB0' }, NAVER + '20250614WOOB02025/video');
eq('2026 정규시즌', { type: 'kbo', date: '2026-06-25', kboGameId: '20260625OBHH0' }, NAVER + '20260625OBHH02026/video');
eq('2026 시범경기는 정규시즌 규칙', { type: 'kbo', date: '2026-03-12', kboGameId: '20260312KTLT0', stage: '시범경기', kbo: { seriesId: 1 } }, NAVER + '20260312KTLT02026/video');

// 포스트시즌: kbo.seriesId(3 준PO / 4 WC / 5 PO / 7 KS)로 접두어를 정한다.
const post = (year, date, kboGameId, seriesId, stage) => ({ type: 'kbo', date, kboGameId, stage, kbo: { seriesId } });
eq('2010 준플레이오프(연도 접미사 있음)', post('2010', '2010-09-29', '20100929LTOB0', 3, '한국시리즈'), NAVER + '33330929LTOB02010/video');
eq('2010 플레이오프', post('2010', '2010-10-07', '20101007OBSS0', 5, '플레이오프'), NAVER + '55551007OBSS0/video');
eq('2012 준플레이오프', post('2012', '2012-10-08', '20121008LTOB0', 3, '한국시리즈'), NAVER + '33331008LTOB0/video');
eq('2013 준플레이오프', post('2013', '2013-10-08', '20131008OBWO0', 3, '한국시리즈'), NAVER + '33331008OBWO0/video');
eq('2013 한국시리즈', post('2013', '2013-10-24', '20131024OBSS0', 7, '한국시리즈'), NAVER + '77771024OBSS0/video');
eq('2015 준플레이오프', post('2015', '2015-10-10', '20151010WOOB0', 3, '한국시리즈'), NAVER + '33331010WOOB0/video');
eq('2015 플레이오프', post('2015', '2015-10-18', '20151018OBNC0', 5, '플레이오프'), NAVER + '55551018OBNC0/video');
eq('2015 한국시리즈(연도 접미사 있음)', post('2015', '2015-10-26', '20151026OBSS0', 7, '한국시리즈'), NAVER + '77771026OBSS02015/video');
eq('2016 한국시리즈', post('2016', '2016-10-29', '20161029NCOB0', 7, '한국시리즈'), NAVER + '77771029NCOB02016/video');
eq('2017 플레이오프', post('2017', '2017-10-17', '20171017NCOB0', 5, '플레이오프'), NAVER + '55551017NCOB02017/video');
eq('2017 한국시리즈', post('2017', '2017-10-25', '20171025OBHT0', 7, '한국시리즈'), NAVER + '77771025OBHT02017/video');
eq('2018 한국시리즈', post('2018', '2018-11-04', '20181104SKOB0', 7, '한국시리즈'), NAVER + '77771104SKOB02018/video');
eq('2019 한국시리즈', post('2019', '2019-10-22', '20191022WOOB0', 7, '한국시리즈'), NAVER + '77771022WOOB02019/video');
eq('2020 준플레이오프', post('2020', '2020-11-04', '20201104LGOB0', 3, '한국시리즈'), NAVER + '33331104LGOB02020/video');
eq('2020 플레이오프', post('2020', '2020-11-09', '20201109OBKT0', 5, '플레이오프'), NAVER + '55551109OBKT02020/video');
eq('2020 한국시리즈', post('2020', '2020-11-24', '20201124OBNC0', 7, '한국시리즈'), NAVER + '77771124OBNC02020/video');
eq('2021 와일드카드', post('2021', '2021-11-01', '20211101WOOB0', 4, '와일드카드'), NAVER + '44441101WOOB02021/video');
eq('2021 준플레이오프', post('2021', '2021-11-04', '20211104OBLG0', 3, '한국시리즈'), NAVER + '33331104OBLG02021/video');
eq('2021 플레이오프', post('2021', '2021-11-09', '20211109OBSS0', 5, '플레이오프'), NAVER + '55551109OBSS02021/video');
eq('2021 한국시리즈', post('2021', '2021-11-14', '20211114OBKT0', 7, '한국시리즈'), NAVER + '77771114OBKT02021/video');
eq('2023 와일드카드', post('2023', '2023-10-19', '20231019OBNC0', 4, '와일드카드'), NAVER + '44441019OBNC02023/video');
eq('2024 와일드카드', post('2024', '2024-10-03', '20241003KTOB0', 4, '와일드카드'), NAVER + '44441003KTOB02024/video');
eq('2026 와일드카드', post('2026', '2026-10-14', '20261014OBLG0', 4, '와일드카드'), NAVER + '44441014OBLG02026/video');
eq('2026 와일드카드 2차전', post('2026', '2026-10-15', '20261015OBLG0', 4, '와일드카드'), NAVER + '44441015OBLG02026/video');

// seriesId가 없던 옛 기록은 stage 이름으로 접두어를 고른다.
eq('seriesId 없음 · 한국시리즈', { type: 'kbo', date: '2019-10-22', kboGameId: '20191022WOOB0', stage: '한국시리즈' }, NAVER + '77771022WOOB02019/video');
eq('seriesId 없음 · 와일드카드', { type: 'kbo', date: '2026-10-14', kboGameId: '20261014OBLG0', stage: '와일드카드' }, NAVER + '44441014OBLG02026/video');

// 링크를 만들 수 없는 경우.
eq('KBO가 아닌 경기(퓨처스)', { type: 'futures', date: '2026-06-25', kboGameId: '20260625OBHH0' }, '');
eq('KBO가 아닌 경기(교육리그)', { type: 'edu', date: '2026-06-25', kboGameId: '20260625OBHH0' }, '');
eq('경기 ID 없음(1982~2000 아카이브)', { type: 'kbo', date: '1995-06-25', opp: 'OB' }, '');
eq('경기 ID 형식 오류', { type: 'kbo', date: '2016-06-25', kboGameId: '20160625' }, '');
eq('날짜 범위 밖 ID', { type: 'kbo', date: '1977-06-25', kboGameId: '19770625OBHH0' }, '');
eq('네이버 접두어가 이미 붙은 ID는 만들지 않음', { type: 'kbo', date: '2015-10-26', kboGameId: '77771026OBSS02015', kbo: { seriesId: 7 } }, '');

// 화면 연결: 점수 아래 버튼 묶음, 새 창·보안 속성. 2024년부터는 네이버 대신 티빙·베어스TV 버튼을 쓴다.
const detailSrc = html.slice(html.indexOf('function detail(e){'), html.indexOf('function gamePitchingTable(e){'));
assert.ok(/const videoLinks=\(fin&&!isCancelled\(e\)\)\?gameVideoLinks\(e\):\[\]/.test(detailSrc), '종료·비취소 경기만 링크');
assert.ok(detailSrc.includes('class="game-video-links"'), '버튼 묶음 컨테이너');
assert.ok(detailSrc.includes('class="game-video-link"'), 'game-video-link 클래스');
assert.ok(detailSrc.includes('target="_blank"'), '새 창으로 열기');
assert.ok(detailSrc.includes('rel="noopener noreferrer"'), 'rel 보안 속성');
assert.ok(detailSrc.indexOf('class="game-video-links"') < detailSrc.indexOf('class="game-video-link"'), '.big2 아래 버튼 묶음');
assert.ok(html.includes("label:'네이버에서 하이라이트 보기'"), '2023년 이하 네이버 문구');
assert.ok(!html.includes('네이버에서 경기 영상 보기'), '2024년 이후 네이버 버튼 없음');
checks += 7;

console.log(`naver video link: ${checks} checks passed`);
