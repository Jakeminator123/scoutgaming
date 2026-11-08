import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDocumentationPath } from './documentation-paths.mjs';

// Only prose with no runtime role takes the short PR path. Unknown paths,
// runtime prompts, machine registries and workflow changes run the full suite.

// The regression legs of .github/workflows/croupier.yml. The workflow reads its
// matrix from the classifier output, so the leg table lives here, next to the
// scope table that selects legs; test/delivery/ci-changes.mjs proves the legs partition
// the suites of .githooks/pre-commit-full (engine and container run separately).
// Each leg installs the toolchain once: shared setup (ffmpeg, npm) costs
// about as much as a small suite. Group by measured cost without freezing the count.
// Admin's own tests (apps/admin; the suite keeps its code name studio) outgrew one group's limit, so full CI
// runs their two halves (studio-a, studio-b) as parallel legs; the hook's suite studio runs both in turn.
export const REGRESSION_LEGS = Object.freeze([
  { leg: 'studio-a', suites: 'studio-a' },
  { leg: 'studio-b', suites: 'studio-b' },
  { leg: 'database-admin-contracts', suites: 'database admin contracts', postgres: true, policy: true },
  { leg: 'access-presentation', suites: 'access presentation', build: true },
  { leg: 'speech-gameplay', suites: 'speech gameplay', speech_node: true },
].map(Object.freeze));
// Full CI leaves Admin's long fixture tests on their own two legs.
// Narrow scopes retain their original suites (studio: both halves) and two-worker setup; moving
// database acceptance into those scopes would add unrelated work.
const UI_REGRESSION_LEGS = Object.freeze([
  Object.freeze({ leg: 'studio-admin-contracts', suites: 'studio admin contracts', policy: true }),
  REGRESSION_LEGS.find(({ leg }) => leg === 'access-presentation'),
]);

// Real-browser acceptance (Chrome) shares one step list across mutually exclusive
// required/advisory jobs outside the leg matrix. Only the required job is in CI.needs:
//   required  complete runs (nightly schedule, manual, push preview), Admin stylesheet
//             PRs and ready full-scope PRs that change browser client code (browserAcceptanceRequired)
//   advisory  other ready full-scope PRs: it runs and reports, but CI does not wait on its result
//   none      drafts, documentation, openclaw-deploy and push main: it does not run
export const BROWSER_MODES = Object.freeze(['required', 'advisory', 'none']);

// Scope matrix (which regression legs a classified diff runs). Unknown or
// shared paths (packages/*, test/fixtures/*, .githooks, tools, ops) are 'full'.
//   documentation    reviewed prose only                      no legs; documentation job
//   openclaw-deploy  only services/openclaw/lab/deploy/**     studio-admin-contracts, access-presentation (+ gateway container)
//   admin-styles     edits to the three existing Admin CSS files: the same two legs + required browser
//   full             everything else                          every leg (+ browser)
//   integration      push to main (after a PR's own full CI)  no legs; documentation job, readiness,
//                                                             gateway container when its inputs changed
// openclaw-deploy is safe because the Gateway image copies only deploy/ files,
// and deploy/ is imported only by the access suite (deploy/*.test.mjs,
// test/delivery/backup-render-state.mjs, the lab check) and the presentation suite
// (test/presentation/runtime/engine-signals.mjs reads the runtime bundle), both in
// access-presentation, and scanned by the contracts suite (no-sqlite, orphan tests). lab/src/ is copied into Postgres fixtures,
// so it stays 'full'. The complete regression on main runs nightly (schedule).
export const SCOPE_LEGS = Object.freeze({
  documentation: Object.freeze([]),
  integration: Object.freeze([]),
  'openclaw-deploy': Object.freeze(UI_REGRESSION_LEGS.map(({ leg }) => leg)),
  'admin-styles': Object.freeze(UI_REGRESSION_LEGS.map(({ leg }) => leg)),
  full: Object.freeze(REGRESSION_LEGS.map(({ leg }) => leg)),
});

