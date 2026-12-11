const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
// Node before 19 has no webcrypto global; the worker uses it for hashing and VAPID keys.
if (!globalThis.crypto) globalThis.crypto = require('node:crypto').webcrypto;

// The push worker must paint its schedule from the published GitHub Pages archive only.
// It used to read the Supabase REST tables (events, kbo/futures game records, kv) on every
// 5-minute run, which burned the project's REST egress into an HTTP 402 lock (2026-12-08),
// so this check fails the moment that live read comes back.
const root = path.join(__dirname, '..');
const workerSource = fs.readFileSync(path.join(root, 'bearstat-cloudflare-worker.js'), 'utf8');
const pages = 'https://dsbrs.github.io/BEARStat/';

// A D1 stand-in: settings survive, every other query answers empty, nothing needs SQL.
function fakeDatabase(settings) {
  const prepare = sql => {
    const statement = {
      args: [],
      bind(...args) { statement.args = args; return statement; },
      async first() {
        if (sql.includes('FROM settings')) return settings.has(statement.args[0]) ? { value: settings.get(statement.args[0]) } : null;
        return null;
      },
      async all() { return { results: [] }; },
      async run() {
        if (sql.includes('INTO settings') && !(sql.includes('OR IGNORE') && settings.has(statement.args[0]))) settings.set(statement.args[0], statement.args[1]);
        return { success: true };
      }
    };
    return statement;
  };
  return { prepare, async exec() { return { count: 0 }; }, async batch(list) { return list.map(() => ({ success: true })); } };
}

(async () => {
  let checks = 0;
  const temporary = path.join(os.tmpdir(), 'bearstat-worker-' + process.pid + '.mjs');
  fs.writeFileSync(temporary, workerSource);
  const worker = await import(pathToFileURL(temporary).href);

  const settings = new Map();
  const fetched = [];
  const served = {
    [pages + 'data/schedules.json']: fs.readFileSync(path.join(root, 'data/schedules.json'), 'utf8'),
    [pages + 'data/manifest.json']: fs.readFileSync(path.join(root, 'data/manifest.json'), 'utf8'),
    [pages + 'data/notification-events.json']: fs.readFileSync(path.join(root, 'data/notification-events.json'), 'utf8')
  };
  globalThis.fetch = async (url, init = {}) => {
    const href = typeof url === 'string' ? url : url.url;
    fetched.push(href);
    const body = served[href];
    if (body === undefined) return { ok: false, status: 404, headers: { get: () => null }, async json() { return {}; }, async text() { return ''; } };
    return { ok: true, status: 200, headers: { get: () => null }, async json() { return JSON.parse(body); }, async text() { return body; } };
  };

  const env = { DB: fakeDatabase(settings) };
  const result = await worker.dispatch(env);
  assert.equal(result.ready, true, 'published schedules.json이 스케줄을 채워야 합니다');
  checks++;

  const supabase = fetched.filter(url => url.includes('supabase.co'));
  assert.deepEqual(supabase, [], '스케줄 실행 중 Supabase REST를 호출하면 안 됩니다');
  checks++;

  assert.deepEqual(fetched, [pages + 'data/schedules.json', pages + 'data/manifest.json', pages + 'data/notification-events.json'],
    '스케줄 실행은 GitHub Pages의 공개 파일만 읽어야 합니다');
  checks++;

  const published = JSON.parse(served[pages + 'data/schedules.json']);
  assert.deepEqual(JSON.parse(settings.get('schedules') || 'null'), published, '공개 schedules.json이 그대로 저장되어야 합니다');
  checks++;

  assert.equal(settings.has('live-retry'), false, '라이브 재시도 상태를 더는 쓰지 않습니다');
  checks++;

  // The 5-minute throttle still keeps a warm isolate from refetching.
  fetched.length = 0;
  await worker.dispatch(env);
  assert.deepEqual(fetched, [], '체크 주기 안에서는 다시 읽지 않아야 합니다');
  checks++;

  // Push setup still answers on the admin's own D1 storage (no Supabase in the path).
  fetched.length = 0;
  const options = await worker.handle(new Request(pages + 'push', { method: 'OPTIONS', headers: { origin: 'https://dsbrs.github.io' } }), env);
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('access-control-allow-origin'), 'https://dsbrs.github.io');
  checks++;

  const status = await worker.handle(new Request(pages + 'push', { method: 'GET' }), env);
  const body = await status.json();
  assert.equal(status.status, 200);
  assert.equal(body.backend, 'cloudflare');
  assert.equal(body.preferencesVersion, 2);
  assert.match(body.publicKey, /^[A-Za-z0-9_-]{80,}$/);
  assert.equal(body.ready, true);
  checks += 2;

  assert.deepEqual(fetched, [], '알림 설정 조회와 VAPID 생성은 네트워크 없이 끝나야 합니다');
  checks++;

  fs.unlinkSync(temporary);
  console.log('worker schedule source: ' + checks + ' checks passed (no Supabase REST read)');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
