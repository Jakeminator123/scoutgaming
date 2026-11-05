#!/usr/bin/env node
// Spelkärnans importgräns och coreSha (docs/plans/MOTORKARNA.md, docs/games/RNG.md).
//
// Manifestet services/game/games/core-boundary.json räknar upp kärnfilerna (core minus
// outside), de delade filer kärnan får använda (shared) och de inbyggda modulerna.
// Gränsen:
//   1. En kärnfil eller delad fil importerar bara kärnfiler, delade filer och builtins.
//      Kända avvikelser står i exceptions med fil, mål och skäl; listan får bara krympa,
//      och en post som inte längre behövs underkänns.
//   2. Slump för spelutfall kommer bara från packages/game-rng: ingen Math.random,
//      getRandomValues, randomInt, randomFill eller global crypto, node:crypto bara med de
//      namngivna importerna i cryptoImports (hash, nonce, id), createRng bara i rngPort
//      och inget deterministiskt läge (allowDeterministic, seeded, replay) i kärnan.
// coreSha = sha256 av "scoutgaming-core/1\n" följt av en rad "<sökväg>\t<sha256 av filen>\n"
// per kärnfil, delad fil och manifestet, sorterade på sökväg. Filerna räknas med LF som
// radslut, så samma Git-träd ger samma coreSha på Windows och Linux.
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
function globRegExp(pattern) {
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

export function readCoreBoundary(root = defaultRoot) {
  const manifest = JSON.parse(text(root, MANIFEST));
  const lists = ['core', 'outside', 'shared', 'builtins', 'cryptoImports', 'exceptions'];
  if (manifest.schemaVersion !== 1 || Object.keys(manifest).some(key => ![...lists, 'schemaVersion', 'about', 'rngPort'].includes(key))
    || !lists.every(key => Array.isArray(manifest[key])) || typeof manifest.rngPort !== 'string') {
    throw new Error(`${MANIFEST}: unsupported manifest`);
  }
  return manifest;
}

// The certified file set: core files (minus outside) and shared files.
export function coreFiles(root = defaultRoot, manifest = readCoreBoundary(root)) {
  const core = [...new Set(manifest.core.flatMap(pattern => walk(root, baseOf(pattern), [])))]
    .filter(path => matches(manifest.core, path) && !matches(manifest.outside, path)).sort();
  for (const path of manifest.shared) {
    if (!existsSync(join(root, path)) || !statSync(join(root, path)).isFile()) throw new Error(`${MANIFEST}: missing shared file ${path}`);
  }
  return { core, shared: [...manifest.shared].sort() };
}

export function coreSha(root = defaultRoot) {
  const manifest = readCoreBoundary(root), { core, shared } = coreFiles(root, manifest);
  const files = [...new Set([...core, ...shared, MANIFEST])].sort();
  const lines = files.map(path => `${path}\t${sha256(text(root, path))}\n`);
  return { sha: sha256(`${CORE_SHA_VERSION}\n${lines.join('')}`), version: CORE_SHA_VERSION, files };
}

// Removes comments (newlines kept) so the rules read code, not prose. Strings stay, so
// the import specifiers and generator options remain visible.
function withoutComments(source) {
  let out = '', quote = null;
  for (let i = 0; i < source.length; i++) {
    const char = source[i], next = source[i + 1];
    if (quote) {
      out += char;
      if (char === '\\') { out += next ?? ''; i++; }
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '/' && next === '/') { while (i < source.length && source[i] !== '\n') i++; out += '\n'; continue; }
    if (char === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2), stop = end < 0 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, '');
      i = stop - 1; continue;
    }
    if (char === '"' || char === "'" || char === '`') quote = char;
    out += char;
  }
  return out;
}