export function parseDiff(raw) {
  if (raw === '') return [];
  if (!raw.endsWith('\0')) throw Error('Incomplete CI diff');
  const fields = raw.slice(0, -1).split('\0');
  if (fields.length % 2) throw Error('Malformed CI diff');
  const changes = [];
  for (let index = 0; index < fields.length; index += 2) {
    const match = /^:(\d{6}) (\d{6}) [a-f0-9]{40} [a-f0-9]{40} ([A-Z])$/.exec(fields[index]);
    if (!match || !fields[index + 1]) throw Error('Unexpected CI diff record');
    changes.push({ before: match[1], after: match[2], status: match[3], path: fields[index + 1] });
  }
  return changes;
}

// Plain file edits (no symlinks, modes or type changes) with a safe repository path.
function ordinaryChange({ before, after, status, path }) {
  return /^[AMD]$/.test(status) && [before, after].every(mode => ['000000', '100644'].includes(mode))
    && typeof path === 'string' && path !== '' && !path.includes('\\') && !path.split('/').some(part => ['', '.', '..'].includes(part));
}

export function documentationOnly(changes) {
  return changes.length > 0 && changes.every(change => ordinaryChange(change) && isDocumentationPath(change.path));
}

export function openClawDeployOnly(changes) {
  return changes.length > 0 && changes.every(change => ordinaryChange(change) && change.path.startsWith('services/openclaw/lab/deploy/'));
}

// These inputs compile into the tool surface's stylesheet in Admin's Next build (tools/admin-tool-css.cjs). Keep the
// Studio/Admin/contracts suites, the real build + artifact validation, access
// and presentation suites, and required Chrome (including the compiled dealer
// layout). They are not inputs to the database/engine or speech/gameplay suites.
// Only edits to existing regular files qualify: additions, removals, renames,
// new stylesheets, shared tokens, scripts and mixed diffs retain full coverage.
const ADMIN_STYLES = new Set(['base.css', 'globals.css', 'admin.css'].map(name => `apps/admin/components/admin/tool-css/${name}`));
export function adminStylesOnly(changes) {
  return changes.length > 0 && changes.every(({ path, before, after, status }) =>
    status === 'M' && before === '100644' && after === '100644' && ADMIN_STYLES.has(path));
}

export function scopeOf(changes) {
  return documentationOnly(changes) ? 'documentation' : openClawDeployOnly(changes) ? 'openclaw-deploy'
    : adminStylesOnly(changes) ? 'admin-styles' : 'full';
}

export function regressionLegs(scope) {
  if (scope === 'documentation' || scope === 'integration') return [];
  if (scope === 'openclaw-deploy' || scope === 'admin-styles') return [...UI_REGRESSION_LEGS];
  return [...REGRESSION_LEGS];
}

function migrationSensitivePath(path) {
  // A client directory can also contain dependencies, schemas or build/config
  // inputs. Serialized metadata is not proof of a presentation-only change.
  return /\.(?:json5?|ya?ml|toml|ini|sql|ddl|prisma|lockb?)$/.test(path)
    || /(?:^|\/)(?:migrations?|schemas?|configs?|configuration)(?:\/|$)/.test(path)
    || /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.npmrc|\.yarnrc|(?:[^/]+[.-])?(?:config|configuration|schema|build|setup)\.[cm]?[jt]s)$/.test(path);
}

export function migrationReadinessRequired(changes) {
  if (!changes.length) return true;
  if (documentationOnly(changes)) return false;
  // Only clearly client-side edits and test-only edits avoid a live ledger read.
  // Server code, migrations, dependencies, workflow and unknown paths stay strict.
  return !changes.every(({path, before, after, status}) =>
    /^[AMD]$/.test(status) && [before, after].every(mode => ['000000', '100644'].includes(mode)) &&
    !path.includes('\\') && !path.split('/').some(part => ['', '.', '..'].includes(part)) &&
    (/^(?:test\/|apps\/admin\/test\/)/.test(path)
      || documentationOnly([{path, before, after, status}])
      || !migrationSensitivePath(path)
        && (/^(?:apps\/admin\/components\/|apps\/web\/components\/|apps\/admin\/client\/)/.test(path)
          || /\.(?:css|scss|png|jpg|jpeg|svg|webp)$/.test(path)))
  );
}

