import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkTerminology, findOldWords, isDocumentTarget, isUiTarget, parseGlossary, proseOf, visibleTexts, wordPattern } from '../../tools/check-terminology.mjs';
import { isolatedGitEnvironment } from '../../tools/precommit-checks.mjs';

const glossary = `# Ordlista

## 1. Bolag

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Bolag | \`operator\` | Spelbolaget | Spelbord | operator, operatör |
| Journal | \`audit\` | Händelselogg | | |

## 2. Spelbord

| Ord i UI | Ord i kod/databas | Betydelse | Hör ihop med | Gamla ord som inte längre används |
| --- | --- | --- | --- | --- |
| Spelbord | \`room\` | Ingången | Bolag | rum, room |
| Öppet / pausat | \`room.state\` | Läge | | live (för öppet) |
| Miljö | \`lane\` | Uppsättning | | lane, Dealer Studio-version, staging |

## Drift- och infrastrukturnamn

| Namn i kod eller drift | Betyder |
| --- | --- |
| \`croupier\`, \`croupier_*\` | Det gamla projektnamnet |
| staging, \`k06-k07\` | Preview |
`;

test('the glossary column is the single source: words, qualifiers, retained infrastructure names', () => {
  const parsed = parseGlossary(glossary);
  assert.deepEqual(parsed.words.map(entry => [entry.word, entry.replacement, entry.concept, entry.ambiguous]), [
    ['operator', 'Bolag', 'Bolag', false], ['operatör', 'Bolag', 'Bolag', false],
    ['rum', 'Spelbord', 'Spelbord', false], ['room', 'Spelbord', 'Spelbord', false],
    ['live', 'Öppet / pausat', 'Spelbord', true], ['lane', 'Miljö', 'Spelbord', false], ['Dealer Studio-version', 'Miljö', 'Spelbord', false],
  ]);
  assert.equal(parsed.words.find(entry => entry.word === 'live').note, 'för öppet');
  assert.ok(parsed.retained.includes('staging') && parsed.retained.includes('croupier') && parsed.retained.includes('k06-k07'));
  assert.equal(parsed.suppressed, 1, 'staging is listed as an old word but kept as an infrastructure name');
  assert.equal(parsed.hasColumn, true);
  assert.equal(parseGlossary('# Ordlista\n\n| Ord i UI | Betydelse |\n| --- | --- |\n| Bolag | Spelbolaget |\n').hasColumn, false);
});

test('whole words with Swedish and English inflections match; code names, paths and compounds do not', () => {
  const pattern = wordPattern('rum');
  for (const text of ['ett rum', 'rummet', 'rummets dörr', 'Rum', 'flera rum.']) assert.ok(pattern.test(text), text), pattern.lastIndex = 0;
  for (const text of ['rumsnamn', 'forum', 'room-lane', 'x/rum', 'rum_id', 'instrument']) assert.equal(pattern.test(text), false, text), pattern.lastIndex = 0;
  const phrase = wordPattern('Dealer Studio-version');
  assert.ok(phrase.test('en dealer studio-version sparas'));
  assert.ok(wordPattern('room').test('two rooms'));
  assert.equal(wordPattern('lane').test('airplane'), false);
});

test('prose excludes code fences, inline code, link destinations, comments and URLs but keeps line numbers', () => {
  const source = 'Ett rum.\n```js\nconst rum = 1;\n```\n`rum` är kod.\n[spelbordet](docs/rum.md) och https://example.test/rum\n<!-- rum -->\n    rum i indenterad kod\nSista rum\nEn ensam ` här\nrum efter den';
  const prose = proseOf(source);
  assert.equal(prose.split('\n').length, source.split('\n').length);
  const found = findOldWords(prose, parseGlossary(glossary), { file: 'docs/a.md', kind: 'document' });
  assert.deepEqual(found.map(item => [item.line, item.matched]), [[1, 'rum'], [9, 'rum'], [11, 'rum']], 'a stray backtick never blanks the following lines');
});

