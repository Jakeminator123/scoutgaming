#!/usr/bin/env node
// Merge guard for the orchestrating session: the AGENTS.md "Leverans och merge" rules as code.
//
//   node tools/merge-pr.mjs <nr> --head <40-hex SHA> [--base <branch>] [--allow-workflow-change] [--dry-run]
//
// It fetches origin/main, reads the owner from inbox/people.json and the branch policy from
// tools/repository-policy.json there (trusted main, never the working copy), reads the pull request
// and its complete file list fresh from GitHub, prints one line per check and merges only when
// every check passes:
//   gh pr merge <nr> --merge --match-head-commit <sha>      (never --admin, never --auto)
// --base <branch> (default main) names the PR's base: main, or an environment branch from the
// policy (preview, dev). The same checks apply; only the freshness diff runs against origin/<base>, and a
// PR into an environment branch may also have main as its head (syncing preview with production).
// An environment branch is never accepted as a PR head, and a PR against main is refused when its
// head carries the environment branch's history (isolation: origin/preview merged into the branch,
// or a branch cut from preview), so preview-only commits never reach production through a PR.
// With the policy's promotionChain enabled (dev → preview → main, tools/check-push-target.mjs) the
// chain predecessor is also a valid head into its successor (promotion), every successor is a valid
// head into a lower branch (sync), skipping a step (dev into main) is refused, and the isolation rule
// keeps only the lower branches' history out of a feature head; a promotion head is the environment.
// A PR that changes .github/workflows/ or .github/actions/ also changes the CI that judges it,
// so it needs --allow-workflow-change.
// fresh: the ruleset does not require an up-to-date branch, so green CI may have tested the merge
// into an older base. The tested base is the first parent of the merge commit the CI run checked
// out (named in the log of the run's changes job, parents from the commits API). It passes when that
// base is origin/<base>, or when the base's changes since then share no file and no code package
// (PACKAGE_ROOTS) with the PR. Only reviewed documentation paths can avoid the package conflict,
// after the trusted documentation checker validates the combined, frozen main/head Git tree.
// Unknown bases, unreadable evidence, same files and code/code package conflicts still refuse.
// review: the PR body needs the author's "Buggranskning: <verktyg/modell>, <nivå>, <fynd>" line.
// security: tools/security-status.mjs --ref <head>; the GitGuardian app's run on that head must be
// green (GitGuardian scans PR heads, never main). The repository is policy.repository on origin/main.
// --dry-run prints the decisions and merges nothing.
// After a merge into main the PR's own worktree, its local branch and the merger's copy merge-<nr>-* go at
// once through tools/clean-worktrees.mjs and its rules; whatever those keep is logged with the reason.
// The merge has already happened, so a failed cleanup is logged and never changes the exit code.
// Exit code 0 when merged (or a dry run passes), 1 when refused, 2 on usage errors.
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chainView, environmentSources, featurePatterns, isolationEnvironments, matchesBranchPattern, matchesGlob } from './check-push-target.mjs';
import { checkDocumentation, isDocumentationSource } from './check-documentation.mjs';
import { isDocumentationPath } from './documentation-paths.mjs';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// The repository is policy.repository from freshly fetched origin/main (readTrustedJson), never a constant.
// The workflow whose job CI is the required check (.github/workflows/croupier.yml).
export const CI_WORKFLOW = 'Croupier GitHub checks';
export const MAIN_BRANCH = 'main';
export const REQUIRED_CHECK = 'CI';
export const PR_FIELDS = 'number,author,isCrossRepository,headRefName,headRefOid,isDraft,baseRefName,state,mergeable,statusCheckRollup,files,changedFiles,body';
// Other people's branches stay theirs even when the PR was opened from Jakob's account. The policy
// file lists kevin*, codex/kevin-*, john*, codex/john-*, emil* and codex/emil-*; the same forms are
// fixed here as a floor, and every person in people.json adds <branch>* and codex/<branch>-*.
// tools/foreign-branch-guard.mjs (the required GitHub check) uses the same patterns.
export const BASELINE_FOREIGN_BRANCHES = Object.freeze(['kevin*', 'codex/kevin-*', 'john*', 'codex/john-*', 'emil*', 'codex/emil-*']);
const CI_PATHS = ['.github/workflows/', '.github/actions/'];
// The CI job that checks out the PR merge commit; its log names that commit's full SHA.
export const CI_BASE_JOB = 'changes';
// Shared roots where a change on main can break a PR that only touches other files in the same root.
export const PACKAGE_ROOTS = Object.freeze(['services/game/', 'packages/<name>/', 'apps/admin/lib/', 'apps/web/']);
const fullSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

export function parseArgs(args) {
  const usage = 'Usage: node tools/merge-pr.mjs <nr> --head <40-hex SHA> [--base <branch>] [--allow-workflow-change] [--dry-run]';
  const options = { number: null, head: null, base: MAIN_BRANCH, allowWorkflowChange: false, dryRun: false };
  let baseGiven = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--dry-run' && !options.dryRun) options.dryRun = true;
    else if (arg === '--allow-workflow-change' && !options.allowWorkflowChange) options.allowWorkflowChange = true;
    else if (arg === '--head' && options.head === null && fullSha(args[i + 1])) options.head = args[++i];
    else if (arg === '--base' && !baseGiven && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(args[i + 1] ?? '')) { options.base = args[++i]; baseGiven = true; }
    else if (/^[1-9][0-9]{0,6}$/.test(arg) && options.number === null) options.number = Number(arg);
    else throw Error(usage);
  }
  if (options.number === null || options.head === null) throw Error(usage);
  return options;
}

// Glob with * as "anything, including /", case-insensitive: the pre-push hook's own matcher.
export { matchesGlob };

export function foreignBranchPatterns({ policy, people }) {
  const patterns = new Set(BASELINE_FOREIGN_BRANCHES);
  for (const pattern of policy?.protectedBranches ?? []) if (typeof pattern === 'string' && pattern) patterns.add(pattern);
  for (const [key, person] of Object.entries(people ?? {})) {
    if (key === 'jakob' || typeof person?.branch !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(person.branch) || person.branch === policy?.branch) continue;
    patterns.add(`${person.branch}*`);
    patterns.add(`codex/${person.branch}-*`);
  }
  return [...patterns];
}

