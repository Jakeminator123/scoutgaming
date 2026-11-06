#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

// git in a fixed folder (the hook: the checkout being pushed). Never throws; status null = could not start.
export function gitRunner(cwd) {
  return (args, { input } = {}) => {
    const result = spawnSync('git', args, { cwd, input, encoding: 'utf8', maxBuffer: 256 << 20, windowsHide: true, timeout: 120_000 });
    return { status: result.error ? null : result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  };
}

const ancestorIn = git => (before, after) => git(['merge-base', '--is-ancestor', before, after]).status === 0;

// The local remote-tracking ref. The pre-push CLI refreshes it first when the push deletes a branch
// (refreshForDeletion); stale is still sound, since main is never rewritten.
const trackingTip = git => branch => {
  const result = git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`]);
  const value = result.status === 0 ? result.stdout.trim() : '';
  return /^[a-f0-9]{40,64}$/.test(value) ? value : null;
};

const knownAncestor = ancestorIn(gitRunner());
const originMain = trackingTip(gitRunner());

// Masks all URL userinfo: user:password@, token@ and user@ alike.
export function redactSecrets(text) {
  return String(text ?? '')
    .replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/)[^/\s@]+@/g, '$1[redacted]@');
}

export function repositoryFromRemote(url) {
  if (typeof url !== 'string' || url.length === 0 || url.length > 2000 || /[\s\\]/.test(url)) return null;
  let path = '';
  const scp = /^git@([^:]+):(.+)$/.exec(url);
  if (scp) {
    if (scp[1].toLowerCase() !== 'github.com') return null;
    path = scp[2];
  } else {
    let parsed;
    try { parsed = new URL(url); } catch { return null; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'ssh:') return null;
    if (parsed.hostname.toLowerCase() !== 'github.com') return null;
    // Credential URLs are refused: a token in the remote must never reach a log.
    if (parsed.protocol === 'https:' && (parsed.username || parsed.password)) return null;
    if (parsed.protocol === 'ssh:' && (parsed.password || (parsed.username && parsed.username !== 'git'))) return null;
    path = parsed.pathname.replace(/^\//, '');
  }
  path = path.replace(/\.git$/, '').replace(/\/$/, '');
  const parts = path.split('/');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return `${parts[0]}/${parts[1]}`;
}

// The part of a branch name that a policy wildcard or a plain environment name may consist of:
// git's ref rules (no empty or slash-edged segments, no "..", "@{", ".lock" or trailing dot) on a
// plain character set. `plain` additionally forbids slashes and the pseudo-ref HEAD.
export function isValidRefPart(part, { plain = false } = {}) {
  if (typeof part !== 'string' || !part) return false;
  if (part.startsWith('/') || part.endsWith('/') || part.includes('//') || part.includes('..') || part.includes('@{') || part.endsWith('.lock') || part.endsWith('.')) return false;
  if (plain) return part !== 'HEAD' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part);
  return /^[A-Za-z0-9._/-]+$/.test(part);
}

export function matchesBranchPattern(name, pattern) {
  if (typeof name !== 'string' || typeof pattern !== 'string') return false;
  const parts = pattern.split('*');
  if (parts.length !== 2 || !parts[0].endsWith('/')) return false;
  const [prefix, suffix] = parts;
  if (!name.startsWith(prefix) || !name.endsWith(suffix)) return false;
  return isValidRefPart(name.slice(prefix.length, name.length - suffix.length));
}

export function featurePatterns(policy) {
  const patterns = policy?.featureBranches;
  const invalid = !Array.isArray(patterns) || patterns.length === 0 || patterns.some(pattern => {
    const parts = typeof pattern === 'string' ? pattern.split('*') : [];
    return parts.length !== 2 || !parts[0].endsWith('/');
  });
  if (invalid) throw new Error('repository policy featureBranches must list patterns such as jakob/*.');
  return patterns;
}

export function isAllowedHead(name, policy) {
  return name === policy.branch || featurePatterns(policy).some(pattern => matchesBranchPattern(name, pattern));
}

// Long-lived environment branches (preview): plain names that may be fast-forwarded like main but
// never deleted, and that are not delivery branches, so merge-pr.mjs never takes them as a PR head.
// A name that is main, matches a feature pattern or a protected (someone else's) branch is refused.
export function environmentBranches(policy) {
  const names = policy?.environmentBranches ?? [];
  const invalid = !Array.isArray(names) || names.some(name => !isValidRefPart(name, { plain: true })
    || isProtectedBranch(name, policy) || featurePatterns(policy).some(pattern => matchesBranchPattern(name, pattern)));
  if (invalid) throw new Error('repository policy environmentBranches must list plain branch names such as preview, distinct from main, the feature patterns and protectedBranches.');
  return names;
}

export function isEnvironmentBranch(name, policy) {
  return environmentBranches(policy).includes(name);
}

// The promotion chain (dev → preview → main): `order` lists environment branches from lowest to
// highest and ends with main. While `enabled` is false (or the field is absent) the old rules hold:
// environment branches are fast-forwarded or take PRs, main is a valid head into them, and they are
// never heads into main. Once enabled, each environment branch is updated only through pull requests
// (the hook refuses direct updates except creating the branch), its chain predecessor is a valid head
// into it (promotion), every chain successor is too (syncing main downwards), and merge-pr.mjs no
// longer isolates main from the predecessor's history.
export function promotionChain(policy) {
  const chain = policy?.promotionChain;
  if (chain === undefined || chain === null) return { enabled: false, order: [] };
  const environments = environmentBranches(policy);
  const order = chain?.order;
  const valid = typeof chain === 'object' && !Array.isArray(chain) && typeof chain.enabled === 'boolean'
    && Array.isArray(order) && order.length >= 2 && new Set(order).size === order.length
    && order.at(-1) === policy.branch && order.slice(0, -1).every(name => environments.includes(name));
  if (!valid) throw new Error('repository policy promotionChain must be { enabled: boolean, order: [<environment branches>..., main] } with unique names ending in the main branch.');
  return { enabled: chain.enabled, order: [...order] };
}

// The validated branch view the chain rules work on: { main, environments, chain }.
export function chainView(policy) {
  return { main: policy.branch, environments: environmentBranches(policy), chain: promotionChain(policy) };
}

// main and environment branches that may be the head of a pull request into `base`
// (feature branches are always allowed and are judged separately).
export function environmentSources(base, { main, environments = [], chain = null }) {
  const index = chain?.enabled ? chain.order.indexOf(base) : -1;
  if (index >= 0) return [...(index > 0 ? [chain.order[index - 1]] : []), ...chain.order.slice(index + 1)];
  return base !== main && environments.includes(base) ? [main] : [];
}

// Environment branches whose exclusive history must not reach `base` through a feature head: into
// main every environment branch; into a chain member every lower member and every environment
// branch outside the chain. Off, only main is isolated (today's rule).
export function isolationEnvironments(base, { main, environments = [], chain = null }) {
  if (base === main) return [...environments];
  const index = chain?.enabled ? chain.order.indexOf(base) : -1;
  if (index < 0) return [];
  return environments.filter(name => name !== base && (!chain.order.includes(name) || chain.order.indexOf(name) < index));
}

// Long-lived and other owners' branches; `*` matches any characters, so `kevin*` covers kevin, kevin-x and kevin/x.
export function isProtectedBranch(name, policy) {
  const patterns = policy?.protectedBranches;
  if (!Array.isArray(patterns) || patterns.some(pattern => typeof pattern !== 'string' || !pattern)) {
    throw new Error('repository policy protectedBranches must list branch names or patterns.');
  }
  return name === policy.branch || isForeignBranch(name, policy);
}

// Glob with * as "anything, including /"; case-insensitive like the people it protects. The one
// matcher behind the pre-push hook, merge-pr.mjs and the required Foreign branch guard.
export function matchesGlob(name, pattern) {
  const source = String(pattern).split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${source}$`, 'i').test(String(name));
}

