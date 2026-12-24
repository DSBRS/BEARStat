const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// Every inline script must still parse.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const dataStart = html.indexOf('const BEARS_HARU_BIRTHDAYS=');
const dataEnd = html.indexOf('\n', dataStart);
const fnStart = html.indexOf('function bearsBirthdayName(');
assert.ok(dataStart >= 0 && fnStart >= 0, 'birthday source found');
const fnEnd = html.indexOf('\n}\n', html.indexOf('function bearsBirthdayEvents(', fnStart)) + 3;
const source = html.slice(dataStart, dataEnd) + '\n' + html.slice(fnStart, fnEnd);
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const ctx = vm.createContext({ S });
vm.runInContext(source, ctx);
const birthdayEvents = ds => ctx.bearsBirthdayEvents(ds);

// The 2027 signings: 19 players, split into 육성 입단 8 and 신인 드래프트 11.
const CULTIVATION = '2027 육성 입단';
const ROOKIE = '2027 신인';
const CULTIVATION_PLAYERS = {
  '02-22': '이병현', '03-18': '홍은성', '04-28': '장현빈', '06-12': '정원진',
  '07-17': '정진우', '07-21': '김윤석', '10-01': '이승재', '11-17': '김도균'
};
const ROOKIE_PLAYERS = {
  '01-07': '김지우', '01-18': '조한결', '05-11': '이석영', '05-17': '이승민',
  '06-02': '이민준', '07-28': '김도윤', '08-26': '설재민', '09-06': '김준우',
  '10-26': '정현우', '10-29': '박준서', '11-20': '김동환'
};

// 1. BEARS_HARU_BIRTHDAYS tags exactly the eight 육성 입단 and eleven 신인 players.
ok('BEARS_HARU_BIRTHDAYS tags the eight 2027 육성 입단 and eleven 2027 신인 players', () => {
  const players = vm.runInContext('BEARS_HARU_BIRTHDAYS', ctx);
  const cultivation = players.filter(p => p.tag === CULTIVATION);
  const rookies = players.filter(p => p.tag === ROOKIE);
  assert.equal(cultivation.length, 8);
  assert.equal(rookies.length, 11);
  assert.equal(players.filter(p => p.tag).length, 19, 'no other player carries a tag');
  for (const [md, name] of Object.entries(CULTIVATION_PLAYERS)) {
    const p = cultivation.find(x => x.n === name);
    assert.ok(p, name + ' tagged ' + CULTIVATION);
    assert.equal(p.b.slice(5), md, name + ' birthday');
    assert.deepEqual([...p.y], [2027], name + ' year');
  }
  for (const [md, name] of Object.entries(ROOKIE_PLAYERS)) {
    const p = rookies.find(x => x.n === name);
    assert.ok(p, name + ' tagged ' + ROOKIE);
    assert.equal(p.b.slice(5), md, name + ' birthday');
    assert.deepEqual([...p.y], [2027], name + ' year');
  }
});

// 2. Exact card text for the two examples: plain titles, tag only in the description.
ok('2027-04-28 reads title 장현빈 선수 생일 with desc (2027 육성 입단); 2027-01-07 likewise for 김지우 (2027 신인)', () => {
  const cultivation = birthdayEvents('2027-04-28');
  assert.equal(cultivation.length, 1);
  assert.equal(cultivation[0].id, 'birthday-2027-04-28');
  assert.equal(cultivation[0].type, 'birthday');
  assert.equal(cultivation[0].title, '장현빈 선수 생일');
  assert.equal(cultivation[0].desc, '장현빈(2027 육성 입단) 선수의 생일입니다!');
  assert.deepEqual([...cultivation[0].players], ['장현빈']);

  const rookie = birthdayEvents('2027-01-07');
  assert.equal(rookie.length, 1);
  assert.equal(rookie[0].id, 'birthday-2027-01-07');
  assert.equal(rookie[0].title, '김지우 선수 생일');
  assert.equal(rookie[0].desc, '김지우(2027 신인) 선수의 생일입니다!');
  assert.deepEqual([...rookie[0].players], ['김지우']);
});

