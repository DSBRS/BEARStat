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
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

ok('index.html keeps first-line comment and LF endings', () => {
  assert.ok(html.startsWith('<!-- retry pages deployment -->\n'));
  assert.ok(!html.includes('\r\n'), 'index.html must keep LF endings');
});

// ---- opponent player name matching ----
const searchBundle = [
  constSource('S'),
  functionSource('opponentPlayerSearchNorm'),
  functionSource('opponentPlayerSearchMatches'),
  functionSource('applyOpponentPlayerSearch'),
  functionSource('resetOpponentPlayerSearch')
].join('\n');

function searchContext() {
  const ctx = vm.createContext({});
  vm.runInContext(searchBundle, ctx);
  return ctx;
}

ok('opponentPlayerSearchMatches matches a partial name and ignores spaces/case', () => {
  const ctx = searchContext();
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', ''), true);
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', '   '), true);
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', '배정대'), true);
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', '배정'), true);
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', '정대'), true);
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', ' 배정 대 '), true);
  assert.equal(ctx.opponentPlayerSearchMatches('배정대', '김'), false);
  assert.equal(ctx.opponentPlayerSearchMatches('카메론', '카메론'), true);
  assert.equal(ctx.opponentPlayerSearchMatches('카메론', '카메'), true);
  assert.equal(ctx.opponentPlayerSearchMatches('카메론', '배정'), false);
  assert.equal(ctx.opponentPlayerSearchMatches(null, '배정'), false);
  assert.equal(ctx.opponentPlayerSearchMatches(null, ''), true);
});

// Minimal DOM stubs for applyOpponentPlayerSearch / resetOpponentPlayerSearch.
function fakeMenu(names) {
  const options = [''].concat(names).map(name => ({dataset: {opponentPlayer: name}, hidden: false}));
  const empty = {hidden: true};
  const list = {
    querySelectorAll: sel => sel === '[data-opponent-player]' ? options : [],
    querySelector: sel => sel === '[data-opponent-player-empty]' ? empty : null
  };
  const input = {value: '', closest: sel => sel === '.choice-dropdown' ? menu : null};
  const menu = {
    querySelector: sel => sel === '.opponent-player-list' ? list : sel === '[data-opponent-player-search]' ? input : null
  };
  return {menu, input, options, empty, list};
}

const visibleNames = options => options.filter(o => !o.hidden).map(o => o.dataset.opponentPlayer);

ok('applyOpponentPlayerSearch filters options live and shows the empty notice', () => {
  const ctx = searchContext();
  const {menu, input, options, empty} = fakeMenu(['강민성', '배정대', '김민혁']);
  ctx.applyOpponentPlayerSearch(input);
  assert.deepEqual(visibleNames(options), ['', '강민성', '배정대', '김민혁']);
  assert.equal(empty.hidden, true);

  input.value = '배정대';
  ctx.applyOpponentPlayerSearch(input);
  assert.deepEqual(visibleNames(options), ['배정대']);
  assert.equal(options[0].hidden, true, 'title/reset option hides while searching');
  assert.equal(empty.hidden, true);

  input.value = ' 배정 ';
  ctx.applyOpponentPlayerSearch(input);
  assert.deepEqual(visibleNames(options), ['배정대']);

  input.value = '없는선수';
  ctx.applyOpponentPlayerSearch(input);
  assert.deepEqual(visibleNames(options), []);
  assert.equal(empty.hidden, false, 'no-match notice is shown');

  input.value = '';
  ctx.applyOpponentPlayerSearch(input);
  assert.deepEqual(visibleNames(options), ['', '강민성', '배정대', '김민혁']);
  assert.equal(empty.hidden, true, 'clearing restores every option including the title');
});

ok('resetOpponentPlayerSearch clears the query and restores the full list', () => {
  const ctx = searchContext();
  const {menu, input, options, empty} = fakeMenu(['강민성', '배정대']);
  input.value = '없는선수';
  ctx.applyOpponentPlayerSearch(input);
  assert.equal(empty.hidden, false);
  ctx.resetOpponentPlayerSearch(menu);
  assert.equal(input.value, '');
  assert.deepEqual(visibleNames(options), ['', '강민성', '배정대']);
  assert.equal(empty.hidden, true);
  // Menus without the search field are untouched and do not throw.
  ctx.resetOpponentPlayerSearch({querySelector: () => null});
  ctx.resetOpponentPlayerSearch(null);
});

// ---- opponent player menu markup ----
const menuBundle = [constSource('S'), functionSource('opponentPlayerMenu')].join('\n');
function menuContext(patch) {
  const ctx = vm.createContext(Object.assign({
    esc, opponentKind: 'pitcher', opponentPlayerTarget: null,
    isOpponentPlayerMatchup: () => false,
    opponentPlayerChoices: () => ['강민성', '배정대']
  }, patch || {}));
  vm.runInContext(menuBundle, ctx);
  return ctx;
}