// Someone else's branch per protectedBranches (never main). The hook judges the remote ref, so this
// also refuses a local checkout of kevin* (in any letter case) as the source of any push: Kevin's
// work is never pushed under Jakob's names or to the environment branch from his branches.
export function isForeignBranch(name, policy) {
  const patterns = policy?.protectedBranches;
  if (!Array.isArray(patterns) || patterns.some(pattern => typeof pattern !== 'string' || !pattern)) {
    throw new Error('repository policy protectedBranches must list branch names or patterns.');
  }
  return patterns.some(pattern => matchesGlob(name, pattern));
}

function refusal(policy) {
  const patterns = featurePatterns(policy).join(', ');
  const environments = environmentBranches(policy);
  const targets = environments.length ? `${policy.branch}, environment branches (${environments.join(', ')})` : policy.branch;
  return `Only updates to ${targets} or feature branches (${patterns}) are allowed; deletion only of merged feature branches; no tags or other refs.`;
}

const zero = sha => /^0+$/.test(sha);
const short = sha => String(sha).slice(0, 10);
const firstLine = result => (result.stderr || result.stdout || '').trim().split(/\r?\n/)[0] || `status ${result.status}`;

// ---- Deletion evidence: can anything be lost? ----------------------------------------------------
//
// A feature branch may be deleted only when every change on it survives elsewhere:
//   1. its head is in origin/main (merged), or
//   2. every non-merge commit not in origin/main has exactly the same patch, whitespace included
//      (patch-id --verbatim), as a commit that main gained since the branch forked, and every merge on
//      it is the automatic merge of its two parents (nothing resolved by hand), or
//   3. GitHub has a MERGED or CLOSED pull request from this branch whose head is exactly this commit,
//      and refs/pull/<n>/head on GitHub still points there (GitHub keeps it after the branch is gone).
// Paths 2 and 3 also need gh to confirm that no open PR has the branch as head: deleting it would close it.
// Anything unreadable (missing objects, gh absent or failing, network errors) counts as not proven.

