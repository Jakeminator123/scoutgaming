import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { registeredTestFiles } from './check-orphan-tests.mjs';
import { repositoryRootOf, trackedFiles, trackedReader, unsafePath } from './repository-files.mjs';

// A test that asserts a stored hash, a Blob address, a counted inventory, a
// commit, an environment identity or a version number locks data instead of
// behavior: it fails when the data changes, not when the product breaks.
// Findings are warnings with file:line and category; intentional locks (a frozen
// contract whose hash is the contract) are registered with a reason in
// tools/test-locks-exceptions.json.
export const EXCEPTIONS_PATH = 'tools/test-locks-exceptions.json';
export const CAPABILITY_CONTRACT_PATH = 'packages/presentation/capability-contract.mjs';
// The suite registry decides what a test is: every file a run_node_tests line registers,
// also tests beside the code (apps/studio/components/**/*.test.mjs, …/deploy/*.test.mjs).
export const SUITE_REGISTRY_PATH = '.githooks/pre-commit-full';
export const CATEGORIES = Object.freeze({
  'content-hash': 'bokstavlig SHA-256/MD5 av innehåll',
  'commit-sha': 'fast commit-SHA',
  'blob-reference': 'Blob-sökväg, Blob-URL eller lagrings-id',
  'content-count': 'räknat antal externt innehåll',
  'environment-id': 'fast miljö- eller tjänsteidentitet',
  'version-gate': 'fast versionsgrind äldre än capability-contract',
});
const TEST_EXTENSIONS = /\.(?:mjs|js|cjs|ts|mts|cts|tsx)$/;
const unsafe = unsafePath;
const SYNTHETIC_HOST = /fixture|example|synthetic|localhost|\.test\b|\.invalid\b|\.local\b/i;
// Real Render/Vercel hosts carry the product's names (the glossary's infrastructure
// table); isolated.onrender.com or other.vercel.app are made up by the test.
const PRODUCT_HOST = /croupier|scoutgaming/i;
// aaaa…, ABCDEF0123… and 0123456789… are stand-ins, not stored values.
const syntheticHex = value => new Set(value.toLowerCase()).size <= 5 || /abcdef0123|0123456789|deadbeef|cafebabe/i.test(value);

const scannable = path => TEST_EXTENSIONS.test(path) && !/\.d\.[cm]?ts$/.test(path) && !unsafe(path);

// A helper or fixture that registered tests import lives in a test directory; it can lock
// data as well as the test itself, so it is scanned even though no runner names it.
export function isTestTreeFile(path) {
  return scannable(path) && path.split('/').slice(0, -1).some(part => part === 'test' || part === 'tests');
}

// Candidates: what the suite registry runs, plus the helpers and fixtures in test directories.
export function testCandidates(files, suiteText) {
  const registered = new Set(registeredTestFiles(suiteText, files.filter(scannable)));
  const candidates = files.filter(path => registered.has(path) || isTestTreeFile(path)).sort();
  return { candidates, registered: registered.size, besideCode: [...registered].filter(path => !isTestTreeFile(path)).length };
}