// Every rollup entry named CI (CheckRun.name or StatusContext.context) must be the CI job of the
// repository workflow and green. Another workflow's job or a commit status with the same name
// would satisfy GitHub's required check before the real CI has run, so it refuses.
export function requiredCheckState(rollup, name = REQUIRED_CHECK, workflow = CI_WORKFLOW) {
  const entries = (Array.isArray(rollup) ? rollup : []).filter(entry => (entry?.name ?? entry?.context) === name);
  if (!entries.length) return { ok: false, reason: `kontrollen ${name} saknas` };
  const impostor = entries.find(entry => entry.__typename !== 'CheckRun' || entry.workflowName !== workflow);
  if (impostor) return { ok: false, reason: `${name} kommer från ${impostor.workflowName ?? impostor.__typename ?? 'okänd källa'}, inte ${workflow}` };
  const states = entries.map(entry => entry.status === 'COMPLETED' ? String(entry.conclusion ?? '') : String(entry.status ?? ''));
  return states.every(state => state === 'SUCCESS')
    ? { ok: true, reason: `${name} SUCCESS (${workflow})` }
    : { ok: false, reason: `${name} ${[...new Set(states)].join('/') || 'okänd'}` };
}

// REST rows from pulls/<nr>/files: a rename or copy also names its old path, which counts too.
export function changedPaths(files) {
  if (!Array.isArray(files)) return null;
  const paths = [];
  for (const file of files) {
    if (typeof file?.filename !== 'string' || !file.filename) return null;
    paths.push(file.filename);
    if (['renamed', 'copied'].includes(file.status)) {
      if (typeof file.previous_filename !== 'string' || !file.previous_filename) return null;
      paths.push(file.previous_filename);
    }
  }
  return paths;
}

// Only safe fields: exit status, attention codes and the open incident count. Never excerpts.
export function packageRoot(path) {
  const value = String(path);
  const pkg = /^packages\/[^/]+\//.exec(value);
  if (pkg) return pkg[0];
  return PACKAGE_ROOTS.find(root => !root.includes('<') && value.startsWith(root)) ?? null;
}

// freshness: { base, main, behind, files } from readFreshness, or { reason } when it could not be read.
// `main` is the current tip of the PR's base branch (origin/<name>), named by `name`.
export function freshnessVerdict(freshness, paths, complete, name = MAIN_BRANCH, head = null) {
  const advice = `merga origin/${name} in i branchen och låt CI köra om`;
  if (!fullSha(freshness?.base) || !fullSha(freshness?.main)) return { ok: false, reason: `CI-basen kunde inte avgöras: ${freshness?.reason ?? 'okänd orsak'}` };
  if (freshness.base === freshness.main) return { ok: true, reason: `CI mot aktuell ${name} ${freshness.main.slice(0, 12)}` };
  if (!complete) return { ok: false, reason: 'kan inte prövas utan fullständig fillista' };
  if (!Array.isArray(freshness.files) || !Number.isSafeInteger(freshness.behind) || freshness.behind < 0) return { ok: false, reason: `ändringarna på ${name} sedan ${freshness.base.slice(0, 12)} kunde inte läsas` };
  const behind = `CI mot ${name} ${freshness.base.slice(0, 12)}, ${freshness.behind} commits bakåt`;
  const mainFiles = new Set(freshness.files);
  const overlap = [...new Set(paths)].filter(path => mainFiles.has(path));
  if (overlap.length) return { ok: false, reason: `${behind}; ${name} har sedan dess ändrat ${overlap.length} av PR:ens filer, t.ex. ${overlap[0]}; ${advice}` };
  const shared = [];
  for (const root of new Set(paths.map(packageRoot).filter(Boolean))) {
    const mainFiles = freshness.files.filter(path => packageRoot(path) === root);
    if (!mainFiles.length) continue;
    const prFiles = paths.filter(path => packageRoot(path) === root);
    const mainCode = mainFiles.find(path => !isDocumentationPath(path));
    const prCode = prFiles.find(path => !isDocumentationPath(path));
    shared.push({ root, main: mainCode ?? mainFiles[0], pr: prCode ?? prFiles[0], code: Boolean(mainCode && prCode) });
  }
  const describe = entries => entries.map(entry => `${entry.root} (${name}: ${entry.main}; PR: ${entry.pr})`).join(', ');
  const contracts = shared.filter(entry => entry.code);
  if (contracts.length) return { ok: false, reason: `${behind}; ${name} och PR:en ändrar båda i ${describe(contracts)}; ${advice}` };
  if (shared.length) {
    const proof = freshness.documentation;
    const bound = fullSha(head) && proof?.head === head && proof?.main === freshness.main;
    if (!bound || proof.ok !== true) return { ok: false, documentationRequired: !proof,
      reason: `${behind}; ${describe(shared)}; dokumentens kombination kunde inte godkännas: ${bound ? proof.reason : 'kontroll av fryst bas och head saknas'}; ${advice}` };
    return { ok: true, reason: `${behind}; oberoende dokument/kod i ${describe(shared)}; ${proof.reason}` };
  }
  return { ok: true, reason: `${behind}, ingen överlappning (${freshness.files.length} filer ändrade på ${name} sedan dess)` };
}

