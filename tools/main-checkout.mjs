#!/usr/bin/env node
// The main checkout stays on main: other agents read code there, and a checkout that moved shows them
// another version without notice. .githooks/post-checkout calls this after every checkout:
//
//   node tools/main-checkout.mjs post-checkout <previous> <new> <flag>   (from the hook)
//   node tools/main-checkout.mjs status                                  (for people and tools)
//
// When the main checkout (not a worktree) ends on anything but the policy's main branch, it prints a loud
// warning and writes <git-common-dir>/scoutgaming/main-checkout.json ({ at, branch, head, previous }); back
// on main it removes the file. Other tools read the file (readMarker) to warn their own users. A checkout
// is never blocked or undone here: an undo could break a rebase or bisect in progress. Commits in the main
// checkout on a detached HEAD or a feature branch are refused by the pre-commit hook instead.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const comparable = path => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path));

function git(cwd, args) {
  const env = { ...process.env };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) delete env[name];
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
  return { status: result.error ? null : result.status, stdout: (result.stdout ?? '').trim() };
}

export const markerFile = commonDir => join(commonDir, 'scoutgaming', 'main-checkout.json');

export function readMarker(commonDir) {
  try { const record = JSON.parse(readFileSync(markerFile(commonDir), 'utf8')); return record && typeof record === 'object' ? record : null; }
  catch { return null; }
}

function mainBranchOf(root) {
  try { return JSON.parse(readFileSync(join(root, 'tools', 'repository-policy.json'), 'utf8')).branch || 'main'; } catch { return 'main'; }
}

export function state(root = repositoryRoot) {
  const dirs = git(root, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir']);
  if (dirs.status !== 0) return null;
  const [gitDir, commonDir] = dirs.stdout.split(/\r?\n/);
  const branch = git(root, ['symbolic-ref', '-q', '--short', 'HEAD']);
  const head = git(root, ['rev-parse', '-q', '--verify', 'HEAD']);
  return { linked: comparable(gitDir) !== comparable(commonDir), commonDir, mainRoot: dirname(commonDir),
    branch: branch.status === 0 ? branch.stdout || null : null, head: head.status === 0 ? head.stdout : null, main: mainBranchOf(root) };
}

export function warning(current, previous) {
  const where = current.branch ? `branchen ${current.branch}` : `detached HEAD ${String(current.head).slice(0, 10)}`;
  return [
    '',
    `VARNING: huvudcheckouten står nu på ${where}, inte ${current.main}.`,
    `  Andra agenter läser kod i ${current.mainRoot}; de ser nu en annan version utan att veta om det.`,
    `  Gå tillbaka nu: git -C "${current.mainRoot}" switch ${current.main}`,
    `  Granska eller prova en PR i en egen worktree: git worktree add .worktrees/<namn> ${previous && /^[0-9a-f]+$/.test(previous) ? '<sha>' : '<branch eller sha>'}`,
    '',
  ];
}

// flag 1 is a branch checkout; 0 a file checkout, which does not move HEAD.
export function postCheckout({ root = repositoryRoot, args = [], now = () => new Date() } = {}) {
  const [previous, , flag] = args;
  if (flag !== '1') return { action: 'none' };
  const current = state(root);
  if (!current || current.linked) return { action: 'none' };
  const file = markerFile(current.commonDir);
  if (current.branch === current.main) {
    try { unlinkSync(file); return { action: 'cleared' }; } catch { return { action: 'none' }; }
  }
  const record = { at: now().toISOString(), branch: current.branch, head: current.head, previous: previous ?? null };
  try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(record, null, 2) + '\n'); } catch {}
  return { action: 'warned', record, lines: warning(current, previous) };
}

export function main(argv = process.argv.slice(2), { root = repositoryRoot, log = line => console.log(line), error = line => console.error(line) } = {}) {
  if (argv[0] === 'post-checkout') {
    const result = postCheckout({ root, args: argv.slice(1) });
    for (const line of result.lines ?? []) error(line);
    return 0;
  }
  if (argv[0] === 'status' && argv.length === 1) {
    const current = state(root);
    if (!current) { error('main-checkout: git kunde inte läsas'); return 1; }
    const marker = readMarker(current.commonDir);
    const mainState = git(current.mainRoot, ['symbolic-ref', '-q', '--short', 'HEAD']);
    const branch = mainState.status === 0 ? mainState.stdout : null;
    if (branch === current.main) { log(`Huvudcheckouten står på ${current.main}.`); return 0; }
    log(`Huvudcheckouten står på ${branch ?? 'detached HEAD'}${marker?.at ? ` sedan ${marker.at}` : ''}, inte ${current.main}: git -C "${current.mainRoot}" switch ${current.main}`);
    return 1;
  }
  error('användning: node tools/main-checkout.mjs status | post-checkout <föregående> <ny> <flagga>');
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (failure) { console.error(`main-checkout: ${failure.message}`); process.exitCode = process.argv[2] === 'post-checkout' ? 0 : 1; }
}
