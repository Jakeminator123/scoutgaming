#!/usr/bin/env node
// Merge train ("tåget"): several finished pull requests into main with ONE CI run.
//
//   node tools/merge-train.mjs <nr>@<40-hex head> <nr>@<40-hex head>... [--apply] [--skip-conflicts] [--allow-workflow-change] [--worker-filter] [--wait-minutes <n>]
//
// Without --apply it is a dry run: every check and the in-memory train are shown, nothing is pushed; a
// dry run may name a car by number only (its current head is then shown). --apply needs every car as
// <nr>@<sha>, the head that was reviewed, like merge-pr's --head: a car whose head moved refuses.
// The order on the command line is the train order. Each car (PR) passes the same checks as
// tools/merge-pr.mjs (its evaluateMerge, imported, not copied): open, not draft, base main, same
// repository, branch jakob/*, author from inbox/people.json on origin/main, green CI on its OWN head,
// complete file list, no .github/workflows|actions change without --allow-workflow-change, the
// Buggranskning line, GitGuardian green on its own head and isolation from the environment branches.
// Only the freshness rule (CI against the CURRENT main) is left out per car: that is the point of the
// train, which instead runs CI on the combined tip and then lets merge-pr judge the train PR in full.
//
// The train: branch jakob/merge-train/<YYYY-MM-DD>-<n> (inside policy featureBranches jakob/*, so the
// pre-push hook, the foreign branch guard and merge-pr accept it) from origin/main; <n> follows the
// highest number among existing branches and earlier train PR titles that day. Each car's head is
// merged with a real merge commit (git merge-tree --write-tree + git commit-tree, no checkout, no index;
// first parent is the train, so it is an automatic merge that pre-push accepts without re-running
// checks). Never squash: when the train reaches main every car's head is an ancestor of main, and GitHub
// marks those PRs MERGED. A conflict stops the train and names the car and the files; with
// --skip-conflicts that car is left out and listed instead. The branch is pushed, a ready (not draft)
// train PR is opened with a generated body (every car: number, title, head, its whole Buggranskning
// line; the train's own line `Buggranskning: tåget – …`), CI and GitGuardian on its tip are awaited
// (GitGuardian at most GUARDIAN_WAIT_MS after CI), and then tools/merge-pr.mjs <train> --head <tip>
// merges it (first --dry-run; when only `fresh` refuses and origin/main has really moved, origin/main
// is merged into the train and CI runs again, at most MAX_REFRESH times).
// Right before the merge every car is re-read (open, still its bound head) and croupier_studio.studio_jobs
// is read: a paid Render-worker job queued or running stops the merge, since the merge restarts the worker
// and kills the job. By default the worker counts as restarted by EVERY commit to main: on 7 Nov 2026 the
// Render panel's Auto-Deploy restarted it for a tools/-only merge, whatever render.yaml's buildFilter
// says. --worker-filter instead applies services/studio-worker/render.yaml (buildFilter paths minus
// ignoredPaths) and only lists the jobs when no file hits it; turn it on only once the panel's Auto-Deploy
// has been confirmed to follow that filter. Afterwards: each car must be MERGED on GitHub (else, with its head in main, it is
// closed with a comment), remaining car and train branches are deleted through the pre-push hook,
// clean-worktrees runs, and the deploys the combined files need are printed (never run).
// Exit code 0 when merged (or a dry run passes), 1 when refused or stopped, 2 on usage errors.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chainView, featurePatterns, isolationEnvironments } from './check-push-target.mjs';
import { globRegExp } from './core-boundary.mjs';
import {
  CI_WORKFLOW, GITGUARDIAN_CHECK, MAIN_BRANCH, PR_FIELDS, REQUIRED_CHECK, changedPaths, cleanMergedWork, evaluateMerge,
  foreignBranchPatterns, main as mergePr, readIsolation, readPrFiles, readSecurity, readTrustedJson, repositoryName, requiredCheckState, reviewContent,
} from './merge-pr.mjs';
import { STUDIO_JOB_KINDS } from '../packages/studio-registry/server/studio-jobs-contract.mjs';
import { readEnvLocal } from '../services/studio-worker/tools/tal-upload.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const TRAIN_PREFIX = 'jakob/merge-train/';
export const MAX_REFRESH = 2;
export const POLL_MS = 30_000;
export const GUARDIAN_WAIT_MS = 5 * 60_000;
export const MERGED_POLLS = 6;
export const DEFAULT_WAIT_MINUTES = 90;
export const WORKER_SERVICE = 'scoutgaming-studio-worker';
export const ROBOT_LINE = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
const fullSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const short = sha => String(sha ?? '').slice(0, 12);
const ok = result => result && !result.error && result.status === 0;

export const USAGE = 'Usage: node tools/merge-train.mjs <nr>@<40-hex head> <nr>@<40-hex head>... [--apply] [--skip-conflicts] [--allow-workflow-change] [--worker-filter] [--wait-minutes <n>]';