// 3. All nineteen 2027 signings keep the title plain and carry their own group's suffix in the description.
ok('every 2027 육성 입단 and 2027 신인 birthday keeps the title plain and puts its suffix in the description', () => {
  for (const [md, name] of Object.entries(CULTIVATION_PLAYERS)) {
    const events = birthdayEvents('2027-' + md);
    assert.equal(events.length, 1, md);
    assert.ok(events[0].title.includes(name + ' 선수 생일'), md + ' title: ' + events[0].title);
    assert.ok(!events[0].title.includes('('), md + ' title must stay plain: ' + events[0].title);
    assert.ok(events[0].desc.includes(name + '(' + CULTIVATION + ') 선수의 생일입니다!'), md + ' desc: ' + events[0].desc);
    assert.ok(!events[0].desc.includes(ROOKIE), md + ' desc must not carry the rookie tag');
    assert.ok(events[0].players.includes(name), md + ' players: ' + events[0].players.join(', '));
  }
  for (const [md, name] of Object.entries(ROOKIE_PLAYERS)) {
    const events = birthdayEvents('2027-' + md);
    assert.equal(events.length, 1, md);
    assert.ok(events[0].title.includes(name + ' 선수 생일'), md + ' title: ' + events[0].title);
    assert.ok(!events[0].title.includes('('), md + ' title must stay plain: ' + events[0].title);
    assert.ok(events[0].desc.includes(name + '(' + ROOKIE + ') 선수의 생일입니다!'), md + ' desc: ' + events[0].desc);
    assert.ok(!events[0].desc.includes(CULTIVATION), md + ' desc must not carry the cultivation tag');
    assert.ok(events[0].players.includes(name), md + ' players: ' + events[0].players.join(', '));
  }
});

// 4. On a shared day the title stays plain and only the 2027 signing gets the suffix in the description.
ok('shared birthdays keep the title plain and mark only the 2027 signing in the description', () => {
  const cultivation = birthdayEvents('2027-11-17')[0];
  assert.equal(cultivation.title, '심건보 · 김도균 선수 생일');
  assert.equal(cultivation.desc, '심건보, 김도균(2027 육성 입단) 선수의 생일입니다!');
  assert.deepEqual([...cultivation.players], ['심건보', '김도균']);

  const rookieTwo = birthdayEvents('2027-05-11')[0];
  assert.equal(rookieTwo.title, '최승용 · 이석영 선수 생일');
  assert.equal(rookieTwo.desc, '최승용, 이석영(2027 신인) 선수의 생일입니다!');
  assert.deepEqual([...rookieTwo.players], ['최승용', '이석영']);

  const rookieThree = birthdayEvents('2027-05-17')[0];
  assert.equal(rookieThree.title, '김호준 · 안민겸 · 이승민 선수 생일');
  assert.equal(rookieThree.desc, '김호준, 안민겸, 이승민(2027 신인) 선수의 생일입니다!');
  assert.deepEqual([...rookieThree.players], ['김호준', '안민겸', '이승민']);
});

// 5. The tags belong to the 2027 season only and do not appear on other years in the calendar.
ok('the 2027 tags do not appear on other seasons in the calendar', () => {
  for (const md of [...Object.keys(CULTIVATION_PLAYERS), ...Object.keys(ROOKIE_PLAYERS)]) {
    for (const year of [2025, 2026, 2028]) {
      for (const e of birthdayEvents(year + '-' + md)) {
        assert.ok(!e.title.includes(CULTIVATION) && !e.title.includes(ROOKIE), `${year}-${md}: ${e.title}`);
        assert.ok(!e.desc.includes(CULTIVATION) && !e.desc.includes(ROOKIE), `${year}-${md}: ${e.desc}`);
      }
    }
  }
});

console.log('birthday 2027 signing tag checks:', checks);
