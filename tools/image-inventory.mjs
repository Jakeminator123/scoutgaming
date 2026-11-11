#!/usr/bin/env node
// Bokföringen av våra GPU-images i GHCR (docs/operations/IMAGES.md). Datafilen docs/operations/images.json har en
// post per version; tabellen i IMAGES.md genereras ur den.
//   node tools/image-inventory.mjs [--check]        utan nät: koden, användarna och tabellen mot datafilen
//   node tools/image-inventory.mjs --live [--write] läser GHCR och RunPod, visar skillnaden (--write skriver in den)
//   node tools/image-inventory.mjs --write          utan nät: kodens användare och tabellen
//   node tools/image-inventory.mjs --delete <version-id|digest>… [--apply]   torrkörning är förval
// Token och nycklar skrivs aldrig ut.
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const LEDGER = 'docs/operations/images.json';
export const PAGE = 'docs/operations/IMAGES.md';
export const IMAGE = 'ghcr.io/jakeminator123/moving-gpu-worker';
export const VERSIONS_API = 'users/Jakeminator123/packages/container/moving-gpu-worker/versions';
const MANIFESTS = 'https://ghcr.io/v2/jakeminator123/moving-gpu-worker/manifests/';
const RUNPOD_API = 'https://api.runpod.io/v2';
export const START = '<!-- image-inventory:start (genereras ur images.json av node tools/image-inventory.mjs --write; ändra inte för hand) -->';
export const END = '<!-- image-inventory:end -->';
export const FIX = 'Rätta: node tools/image-inventory.mjs --live --write (läser GHCR och RunPod och skriver images.json och tabellen i IMAGES.md), committa sedan båda filerna.';
export const SCOPE_COMMAND = 'gh auth refresh -h github.com -s delete:packages';
export const STATUSES = Object.freeze(['i bruk', 'oanvänd', 'raderad']);
// Jakobs konto bär produktionen, Kevins de äldre endpointsen (docs/operations/IMAGES.md, Används av).
export const RUNPOD_ACCOUNTS = Object.freeze([
  Object.freeze({ label: 'Jakob', name: 'RUNPOD_API_KEY_JAKOB_PRIVAT' }),
  Object.freeze({ label: 'Kevin', name: 'RUNPOD_API_KEY' }),
]);
// v2 (v1 pensioneras 15 november 2026): endpoints och poddar bär sin egen image, mallar likaså.
const RUNPOD_LISTS = Object.freeze([['serverless', 'endpoints', 'endpoint'], ['templates', 'templates', 'mall'], ['pods', 'pods', 'podd']]);
const MANIFEST_TYPES = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'].join(', ');
const DIGEST = /^sha256:[0-9a-f]{64}$/;
// En låst referens; strängar som delats över rader (Python, JS) räknas som en.
const LOCK = /ghcr\.io\/jakeminator123\/moving-gpu-worker@sha256:["'`\s+]*([0-9a-f]{64})/g;
const CODE_ENTRY = /^[\w.-]+(?:\/[\w.-]+)+$/;
const RUNPOD_ENTRY = /^RunPod (\w+): /;

export const isCodeEntry = text => CODE_ENTRY.test(text);
export const runpodAccountOf = text => RUNPOD_ENTRY.exec(text)?.[1] ?? null;
const short = digest => `${String(digest).slice(0, 19)}…`;
const day = value => String(value ?? '').slice(0, 10);
export const gb = bytes => Number.isFinite(bytes) ? `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB` : 'okänd';
const total = blobs => [...blobs.values()].reduce((sum, size) => sum + size, 0);
const cell = text => String(text).replace(/\s*\r?\n\s*/g, ' ').replaceAll('|', '\\|');
const clean = text => String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);

// ---- Koden -----------------------------------------------------------------------------------------

// Prov och fixturer låser inga images; deras digests är attrapper eller jämförelser.
export function isTestPath(path) {
  const parts = path.split('/'), name = parts.at(-1);
  return parts.slice(0, -1).some(part => ['test', 'tests', '__tests__', 'fixtures', '__fixtures__'].includes(part))
    || /\.(?:test|spec)\.[^.]+$/.test(name) || /^test_.*\.py$/.test(name) || /_test\.py$/.test(name);
}

export function locksIn(text) {
  return [...new Set([...String(text).matchAll(LOCK)].map(match => `sha256:${match[1]}`))];
}