export function parseTrainArgs(args) {
  const options = { cars: [], apply: false, skipConflicts: false, allowWorkflowChange: false, workerFilter: false, waitMinutes: DEFAULT_WAIT_MINUTES };
  const seen = new Set();
  let waitGiven = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const car = /^([1-9][0-9]{0,6})(?:@([a-f0-9]{40}))?$/.exec(arg);
    if (arg === '--apply' && !options.apply) options.apply = true;
    else if (arg === '--skip-conflicts' && !options.skipConflicts) options.skipConflicts = true;
    else if (arg === '--allow-workflow-change' && !options.allowWorkflowChange) options.allowWorkflowChange = true;
    else if (arg === '--worker-filter' && !options.workerFilter) options.workerFilter = true;
    else if (arg === '--wait-minutes' && !waitGiven && /^[1-9][0-9]{0,3}$/.test(args[i + 1] ?? '')) { options.waitMinutes = Number(args[++i]); waitGiven = true; }
    else if (car && !seen.has(car[1])) { seen.add(car[1]); options.cars.push({ number: Number(car[1]), head: car[2] ?? null }); }
    else throw Error(USAGE);
  }
  // One PR is merge-pr's job: the train exists to share one CI run between several.
  if (options.cars.length < 2) throw Error(`${USAGE}\nTåget behöver minst två PR:er; en ensam PR mergas med node tools/merge-pr.mjs <nr> --head <sha>.`);
  const unbound = options.cars.filter(car => !car.head);
  if (options.apply && unbound.length) throw Error(`${USAGE}\n--apply kräver <nr>@<full sha> för varje PR (den granskade headen); saknas för ${unbound.map(car => `#${car.number}`).join(', ')}.`);
  return options;
}

// merge-pr's evaluateMerge on the car's own head, with the freshness rule replaced: the train tests
// the combined tip instead. `bound` is the head given as <nr>@<sha>, or null in a dry run.
export function evaluateCar({ pr, files, bound = null, ...rest }) {
  const head = bound ?? pr?.headRefOid ?? null;
  const verdict = evaluateMerge({ pr, files, head, ...rest, freshness: { base: head, main: head } });
  const checks = verdict.checks.map(entry => entry.name === 'fresh'
    ? { name: 'fresh', ok: true, reason: 'prövas inte per PR: tåget kör CI på den sammanslagna toppen' } : entry);
  if (!bound) checks.push({ name: 'bound', ok: true, reason: `head läst nu (${head ?? 'okänd'}); --apply kräver <nr>@<sha>` });
  return { ok: checks.every(entry => entry.ok), checks, head };
}

// The car's whole Buggranskning content (merge-pr's reviewContent, the line merge-pr accepts).
export const reviewLine = body => reviewContent(body);

// Builds the train in Git's object store: one merge commit per car on top of `base`. No ref, index or
// working tree changes. merge-tree without -X options, so the tree is exactly what pre-push's
// automatic-merge test recomputes. Returns { tip, merged, skipped, conflict }.
export function buildTrain(git, { base, cars, skipConflicts = false, label = 'Tåget' }) {
  let tip = base;
  const merged = [], skipped = [];
  for (const car of cars) {
    if (git(['merge-base', '--is-ancestor', car.head, tip]).status === 0) { merged.push({ ...car, commit: null, note: 'redan i tåget' }); continue; }
    const result = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', tip, car.head]);
    const [tree, ...rest] = String(result.stdout ?? '').split(/\r?\n/);
    if (result.status === 1 && fullSha(tree)) {
      const conflict = { ...car, files: rest.map(line => line.trim()).filter(Boolean) };
      if (!skipConflicts) return { tip, merged, skipped, conflict };
      skipped.push(conflict);
      continue;
    }
    if (result.error || result.status !== 0 || !fullSha(tree)) return { tip, merged, skipped, conflict: { ...car, files: [], reason: 'merge-tree kunde inte köras' } };
    const message = car.message ?? `${label}: merga PR #${car.number} (${car.headRefName ?? 'okänd branch'}) på ${short(car.head)}\n\n${car.title ?? ''}`.trim();
    const commit = git(['commit-tree', tree, '-p', tip, '-p', car.head, '-m', message]);
    const sha = String(commit.stdout ?? '').trim();
    if (!ok(commit) || !fullSha(sha)) return { tip, merged, skipped, conflict: { ...car, files: [], reason: 'commit-tree misslyckades' } };
    tip = sha;
    merged.push({ ...car, commit: sha });
  }
  return { tip, merged, skipped, conflict: null };
}

export function conflictReport(conflict, { skipConflicts = false } = {}) {
  const files = conflict.files?.length ? conflict.files : null;
  const lines = [`${skipConflicts ? 'utanför tåget' : 'tåget stoppat'}: PR #${conflict.number} (${conflict.title ?? 'okänd titel'}) på ${short(conflict.head)} `
    + `${conflict.reason ?? `krockar med tåget före den${files ? ` i ${files.length} filer` : ''}`}`];
  for (const file of (files ?? []).slice(0, 20)) lines.push(`  konflikt: ${file}`);
  if ((files?.length ?? 0) > 20) lines.push(`  … och ${files.length - 20} till`);
  if (!skipConflicts) lines.push('  ingen delmängd körs utan --skip-conflicts; ändra ordningen, lös konflikten i PR:en eller kör den PR:en ensam');
  return lines;
}