// Read data from an in-memory merge's ordinary Git blobs only. No checkout, index change, PR
// scripts, filters or custom merge drivers. The checker and reviewed path list are this guard's
// trusted imports, never versions loaded from the head under review. Private paths stay unread.
export function readDocumentationMerge(git, { main, head }) {
  const result = { main, head, ok: false };
  const fail = reason => ({ ...result, reason });
  if (!fullSha(main) || !fullSha(head)) return fail('bas eller head är ingen full SHA');
  const drivers = git(['config', '--get-regexp', '^merge\\..*\\.driver$']);
  if (drivers.error || drivers.status !== 1) return fail('externa merge-drivrutiner kunde inte uteslutas');
  if (git(['cat-file', '-e', `${head}^{commit}`]).status !== 0) {
    const fetch = git(['fetch', '-q', 'origin', head]);
    if (fetch.error || fetch.status !== 0) return fail('fryst head kunde inte hämtas');
  }
  const merge = git(['merge-tree', '--write-tree', '--no-messages', '-Xno-renormalize', main, head]);
  const tree = String(merge.stdout ?? '').trim();
  if (merge.error || merge.status !== 0 || !fullSha(tree)) return fail('merge-tree gav konflikt eller oläsbart träd');
  const listing = git(['ls-tree', '-r', '-z', tree]);
  if (listing.error || listing.status !== 0) return fail('merge-trädets fillista kunde inte läsas');
  const entries = String(listing.stdout ?? '').split('\0');
  if (entries.pop() !== '') return fail('merge-trädets fillista är ofullständig');
  const safe = path => !path.includes('\\') && !path.split('/').some(part => !part || part === '.' || part === '..'
    || /^(?:\.env(?:\..*)?|\.git|\.aws|\.ssh|\.codex|\.claude|node_modules|arkiv|random-stuff-jakob)$/i.test(part));
  const blobs = new Map();
  for (const entry of entries) {
    const match = /^(\d{6}) (blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(entry);
    if (!match) return fail('merge-trädets fillista är oläsbar');
    const [, mode, type, oid, path] = match;
    if (!safe(path)) continue;
    if (type === 'blob' && ['100644', '100755'].includes(mode)) blobs.set(path, oid);
    else if (isDocumentationSource(path)) return fail(`dokumentet ${path} är ingen vanlig blob`);
  }
  let unreadable;
  const read = path => {
    if (!safe(path) || !blobs.has(path)) throw Error('unsafe read');
    const blob = git(['cat-file', 'blob', blobs.get(path)]);
    if (blob.error || blob.status !== 0 || typeof blob.stdout !== 'string') { unreadable = path; throw Error('unreadable blob'); }
    return blob.stdout;
  };
  try {
    const errors = checkDocumentation({ files: [...blobs.keys()], read });
    if (errors.length) return fail(`${errors.length} dokumentfel, ${errors[0].file}:${errors[0].line}: ${errors[0].reason}`);
    return { ...result, ok: true, tree, reason: `dokumentlänkar och ankare godkända i merge-träd ${tree.slice(0, 12)}` };
  } catch {
    return fail(unreadable ? `dokumentblob kunde inte läsas: ${unreadable}` : 'dokumentkontrollen kunde inte slutföras');
  }
}

// The PR author's own bug review (AGENTS.md "Leverans och merge"): one line in the PR body that
// starts with Buggranskning:, optionally after list, quote or emphasis markdown, with content after the colon.
// HTML comments and fenced code are not read, and the unedited <placeholder> template does not count.
export const REVIEW_MISSING = "PR-beskrivningen saknar raden 'Buggranskning: <verktyg/modell>, <nivå>, <fynd>'";
// The accepted line's whole content, or null (tools/merge-train.mjs copies it into the train PR).
export function reviewContent(body) {
  let fenced = false;
  for (const raw of String(body ?? '').replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(raw)) { fenced = !fenced; continue; }
    if (fenced) continue;
    const line = raw.replace(/^\s*(?:(?:[-*+]|\d+[.)])\s+|>\s*)*/, '').trim();
    const match = /^(?:\*\*|__|\*|_)?buggranskning(?:\*\*|__|\*|_)?\s*:(.*)$/i.exec(line);
    const content = match?.[1].replace(/^(?:\*\*|__|\*|_)/, '').replace(/[\u0000-\u001f\u007f]/g, '').trim() ?? '';
    if (/[\p{L}\p{N}]/u.test(content) && !/<[^<>]+>/.test(content)) return content;
  }
  return null;
}
export function reviewVerdict(body) {
  const content = reviewContent(body);
  return content === null ? { ok: false, reason: REVIEW_MISSING }
    : { ok: true, reason: `Buggranskning: ${content.length > 100 ? `${content.slice(0, 97)}...` : content}` };
}

// The GitGuardian app's check run on a PR head. GitGuardian scans pull requests, not main.
export const GITGUARDIAN_CHECK = 'GitGuardian Security Checks';

// result: security-status.mjs --ref <head>. The report must be about exactly this head, and the
// GitGuardian app's own run on it must exist and be green; a missing, pending or failed run refuses.
export function securityVerdict(result, head, repository = null) {
  // unreadable: the command could not run or its output could not be parsed (worth one retry);
  // a readable report with attention codes refuses at once.
  if (!result || result.status !== 0) return { ok: false, unreadable: true, reason: `security-status kunde inte läsas (status ${result?.status ?? 'okänd'})` };
  let report;
  try { report = JSON.parse(result.stdout); } catch { return { ok: false, unreadable: true, reason: 'security-status gav oläsbart svar' }; }
  const attention = Array.isArray(report?.attention) ? report.attention : null;
  if (!attention || report.purpose === 'gitguardian-safe-status-unavailable') return { ok: false, reason: 'security-status otillgänglig' };
  const open = Number.isSafeInteger(report.incidentCounts?.open) ? report.incidentCounts.open : null;
  const summary = `${attention.length} anmärkningar, öppna incidenter ${open ?? 'okänt'}`;
  // An unreadable GitHub status or a failed GitGuardian check refuses; known open incidents are
  // reported, since they are repository-wide and the PR cannot change them.
  const errors = ['github_security_status_unavailable', 'gitguardian_check_requires_attention'].filter(code => attention.includes(code));
  // Only the app's run counts: a workflow job could carry the same name. Status and conclusion
  // are security-status's fixed enumerations (or null), never scanner text.
  const runs = (Array.isArray(report.checks) ? report.checks : []).filter(check => check?.app === 'gitguardian' && check.name === GITGUARDIAN_CHECK);
  // retry: the run is only missing or not finished yet, which one later read may settle.
  let retry = false;
  if (!fullSha(head) || report.commitSha !== head) errors.push(`rapporten gäller inte head ${String(head).slice(0, 12)}`);
  else if (repository !== null && report.repository !== repository) errors.push(`rapporten gäller inte repot ${repository}`);
  else if (!runs.length) { errors.push(`${GITGUARDIAN_CHECK} saknas på head`); retry = errors.length === 1; }
  else if (!runs.every(check => check.status === 'completed' && check.conclusion === 'success')) {
    errors.push(`${GITGUARDIAN_CHECK} ${[...new Set(runs.map(check => check.conclusion ?? check.status ?? 'okänd'))].join('/')}`);
    retry = errors.length === 1 && runs.some(check => check.status !== 'completed');
  }
  return errors.length ? { ok: false, retry, reason: `${errors.join(', ')} (${summary})` } : { ok: true, reason: `${GITGUARDIAN_CHECK} success på head; ${summary}` };
}

