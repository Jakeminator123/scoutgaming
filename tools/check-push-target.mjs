#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

function knownAncestor(before, after) {
  return spawnSync('git', ['merge-base', '--is-ancestor', before, after], { encoding: 'utf8' }).status === 0;
}

// Reads the local remote-tracking ref only; the check never fetches. A deletion
// therefore presumes a fresh `git fetch origin main` (GitHub deletes merged heads
// itself, so this path is for cleaning up older merged branches by hand).
function originMain(branch) {
  const result = spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}^{commit}`], { encoding: 'utf8' });
  const value = result.status === 0 ? result.stdout.trim() : '';
  return /^[a-f0-9]{40,64}$/.test(value) ? value : null;
}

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

function validateDeletion(name, remoteSha, policy, isAncestor, mainSha) {
  if (name === policy.branch) throw new Error(`Branch deletion is not allowed for ${policy.branch}.`);
  if (isEnvironmentBranch(name, policy)) throw new Error(`Branch deletion is not allowed for environment branch ${name}.`);
  if (isProtectedBranch(name, policy)) throw new Error(`Branch deletion is not allowed for protected branch ${name}.`);
  if (!isAllowedHead(name, policy)) throw new Error(refusal(policy));
  if (zero(remoteSha)) throw new Error(`Branch deletion refused: ${name} does not exist on the remote.`);
  const main = mainSha(policy.branch);
  if (!main) throw new Error(`Branch deletion refused: refs/remotes/origin/${policy.branch} is missing. Run git fetch origin ${policy.branch} first.`);
  if (isAncestor(remoteSha, main)) return;
  // With the promotion chain on, a feature branch merged into an environment branch (dev, preview)
  // is held there until promotion; its local tracking ref must be fetched to count.
  const chain = promotionChain(policy);
  const merged = chain.enabled && chain.order.slice(0, -1).some(environment => {
    const tip = mainSha(environment);
    return tip && isAncestor(remoteSha, tip);
  });
  if (!merged) {
    const targets = chain.enabled ? `${policy.branch} or ${chain.order.slice(0, -1).join(', ')}` : policy.branch;
    const fetch = chain.enabled ? [policy.branch, ...chain.order.slice(0, -1)].join(' ') : policy.branch;
    throw new Error(`Branch deletion refused: ${name} is not merged into ${targets} (origin/${policy.branch}). Run git fetch origin ${fetch}; unmerged branches are never deleted.`);
  }
}

export function validatePush(url, updates, policy, isAncestor = knownAncestor, mainSha = originMain) {
  const repo = repositoryFromRemote(url);
  if (!repo || repo.toLowerCase() !== String(policy.repository || '').toLowerCase()) {
    throw new Error('Push only to the approved GitHub repository (policy.repository).');
  }
  featurePatterns(policy);
  environmentBranches(policy);
  isProtectedBranch('', policy);
  const chain = promotionChain(policy);
  for (const line of String(updates || '').trim().split(/\r?\n/).filter(Boolean)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length !== 4) throw new Error(refusal(policy));
    const [localRef, sha, remoteRef, remoteSha] = parts;
    if (!/^[a-f0-9]{40,64}$/.test(sha || '') || !/^[a-f0-9]{40,64}$/.test(remoteSha || '')) throw new Error(refusal(policy));
    if (remoteRef.startsWith('refs/tags/')) throw new Error('Tag updates are not allowed.');
    const name = remoteRef.startsWith('refs/heads/') ? remoteRef.slice('refs/heads/'.length) : '';
    if (zero(sha)) {
      if (!name) throw new Error(refusal(policy));
      validateDeletion(name, remoteSha, policy, isAncestor, mainSha);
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
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const policy = JSON.parse(readFileSync(new URL('./repository-policy.json', import.meta.url), 'utf8'));
    const updates = readFileSync(0, 'utf8');
    validatePush(process.argv[3], updates, policy);
  } catch (error) {
    console.error(redactSecrets(error.message));
    process.exitCode = 1;
  }
}
