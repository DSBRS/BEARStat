const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// 인라인 스크립트 문법 검사(다른 테스트와 같은 방식).
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

const S = x => String(x ?? '');
const ctx = vm.createContext({ S });
const start = html.indexOf('const NAVER_SERIES_PREFIX=');
const end = html.indexOf('function detail(e){');
assert.ok(start > 0 && end > start, 'video link block not found');
vm.runInContext(html.slice(start, end), ctx);
const links = ctx.gameVideoLinks;
const code = ctx.tvingGameCode;
const TVING = 'https://www.tving.com/contents/';
const YT = 'https://www.youtube.com/watch?v=';
const GAME = 'https://www.tving.com/sports/game/';
const NAVER = 'https://m.sports.naver.com/game/';

let checks = 0;
const kbo = (date, kboGameId, extra = {}) => ({ type: 'kbo', date, kboGameId, ...extra });
const same = (label, event, expected) => {
  assert.equal(JSON.stringify(links(event)), JSON.stringify(expected), label);
  checks++;
};

// 2026 승리 경기 + 베어스TV 하이라이트: 베어스TV 하이라이트 + 티빙 전체보기(2개, 네이버 없음).
same('2026 승리·베어스TV 있음', kbo('2026-06-25', '20260625OBHH0'), [
  { label: '베어스티비 하이라이트', href: YT + '3eOnhvoOITY' },
  { label: '티빙 전체보기', href: TVING + 'SB0000109219' },
]);

// 2026 패배 경기(베어스TV 없음): 티빙 하이라이트 + 티빙 전체보기(2개, 네이버 없음).
same('2026 패배·베어스TV 없음', kbo('2026-03-28', '20260328OBNC0'), [
  { label: '티빙 하이라이트', href: TVING + 'SB0000080563' },
  { label: '티빙 전체보기', href: TVING + 'SB0000080598' },
]);

// 2024 와일드카드: 다시보기 클립이 없어 전체보기는 티빙 경기 영상 페이지로 대체(포스트시즌 접두어 4444).
same('2024 와일드카드(다시보기 없음)', kbo('2024-10-03', '20241003KTOB0', { stage: '와일드카드', kbo: { seriesId: 4 } }), [
  { label: '티빙 하이라이트', href: TVING + 'SB0000023123' },
  { label: '티빙 전체보기', href: GAME + '44441003KTOB02024/video' },
]);

// 2024 시범경기 하이라이트만 있는 경기도 2개 버튼(전체보기 → 경기 페이지).
same('2024 시범경기(하이라이트만)', kbo('2024-03-15', '20240315HTOB0', { stage: '시범경기' }), [
  { label: '티빙 하이라이트', href: TVING + 'SB0000000019' },
  { label: '티빙 전체보기', href: GAME + '20240315HTOB02024/video' },
]);

// 매핑에 없는 2024년 이후 경기: gameCode 규칙으로 티빙 경기 페이지 링크만 만든다.
same('2027 신규 경기 fallback', kbo('2027-04-05', '20270405OBHH0'), [
  { label: '티빙 하이라이트', href: GAME + '20270405OBHH02027/video' },
]);
same('2024 매핑 없는 경기 fallback', kbo('2024-03-09', '20240309WOOB0', { stage: '시범경기' }), [
  { label: '티빙 하이라이트', href: GAME + '20240309WOOB02024/video' },
]);

// 2023년 이하: 기존 네이버 하이라이트 버튼 1개만.
same('2016 정규시즌', kbo('2016-06-21', '20160621KTOB0'), [
  { label: '네이버에서 하이라이트 보기', href: NAVER + '20160621KTOB02016/video' },
]);
same('2023 정규시즌', kbo('2023-06-25', '20230625OBWO0'), [
  { label: '네이버에서 하이라이트 보기', href: NAVER + '20230625OBWO02023/video' },
]);
same('2023 와일드카드', kbo('2023-10-19', '20231019OBNC0', { stage: '와일드카드', kbo: { seriesId: 4 } }), [
  { label: '네이버에서 하이라이트 보기', href: NAVER + '44441019OBNC02023/video' },
]);
same('2007 정규시즌은 버튼 없음', kbo('2007-06-23', '20070623HTOB0'), []);
// 퓨처스리그(2026): 티빙 하이라이트·다시보기가 있는 22경기에만 버튼 두 개를 단다.
same('2026 퓨처스 영상 있는 경기', { type: 'futures', date: '2026-09-14', kboGameId: '20260914SKOB0' }, [
  { label: '티빙 하이라이트', href: TVING + 'E004626895' },
  { label: '티빙 전체보기', href: TVING + 'E004626887' },
]);
same('2026 퓨처스 영상 있는 경기(원정)', { type: 'futures', date: '2026-05-23', kboGameId: '20260523LTOB0' }, [
  { label: '티빙 하이라이트', href: TVING + 'E004561442' },
  { label: '티빙 전체보기', href: TVING + 'E004561439' },
]);
// 영상이 없는 퓨처스 경기: 빈 경기 페이지 링크를 만들지 않고 버튼을 숨긴다.
same('2026 퓨처스 영상 없는 경기', { type: 'futures', date: '2026-03-20', kboGameId: '20260320OBLG0' }, []);
same('2025 퓨처스 영상 있는 경기(하이라이트만)', { type: 'futures', date: '2025-08-14', kboGameId: '20250814OBLT0' }, [
  { label: '티빙 하이라이트', href: TVING + 'E004412718' },
]);
same('2025 퓨처스 영상 있는 경기 2', { type: 'futures', date: '2025-03-26', kboGameId: '20250326OBHH0' }, [
  { label: '티빙 하이라이트', href: TVING + 'E004338678' },
]);
same('2025 퓨처스 영상 없는 경기', { type: 'futures', date: '2025-03-14', kboGameId: '20250314LGOB0' }, []);
same('KBO가 아닌 경기(교육리그)', { type: 'edu', date: '2026-06-25', kboGameId: '20260625OBHH0' }, []);