// chain: the policy's validated promotionChain ({ enabled, order }), or null when the field is absent.
export function evaluateMerge({ pr, files, head, base = MAIN_BRANCH, environments = [], chain = null, allowWorkflowChange = false,
  jakobLogin, featureBranches, foreignPatterns, security, securityRetried = false, freshness = null, isolation = null, headProtection = null,
  repository = null }) {
  const checks = [];
  const check = (name, ok, reason) => checks.push({ name, ok: Boolean(ok), reason });
  check('pr', pr?.number !== undefined, pr ? `#${pr.number}` : 'PR kunde inte läsas');
  check('state', pr?.state === 'OPEN', `state ${pr?.state ?? 'okänd'}`);
  check('draft', pr?.isDraft === false, pr?.isDraft === false ? 'inte utkast' : 'utkast eller okänt');
  // The base is main, or an environment branch the policy on origin/main names (preview, dev).
  const view = { main: MAIN_BRANCH, environments: environments ?? [], chain };
  const knownBase = base === MAIN_BRANCH || view.environments.includes(base);
  check('base', knownBase && pr?.baseRefName === base, !knownBase ? `${base} är varken ${MAIN_BRANCH} eller en miljöbranch (${view.environments.join(', ') || 'inga'})`
    : pr?.baseRefName === base ? `bas ${base}` : `bas ${pr?.baseRefName ?? 'okänd'} är inte ${base}`);
  check('source', pr?.isCrossRepository === false, pr?.isCrossRepository === false ? 'samma repo' : 'annat källrepo eller okänt');
  check('head', fullSha(head) && pr?.headRefOid === head,
    pr?.headRefOid === head ? `head ${head}` : `head ${pr?.headRefOid ?? 'okänd'} är inte ${head}`);
  const branch = String(pr?.headRefName ?? '');
  // Jakob's delivery branches only (policy featureBranches), and never someone else's on top.
  // Into an environment branch, main itself is also a valid head; an environment branch is a head only
  // where the promotion chain names it (its successor, or a lower branch for a sync).
  const foreign = foreignPatterns.find(pattern => matchesGlob(branch, pattern));
  const feature = (featureBranches ?? []).some(pattern => matchesBranchPattern(branch, pattern));
  const sources = knownBase ? environmentSources(base, view) : [];
  const chainHead = sources.includes(branch);
  const promotes = chainHead && chain?.enabled && chain.order.indexOf(branch) === chain.order.indexOf(base) - 1;
  const skipped = !chainHead && chain?.enabled && [MAIN_BRANCH, ...view.environments].includes(branch);
  check('branch', branch && (feature || chainHead) && !foreign, foreign ? `${branch} matchar ${foreign} (någon annans branch)`
    : feature ? `branch ${branch}` : promotes ? `branch ${branch} promoveras till ${base}` : chainHead ? `branch ${branch} in i miljöbranchen ${base}`
    : skipped ? `${branch} är inte ett giltigt steg i kedjan ${chain.order.join(' → ')} mot ${base} (tillåtna: ${sources.join(', ') || 'inga'})`
    : `${branch || 'okänd branch'} matchar inte ${(featureBranches ?? []).join(', ') || 'featureBranches'}`);
  const login = pr?.author?.login;
  check('author', typeof jakobLogin === 'string' && jakobLogin !== '' && login === jakobLogin,
    `författare ${login ?? 'okänd'}${login === jakobLogin ? '' : `, inte ${jakobLogin ?? 'okänd ägare'}`}`);
  const ci = requiredCheckState(pr?.statusCheckRollup);
  check('ci', ci.ok, ci.reason);
  check('mergeable', Boolean(pr) && pr.mergeable !== 'CONFLICTING', `mergeable ${pr?.mergeable ?? 'okänd'}`);
  const paths = changedPaths(files);
  const complete = paths !== null && Number.isSafeInteger(pr?.changedFiles) && files.length === pr.changedFiles;
  check('files', complete, complete ? `${files.length} filer` : `fillistan ofullständig eller oläsbar (${Array.isArray(files) ? files.length : '?'} av ${pr?.changedFiles ?? '?'})`);
  const workflow = (paths ?? []).filter(path => CI_PATHS.some(prefix => path.startsWith(prefix)));
  check('workflow', complete && (!workflow.length || allowWorkflowChange), !complete ? 'kan inte prövas utan fullständig fillista'
    : !workflow.length ? 'ingen CI-ändring'
    : allowWorkflowChange ? `${workflow.length} CI-filer, tillåtet med --allow-workflow-change` : `${workflow.length} CI-filer, t.ex. ${workflow[0]}; kräver --allow-workflow-change`);
  const fresh = freshnessVerdict(freshness, paths ?? [], complete, knownBase ? base : MAIN_BRANCH, head);
  check('fresh', fresh.ok, fresh.reason);
  // Every head but a chain head must be proven free of the isolated environment branches' own
  // history (readIsolation); a chain head is that environment, so its history is the point.
  if (knownBase && !chainHead && isolationEnvironments(base, view).length) check('isolation', isolation?.ok === true, isolation?.reason ?? 'miljöbranchernas historik kunde inte prövas');
  // A chain head is a long-lived branch: GitHub deletes a merged PR head unless a rule forbids
  // deletion, so the merge waits for that rule (readHeadProtection) rather than lose the branch.
  if (chainHead) check('protected', headProtection?.ok === true, headProtection?.reason ?? `skyddet för ${branch} kunde inte läsas`);
  const review = reviewVerdict(pr?.body);
  check('review', review.ok, review.reason);
  const sec = securityVerdict(security, head, repository);
  check('security', sec.ok, securityRetried ? `${sec.reason} (efter ett omförsök)` : sec.reason);
  return { ok: checks.every(entry => entry.ok), checks };
}