// The next train name for `date`. `existing`: branch names and train PR titles ("Tåget 2026-11-08-3: …")
// of that day, open, closed or merged, so a deleted branch never gives its number to a new train.
export function trainName(date, existing) {
  const prefix = `${TRAIN_PREFIX}${date}-`;
  const pattern = new RegExp(`^(?:${TRAIN_PREFIX.replace(/[/-]/g, '\\$&')}|Tåget )${date}-(\\d+)\\b`);
  const used = (existing ?? []).map(text => pattern.exec(String(text ?? ''))?.[1]).filter(Boolean).map(Number).filter(Number.isSafeInteger);
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

const cell = text => String(text ?? '').replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');

export function trainTitle(name, cars) {
  return `Tåget ${name.slice(TRAIN_PREFIX.length)}: ${cars.map(car => `#${car.number}`).join(', ')}`;
}

// The train PR body. merge-pr reads the first Buggranskning line, so only the train's own line starts
// with it; the cars' lines are table cells. Ends with the robot line.
export function trainBody({ name, cars, skipped = [], base }) {
  const lines = [
    `Tåget \`${name}\` samlar ${cars.length} färdiga PR:er i ett CI-varv (\`node tools/merge-train.mjs\`). `
      + `Varje ingående PR har klarat merge-pr:s spärrar på sin egen head; CI på den här PR:en gäller den sammanslagna toppen från main \`${short(base)}\`. `
      + 'Merge-commits, aldrig squash: när tåget når main är varje ingående head en förfader och GitHub markerar PR:en som mergad.',
    '',
    '| PR | Titel | Head | Buggranskning |',
    '| --- | --- | --- | --- |',
    ...cars.map(car => `| #${car.number} | ${cell(car.title)} | \`${car.head}\` | ${cell(car.review)} |`),
  ];
  if (skipped.length) lines.push('', `Utanför tåget (konflikt, --skip-conflicts): ${skipped.map(car => `#${car.number}${car.files?.length ? ` (${car.files.slice(0, 3).join(', ')})` : ''}`).join('; ')}.`);
  lines.push('', '#Jakobs agent', '',
    `Buggranskning: tåget – ${cars.map(car => `#${car.number}: ${String(car.review ?? '').replace(/[\r\n]+/g, ' ')}`).join('; ')}`, '', ROBOT_LINE);
  return lines.join('\n');
}

// CI progress on the train head from a statusCheckRollup: pending until every CI check of the repository
// workflow and the GitGuardian app's run have completed; then merge-pr's requiredCheckState. A GitGuardian
// run that has not appeared yet keeps it pending with `guardianMissing` (the caller bounds that wait).
export function ciProgress(rollup) {
  const entries = Array.isArray(rollup) ? rollup : [];
  const ci = entries.filter(entry => (entry?.name ?? entry?.context) === REQUIRED_CHECK);
  if (!ci.length) return { done: false, reason: `${REQUIRED_CHECK} har inte startat` };
  const running = ci.filter(entry => entry.__typename === 'CheckRun' && entry.workflowName === CI_WORKFLOW && entry.status !== 'COMPLETED');
  if (running.length) return { done: false, reason: `${REQUIRED_CHECK} ${[...new Set(running.map(entry => entry.status ?? 'okänd'))].join('/')}` };
  const verdict = requiredCheckState(rollup);
  if (!verdict.ok) return { done: true, ok: false, reason: verdict.reason };
  const guardian = entries.filter(entry => entry?.__typename === 'CheckRun' && entry.name === GITGUARDIAN_CHECK);
  if (!guardian.length) return { done: false, guardianMissing: true, reason: `${GITGUARDIAN_CHECK} har inte startat` };
  if (guardian.some(entry => entry.status !== 'COMPLETED')) return { done: false, reason: `${GITGUARDIAN_CHECK} pågår` };
  return { done: true, ok: true, reason: verdict.reason };
}

// rows: [{ kind, status, n }] of queued/running studio_jobs. When the train restarts the Render worker
// (`restarts`), a paid kind it runs blocks; GPU kinds run on a local runner and only show; an unknown kind
// counts as paid. When it does not restart the worker, the jobs are only listed and nothing blocks.
export function studioJobsVerdict(result, { kinds = STUDIO_JOB_KINDS, restarts = true } = {}) {
  const quiet = restarts ? '' : 'workern startar inte om av tåget, så jobben spärrar inte; ';
  if (!result?.ok || !Array.isArray(result.rows)) {
    const unread = `studio_jobs kunde inte läsas: ${result?.reason ?? 'okänd orsak'}`;
    return restarts ? { ok: false, reason: `${unread}; ingen merge utan bevis för att inget betalt jobb kör` } : { ok: true, reason: `${quiet}${unread}` };
  }
  const describe = rows => rows.map(row => `${row.kind} ${row.status} ${row.n}`).join(', ');
  const live = result.rows.filter(row => Number(row?.n) > 0);
  const paid = live.filter(row => kinds[row.kind]?.paid !== false && kinds[row.kind]?.gpu !== true);
  const other = live.filter(row => !paid.includes(row));
  const rest = other.length ? `; övriga: ${describe(other)}` : '';
  const count = paid.reduce((sum, row) => sum + Number(row.n), 0);
  if (paid.length && restarts) return { ok: false, reason: `${count} betalda Studio-jobb köade eller pågår (${describe(paid)})${rest}; tåget startar om workern, vänta tills de är klara` };
  if (paid.length) return { ok: true, reason: `${quiet}${count} betalda Studio-jobb köade eller pågår (${describe(paid)})${rest}` };
  return { ok: true, reason: `${quiet}inga betalda Studio-jobb köade eller pågår i ${result.database ?? 'databasen'}${rest}` };
}

// ---- Deploys the combined files need --------------------------------------------------------------

// The engine image's inputs: the sources of every COPY line in ops/cloud/Dockerfile.game.
export function dockerCopySources(text) {
  const sources = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = /^\s*COPY\s+(?!--from)(.+)$/i.exec(line);
    if (!match) continue;
    const parts = match[1].trim().split(/\s+/).filter(part => !part.startsWith('--'));
    sources.push(...parts.slice(0, -1));
  }
  return sources;
}

// render.yaml services: [{ name, auto, paths, ignored }] with buildFilter paths/ignoredPaths and autoDeployTrigger.
export function renderServices(text) {
  const services = [];
  let current = null, inFilter = false, list = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^ {2}- type:/.test(line)) { current = { name: null, auto: null, paths: [], ignored: [] }; services.push(current); inFilter = false; list = null; continue; }
    if (!current || /^\s*(?:#.*)?$/.test(line)) continue;
    const key = /^ {4}([A-Za-z]+):\s*(.*)$/.exec(line);
    if (key) {
      inFilter = key[1] === 'buildFilter'; list = null;
      if (key[1] === 'name') current.name = key[2].trim();
      if (key[1] === 'autoDeployTrigger') current.auto = key[2].trim().replace(/^"|"$/g, '');
      continue;
    }
    const sub = /^ {6}([A-Za-z]+):\s*$/.exec(line);
    if (inFilter && sub) { list = sub[1] === 'paths' ? current.paths : sub[1] === 'ignoredPaths' ? current.ignored : null; continue; }
    const item = /^ {8}- (\S+)\s*$/.exec(line);
    if (list && item) list.push(item[1]);
    else if (!/^ {8}/.test(line)) list = null;
  }
  return services.filter(service => service.name);
}

// The first path a service's buildFilter takes (matches paths, not ignoredPaths), or null. Render's
// globs are read with core-boundary's matcher ("**" any directories, "*" within one name).
export function filterHit(paths, service) {
  const any = (patterns, path) => (patterns ?? []).some(pattern => globRegExp(pattern).test(path));
  return [...new Set(paths)].find(path => any(service?.paths, path) && !any(service?.ignored, path)) ?? null;
}

const inputMatch = (path, input) => input.endsWith('/') ? path.startsWith(input) : path === input;

// paths: the cars' combined changed files (old names of renames included). engine: Dockerfile.game's
// COPY sources; core: the core manifest's patterns (core minus outside, shared, exception imports);
// services: render.yaml services. Lines only: nothing is deployed here.
export function deployPlan(paths, { engine = [], core = null, services = [], commit = '<merge-sha>', workerFilter = false } = {}) {
  const unique = [...new Set(paths)];
  const lines = ['Vercel (Admin, lobby, Studio, webben, tal): deployar main automatiskt.'];
  const engineHit = unique.find(path => engine.some(input => inputMatch(path, input)));
  if (!engine.length) lines.push('croupier-v3: okänt, ops/cloud/Dockerfile.game kunde inte läsas; kontrollera själv.');
  else if (engineHit) {
    const coreHit = core ? unique.find(path => coreMatch(path, core)) : null;
    lines.push(`croupier-v3: behövs (t.ex. ${engineHit} ingår i imagen${coreHit ? `; spelkärnan ändrad, coreSha ändras: ${coreHit}` : ''}): `
      + `node tools/render-deploy.mjs --service croupier-v3 --commit ${commit} --production --wait`);
  } else lines.push('croupier-v3: behövs inte (ingen fil ur ops/cloud/Dockerfile.game:s COPY-lista ändrad).');
  const worker = workerRestarts(unique, services, { workerFilter });
  lines.push(`${WORKER_SERVICE}: ${worker.restarts ? 'deployar om av sig själv' : 'startar inte om'} (${worker.reason}).`);
  for (const service of services) {
    if (service.name === WORKER_SERVICE) continue;
    const hit = filterHit(unique, service);
    if (service.auto === 'commit') lines.push(hit ? `${service.name}: deployar om av sig själv (buildFilter träffas av ${hit}).` : `${service.name}: startar inte om (buildFilter träffas inte).`);
    else if (!service.paths.length) continue;
    else lines.push(hit ? `${service.name}: behövs (${hit}): node tools/render-deploy.mjs --service ${service.name} --commit ${commit} --production --wait`
      : `${service.name}: behövs inte (buildFilter träffas inte).`);
  }
  return lines;
}

export function coreMatch(path, manifest) {
  const any = (patterns, value) => (patterns ?? []).some(pattern => globRegExp(pattern).test(value));
  if (path === 'services/game/games/core-boundary.json') return true;
  if ((manifest.shared ?? []).includes(path) || (manifest.exceptions ?? []).some(item => item?.import === path)) return true;
  return any(manifest.core, path) && !any(manifest.outside, path);
}

// Whether the train restarts the Studio worker. Default: always (the Render panel deploys every commit to
// main). With workerFilter, render.yaml's buildFilter decides; an unreadable worker entry counts as yes.
export const WORKER_ALWAYS = 'Render-panelens Auto-Deploy startar om workern vid varje commit till main; --worker-filter först när panelen bekräftats följa buildFilter';
export function workerRestarts(paths, services, { workerFilter = false } = {}) {
  if (!workerFilter) return { restarts: true, reason: WORKER_ALWAYS };
  const worker = (services ?? []).find(service => service.name === WORKER_SERVICE);
  if (!worker || worker.auto !== 'commit') return { restarts: Boolean(!worker), reason: worker ? `${WORKER_SERVICE} deployar inte själv` : `${WORKER_SERVICE}:s render.yaml kunde inte läsas` };
  const hit = filterHit(paths, worker);
  return hit ? { restarts: true, reason: `${hit} träffar workerns buildFilter` } : { restarts: false, reason: 'ingen fil träffar workerns buildFilter' };
}

// ---- Runners and readers --------------------------------------------------------------------------

function runner(command, cwd = repositoryRoot) {
  return (args, options = {}) => spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true, ...options });
}