export const PATCH_CANDIDATE_LIMIT = 5000;
const PR_LIST_LIMIT = 100;

const lines = text => String(text).split(/\r?\n/).filter(Boolean);

// patch-id per non-merge commit of a range. Binary diffs are compared in full (--binary --full-index).
// --verbatim keeps whitespace (an indentation change is a change); a Git without it fails the call,
// which refuses the path.
function patchIds(git, range) {
  const log = git(['log', '--no-merges', '-p', '--binary', '--full-index', '--no-color', '--no-ext-diff', '--no-textconv',
    '--no-renames', '--format=commit %H', ...range, '--']);
  if (log.status !== 0) return null;
  const ids = git(['patch-id', '--verbatim'], { input: log.stdout });
  if (ids.status !== 0) return null;
  return new Map(lines(ids.stdout).map(line => line.split(' ')).map(([patch, commit]) => [commit, patch]));
}

// Commits on tip that are not in main, and the ones whose change main does not have.
export function contentOutsideMain(git, tip, mainTip) {
  const own = git(['log', '--format=%H%x09%P%x09%s', tip, '--not', mainTip, '--']);
  if (own.status !== 0) return { error: `commitsen kunde inte läsas (${firstLine(own)})`, unique: [] };
  const commits = lines(own.stdout).map(line => {
    const [sha, parents, ...subject] = line.split('\t');
    return { sha, parents: parents ? parents.split(' ') : [], subject: subject.join('\t') };
  });
  if (!commits.length) return { error: null, unique: [], commits: 0 };
  // Fork point: where the first-parent history of tip enters main. Main's patches since then are candidates,
  // including any that a later merge of main brought into the branch (git cherry would miss those).
  const firstParents = git(['rev-list', '--first-parent', tip, '--not', mainTip, '--']);
  const last = lines(firstParents.stdout).at(-1);
  const fork = last ? git(['rev-parse', '--verify', '--quiet', `${last}^1`]) : null;
  const since = fork?.status === 0 ? ['--not', fork.stdout.trim()] : [];
  const count = git(['rev-list', '--count', '--no-merges', mainTip, ...since, '--']);
  if (count.status !== 0) return { error: `origin/main kunde inte läsas (${firstLine(count)})`, unique: [] };
  if (Number(count.stdout.trim()) > PATCH_CANDIDATE_LIMIT) {
    return { error: `för många main-commits sedan förgreningen att jämföra (över ${PATCH_CANDIDATE_LIMIT})`, unique: commits };
  }
  const mainPatches = patchIds(git, [mainTip, ...since]);
  const ownPatches = patchIds(git, [tip, '--not', mainTip]);
  if (!mainPatches || !ownPatches) return { error: 'patch-id kunde inte beräknas', unique: commits };
  const inMain = new Set(mainPatches.values());
  const unique = [];
  for (const commit of commits) {
    if (commit.parents.length > 2) { unique.push({ ...commit, kind: 'oktopusmerge' }); continue; }
    if (commit.parents.length === 2) {
      // A merge adds nothing when its tree is exactly what an automatic merge of its parents gives.
      const merged = git(['merge-tree', '--write-tree', '--no-messages', commit.parents[0], commit.parents[1]]);
      const tree = git(['rev-parse', '--verify', '--quiet', `${commit.sha}^{tree}`]);
      if (merged.status !== 0 || tree.status !== 0 || lines(merged.stdout)[0] !== tree.stdout.trim()) unique.push({ ...commit, kind: 'merge med egen lösning' });
      continue;
    }
    const patch = ownPatches.get(commit.sha);
    if (patch) { if (!inMain.has(patch)) unique.push({ ...commit, kind: 'commit' }); continue; }
    // No patch-id: an empty commit (tree equal to its parent) carries no change; anything else is kept.
    const empty = commit.parents.length === 1 && git(['diff-tree', '--quiet', '--no-renames', commit.parents[0], commit.sha]).status === 0;
    if (!empty) unique.push({ ...commit, kind: 'commit' });
  }
  return { error: null, unique, commits: commits.length };
}

