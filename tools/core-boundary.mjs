#!/usr/bin/env node
// Spelkärnans importgräns och coreSha (docs/plans/MOTORKARNA.md, docs/games/RNG.md).
//
// Manifestet services/game/games/core-boundary.json räknar upp kärnfilerna (core minus
// outside), de delade filer kärnan får använda (shared) och de inbyggda modulerna.
// Gränsen:
//   1. En kärnfil eller delad fil importerar bara kärnfiler, delade filer och builtins.
//      Kända avvikelser står i exceptions med fil, mål och skäl; listan får bara krympa,
//      och en post som inte längre behövs underkänns. Importerna läses med en liten lexer
//      (kommentarer, strängar, mallar och reguljära uttryck), så också kompakt syntax utan
//      mellanslag, sidoeffektimporter, export ... from och flera satser på en rad räknas.
//   2. Slump för spelutfall kommer bara från packages/game-rng: ingen Math.random,
//      getRandomValues, randomInt, randomFill eller global crypto. node:crypto bara med de
//      namngivna importerna i cryptoImports (hash), och i rngPort också de i
//      rngPortCryptoImports (nonce och id). createRng bara i rngPort och inget
//      deterministiskt läge (allowDeterministic, seeded, replay) i kärnan. Ingen
//      modulladdning utanför statiska importer (require, getBuiltinModule, eval) och inget
//      nät (fetch, WebSocket).
//   3. Produktkoden runt kärnan (product minus productOutside) importerar varken prov
//      (test/) eller packages/game-rng direkt och skapar inga generatorer
//      (createRng, allowDeterministic): spelen får sin slump bara genom rngPort.
// coreSha = sha256 av "scoutgaming-core/1\n" följt av en rad "<sökväg>\t<sha256 av filen>\n"
// per kärnfil, delad fil, undantagens importmål och manifestet, sorterade på sökväg.
// Filerna räknas med LF som radslut, så samma Git-träd ger samma coreSha på Windows och Linux.
//
//   node tools/core-boundary.mjs           kontrollera gränsen (exitkod 1 vid fel)
//   node tools/core-boundary.mjs --sha     skriv coreSha och filerna den täcker
//   --root <katalog>                       en annan rot (prov med fixtur)
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'services/game/games/core-boundary.json';
export const CORE_SHA_VERSION = 'scoutgaming-core/1';
const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = value => createHash('sha256').update(value).digest('hex');
const toPosix = path => path.split(sep).join('/');
// LF line endings: a CRLF checkout hashes like the Git blob and the Linux image.
const text = (root, path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');

// Glob subset used by the manifest: "**" (any directories) and "*" (within one name).
export function globRegExp(pattern) {
  let source = '';
  for (let i = 0; i < pattern.length; i++) {
    if (pattern.startsWith('**/', i)) { source += '(?:.*/)?'; i += 2; }
    else if (pattern.startsWith('**', i)) { source += '.*'; i += 1; }
    else if (pattern[i] === '*') source += '[^/]*';
    else source += pattern[i].replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${source}$`);
}
const matches = (patterns, path) => patterns.some(pattern => globRegExp(pattern).test(path));
const baseOf = pattern => {
  const parts = pattern.split('/'), at = parts.findIndex(part => part.includes('*'));
  return (at < 0 ? parts.slice(0, -1) : parts.slice(0, at)).join('/');
};

function walk(root, directory, out) {
  const absolute = join(root, directory);
  if (!existsSync(absolute)) return out;
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = posix.join(directory, entry.name);
    if (entry.isDirectory()) walk(root, path, out);
    else if (entry.isFile()) out.push(path);
  }
  return out;
}
const listed = (root, include, exclude) => [...new Set(include.flatMap(pattern => walk(root, baseOf(pattern), [])))]
  .filter(path => matches(include, path) && !matches(exclude, path)).sort();

const LISTS = ['core', 'outside', 'shared', 'builtins', 'cryptoImports', 'rngPortCryptoImports', 'product', 'productOutside', 'exceptions'];
export function readCoreBoundary(root = defaultRoot) {
  const manifest = JSON.parse(text(root, MANIFEST));
  if (manifest.schemaVersion !== 1 || Object.keys(manifest).some(key => ![...LISTS, 'schemaVersion', 'about', 'rngPort'].includes(key))
    || !LISTS.every(key => Array.isArray(manifest[key])) || typeof manifest.rngPort !== 'string') {
    throw new Error(`${MANIFEST}: unsupported manifest`);
  }
  return manifest;
}

// The certified file set: core files (minus outside) and shared files.
export function coreFiles(root = defaultRoot, manifest = readCoreBoundary(root)) {
  const core = listed(root, manifest.core, manifest.outside);
  for (const path of manifest.shared) {
    if (!existsSync(join(root, path)) || !statSync(join(root, path)).isFile()) throw new Error(`${MANIFEST}: missing shared file ${path}`);
  }
  return { core, shared: [...manifest.shared].sort() };
}

// The excepted import targets run inside the core's transactions (for example the
// presentation veto), so their bytes are part of coreSha until the exceptions are gone.
export function coreSha(root = defaultRoot) {
  const manifest = readCoreBoundary(root), { core, shared } = coreFiles(root, manifest);
  const files = [...new Set([...core, ...shared, ...manifest.exceptions.map(item => item.import), MANIFEST])].sort();
  const lines = files.map(path => `${path}\t${sha256(text(root, path))}\n`);
  return { sha: sha256(`${CORE_SHA_VERSION}\n${lines.join('')}`), version: CORE_SHA_VERSION, files };
}

// A small ECMAScript lexer. `code` is the source with comments blanked; `masked` also
// blanks the contents of strings, template literals and regular expressions. Both keep
// every position and newline of the source, so indices and line numbers carry over.
// A slash is a regular expression after an operator or a keyword such as return, and a
// division after a value; that heuristic covers the module code this tool reads.
const WORD = /[\w$ª-￿]/;
const BEFORE_EXPRESSION = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
export function lexModule(source) {
  const n = source.length, code = source.split(''), masked = source.split('');
  const blank = (from, to, comment = false) => {
    for (let k = from; k < Math.min(to, n); k++) if (source[k] !== '\n') { masked[k] = ' '; if (comment) code[k] = ' '; }
  };
  let previous = 'operator';
  function quoted(i, quote) {
    let j = i + 1;
    while (j < n && source[j] !== quote && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1;
    blank(i + 1, j);
    return j + 1;
  }
  function template(i) {
    let j = i + 1, from = j;
    while (j < n && source[j] !== '`') {
      if (source[j] === '\\') { j += 2; continue; }
      if (source[j] === '$' && source[j + 1] === '{') { blank(from, j); previous = 'operator'; j = expression(j + 2, true); from = j; continue; }
      j++;
    }
    blank(from, j);
    return j + 1;
  }
  function regex(i) {
    let j = i + 1, inClass = false;
    while (j < n && source[j] !== '\n') {
      const char = source[j];
      if (char === '\\') { j += 2; continue; }
      if (char === '/' && !inClass) break;
      if (char === '[') inClass = true;
      else if (char === ']') inClass = false;
      j++;
    }
    blank(i + 1, j);
    j++;
    while (j < n && /[a-z]/i.test(source[j])) j++;
    return j;
  }
  // Code from i; inside a template substitution it returns after the closing brace.
  function expression(i, substitution) {
    let depth = 0;
    while (i < n) {
      const char = source[i], next = source[i + 1];
      if (char === '/' && next === '/') { const end = source.indexOf('\n', i), stop = end < 0 ? n : end; blank(i, stop, true); i = stop; continue; }
      if (char === '/' && next === '*') { const end = source.indexOf('*/', i + 2), stop = end < 0 ? n : end + 2; blank(i, stop, true); i = stop; continue; }
      if (char === '"' || char === "'") { i = quoted(i, char); previous = 'value'; continue; }
      if (char === '`') { i = template(i); previous = 'value'; continue; }
      if (char === '/') {
        if (previous === 'operator') { i = regex(i); previous = 'value'; } else { i++; previous = 'operator'; }
        continue;
      }
      if (WORD.test(char)) {
        let j = i + 1;
        while (j < n && WORD.test(source[j])) j++;
        previous = BEFORE_EXPRESSION.has(source.slice(i, j)) && source[i - 1] !== '.' ? 'operator' : 'value';
        i = j; continue;
      }
      if (/\s/.test(char)) { i++; continue; }
      if (char === '{') depth++;
      else if (char === '}') { if (substitution && depth === 0) return i + 1; depth--; }
      previous = char === ')' || char === ']' ? 'value' : 'operator';
      i++;
    }
    return i;
  }
  let start = 0;
  if (source.startsWith('#!')) { start = source.indexOf('\n'); if (start < 0) start = n; blank(0, start, true); }
  expression(start, false);
  return { code: code.join(''), masked: masked.join('') };
}

