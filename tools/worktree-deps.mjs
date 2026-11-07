#!/usr/bin/env node
// The one sanctioned way for a worktree under .worktrees/ to use installed dependencies: a link per package
// (a junction on Windows, a directory symlink elsewhere) from <worktree>/<package>/node_modules to the main
// checkout's <package>/node_modules. Node resolves packages by walking up from the importing file, and ESM
// ignores NODE_PATH, so the folder has to be there; tsc and tests that open node_modules by path need it too.
//
//   node tools/worktree-deps.mjs [link]   create the missing links (the pre-commit hook does this itself)
//   node tools/worktree-deps.mjs unlink   remove exactly the recorded links, never following them
//   node tools/worktree-deps.mjs status   show what is linked, installed or missing
//
// Packages are the folders with a tracked package-lock.json. A package is linked only when the main checkout
// has a real node_modules folder and the worktree's package-lock.json is byte-identical to the main
// checkout's; otherwise the worktree needs its own `npm ci` (a link would test against other versions).
// Every link is recorded in the worktree's private git folder (<git-dir>/scoutgaming-deps.json), which
// git worktree remove deletes with the worktree. tools/clean-worktrees.mjs unlinks every link leaving a
// worktree before removing it. Run `unlink` before `npm ci` or any recursive delete in a worktree: a tool
// that follows a junction would empty the main checkout's dependencies. Nothing happens in the main checkout.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MANIFEST = 'scoutgaming-deps.json';
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const comparable = path => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path));

function git(cwd, args) {
  const env = { ...process.env };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) delete env[name];
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) throw new Error(`git ${args[0]} misslyckades: ${(result.stderr || result.error?.message || '').trim().split('\n')[0]}`);
  return result.stdout;
}

