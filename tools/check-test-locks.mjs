import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// A test that asserts a stored hash, a Blob address, a counted inventory, a
// commit, an environment identity or a version number locks data instead of
// behavior: it fails when the data changes, not when the product breaks.
// Findings are warnings with file:line and category; intentional locks (a frozen
// contract whose hash is the contract) are registered with a reason in
// tools/test-locks-exceptions.json.
export const EXCEPTIONS_PATH = 'tools/test-locks-exceptions.json';
export const CAPABILITY_CONTRACT_PATH = 'packages/presentation/capability-contract.mjs';
export const CATEGORIES = Object.freeze({
  'content-hash': 'bokstavlig SHA-256/MD5 av innehåll',
  'commit-sha': 'fast commit-SHA',
  'blob-reference': 'Blob-sökväg, Blob-URL eller lagrings-id',
  'content-count': 'räknat antal externt innehåll',
  'environment-id': 'fast miljö- eller tjänsteidentitet',
  'version-gate': 'fast versionsgrind äldre än capability-contract',
});
export const TEST_ROOTS = /^(?:test|apps\/[^/]+\/test|services\/(?:[^/]+\/)+test|ops\/cloud\/test)\//;
const TEST_EXTENSIONS = /\.(?:mjs|js|cjs|ts|mts|cts|tsx)$/;
const MAX_BYTES = 1024 * 1024;
const unsafe = path => path.split('/').some(part => /^(?:\.env(?:\..*)?|\.git|\.aws|\.ssh|\.codex|\.claude|node_modules|arkiv|random-stuff-jakob)$/i.test(part));
const SYNTHETIC_HOST = /fixture|example|synthetic|localhost|\.test\b|\.invalid\b|\.local\b/i;
// Real Render/Vercel hosts carry the product's names (the glossary's infrastructure
// table); isolated.onrender.com or other.vercel.app are made up by the test.
const PRODUCT_HOST = /croupier|scoutgaming/i;
// aaaa…, ABCDEF0123… and 0123456789… are stand-ins, not stored values.
const syntheticHex = value => new Set(value.toLowerCase()).size <= 5 || /abcdef0123|0123456789|deadbeef|cafebabe/i.test(value);

export function isTestCandidate(path) {
  return TEST_ROOTS.test(path) && TEST_EXTENSIONS.test(path) && !/\.d\.[cm]?ts$/.test(path) && !unsafe(path);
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
  for (const match of line.matchAll(/(?<![\w-])v(\d{2})(?![\w-])|[Cc]apabilit\w*[-_ ]?[Vv]ersion\W{1,6}(\d{2})\b/g)) {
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

export function checkTestLocks({ files, read, exceptionsText = null, capabilitySource = null }) {
  const candidates = files.filter(isTestCandidate).sort();
  const latestVersion = capabilitySource ? latestCapabilityVersion(capabilitySource) : null;
  const { entries, errors } = loadExceptions(exceptionsText, new Set(candidates));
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
  return { schemaVersion: 1, scanned, candidates: candidates.length, capabilityVersion: latestVersion, warnings, counts,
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
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  const tracked = new Set(files);
  const read = file => {
    if (unsafe(file) || !tracked.has(file)) return null;
    try {
      const path = resolve(root, file);
      if (statSync(path).size > MAX_BYTES) return null;
      return readFileSync(path, 'utf8');
    } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  };
  const result = checkTestLocks({ files, read, exceptionsText: read(EXCEPTIONS_PATH), capabilitySource: read(CAPABILITY_CONTRACT_PATH) });
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    for (const error of result.errors) console.error(error);
    for (const warning of result.warnings) console.log(`${warning.file}:${warning.line}: [${warning.category}] ${warning.detail}`);
    const summary = Object.entries(result.counts).filter(([, count]) => count).map(([name, count]) => `${name} ${count}`).join(', ') || 'inga';
    console.log(`Granskade ${result.scanned} provfiler mot capability-contract v${result.capabilityVersion ?? '?'}: ${result.warnings.length} datalås (${summary}); ${result.suppressed} registrerade undantag.`);
  }
  return result.errors.length || (options.strict && result.warnings.length) ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
