import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildReport, checkAll, loadPolicy, normalizeFindings, renderMarkdown, runCheck, writeReport, POLICY_PATH } from '../../tools/check-all.mjs';
import { isolatedGitEnvironment } from '../../tools/precommit-checks.mjs';

const committedPolicy = () => readFileSync(new URL('../../tools/kretslopp-policy.json', import.meta.url), 'utf8');

test('the committed policy is valid, names existing tools and keeps the report under .cache', () => {
  const policy = loadPolicy(committedPolicy());
  assert.equal(policy.reportDirectory, '.cache/check-all');
  assert.ok(policy.checks.length >= 5);
  for (const check of policy.checks) {
    if (!check.optional) assert.ok(existsSync(new URL('../../' + check.tool, import.meta.url)), `${check.id}: ${check.tool}`);
    for (const path of check.registers) assert.ok(!path.includes('..') && !path.startsWith('/'), path);
  }
  assert.deepEqual(policy.checks.filter(check => check.optional).map(check => check.id), ['environments']);
});

test('policy validation refuses missing ids, tools outside tools/ and report folders outside .cache', () => {
  const base = check => JSON.stringify({ schemaVersion: 1, checks: [{ id: 'one', label: 'One', tool: 'tools/one.mjs', ...check }] });
  assert.doesNotThrow(() => loadPolicy(base({})));
  assert.throws(() => loadPolicy(JSON.stringify({ schemaVersion: 2, checks: [] })), /schemaVersion 1/);
  assert.throws(() => loadPolicy(JSON.stringify({ schemaVersion: 1, reportDirectory: 'docs/out', checks: [{ id: 'a', label: 'A', tool: 'tools/a.mjs' }] })), /under \.cache/);
  assert.throws(() => loadPolicy(base({ tool: '../outside.mjs' })), /tool under tools/);
  assert.throws(() => loadPolicy(base({ id: 'Bad Id' })), /kebab-case id/);
  assert.throws(() => loadPolicy(base({ format: 'xml' })), /unknown format/);
  assert.throws(() => loadPolicy(base({ args: [1] })), /args must be strings/);
  assert.throws(() => loadPolicy(JSON.stringify({ schemaVersion: 1, checks: [{ id: 'a', label: 'A', tool: 'tools/a.mjs' }, { id: 'a', label: 'B', tool: 'tools/b.mjs' }] })), /unique/);
});

test('every tool output shape becomes the same warning records', () => {
  const warnings = { id: 'w', format: 'json-warnings' };
  const json = normalizeFindings(warnings, { status: 0, stdout: JSON.stringify({ warnings: [{ file: 'docs/a.md', line: 3, kind: 'document', word: 'rum', matched: 'rummet', replacement: 'Spelbord' }, { file: 't.mjs', line: 1, category: 'content-hash', detail: 'SHA' }], errors: [] }), stderr: '' });
  assert.deepEqual(json.warnings, [
    { file: 'docs/a.md', line: 3, category: 'document', detail: '"rummet" är ett gammalt ord för Spelbord' },
    { file: 't.mjs', line: 1, category: 'content-hash', detail: 'SHA' },
  ]);
  const errors = normalizeFindings({ id: 'd', format: 'json-errors' }, { status: 1, stdout: JSON.stringify({ errors: [{ file: 'docs/g.md', line: 2, target: 'lost.md', reason: 'Target is not a tracked file or directory' }] }), stderr: '' });
  assert.deepEqual(errors.warnings, [{ file: 'docs/g.md', line: 2, category: 'd', detail: 'Target is not a tracked file or directory: lost.md' }]);
  const lines = normalizeFindings({ id: 'orphan-tests', format: 'lines' }, { status: 1, stdout: 'Separate Python inventory under services/: 0 files.\n', stderr: 'Orphan JavaScript/TypeScript tests:\ntest/new.mjs\napps/x/test/y.mjs:4: registered test file is missing\n' });
  assert.deepEqual(lines.warnings, [
    { category: 'orphan-tests', file: null, line: null, detail: 'test/new.mjs' },
    { category: 'orphan-tests', file: 'apps/x/test/y.mjs', line: 4, detail: 'registered test file is missing' },
  ]);
  assert.deepEqual(normalizeFindings({ id: 'env', format: 'lines' }, { status: 0, stdout: 'Environment variable registry matches checked deployment entrypoints.\n', stderr: '' }).warnings, []);
  assert.deepEqual(normalizeFindings({ id: 'auto', format: 'auto' }, { status: 0, stdout: JSON.stringify({ warnings: [{ detail: 'x' }] }), stderr: '' }).warnings, [{ file: null, line: null, category: 'auto', detail: 'x' }]);
  assert.deepEqual(normalizeFindings({ id: 'auto', format: 'auto' }, { status: 1, stdout: 'not json\n', stderr: '' }).warnings, [{ category: 'auto', file: null, line: null, detail: 'not json' }]);
  assert.equal(normalizeFindings({ id: 'silent', format: 'lines' }, { status: 1, stdout: '', stderr: '' }).warnings[0].detail, 'Verktyget gav exitkod 1 utan läsbara fynd.');
  const registry = normalizeFindings(warnings, { status: 1, stdout: JSON.stringify({ warnings: [], errors: ['tools/x.json: bad entry'] }), stderr: '' });
  assert.deepEqual(registry, { warnings: [], errors: ['tools/x.json: bad entry'] });
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'check-all-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, content) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); };
  write('tools/ok.mjs', "console.log(JSON.stringify({ warnings: [] }));\n");
  write('tools/warn.mjs', "console.log(JSON.stringify({ warnings: [{ file: 'docs/a.md', line: 2, category: 'document', detail: 'gammalt ord' }, { file: 'docs/b.md', line: 1, category: 'ui', detail: 'gammalt ord' }] }));\nprocess.exitCode = 0;\n");
  write('tools/lines.mjs', "console.error('docs/c.md:7: broken: lost.md');\nprocess.exitCode = 1;\n");
  write('tools/crash.mjs', "console.error('TypeError: boom');\nprocess.exit(2);\n");
  write(POLICY_PATH, JSON.stringify({ schemaVersion: 1, reportDirectory: '.cache/check-all', checks: [
    { id: 'ok', label: 'Grön', tool: 'tools/ok.mjs', args: [], format: 'json-warnings', registers: ['docs/README.md'] },
    { id: 'warn', label: 'Varnar', tool: 'tools/warn.mjs', args: [], format: 'json-warnings', registers: ['docs/TERMINOLOGI.md'] },
    { id: 'lines', label: 'Rader', tool: 'tools/lines.mjs', args: [], format: 'lines' },
    { id: 'missing', label: 'Valfri', tool: 'tools/missing.mjs', optional: true },
  ] }));
  return { root, write };
}

test('runCheck runs real tools in a fixture root and classifies ok, warnings, skipped and failed', t => {
  const { root, write } = fixture(t);
  const policy = loadPolicy(readFileSync(join(root, POLICY_PATH), 'utf8'));
  const results = policy.checks.map(check => runCheck(check, { root }));
  assert.deepEqual(results.map(check => [check.id, check.status, check.exitCode, check.warnings.length]), [['ok', 'ok', 0, 0], ['warn', 'warnings', 0, 2], ['lines', 'warnings', 1, 1], ['missing', 'skipped', null, 0]]);
  assert.deepEqual(results[1].counts, { document: 1, ui: 1 });
  assert.deepEqual(results[2].warnings, [{ category: 'lines', file: 'docs/c.md', line: 7, detail: 'broken: lost.md' }]);
  assert.match(results[3].note, /Valfritt verktyg saknas/);
  const crash = runCheck({ id: 'crash', label: 'Kraschar', tool: 'tools/crash.mjs', args: [], format: 'auto', optional: false, registers: [] }, { root });
  assert.equal(crash.status, 'failed');
  assert.match(crash.note, /exitkod 2/);
  assert.deepEqual(crash.errors, ['TypeError: boom']);
  const required = runCheck({ id: 'absent', label: 'Saknas', tool: 'tools/absent.mjs', args: [], format: 'auto', optional: false, registers: [] }, { root });
  assert.equal(required.status, 'failed');
  const stubbed = runCheck(policy.checks[0], { root, run: () => ({ error: Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }), status: null, stdout: '', stderr: '' }) });
  assert.equal(stubbed.status, 'failed');
  assert.match(stubbed.note, /EACCES/);
  write('tools/ok.mjs', "console.log('{');\nprocess.exitCode = 1;\n");
  assert.deepEqual(runCheck(policy.checks[0], { root }).warnings, [{ category: 'ok', file: null, line: null, detail: '{' }], 'unparseable output on exit 1 is still kept as a finding');
});

