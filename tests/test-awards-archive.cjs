const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'data', 'manifest.json'), 'utf8'));
const kvShard = manifest.tables.kv.shards[0];
const kvBytes = fs.readFileSync(path.join(root, 'data', kvShard.file));
const digest = crypto.createHash('sha256').update(kvBytes).digest('hex');
assert.equal(digest, kvShard.sha256, 'kv shard sha256 matches manifest');
assert.equal(kvShard.file, `kv-metadata-${digest.slice(0, 16)}.json`, 'kv shard is named after its digest');

const rows = JSON.parse(kvBytes.toString('utf8'));
assert.equal(rows.length, manifest.tables.kv.count, 'kv shard row count matches manifest');
const awardsRow = rows.find(row => row.key === 'bearstat_awards_v1');
assert.ok(awardsRow && Array.isArray(awardsRow.body), 'bearstat_awards_v1 is in the public archive');
const awards = awardsRow.body;
const ids = awards.map(item => item.id);
assert.equal(new Set(ids).size, ids.length, 'award ids are unique');

const expected = [
  {year: 2026, name: '곽빈', category: 'golden', title: '투수 골든글러브', role: 'pitcher', team: '두산', playerId: '68220'},
  {year: 2011, name: '김선우', category: 'etc', title: 'KBO 페어플레이상', role: 'pitcher', team: '두산'},
  {year: 2016, name: '김재호', category: 'etc', title: 'KBO 페어플레이상', role: 'hitter', team: '두산'},
  {year: 2026, name: '정수빈', category: 'etc', title: 'KBO 페어플레이상', role: 'hitter', team: '두산'},
  {year: 2026, name: '곽빈', category: 'etc', title: '한은회 최고의 투수상', role: 'pitcher', team: '두산'},
  {year: 2026, name: '곽빈', category: 'etc', title: '마르디 메크르디 프로야구대상 최고투수상', role: 'pitcher', team: '두산'},
  {year: 2026, name: '최민석', category: 'etc', title: '마르디 메크르디 프로야구대상 점프업상', role: 'pitcher', team: '두산'},
  {year: 2014, name: '정수빈', category: 'etc', title: '한은회 최고의 수비상', role: 'hitter', team: '두산'},
  {year: 2016, name: '장원준', category: 'etc', title: '한은회 최고의 투수상', role: 'pitcher', team: '두산'},
  {year: 2018, name: '김재환', category: 'etc', title: '한은회 최고의 선수상', role: 'hitter', team: '두산'},
  {year: 2024, name: '김택연', category: 'etc', title: '한은회 최고의 신인상', role: 'pitcher', team: '두산'},
  {year: 2026, name: '정재훈', category: 'ilgoo', title: '일구상 프로야구 지도자상', role: 'coach', team: '두산', entityType: 'coach'},
  {year: 2009, name: '윤석환', category: 'ilgoo', title: '일구상 프로지도자상', role: 'coach', team: '두산', entityType: 'coach'},
  {year: 2015, name: '김태형', category: 'ilgoo', title: '일구상 프로지도자상', role: 'manager', team: '두산', entityType: 'coach'},
  {year: 2015, name: '김태형', category: 'etc', title: '카스포인트 어워즈 최우수 감독상', role: 'manager', team: '두산', entityType: 'coach'},
  {year: 2016, name: '김태형', category: 'etc', title: '카스포인트 어워즈 최우수 감독상', role: 'manager', team: '두산', entityType: 'coach'},
  {year: 2016, name: '김태형', category: 'etc', title: '스포츠서울 올해의 감독상', role: 'manager', team: '두산', entityType: 'coach'},
  {year: 2019, name: '김태형', category: 'etc', title: '스포츠서울 올해의 감독상', role: 'manager', team: '두산', entityType: 'coach'},
];
assert.equal(awards.length, 306, 'archive award count is 306');
for (const want of expected) {
  const found = awards.filter(item => Object.entries(want).every(([key, value]) => item[key] === value));
  assert.equal(found.length, 1, JSON.stringify(want));
  assert.ok(found[0].id, 'award has an id');
}

const builtinStart = html.indexOf('const BEAR_BUILTIN_AWARDS=[');
const builtinEnd = html.indexOf('];', builtinStart);
assert.ok(builtinStart > 0 && builtinEnd > builtinStart, 'BEAR_BUILTIN_AWARDS block found');
const ctx = vm.createContext({});
const builtinAwards = vm.runInContext(html.slice(builtinStart, builtinEnd + 2) + '\nBEAR_BUILTIN_AWARDS', ctx);
for (const want of expected) {
  const found = builtinAwards.filter(item => Object.entries(want).every(([key, value]) => item[key] === value));
  assert.equal(found.length, 1, 'builtin ' + JSON.stringify(want));
}

console.log(`awards archive: ${expected.length} requested awards present in archive and builtin (${awards.length} archive awards)`);