const STATIC_IMPORT = /^\s*(?:import|export)\s+(?:([^'";]*?)\s*from\s*)?['"]([^'"]+)['"]/gm;
const RANDOM_RULES = [
  [/\bMath\s*\.\s*random\b/, 'Math.random'],
  [/\bgetRandomValues\b/, 'getRandomValues'],
  [/\brandomInt\b/, 'randomInt'],
  [/\brandomFill(?:Sync)?\b/, 'randomFill'],
  [/(?<![\w$.])crypto\s*\./, 'the global crypto object'],
  [/\ballowDeterministic\b/, 'deterministic game-rng mode (allowDeterministic)'],
  [/\bmode\s*:\s*['"](?:seeded|replay)['"]/, 'deterministic game-rng mode'],
];
const lineOf = (source, index) => source.slice(0, index).split('\n').length;

export function checkCoreBoundary(root = defaultRoot) {
  const manifest = readCoreBoundary(root), { core, shared } = coreFiles(root, manifest);
  const inside = new Set([...core, ...shared]), problems = [], used = new Set(), crossings = new Set();
  const key = (file, target) => `${file} -> ${target}`;
  const exceptions = new Set(manifest.exceptions.map(item => key(item.file, item.import)));
  for (const item of manifest.exceptions) {
    if (typeof item.reason !== 'string' || !item.reason.trim()) problems.push(`${item.file}: the exception for ${item.import} needs a reason`);
  }
  const rngLibrary = manifest.shared.find(path => path.startsWith('packages/game-rng/'));
  for (const file of [...core, ...shared]) {
    const code = withoutComments(text(root, file));
    for (const match of code.matchAll(STATIC_IMPORT)) {
      const [, clause = '', specifier] = match, at = `${file}:${lineOf(code, match.index + match[0].search(/\S/))}`;
      if (specifier.startsWith('node:')) {
        if (!manifest.builtins.includes(specifier)) problems.push(`${at}: built-in ${specifier} is outside the core boundary`);
        else if (specifier === 'node:crypto' && file !== rngLibrary) {
          const named = /^\{([^}]*)\}$/.exec(clause.trim());
          const names = named?.[1].split(',').map(part => part.trim().split(/\s+as\s+/)[0]).filter(Boolean);
          if (!names || names.some(name => !manifest.cryptoImports.includes(name))) {
            problems.push(`${at}: node:crypto only as named ${manifest.cryptoImports.join(', ')}; game randomness comes from packages/game-rng`);
          }
        }
        continue;
      }
      if (!specifier.startsWith('.')) { problems.push(`${at}: package ${specifier} is outside the core boundary`); continue; }
      const target = toPosix(relative(root, resolve(root, dirname(file), specifier)));
      if (inside.has(target)) continue;
      if (exceptions.has(key(file, target))) { used.add(key(file, target)); crossings.add(target); continue; }
      problems.push(`${at}: imports ${target}, outside the core boundary`);
    }
    for (const match of code.matchAll(/\bimport\s*\(/g)) problems.push(`${file}:${lineOf(code, match.index)}: dynamic import in the core`);
    if (file === rngLibrary) continue;
    for (const [pattern, name] of RANDOM_RULES) {
      const found = pattern.exec(code);
      if (found) problems.push(`${file}:${lineOf(code, found.index)}: ${name}; game randomness comes only from packages/game-rng`);
    }
    const created = /\bcreateRng\s*\(/.exec(code);
    if (created && file !== manifest.rngPort) problems.push(`${file}:${lineOf(code, created.index)}: createRng is called only in ${manifest.rngPort}`);
  }
  for (const item of exceptions) if (!used.has(item)) problems.push(`stale exception ${item}: remove it from ${MANIFEST}`);
  if (!core.includes(manifest.rngPort)) problems.push(`${MANIFEST}: rngPort ${manifest.rngPort} is not a core file`);
  return { ok: problems.length === 0, problems, core, shared, crossings: [...crossings].sort() };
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
    if (result.ok) console.log(`Core boundary ok: ${result.core.length} core files, ${result.shared.length} shared, ${result.crossings.length} known crossings left.`);
    else { for (const problem of result.problems) console.error(problem); process.exitCode = 1; }
  }
}
