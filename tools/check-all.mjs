import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolatedGitEnvironment } from './precommit-checks.mjs';

// The circulation report: every reading check in tools/kretslopp-policy.json runs
// once, its findings become warnings in one report under .cache/check-all/, and
// Atlas shows the same report. Warnings never fail this command; only a check
// that could not run does. --strict turns warnings into exit 1 for a hook.
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const POLICY_PATH = 'tools/kretslopp-policy.json';
export const STATUSES = Object.freeze(['ok', 'warnings', 'failed', 'skipped']);
const FORMATS = new Set(['json-warnings', 'json-errors', 'lines', 'auto']);
const MD_WARNINGS_PER_CHECK = 25;

export function loadPolicy(text) {
  const policy = JSON.parse(text);
  if (policy?.schemaVersion !== 1 || !Array.isArray(policy.checks) || !policy.checks.length) throw Error(`${POLICY_PATH}: schemaVersion 1 with a non-empty checks list is required`);
  const directory = policy.reportDirectory ?? '.cache/check-all';
  if (typeof directory !== 'string' || !directory.startsWith('.cache/') || directory.includes('..') || directory.includes('\\')) throw Error(`${POLICY_PATH}: reportDirectory must be under .cache/`);
  const ids = new Set();
  for (const check of policy.checks) {
    if (!/^[a-z][a-z0-9-]*$/.test(check?.id ?? '') || ids.has(check.id)) throw Error(`${POLICY_PATH}: every check needs a unique kebab-case id`);
    ids.add(check.id);
    if (typeof check.label !== 'string' || !check.label.trim()) throw Error(`${POLICY_PATH}: ${check.id} needs a label`);
    if (typeof check.tool !== 'string' || !/^tools\/[\w./-]+\.mjs$/.test(check.tool) || check.tool.includes('..')) throw Error(`${POLICY_PATH}: ${check.id} needs a tool under tools/`);
    if (!Array.isArray(check.args ?? []) || (check.args ?? []).some(arg => typeof arg !== 'string')) throw Error(`${POLICY_PATH}: ${check.id} args must be strings`);
    if (!FORMATS.has(check.format ?? 'auto')) throw Error(`${POLICY_PATH}: ${check.id} has an unknown format`);
    if (!Array.isArray(check.registers ?? []) || (check.registers ?? []).some(path => typeof path !== 'string')) throw Error(`${POLICY_PATH}: ${check.id} registers must be paths`);
    if (check.category !== undefined && (typeof check.category !== 'string' || !check.category.trim())) throw Error(`${POLICY_PATH}: ${check.id} category must be a word`);
    for (const flag of ['optional', 'local', 'strict']) if (check[flag] !== undefined && typeof check[flag] !== 'boolean') throw Error(`${POLICY_PATH}: ${check.id} ${flag} must be true or false`);
    const expects = check.expects;
    if (expects !== undefined && (!expects || typeof expects !== 'object' || Array.isArray(expects)
      || (expects.schemaVersion !== undefined && !Number.isInteger(expects.schemaVersion))
      || !Array.isArray(expects.lists ?? []) || (expects.lists ?? []).some(name => typeof name !== 'string' || !name))) {
      throw Error(`${POLICY_PATH}: ${check.id} expects must be { schemaVersion?, lists? }`);
    }
    if (expects !== undefined && (check.format ?? 'auto') === 'lines') throw Error(`${POLICY_PATH}: ${check.id} expects needs a JSON format`);
  }
  return { ...policy, reportDirectory: directory, checks: policy.checks.map(check => ({ args: [], format: 'auto', optional: false, local: false, strict: false, registers: [], category: 'övrigt', ...check })) };
}

// The repository is public with external collaborators, so cloud keys never become
// repository secrets. A check marked local runs only outside CI, where the keys
// live in the operator's own .env.local; check-all passes the environment through
// unchanged and never loads or prints a value.
export const inCi = env => Boolean(env.CI || env.GITHUB_ACTIONS);

