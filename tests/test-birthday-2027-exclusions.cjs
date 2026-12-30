// 2027 시즌 로스터에 없는 선수의 2027 생일 제외 검증: 카메론(2026), 잭로그(1996-04-23, 2025~2026).
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const dataStart = html.indexOf('const BEARS_HARU_BIRTHDAYS=');
const dataEnd = html.indexOf('\n', dataStart);
const fnStart = html.indexOf('function bearsBirthdayName(');
const fnEnd = html.indexOf('\n}\n', html.indexOf('function bearsBirthdayEvents(', fnStart)) + 3;
assert.ok(dataStart >= 0 && fnStart >= 0, 'birthday source found');
const source = html.slice(dataStart, dataEnd) + '\n' + html.slice(fnStart, fnEnd);
const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const ctx = vm.createContext({ S });
vm.runInContext(source, ctx);
const players = vm.runInContext('BEARS_HARU_BIRTHDAYS', ctx);
const birthdayEvents = ds => ctx.bearsBirthdayEvents(ds);

ok('잭로그 keeps 2025·2026 birthdays and drops 2027', () => {
  const p = players.filter(x => x.n === '잭로그');
  assert.equal(p.length, 1);
  assert.equal(p[0].b, '1996-04-23');
  assert.deepEqual([...p[0].y], [2025, 2026]);
  assert.equal(birthdayEvents('2025-04-23').some(e => e.players.includes('잭로그')), true);
  assert.equal(birthdayEvents('2026-04-23').some(e => e.players.includes('잭로그')), true);
  assert.equal(birthdayEvents('2027-04-23').some(e => e.players.includes('잭로그')), false);
});

ok('카메론 keeps only the 2026 birthday (existing exclusion unchanged)', () => {
  const p = players.filter(x => x.n === '카메론');
  assert.equal(p.length, 1);
  assert.equal(p[0].b, '1997-01-15');
  assert.deepEqual([...p[0].y], [2026]);
  assert.equal(birthdayEvents('2026-01-15').some(e => e.players.includes('카메론')), true);
  assert.equal(birthdayEvents('2027-01-15').some(e => e.players.includes('카메론')), false);
});

ok('notification-events.json has no 2027 잭로그·카메론 birthday push', () => {
  const feed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'notification-events.json'), 'utf8'));
  const ids = new Set(feed.events.map(e => e.id));
  assert.equal(ids.has('birthday-2027-04-23'), false);
  assert.equal(ids.has('birthday-2027-01-15'), false);
  const birthday = feed.events.filter(e => e.type === 'birthday');
  assert.ok(birthday.every(e => !(e.players || []).some(n => n === '잭로그' || n === '카메론')));
  assert.ok(birthday.some(e => e.date.startsWith('2027-')), 'other 2027 birthdays remain');
});

console.log(`birthday 2027 exclusions: ${checks} checks passed`);