export function movingWorkerRequired(changes) {
  // Include deletions (the diff uses --no-renames) and the worker's own workflow.
  // Edits to croupier.yml or this classifier no longer rebuild the image: Actions
  // validates the workflow_call hand-off when it parses the workflow (unknown inputs,
  // secrets or bad YAML fail before any job starts); a wrong value mapping only
  // surfaces on the next worker build. Uncertain input stays strict.
  return !changes.length || changes.some(({path}) =>
    !path || path.includes('\\') || path.split('/').some(part => ['', '.', '..'].includes(part))
    || path.startsWith('services/moving-gpu-worker/')
    || path === '.github/workflows/moving-gpu-build.yml');
}

// Browser client code: the game's static client, the Admin SPA and Admin's shared components,
// plus Admin's manifest and lockfile (apps/admin), which hold the Admin/lobby client's dependencies.
// A ready full-scope or Admin stylesheet PR that changes any of these requires Chrome;
// any other ready full-scope PR keeps it advisory. Deletions count (--no-renames), and
// uncertain input stays strict.
export const BROWSER_CLIENT_PREFIXES = Object.freeze(['services/game/public/', 'apps/admin/client/', 'apps/admin/components/']);
export const BROWSER_CLIENT_FILES = Object.freeze(['apps/admin/package.json', 'apps/admin/package-lock.json']);

export function browserAcceptanceRequired(changes) {
  return !changes.length || changes.some(({path}) =>
    !path || path.includes('\\') || path.split('/').some(part => ['', '.', '..'].includes(part))
    || BROWSER_CLIENT_PREFIXES.some(prefix => path.startsWith(prefix)) || BROWSER_CLIENT_FILES.includes(path));
}

export function gatewayContainerRequired(changes) {
  // The pinned Gateway image is built from services/openclaw/lab with only deploy/
  // inputs (Dockerfile.gateway COPY lines). Its own test, the lab root files, the
  // hook registry and the workflow that runs it also count; uncertain input stays strict.
  return !changes.length || changes.some(({path}) =>
    !path || path.includes('\\') || path.split('/').some(part => ['', '.', '..'].includes(part))
    || path.startsWith('services/openclaw/lab/deploy/')
    || /^services\/openclaw\/lab\/[^/]+$/.test(path)
    || path.startsWith('.github/') || path.startsWith('.githooks/')
    || path === 'tools/regression-group.mjs');
}

const LONG_LIVED_REFS = ['refs/heads/main', 'refs/heads/preview'];
const MAIN_REF = 'refs/heads/main';
// The complete product: nightly schedule, manual runs, push preview and every uncertain input.
const COMPLETE = Object.freeze({scope: 'full', migration: true, moving: true, gateway: true, draft: false, browser: 'required'});

function readEvent(env) {
  try { return JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')); } catch { return null; }
}

// A draft PR runs only the classifier and the targeted job (precommit-checks on
// the merge diff); the gate is then named "CI (utkast)" so the required check
// CI stays missing until the PR is ready. Anything unreadable counts as ready.
export function draftPullRequest({ env = process.env } = {}) {
  if (env.GITHUB_EVENT_NAME !== 'pull_request' || !env.GITHUB_EVENT_PATH) return false;
  return readEvent(env)?.pull_request?.draft === true;
}

// The complete, verified push range of a main/preview push, or null when it cannot be proven.
// The changes job checks out two commits; its repository size step runs first and completes the
// commit/tree history (check-repo-limits.mjs --ci, blob:none), so a multi-commit push is provable.
function pushRange(env, git) {
  if (!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '') || !env.GITHUB_EVENT_PATH) return null;
  try {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    if (!/^[a-f0-9]{40}$/.test(event?.before || '') || event.before === env.GITHUB_SHA
      || event.after !== env.GITHUB_SHA || git(['rev-parse','HEAD']).trim() !== env.GITHUB_SHA) return null;
    git(['merge-base','--is-ancestor',event.before,'HEAD']);
    return parseDiff(git(['diff','--raw','--no-abbrev','--no-renames','--no-ext-diff','--no-textconv','-z',event.before,'HEAD','--']));
  } catch {
    // Missing history, malformed events and uncertain diffs prove nothing.
    return null;
  }
}

