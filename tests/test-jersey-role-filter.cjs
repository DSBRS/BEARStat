const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const data = JSON.parse(html.match(/<template id="jersey_number_data">([\s\S]*?)<\/template>/)[1]);
const career = JSON.parse(html.match(/<template id="career_catalog_data">([\s\S]*?)<\/template>/)[1]);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const ctx = vm.createContext({
  jerseyData: () => data,
  jerseySeason: String(data.maxYear), jerseyRange: 'all', jerseyQuery: '', addedCareerPlayers: [],
  careerCatalog: () => career,
  S: x => String(x ?? ''),
  esc,
  jerseySVG: () => '<svg class="jersey-icon"></svg>'
});
const start = html.indexOf('function jerseyAssignments(');
const end = html.indexOf('function jerseyModalHTML(');
assert.ok(start > 0 && end > start, 'jersey script block not found');
vm.runInContext(html.slice(start, end), ctx);

const cardsFor = (season, range = 'all', query = '') => {
  ctx.jerseySeason = season; ctx.jerseyRange = range; ctx.jerseyQuery = query;
  return Array.from(ctx.jerseyDisplayCards());
};
const namesOf = (cards, number) => cards.filter(card => card.number === number && card.row).map(card => card.row.name).sort();
let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

// row.role에 '투수코치' 같은 지도자 직함이 있으면 투수/타자 어느 쪽에도 넣지 않는다.
ok('coach role keywords never count as player roles', () => {
  ctx.jerseySeason = '2026';
  for (const role of ['투수코치', '타격코치', '수비코치', '배터리코치', '감독', '감독대행', '수석코치', '트레이너']) {
    const row = {number: '99', name: '검증용', role, start: '2026', end: null, current: true};
    ctx.jerseySeason = '2026';
    assert.deepEqual([...ctx.jerseyRoleForRow(row)].sort(), [], role);
  }
  ctx.jerseySeason = '2026';
  assert.deepEqual([...ctx.jerseyRoleForRow({number: '99', name: '검증용', role: '투수', start: '2026', end: null, current: true})], ['pitcher']);
  assert.deepEqual([...ctx.jerseyRoleForRow({number: '99', name: '검증용', role: '포수', start: '2026', end: null, current: true})], ['hitter']);
});

// 2026 시즌 투수 필터: 투수 코치 정재훈 76·권명철 82·윤명준 94 등 코칭스태프가 빠진다.
ok('2026 pitcher filter excludes coaches', () => {
  const pitchers = cardsFor('2026', 'pitcher');
  assert.deepEqual(namesOf(pitchers, '76'), [], '정재훈 76 제외');
  assert.deepEqual(namesOf(pitchers, '82'), [], '권명철 82 제외');
  assert.deepEqual(namesOf(pitchers, '94'), [], '윤명준 94 제외');
  for (const number of ['70', '71', '72', '73', '74', '75', '78', '79', '80', '81', '83', '84', '85', '86', '87', '88', '89', '90', '91', '92']) {
    assert.deepEqual(namesOf(pitchers, number), [], `코치 번호 ${number}`);
  }
  assert.ok(pitchers.filter(card => card.row).every(card => ctx.jerseyRoleForRow(card.row).has('pitcher')), '모든 투수 카드는 투수');
});

// 2026 시즌 타자 필터: 타자 출신 코치(이도형 71, 조경택 72, 손시헌 73, 홍원기 78 등)도 빠진다.
ok('2026 hitter filter excludes hitting/fielding coaches', () => {
  const hitters = cardsFor('2026', 'hitter');
  assert.deepEqual(namesOf(hitters, '71'), [], '이도형 71 제외');
  assert.deepEqual(namesOf(hitters, '72'), [], '조경택 72 제외');
  assert.deepEqual(namesOf(hitters, '73'), [], '손시헌 73 제외');
  assert.deepEqual(namesOf(hitters, '78'), [], '홍원기 78 제외');
  assert.deepEqual(namesOf(hitters, '81'), [], '김진수 81 제외');
  assert.deepEqual(namesOf(hitters, '83'), [], '김동한 83 제외');
  assert.deepEqual(namesOf(hitters, '84'), [], '서예일 84 제외');
  assert.deepEqual(namesOf(hitters, '92'), [], '전형도 92 제외');
  assert.deepEqual(namesOf(hitters, '76'), [], '정재훈 76 제외');
  assert.deepEqual(namesOf(hitters, '82'), [], '권명철 82 제외');
  assert.deepEqual(namesOf(hitters, '94'), [], '윤명준 94 제외');
  assert.ok(hitters.filter(card => card.row).every(card => ctx.jerseyRoleForRow(card.row).has('hitter')), '모든 타자 카드는 타자');
});

// 현역 투수는 그대로 남는다(코치 번호대 70~99를 써도 선수다).
ok('2026 active pitchers stay in pitcher filter', () => {
  const pitchers = cardsFor('2026', 'pitcher');
  assert.deepEqual(namesOf(pitchers, '68'), ['최민석']);
  assert.deepEqual(namesOf(pitchers, '77'), ['플렉센']);
  assert.deepEqual(namesOf(pitchers, '93'), ['제환유']);
  assert.deepEqual(namesOf(pitchers, '95'), ['김한중']);
});