export const SECURITY_RETRY_MS = 10000;
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// One retry after ~10 s when security-status could not run or be parsed, or when GitGuardian's run on
// the head is missing or still running; never on attention codes or a finished non-green run.
export function readSecurity(security, { head, sleep = sleepSync, log = () => {} } = {}) {
  const first = security(head);
  const verdict = securityVerdict(first, head);
  if (verdict.ok || !(verdict.unreadable || verdict.retry)) return { result: first, retried: false };
  log(`omförsök security: ${verdict.reason}; nytt försök om ${SECURITY_RETRY_MS / 1000} s`);
  sleep(SECURITY_RETRY_MS);
  return { result: security(head), retried: true };
}

function runner(command) {
  return (args, options = {}) => spawnSync(command, args, { cwd: repositoryRoot, encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true, ...options });
}

// owner/name as the trusted policy names it; anything else refuses before a gh call.
export const repositoryName = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]+$/.test(value)
  && !value.split('/').some(part => /^\.+$/.test(part));

// One JSON object per line from gh api --paginate --jq.
export function readPrFiles(gh, number, repo) {
  if (!repositoryName(repo)) return null;
  const result = gh(['api', `repos/${repo}/pulls/${number}/files?per_page=100`, '--paginate', '--jq', '.[] | {filename, status, previous_filename}']);
  if (result.error || result.status !== 0) return null;
  try { return result.stdout.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)); } catch { return null; }
}