export function ciSelection({ env = process.env, cwd = process.cwd() } = {}) {
  const complete = {...COMPLETE};
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore','pipe','pipe'] });
  if (env.GITHUB_EVENT_NAME === 'push' && LONG_LIVED_REFS.includes(env.GITHUB_REF)) {
    const changes = pushRange(env, git);
    // Push main: every change arrived through a PR whose own ready CI ran the regression
    // on its merge commit, so main runs integration checks only (documentation contracts,
    // live migration readiness, and the Gateway image when its inputs changed or the range
    // is uncertain). The complete regression on main runs nightly (schedule) and on manual runs.
    if (env.GITHUB_REF === MAIN_REF) {
      return {scope: 'integration', migration: true, moving: false, gateway: changes ? gatewayContainerRequired(changes) : true,
        draft: false, browser: 'none'};
    }
    // Preview: the complete product. Rebuilding an unchanged isolated worker image adds
    // no new acceptance, so only a complete, verified push range may skip that build; a
    // verified range with an empty diff changed no worker input either.
    return changes ? {...complete, moving: changes.length > 0 && movingWorkerRequired(changes)} : complete;
  }
  // Schedule (nightly on main), manual runs and unknown events verify the complete product.
  if (env.GITHUB_EVENT_NAME !== 'pull_request') return complete;
  if (!/^refs\/pull\/\d+\/merge$/.test(env.GITHUB_REF || '') || !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA || '')) return complete;
  const parents = git(['rev-list', '--parents', '-n', '1', 'HEAD']).trim().split(' ');
  if (parents.length !== 3 || parents[0] !== env.GITHUB_SHA) return complete;
  // Checkout's PR merge commit includes current main. Comparing its first
  // parent avoids misclassifying an old branch or looking only at its last push.
  const changes = parseDiff(git(['diff', '--raw', '--no-abbrev', '--no-renames', '--no-ext-diff', '--no-textconv', '-z', 'HEAD^1', 'HEAD', '--']));
  const scope = scopeOf(changes), draft = draftPullRequest({ env });
  return {scope, migration: migrationReadinessRequired(changes), moving: movingWorkerRequired(changes),
    gateway: gatewayContainerRequired(changes), draft,
    browser: draft || !['full', 'admin-styles'].includes(scope) ? 'none' : browserAcceptanceRequired(changes) ? 'required' : 'advisory'};
}

export function ciScope(options) {
  return ciSelection(options).scope;
}

// GITHUB_OUTPUT lines for the workflow: scope, booleans, the browser mode, the leg
// list and the dealer-regression matrix (fromJSON in the workflow).
export function ciOutputs(selection) {
  const legs = regressionLegs(selection.scope);
  return {
    scope: selection.scope, migration: String(selection.migration), moving: String(selection.moving),
    gateway: String(selection.gateway), draft: String(selection.draft), browser: String(selection.browser),
    legs: JSON.stringify(legs.map(({ leg }) => leg)), matrix: JSON.stringify({ include: legs }),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const selection = ciSelection();
  const outputs = ciOutputs(selection);
  const {scope, migration, moving, gateway, draft, browser} = outputs;
  console.log(`CI scope: ${scope}; draft: ${draft}; regression legs: ${outputs.legs}; browser: ${browser}; production migration readiness: ${migration}; Moving image check: ${moving}; Gateway container: ${gateway}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([key, value]) => `${key}=${value}\n`).join(''));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### Verification scope: ${scope}${draft === 'true' ? ' (draft: targeted checks only, no CI check until ready for review)' : ''}\n\n${scope === 'documentation'
      ? 'Prose-only PR: environment registry, delivery policy and documentation checks. No runtime acceptance is claimed.'
      : scope === 'integration'
        ? `Push to main: documentation contracts, live migration readiness and the Gateway container (${gateway}). The PR's own CI ran the regression on its merge commit; the complete regression on main runs nightly and on manual runs.`
      : draft === 'true'
        ? 'Draft PR: precommit-checks on the merge diff only. The full regression runs when the PR is marked ready for review.'
        : `Regression legs: ${JSON.parse(outputs.legs).join(', ')}${scope === 'full' ? ' (full product checks, Studio build and isolated SQL/HTTPS acceptance)' : ''}. Browser (Chrome): ${browser}. Gateway container: ${gateway}. Live migration readiness: ${migration === 'true' ? 'required' : 'not needed for client/test-only edits'}.`}\n`);
}