// Comments describe; only code and strings can lock. Offsets are kept so line
// numbers stay exact.
export function withoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|`(?:\\.|[^`\\])*`/g,
    token => token[0] === '/' ? token.replace(/[^\n]/g, ' ') : token);
}

export function latestCapabilityVersion(source) {
  let latest = null;
  for (const match of source.matchAll(/schemaVersion\s*:\s*(\d+)/g)) latest = Math.max(latest ?? 0, Number(match[1]));
  return latest;
}

const short = value => value.length > 16 ? `${value.slice(0, 12)}…` : value;

function* detect(line, { latestVersion }) {
  for (const match of line.matchAll(/(?<![0-9a-f])([0-9a-f]{64}|[0-9a-f]{32})(?![0-9a-f])/gi)) {
    if (!syntheticHex(match[1])) yield { category: 'content-hash', detail: `${match[1].length === 64 ? 'SHA-256' : 'MD5'} ${short(match[1])} som bokstavligt värde` };
  }
  for (const match of line.matchAll(/(?<![0-9a-f])([0-9a-f]{40})(?![0-9a-f])/gi)) {
    if (!syntheticHex(match[1])) yield { category: 'commit-sha', detail: `commit ${short(match[1])}` };
  }
  for (const match of line.matchAll(/https?:\/\/([^\s'"`/]+)\.blob\.vercel-storage\.com[^\s'"`]*/gi)) {
    if (!SYNTHETIC_HOST.test(match[1])) yield { category: 'blob-reference', detail: `Blob-URL på värden ${short(match[1])}.blob.vercel-storage.com` };
  }
  for (const match of line.matchAll(/\bstore_[A-Za-z0-9]{12,}\b/g)) yield { category: 'blob-reference', detail: `Blob-lagrets id ${short(match[0])}` };
  for (const match of line.matchAll(/(?<=['"`]|^|\s)croupier\/media\/[^\s'"`]+/g)) {
    // A path built from a placeholder names the convention, not a stored object.
    if (!match[0].includes('${')) yield { category: 'blob-reference', detail: `Blob-sökväg ${short(match[0].slice('croupier/media/'.length))} under croupier/media/` };
  }
  for (const match of line.matchAll(/assert\.(?:equal|strictEqual|deepEqual|deepStrictEqual)\(\s*[^,]*?\.(?:rowCount|total|count|rows|records|entries|objects)\b[^,]*,\s*(\d{3,})\b/g)) {
    yield { category: 'content-count', detail: `antal ${match[1]} låses i assert` };
  }
  for (const match of line.matchAll(/(?<![\w.])(\d{3,})\s+(?:poster|objekt|records|objects|entries|rows|rader|clips?|klipp|assets|files|filer|media|dealers?|versioner|versions)\b/gi)) {
    yield { category: 'content-count', detail: `"${match[0]}" räknar externt innehåll` };
  }
  for (const pattern of [/\bstaging_k06_k07\b/g, /\bcroupier-k06-k07-staging\b/g, /\b(?:prj|team)_[A-Za-z0-9]{12,}\b/g, /\b(?:srv|dep)-[a-z0-9]{20}\b/g,
    /\borg-[a-z]+-[a-z]+-\d{8}\b/g, /\bbr-[a-z]+-[a-z]+-[a-z0-9]{8}\b/g, /\bep-[a-z]+-[a-z]+-[a-z0-9]+(?:-pooler)?\.[a-z0-9-]+\.aws\.neon\.tech\b/g]) {
    for (const match of line.matchAll(pattern)) {
      if (!SYNTHETIC_HOST.test(match[0])) yield { category: 'environment-id', detail: `fast identitet ${match[0]}` };
    }
  }
  for (const match of line.matchAll(/\b[a-z0-9-]+\.(?:onrender\.com|vercel\.app)\b/g)) {
    if (PRODUCT_HOST.test(match[0]) && !SYNTHETIC_HOST.test(match[0])) yield { category: 'environment-id', detail: `fast identitet ${match[0]}` };
  }
  // v38 as a capability gate, not node v20, PostgreSQL v16 or a dotted release v22.1.0.
  for (const match of line.matchAll(/(?<![\w-])(?<!(?:node|npm|pnpm|postgres|postgresql|pg|python|chrome|playwright|react|next)\s{0,2})v(\d{2})(?![\w.-])|[Cc]apabilit\w*[-_ ]?[Vv]ersion\W{1,6}(\d{2})\b/gi)) {
    const pinned = Number(match[1] ?? match[2]);
    if (latestVersion === null) yield { category: 'version-gate', detail: `pinnar v${pinned}; capability-contract kunde inte läsas` };
    else if (pinned < latestVersion) yield { category: 'version-gate', detail: `pinnar v${pinned}; capability-contract är på v${latestVersion}` };
  }
}

export function scanSource(path, source, { latestVersion = null } = {}) {
  const warnings = [];
  withoutComments(source).split('\n').forEach((line, index) => {
    const seen = new Set();
    for (const finding of detect(line, { latestVersion })) {
      const key = finding.category + '|' + finding.detail;
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push({ file: path, line: index + 1, ...finding });
    }
  });
  return warnings;
}

export function loadExceptions(text, candidates) {
  if (text === null) return { entries: [], errors: [] };
  let parsed;
  try { parsed = JSON.parse(text); }
  catch (error) { return { entries: [], errors: [`${EXCEPTIONS_PATH}: ${error.message}`] }; }
  if (!Array.isArray(parsed)) return { entries: [], errors: [`${EXCEPTIONS_PATH} must be a list of { "path", "categories", "reason" }`] };
  const entries = [], errors = [];
  parsed.forEach((entry, index) => {
    if (!entry || typeof entry.path !== 'string' || !entry.path.trim() || typeof entry.reason !== 'string' || !entry.reason.trim()) {
      errors.push(`${EXCEPTIONS_PATH}: entry ${index} needs path and reason`);
      return;
    }
    const path = entry.path.trim();
    if (!Array.isArray(entry.categories) || !entry.categories.length || entry.categories.some(name => name !== '*' && !CATEGORIES[name])) {
      errors.push(`${EXCEPTIONS_PATH}: ${path} needs categories from ${Object.keys(CATEGORIES).join(', ')} or "*"`);
      return;
    }
    if (!candidates.has(path)) { errors.push(`${EXCEPTIONS_PATH}: ${path} is not a scanned test file`); return; }
    if (entries.some(item => item.path === path)) { errors.push(`${EXCEPTIONS_PATH}: duplicate entry for ${path}`); return; }
    entries.push({ path, categories: entry.categories, reason: entry.reason.trim() });
  });
  return { entries, errors };
}

export function checkTestLocks({ files, read, exceptionsText = null, capabilitySource = null, suiteText = null }) {
  const { candidates, registered, besideCode } = testCandidates(files, suiteText);
  const latestVersion = capabilitySource ? latestCapabilityVersion(capabilitySource) : null;
  const { entries, errors } = loadExceptions(exceptionsText, new Set(candidates));
  if (suiteText === null) errors.unshift(`${SUITE_REGISTRY_PATH} could not be read; tests registered beside the code are not scanned`);
  const all = [];
  let scanned = 0;
  for (const path of candidates) {
    const source = read(path);
    if (source === null) continue;
    scanned++;
    all.push(...scanSource(path, source, { latestVersion }));
  }
  const excepted = new Map(entries.map(entry => [entry.path, entry]));
  const warnings = [], suppressed = [];
  for (const warning of all) {
    const entry = excepted.get(warning.file);
    (entry && (entry.categories.includes('*') || entry.categories.includes(warning.category)) ? suppressed : warnings).push(warning);
  }
  const used = new Set(suppressed.map(warning => warning.file));
  for (const entry of entries) if (!used.has(entry.path)) errors.push(`${EXCEPTIONS_PATH}: ${entry.path} no longer has a finding to except; remove the entry`);
  const counts = Object.fromEntries(Object.keys(CATEGORIES).map(name => [name, 0]));
  for (const warning of warnings) counts[warning.category]++;
  return { schemaVersion: 1, scanned, candidates: candidates.length, registered, besideCode, capabilityVersion: latestVersion, warnings, counts,
    suppressed: suppressed.length, exceptions: entries, errors };
}

export function parseArgs(args) {
  const options = { json: false, strict: false };
  for (const arg of args) {
    if (arg === '--json') options.json = true;
    else if (arg === '--strict') options.strict = true;
    else throw Error('Usage: node tools/check-test-locks.mjs [--json] [--strict]');
  }
  return options;
}

export function main(args = process.argv.slice(2)) {
  const options = parseArgs(args);
  const root = repositoryRootOf();
  const files = trackedFiles(root);
  const read = trackedReader(root, files);
  const result = checkTestLocks({ files, read, exceptionsText: read(EXCEPTIONS_PATH), capabilitySource: read(CAPABILITY_CONTRACT_PATH), suiteText: read(SUITE_REGISTRY_PATH) });
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    for (const error of result.errors) console.error(error);
    for (const warning of result.warnings) console.log(`${warning.file}:${warning.line}: [${warning.category}] ${warning.detail}`);
    const summary = Object.entries(result.counts).filter(([, count]) => count).map(([name, count]) => `${name} ${count}`).join(', ') || 'inga';
    console.log(`Granskade ${result.scanned} provfiler (${result.registered} registrerade i ${SUITE_REGISTRY_PATH}, varav ${result.besideCode} bredvid koden, plus hjälpfiler i provmappar) mot capability-contract v${result.capabilityVersion ?? '?'}: ${result.warnings.length} datalås (${summary}); ${result.suppressed} registrerade undantag.`);
  }
  return result.errors.length || (options.strict && result.warnings.length) ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