ok('opponentPlayerMenu includes a search field inside the dropdown above the player options', () => {
  const ctx = menuContext();
  const out = ctx.opponentPlayerMenu();
  assert.ok(out.startsWith('<div class="record-menu-slot"><div class="choice-dropdown opponent-player-menu">'), 'keeps slot/dropdown wrapper');
  assert.ok(out.endsWith('<!--/choices--></div></div>'), 'keeps the record-menu-row marker ending');
  assert.ok(out.includes('<input type="search" data-opponent-player-search placeholder="상대 선수 이름 검색" aria-label="상대 선수 이름 검색" autocomplete="off"'), 'search input attributes');
  assert.ok(out.includes('일치하는 선수가 없습니다'), 'empty result notice');
  assert.ok(out.includes('aria-label="상대팀 타자 선택"'), 'dropdown aria label');
  assert.ok(out.includes('<span>상대팀 타자</span>'), 'summary label when nothing is selected');
  const searchAt = out.indexOf('data-opponent-player-search');
  const listAt = out.indexOf('class="opponent-player-list"');
  const firstOptionAt = out.indexOf('data-opponent-player=');
  assert.ok(searchAt > 0 && listAt > searchAt && firstOptionAt > listAt, 'search field sits at the top of the options panel');
  assert.deepEqual([...out.matchAll(/data-opponent-player="([^"]*)"/g)].map(m => m[1]), ['', '강민성', '배정대']);
  assert.equal((out.match(/data-opponent-player=/g) || []).length, 3);
  assert.equal((out.match(/class="choice-options"/g) || []).length, 1);
});

ok('opponent player menu labels follow the selected tab (상대팀 투수 / 상대팀 타자)', () => {
  const hitter = menuContext({opponentKind: 'hitter'}).opponentPlayerMenu();
  assert.ok(hitter.includes('<span>상대팀 투수</span>'));
  assert.ok(hitter.includes('aria-label="상대팀 투수 선택"'));
  const pitcher = menuContext({opponentKind: 'pitcher'}).opponentPlayerMenu();
  assert.ok(pitcher.includes('<span>상대팀 타자</span>'));
  // Selected target name is shown in the summary and marked selected.
  const selected = menuContext({
    opponentKind: 'pitcher', opponentPlayerTarget: {name: '배정대', opp: 'KT', role: 'pitcher'},
    isOpponentPlayerMatchup: () => true
  }).opponentPlayerMenu();
  assert.ok(selected.includes('<span>배정대</span>'));
  assert.ok(selected.includes('class="choice-option selected" data-opponent-player="배정대" aria-pressed="true"'));
});

// ---- wiring and styles ----
ok('search input wiring: input listener filters in place, setChoiceDropdown resets, selection closes the menu', () => {
  assert.ok(html.includes("addEventListener('input',ev=>{const input=ev.target;if(input&&typeof input.matches==='function'&&input.matches('[data-opponent-player-search]'))applyOpponentPlayerSearch(input)});"), 'input listener');
  const setChoice = functionSource('setChoiceDropdown');
  assert.ok(setChoice.includes('resetOpponentPlayerSearch(menu);'), 'open/close resets the query');
  assert.ok(html.includes("const target=ev.target.closest('[data-opponent-player]');\n if(target){const menu=target.closest('.choice-dropdown');if(menu)setChoiceDropdown(menu,false);"), 'selection closes the menu');
});

ok('opponent search styles keep the list scrollable with touch-sized options and hide filtered options', () => {
  assert.ok(html.includes('.choice-dropdown.opponent-player-menu>.choice-options{width:min(240px,85vw);max-width:min(240px,85vw);max-height:none;overflow:hidden;padding:0}'));
  assert.ok(html.includes('.choice-dropdown.opponent-player-menu.open>.choice-options{display:flex;flex-direction:column}'));
  assert.ok(html.includes('.opponent-player-list{overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:5px;max-height:min(300px,45vh)}'));
  assert.ok(html.includes('.opponent-player-list .choice-option[hidden],.opponent-player-empty[hidden]{display:none}'));
  assert.ok(html.includes('.opponent-player-search input{display:block;width:100%;height:40px;box-sizing:border-box;margin:0;padding:8px 12px;'), 'input styles');
  assert.ok(html.includes('font-size:16px'), '16px input avoids iOS zoom');
  assert.ok(html.includes('--light:#202b43'), 'dark mode selected option stays readable');
});

ok('existing records/opponent table search stays intact', () => {
  assert.ok(html.includes("const playerTableSearch={records:'',opponent:''};"));
  assert.ok(html.includes('data-player-search="${route}"'));
  assert.ok(html.includes("playerTableSearch[route]=input.value;applyPlayerTableSearch();"));
});

console.log(`opponent player search: ${checks} checks passed`);