// prs: [{ number, state, headRefOid, isCrossRepository }] from gh, or null when gh could not answer.
// The reason a deletion may not go ahead whatever the content shows, or null: gh did not answer, the
// list may be cut off, or a PR from this repository is open (a row that is not clearly a fork's counts).
export function pullRequestBlock(prs) {
  if (!Array.isArray(prs)) return 'PR-status kunde inte läsas (gh saknas, är inte inloggad eller svarade med fel)';
  if (prs.length >= PR_LIST_LIMIT) return `minst ${PR_LIST_LIMIT} PR:er från branchen; en öppen kan saknas i listan`;
  const index = prs.findIndex(pr => !pr || typeof pr !== 'object' || (pr.state !== 'MERGED' && pr.state !== 'CLOSED' && pr.isCrossRepository !== true));
  return index < 0 ? null : `öppen PR #${prs[index]?.number ?? '?'}: radering skulle stänga den`;
}

export function pullRequestEvidence(tip, prs, pullHead) {
  const block = pullRequestBlock(prs);
  if (block) return { safe: false, reason: block };
  const own = prs.filter(pr => !pr.isCrossRepository && Number.isSafeInteger(pr.number));
  const matching = own.filter(pr => ['MERGED', 'CLOSED'].includes(pr.state) && pr.headRefOid === tip).sort((a, b) => b.number - a.number);
  if (!matching.length) return { safe: false, reason: own.length ? `ingen mergad eller stängd PR har ${short(tip)} som head` : 'ingen PR från branchen' };
  for (const pr of matching) {
    if (pullHead(pr.number) === tip) {
      return { safe: true, reason: `PR #${pr.number} ${pr.state === 'MERGED' ? 'mergad' : 'stängd'} med exakt denna head; GitHub behåller den under refs/pull/${pr.number}/head` };
    }
  }
  return { safe: false, reason: `refs/pull/${matching[0].number}/head kunde inte bekräftas på GitHub` };
}