// 타자 신인·육성선수도 남는다(1군 기록이 없어도 빠지지 않는다).
ok('2026 young hitters stay in hitter filter', () => {
  const hitters = cardsFor('2026', 'hitter');
  assert.deepEqual(namesOf(hitters, '66'), ['김주오'], '육성선수 김주오');
  assert.deepEqual(namesOf(hitters, '38'), ['신우열']);
  assert.deepEqual(namesOf(hitters, '58'), ['천현재']);
  assert.deepEqual(namesOf(hitters, '67'), ['류현준']);
  assert.deepEqual(namesOf(hitters, '5'), ['박성재']);
});

// 번호대·전체 필터에서는 코칭스태프 번호가 기존대로 보인다.
ok('all and 50-99 ranges keep coaching staff numbers', () => {
  for (const range of ['all', 'mid']) {
    const cards = cardsFor('2026', range);
    assert.deepEqual(namesOf(cards, '76'), ['정재훈'], range);
    assert.deepEqual(namesOf(cards, '82'), ['권명철'], range);
    assert.deepEqual(namesOf(cards, '94'), ['윤명준'], range);
    assert.deepEqual(namesOf(cards, '70'), ['김원형'], range);
    assert.deepEqual(namesOf(cards, '73'), ['손시헌'], range);
  }
  assert.equal(cardsFor('2026', 'low').filter(card => ['76', '82', '94'].includes(card.number)).length, 0);
});

// 2025 시즌도 공식 코칭스태프 명단이 반영된다(감독 이승엽 77, 서예일 78, 박정배 79, 권명철 82, 김지용 84 등).
ok('2025 filters exclude 2025 coaching staff', () => {
  const pitchers = cardsFor('2025', 'pitcher');
  const hitters = cardsFor('2025', 'hitter');
  for (const [number, name] of [['77', '이승엽'], ['78', '서예일'], ['79', '박정배'], ['82', '권명철'], ['84', '김지용'], ['71', '이도형'], ['72', '조경택'], ['80', '김진수'], ['83', '김동한']]) {
    const inRange = cardsFor('2025', 'mid');
    assert.ok(namesOf(inRange, number).includes(name), `2025 전체에는 ${number} ${name}`);
    assert.ok(!namesOf(pitchers, number).includes(name), `2025 투수에 ${name} 없음`);
    assert.ok(!namesOf(hitters, number).includes(name), `2025 타자에 ${name} 없음`);
  }
  assert.deepEqual(namesOf(pitchers, '93'), ['제환유']);
  assert.deepEqual(namesOf(pitchers, '92'), ['양재훈']);
  assert.deepEqual(namesOf(pitchers, '95'), ['김한중']);
  assert.deepEqual(namesOf(hitters, '94'), ['김준상']);
  assert.deepEqual(namesOf(hitters, '96'), ['천현재']);
  assert.deepEqual(namesOf(hitters, '97'), ['김성재']);
});

// 2024 시즌 코치 제외, 그러나 신인 투수 남호 94는 선수로 유지된다.
ok('2024 filters exclude coaches and keep rookie 남호 94', () => {
  const pitchers = cardsFor('2024', 'pitcher');
  assert.deepEqual(namesOf(pitchers, '94'), ['남호']);
  assert.deepEqual(namesOf(pitchers, '76'), [], '이정훈 76 제외');
  assert.deepEqual(namesOf(pitchers, '81'), [], '김지용 81 제외');
  assert.deepEqual(namesOf(pitchers, '84'), [], '김상진 84 제외');
  assert.deepEqual(namesOf(cardsFor('2024', 'hitter'), '77'), [], '이승엽 77 제외');
});

// 공식 명단이 없는 과거 시즌도 70~99번대 은퇴 선수 번호는 코치로 걸러지고, 현역 선수는 남는다.
ok('older seasons: retired 70-99 rows are staff, active players stay', () => {
  const pitchers = cardsFor('2020', 'pitcher');
  const hitters = cardsFor('2020', 'hitter');
  assert.deepEqual(namesOf(pitchers, '73'), [], '정재훈 73 제외');
  assert.deepEqual(namesOf(pitchers, '82'), [], '권명철 82 제외');
  assert.deepEqual(namesOf(pitchers, '84'), [], '김상진 84 제외');
  assert.deepEqual(namesOf(hitters, '71'), [], '이도형 71 제외');
  assert.deepEqual(namesOf(hitters, '72'), [], '조경택 72 제외');
  assert.deepEqual(namesOf(hitters, '80'), [], '김진수 80 제외');
  assert.deepEqual(namesOf(hitters, '88'), [], '김태형 88 제외');
  assert.deepEqual(namesOf(pitchers, '94'), ['김성민']);
  assert.deepEqual(namesOf(pitchers, '98'), ['최세창']);
  assert.deepEqual(namesOf(pitchers, '99'), ['한주성']);
  assert.deepEqual(namesOf(hitters, '93'), ['양찬열']);
});

console.log(`Passed ${checks} jersey role filter checks (2026·2025·2024·2020)`);