test('the report is one JSON and one bounded Markdown file under .cache, with exit 0 for warnings only', t => {
  const { root } = fixture(t);
  const env = isolatedGitEnvironment();
  execFileSync('git', ['init', '-q'], { cwd: root, env });
  const { policy, report } = checkAll({ root });
  assert.equal(report.schemaVersion, 1);
  assert.match(report.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.equal(report.revision, null, 'an unborn fixture repository has no revision to claim');
  assert.deepEqual(report.totals, { checks: 4, warnings: 3, failed: 0, skipped: 1 });
  assert.equal(report.policy, POLICY_PATH);
  const { directory, markdown } = writeReport(report, { root });
  assert.equal(directory, join(root, '.cache', 'check-all'));
  assert.deepEqual(JSON.parse(readFileSync(join(directory, 'report.json'), 'utf8')).totals, report.totals);
  assert.equal(readFileSync(join(directory, 'report.md'), 'utf8'), markdown);
  assert.match(markdown, /^# Kretsloppsrapport\n/);
  assert.match(markdown, /\| Varnar \| `tools\/warn\.mjs` \| varningar \| 2 \| document 1, ui 1 \|/);
  assert.match(markdown, /\| Valfri \| `tools\/missing\.mjs` \| hoppad \(Valfritt verktyg saknas; kontrollen hoppas över\.\) \| 0 \| – \|/);
  assert.match(markdown, /- `docs\/a\.md:2` \[document\] gammalt ord/);
  assert.match(markdown, /## Så läser du rapporten/);
  assert.throws(() => writeReport(report, { root, outputDir: 'docs/report' }), /under repots \.cache/);
  assert.throws(() => writeReport(report, { root, outputDir: '.cache' }), /under repots \.cache/);
  assert.throws(() => checkAll({ root, only: ['nope'] }), /Unknown check id/);
  assert.deepEqual(checkAll({ root, only: ['ok'] }).report.checks.map(check => check.id), ['ok']);
  const many = buildReport({ policy, root, results: [{ id: 'x', label: 'X', tool: 'tools/x.mjs', args: [], optional: false, registers: [], status: 'warnings', exitCode: 0, durationMs: 1, errors: [], counts: { c: 40 },
    warnings: Array.from({ length: 40 }, (_, index) => ({ file: 'f.md', line: index + 1, category: 'c', detail: 'd' })) }] });
  const bounded = renderMarkdown(many);
  assert.equal((bounded.match(/^- `f\.md:/gm) ?? []).length, 25);
  assert.match(bounded, /… 15 fler i report\.json/);
});