// Spårade filer som låser en digest: Map digest → sorterade sökvägar. Docs, Markdown, Atlas-kartan (som citerar
// koden som bevis) och prov räknas inte.
export function scanLocks(cwd = repositoryRoot) {
  const result = spawnSync('git', ['grep', '-I', '-l', '-z', '-F', '-e', 'moving-gpu-worker@sha256:', '--', '.',
    ':(exclude)docs/**', ':(exclude)*.md', ':(exclude)tools/system-map/**'], { cwd, encoding: 'utf8', maxBuffer: 16 << 20, windowsHide: true });
  if (result.error || ![0, 1].includes(result.status)) throw Error(`git grep kunde inte köras: ${result.error?.message ?? result.stderr}`);
  const locks = new Map();
  for (const path of result.stdout.split('\0').filter(Boolean)) {
    if (isTestPath(path) || path === 'tools/image-inventory.mjs') continue;
    let text;
    try { text = readFileSync(resolve(cwd, path), 'utf8'); } catch { continue; }
    for (const digest of locksIn(text)) locks.set(digest, [...(locks.get(digest) ?? []), path].sort());
  }
  return locks;
}

// ---- Datafilen och sidan ---------------------------------------------------------------------------

export function validateLedger(ledger) {
  if (ledger?.schemaVersion !== 1 || ledger.package !== IMAGE || !Array.isArray(ledger.versions)) {
    return [`${LEDGER}: ogiltig datafil (schemaVersion 1, package ${IMAGE} och versions krävs).`];
  }
  const errors = [], ids = new Set(), digests = new Set(), releases = new Map();
  for (const entry of ledger.versions) {
    const name = `${LEDGER}: version ${entry?.versionId}`;
    if (!Number.isSafeInteger(entry?.versionId) || ids.has(entry.versionId)) errors.push(`${name}: versionId saknas eller förekommer två gånger.`);
    if (!DIGEST.test(entry?.digest ?? '') || digests.has(entry.digest)) errors.push(`${name}: digest saknas, är ogiltig eller förekommer två gånger.`);
    ids.add(entry?.versionId); digests.add(entry?.digest);
    if (!STATUSES.includes(entry?.status)) errors.push(`${name}: status ska vara ${STATUSES.map(s => `"${s}"`).join(', ')}.`);
    if (!Array.isArray(entry?.usedBy) || entry.usedBy.some(item => typeof item !== 'string' || !item.trim())) errors.push(`${name}: usedBy ska vara en lista med strängar.`);
    if (entry?.status === 'raderad' && !/^\d{4}-\d{2}-\d{2}$/.test(entry.deletedAt ?? '')) errors.push(`${name}: raderad kräver deletedAt (ÅÅÅÅ-MM-DD).`);
    if (typeof entry?.role !== 'string' || !entry.role.trim()) errors.push(`${name}: role saknas.`);
    // releaseSha256 (valfri, skrivs för hand): talworkerns release (services/moving-gpu-worker/release.json) som versionen är byggd av.
    // GPU-platsens jobb (services/studio-worker/kinds/talplats.mjs) ger en ny endpoint den enda versionen med repots release.
    if (entry?.releaseSha256 !== undefined && !/^[0-9a-f]{64}$/.test(entry.releaseSha256)) errors.push(`${name}: releaseSha256 ska vara 64 hex.`);
    else if (entry?.releaseSha256 !== undefined && entry.status !== 'raderad') {
      if (releases.has(entry.releaseSha256)) errors.push(`${name}: releaseSha256 står redan på version ${releases.get(entry.releaseSha256)}; en release har en version som inte är raderad.`);
      releases.set(entry.releaseSha256, entry.versionId);
    }
  }
  return errors;
}