// The base SHA that the green CI run tested against: each CI check names its run, the log of the run's
// changes job names the merge commit it fetched (+<sha>:refs/remotes/pull/<nr>/merge), and that
// commit's parents are [tested base, head]. The run's pull_requests[].base.sha is not used: it is the
// PR's live base, not the one the run tested, and a re-run tests the original merge commit again.
// One head can carry several CI runs (a PR against main and one against preview, or a push run on
// main or preview with no PR merge at all), so every run is tried and the one whose log names this
// PR's merge ref wins; without one, CI is missing for this PR's base.
export function readCiBase(gh, { number, head, rollup, base = MAIN_BRANCH, repo }) {
  if (!repositoryName(repo)) return { reason: 'repot saknas i policyn' };
  const runIds = [...new Set((Array.isArray(rollup) ? rollup : [])
    .filter(entry => entry?.name === REQUIRED_CHECK && entry.__typename === 'CheckRun' && entry.workflowName === CI_WORKFLOW)
    .map(entry => /\/actions\/runs\/(\d+)\/job\//.exec(String(entry.detailsUrl ?? ''))?.[1] ?? 'okänd'))];
  if (!runIds.length || runIds.includes('okänd')) return { reason: `CI-körningen kunde inte identifieras (${runIds.length} körningar)` };
  const skipped = [];
  for (const runId of runIds) {
    const candidate = readCiRunMerge(gh, { number, head, runId, repo });
    if (candidate.merge) {
      const commit = gh(['api', `repos/${repo}/commits/${candidate.merge}`, '--jq', '[.parents[].sha]']);
      let parents = null;
      if (!commit.error && commit.status === 0) { try { parents = JSON.parse(commit.stdout); } catch { parents = null; } }
      if (!Array.isArray(parents) || parents.length !== 2 || !fullSha(parents[0]) || parents[1] !== head) {
        return { reason: `merge-commiten ${candidate.merge.slice(0, 12)} har inte föräldrarna [${base}, ${String(head).slice(0, 12)}]` };
      }
      return { base: parents[0], merge: candidate.merge, runId };
    }
    skipped.push(`körning ${runId}: ${candidate.reason}`);
  }
  return { reason: `CI saknas för bas ${base}: ingen av ${runIds.length} CI-körningar på head ${String(head).slice(0, 12)} testade PR #${number} (${skipped.join('; ')})` };
}

// The merge commit a CI run tested for this PR, from the log of its changes job on this head.
function readCiRunMerge(gh, { number, head, runId, repo }) {
  const jobs = gh(['api', `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`, '--paginate', '--jq', '.jobs[] | {id, name, head_sha, workflow_name}']);
  if (jobs.error || jobs.status !== 0) return { reason: 'jobben kunde inte läsas' };
  let named;
  try { named = jobs.stdout.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)).filter(job => job?.name === CI_BASE_JOB); }
  catch { return { reason: 'jobben gav oläsbart svar' }; }
  if (named.length !== 1 || named[0].head_sha !== head || named[0].workflow_name !== CI_WORKFLOW) {
    return { reason: `jobben ${CI_BASE_JOB} på head ${String(head).slice(0, 12)} finns inte entydigt` };
  }
  const log = gh(['api', '--allow-escape-sequences', `repos/${repo}/actions/jobs/${named[0].id}/logs`]);
  if (log.error || log.status !== 0) return { reason: `loggen för ${CI_BASE_JOB} kunde inte läsas` };
  const merges = new Set([...String(log.stdout).matchAll(/\+([0-9a-f]{40}):refs\/remotes\/pull\/(\d+)\/merge\b/g)]
    .filter(match => Number(match[2]) === number).map(match => match[1]));
  if (merges.size !== 1) return { reason: merges.size ? `loggen nämner ${merges.size} merge-commits för PR #${number}` : `loggen nämner ingen merge-commit för PR #${number}` };
  const [merge] = merges;
  return { merge };
}

// What the base branch changed since the tested base, from freshly fetched origin/<base> (main by default).
export function readFreshness(gh, git, { number, head, rollup, base: name = MAIN_BRANCH, repo }) {
  const ci = readCiBase(gh, { number, head, rollup, base: name, repo });
  if (!ci.base) return ci;
  const ref = `origin/${name}`;
  const rev = git(['rev-parse', ref]);
  const main = !rev.error && rev.status === 0 ? String(rev.stdout).trim() : null;
  if (!fullSha(main)) return { reason: `${ref} kunde inte läsas` };
  if (ci.base === main) return { base: ci.base, main, behind: 0, files: [] };
  if (git(['merge-base', '--is-ancestor', ci.base, main]).status !== 0) return { reason: `CI-basen ${ci.base.slice(0, 12)} ingår inte i ${ref}` };
  // -z: raw path bytes, never core.quotepath's quoted "caf\303\251" form that matches no PR path.
  const diff = git(['diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', ci.base, main]);
  const count = git(['rev-list', '--count', `${ci.base}..${main}`]);
  if (diff.error || diff.status !== 0 || count.error || count.status !== 0) return { reason: `git diff mot CI-basen ${ci.base.slice(0, 12)} misslyckades` };
  const output = String(diff.stdout), commits = String(count.stdout).trim();
  if ((output && !output.endsWith('\0')) || !/^\d+$/.test(commits)) return { reason: 'ändringarna sedan CI-basen är ofullständiga eller oläsbara' };
  return { base: ci.base, main, behind: Number(commits), files: output.split('\0').filter(Boolean) };
}

// Isolation of main from the environment branches: an environment branch is never merged into main,
// also not indirectly. A PR head against main is refused when it contains a commit that exists on
// origin/<environment> but not on origin/main and that lies off the head's own first-parent line:
// that is what `git merge origin/preview` in the branch, or a branch cut from a preview that holds
// merged PRs, looks like. A branch fast-forwarded to preview and continued passes, since the shared
// commits are its own first-parent line, and a merge of origin/main into it is excluded by ^origin/main.
// A feature integration can itself have side parents. After promotion to preview those are shared
// too, so the graph alone cannot establish the direction. Only live, contiguous GitHub activity
// can discharge that conflict; equality of the two tips, a local reflog or a caller flag cannot.
// The environment branches are fetched with explicit refspecs, and the head when it is not local.
export function readIsolation(git, { head, environments, base = MAIN_BRANCH, promotion = null }) {
  const wanted = Array.isArray(environments) ? environments : [];
  if (!wanted.length) return { ok: true, reason: 'inga miljöbrancher i policyn' };
  if (!fullSha(head)) return { ok: false, reason: 'head är ingen full SHA' };
  // An environment branch the policy names before it exists on GitHub (dev) has no history to keep
  // out; a listing failure is not the same thing and fails closed. A branch created between this
  // listing and the fetch starts from main (the hook allows nothing else) and has no history of its own yet.
  const listed = git(['ls-remote', '--heads', 'origin', ...wanted.map(name => `refs/heads/${name}`)]);
  if (listed.error || listed.status !== 0) return { ok: false, reason: `origin/${wanted.join(', origin/')} kunde inte listas` };
  const present = new Set(String(listed.stdout ?? '').split(/\r?\n/).map(row => row.trim().split(/\s+/)[1] ?? '').filter(ref => ref.startsWith('refs/heads/')).map(ref => ref.slice('refs/heads/'.length)));
  const names = wanted.filter(name => present.has(name));
  const absent = wanted.filter(name => !present.has(name));
  const missing = absent.length ? `; origin/${absent.join(', origin/')} finns inte ännu` : '';
  if (!names.length) return { ok: true, reason: `miljöbrancherna ${wanted.join(', ')} finns inte på origin` };
  const fetched = git(['fetch', '-q', 'origin', ...names.map(name => `+refs/heads/${name}:refs/remotes/origin/${name}`)]);
  if (fetched.error || fetched.status !== 0) return { ok: false, reason: `origin/${names.join(', origin/')} kunde inte hämtas` };
  if (git(['cat-file', '-e', `${head}^{commit}`]).status !== 0) {
    const pulled = git(['fetch', '-q', 'origin', head]);
    if (pulled.error || pulled.status !== 0 || git(['cat-file', '-e', `${head}^{commit}`]).status !== 0) return { ok: false, reason: `head ${head.slice(0, 12)} finns inte lokalt och kunde inte hämtas` };
  }
  const list = args => {
    const result = git(['rev-list', ...args]);
    return result.error || result.status !== 0 ? null : String(result.stdout).split(/\s+/).filter(Boolean);
  };
  const own = list([head, `^origin/${base}`]);
  const line = list(['--first-parent', head, `^origin/${base}`]);
  if (!own || !line) return { ok: false, reason: `historiken för head ${head.slice(0, 12)} mot origin/${base} kunde inte läsas` };
  const inHead = new Set(own), onLine = new Set(line), promotions = [];
  for (const name of names) {
    const ref = `origin/${name}`;
    const only = list([ref, `^origin/${base}`]);
    if (!only) return { ok: false, reason: `${ref} kunde inte jämföras med origin/${base}` };
    const shared = only.filter(sha => inHead.has(sha));
    const foreign = shared.find(sha => !onLine.has(sha));
    if (foreign) {
      const proof = promotion && readPromotion(git, { ...promotion, head, environment: name, base });
      if (proof?.ok) { promotions.push(proof.reason); continue; }
      return { ok: false, reason: `head innehåller ${shared.length} commits från ${ref} som inte ligger på branchens egen linje, t.ex. ${foreign.slice(0, 12)}; origin/${name} mergas aldrig in i en branch mot ${base}, öppna i stället en PR mot ${name} och låt ${name} promoveras${proof ? `; promotion inte styrkt: ${proof.reason}` : ''}` };
    }
  }
  return { ok: true, reason: `head delar ingen historik med origin/${names.join(', origin/')} utöver sin egen${promotions.length ? `; ${promotions.join('; ')}` : ''}${missing}` };
}

// Deliberately bounded to the latest 100 activities in a week. Pagination/truncation is never
// interpreted as an empty history: both chains must reach their witnesses inside this window.
// Do not filter activity_type: doing so could hide a force push, deletion or branch recreation.
export function readPromotion(git, { gh, repo, head, branch, actor, environment, base = MAIN_BRANCH, expectedMain, now = Date.now() }) {
  const fail = reason => ({ ok: false, reason });
  if (typeof gh !== 'function' || !repositoryName(repo) || !branch || branch === environment || !actor) return fail('featureidentitet saknas');
  const sha = ref => {
    const result = git(['rev-parse', ref]);
    const value = String(result.stdout ?? '').trim();
    return !result.error && result.status === 0 && fullSha(value) ? value : null;
  };
  const main = expectedMain ?? sha(`origin/${base}`), tip = sha(`origin/${environment}`);
  if (!fullSha(main) || !tip) return fail('frysta referenser kunde inte läsas');
  const lineResult = git(['rev-list', '--first-parent', head, `^${main}`]);
  if (lineResult.error || lineResult.status !== 0) return fail('featurelinjen kunde inte läsas');
  const line = new Set(String(lineResult.stdout).split(/\s+/).filter(Boolean));
  const ancestry = new Map();
  const ancestor = (before, after) => {
    const key = `${before}:${after}`;
    if (!ancestry.has(key)) {
      const result = git(['merge-base', '--is-ancestor', before, after]);
      ancestry.set(key, !result.error && result.status === 0);
    }
    return ancestry.get(key);
  };
  const read = ref => {
    const result = gh(['api', `repos/${repo}/activity?ref=${encodeURIComponent(ref)}&direction=desc&time_period=week&per_page=100`]);
    if (result.error || result.status !== 0) return null;
    try { const rows = JSON.parse(result.stdout); return Array.isArray(rows) && rows.length <= 100 ? rows : null; }
    catch { return null; }
  };
  const featureRef = `refs/heads/${branch}`, environmentRef = `refs/heads/${environment}`;
  const promoted = read(environmentRef), source = read(featureRef);
  if (!promoted?.length || !source?.length) return fail('GitHub-aktiviteten är ofullständig');
  const valid = (row, ref, expected, latest) => {
    const time = Date.parse(row?.timestamp);
    return Number.isSafeInteger(row?.id) && row.id > 0 && row.ref === ref && row.actor?.login === actor
      && row.after === expected && fullSha(row.before) && fullSha(row.after)
      && Number.isFinite(time) && time <= latest && time <= now && time >= now - 7 * 86400000;
  };
  const sourceExisted = (commit, beforeTime) => {
    let current = head, latest = now;
    for (const row of source) {
      if (!valid(row, featureRef, current, latest)) return false;
      const creation = row.activity_type === 'branch_creation' && row.before === '0'.repeat(40);
      if (!creation && (row.activity_type !== 'push' || row.before === row.after || !ancestor(row.before, row.after))) return false;
      if (row.after === commit && Date.parse(row.timestamp) < beforeTime) return true;
      if (creation) return false;
      current = row.before;
      latest = Date.parse(row.timestamp);
    }
    return false;
  };
  let current = tip, latest = now, count = 0;
  for (const row of promoted) {
    if (ancestor(current, main)) break;
    if (!line.has(current) || !valid(row, environmentRef, current, latest)
      || row.activity_type !== 'push' || row.before === row.after || !ancestor(row.before, row.after)
      || !sourceExisted(current, Date.parse(row.timestamp))) return fail(`sammanhängande feature→${environment}-historik saknas`);
    current = row.before;
    latest = Date.parse(row.timestamp);
    count++;
  }
  if (!count || !ancestor(current, main)) return fail('main-ankaret saknas i aktivitetsfönstret');
  // Close the graph/API race with the actual remote refs, not mutable local tracking refs.
  const refs = new Map([[environmentRef, tip], [featureRef, head], [`refs/heads/${base}`, main]]);
  if (refs.size !== 3) return fail('referenserna är inte åtskilda');
  const fresh = git(['ls-remote', '--heads', 'origin', ...refs.keys()]);
  if (fresh.error || fresh.status !== 0) return fail('färska fjärrreferenser kunde inte läsas');
  const rows = String(fresh.stdout).trim().split(/\r?\n/).filter(Boolean).map(row => row.split(/\s+/));
  if (rows.length !== refs.size || new Set(rows.map(row => row[1])).size !== refs.size
    || rows.some(row => row.length !== 2 || refs.get(row[1]) !== row[0])) return fail('fjärrreferenser ändrades under kontrollen');
  return { ok: true, reason: `${count} feature→${environment}-promotioner styrkta av GitHub till main-ankare` };
}

// The rules GitHub enforces on a branch (rulesets and classic protection combined). A chain head
// (dev, preview, main) may be merged only while a `deletion` rule covers it: the repository deletes
// merged PR heads automatically, and an environment branch must survive its own promotion.
// The repository is policy.repository on origin/main; without a valid one no gh call is made.
export function readHeadProtection(gh, branch, repo) {
  if (!repositoryName(repo)) return { ok: false, reason: 'repot saknas i policyn' };
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(String(branch ?? ''))) return { ok: false, reason: 'headbranchens namn är ogiltigt' };
  const result = gh(['api', `repos/${repo}/rules/branches/${encodeURIComponent(branch)}`]);
  if (result.error || result.status !== 0) return { ok: false, reason: `reglerna för ${branch} kunde inte läsas` };
  let rules;
  try { rules = JSON.parse(result.stdout); } catch { return { ok: false, reason: `reglerna för ${branch} gav oläsbart svar` }; }
  if (!Array.isArray(rules)) return { ok: false, reason: `reglerna för ${branch} gav oläsbart svar` };
  return rules.some(rule => rule?.type === 'deletion')
    ? { ok: true, reason: `${branch} skyddas mot radering` }
    : { ok: false, reason: `${branch} saknar en deletion-regel: GitHub raderar en mergad PR-head, så ett ruleset måste skydda miljöbranchen först` };
}

