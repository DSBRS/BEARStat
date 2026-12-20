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

function functionSource(name) {
  const start = html.indexOf('function ' + name + '(');
  assert.ok(start > 0, 'function found: ' + name);
  let i = html.indexOf('{', start), depth = 0, quote = null;
  while (i < html.length) {
    const c = html[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return html.slice(start, i + 1); }
    i++;
  }
  throw new Error('unbalanced ' + name);
}

let checks = 0;
const ok = (label, fn) => { try { fn(); checks++; } catch (e) { e.message = label + ': ' + e.message; throw e; } };

const ctx = vm.createContext({ recScope: 'career', recLeague: 'kbo' });
vm.runInContext(functionSource('careerRosterBasisNote'), ctx);
const NOTE_TEXT = '역대 OB·두산 1군 출전 선수 기준 (베어스통산=두산 기록 · KBO 통산=타 구단 포함)';

ok('career + kbo on 통산 탭 shows the one-line Bears first-team appearance basis note', () => {
  const out = ctx.careerRosterBasisNote();
  assert.equal(out.replace(/<[^>]+>/g, ''), NOTE_TEXT, 'note wording');
  assert.ok(out.includes('career-roster-note'), 'note class');
  assert.ok(out.includes('<span class="career-roster-note-detail">(베어스통산=두산 기록 · KBO 통산=타 구단 포함)</span>'), 'parenthetical kept together');
  assert.ok(out.startsWith('<div ') && out.endsWith('</div>'), 'single note div');
});

ok('season 탭에는 표시하지 않는다', () => {
  ctx.recScope = 'season'; ctx.recLeague = 'kbo';
  assert.equal(ctx.careerRosterBasisNote(), '');
});

ok('베어스통산(bears) 탭과 퓨처스 통산에는 표시하지 않는다', () => {
  ctx.recScope = 'bears'; ctx.recLeague = 'kbo';
  assert.equal(ctx.careerRosterBasisNote(), '');
  ctx.recScope = 'career'; ctx.recLeague = 'futures';
  assert.equal(ctx.careerRosterBasisNote(), '');
});

ok('careerRecordsView가 범위 칩 바로 아래에 안내 문구를 넣고, 시즌 화면에는 없다', () => {
  ctx.recScope = 'career'; ctx.recLeague = 'kbo';
  const career = functionSource('careerRecordsView');
  const at = career.indexOf('${recordScopeTabs()}${careerRosterBasisNote()}');
  assert.ok(at > 0, 'note placed right after the scope chips');
  assert.ok(career.indexOf('${recordScopeTabs()}') < career.indexOf('${careerRosterBasisNote()}'), 'note follows chips');
  const season = functionSource('records');
  assert.ok(!season.includes('careerRosterBasisNote'), 'season view does not call the note');
  const css = '.career-roster-note{margin:-4px 2px 12px;word-break:keep-all}';
  assert.ok(html.includes(css), 'note css present');
  assert.ok(html.includes('.career-roster-note-detail{white-space:nowrap}'), 'detail nowrap css present');
  assert.equal(html.split('class="record-limit-note career-roster-note"').length - 1, 1, 'note wrapper appears once in index.html');
});

console.log(`career roster note: ${checks} checks passed`);