export function renderTable(ledger) {
  const kept = ledger.versions.filter(entry => entry.status !== 'raderad');
  const used = kept.filter(entry => entry.status === 'i bruk').length;
  const summary = `Mätt ${ledger.measuredAt ?? 'aldrig'}: ${kept.length} ${kept.length === 1 ? 'version' : 'versioner'} i GHCR, varav ${used} i bruk, `
    + `${gb(ledger.uniqueBytes)} sammanlagt (lager som versionerna delar räknas en gång).`;
  const rows = sortVersions(ledger.versions).map(entry => `| \`${entry.versionId}\` | \`${entry.digest.slice(7, 19)}\` | ${day(entry.created)} | ${gb(entry.sizeBytes)} | `
    + `${entry.status === 'raderad' ? `raderad ${entry.deletedAt}` : entry.status} | ${cell(entry.role)} | `
    + `${entry.usedBy.length ? entry.usedBy.map(item => isCodeEntry(item) ? `\`${item}\`` : cell(item)).join('; ') : '–'} |`);
  return [summary, '', '| Version | Digest | Publicerad | Storlek | Status | Vad den är | Används av |',
    '| --- | --- | --- | --- | --- | --- | --- |', ...rows].join('\n');
}

const pageLines = page => String(page).replace(/\r\n/g, '\n').split('\n');

export function generatedBlock(page) {
  const lines = pageLines(page), start = lines.indexOf(START), end = lines.indexOf(END);
  return start < 0 || end <= start ? null : lines.slice(start + 1, end).join('\n').trim();
}

export function writeTable(page, ledger) {
  const lines = pageLines(page), start = lines.indexOf(START), end = lines.indexOf(END);
  if (start < 0 || end <= start) throw Error(`${PAGE} saknar markeringarna för den genererade tabellen.`);
  return [...lines.slice(0, start + 1), renderTable(ledger), ...lines.slice(end)].join('\n');
}

const sortVersions = versions => [...versions].sort((a, b) => String(b.created).localeCompare(String(a.created)) || b.versionId - a.versionId);

function normalizeEntry(entry) {
  const { versionId, digest, created, tags = [], commit = null, releaseSha256, sizeBytes = null, role, usedBy, status, deletedAt } = entry;
  return { versionId, digest, created, tags, commit, ...(releaseSha256 === undefined ? {} : { releaseSha256 }), sizeBytes, role, usedBy, status, ...(status === 'raderad' ? { deletedAt } : {}) };
}

// ---- Kontrollen -------------------------------------------------------------------------------------

export function checkInventory({ ledger, locks, page }) {
  const errors = validateLedger(ledger);
  if (errors.length) return errors;
  const byDigest = new Map(ledger.versions.map(entry => [entry.digest, entry]));
  for (const [digest, paths] of locks) {
    const entry = byDigest.get(digest);
    for (const path of paths) {
      if (!entry) errors.push(`${path} låser ${short(digest)}, som inte är bokförd i ${LEDGER}.`);
      else if (entry.status !== 'i bruk') errors.push(`${path} låser ${short(digest)} (version ${entry.versionId}), men posten står som "${entry.status}".`);
      else if (!entry.usedBy.includes(path)) errors.push(`${path} låser ${short(digest)} (version ${entry.versionId}), men posten nämner inte filen under usedBy.`);
    }
  }
  for (const entry of ledger.versions) {
    for (const path of entry.usedBy.filter(isCodeEntry)) {
      if (!(locks.get(entry.digest) ?? []).includes(path)) errors.push(`Version ${entry.versionId} (${short(entry.digest)}) anger ${path} som användare, men filen låser den inte längre.`);
    }
    if (entry.status === 'i bruk' && !entry.usedBy.length) errors.push(`Version ${entry.versionId} står som "i bruk" men har ingen användare under usedBy.`);
    if (entry.status !== 'i bruk' && entry.usedBy.length) errors.push(`Version ${entry.versionId} står som "${entry.status}" men har användare under usedBy.`);
  }
  const block = generatedBlock(page);
  if (block === null) errors.push(`${PAGE} saknar markeringarna för den genererade tabellen.`);
  else if (block !== renderTable(ledger)) errors.push(`${PAGE}: tabellen stämmer inte med ${LEDGER}.`);
  return errors;
}

// ---- Sammanslagning med det som lästs live ------------------------------------------------------------

const commitOf = tags => /^(?:prep-)?sha-([0-9a-f]{40})$/.exec(tags.find(tag => /^(?:prep-)?sha-[0-9a-f]{40}$/.test(tag)) ?? '')?.[1] ?? null;
const defaultRole = (tags, created) => `${tags.some(tag => tag.startsWith('prep-')) ? 'Bankförberedelsens image' : 'Workerimage'} från commit `
  + `${(commitOf(tags) ?? 'okänd').slice(0, 8)}, publicerad ${day(created)}; skriv vad den är till för.`;

// ghcr: versionerna i GHCR (null = inte läst); sizes: Map digest → Map blob → byte; runpod: per konto
// { label, ok, uses: [{ digest | tag | unknown, entry }] }. Ett konto som inte kunde läsas behåller sina rader.
export function mergeLedger(ledger, { locks, ghcr = null, sizes = null, runpod = [], today }) {
  const changes = [], warnings = [];
  const entries = new Map(ledger.versions.map(entry => [entry.versionId, structuredClone(entry)]));
  if (ghcr) {
    const live = new Set();
    for (const version of ghcr) {
      live.add(version.versionId);
      const old = entries.get(version.versionId);
      if (!old) changes.push(`Ny version i GHCR: ${version.versionId} (${short(version.digest)}, ${day(version.created)}).`);
      else if (old.status === 'raderad') changes.push(`Version ${version.versionId} står som raderad men finns i GHCR.`);
      entries.set(version.versionId, { ...old, versionId: version.versionId, digest: version.digest, created: version.created, tags: version.tags,
        commit: commitOf(version.tags), role: old?.role ?? defaultRole(version.tags, version.created), usedBy: old?.status === 'raderad' ? [] : old?.usedBy ?? [],
        status: old && old.status !== 'raderad' ? old.status : 'oanvänd' });
    }
    for (const entry of entries.values()) {
      if (live.has(entry.versionId) || entry.status === 'raderad') continue;
      changes.push(`Version ${entry.versionId} (${short(entry.digest)}) finns inte längre i GHCR.`);
      Object.assign(entry, { status: 'raderad', deletedAt: today, usedBy: [] });
    }
  }
  for (const entry of entries.values()) {
    const blobs = sizes?.get(entry.digest);
    if (!blobs) continue;
    if (entry.sizeBytes != null && entry.sizeBytes !== total(blobs)) changes.push(`Version ${entry.versionId}: storleken ändrad, ${gb(entry.sizeBytes)} → ${gb(total(blobs))}.`);
    entry.sizeBytes = total(blobs);
  }
  const current = [...entries.values()].filter(entry => entry.status !== 'raderad');
  const byDigest = new Map(current.map(entry => [entry.digest, entry]));
  const byTag = new Map(current.flatMap(entry => (entry.tags ?? []).map(tag => [tag, entry])));
  const runpodUses = new Map();
  const read = new Set(runpod.filter(account => account.ok).map(account => account.label));
  for (const account of runpod.filter(item => item.ok)) {
    for (const use of account.uses) {
      const text = `RunPod ${account.label}: ${use.entry}`;
      const entry = use.digest ? byDigest.get(use.digest) : use.tag ? byTag.get(use.tag) : null;
      if (!entry) { warnings.push(`${text} pekar på ${use.digest ? short(use.digest) : use.tag ?? use.unknown}, som inte finns bland versionerna i GHCR.`); continue; }
      runpodUses.set(entry.versionId, [...(runpodUses.get(entry.versionId) ?? []), text]);
    }
  }
  for (const entry of current) {
    const before = entry.usedBy;
    const unread = before.filter(item => runpodAccountOf(item) && !read.has(runpodAccountOf(item)));
    const manual = before.filter(item => !isCodeEntry(item) && !runpodAccountOf(item));
    entry.usedBy = [...(locks.get(entry.digest) ?? []), ...[...new Set([...(runpodUses.get(entry.versionId) ?? []), ...unread])].sort(), ...manual];
    for (const item of entry.usedBy.filter(item => !before.includes(item))) changes.push(`Version ${entry.versionId}: ny användare ${item}.`);
    for (const item of before.filter(item => !entry.usedBy.includes(item))) changes.push(`Version ${entry.versionId}: användaren ${item} finns inte längre.`);
    const status = entry.usedBy.length ? 'i bruk' : 'oanvänd';
    if (status !== entry.status) changes.push(`Version ${entry.versionId}: ${entry.status} → ${status}.`);
    entry.status = status;
  }
  const deleted = new Map([...entries.values()].filter(entry => entry.status === 'raderad').map(entry => [entry.digest, entry]));
  for (const [digest, paths] of locks) {
    if (deleted.has(digest)) warnings.push(`${paths.join(', ')} låser ${short(digest)}, som är raderad ur GHCR; koden måste byta image.`);
    else if (!byDigest.has(digest)) warnings.push(`${paths.join(', ')} låser ${short(digest)}, som ${ghcr ? 'inte finns i GHCR' : 'inte är bokförd; kör med --live'}.`);
  }
  let uniqueBytes = ledger.uniqueBytes ?? null;
  if (sizes && current.every(entry => sizes.has(entry.digest))) uniqueBytes = unionBytes(current.map(entry => sizes.get(entry.digest)));
  return { ledger: { ...ledger, uniqueBytes, versions: sortVersions([...entries.values()]).map(normalizeEntry) }, changes, warnings };
}

export function unionBytes(blobSets) {
  const all = new Map();
  for (const blobs of blobSets) for (const [digest, size] of blobs) all.set(digest, size);
  return total(all);
}

export function imageRef(image) {
  const text = String(image ?? '').trim().toLowerCase();
  if (text !== IMAGE && !text.startsWith(`${IMAGE}@`) && !text.startsWith(`${IMAGE}:`)) return null;
  const rest = text.slice(IMAGE.length);
  const digest = /^(?::[\w][\w.-]*)?@(sha256:[0-9a-f]{64})$/.exec(rest)?.[1];
  if (digest) return { digest };
  const tag = rest === '' ? 'latest' : /^:([\w][\w.-]{0,127})$/.exec(rest)?.[1];
  return tag ? { tag } : { unknown: text };
}

// ---- Läsning live -----------------------------------------------------------------------------------

function realGh(args) {
  return new Promise(done => execFile('gh', args, { encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true, timeout: 120_000 },
    (error, stdout, stderr) => done({ status: error ? (Number.isInteger(error.code) ? error.code : 1) : 0, stdout: stdout ?? '', stderr: stderr ?? '', missing: error?.code === 'ENOENT' })));
}

const ghReason = result => result.missing ? 'gh saknas' : (String(result.stderr).split(/\r?\n/).find(Boolean) ?? `slutkod ${result.status}`).slice(0, 160);

export async function readGhcr(gh) {
  const versions = [];
  for (let page = 1; page <= 20; page++) {
    const result = await gh(['api', `${VERSIONS_API}?per_page=100&page=${page}`]);
    if (result.status !== 0) return { ok: false, reason: ghReason(result) };
    let rows;
    try { rows = JSON.parse(result.stdout); } catch { return { ok: false, reason: 'svaret var inte JSON' }; }
    if (!Array.isArray(rows)) return { ok: false, reason: 'oväntat svar' };
    for (const row of rows) {
      if (!Number.isSafeInteger(row?.id) || !DIGEST.test(row?.name ?? '')) return { ok: false, reason: 'en version saknar id eller digest' };
      versions.push({ versionId: row.id, digest: row.name, created: row.created_at, tags: row.metadata?.container?.tags ?? [] });
    }
    if (rows.length < 100) return { ok: true, versions };
  }
  return { ok: false, reason: 'för många sidor' };
}

// Komprimerade lager och konfiguration per version, ur registret med gh-inloggningens token (bara läsning).
export async function readSizes(digests, { gh, fetchImpl }) {
  const token = await gh(['auth', 'token']);
  if (token.status !== 0 || !token.stdout.trim()) return { ok: false, reason: `ingen token från gh (${ghReason(token)})`, sizes: new Map() };
  const headers = { Authorization: `Bearer ${Buffer.from(token.stdout.trim()).toString('base64')}`, Accept: MANIFEST_TYPES };
  const manifest = async ref => {
    const response = await fetchImpl(MANIFESTS + ref, { headers, redirect: 'error', signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw Error(`HTTP ${response.status}`);
    return response.json();
  };
  const sizes = new Map(), failures = [];
  for (const digest of digests) {
    try {
      const top = await manifest(digest);
      const children = Array.isArray(top.manifests) ? await Promise.all(top.manifests.map(item => manifest(item.digest))) : [top];
      const blobs = new Map();
      for (const child of children) for (const blob of [child.config, ...(child.layers ?? [])]) {
        if (DIGEST.test(blob?.digest ?? '') && Number.isSafeInteger(blob.size)) blobs.set(blob.digest, blob.size);
      }
      sizes.set(digest, blobs);
    } catch (failure) { failures.push(`${short(digest)}: ${failure.name === 'TimeoutError' ? 'tidsgräns' : failure.message}`); }
  }
  return { ok: !failures.length, reason: failures.join(', '), sizes };
}

export async function readRunpod(key, fetchImpl) {
  const uses = [], counts = {};
  try {
    for (const [path, field, kind] of RUNPOD_LISTS) {
      let cursor = null, count = 0, done = false;
      for (let page = 0; page < 20 && !done; page++) {
        const response = await fetchImpl(`${RUNPOD_API}/${path}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
          { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20_000) });
        if (!response.ok) return { ok: false, reason: `${path}: HTTP ${response.status}` };
        const body = await response.json();
        if (!Array.isArray(body?.[field])) return { ok: false, reason: `${path}: oväntat svar` };
        for (const item of body[field]) {
          count++;
          const ref = imageRef(item?.image);
          if (ref) uses.push({ ...ref, entry: `${kind} ${clean(item.id)} (${clean(item.name)})` });
        }
        done = !body.pagination?.hasNextPage;
        if (!done && (!body.pagination.nextCursor || body.pagination.nextCursor === cursor)) return { ok: false, reason: `${path}: sidindelningen kunde inte följas` };
        cursor = body.pagination?.nextCursor ?? null;
      }
      if (!done) return { ok: false, reason: `${path}: för många sidor` };
      counts[kind] = count;
    }
  } catch (failure) { return { ok: false, reason: failure.name === 'TimeoutError' ? 'tidsgräns' : `nätfel (${failure.name})` }; }
  return { ok: true, uses, counts };
}