export function readTrustedJson(git, path) {
  const result = git(['show', `origin/main:${path}`]);
  if (result.error || result.status !== 0) throw Error(`Kan inte läsa ${path} från origin/main; kör git fetch origin main`);
  return JSON.parse(result.stdout);
}

// Runs clean-worktrees for the merged PR and logs what happened to each of its worktrees and branches.
export function cleanMergedWork({ clean, number, branch, log }) {
  let plan;
  try { plan = JSON.parse(clean(['--apply', '--json', '--merged-pr', String(number), '--merged-branch', branch]).stdout); }
  catch { plan = null; }
  if (!Array.isArray(plan?.worktrees)) { log('städning: kunde inte köras; kör node tools/clean-worktrees.mjs'); return; }
  const worktrees = plan.worktrees.filter(worktree => worktree.explicit);
  if (!worktrees.length) log(`städning: PR #${number} har ingen worktree här`);
  for (const worktree of worktrees) log(`städning: ${worktree.display}: ${worktree.result ?? `behålls, ${worktree.reason}`}`);
  for (const local of (plan.branches ?? []).filter(row => row.result)) log(`städning: branch ${local.name}: ${local.result}`);
}

// security(head): GitGuardian runs on PR heads, so the report is read for the exact head under review.
export function main({ args = process.argv.slice(2), gh = runner('gh'), git = runner('git'),
  security = head => runner(process.execPath)(['tools/security-status.mjs', '--ref', head], { timeout: 180000 }), sleep = sleepSync,
  clean = cleanArgs => runner(process.execPath)(['tools/clean-worktrees.mjs', ...cleanArgs], { timeout: 180000 }),
  log = console.log } = {}) {
  let options;
  try { options = parseArgs(args); } catch (error) { log(error.message); return 2; }
  // Owner and policy always come from main; another base branch is fetched too, with an explicit
  // refspec so origin/<base> is updated even in a clone whose fetch mapping covers only main.
  const refs = options.base === MAIN_BRANCH ? [MAIN_BRANCH] : [MAIN_BRANCH, `+refs/heads/${options.base}:refs/remotes/origin/${options.base}`];
  const names = options.base === MAIN_BRANCH ? [MAIN_BRANCH] : [MAIN_BRANCH, options.base];
  const fetched = git(['fetch', '-q', 'origin', ...refs]);
  if (fetched.error || fetched.status !== 0) throw Error(`git fetch origin ${names.join(' ')} misslyckades; ingen merge utan färsk ${names.join(' och ')}`);
  const people = readTrustedJson(git, 'inbox/people.json');
  const policy = readTrustedJson(git, 'tools/repository-policy.json');
  const repo = policy?.repository;
  if (!repositoryName(repo) || policy.branch !== MAIN_BRANCH) throw Error(`tools/repository-policy.json på origin/main saknar repository eller har inte branch ${MAIN_BRANCH}`);
  const branches = chainView(policy);
  const environments = branches.environments;
  const jakobLogin = people?.jakob?.github;
  const view = gh(['pr', 'view', String(options.number), '-R', repo, '--json', PR_FIELDS]);
  let pr = null;
  if (!view.error && view.status === 0) { try { pr = JSON.parse(view.stdout); } catch { pr = null; } }
  const files = pr ? readPrFiles(gh, options.number, repo) : null;
  const freshness = pr ? readFreshness(gh, git, { number: options.number, head: options.head, rollup: pr.statusCheckRollup, base: options.base, repo }) : null;
  const paths = changedPaths(files);
  const complete = paths !== null && Number.isSafeInteger(pr?.changedFiles) && files.length === pr.changedFiles;
  if (freshnessVerdict(freshness, paths ?? [], complete, options.base, options.head).documentationRequired) {
    freshness.documentation = readDocumentationMerge(git, { main: freshness.main, head: options.head });
  }
  const sec = pr ? readSecurity(security, { head: options.head, sleep, log }) : { result: null, retried: false };
  // Every head but a chain head is isolated from the environment branches below the base; a chain
  // head (promotion or sync) must instead be protected against GitHub's automatic deletion.
  const isolate = isolationEnvironments(options.base, branches);
  const chainHead = environmentSources(options.base, branches).includes(pr?.headRefName);
  const isolation = pr && isolate.length && !chainHead ? readIsolation(git, { head: options.head, environments: isolate, base: options.base,
    promotion: { gh, repo, branch: pr.headRefName, actor: jakobLogin, expectedMain: freshness?.main } }) : null;
  const headProtection = pr && chainHead ? readHeadProtection(gh, pr.headRefName, repo) : null;
  const verdict = evaluateMerge({ pr, files, head: options.head, base: options.base, environments, chain: branches.chain,
    allowWorkflowChange: options.allowWorkflowChange, jakobLogin, featureBranches: featurePatterns(policy),
    foreignPatterns: foreignBranchPatterns({ policy, people }), security: sec.result, securityRetried: sec.retried, freshness, isolation, headProtection,
    repository: repo });
  for (const entry of verdict.checks) log(`${entry.ok ? 'ok ' : 'nej'} ${entry.name}: ${entry.reason}`);
  if (!verdict.ok) { log(`nekad: PR #${options.number} mergas inte`); return 1; }
  if (options.dryRun) { log(`dry-run: PR #${options.number} skulle mergas på ${options.head}`); return 0; }
  const merge = gh(['pr', 'merge', String(options.number), '-R', repo, '--merge', '--match-head-commit', options.head]);
  if (merge.error || merge.status !== 0) { log(`nej merge: gh pr merge misslyckades (status ${merge.status ?? 'okänd'})`); return 1; }
  log(`mergad: PR #${options.number} på ${options.head}`);
  if (options.base === MAIN_BRANCH) cleanMergedWork({ clean, number: options.number, branch: pr.headRefName, log });
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
