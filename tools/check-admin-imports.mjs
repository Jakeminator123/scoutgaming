#!/usr/bin/env node
// Admins importgräns mot Vercel-bygget.
//
// Admin (apps/admin) bygger på Vercel med bara apps/admin/node_modules installerat, och webpack löser en bar
// specifierare (ett paketnamn) från den importerande filens katalog. En modul utanför apps/admin som Admin når
// genom relativa importer (services/, packages/, ops/) får därför inte importera ett paket: det ger
// "Module not found" på Vercel även när apps/admin/package.json listar paketet, och produktionen står kvar på
// förra bygget utan att CI märker det (9 november 2026: apps/admin/lib/dealers/talbank-bank.mjs →
// moving-speech-bank-artifacts.mjs → storage/blob-media.mjs → import('@vercel/blob')). Inbyggda moduler
// (node:fs, fs) är undantagna; Next hanterar dem.
//
// Grafen följs statiskt från apps/admin/app, lib, components och client över relativa importer och aliaset @/
// (import … from, export … from, import 'x', import('x')); prov (*.test.*) och node_modules hoppas över.
// Grafen läses med samma lilla lexer som tools/precommit-checks.mjs (kommentarer, strängar, mallar), så
// kommentarer och exempel i strängar lägger inga kanter.
//
//   node tools/check-admin-imports.mjs            kontrollera (exitkod 1 vid fynd, 2 om kontrollen inte kan köras)
//   node tools/check-admin-imports.mjs --root <katalog>   en annan rot (prov med fixtur)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ADMIN = 'apps/admin';
export const ADMIN_ROOTS = Object.freeze(['app', 'lib', 'components', 'client']);
const SOURCE = /\.(?:mjs|cjs|js|mts|ts|tsx)$/;
const SKIP_FILE = /\.(?:test|spec)\.[^.]+$|\.d\.ts$/;
const SKIP_DIRECTORY = new Set(['node_modules', '.next', 'preview-build', 'design-preview-build']);
const toPosix = path => path.split(sep).join('/');

/** Every module specifier a source file imports statically or with a literal dynamic import. */
export function moduleSpecifiers(source) {
  const tokens = [...source.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$]+|[^\s]/g)]
    .map(match => match[0]).filter(token => !token.startsWith('//') && !token.startsWith('/*'));
  const literal = token => token !== undefined && /^["']/.test(token) ? token.slice(1, -1) : null;
  const specifiers = [];
  for (let i = 0; i < tokens.length; i++) {
    const kind = tokens[i], next = tokens[i + 1];
    if (!['import', 'export'].includes(kind) || tokens[i - 1] === '.' || next === undefined) continue;
    if (kind === 'import' && literal(next) !== null) { specifiers.push(literal(next)); continue; }
    if (kind === 'import' && next === '(' && literal(tokens[i + 2]) !== null && tokens[i + 3] === ')') { specifiers.push(literal(tokens[i + 2])); continue; }
    if (kind === 'import' ? !/^(?:\w|[$*{])/.test(next) : !['*', '{'].includes(next)) continue;
    for (let j = i + 2; j < tokens.length && ![';', 'import', 'export'].includes(tokens[j]); j++) {
      if (tokens[j] === 'from' && literal(tokens[j + 1]) !== null) { specifiers.push(literal(tokens[j + 1])); break; }
    }
  }
  return specifiers;
}

function resolveRelative(file, specifier) {
  const base = resolve(dirname(file), specifier);
  const candidates = [base, ...['.mjs', '.ts', '.tsx', '.mts', '.js', '.cjs'].map(extension => base + extension),
    ...['index.ts', 'index.tsx', 'index.mjs', 'index.js'].map(name => join(base, name))];
  // TypeScript style: a ".js" specifier for a ".ts" file.
  if (/\.js$/.test(base)) candidates.push(base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'));
  for (const candidate of candidates) {
    try { if (statSync(candidate).isFile()) return candidate; } catch { /* next candidate */ }
  }
  return null;
}

function sourceFiles(directory, files) {
  for (const name of readdirSync(directory)) {
    if (SKIP_DIRECTORY.has(name) || name.startsWith('.')) continue;
    const path = join(directory, name);
    const info = statSync(path);
    if (info.isDirectory()) sourceFiles(path, files);
    else if (SOURCE.test(name) && !SKIP_FILE.test(name)) files.push(path);
  }
  return files;
}

/** Findings: {specifier, file, chain} for every bare package import in a module outside apps/admin that Admin reaches. */
export function checkAdminImports({ root = defaultRoot } = {}) {
  const admin = resolve(root, ADMIN);
  if (!existsSync(admin)) throw Error(`admin_missing: ${toPosix(relative(root, admin))}`);
  const starts = [];
  for (const name of ADMIN_ROOTS) if (existsSync(join(admin, name))) sourceFiles(join(admin, name), starts);
  const importer = new Map();
  const queue = starts.map(file => [file, null]);
  const findings = [];
  const inside = file => !relative(admin, file).startsWith('..');
  while (queue.length) {
    const [file, from] = queue.shift();
    if (importer.has(file)) continue;
    importer.set(file, from);
    let source;
    try { source = readFileSync(file, 'utf8'); } catch (error) { throw Error(`unreadable: ${toPosix(relative(root, file))} (${error.code ?? error.message})`); }
    for (const specifier of moduleSpecifiers(source)) {
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const target = resolveRelative(file, specifier);
        if (target) queue.push([target, file]);
      } else if (specifier.startsWith('@/')) {
        const target = resolveRelative(join(admin, 'alias.mjs'), './' + specifier.slice(2));
        if (target) queue.push([target, file]);
      } else if (!specifier.startsWith('node:') && !isBuiltin(specifier) && !inside(file)) {
        const chain = [];
        for (let step = file; step; step = importer.get(step)) chain.push(toPosix(relative(root, step)));
        findings.push({ specifier, file: toPosix(relative(root, file)), chain: chain.reverse() });
      }
    }
  }
  const unique = new Map();
  for (const finding of findings) { const key = `${finding.specifier}\0${finding.file}`; if (!unique.has(key)) unique.set(key, finding); }
  return { files: importer.size, findings: [...unique.values()].sort((a, b) => a.file.localeCompare(b.file) || a.specifier.localeCompare(b.specifier)) };
}

export function formatFindings(findings) {
  return findings.map(({ specifier, file, chain }) => `${file} importerar paketet '${specifier}' utanför apps/admin\n  via ${chain.join('\n    → ')}`).join('\n');
}

function main(argv) {
  let root = defaultRoot;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root' && argv[i + 1]) root = resolve(argv[++i]);
    else { console.error('usage: node tools/check-admin-imports.mjs [--root <katalog>]'); return 2; }
  }
  let result;
  try { result = checkAdminImports({ root }); }
  catch (error) { console.error(`Admins importer: kontrollen kunde inte köras (${error.message})`); return 2; }
  if (result.findings.length) {
    console.error(`Admins importer: ${result.findings.length} paketimport${result.findings.length === 1 ? '' : 'er'} utanför apps/admin i Admins graf (${result.files} filer); `
      + 'Vercel installerar bara apps/admin/node_modules, så bygget faller med Module not found. Flytta den rena delen till en modul utan paketet, eller importera via en modul i apps/admin.');
    console.error(formatFindings(result.findings));
    return 1;
  }
  console.log(`Admins importer: inga paketimporter utanför apps/admin (${result.files} filer i grafen)`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