test('indented lines are code only past the list item content and never inside a paragraph', () => {
  const source = [
    '- ett listat rum som fortsätter', //  1 prose
    '    på nästa rad med rum', //          2 prose: continues the item, not code
    '  - inre punkt', //                    3 content column 4
    '      rum i den inre punkten', //      4 prose: continuation
    '',
    '      rum i ett nytt stycke', //       6 prose: a paragraph in the item, two columns past its content
    '',
    '        rum i kod i punkten', //       8 code: four columns past the item content
    '1. numrerad punkt', //                 9 closes both items, content column 3
    '',
    '   ```', //                            11 a fence inside the item
    '   rum i staket',
    '   ```',
    '',
    'Ett stycke som bryts', //              15 closes the list
    '    mitt i med rum', //                16 prose: indented code cannot interrupt a paragraph
    '',
    '    rum i indenterad kod', //          18 code
    '',
    '\trum efter tabb', //                  20 code
    '## Rubrik',
    '    rum direkt efter rubrik', //       22 code: a heading is no paragraph
  ].join('\n');
  const prose = proseOf(source);
  assert.equal(prose.split('\n').length, source.split('\n').length);
  const found = findOldWords(prose, parseGlossary(glossary), { file: 'docs/a.md', kind: 'document' });
  assert.deepEqual(found.map(item => item.line), [1, 2, 4, 6, 16]);
});

test('visible UI text is strings and JSX text, not identifiers, paths or technical listings', () => {
  const source = [
    "import { x } from './rum.mjs';", // 1
    "const id = 'room-lane';", // 2
    "const label = 'Välj rum';", // 3
    "const technical = 'doc.project rooms[] + GET /admin/rum';", // 4
    'const tpl = `Rum ${n}`;', // 5
    '// Kommentar om rum', // 6
    'return <p className="rum">Öppna ett rum{" "}<b>nu</b></p>;', // 7
    "const Single = 'Rum';", // 8
  ].join('\n');
  const texts = [...visibleTexts(source)];
  assert.deepEqual(texts.map(item => [item.line, item.text]), [[3, 'Välj rum'], [5, 'Rum …'], [7, 'Öppna ett rum'], [7, 'nu'], [8, 'Rum']]);
  const found = findOldWords(texts.map(item => item.text).join('\n'), parseGlossary(glossary), { file: 'x.tsx', kind: 'ui' });
  assert.deepEqual(found.map(item => item.matched), ['rum', 'Rum', 'rum', 'Rum']);
  assert.equal(findOldWords('operator-store och croupier_room', parseGlossary(glossary), { file: 'x.tsx', kind: 'ui' }).length, 0, 'code tokens are masked in UI text');
});

test('JSX text is read only inside elements: code after a closing tag, generics, comparisons and expressions stay code', () => {
  const source = [
    "const chip = (operator) => <Chip tone={operator.live ? 'on' : 'off'}>{operator.label}</Chip>;", // 1
    'const [tab, setTab] = useState<Tab>(rum ? room : lane);', //                                       2
    'if (a.start > b.start && room) count++;', //                                                       3
    'return <div>', //                                                                                   4
    '  {data && !operator ? <p role="alert">Bolaget {id} finns inte i rummet.</p> : null}', //           5
    '  <Empty action={<Link href="/x">Öppna ett rum</Link>} title="Inget rum" />', //                    6
    '  Text efter en tagg <b>i rummet</b> och efter {n} rum kvar.', //                                   7
    "  <option value=\"scene\">Ligg still i scenen</option>{' '}", //                                     8
    '</div>;', //                                                                                        9
    'const next = items.length > 0 && lane ? operator : null;', //                                       10
    "const description = <>Ett rum. {note}{table ? ' Bordet i rummet.' : ''}</>;", //                    11
  ].join('\n');
  const texts = [...visibleTexts(source)];
  assert.deepEqual(texts.map(item => [item.line, item.text]), [
    [5, 'Bolaget'], [5, 'finns inte i rummet.'], [6, 'Öppna ett rum'], [6, 'Inget rum'], [7, 'Text efter en tagg'], [7, 'i rummet'],
    [7, 'och efter'], [7, 'rum kvar.'], [8, 'Ligg still i scenen'], [11, 'Ett rum.'], [11, 'Bordet i rummet.'],
  ]);
  // A script without JSX reads only its strings: a comparison or an arrow is never a tag.
  const script = "const ok = a.length > 1 && room ? 'Välj rum' : lane;\nconst f = x => x > 2 ? operator : rum;\n";
  assert.deepEqual([...visibleTexts(script, { jsx: false })].map(item => item.text), ['Välj rum']);
});