// Read-only count of queued/running jobs in production's croupier_studio.studio_jobs, as the Studio worker
// role (the read role has no right on the table). pg from services/studio-worker (this checkout or the main one).
export async function readStudioJobs({ git, root = repositoryRoot, env = process.env } = {}) {
  const values = { ...readEnvLocal(root), ...env };
  const raw = values.SCOUTGAMING_MAIN_WORKER_URL || values.STUDIO_WORKER_DATABASE_URL || '';
  let url;
  try { url = new URL(raw); } catch { return { ok: false, reason: 'SCOUTGAMING_MAIN_WORKER_URL saknas i .env.local' }; }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech')) return { ok: false, reason: 'workerns databasadress är inte Neon' };
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const roots = [root, ...(ok(common) ? [dirname(String(common.stdout).trim())] : [])];
  let pg = null;
  for (const base of roots) {
    try { pg = (await import(pathToFileURL(createRequire(join(base, 'services/studio-worker/package.json')).resolve('pg')).href)).default; break; } catch { /* next */ }
  }
  if (!pg) return { ok: false, reason: 'pg saknas (npm ci i services/studio-worker)' };
  const client = new pg.Client({ connectionString: raw, connectionTimeoutMillis: 10_000, query_timeout: 20_000 });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.query('BEGIN READ ONLY');
    const { rows: [who] } = await client.query('/* merge-train:who */ SELECT current_database() AS database');
    const { rows } = await client.query(`/* merge-train:jobs */ SELECT kind, status, count(*)::int AS n FROM croupier_studio.studio_jobs
      WHERE status IN ('queued', 'running') GROUP BY kind, status ORDER BY kind, status`);
    await client.query('COMMIT');
    if (who?.database !== 'scoutgaming_main') return { ok: false, reason: `adressen går till ${who?.database ?? 'okänd databas'}, inte produktionens scoutgaming_main` };
    return { ok: true, database: who.database, rows };
  } catch (error) {
    return { ok: false, reason: `frågan misslyckades (${String(error?.code ?? error?.message ?? 'okänt fel').slice(0, 80)})` };
  } finally { await client.end().catch(() => {}); }
}