function gitLine(args, cwd) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return result.status === 0 ? result.stdout.trim() || null : null;
}

// Den här checkoutens .env.local och, i en worktree, huvudcheckoutens.
export function envFiles(cwd = repositoryRoot) {
  const top = gitLine(['rev-parse', '--show-toplevel'], cwd), common = gitLine(['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd);
  return [...new Set([top && resolve(top, '.env.local'), common && resolve(dirname(common), '.env.local')].filter(Boolean))];
}

export function readKeys(files, env = process.env, read = path => readFileSync(path, 'utf8')) {
  const keys = new Map();
  for (const { label, name } of RUNPOD_ACCOUNTS) {
    let value = env[name]?.trim();
    for (const file of files) {
      if (value) break;
      try { value = parseEnv(read(file))[name]?.trim(); } catch {}
    }
    if (value) keys.set(label, value);
  }
  return keys;
}

async function readAllRunpod(keys, fetchImpl) {
  const accounts = [];
  for (const { label, name } of RUNPOD_ACCOUNTS) {
    const key = keys.get(label);
    accounts.push(key ? { label, ...(await readRunpod(key, fetchImpl)) }
      : { label, ok: false, reason: `nyckeln ${name} saknas i processmiljön och .env.local` });
  }
  return accounts;
}

async function ghScopes(gh) {
  const result = await gh(['api', 'user', '--include']);
  if (result.status !== 0) return null;
  const header = /^x-oauth-scopes:\s*(.*)$/im.exec(result.stdout);
  return header ? header[1].split(',').map(scope => scope.trim()).filter(Boolean) : null;
}

// ---- Kommandot --------------------------------------------------------------------------------------

export function parseArgs(args) {
  const usage = 'Användning: node tools/image-inventory.mjs [--check] | --live [--write] | --write | --delete <version-id|digest>… [--apply]';
  if (args[0] === '--delete') {
    const refs = args.slice(1).filter(arg => arg !== '--apply');
    if (!refs.length || refs.some(arg => arg.startsWith('-')) || args.filter(arg => arg === '--apply').length > 1) throw Error(usage);
    return { mode: 'delete', refs, apply: args.includes('--apply') };
  }
  const flags = new Set(args);
  if (flags.size !== args.length || args.some(arg => !['--check', '--live', '--write'].includes(arg)) || (flags.has('--check') && flags.size > 1)) throw Error(usage);
  return { mode: flags.has('--live') ? 'live' : flags.has('--write') ? 'write' : 'check', write: flags.has('--write') };
}

function readFiles(root) {
  const ledger = JSON.parse(readFileSync(resolve(root, LEDGER), 'utf8'));
  return { ledger, page: readFileSync(resolve(root, PAGE), 'utf8') };
}

function saveFiles(root, ledger, page) {
  writeFileSync(resolve(root, LEDGER), `${JSON.stringify(ledger, null, 2)}\n`);
  writeFileSync(resolve(root, PAGE), writeTable(page, ledger));
}

function listing(ledger, log) {
  log('', 'Version     Publicerad  Storlek  Status    Används av');
  for (const entry of ledger.versions) {
    const status = entry.status === 'raderad' ? `raderad ${entry.deletedAt}` : entry.status;
    log(`${String(entry.versionId).padEnd(11)} ${day(entry.created)}  ${gb(entry.sizeBytes).padStart(7)}  ${status.padEnd(8)}  ${entry.usedBy.join('; ') || '–'}`);
  }
}

async function readLive({ ledger, gh, fetchImpl, keys, log, error }) {
  const ghcr = await readGhcr(gh);
  if (!ghcr.ok) { error(`GHCR kunde inte läsas (${ghcr.reason}); inget har jämförts.`); return null; }
  const digests = [...new Set([...ghcr.versions.map(version => version.digest)])];
  const sized = await readSizes(digests, { gh, fetchImpl });
  if (!sized.ok) error(`Storleken kunde inte läsas för alla versioner (${sized.reason}); tidigare bokförd storlek står kvar.`);
  const runpod = await readAllRunpod(keys, fetchImpl);
  const blobs = ghcr.versions.map(version => sized.sizes.get(version.digest)).filter(Boolean);
  log(`GHCR ${IMAGE}: ${ghcr.versions.length} versioner, ${blobs.length === ghcr.versions.length ? gb(unionBytes(blobs)) : 'okänd storlek'} sammanlagt`
    + ` (delade lager räknas en gång; ${gb(blobs.reduce((sum, item) => sum + total(item), 0))} om varje version räknas för sig).`);
  for (const account of runpod) {
    if (account.ok) log(`RunPod ${account.label}: ${account.counts.endpoint} endpoints, ${account.counts.mall} mallar och ${account.counts.podd} poddar lästa.`);
    else error(`RunPod ${account.label} kunde inte läsas (${account.reason}); kontots rader i datafilen står kvar oprövade.`);
  }
  return { ghcr: ghcr.versions, sizes: sized.sizes, runpod, ledger };
}

export async function main(args = process.argv.slice(2), { root = repositoryRoot, gh = realGh, fetchImpl = fetch, env = process.env,
  files = null, log = line => console.log(line), error = line => console.error(line), today = new Date().toISOString().slice(0, 10) } = {}) {
  const say = (...lines) => { for (const line of lines) log(line); };
  const options = parseArgs(args);
  const { ledger, page } = readFiles(root);
  const invalid = validateLedger(ledger);
  if (invalid.length) { for (const line of invalid) error(line); return 1; }
  const locks = scanLocks(root);

  if (options.mode === 'check') {
    const errors = checkInventory({ ledger, locks, page });
    if (!errors.length) { say(`GPU-images: ${ledger.versions.length} versioner bokförda; koden och tabellen stämmer med ${LEDGER}.`); return 0; }
    for (const line of errors) error(line);
    error(FIX);
    return 1;
  }

  const keys = readKeys(files ?? envFiles(root), env);
  if (options.mode === 'write') {
    const merged = mergeLedger(ledger, { locks, today });
    for (const line of merged.warnings) error(line);
    if (merged.warnings.length) { error('Inget skrivet: en låst digest saknas i datafilen. Kör node tools/image-inventory.mjs --live --write.'); return 1; }
    saveFiles(root, merged.ledger, page);
    say(...(merged.changes.length ? merged.changes : ['Inga ändringar i användarna.']), `Skrev ${LEDGER} och tabellen i ${PAGE} (utan nät; RunPod och storlek oförändrade).`);
    return 0;
  }

  const live = await readLive({ ledger, gh, fetchImpl, keys, log: say, error });
  if (!live) return 1;
  const merged = mergeLedger(ledger, { locks, ghcr: live.ghcr, sizes: live.sizes, runpod: live.runpod, today });
  const next = { ...merged.ledger, measuredAt: today };

  if (options.mode === 'live') {
    listing(next, say);
    for (const line of merged.warnings) error(`Varning: ${line}`);
    say('', ...(merged.changes.length ? [`Skillnad mot ${LEDGER}:`, ...merged.changes.map(line => `  ${line}`)] : [`Ingen skillnad mot ${LEDGER}.`]));
    if (options.write) {
      saveFiles(root, next, page);
      say(`Skrev ${LEDGER} och tabellen i ${PAGE}; committa båda.`);
    } else if (merged.changes.length) say('Skriv in: node tools/image-inventory.mjs --live --write');
    return 0;
  }

  // --delete
  const refusals = [], targets = [];
  const unread = live.runpod.filter(account => !account.ok);
  if (unread.length) refusals.push(`Radering kräver att RunPods endpoints, mallar och poddar kunde läsas på båda kontona; ${unread.map(account => account.label).join(' och ')} kunde inte läsas.`);
  for (const ref of options.refs) {
    const wanted = /^\d+$/.test(ref) ? Number(ref) : /^(?:sha256:)?[0-9a-f]{64}$/.test(ref) ? `sha256:${ref.replace(/^sha256:/, '')}` : null;
    const entry = next.versions.find(item => item.versionId === wanted || item.digest === wanted);
    const booked = ledger.versions.find(item => item.versionId === entry?.versionId);
    if (!entry || entry.status === 'raderad') { refusals.push(`${ref}: ingen sådan version i GHCR.`); continue; }
    const name = `Version ${entry.versionId} (${short(entry.digest)})`;
    const code = locks.get(entry.digest) ?? [], pods = entry.usedBy.filter(runpodAccountOf), manual = entry.usedBy.filter(item => !isCodeEntry(item) && !runpodAccountOf(item));
    const reasons = [
      ...(code.length ? [`låst i koden (${code.join(', ')})`] : []),
      ...(pods.length ? [`används av ${pods.join('; ')}`] : []),
      ...(manual.length ? [`bokförd användare: ${manual.join('; ')}`] : []),
      ...(!booked ? [`inte bokförd i ${LEDGER}; kör --live --write och committa först`]
        : booked.status !== 'oanvänd' ? [`står som "${booked.status}" i ${LEDGER}; en version raderas bara när den bokförts som oanvänd`] : []),
    ];
    if (reasons.length) refusals.push(`${name}: ${reasons.join('; ')}.`);
    else targets.push(entry);
  }
  if (refusals.length) { for (const line of refusals) error(`Nekas: ${line}`); error('Inget raderat.'); return 1; }
  const remaining = next.versions.filter(entry => entry.status !== 'raderad' && !targets.includes(entry));
  const freed = targets.every(entry => live.sizes.has(entry.digest)) && remaining.every(entry => live.sizes.has(entry.digest))
    ? unionBytes([...remaining, ...targets].map(entry => live.sizes.get(entry.digest))) - unionBytes(remaining.map(entry => live.sizes.get(entry.digest))) : null;
  const scopes = await ghScopes(gh);
  const missingScope = scopes && !scopes.includes('delete:packages');
  say('', `${options.apply ? 'Raderar' : 'Torrkörning, inget raderas'}: ${targets.length} ${targets.length === 1 ? 'version' : 'versioner'}, frigör ${gb(freed)} (lager som ingen kvarvarande version delar).`,
    ...targets.map(entry => `  ${entry.versionId}  ${short(entry.digest)}  ${day(entry.created)}  ${gb(entry.sizeBytes)}  ${entry.tags.join(', ')}`));
  if (missingScope) error(`gh-inloggningen saknar delete:packages (har ${scopes.join(', ') || 'inga'}). Kör först: ${SCOPE_COMMAND}`);
  if (!options.apply) {
    say(`Radera på riktigt: node tools/image-inventory.mjs --delete ${targets.map(entry => entry.versionId).join(' ')} --apply`);
    return 0;
  }
  if (missingScope) { error('Inget raderat.'); return 1; }
  let failed = false;
  for (const entry of targets) {
    const result = await gh(['api', '-X', 'DELETE', `${VERSIONS_API}/${entry.versionId}`]);
    if (result.status !== 0) {
      error(`Version ${entry.versionId} kunde inte raderas (${ghReason(result)}).${/\b(?:403|404)\b/.test(result.stderr) ? ` Saknas behörigheten: ${SCOPE_COMMAND}` : ''}`);
      failed = true;
      break;
    }
    Object.assign(entry, { status: 'raderad', deletedAt: today, usedBy: [] });
    say(`Raderad: ${entry.versionId} (${short(entry.digest)}).`);
  }
  const kept = next.versions.filter(entry => entry.status !== 'raderad');
  if (kept.every(entry => live.sizes.has(entry.digest))) next.uniqueBytes = unionBytes(kept.map(entry => live.sizes.get(entry.digest)));
  next.versions = next.versions.map(normalizeEntry);
  saveFiles(root, next, page);
  say(`Skrev ${LEDGER} och tabellen i ${PAGE}; committa båda.`);
  return failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }, failure => { console.error(failure.message); process.exitCode = 1; });
}