test('template literals are read with each placeholder masked, and the strings inside a placeholder are read on their own', () => {
  const source = [
    'const a = `Sparad återställning släpps för: ${rooms.map(name).join("; ")}. Rummen öppnas inte.`;', // 1
    'const b = `${count} rum kvar`;', //               2: the placeholder keeps the phrase a phrase
    'const c = `/admin/rooms/${id}?flik=utseende`;', // 3: a path
    'const d = `${prefix}-${id}`, e = `${a}.${b}`;', // 4: ids
    'const f = `Spelbordet ${open ? `är i ${`rummet`}` : \'Pausat i rummet\'}', // 5: nested templates and strings
    '  kvar`;', //                                      6
    "const g = 'Ett rum';", //                          7: the scan resumes after the template
    'const p = `Första raden ${', //                    8: a multi-line template keeps its line breaks
    '  a', //                                           9
    '} med ett rum`;', //                               10
    'const h = `Inget lane ${`a ${`b`}`}', //          11: an unclosed backtick starts no template
  ].join('\n');
  const texts = [...visibleTexts(source, { jsx: false })];
  assert.deepEqual(texts.map(item => [item.line, item.text]), [
    [1, 'Sparad återställning släpps för: …. Rummen öppnas inte.'], [2, '… rum kvar'],
    [5, 'Spelbordet …\nkvar'], [5, 'är i …'], [5, 'Pausat i rummet'], [7, 'Ett rum'], [8, 'Första raden …\n\nmed ett rum'], [11, 'a …'],
  ]);
  const found = texts.flatMap(item => findOldWords(item.text, parseGlossary(glossary), { file: 'x.mjs', kind: 'ui', lineOffset: item.line - 1 }));
  assert.deepEqual(found.map(item => [item.line, item.matched]), [[1, 'Rummen'], [2, 'rum'], [5, 'rummet'], [7, 'rum'], [10, 'rum']],
    'a word in a multi-line template is reported on its own line');
});

test('a regular expression is skipped whole and a division is not one', () => {
  const source = [
    "const a = `x ${s.replace(/'/g, '')} y`;", //       1: a quote in a regular expression in a placeholder
    "const b = 'Ett rum';", //                           2
    'const r = /[`]/, q = a / b / c;', //               3: a backtick in a class, then divisions
    "const c = `tail`, d = 'Två rum';", //              4
    "if (/^'/.test(x)) return 'Tre rum';", //           5
  ].join('\n');
  assert.deepEqual([...visibleTexts(source, { jsx: false })].map(item => [item.line, item.text]), [[1, 'x … y'], [2, 'Ett rum'], [4, 'Två rum'], [5, 'Tre rum']]);
  assert.deepEqual([...visibleTexts("return <p title={/'/.test(a) ? 'Byt rum' : ''}>Ett rum</p>;")].map(item => item.text), ['Byt rum', 'Ett rum']);
});

test('class lists are code: className, class, cn/cva arguments and utility lists in constants never read border as bord', () => {
  const words = parseGlossary(`## Material\n\n| Ord i UI | Gamla ord som inte längre används |\n| --- | --- |\n| Bordsgrafik | bord (för bilden) |\n`);
  const source = [
    'const tone = cva(\'rounded border px-3\', {variants: {on: {true: "border-sg-mark border"}}});', // 1
    'return <div className="rounded-xl border border-sg-border p-4">', //                                2
    '  <p className={cn(\'border\', open && `border ${wide ? \'border x\' : \'\'}`)}>Ett bord med kant</p>', // 3
    '  <span className={`border ${x}`} title="Bordets bild">Byt bord</span>', //                           4
    '  <svg class="border bg" aria-label="Bord och border"/>', //                                         5
    '</div>;', //                                                                                          6
    "const label = 'Byt bordet', css = 'rounded-lg border bg-x', tpl = `border px-2 ${x}`;", //            7: class lists in constants
    "const short = 'border och bord', phrase = 'bord: 3 kvar', o = { class: 'Bord ett' };", //              8: words, not utilities
  ].join('\n');
  const texts = [...visibleTexts(source)];
  const found = findOldWords(texts.map(item => item.text).join('\n'), words, { file: 'x.tsx', kind: 'ui', includeAmbiguous: true });
  assert.deepEqual(found.map(item => item.matched), ['bord', 'Bordets', 'bord', 'Bord', 'border', 'bordet', 'border', 'bord', 'bord', 'Bord'],
    'class lists are blank; the same word in other strings is still found');
  assert.deepEqual(texts.filter(item => /border/.test(item.text)).map(item => [item.line, item.text]), [[5, 'Bord och border'], [8, 'border och bord']]);
  // Offsets and lines are kept, so the scan after a masked class list reports the right line.
  assert.deepEqual(texts.map(item => item.line), [3, 4, 4, 5, 7, 8, 8, 8]);
});