function readPr(gh, number, repo) {
  const view = gh(['pr', 'view', String(number), '-R', repo, '--json', `${PR_FIELDS},title`]);
  if (!ok(view)) return null;
  try { return JSON.parse(view.stdout); } catch { return null; }
}

const defaultSleep = ms => new Promise(done => setTimeout(done, ms));

async function waitForCi(gh, { number, tip, repo, waitMinutes, sleep, log, now }) {
  const deadline = now() + waitMinutes * 60_000;
  let last = '', ciDoneAt = null;
  for (;;) {
    const view = gh(['pr', 'view', String(number), '-R', repo, '--json', 'headRefOid,statusCheckRollup,state']);
    let pr = null;
    if (ok(view)) { try { pr = JSON.parse(view.stdout); } catch { pr = null; } }
    const progress = !pr ? { done: false, reason: 'PR:en kunde inte läsas' }
      : pr.state !== 'OPEN' ? { done: true, ok: false, reason: `tåg-PR:en är ${pr.state}` }
      : pr.headRefOid !== tip ? { done: false, reason: `GitHub visar head ${short(pr.headRefOid)}, väntar på ${short(tip)}` }
      : ciProgress(pr.statusCheckRollup);
    if (progress.done) return progress;
    // CI is green but GitGuardian has not appeared: wait at most GUARDIAN_WAIT_MS, then let merge-pr judge.
    if (progress.guardianMissing) {
      ciDoneAt ??= now();
      if (now() - ciDoneAt >= GUARDIAN_WAIT_MS) return { done: true, ok: true, reason: `${REQUIRED_CHECK} SUCCESS; ${GITGUARDIAN_CHECK} syntes inte på ${GUARDIAN_WAIT_MS / 60_000} min, merge-pr prövar` };
    } else ciDoneAt = null;
    if (progress.reason !== last) { log(`väntar: ${progress.reason}`); last = progress.reason; }
    if (now() > deadline) return { done: true, ok: false, reason: `ingen färdig CI efter ${waitMinutes} min (${progress.reason})` };
    await sleep(POLL_MS);
  }
}