// gameCode 규칙(정규·시범은 ID+연도, 포스트시즌은 접두어).
assert.equal(code(kbo('2026-06-25', '20260625OBHH0')), '20260625OBHH02026');
assert.equal(code(kbo('2026-10-14', '20261014OBLG0', { stage: '와일드카드' })), '44441014OBLG02026');
assert.equal(code(kbo('2026-10-20', '20261020HTLG0', { stage: '준플레이오프' })), '33331020HTLG02026');
assert.equal(code(kbo('2026-10-30', '20261030SSHT0', { stage: '플레이오프' })), '55551030SSHT02026');
assert.equal(code(kbo('2026-11-08', '20261108KTSS0', { stage: '한국시리즈' })), '77771108KTSS02026');
assert.equal(code(kbo('2024-01-01', 'bad-id')), '');
checks += 6;

// 내장 맵 자체 점검: 461경기, 2024~2026, 베어스TV 항목은 항상 전체보기와 짝, 버튼 중복 없음.
const map = vm.runInContext('VIDEO_LINKS_2024_2026', ctx);
const keys = Object.keys(map);
assert.ok(keys.length >= 461, `매핑 ${keys.length}경기`);
assert.ok(keys.every(k => /^\d{8}[A-Z]{4}\d$/.test(k) && +k.slice(0, 4) >= 2024 && +k.slice(0, 4) <= 2026), '맵 키 형식·연도');
let btvGames = 0, tvingHl = 0, replay = 0;
for (const key of keys) {
  const [hl, rp, btv] = map[key];
  assert.ok(hl && /^SB\d+$/.test(hl), `${key} 하이라이트 코드`);
  if (rp) { replay++; assert.ok(/^SB\d+$/.test(rp), `${key} 다시보기 코드`); }
  if (btv) { btvGames++; assert.ok(rp, `${key} 베어스TV는 전체보기와 짝`); assert.ok(/^[\w-]{11}$/.test(btv), `${key} 유튜브 ID`); }
  const out = links(kbo(key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8), key));
  assert.ok(out.length >= 1 && out.length <= 2, `${key} 버튼 ${out.length}개`);
  assert.equal(new Set(out.map(l => l.href)).size, out.length, `${key} 중복 링크 없음`);
  assert.ok(out.every(l => l.href.startsWith('https://')), `${key} https`);
  assert.ok(out.every(l => !l.label.includes('네이버')), `${key} 2024년 이후 네이버 없음`);
  if (btv) assert.ok(out.some(l => l.label === '베어스티비 하이라이트' && l.href === YT + btv), `${key} 베어스TV 링크`);
  else assert.equal(out[0].label, '티빙 하이라이트', `${key} 티빙 하이라이트`);
  if (rp) assert.ok(out.some(l => l.href === TVING + rp), `${key} 전체보기 링크`);
  tvingHl++;
}
checks += 5;

