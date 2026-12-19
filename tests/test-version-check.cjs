const fs = require('node:fs');
const vm = require('node:vm');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const versionFile = path.join(root, 'assets', 'version.json');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'bearstat-public-archive.yml'), 'utf8');
const swSource = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

// Every inline script must still parse.
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
  if (!/\bsrc=|application\/json/.test(match[1])) new vm.Script(match[2]);
}

let checks = 0;
const ok = async (label, fn) => { try { await fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

function functionSource(name) {
  const lines = html.split('\n');
  const start = lines.findIndex(line => line.startsWith('function ' + name + '('));
  assert.ok(start >= 0, 'function found: ' + name);
  if (lines[start].endsWith('}')) return lines[start];
  const close = lines.findIndex((line, i) => i > start && line === '}');
  assert.ok(close > start, 'function close found: ' + name);
  return lines.slice(start, close + 1).join('\n');
}

function constSource(name) {
  const re = new RegExp('\\nconst ' + name + '\\s*=');
  const m = re.exec(html);
  assert.ok(m, 'const found: ' + name);
  const start = m.index + 1;
  let i = html.indexOf('=', start) + 1, depth = 0, quote = null;
  while (i < html.length) {
    const c = html[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ';' && depth === 0) return html.slice(start, i + 1);
    i++;
  }
  throw new Error('unterminated ' + name);
}

const S = value => { if (value === undefined || value === null) return ''; const x = String(value).trim(); return (x === 'undefined' || x === 'null' || x === 'NaN') ? '' : x; };
const STAMPED_VERSION = (/const BEARSTAT_BUILD_VERSION='([^']*)'/.exec(html) || [])[1];

const versionBundle = pageVersionToken => [
  constSource('S'),
  constSource('BEARSTAT_BUILD_VERSION').replace(/const BEARSTAT_BUILD_VERSION='[^']*'/, `const BEARSTAT_BUILD_VERSION=${JSON.stringify(pageVersionToken)}`),
  constSource('BEARSTAT_VERSION_FILE'), constSource('BEARSTAT_VERSION_RELOAD_KEY'),
  functionSource('bearstatVersionCleanUrl'), functionSource('bearstatVersionTargetUrl'),
  functionSource('bearstatVersionShouldReload'), functionSource('bearstatVersionMarkReload'),
  functionSource('bearstatVersionReadStorage'), functionSource('bearstatVersionStripUrl'),
  functionSource('bearstatServiceWorkerUpdate'), functionSource('bearstatCheckVersion'), functionSource('bearstatVersionBoot')
].join('\n') + '\nlet bearstatVersionChecking=false;';

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    _map: map
  };
}

function makeCtx({ pageVersion = STAMPED_VERSION, remote = pageVersion, href = 'https://dsbrs.github.io/BEARStat/#/h2h', storage = makeStorage(), fetchImpl, sw } = {}) {
  const calls = { fetch: [], replaced: [], replaceState: [], register: [], regUpdate: 0, getRegistration: [], getRegUpdate: 0 };
  const listeners = new Map();
  const on = (target, type, fn) => {
    const key = target + ':' + type;
    if (!listeners.has(key)) listeners.set(key, []);
    listeners.get(key).push(fn);
  };
  const swImpl = sw === undefined ? {
    addEventListener: (type, fn) => on('sw', type, fn),
    register: (...args) => {
      calls.register.push(args);
      return Promise.resolve({ update: () => { calls.regUpdate++; return Promise.resolve(); } });
    },
    getRegistration: (...args) => {
      calls.getRegistration.push(args);
      return Promise.resolve({ update: () => { calls.getRegUpdate++; return Promise.resolve(); } });
    }
  } : sw;
  const doc = { visibilityState: 'visible', addEventListener: (type, fn) => on('document', type, fn) };
  const win = { sessionStorage: storage, addEventListener: (type, fn) => on('window', type, fn) };
  const loc = { href, replace: value => { calls.replaced.push(value); loc.href = value; } };
  const context = {
    S, URL, Date, JSON, Promise,
    fetch: (url, init) => {
      calls.fetch.push({ url, init });
      if (fetchImpl) return fetchImpl(url, init);
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ version: remote }) });
    },
    location: loc,
    history: { state: null, replaceState: (...args) => { calls.replaceState.push(args); } },
    window: win,
    document: doc,
    navigator: sw === null ? {} : { serviceWorker: swImpl }
  };
  const ctx = vm.createContext(context);
  vm.runInContext(versionBundle(pageVersion), ctx);
  ctx.__calls = calls;
  ctx.__listeners = listeners;
  ctx.__storage = storage;
  ctx.__document = doc;
  ctx.__location = loc;
  return ctx;
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));
const fire = (ctx, key) => { for (const fn of ctx.__listeners.get(key) || []) fn({ persisted: false }); };