// A tool that exits 1 with a stack trace or an uncaught error did not report
// findings; it crashed. Findings are lines or JSON, never "Error: ... at ...".
export function looksLikeCrash(stdout, stderr) {
  const text = `${stderr}\n${stdout}`;
  return /\n\s+at\s+\S+.*\(?(?:node:|file:|[A-Za-z]:\\|\/)/.test(text) || /^(?:\w*Error|Error \[\w+\]):/m.test(text) || /requires the locked|Cannot (?:find|inspect)|ENOENT|EACCES/.test(text);
}

const location = text => {
  const match = /^((?:[\w.@-]+\/)*[\w.@-]+\.\w+):(\d+)(?::\d+)?:?\s*(.*)$/.exec(text);
  return match ? { file: match[1], line: Number(match[2]), detail: match[3] || text } : { file: null, line: null, detail: text };
};

function parseLines(check, stdout, stderr) {
  const noise = /^(?:Checked \d+|Separate Python inventory|Environment variable registry matches|Documentation relative links|Orphan JavaScript\/TypeScript tests:|Ordlista:|Granskade \d+)/;
  return `${stderr}\n${stdout}`.split(/\r?\n/).map(line => line.trim()).filter(line => line && !noise.test(line))
    .map(line => ({ category: check.id, ...location(line) }));
}

const describe = value => value === null ? 'null' : Array.isArray(value) ? 'en lista' : typeof value === 'object' ? 'ett objekt' : typeof value;

// Why a JSON report cannot be read as the check's contract, or null when it can. A
// JSON tool answers with one object; auto takes warnings or errors from it, and
// expects (in the policy) adds the tool's own schemaVersion and lists.
export function unreadableReason(check, stdout, parsed) {
  if (!String(stdout ?? '').trim()) return 'tom utdata';
  if (parsed === undefined) return 'ingen JSON';
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return `${describe(parsed)}, inte ett objekt`;
  const format = check.format ?? 'auto';
  if (format === 'json-warnings' && !Array.isArray(parsed.warnings)) return 'saknar listan warnings';
  if (format === 'json-errors' && !Array.isArray(parsed.errors)) return 'saknar listan errors';
  if (format === 'auto' && !Array.isArray(parsed.warnings) && !Array.isArray(parsed.errors)) return 'saknar listan warnings eller errors';
  const expects = check.expects ?? {};
  if (expects.schemaVersion !== undefined && parsed.schemaVersion !== expects.schemaVersion) return `schemaVersion ${JSON.stringify(parsed.schemaVersion ?? null)}, väntade ${expects.schemaVersion}`;
  for (const name of expects.lists ?? []) if (!Array.isArray(parsed[name])) return `saknar listan ${name}`;
  return null;
}

// Each tool keeps its own output; this is the one place that reads it. Besides
// warnings and errors a JSON tool may carry data (check-environments: environments,
// branches, the team's Blob stores and their counts); everything but warnings/errors/counts is kept for Atlas.
// A JSON report in another shape is never "no warnings": it becomes the warning
// "Rapporten kunde inte läsas (...)" with unreadable: true, which Atlas shows as such.
export function normalizeFindings(check, { status, stdout, stderr }) {
  const parsed = (() => { try { return JSON.parse(stdout); } catch { return undefined; } })();
  const declared = check.format ?? 'auto';
  if (declared !== 'lines') {
    const reason = unreadableReason(check, stdout, parsed);
    // Exit 1 without a JSON object is a crash (a stack trace, an uncaught error), not a report.
    if (reason && status === 1 && (!parsed || typeof parsed !== 'object')) return { warnings: [], errors: [], data: null, crashed: true, unreadable: false };
    if (reason) {
      return { warnings: [{ file: null, line: null, category: 'unreadable', detail: `Rapporten kunde inte läsas (${reason}).` }], errors: [], data: null, crashed: false, unreadable: true, reason };
    }
  }
  const format = declared === 'auto' ? (Array.isArray(parsed.warnings) ? 'json-warnings' : 'json-errors') : declared;
  let warnings = [];
  const errors = Array.isArray(parsed?.errors) && format === 'json-warnings' ? parsed.errors.map(String) : [];
  const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? Object.fromEntries(Object.entries(parsed).filter(([key]) => !['warnings', 'errors', 'counts', 'schemaVersion'].includes(key))) : null;
  if (format === 'json-warnings' && Array.isArray(parsed?.warnings)) {
    warnings = parsed.warnings.map(warning => ({ file: warning.file ?? null, line: Number.isInteger(warning.line) ? warning.line : null,
      category: warning.category ?? warning.kind ?? check.id,
      detail: warning.detail ?? (warning.word ? `"${warning.matched ?? warning.word}" är ett gammalt ord för ${warning.replacement || warning.concept || '?'}` : warning.note ?? warning.message ?? JSON.stringify(warning)) }));
  } else if (format === 'json-errors' && Array.isArray(parsed?.errors)) {
    warnings = parsed.errors.map(error => ({ file: error.file ?? null, line: Number.isInteger(error.line) ? error.line : null, category: error.category ?? check.id,
      detail: error.detail ?? ([error.reason, error.target].filter(Boolean).join(': ') || JSON.stringify(error)) }));
  } else if (format === 'lines') {
    warnings = status === 0 ? [] : parseLines(check, stdout, stderr);
  }
  // JSON output is complete in itself: exit 1 with empty lists (a --strict run, a registry error) adds no text findings.
  if (!warnings.length && !errors.length && status === 1 && format === 'lines') warnings = [{ file: null, line: null, category: check.id, detail: 'Verktyget gav exitkod 1 utan läsbara fynd.' }];
  const crashed = status === 1 && format === 'lines' && looksLikeCrash(stdout, stderr);
  return { warnings, errors, data: data && Object.keys(data).length ? data : null, crashed, unreadable: false };
}

export function runCheck(check, { root = repositoryRoot, run = spawnSync, env = isolatedGitEnvironment() } = {}) {
  const started = Date.now();
  const tool = resolve(root, check.tool);
  const base = { id: check.id, label: check.label, category: check.category, tool: check.tool, args: check.args, optional: check.optional, local: check.local, registers: check.registers };
  // skipped says why: missing (the file is not here) or local (it is here but needs keys outside CI).
  if (!existsSync(tool)) {
    return { ...base, status: check.optional ? 'skipped' : 'failed', skipped: check.optional ? 'missing' : null, exitCode: null, durationMs: 0, warnings: [], errors: [], counts: {}, data: null,
      note: check.optional ? 'Valfritt verktyg saknas; kontrollen hoppas över.' : 'Verktyget saknas.' };
  }
  if (check.local && inCi(env)) {
    return { ...base, status: 'skipped', skipped: 'local', exitCode: null, durationMs: 0, warnings: [], errors: [], counts: {}, data: null,
      note: 'Körs bara lokalt: verktyget finns, men kontrollen behöver nycklar som aldrig läggs i CI för det publika repot.' };
  }
  const result = run(process.execPath, [tool, ...check.args], { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const durationMs = Date.now() - started;
  const firstError = () => String(result.stderr ?? '').split(/\r?\n/).find(line => line.trim()) ?? String(result.stdout ?? '').split(/\r?\n/).find(line => line.trim()) ?? '';
  if (result.error || result.signal || ![0, 1].includes(result.status)) {
    const reason = result.error?.message ?? (result.signal ? `avbröts av ${result.signal}` : `exitkod ${result.status}`);
    return { ...base, status: 'failed', exitCode: result.status ?? null, durationMs, warnings: [], errors: [firstError()].filter(Boolean), counts: {}, data: null,
      note: `Kontrollen kunde inte köras: ${reason}.` };
  }
  const { warnings, errors, data, crashed, unreadable, reason } = normalizeFindings(check, { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' });
  if (crashed) {
    return { ...base, status: 'failed', exitCode: result.status, durationMs, warnings: [], errors: [firstError()].filter(Boolean), counts: {}, data: null,
      note: 'Kontrollen kunde inte köras: verktyget avbröts med ett fel i stället för fynd.' };
  }
  // Unknown is not green: the check counts as not run (totals.failed, exit 1) and keeps its one warning.
  if (unreadable) {
    return { ...base, status: 'failed', unreadable: true, exitCode: result.status, durationMs, warnings, errors: [], counts: { unreadable: 1 }, data: null,
      note: `Rapporten kunde inte läsas (${reason}); utfallet är okänt, inte grönt.` };
  }
  // A registry error (a stale exception entry, an invalid list) is a finding about the
  // register, visible under its own category; the check itself ran and stays a warning.
  const all = [...warnings, ...errors.map(error => ({ file: null, line: null, category: 'registry', detail: error }))];
  const counts = {};
  for (const warning of all) counts[warning.category] = (counts[warning.category] ?? 0) + 1;
  return { ...base, status: all.length ? 'warnings' : 'ok', exitCode: result.status, durationMs, warnings: all, errors, counts, data,
    note: errors.length ? 'Registret behöver rättas; se kategorin registry.' : '' };
}

function gitValue(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: isolatedGitEnvironment() });
  return result.status === 0 ? result.stdout.trim() : null;
}

export function buildReport({ policy, results, root = repositoryRoot, now = new Date() }) {
  const revision = gitValue(root, ['rev-parse', '--verify', 'HEAD']);
  const changed = gitValue(root, ['status', '--porcelain', '--untracked-files=no']);
  const totals = { checks: results.length, warnings: results.reduce((sum, item) => sum + item.warnings.length, 0),
    failed: results.filter(item => item.status === 'failed').length, skipped: results.filter(item => item.status === 'skipped').length,
    unreadable: results.filter(item => item.unreadable).length };
  return { schemaVersion: 1, generatedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'), revision: /^[a-f0-9]{40,64}$/.test(revision ?? '') ? revision : null,
    workingTree: { changedTrackedFiles: changed === null ? null : changed.split(/\r?\n/).filter(Boolean).length },
    policy: POLICY_PATH, reportDirectory: policy.reportDirectory, totals, checks: results,
    limits: 'Varningar är avvikelser mot repots register, inte verifierade produktfel. Rapporten är en ögonblicksbild av arbetskopian; inga tester har körts och ingen drift har observerats.' };
}

const statusWord = { ok: 'inga varningar', warnings: 'varningar', failed: 'kunde inte köras', skipped: 'hoppad' };
export function renderMarkdown(report) {
  const lines = [`# Kretsloppsrapport`, '', `Genererad ${report.generatedAt} på ${report.revision ? report.revision.slice(0, 12) : 'okänd revision'}`
    + (report.workingTree.changedTrackedFiles ? ` med ${report.workingTree.changedTrackedFiles} ändrade spårade filer` : '') + `. ${report.totals.warnings} varningar från ${report.totals.checks} kontroller`
    + (report.totals.failed ? `, ${report.totals.failed} kunde inte köras` : '') + (report.totals.skipped ? `, ${report.totals.skipped} hoppade` : '') + '.', '',
    '| Kontroll | Kategori | Verktyg | Utfall | Varningar | Per kategori |', '| --- | --- | --- | --- | --- | --- |'];
  for (const check of report.checks) {
    const categories = Object.entries(check.counts).map(([name, count]) => `${name} ${count}`).join(', ') || '–';
    lines.push(`| ${check.label} | ${check.category ?? 'övrigt'} | \`${check.tool}\` | ${statusWord[check.status]}${check.note ? ` (${check.note})` : ''} | ${check.warnings.length} | ${categories} |`);
  }
  for (const check of report.checks.filter(item => item.warnings.length || item.errors.length)) {
    lines.push('', `## ${check.label}`, '');
    for (const error of check.errors) lines.push(`- Fel: ${error}`);
    for (const warning of check.warnings.slice(0, MD_WARNINGS_PER_CHECK)) {
      lines.push(`- ${warning.file ? `\`${warning.file}${warning.line ? ':' + warning.line : ''}\` ` : ''}[${warning.category}] ${warning.detail}`);
    }
    if (check.warnings.length > MD_WARNINGS_PER_CHECK) lines.push(`- … ${check.warnings.length - MD_WARNINGS_PER_CHECK} fler i report.json`);
  }
  lines.push('', '## Så läser du rapporten', '',
    '- En varning är en avvikelse mellan repot och dess register (ordlistan, miljövariabelregistret, svitregistret, undantagslistorna). Här blockerar den inget; dokumentlänkar, miljövariabler och oregistrerade prov är dessutom egna lås i full regression och CI.',
    '- Kategorin `unreadable` betyder att verktygets rapport saknade sitt kontrakt; kontrollens utfall är då okänt, inte grönt.',
    '- Rätta avvikelsen eller registret, aldrig genom att stänga av kontrollen. Ett avsiktligt undantag registreras med motivering i respektive undantagsfil.',
    '- `report.json` i samma mapp har varje varning med fil och rad. Atlas (`python tools/atlas.py --check`) kör kontrollerna och visar utfallet under Kodkedjor → Kretslopp och Miljöer.',
    `- ${report.limits}`);
  return lines.join('\n') + '\n';
}

// One line per check for a PR comment or step summary; the full report stays in the artifact.
export function renderSummary(report) {
  const parts = report.checks.map(check => `${check.label}: ${check.unreadable ? 'rapporten kunde inte läsas' : check.status === 'warnings' ? `${check.warnings.length} varningar` : statusWord[check.status]}`);
  const unreadable = report.totals.unreadable ? ` (varav ${report.totals.unreadable} med oläslig rapport)` : '';
  return `Kretslopp ${report.revision ? report.revision.slice(0, 12) : ''}: ${report.totals.warnings} varningar, ${report.totals.failed} kunde inte köras${unreadable}. ${parts.join(' · ')}.`;
}

export function parseArgs(args) {
  const options = { json: false, strict: false, policy: POLICY_PATH, outputDir: null, only: null };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '--policy' && args[i + 1]) options.policy = args[++i];
    else if (arg === '--output-dir' && args[i + 1]) options.outputDir = args[++i];
    else if (arg === '--only' && args[i + 1]) options.only = args[++i].split(',').filter(Boolean);
    else throw Error('Usage: node tools/check-all.mjs [--json] [--strict] [--only id,id] [--policy <path>] [--output-dir <.cache/...>]');
  }
  return options;
}

export function checkAll({ root = repositoryRoot, policyPath = POLICY_PATH, only = null, run } = {}) {
  const policy = loadPolicy(readFileSync(resolve(root, policyPath), 'utf8'));
  const selected = only ? policy.checks.filter(check => only.includes(check.id)) : policy.checks;
  if (only && selected.length !== only.length) throw Error(`Unknown check id in --only: ${only.filter(id => !policy.checks.some(check => check.id === id)).join(', ')}`);
  const results = selected.map(check => runCheck(check, { root, ...(run ? { run } : {}) }));
  return { policy, report: buildReport({ policy, results, root }) };
}

export function writeReport(report, { root = repositoryRoot, outputDir = report.reportDirectory } = {}) {
  const directory = resolve(root, outputDir);
  const inside = relative(resolve(root, '.cache'), directory);
  if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw Error('Rapportmappen måste ligga under repots .cache/.');
  mkdirSync(directory, { recursive: true });
  const markdown = renderMarkdown(report);
  writeFileSync(resolve(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  writeFileSync(resolve(directory, 'report.md'), markdown);
  writeFileSync(resolve(directory, 'summary.txt'), renderSummary(report) + '\n');
  return { directory, markdown };
}

export function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  const { report } = checkAll({ policyPath: options.policy, only: options.only });
  const { directory, markdown } = writeReport(report, { outputDir: options.outputDir ?? report.reportDirectory });
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(markdown);
    console.log(`Rapport: ${directory}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) { try { appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown); } catch { /* the summary is optional */ } }
  if (report.totals.failed) return 1;
  return options.strict && report.totals.warnings ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