test('a lone word between tags is text, and a qualifier (i UI) checks a word in UI text only', () => {
  const words = parseGlossary(`## Spelbord\n\n| Ord i UI | Gamla ord som inte längre används |\n| --- | --- |\n| Spelbord | rum, room |\n| Sparad version | revision (i UI) |\n| Öppet | live (för öppet) |\n`);
  assert.deepEqual(words.words.map(entry => [entry.word, entry.ambiguous, entry.uiOnly]), [['rum', false, false], ['room', false, false], ['revision', false, true], ['live', true, false]]);
  const texts = [...visibleTexts('return <dl><dt>Rummen</dt><dd>{n}</dd><dd>revision</dd><dd>x</dd><dd>2</dd><dd>Live:</dd></dl>;')];
  assert.deepEqual(texts.map(item => item.text), ['Rummen', 'revision', 'Live:']);
  assert.deepEqual(findOldWords(texts.map(item => item.text).join('\n'), words, { file: 'x.tsx', kind: 'ui' }).map(item => item.matched), ['Rummen', 'revision']);
  assert.deepEqual(findOldWords('Varje sparning höjer revisionen.', words, { file: 'docs/a.md', kind: 'document' }), [], 'documents explain the code name');
  const result = checkTerminology({ files: ['apps/studio/x.tsx'], read: () => "const t = 'Läs in senaste revisionen';", glossaryPath: 'docs/TERMINOLOGI.md',
    glossarySource: `## Spelbord\n\n| Ord i UI | Gamla ord som inte längre används |\n| --- | --- |\n| Sparad version | revision (i UI) |\n` });
  assert.deepEqual([result.warnings.map(item => item.matched), result.glossary.uiOnly, result.glossary.ambiguous], [['revisionen'], ['revision'], []]);
});

test('an old word that differs from a retained code name only in case is checked in its own case', () => {
  const words = parseGlossary(`${glossary}\n## 9. Varumärke\n\n| Ord i UI | Gamla ord som inte längre används |\n| --- | --- |\n| Scoutgaming | Croupier, croupier, Staging |\n`);
  assert.deepEqual(words.words.filter(entry => ['Croupier', 'croupier', 'Staging'].includes(entry.word)).map(entry => [entry.word, entry.caseSensitive]), [['Croupier', true]],
    'the code name croupier and the plain name staging stay retained in any case');
  const found = findOldWords('Croupier Studio och croupier-v3, croupier och CROUPIER', words, { file: 'x.tsx', kind: 'ui' });
  assert.deepEqual(found.map(item => item.matched), ['Croupier']);
});

test('scope: reviewed documents and Studio UI files, never the glossary, incidents, tests or dependencies', () => {
  for (const path of ['docs/guide.md', 'START-HERE.md', 'AGENTS.md', 'apps/studio/docs/README.md', 'tools/system-map/README.md', 'packages/x/README.md']) {
    assert.equal(isDocumentTarget(path, 'docs/TERMINOLOGI.md'), true, path);
  }
  for (const path of ['docs/TERMINOLOGI.md', 'apps/studio/docs/TERMINOLOGI.md', 'docs/incidents/2026-10-31-x.md', 'apps/studio/lib/x.mjs', 'random-stuff-jakob/x.md', 'docs/data.json']) {
    assert.equal(isDocumentTarget(path, 'docs/TERMINOLOGI.md'), false, path);
  }
  for (const path of ['apps/studio/components/x.tsx', 'apps/studio/components/partner/views/team.jsx', 'apps/studio/lib/partner-words.mjs', 'apps/studio/client/admin/components/ui/kit.tsx', 'apps/studio/app/page.tsx']) {
    assert.equal(isUiTarget(path), true, path);
  }
  for (const path of ['apps/studio/components/x.test.tsx', 'apps/studio/test/admin/x.test.mjs', 'apps/studio/node_modules/x/index.mjs', 'apps/studio/docs/README.md',
    'apps/studio/lib/x.d.ts', 'apps/web/lib/x.mjs', 'apps/studio/public/x.js', 'apps/studio/client/admin/lib/dealers/x.test.mjs']) {
    assert.equal(isUiTarget(path), false, path);
  }
});