// 퓨처스 매핑 자체 점검: 22경기, 2026년, 게임 기록(futures_game_records)에 실제로 있는 경기만,
// 클립 코드 형식·버튼 중복·영상 없는 경기 숨김까지 확인한다.
const futuresMap = vm.runInContext('FUTURES_VIDEO_LINKS_2026', ctx);
const futuresKeys = Object.keys(futuresMap);
const futuresFile = fs.readdirSync(path.join(root, 'data')).find(f => /^futures_game_records-2026-.+\.json$/.test(f));
assert.ok(futuresFile, '2026 퓨처스 기록 파일');
const futuresRecords = JSON.parse(fs.readFileSync(path.join(root, 'data', futuresFile), 'utf8'));
const futuresIds = new Set(futuresRecords.map(r => r.game_id));
assert.ok(futuresKeys.length >= 22, `휴처스 매핑 ${futuresKeys.length}경기`);
assert.ok(futuresKeys.every(k => /^\d{8}[A-Z]{4}\d$/.test(k) && k.startsWith('2026')), '휴처스 키 형식·연도');
assert.ok(futuresKeys.every(k => futuresIds.has(k)), '휴처스 매핑 키는 실제 경기 기록과 일치');
for (const key of futuresKeys) {
  const [hl, rp] = futuresMap[key];
  assert.ok(/^E\d{9}$/.test(hl), `${key} 휴처스 하이라이트 코드`);
  assert.ok(/^E\d{9}$/.test(rp), `${key} 휴처스 다시보기 코드`);
  const out = links({ type: 'futures', date: key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8), kboGameId: key });
  assert.equal(out.length, 2, `${key} 휴처스 버튼 2개`);
  assert.equal(out[0].label, '티빙 하이라이트', `${key} 하이라이트 라벨`);
  assert.equal(out[1].label, '티빙 전체보기', `${key} 전체보기 라벨`);
  assert.equal(new Set(out.map(l => l.href)).size, 2, `${key} 휴처스 중복 링크 없음`);
}
const futuresHidden = futuresRecords.filter(r => !futuresMap[r.game_id]);
assert.ok(futuresHidden.length === futuresRecords.length - futuresKeys.length, '휴처스 나머지 경기는 매핑 없음');
assert.ok(futuresHidden.every(r => links({ type: 'futures', date: r.date, kboGameId: r.game_id }).length === 0), '영상 없는 휴처스 경기는 버튼 없음');
checks += 6;

// 2025 퓨처스 매핑 자체 점검: 18경기, 2025년, 2025 아카이브에 실제로 있는 종료 경기만, 하이라이트 1개 버튼.
const futuresMap2025 = vm.runInContext('FUTURES_VIDEO_LINKS_2025', ctx);
const futuresKeys2025 = Object.keys(futuresMap2025);
const futuresFile2025 = fs.readdirSync(path.join(root, 'data')).find(f => /^futures_game_records-2025-[a-f0-9]{16}\.json$/.test(f));
assert.ok(futuresFile2025, '2025 퓨처스 기록 파일');
const futuresRecords2025 = JSON.parse(fs.readFileSync(path.join(root, 'data', futuresFile2025), 'utf8'));
const futuresById2025 = new Map(futuresRecords2025.map(r => [r.game_id, r]));
assert.equal(futuresKeys2025.length, 18, `2025 휴처스 매핑 ${futuresKeys2025.length}경기`);
assert.ok(futuresKeys2025.every(k => /^\d{8}[A-Z]{4}\d$/.test(k) && k.startsWith('2025')), '2025 휴처스 키 형식·연도');
assert.ok(futuresKeys2025.every(k => futuresById2025.has(k) && futuresById2025.get(k).body.status === 'final'), '2025 휴처스 매핑 키는 실제 종료 경기와 일치');
for (const key of futuresKeys2025) {
  const [hl, rp] = futuresMap2025[key];
  assert.ok(/^E\d{9}$/.test(hl), `${key} 2025 휴처스 하이라이트 코드`);
  assert.ok(!rp, `${key} 2025 휴처스는 다시보기 없음`);
  const out = links({ type: 'futures', date: key.slice(0, 4) + '-' + key.slice(4, 6) + '-' + key.slice(6, 8), kboGameId: key });
  assert.equal(out.length, 1, `${key} 2025 휴처스 버튼 1개`);
  assert.equal(out[0].label, '티빙 하이라이트', `${key} 하이라이트 라벨`);
  assert.equal(out[0].href, TVING + hl, `${key} 하이라이트 링크`);
}
checks += 7;

// 화면 연결: 버튼 묶음(줄바꿈) 안에 넣고, 취소 경기에서는 링크를 만들지 않는다.
const detailSrc = html.slice(html.indexOf('function detail(e){'), html.indexOf('function gamePitchingTable(e){'));
assert.ok(/const videoLinks=\(fin&&!isCancelled\(e\)\)\?gameVideoLinks\(e\):\[\]/.test(detailSrc), '종료·비취소 경기만 링크');
assert.ok(detailSrc.includes('class="game-video-links"'), '버튼 묶음 컨테이너');
assert.ok(detailSrc.indexOf('isCancelled(e)') < detailSrc.indexOf('gameVideoLinks(e)'), '취소 경기는 먼저 반환');
assert.ok(/\.game-video-links\{[^}]*display:flex[^}]*flex-wrap:wrap[^}]*gap:6px/.test(html), 'flex-wrap·gap');
assert.ok(/\.game-video-link\{[^}]*border-radius:999px[^}]*var\(--navy\)/.test(html), '기존 버튼 스타일 유지');
assert.ok(!html.includes('네이버에서 경기 영상 보기'), '네이버 버튼 문구 제거');
checks += 6;

console.log(`tving/bearstv video links: ${checks} checks passed (베어스TV ${btvGames}경기, 하이라이트 ${tvingHl}경기, 다시보기 ${replay}경기)`);