// The verdict for one branch whose head is not in main. git, prsFor and pullHead are injectable.
export function deletionEvidence(name, tip, mainTip, { git, prsFor, pullHead }) {
  if (git(['cat-file', '-e', `${tip}^{commit}`]).status !== 0) {
    return { safe: false, unique: [], reason: `${short(tip)} finns inte lokalt och kunde inte hämtas` };
  }
  const content = contentOutsideMain(git, tip, mainTip);
  // Neither path deletes the head of an open PR, and without an answer from gh none is ruled out.
  const prs = prsFor(name);
  const block = pullRequestBlock(prs);
  if (block) return { safe: false, unique: content.unique, reason: [content.error, block].filter(Boolean).join('; ') };
  if (!content.error && content.unique.length === 0) {
    return { safe: true, unique: [], reason: 'varje ändring finns redan i origin/main (samma patch) och mergarna tillför inget eget' };
  }
  const pr = pullRequestEvidence(tip, prs, pullHead);
  if (pr.safe) return { safe: true, unique: content.unique, reason: pr.reason };
  return { safe: false, unique: content.unique, reason: [content.error, pr.reason].filter(Boolean).join('; ') };
}

function ghPullRequests(repository) {
  return name => {
    const result = spawnSync('gh', ['pr', 'list', '-R', repository, '--head', name, '--state', 'all', '--limit', String(PR_LIST_LIMIT),
      '--json', 'number,state,headRefOid,isCrossRepository'], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
    if (result.error || result.status !== 0) return null;
    try { const rows = JSON.parse(result.stdout); return Array.isArray(rows) ? rows : null; } catch { return null; }
  };
}

function remotePullHead(git, remote) {
  return number => {
    const result = git(['ls-remote', '--exit-code', remote, `refs/pull/${number}/head`]);
    const [sha, ref] = result.status === 0 ? lines(result.stdout)[0]?.split(/\s+/) ?? [] : [];
    return ref === `refs/pull/${number}/head` && /^[a-f0-9]{40,64}$/.test(sha) ? sha : null;
  };
}

// Recovery folder per machine: <parent of the main checkout>/scoutgaming-recovery (START-HERE, Lokala mappar).
function recoveryFolder(git) {
  const common = git(['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const root = common.status === 0 ? dirname(common.stdout.trim()) : null;
  return root ? join(dirname(root), 'scoutgaming-recovery').split('\\').join('/') : '../scoutgaming-recovery';
}

export function deletionRefusal(refused, approved, { policy, recovery, date, notes = [] }) {
  const out = [`Radering nekad för ${refused.length} av ${refused.length + approved.length} brancher; inget raderades.`];
  for (const note of notes) out.push(`  Obs: ${note}`);
  for (const { name, tip, verdict } of refused) {
    const count = verdict.unique.length;
    out.push(`  ${name} (${short(tip)}): ${count ? `${count} ${count === 1 ? 'ändring' : 'ändringar'} finns inte i origin/${policy.branch}` : 'inte bevisat säker'}; ${verdict.reason}.`);
    for (const commit of verdict.unique.slice(0, 20)) out.push(`    + ${short(commit.sha)} ${commit.subject}${commit.kind === 'commit' ? '' : ` (${commit.kind})`}`);
    if (count > 20) out.push(`    … och ${count - 20} till`);
    const file = `${recovery}/${date}/${name.replace(/[^\w.-]+/g, '-')}.bundle`;
    out.push(`    Spara först: git update-ref refs/sparad/${name} ${tip} && git bundle create "${file}" refs/sparad/${name} ^origin/${policy.branch}`);
    out.push(`    Återställ senare: git fetch "${file}" refs/sparad/${name}:refs/heads/${name}`);
  }
  if (approved.length) {
    out.push(`  Säkra i samma push (raderas inte förrän hela pushen godkänns): ${approved.map(item => item.name).join(', ')}.`);
    out.push(`  Radera bara dem: git push origin --delete ${approved.map(item => item.name).join(' ')}`);
  }
  out.push('Hooken raderar aldrig arbete som bara finns på branchen. Ägaren (Jakob) kan radera den i GitHub efter att ha sparat den.');
  return out.join('\n');
}

// Main (and with the chain on, its environment branches) before any proof: refused without changes.
function deletionGuards(name, remoteSha, policy) {
  if (name === policy.branch) throw new Error(`Branch deletion is not allowed for ${policy.branch}.`);
  if (isEnvironmentBranch(name, policy)) throw new Error(`Branch deletion is not allowed for environment branch ${name}.`);
  if (isProtectedBranch(name, policy)) throw new Error(`Branch deletion is not allowed for protected branch ${name}.`);
  if (!isAllowedHead(name, policy)) throw new Error(refusal(policy));
  if (zero(remoteSha)) throw new Error(`Branch deletion refused: ${name} does not exist on the remote.`);
}

// Returns { safe, reason, unique } for a deletion that passed the guards.
function judgeDeletion(name, remoteSha, policy, isAncestor, mainSha, evidence) {
  const main = mainSha(policy.branch);
  if (!main) return { safe: false, unique: [], reason: `refs/remotes/origin/${policy.branch} saknas och kunde inte hämtas` };
  if (isAncestor(remoteSha, main)) return { safe: true, unique: [], reason: `ingår i origin/${policy.branch}` };
  // With the promotion chain on, a feature branch merged into an environment branch (dev, preview)
  // is held there until promotion; its local tracking ref must be fetched to count.
  const chain = promotionChain(policy);
  const held = chain.enabled && chain.order.slice(0, -1).find(environment => {
    const tip = mainSha(environment);
    return tip && isAncestor(remoteSha, tip);
  });
  if (held) return { safe: true, unique: [], reason: `ingår i origin/${held}` };
  return evidence(name, remoteSha, main);
}

const noEvidence = () => ({ safe: false, unique: [], reason: 'inget underlag utöver origin/main' });
const localDate = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// context: { recovery, date, notes } for the refusal text (runPrePush fills it in).
export function validatePush(url, updates, policy, isAncestor = knownAncestor, mainSha = originMain, evidence = noEvidence, context = {}) {
  const repo = repositoryFromRemote(url);
  if (!repo || repo.toLowerCase() !== String(policy.repository || '').toLowerCase()) {
    throw new Error('Push only to the approved GitHub repository (policy.repository).');
  }
  featurePatterns(policy);
  environmentBranches(policy);
  isProtectedBranch('', policy);
  const chain = promotionChain(policy);
  const approved = [], refused = [];
  for (const line of String(updates || '').trim().split(/\r?\n/).filter(Boolean)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length !== 4) throw new Error(refusal(policy));
    const [localRef, sha, remoteRef, remoteSha] = parts;
    if (!/^[a-f0-9]{40,64}$/.test(sha || '') || !/^[a-f0-9]{40,64}$/.test(remoteSha || '')) throw new Error(refusal(policy));
    if (remoteRef.startsWith('refs/tags/')) throw new Error('Tag updates are not allowed.');
    const name = remoteRef.startsWith('refs/heads/') ? remoteRef.slice('refs/heads/'.length) : '';
    if (zero(sha)) {
      if (!name) throw new Error(refusal(policy));
      deletionGuards(name, remoteSha, policy);
      const verdict = judgeDeletion(name, remoteSha, policy, isAncestor, mainSha, evidence);
      (verdict.safe ? approved : refused).push({ name, tip: remoteSha, verdict });
      continue;
    }
    if (!name || !(isAllowedHead(name, policy) || isEnvironmentBranch(name, policy))) throw new Error(refusal(policy));
    const localName = localRef.startsWith('refs/heads/') ? localRef.slice('refs/heads/'.length) : '';
    if (localName && isForeignBranch(localName, policy)) {
      throw new Error(`Pushing from protected branch ${localName} is not allowed: other people's branches are never pushed under another name or to an environment branch.`);
    }
    // Promotion chain on: an existing environment branch moves only through pull requests, and a
    // new one starts from main (a feature tip would seed it with unreviewed history).
    if (chain.enabled && chain.order.includes(name) && name !== policy.branch) {
      if (!zero(remoteSha)) throw new Error(`Promotion chain is on: ${name} is updated only through pull requests (gh pr create --base ${name}), never by direct push.`);
      if (localName !== policy.branch) throw new Error(`Promotion chain is on: ${name} is created from a local ${policy.branch} checkout only, not from ${localName || 'a detached HEAD'}.`);
    }
    if (!zero(remoteSha) && !isAncestor(remoteSha, sha)) {
      throw new Error('Push would rewrite history, or the remote commit is not known locally. Fetch and inspect divergence; no force push.');
    }
  }
  if (refused.length) {
    throw Object.assign(new Error(deletionRefusal(refused, approved, { policy, recovery: context.recovery ?? '../scoutgaming-recovery',
      date: context.date ?? localDate(), notes: context.notes ?? [] })), { refused, approved });
  }
  return { deletions: approved.map(({ name, verdict }) => ({ name, reason: verdict.reason })) };
}

// Branch names the batch deletes (zero local sha, refs/heads/...); anything malformed is left to validatePush.
export function deletedBranches(updates) {
  return lines(updates).map(line => line.trim().split(/\s+/))
    .filter(parts => parts.length === 4 && zero(parts[1]) && parts[2].startsWith('refs/heads/') && isValidRefPart(parts[2].slice(11)))
    .map(parts => parts[2].slice(11));
}

// Before judging a deletion the hook fetches main (and, with the promotion chain on, its environment
// branches) into their tracking refs and the deleted branches' own commits (no ref). A failed fetch is
// reported; the judgment then uses what is local, which can only refuse more (main is never rewritten).
export function refreshForDeletion(git, remote, tracked, names) {
  if (!names.length || typeof remote !== 'string' || !remote || remote.startsWith('-')) return [];
  const base = ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--no-recurse-submodules', remote];
  const trackedSpecs = tracked.map(branch => `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
  if (git([...base, ...trackedSpecs, ...names.map(name => `refs/heads/${name}`)]).status === 0) return [];
  const notes = [];
  trackedSpecs.forEach((spec, index) => {
    const result = git([...base, spec]);
    if (result.status !== 0) notes.push(`origin/${tracked[index]} kunde inte hämtas (${firstLine(result)}); bedömningen använder den lokala kopian`);
  });
  for (const name of names) git([...base, `refs/heads/${name}`]);
  return notes;
}

// The pre-push entry: remote name and URL as Git passes them, the update lines on stdin.
export function runPrePush({ remote, url, updates, policy, cwd, prsFor = ghPullRequests(policy.repository), today = new Date() }) {
  const git = gitRunner(cwd);
  const names = deletedBranches(updates);
  const repo = repositoryFromRemote(url);
  const approvedRepo = repo && repo.toLowerCase() === String(policy.repository || '').toLowerCase();
  const chain = approvedRepo ? promotionChain(policy) : { enabled: false, order: [] };
  const notes = approvedRepo ? refreshForDeletion(git, remote, [policy.branch, ...(chain.enabled ? chain.order.slice(0, -1) : [])], names) : [];
  const evidence = (name, tip, mainTip) => deletionEvidence(name, tip, mainTip, { git, prsFor, pullHead: remotePullHead(git, remote) });
  const context = { recovery: names.length ? recoveryFolder(git) : undefined, date: localDate(today), notes };
  return { ...validatePush(url, updates, policy, ancestorIn(git), trackingTip(git), evidence, context), notes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const policy = JSON.parse(readFileSync(new URL('./repository-policy.json', import.meta.url), 'utf8'));
    const result = runPrePush({ remote: process.argv[2], url: process.argv[3], updates: readFileSync(0, 'utf8'), policy, cwd: process.cwd() });
    for (const note of result.notes) console.error(`Obs: ${note}`);
    for (const { name, reason } of result.deletions) console.log(`Radering godkänd: ${name} (${reason}).`);
  } catch (error) {
    console.error(redactSecrets(error.message));
    process.exitCode = 1;
  }
}