test('the check reports file, line, word and replacement per kind and treats qualified words as opt-in', () => {
  const files = {
    'docs/TERMINOLOGI.md': glossary,
    'docs/guide.md': 'Ett rum för varje operatör.\nLive betyder öppet.\n',
    'docs/incidents/2026-01-01-x.md': 'rum rum rum',
    'apps/studio/components/x.tsx': "export const copy = { title: 'Rum och lane', id: 'room-lane' };\n",
    'apps/studio/test/x.test.mjs': "const rum = 'rum';",
    'README.md': 'Se [ordlistan](docs/TERMINOLOGI.md) om `rum`.\n',
  };
  const run = options => checkTerminology({ files: Object.keys(files), read: path => files[path] ?? null, glossaryPath: 'docs/TERMINOLOGI.md', glossarySource: glossary, ...options });
  const result = run({});
  assert.equal(result.schemaVersion, 1);
  assert.deepEqual(result.scanned, { documents: 2, ui: 1 });
  assert.deepEqual(result.warnings.map(item => [item.file, item.line, item.kind, item.word, item.replacement]), [
    ['apps/studio/components/x.tsx', 1, 'ui', 'lane', 'Miljö'],
    ['apps/studio/components/x.tsx', 1, 'ui', 'rum', 'Spelbord'],
    ['docs/guide.md', 1, 'document', 'operatör', 'Bolag'],
    ['docs/guide.md', 1, 'document', 'rum', 'Spelbord'],
  ]);
  assert.deepEqual(result.counts, { document: 2, ui: 2, glossary: 0, byWord: { lane: 1, rum: 2, operatör: 1 } });
  assert.deepEqual(result.glossary.ambiguous, ['live (för öppet)']);
  const ambiguous = run({ includeAmbiguous: true });
  assert.ok(ambiguous.warnings.some(item => item.word === 'live' && item.line === 2 && item.note === 'för öppet'));
  assert.deepEqual(run({ scope: 'ui' }).warnings.map(item => item.kind), ['ui', 'ui']);
  const missingColumn = checkTerminology({ files: Object.keys(files), read: path => files[path], glossaryPath: 'docs/TERMINOLOGI.md', glossarySource: '# Ordlista\n' });
  assert.deepEqual(missingColumn.warnings.map(item => item.kind), ['glossary']);
  assert.equal(missingColumn.scanned.documents, 0);
  assert.deepEqual(checkTerminology({ files: [], read: () => null, glossaryPath: null, glossarySource: null }).warnings.map(item => item.kind), ['glossary']);
});

test('the command reads tracked files of the repository it runs in and blocks only with --strict', t => {
  const root = mkdtempSync(join(tmpdir(), 'terminology-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = isolatedGitEnvironment();
  const git = args => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' });
  git(['init', '-q']);
  const write = (path, content) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); };
  write('docs/TERMINOLOGI.md', glossary);
  write('docs/guide.md', 'Ett rum.\n');
  write('docs/untracked.md', 'rum rum\n');
  write('apps/studio/components/x.tsx', "const t = 'Välj lane';\n");
  git(['add', 'docs/TERMINOLOGI.md', 'docs/guide.md', 'apps/studio/components/x.tsx']);
  const script = fileURLToPath(new URL('../../tools/check-terminology.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, env, encoding: 'utf8' });
  const json = run('--json');
  assert.equal(json.status, 0, json.stderr);
  const result = JSON.parse(json.stdout);
  assert.equal(result.glossary.path, 'docs/TERMINOLOGI.md');
  assert.deepEqual(result.warnings.map(item => `${item.file}:${item.line} ${item.word}`), ['apps/studio/components/x.tsx:1 lane', 'docs/guide.md:1 rum']);
  const text = run();
  assert.equal(text.status, 0);
  assert.match(text.stdout, /docs\/guide\.md:1: "rum" är ett gammalt ord för Spelbord \[document\]/);
  assert.match(text.stdout, /1 ord med förbehåll kontrolleras bara med --include-ambiguous: live \(för öppet\)/);
  assert.equal(run('--strict').status, 1);
  assert.equal(run('--scope', 'ui', '--strict', '--json').status, 1);
  assert.equal(run('--bogus').status, 1);
  git(['rm', '-q', '--cached', 'docs/TERMINOLOGI.md']);
  const without = run('--json');
  assert.equal(without.status, 0);
  assert.deepEqual(JSON.parse(without.stdout).warnings.map(item => item.kind), ['glossary']);
  assert.equal(run('--strict').status, 1, 'a missing glossary is a warning, strict mode still refuses');
});