// Group 1 is set for the import keyword and empty for export.
const KEYWORD = /(?<![\w$.])(?:(import)|export)(?![\w$])/g;
const CLAUSE = String.raw`(?:[\w$]+\s*,\s*)?(?:\*\s*as\s+[\w$]+|\{[^}]*\})|[\w$]+`;
const IMPORT_FROM = new RegExp(String.raw`\s*(?:(${CLAUSE})\s*from\s*)?(['"])`, 'y');
const EXPORT_FROM = /\s*(\*\s*(?:as\s+[\w$]+\s*)?|\{[^}]*\})\s*from\s*(['"])/y;
const DYNAMIC_IMPORT = /\s*\(\s*(['"])?/y, IMPORT_META = /\s*\.\s*meta(?![\w$])/y;

// Every static import and re-export (kind 'static', with clause and specifier), every
// dynamic import (kind 'dynamic', specifier when it is a plain string) and every other
// use of the import keyword (kind 'unknown'). Keywords inside strings, templates,
// regular expressions and comments are not code and are skipped.
export function moduleReferences(source) {
  const { code, masked } = lexModule(source), references = [];
  const literal = (open, quote) => { const close = masked.indexOf(quote, open + 1); return close < 0 ? null : code.slice(open + 1, close); };
  for (const keyword of masked.matchAll(KEYWORD)) {
    const index = keyword.index, after = index + keyword[0].length, isImport = keyword[1] !== undefined;
    const read = pattern => { pattern.lastIndex = after; return pattern.exec(masked); };
    const dynamic = isImport && read(DYNAMIC_IMPORT);
    if (dynamic) {
      references.push({ kind: 'dynamic', index, specifier: dynamic[1] ? literal(after + dynamic[0].length - 1, dynamic[1]) : null });
      continue;
    }
    if (isImport && read(IMPORT_META)) continue;
    const found = read(isImport ? IMPORT_FROM : EXPORT_FROM);
    const specifier = found && literal(after + found[0].length - 1, found[2]);
    if (specifier !== null && specifier !== undefined) references.push({ kind: 'static', index, clause: (found[1] ?? '').trim(), specifier });
    else if (isImport) references.push({ kind: 'unknown', index });
  }
  return { code, masked, references };
}

// Read on `code` (strings kept, so Math['random'] and mode: 'seeded' are visible).
const RANDOM_RULES = [
  [/\bMath\s*(?:\.\s*random\b|\[\s*['"`]random['"`]\s*\])/, 'Math.random'],
  [/\bgetRandomValues\b/, 'getRandomValues'],
  [/\brandomInt\b/, 'randomInt'],
  [/\brandomFill(?:Sync)?\b/, 'randomFill'],
  [/(?<![\w$.])crypto\s*[.[]/, 'the global crypto object'],
  [/\b(?:globalThis|global|self|window)\s*(?:\.\s*crypto\b|\[\s*['"`]crypto['"`]\s*\])/, 'the global crypto object'],
  [/\ballowDeterministic\b/, 'deterministic game-rng mode (allowDeterministic)'],
  [/\bmode\s*:\s*['"`](?:seeded|replay)['"`]/, 'deterministic game-rng mode'],
];
// Read on `masked` (identifiers in code only): no module loading outside static imports
// and no network, so the core reaches neither presentation, studio, speech nor the net.
const REACH_RULES = [
  [/(?<![\w$.])require\s*\(/, 'require()'],
  [/\b(?:getBuiltinModule|createRequire)\b/, 'module loading outside static imports'],
  [/(?<![\w$.])(?:eval|Function)\s*\(/, 'dynamic code (eval or Function)'],
  [/(?<![\w$.])(?:fetch|WebSocket|EventSource|XMLHttpRequest)\b/, 'network access'],
];
const lineOf = (source, index) => source.slice(0, index).split('\n').length;
const namedImports = clause => {
  const named = /^\{([^}]*)\}$/.exec(clause);
  return named?.[1].split(',').map(part => part.trim().split(/\s+as\s+/)[0]).filter(Boolean) ?? null;
};

export function checkCoreBoundary(root = defaultRoot) {
  const manifest = readCoreBoundary(root), { core, shared } = coreFiles(root, manifest);
  const inside = new Set([...core, ...shared]), problems = [], used = new Set(), crossings = new Set();
  const key = (file, target) => `${file} -> ${target}`;
  const exceptions = new Set(manifest.exceptions.map(item => key(item.file, item.import)));
  for (const item of manifest.exceptions) {
    if (typeof item.reason !== 'string' || !item.reason.trim()) problems.push(`${item.file}: the exception for ${item.import} needs a reason`);
  }
  const rngLibrary = manifest.shared.find(path => path.startsWith('packages/game-rng/'));
  const targetOf = (file, specifier) => toPosix(relative(root, resolve(root, dirname(file), specifier)));
  for (const file of [...core, ...shared]) {
    const source = text(root, file), { code, masked, references } = moduleReferences(source);
    const at = index => `${file}:${lineOf(source, index)}`;
    for (const reference of references) {
      if (reference.kind === 'dynamic') { problems.push(`${at(reference.index)}: dynamic import in the core`); continue; }
      if (reference.kind === 'unknown') { problems.push(`${at(reference.index)}: unrecognized import syntax in the core`); continue; }
      const { clause, specifier } = reference;
      if (specifier.startsWith('node:')) {
        if (!manifest.builtins.includes(specifier)) problems.push(`${at(reference.index)}: built-in ${specifier} is outside the core boundary`);
        else if (specifier === 'node:crypto' && file !== rngLibrary) {
          const allowed = file === manifest.rngPort ? [...manifest.cryptoImports, ...manifest.rngPortCryptoImports] : manifest.cryptoImports;
          const names = namedImports(clause);
          if (!names || names.some(name => !allowed.includes(name))) {
            problems.push(`${at(reference.index)}: node:crypto only as named ${allowed.join(', ')} here; game randomness comes from packages/game-rng through ${manifest.rngPort}`);
          }
        }
        continue;
      }
      if (!specifier.startsWith('.')) { problems.push(`${at(reference.index)}: package ${specifier} is outside the core boundary`); continue; }
      const target = targetOf(file, specifier);
      if (inside.has(target)) continue;
      if (exceptions.has(key(file, target))) { used.add(key(file, target)); crossings.add(target); continue; }
      problems.push(`${at(reference.index)}: imports ${target}, outside the core boundary`);
    }
    for (const [pattern, name] of REACH_RULES) {
      const found = pattern.exec(masked);
      if (found) problems.push(`${at(found.index)}: ${name} in the core`);
    }
    if (file === rngLibrary) continue;
    for (const [pattern, name] of RANDOM_RULES) {
      const found = pattern.exec(code);
      if (found) problems.push(`${at(found.index)}: ${name}; game randomness comes only from packages/game-rng`);
    }
    const created = /\bcreateRng\s*\(/.exec(masked);
    if (created && file !== manifest.rngPort) problems.push(`${at(created.index)}: createRng is called only in ${manifest.rngPort}`);
  }
  for (const item of exceptions) if (!used.has(item)) problems.push(`stale exception ${item}: remove it from ${MANIFEST}`);
  if (!core.includes(manifest.rngPort)) problems.push(`${MANIFEST}: rngPort ${manifest.rngPort} is not a core file`);
  // Product code around the core: the only game randomness it may wire is rngPort's.
  const product = listed(root, manifest.product, manifest.productOutside).filter(file => !inside.has(file));
  for (const file of product) {
    const source = text(root, file), { masked, references } = moduleReferences(source);
    const at = index => `${file}:${lineOf(source, index)}`;
    for (const { index, specifier } of references) {
      if (typeof specifier !== 'string' || !specifier.startsWith('.')) continue;
      const target = targetOf(file, specifier);
      if (target === 'test' || target.startsWith('test/')) problems.push(`${at(index)}: product code imports test code ${target}`);
      else if (target.startsWith('packages/game-rng/')) problems.push(`${at(index)}: product code imports ${target}; game randomness comes through ${manifest.rngPort}`);
    }
    const generator = /\b(?:createRng|allowDeterministic)\b/.exec(masked);
    if (generator) problems.push(`${at(generator.index)}: product code creates a game-rng generator; only ${manifest.rngPort} does, and deterministic modes exist only in tests`);
  }
  return { ok: problems.length === 0, problems, core, shared, product, crossings: [...crossings].sort() };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), rootAt = args.indexOf('--root');
  const root = rootAt >= 0 ? resolve(args[rootAt + 1]) : defaultRoot;
  if (args.includes('--sha')) {
    const { sha, version, files } = coreSha(root);
    console.log(`coreSha ${sha} (${version}, ${files.length} files)`);
    for (const file of files) console.log(`  ${file}`);
  } else {
    const result = checkCoreBoundary(root);
    if (result.ok) console.log(`Core boundary ok: ${result.core.length} core files, ${result.shared.length} shared, ${result.product.length} product files guarded, ${result.crossings.length} known crossings left.`);
    else { for (const problem of result.problems) console.error(problem); process.exitCode = 1; }
  }
}