// The worktree's own git folder, the shared one, and the main checkout (the folder holding the shared .git).
export function locate(root = repositoryRoot) {
  const [gitDir, commonDir, top] = git(root, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel']).split(/\r?\n/);
  return { root: resolve(top), gitDir: resolve(gitDir), commonDir: resolve(commonDir), mainRoot: dirname(resolve(commonDir)),
    linked: comparable(gitDir) !== comparable(commonDir) };
}

export function packageDirs(root) {
  return git(root, ['ls-files', '-z', '--', 'package-lock.json', '*/package-lock.json']).split('\0').filter(Boolean)
    .map(path => path.split('/').slice(0, -1).join('/')).filter(Boolean).sort();
}

const linkInfo = path => {
  try {
    const stat = lstatSync(path);
    if (!stat.isSymbolicLink()) return { kind: stat.isDirectory() ? 'folder' : 'file' };
    let target = null;
    try { target = resolve(dirname(path), readlinkSync(path)); } catch {}
    return { kind: 'link', target };
  } catch { return { kind: 'missing' }; }
};

// A missing manifest means no links. One that cannot be read stops everything and stays: rewriting it as an
// empty list would forget links that still lead into the main checkout's node_modules.
function readManifest(gitDir) {
  const file = join(gitDir, MANIFEST);
  let text;
  try { text = readFileSync(file, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw new Error(`${file} kunde inte läsas (${error.code ?? error.message}); filen lämnas och inga länkar rörs.`);
  }
  let record = null;
  try { record = JSON.parse(text); } catch {}
  const links = record?.links;
  if (!Array.isArray(links) || !links.every(link => typeof link?.path === 'string' && typeof link?.target === 'string')) {
    throw new Error(`${file} är trasig; filen lämnas och inga länkar rörs. Lossa varje <paket>/node_modules-länk utan att följa den `
      + '(rmdir utan /s på Windows, rm utan -r annars) och radera sedan filen.');
  }
  return links;
}

function writeManifest(gitDir, links) {
  const file = join(gitDir, MANIFEST);
  if (!links.length) { try { unlinkSync(file); } catch {} return; }
  mkdirSync(gitDir, { recursive: true });
  writeFileSync(file, JSON.stringify({ version: 1, note: 'tools/worktree-deps.mjs: länkar till huvudcheckoutens node_modules', links }, null, 2) + '\n');
}

const sameBytes = (a, b) => { try { return readFileSync(a).equals(readFileSync(b)); } catch { return false; } };

export function ensureLinks({ root = repositoryRoot, where = locate(root) } = {}) {
  const result = { linked: [], recorded: [], installed: [], skipped: [], main: !where.linked };
  if (!where.linked) return result;
  const links = readManifest(where.gitDir);
  const known = new Set(links.map(link => link.path));
  for (const dir of packageDirs(where.root)) {
    const path = `${dir}/node_modules`, link = join(where.root, dir, 'node_modules'), target = join(where.mainRoot, dir, 'node_modules');
    const here = linkInfo(link), there = linkInfo(target);
    if (here.kind === 'folder') { result.installed.push(dir); continue; }
    if (here.kind === 'link') {
      // A link to the main checkout's folder made by hand earlier is adopted, so that unlink finds it.
      if (here.target && comparable(here.target) === comparable(target)) {
        if (!known.has(path)) { links.push({ path, target }); known.add(path); }
        result.recorded.push(dir);
      } else result.skipped.push({ dir, reason: `länkad någon annanstans (${here.target ?? 'oläsbar'}): lämnas` });
      continue;
    }
    if (here.kind !== 'missing') { result.skipped.push({ dir, reason: 'node_modules är en fil: lämnas' }); continue; }
    if (there.kind !== 'folder') { result.skipped.push({ dir, reason: `huvudcheckouten saknar ${path} (npm ci där)` }); continue; }
    if (!sameBytes(join(where.root, dir, 'package-lock.json'), join(where.mainRoot, dir, 'package-lock.json'))) {
      result.skipped.push({ dir, reason: `package-lock.json skiljer sig från huvudcheckoutens: kör npm ci i ${dir} här` });
      continue;
    }
    if (!existsSync(join(where.root, dir))) continue;
    symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
    links.push({ path, target });
    known.add(path);
    result.linked.push(dir);
  }
  writeManifest(where.gitDir, links);
  return result;
}

// Removes the recorded links only, without following them, also when their target is gone.
export function unlinkRecorded({ root = repositoryRoot, where = locate(root) } = {}) {
  const removed = [], left = [];
  for (const link of readManifest(where.gitDir)) {
    const path = join(where.root, link.path);
    const info = linkInfo(path);
    if (info.kind === 'missing') continue;
    if (info.kind !== 'link') { left.push({ path: link.path, reason: 'inte längre en länk: lämnas' }); continue; }
    unlinkSync(path);
    removed.push(link.path);
  }
  writeManifest(where.gitDir, left.length ? readManifest(where.gitDir).filter(link => left.some(item => item.path === link.path)) : []);
  return { removed, left };
}

export function describeLinks(result) {
  if (result.main) return [];
  const out = [];
  if (result.linked.length) out.push(`Beroenden: länkade ${result.linked.join(', ')} till huvudcheckoutens node_modules (tools/worktree-deps.mjs; unlink före npm ci).`);
  // A package the main checkout never installed is the normal case (status shows it); the rest needs action.
  for (const { dir, reason } of result.skipped) if (!reason.startsWith('huvudcheckouten saknar')) out.push(`Beroenden: ${dir}: ${reason}.`);
  return out;
}

export function main(argv = process.argv.slice(2), { root = repositoryRoot, log = line => console.log(line) } = {}) {
  const command = argv[0] ?? 'link';
  if (argv.length > 1 || !['link', 'unlink', 'status'].includes(command)) { log('användning: node tools/worktree-deps.mjs [link|unlink|status]'); return 2; }
  const where = locate(root);
  if (!where.linked) { log('Huvudcheckouten: beroenden installeras här med npm ci; inget länkas.'); return 0; }
  if (command === 'unlink') {
    const { removed, left } = unlinkRecorded({ where });
    log(removed.length ? `Lossade ${removed.join(', ')} (målen orörda).` : 'Inga registrerade länkar.');
    for (const item of left) log(`${item.path}: ${item.reason}`);
    return left.length ? 1 : 0;
  }
  if (command === 'link') { for (const line of describeLinks(ensureLinks({ where }))) log(line); }
  const recorded = new Set(readManifest(where.gitDir).map(link => link.path));
  for (const dir of packageDirs(where.root)) {
    const info = linkInfo(join(where.root, dir, 'node_modules'));
    log(`${dir}: ${info.kind === 'link' ? `länk till ${info.target ?? '?'}${recorded.has(`${dir}/node_modules`) ? '' : ' (ej registrerad)'}`
      : info.kind === 'folder' ? 'egen installation' : 'saknas'}`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(`worktree-deps: ${error.message}`); process.exitCode = 1; }
}