// Existing train names of `date`: remote branches and train PR titles (any state).
function trainNames(gh, git, repo, date) {
  const names = String(git(['ls-remote', '--heads', 'origin', `${TRAIN_PREFIX}*`]).stdout ?? '').split(/\r?\n/)
    .map(row => (row.split(/\s+/)[1] ?? '').replace(/^refs\/heads\//, '')).filter(Boolean);
  const listed = gh(['pr', 'list', '-R', repo, '--state', 'all', '--limit', '100', '--search', `"Tåget ${date}" in:title`, '--json', 'title,headRefName']);
  if (!ok(listed)) return { names, complete: false };
  try { for (const row of JSON.parse(listed.stdout)) names.push(row.title, row.headRefName); return { names, complete: true }; }
  catch { return { names, complete: false }; }
}

// ---- The run ----------------------------------------------------------------------------------------

export async function main({ args = process.argv.slice(2), gh = runner('gh'), git = runner('git'),
  security = head => runner(process.execPath)(['tools/security-status.mjs', '--ref', head], { timeout: 180000 }),
  clean = cleanArgs => runner(process.execPath)(['tools/clean-worktrees.mjs', ...cleanArgs], { timeout: 180000 }),
  studioJobs = () => readStudioJobs({ git }), mergeGuard = mergePr, sleep = defaultSleep, now = Date.now,
  today = () => new Date(now()).toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' }), log = console.log } = {}) {
  let options;
  try { options = parseTrainArgs(args); } catch (error) { log(error.message); return 2; }
  const fetched = git(['fetch', '-q', 'origin', MAIN_BRANCH]);
  if (!ok(fetched)) { log('nej fetch: git fetch origin main misslyckades; inget tåg utan färsk main'); return 1; }
  const people = readTrustedJson(git, 'inbox/people.json');
  const policy = readTrustedJson(git, 'tools/repository-policy.json');
  const repo = policy?.repository;
  if (!repositoryName(repo) || policy.branch !== MAIN_BRANCH) { log('nej policy: tools/repository-policy.json på origin/main saknar repository'); return 1; }
  const base = String(git(['rev-parse', `origin/${MAIN_BRANCH}`]).stdout ?? '').trim();
  if (!fullSha(base)) { log('nej main: origin/main kunde inte läsas'); return 1; }
  const branches = chainView(policy);
  const jakobLogin = people?.jakob?.github;
  const isolate = isolationEnvironments(MAIN_BRANCH, branches);
  const shared = { base: MAIN_BRANCH, environments: branches.environments, chain: branches.chain, allowWorkflowChange: options.allowWorkflowChange,
    jakobLogin, featureBranches: featurePatterns(policy), foreignPatterns: foreignBranchPatterns({ policy, people }), repository: repo };
  log(`tåget: ${options.cars.map(car => `#${car.number}`).join(' → ')} på origin/main ${short(base)}${options.apply ? '' : ' (torrkörning)'}`);

  // 1. Every car on its own (bound) head.
  const cars = [];
  let refused = false;
  for (const wanted of options.cars) {
    const pr = readPr(gh, wanted.number, repo);
    const files = pr ? readPrFiles(gh, wanted.number, repo) : null;
    const head = wanted.head ?? pr?.headRefOid ?? null;
    const sec = pr && fullSha(head) ? readSecurity(security, { head, log }) : { result: null, retried: false };
    const isolation = pr && fullSha(head) && isolate.length ? readIsolation(git, { head, environments: isolate, base: MAIN_BRANCH,
      promotion: { gh, repo, branch: pr.headRefName, actor: jakobLogin, expectedMain: base } }) : null;
    const verdict = evaluateCar({ pr, files, bound: wanted.head, ...shared, security: sec.result, securityRetried: sec.retried, isolation });
    log(`PR #${wanted.number}${pr?.title ? ` ${pr.title}` : ''}`);
    for (const entry of verdict.checks) log(`  ${entry.ok ? 'ok ' : 'nej'} ${entry.name}: ${entry.reason}`);
    if (!verdict.ok) refused = true;
    const review = reviewLine(pr?.body);
    if (review && /^mergaren\b/i.test(review)) log(`  obs review: "Buggranskning: mergaren" – mergaren granskar #${wanted.number} före --apply (en granskning per PR)`);
    cars.push({ number: wanted.number, head, title: pr?.title ?? '', headRefName: pr?.headRefName ?? '', review: review ?? '', paths: changedPaths(files) ?? [] });
  }
  if (refused) { log('nekad: minst en PR klarar inte spärrarna; inget tåg byggs'); return 1; }

  // 2. The train in memory. Every head must be local (merge-tree reads objects, it fetches nothing).
  for (const car of cars) {
    if (git(['cat-file', '-e', `${car.head}^{commit}`]).status === 0) continue;
    if (!ok(git(['fetch', '-q', 'origin', car.head]))) { log(`nej fetch: head ${short(car.head)} för PR #${car.number} kunde inte hämtas`); return 1; }
  }
  const built = buildTrain(git, { base, cars, skipConflicts: options.skipConflicts });
  for (const skipped of built.skipped) for (const line of conflictReport(skipped, { skipConflicts: true })) log(line);
  if (built.conflict) { for (const line of conflictReport(built.conflict)) log(line); return 1; }
  const riding = cars.filter(car => built.merged.some(entry => entry.number === car.number));
  if (!riding.length) { log('nekad: ingen PR kvar i tåget'); return 1; }
  for (const car of built.merged) log(`vagn: PR #${car.number} ${car.commit ? `merge-commit ${short(car.commit)}` : car.note}`);
  const date = today();
  const known = trainNames(gh, git, repo, date);
  // Without the PR list a reused number is possible; a time stamp keeps the name unique instead.
  const name = known.complete ? trainName(date, known.names)
    : `${TRAIN_PREFIX}${date}-${new Date(now()).toISOString().slice(11, 19).replace(/:/g, '')}`;
  const title = trainTitle(name, riding);
  const body = trainBody({ name, cars: riding, skipped: built.skipped, base });
  const inputs = deployInputs(git);
  const paths = riding.flatMap(car => car.paths);
  const worker = workerRestarts(paths, inputs.services, { workerFilter: options.workerFilter });
  log(`tåget: ${name} → ${short(built.tip)} (${riding.length} PR:er, ${new Set(paths).size} filer)`);
  const jobs = studioJobsVerdict(await studioJobs(), { restarts: worker.restarts });
  log(`${jobs.ok ? 'ok ' : 'obs'} studio_jobs: ${worker.reason}; ${jobs.reason}${worker.restarts ? ' (prövas igen precis före merge)' : ''}`);
  if (!options.apply) {
    log(`titel: ${title}`);
    for (const line of body.split('\n')) log(`  | ${line}`);
    log('deployer efter merge:');
    for (const line of deployPlan(paths, { ...inputs, workerFilter: options.workerFilter })) log(`  ${line}`);
    log(`dry-run: med --apply (och <nr>@<sha> för varje PR) pushas ${name}, tåg-PR:en öppnas, CI väntas och merge-pr mergar den`);
    return 0;
  }

  // 3. Push and open the train PR.
  const pushed = git(['push', 'origin', `${built.tip}:refs/heads/${name}`]);
  if (!ok(pushed)) { log(`nej push: ${name} kunde inte pushas (status ${pushed.status ?? 'okänd'}): ${String(pushed.stderr ?? '').trim().split('\n').slice(-3).join(' ')}`); return 1; }
  const created = gh(['pr', 'create', '-R', repo, '--base', MAIN_BRANCH, '--head', name, '--title', title, '--body-file', '-'], { input: body });
  const trainNumber = Number(/\/pull\/(\d+)/.exec(String(created.stdout ?? ''))?.[1]);
  if (!ok(created) || !Number.isSafeInteger(trainNumber)) { log(`nej pr: tåg-PR:en kunde inte öppnas; ${name} ligger kvar på origin`); return 1; }
  log(`tåg-PR #${trainNumber} öppnad på ${short(built.tip)}`);
  const abandon = reason => {
    log(`stoppat: ${reason}`);
    log(`  tåg-PR #${trainNumber} lämnas öppen; ingen ingående PR har mergats. Stäng med: gh pr close ${trainNumber} -R ${repo} && git push origin --delete ${name}`);
    return 1;
  };

  // 4. One CI run (plus a refresh when main really moved meanwhile), then merge-pr's own dry run.
  const guardArgs = tip => [String(trainNumber), '--head', tip, ...(options.allowWorkflowChange ? ['--allow-workflow-change'] : [])];
  let tip = built.tip;
  for (let round = 0; ; round++) {
    const ci = await waitForCi(gh, { number: trainNumber, tip, repo, waitMinutes: options.waitMinutes, sleep, log, now });
    if (!ci.ok) return abandon(`CI på tåget: ${ci.reason}`);
    log(`ok ci: ${ci.reason} på ${short(tip)}`);
    const lines = [];
    let status;
    try { status = mergeGuard({ args: [...guardArgs(tip), '--dry-run'], gh, git, security, clean, log: line => { lines.push(line); log(`  merge-pr: ${line}`); } }); }
    catch (error) { return abandon(`merge-pr --dry-run: ${error.message}`); }
    if (status === 0) break;
    const failed = lines.filter(line => line.startsWith('nej ')).map(line => /^nej (\S+):/.exec(line)?.[1]);
    if (!(failed.length === 1 && failed[0] === 'fresh') || round >= MAX_REFRESH) return abandon(`merge-pr nekar tåget (${failed.join(', ') || 'okänt'})`);
    if (!ok(git(['fetch', '-q', 'origin', MAIN_BRANCH]))) return abandon('origin/main kunde inte hämtas för omtagning');
    const main = String(git(['rev-parse', `origin/${MAIN_BRANCH}`]).stdout ?? '').trim();
    // A refusal that is not about a newer main (unknown CI base, unreadable evidence) is not fixed by merging main.
    const why = lines.find(line => line.startsWith('nej fresh:'))?.slice('nej fresh:'.length).trim() ?? 'okänd orsak';
    if (!fullSha(main) || git(['merge-base', '--is-ancestor', main, tip]).status === 0) return abandon(`merge-pr nekar färskheten men origin/main ${short(main)} ingår redan i tåget: ${why}`);
    const refreshed = buildTrain(git, { base: tip, cars: [{ number: 0, head: main, message: `Tåget ${name.slice(TRAIN_PREFIX.length)}: merga origin/main ${short(main)} in i tåget` }] });
    if (refreshed.conflict) return abandon(`origin/main ${short(main)} krockar med tåget: ${refreshed.conflict.files.join(', ') || refreshed.conflict.reason}`);
    const again = git(['push', 'origin', `${refreshed.tip}:refs/heads/${name}`]);
    if (!ok(again)) return abandon('omtagningen kunde inte pushas');
    log(`omtagning ${round + 1}: origin/main ${short(main)} mergad in i tåget → ${short(refreshed.tip)}; CI körs om`);
    tip = refreshed.tip;
  }

  // 5. Right before the merge: every car open and still on its bound head, and no paid Studio job the
  // worker restart would kill.
  for (const car of riding) {
    const fresh = readPr(gh, car.number, repo);
    if (fresh?.state !== 'OPEN' || fresh.headRefOid !== car.head) return abandon(`PR #${car.number} har ändrats under tåget (${fresh?.state ?? 'oläslig'}, head ${short(fresh?.headRefOid)} är inte den bundna ${short(car.head)})`);
  }
  const finalJobs = studioJobsVerdict(await studioJobs(), { restarts: worker.restarts });
  if (!finalJobs.ok) return abandon(`studio_jobs: ${finalJobs.reason}`);
  log(`ok studio_jobs: ${finalJobs.reason}`);
  let merged;
  try { merged = mergeGuard({ args: guardArgs(tip), gh, git, security, clean, log: line => log(`  merge-pr: ${line}`) }); }
  catch (error) { return abandon(`merge-pr: ${error.message}`); }
  if (merged !== 0) return abandon('merge-pr mergade inte tåget');

  // 6. After the merge.
  git(['fetch', '-q', 'origin', MAIN_BRANCH]);
  const mainTip = String(git(['rev-parse', `origin/${MAIN_BRANCH}`]).stdout ?? '').trim();
  log(`mergad: tåg-PR #${trainNumber} på ${short(tip)}, main nu ${short(mainTip)}`);
  let attention = false;
  for (const car of riding) {
    let state = null;
    for (let attempt = 0; attempt < MERGED_POLLS; attempt++) {
      if (attempt) await sleep(10_000);
      state = readPr(gh, car.number, repo)?.state ?? null;
      if (state === 'MERGED') break;
    }
    const inMain = git(['merge-base', '--is-ancestor', car.head, mainTip]).status === 0;
    if (state === 'MERGED') log(`ok PR #${car.number}: MERGED på GitHub`);
    else if (inMain && state === 'OPEN') {
      const closed = gh(['pr', 'close', String(car.number), '-R', repo, '--comment', `Mergad via tåget #${trainNumber}: head ${car.head} ingår i main ${mainTip}. GitHub markerade inte PR:en som mergad själv.`]);
      log(`${ok(closed) ? 'obs' : 'nej'} PR #${car.number}: GitHub visar ${state}; ${ok(closed) ? 'stängd med kommentar' : 'kunde inte stängas'}`);
      if (!ok(closed)) attention = true;
    } else { log(`nej PR #${car.number}: ${state ?? 'oläslig'}, head ${inMain ? 'i' : 'INTE i'} main; kontrollera`); attention = true; continue; }
    deleteRemoteBranch(git, car.headRefName, car.head, log);
    cleanMergedWork({ clean, number: car.number, branch: car.headRefName, log });
  }
  deleteRemoteBranch(git, name, tip, log);
  const swept = clean(['--apply']);
  log(`städning: clean-worktrees --apply ${ok(swept) ? 'klar' : `status ${swept?.status ?? 'okänd'}`}`);
  log('deployer som behövs (körs inte härifrån):');
  for (const line of deployPlan(paths, { ...inputs, commit: mainTip, workerFilter: options.workerFilter })) log(`  ${line}`);
  return attention ? 1 : 0;
}

// A car or train branch GitHub left behind: deleted only when it still points at the merged head, and
// through the pre-push hook, which itself proves the head is in origin/main.
function deleteRemoteBranch(git, branch, head, log) {
  if (!branch) return;
  const listed = git(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`]);
  const tip = String(listed.stdout ?? '').trim().split(/\s+/)[0];
  if (!ok(listed)) { log(`obs branch ${branch}: kunde inte listas`); return; }
  if (!tip) { log(`ok branch ${branch}: redan raderad på GitHub`); return; }
  if (tip !== head) { log(`obs branch ${branch}: står på ${short(tip)}, inte ${short(head)}; behålls`); return; }
  const removed = git(['push', 'origin', '--delete', branch]);
  log(`${ok(removed) ? 'ok' : 'obs'} branch ${branch}: ${ok(removed) ? 'raderad' : 'pre-push nekade radering; behålls'}`);
}

// Dockerfile.game, the core manifest and the Director/Gateway and Studio worker render.yaml from origin/main,
// read once before the train (the filters Render applies are the ones in place when the merge lands).
function deployInputs(git) {
  const show = path => { const result = git(['show', `origin/${MAIN_BRANCH}:${path}`]); return ok(result) ? String(result.stdout) : null; };
  let core = null;
  try { core = JSON.parse(show('services/game/games/core-boundary.json') ?? 'null'); } catch { core = null; }
  return { engine: dockerCopySources(show('ops/cloud/Dockerfile.game')), core,
    services: [...renderServices(show('services/openclaw/lab/render.yaml')), ...renderServices(show('services/studio-worker/render.yaml'))] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 1; });
}
