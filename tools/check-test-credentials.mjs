import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// A narrow regression guard for incident 38176586, not a substitute for
// GitGuardian. Only source locations are returned, never matched credentials.
export function findNeonCredentialLiterals(source) {
  const pattern = /\bpostgres(?:ql)?:\/\/[^\s/'"`@:]+:[^\s/'"`@]+@[a-z0-9.-]+\.neon\.tech(?=[:/?#\s'"`]|$)/gi;
  return [...source.matchAll(pattern)].map(match => ({
    line: source.slice(0, match.index).split('\n').length,
    code: 'static_neon_test_credentials',
  }));
}

// Every tracked test source in the repository: *.test.* / *.spec.* files and anything under a
// test, tests, fixtures or __fixtures__ directory (test/, apps/*/test, ops/cloud/test, services/*/test ...).
export function isTestSource(path) {
  const parts = path.split('/'), name = parts.at(-1);
  return /\.(?:[cm]?js|tsx?|json)$/.test(name) && (/\.(?:test|spec)\.[^.]+$/.test(name)
    || parts.slice(0, -1).some(part => ['test', 'tests', 'fixtures', '__fixtures__'].includes(part)));
}

export function trackedTestSources(root) {
  return execFileSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0').filter(Boolean).filter(isTestSource);
}

export function checkTestCredentials(root, files = trackedTestSources(root)) {
  const findings = [];
  for (const file of files) {
    let source;
    // A tracked file deleted in the working tree has no content to scan.
    try { source = readFileSync(join(root, file), 'utf8'); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    for (const finding of findNeonCredentialLiterals(source)) findings.push({ file, ...finding });
  }
  return findings;
}