(async () => {
  // 1. Build stamp: index.html constant, version.json and the workflow stamp step all agree.
  await ok('BEARSTAT_BUILD_VERSION, assets/version.json and the content hash agree', () => {
    assert.ok(/^[0-9a-f]{12}$/.test(STAMPED_VERSION), 'version is 12 hex chars: ' + STAMPED_VERSION);
    const normalized = html.replace(/const BEARSTAT_BUILD_VERSION='[^']*'/, "const BEARSTAT_BUILD_VERSION=''");
    const expected = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 12);
    assert.equal(STAMPED_VERSION, expected, 'constant equals content hash');
    assert.equal((html.match(/const BEARSTAT_BUILD_VERSION=/g) || []).length, 1, 'constant appears once');
    const stat = fs.statSync(versionFile);
    assert.ok(stat.size < 64, 'version.json stays tiny: ' + stat.size + ' bytes');
    const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8'));
    assert.equal(parsed.version, expected, 'version.json equals the content hash');
    assert.ok(!/\n\s*index\.html/.test(JSON.stringify(parsed)), 'version.json carries no page payload');
  });

  await ok('stamp-build-version.py rewrites index.html and assets/version.json to the same version and is idempotent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bearstat-stamp-'));
    try {
      fs.copyFileSync(path.join(root, 'index.html'), path.join(dir, 'index.html'));
      // Start from a stale stamp to prove the script rewrites both files.
      const stale = html.replace(/const BEARSTAT_BUILD_VERSION='[^']*'/, "const BEARSTAT_BUILD_VERSION='stale'");
      fs.writeFileSync(path.join(dir, 'index.html'), stale);
      const out = execFileSync('python3', [path.join(root, 'scripts', 'stamp-build-version.py'), '--root', dir], { encoding: 'utf8' }).trim();
      assert.equal(out, STAMPED_VERSION);
      assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), html, 'repo index.html is already stamped');
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'assets', 'version.json'), 'utf8')).version, STAMPED_VERSION);
      execFileSync('python3', [path.join(root, 'scripts', 'stamp-build-version.py'), '--root', dir], { encoding: 'utf8' });
      assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'assets', 'version.json'), 'utf8')).version, STAMPED_VERSION, 'idempotent');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await ok('the deployed site already publishes assets/version.json alongside index.html', () => {
    // The Pages workflow copies the whole assets directory, so version.json goes live with index.html
    // without needing a workflow-file change (the GitHub App token cannot edit workflows).
    assert.ok(workflow.includes('cp -r assets _site/'), 'workflow copies assets/ into _site');
    assert.ok(workflow.includes('cp index.html _site/'), 'workflow copies index.html into _site');
    assert.ok(/paths: \[[^\]]*'index\.html'[^\]]*\]/.test(workflow), 'push to index.html triggers a deploy');
    assert.ok(html.includes("const BEARSTAT_VERSION_FILE='./assets/version.json'"), 'page checks the published tiny version file');
    // The page registers the root service worker with a no-http-cache update check.
    assert.ok(html.includes("navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})"));
    // sw.js stays push-only: it never intercepts fetches or caches index.html.
    assert.ok(!/addEventListener\(\s*['"]fetch['"]/.test(swSource), 'sw.js has no fetch handler');
  });

  // 2. URL helpers: ?_v busts the GitHub Pages 10-minute HTTP cache without dropping query or hash.
  await ok('version URL helpers add and remove _v only', () => {
    const ctx = makeCtx();
    const target = vm.runInContext("bearstatVersionTargetUrl('https://dsbrs.github.io/BEARStat/#/h2h','abc123')", ctx);
    assert.equal(target, 'https://dsbrs.github.io/BEARStat/?_v=abc123#/h2h');
    const withQuery = vm.runInContext("bearstatVersionTargetUrl('https://dsbrs.github.io/BEARStat/?date=2026-05-01#/roster','abc123')", ctx);
    assert.equal(withQuery, 'https://dsbrs.github.io/BEARStat/?date=2026-05-01&_v=abc123#/roster');
    const replaced = vm.runInContext("bearstatVersionTargetUrl('https://dsbrs.github.io/BEARStat/?_v=old#/h2h','new')", ctx);
    assert.equal(replaced, 'https://dsbrs.github.io/BEARStat/?_v=new#/h2h');
    const clean = vm.runInContext(`bearstatVersionCleanUrl(${JSON.stringify(withQuery)})`, ctx);
    assert.equal(clean, 'https://dsbrs.github.io/BEARStat/?date=2026-05-01#/roster');
    assert.equal(vm.runInContext("bearstatVersionCleanUrl('https://dsbrs.github.io/BEARStat/#/h2h')", ctx), 'https://dsbrs.github.io/BEARStat/#/h2h');
    assert.equal(vm.runInContext("bearstatVersionCleanUrl(bearstatVersionTargetUrl('https://dsbrs.github.io/BEARStat/','x'))", ctx), 'https://dsbrs.github.io/BEARStat/');
  });

  // 3. Reload guard: same target version reloads at most once, a newer deploy is allowed again.
  await ok('sessionStorage guard allows one reload per target version', () => {
    const ctx = makeCtx();
    const storage = makeStorage();
    const judge = (current, remote, st) => { ctx.__st = st; return vm.runInContext(`bearstatVersionShouldReload(${JSON.stringify(current)},${JSON.stringify(remote)},__st)`, ctx); };
    assert.equal(judge('aaa', 'aaa', storage), false, 'same version never reloads');
    assert.equal(judge('aaa', '', storage), false, 'empty remote never reloads');
    assert.equal(judge('aaa', 'bbb', storage), true, 'new version reloads once');
    ctx.__st = storage;
    vm.runInContext("bearstatVersionMarkReload('bbb', __st)", ctx);
    assert.equal(judge('aaa', 'bbb', storage), false, 'same target version is blocked after one reload');
    assert.equal(judge('aaa', 'ccc', storage), true, 'a newer deploy reloads again');
    assert.equal(judge('aaa', 'bbb', null), false, 'no storage means no automatic reload (loop-safe)');
    const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
    assert.equal(judge('aaa', 'bbb', broken), false, 'throwing storage stays loop-safe');
  });

  await ok('bearstatVersionMarkReload never throws when storage is unavailable', () => {
    const ctx = makeCtx();
    assert.doesNotThrow(() => vm.runInContext('bearstatVersionMarkReload("x",null)', ctx));
    ctx.__st = { setItem() { throw new Error('quota'); } };
    assert.doesNotThrow(() => vm.runInContext('bearstatVersionMarkReload("x", __st)', ctx));
  });

  // 4. Check flow: tiny no-store version.json fetch, reload only on a differing version.
  await ok('bearstatCheckVersion fetches only version.json with no-store and a timestamp', async () => {
    const ctx = makeCtx({ pageVersion: 'old', remote: 'old' });
    const result = await vm.runInContext('bearstatCheckVersion()', ctx);
    assert.equal(result, false);
    assert.equal(ctx.__calls.fetch.length, 1);
    const { url, init } = ctx.__calls.fetch[0];
    assert.ok(/^\.\/assets\/version\.json\?t=\d+$/.test(url), 'version.json only: ' + url);
    assert.deepEqual(JSON.parse(JSON.stringify(init)), { cache: 'no-store' });
    assert.ok(!url.includes('index.html'), 'never re-fetches index.html');
    assert.equal(ctx.__calls.replaced.length, 0);
    assert.equal(ctx.__storage._map.size, 0);
  });

  await ok('bearstatCheckVersion reloads once with ?_v= and leaves a sessionStorage guard', async () => {
    const storage = makeStorage();
    const ctx = makeCtx({ pageVersion: 'old', remote: 'new1', href: 'https://dsbrs.github.io/BEARStat/?date=2026-05-01#/h2h', storage });
    const result = await vm.runInContext('bearstatCheckVersion()', ctx);
    assert.equal(result, true);
    assert.deepEqual(ctx.__calls.replaced, ['https://dsbrs.github.io/BEARStat/?date=2026-05-01&_v=new1#/h2h']);
    assert.equal(storage.getItem('bearstat-version-reload'), 'new1');
    // A second check in the same page (or after reloading while still on the cached old page) does nothing.
    const again = await vm.runInContext('bearstatCheckVersion()', ctx);
    assert.equal(again, false);
    assert.equal(ctx.__calls.replaced.length, 1, 'guard blocks a second reload for the same version');
    const cachedOldPage = makeCtx({ pageVersion: 'old', remote: 'new1', href: ctx.__location.href, storage });
    assert.equal(await vm.runInContext('bearstatCheckVersion()', cachedOldPage), false);
    assert.equal(cachedOldPage.__calls.replaced.length, 0, 'no reload loop if the payload stayed cached');
    // The reloaded new page matches the server version and stays put.
    const newPage = makeCtx({ pageVersion: 'new1', remote: 'new1', href: 'https://dsbrs.github.io/BEARStat/?_v=new1#/h2h', storage });
    assert.equal(await vm.runInContext('bearstatCheckVersion()', newPage), false);
    assert.equal(newPage.__calls.replaced.length, 0);
    // A later deploy is detected and reloads once more.
    const nextDeploy = makeCtx({ pageVersion: 'new1', remote: 'new2', storage });
    assert.equal(await vm.runInContext('bearstatCheckVersion()', nextDeploy), true);
    assert.deepEqual(nextDeploy.__calls.replaced, ['https://dsbrs.github.io/BEARStat/?_v=new2#/h2h']);
    assert.equal(storage.getItem('bearstat-version-reload'), 'new2');
  });

  await ok('bearstatCheckVersion ignores network failures, non-OK responses and malformed payloads', async () => {
    for (const [name, fetchImpl] of [
      ['reject', () => Promise.reject(new Error('offline'))],
      ['non-ok', () => Promise.resolve({ ok: false, json: () => Promise.resolve({ version: 'new1' }) })],
      ['bad json', () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('bad')) })],
      ['missing version', () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })],
      ['empty version', () => Promise.resolve({ ok: true, json: () => Promise.resolve({ version: '  ' }) })]
    ]) {
      const ctx = makeCtx({ pageVersion: 'old', fetchImpl });
      assert.equal(await vm.runInContext('bearstatCheckVersion()', ctx), false, name);
      assert.equal(ctx.__calls.replaced.length, 0, name + ' must not reload');
      assert.equal(ctx.__storage._map.size, 0, name + ' must not write the guard');
    }
  });

  await ok('bearstatCheckVersion ignores a concurrent call while a check is in flight', async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const ctx = makeCtx({ pageVersion: 'old', remote: 'new1', fetchImpl: () => gate.then(() => ({ ok: true, json: () => Promise.resolve({ version: 'new1' }) })) });
    const first = vm.runInContext('bearstatCheckVersion()', ctx);
    const second = await vm.runInContext('bearstatCheckVersion()', ctx);
    assert.equal(second, false);
    assert.equal(ctx.__calls.fetch.length, 1, 'one version.json request at a time');
    release();
    assert.equal(await first, true);
    assert.equal(ctx.__calls.replaced.length, 1);
  });

  // 5. Boot: strip ?_v, check at launch, and re-check on visibility/pageshow/controllerchange.
  await ok('boot strips _v with history.replaceState and keeps the rest of the URL', () => {
    const ctx = makeCtx({ pageVersion: 'v1', remote: 'v1', href: 'https://dsbrs.github.io/BEARStat/?date=2026-05-01&_v=v1#/roster' });
    vm.runInContext('bearstatVersionBoot()', ctx);
    assert.equal(ctx.__calls.replaceState.length, 1);
    assert.deepEqual(ctx.__calls.replaceState[0], [null, '', 'https://dsbrs.github.io/BEARStat/?date=2026-05-01#/roster']);
    const cleanCtx = makeCtx({ pageVersion: 'v1', remote: 'v1', href: 'https://dsbrs.github.io/BEARStat/#/h2h' });
    vm.runInContext('bearstatVersionBoot()', cleanCtx);
    assert.equal(cleanCtx.__calls.replaceState.length, 0, 'clean URL is untouched');
  });

  await ok('boot runs a version check, registers sw.js and updates it on every return trigger', async () => {
    const ctx = makeCtx({ pageVersion: 'v1', remote: 'v1' });
    vm.runInContext('bearstatVersionBoot()', ctx);
    assert.equal(ctx.__calls.fetch.length, 1, 'check at launch');
    assert.equal(ctx.__calls.register.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.__calls.register[0])), ['./sw.js', { updateViaCache: 'none' }]);
    await flush();
    assert.equal(ctx.__calls.regUpdate, 1, 'reg.update() right after register');
    const listenerKeys = [...ctx.__listeners.keys()].sort();
    assert.deepEqual(listenerKeys, ['document:visibilitychange', 'sw:controllerchange', 'window:pageshow']);

    // visibilitychange when visible → service worker update + version check
    fire(ctx, 'document:visibilitychange');
    await flush();
    assert.equal(ctx.__calls.fetch.length, 2, 'visible re-check');
    assert.equal(ctx.__calls.getRegistration.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.__calls.getRegistration[0])), ['./']);
    assert.equal(ctx.__calls.getRegUpdate, 1);

    // hidden → nothing
    ctx.__document.visibilityState = 'hidden';
    fire(ctx, 'document:visibilitychange');
    await flush();
    assert.equal(ctx.__calls.fetch.length, 2, 'hidden does nothing');
    assert.equal(ctx.__calls.getRegUpdate, 1);
    ctx.__document.visibilityState = 'visible';

    // bfcache return (pageshow) → update + check
    fire(ctx, 'window:pageshow');
    await flush();
    assert.equal(ctx.__calls.fetch.length, 3, 'pageshow re-check');
    assert.equal(ctx.__calls.getRegUpdate, 2);

    // service worker controllerchange → check
    fire(ctx, 'sw:controllerchange');
    await flush();
    assert.equal(ctx.__calls.fetch.length, 4, 'controllerchange re-check');
  });

  await ok('boot survives a missing or failing service worker', async () => {
    const none = makeCtx({ pageVersion: 'v1', remote: 'v1', sw: null });
    assert.doesNotThrow(() => vm.runInContext('bearstatVersionBoot()', none));
    await flush();
    assert.equal(none.__calls.fetch.length, 1, 'version check still runs without a service worker');

    const throwing = makeCtx({ pageVersion: 'v1', remote: 'v1', sw: { addEventListener() {}, register() { throw new Error('denied'); }, getRegistration: () => Promise.reject(new Error('denied')) } });
    assert.doesNotThrow(() => vm.runInContext('bearstatVersionBoot()', throwing));
    await flush();
    assert.equal(throwing.__calls.fetch.length, 1);

    const rejecting = makeCtx({ pageVersion: 'v1', remote: 'v1', sw: { addEventListener() {}, register: () => Promise.reject(new Error('denied')), getRegistration: () => Promise.resolve(undefined) } });
    assert.doesNotThrow(() => vm.runInContext('bearstatVersionBoot()', rejecting));
    await flush();
    assert.equal(rejecting.__calls.fetch.length, 1);
  });

  await ok('a boot with a new deploy reloads to the cache-busted URL, and the reloaded page cleans it', async () => {
    const storage = makeStorage();
    const oldPage = makeCtx({ pageVersion: 'old', remote: 'new1', href: 'https://dsbrs.github.io/BEARStat/?_v=new1#/h2h', storage });
    vm.runInContext('bearstatVersionBoot()', oldPage);
    await flush();
    assert.equal(oldPage.__calls.replaced.length, 1);
    assert.equal(oldPage.__calls.replaced[0], 'https://dsbrs.github.io/BEARStat/?_v=new1#/h2h');
    // Simulate the freshly loaded page: it boots at the cache-busted URL and strips _v.
    const newPage = makeCtx({ pageVersion: 'new1', remote: 'new1', href: 'https://dsbrs.github.io/BEARStat/?_v=new1#/h2h', storage });
    vm.runInContext('bearstatVersionBoot()', newPage);
    await flush();
    assert.equal(newPage.__calls.replaced.length, 0, 'no reload loop');
    assert.equal(newPage.__calls.replaceState.length, 1);
    assert.deepEqual(newPage.__calls.replaceState[0], [null, '', 'https://dsbrs.github.io/BEARStat/#/h2h']);
  });

  console.log(`version check tests passed: ${checks} checks`);
})().catch(error => { console.error(error); process.exit(1); });
