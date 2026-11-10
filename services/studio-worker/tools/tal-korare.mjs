#!/usr/bin/env node
// Talköraren: kör talkedjans jobb (typen tal) på en dator med NVIDIA-GPU, Docker och WSL (Jakobs RTX 3060). Render-workern
// har ingen GPU och känner inte typen, så jobbet väntar i kön tills den här köraren hämtar det. Köraren använder workerns
// egen kö, journal och livstecken (lib/queue.mjs, lib/runner.mjs) med workerns databasroll, och laddar upp tagningarna
// med Admins HTTP-API (tal-upload.mjs). Guide: services/studio-worker/README.md, avsnittet Tal.
//
//   node services/studio-worker/tools/tal-korare.mjs                         torrkörning: GPU och worker-imagens release, väntande
//                                                                             tal-jobb och deras röst (dealerns talprofil ur Admin)
//   node services/studio-worker/tools/tal-korare.mjs --apply --pay-elevenlabs [--vanta] [--rost <förval>] [--session-cache]
//                                                                             hämtar och kör jobben (ElevenLabs är betalt)
//   node services/studio-worker/tools/tal-korare.mjs --koa <kedja> [--sprak sv,en] [--rost <id>] [--apply] [--session-cache]
//                                                                             köar talet för en klar snabbkedja via Admin
//
// Utan --vanta avslutas köraren när kön är tom. Ctrl+C avslutar ett pågående försök (det får inte ett nytt av sig självt;
// talseriens journal visar vad som redan skickats). Nycklar läses ur processens miljö eller repots .env.local (i en
// worktree huvudcheckoutens), aldrig ur argument, och skrivs aldrig ut: workerns databasadress
// (STUDIO_WORKER_DATABASE_URL, annars SCOUTGAMING_MAIN_WORKER_URL), BLOB_READ_WRITE_TOKEN (jobbens filer), Admin-
// inloggningen (JAKOB_ADMIN_LOGIN_UN/_PW) och ELEVENLABS_API_KEY (bara till den betalda talserien). Röst (tal-jobb.mjs
// talRost): jobbets rost, annars dealerns sparade talprofil i Admin (samma röst som det rörliga talet), och bara när dealern
// saknar sparad röst --rost, annars ELEVENLABS_VOICE_ID. --rost gäller alla jobb i kön, så den är ett förval, inget val.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isStudioJobId } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { createStudioJobBlob } from '../../../packages/studio-registry/server/studio-job-blob.mjs';
import { WORKER_ROLES, workerId } from '../lib/config.mjs';
import { createStudioJobQueue } from '../lib/queue.mjs';
import { createStudioWorker } from '../lib/runner.mjs';
import { createTalKind, torrkorningensRoster } from './tal-jobb.mjs';
import { PRODUCTION_ORIGIN, ROOT, TAL_HOME, TalError, createAdminClient, httpsOrigin, loadUploadContracts, readEnvLocal } from './tal-upload.mjs';

const stop = (code, message) => { throw new TalError(code, message); };

const DEALER_FACTORY = path.join(ROOT, 'services', 'studio-worker', 'dealer-factory');
// GPU-kontrollen läser också worker-imagens release mot repots release.json (LocalDocker.check), utan GPU-körning.
const GPU_CHECK = 'import sys\nfrom pathlib import Path\nfrom dealer_factory import speech_series as ss\nfrom dealer_factory.runpod_bake import default_release_sha256\n'
  + 'try:\n    print(ss.LocalDocker(Path(sys.argv[1]), distro=sys.argv[2]).check(release_sha256=default_release_sha256()))\n'
  + 'except ss.NoGpu as exc:\n    print(f"NO_GPU {exc}")\n    sys.exit(3)\n'
  + 'except ss.WorkerImageError as exc:\n    print(f"IMAGE {exc}")\n    sys.exit(4)\n';

export function pythonFor(dealerFactory = DEALER_FACTORY) {
  const venv = path.join(dealerFactory, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  return fs.existsSync(venv) ? venv : 'python';
}

/** GPU-kontrollen (gratis): Docker i WSL, NVIDIA-GPU och worker-imagen lokalt med samma release som repots release.json. */
export function gpuCheck({ python, dealerFactory = DEALER_FACTORY, workRoot, wslDistro }) {
  fs.mkdirSync(workRoot, { recursive: true });
  const r = spawnSync(python, ['-c', GPU_CHECK, workRoot, wslDistro], { cwd: dealerFactory, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONDONTWRITEBYTECODE: '1' }, windowsHide: true });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split(/\r?\n/).at(-1) ?? '';
  return r.status === 0 ? { ok: true, text } : { ok: false, image: r.status === 4, text: text || String(r.error?.message ?? `python ${r.status}`) };
}

/** Workerns databasadress ur miljön: Neon, sslmode och workerns roll prövas innan något görs. */
export function databaseUrl(env) {
  const raw = env.STUDIO_WORKER_DATABASE_URL || env.SCOUTGAMING_MAIN_WORKER_URL || '';
  let url; try { url = new URL(raw); } catch { stop('tal_databas_saknas', 'Workerns databasadress saknas (STUDIO_WORKER_DATABASE_URL eller SCOUTGAMING_MAIN_WORKER_URL i .env.local).'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname.endsWith('.neon.tech') || !['require', 'verify-full'].includes(url.searchParams.get('sslmode'))) stop('tal_databas_ogiltig', 'Workerns databasadress ska vara Neon med sslmode=require.');
  return url.href;
}

const TOKEN = /^vercel_blob_rw_([A-Za-z0-9]+)_[A-Za-z0-9]+$/;

async function main() {
  const { values } = parseArgs({ options: {
    apply: { type: 'boolean' }, 'pay-elevenlabs': { type: 'boolean' }, vanta: { type: 'boolean' }, koa: { type: 'string' }, sprak: { type: 'string' }, rost: { type: 'string' },
    origin: { type: 'string' }, 'session-cache': { type: 'boolean' }, python: { type: 'string' }, arbetsmapp: { type: 'string' }, 'wsl-distro': { type: 'string' },
    miljo: { type: 'string' }, arbetsyta: { type: 'string' }, 'expect-store': { type: 'string' } } });
  const env = { ...readEnvLocal(), ...process.env };
  // Bara https och inga uppgifter i adressen: inloggningen och bo_jwt får aldrig gå okrypterat (som tools/lobby-media-auto.mjs).
  const origin = values.origin ? httpsOrigin(values.origin) : PRODUCTION_ORIGIN;
  const apply = Boolean(values.apply);

  // Köa talet för en klar kedja (Admins snabbväg, samma session och ursprung som i webbläsaren).
  if (values.koa !== undefined) {
    if (!isStudioJobId(values.koa)) stop('usage', '--koa <kedjans id>');
    const body = { sprak: (values.sprak ?? 'sv').split(',').map(s => s.trim()).filter(Boolean), ...(values.rost ? { rost: values.rost } : {}) };
    if (!apply) { console.log(`Torrkörning: skulle köa POST ${origin}/admin-app/api/jobs/snabb/${values.koa}/tal ${JSON.stringify(body)}. Med --apply köas jobbet (inget betalt görs då).`); return; }
    const client = createAdminClient({ origin, apply: true, sessionCache: Boolean(values['session-cache']) });
    await client.signIn();
    const answer = await client.post(`/admin-app/api/jobs/snabb/${values.koa}/tal`, body);
    console.log(`Köat: tal-jobb ${answer.tal.id} för ${answer.tal.payload.namn} (${answer.tal.payload.sprak.join(', ')}). Det väntar på talköraren.`);
    return;
  }

  const python = values.python ?? pythonFor();
  const workRoot = path.resolve(values.arbetsmapp ?? TAL_HOME);
  const wslDistro = values['wsl-distro'] ?? 'Ubuntu';
  const gpu = gpuCheck({ python, workRoot: path.join(workRoot, 'gpu-kontroll'), wslDistro });
  console.log(`GPU: ${gpu.ok ? gpu.text : gpu.image ? `worker-imagen duger inte (${gpu.text})` : `saknas (${gpu.text})`} · Python ${python} · arbetsmapp ${workRoot}`);

  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: databaseUrl(env), max: 3, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 30_000, query_timeout: 20_000 });
  pool.on('error', () => {});
  try {
    const { rows: [who] } = await pool.query('/* tal-korare:role */ SELECT current_database() AS database, current_user AS role');
    if (WORKER_ROLES[who?.database] !== who?.role) stop('tal_fel_roll', 'Databasadressen är inte workerns roll; köraren kör bara som workern.');
    const scope = { environment: values.miljo ?? env.CROUPIER_STUDIO_ENVIRONMENT_ID ?? 'production', workspaceId: values.arbetsyta ?? env.CROUPIER_STUDIO_WORKSPACE_ID ?? 'croupier' };
    const { rows } = await pool.query(`/* tal-korare:list */ SELECT j.id::text AS id, j.status, j.payload, j.created_at,
        EXISTS (SELECT 1 FROM croupier_studio.studio_jobs e WHERE e.environment_id=j.environment_id AND e.workspace_id=j.workspace_id
          AND e.id::text = j.payload->>'efter' AND e.status='succeeded') AS redo
      FROM croupier_studio.studio_jobs j WHERE j.environment_id=$1 AND j.workspace_id=$2 AND j.kind='tal' AND j.status IN ('queued','running')
      ORDER BY j.created_at, j.id LIMIT 50`, [scope.environment, scope.workspaceId]);
    console.log(`Tal-jobb i kön (${scope.environment}/${scope.workspaceId}): ${rows.length}`);
    // Rösten redan här: dealerns talprofil läses ur Admin (en inloggning och en läsning, gratis; samma val som jobbet).
    const roster = !apply && rows.length
      ? await torrkorningensRoster({ rows, client: createAdminClient({ origin, apply: false, sessionCache: Boolean(values['session-cache']), env }), forval: values.rost ?? env.ELEVENLABS_VOICE_ID ?? null })
      : new Map();
    for (const row of rows) {
      console.log(`  ${row.id} ${row.status}${row.redo ? '' : ' (väntar på kedjans import)'} · ${row.payload.namn} · ${row.payload.sprak.join(', ')}`
        + (roster.has(row.id) ? `\n    ${roster.get(row.id)}` : ` · röst ${row.payload.rost ? `${row.payload.rost} (jobbets)` : 'ur dealerns talprofil i Admin (läses när jobbet körs)'}`));
    }
    if (!apply) {
      console.log('Torrkörning: inget hämtat, inget betalt. Med --apply --pay-elevenlabs hämtas jobben: bank (gratis), ElevenLabs (≈ 434 tecken per dealer på svenska för de tio replikerna), bakning lokalt (gratis) och uppladdning: tagningarna godkänns automatiskt och blir standard i talfacken.');
      return;
    }
    if (!values['pay-elevenlabs']) stop('tal_betalt', 'Talserien betalar ElevenLabs: kör med --pay-elevenlabs.');
    if (!gpu.ok) stop(gpu.image ? 'tal_worker_image' : 'tal_ingen_gpu', `${gpu.image ? 'Worker-imagen duger inte' : 'Ingen GPU'}: ${gpu.text}. Inget hämtat.`);
    const elevenlabsKey = (env.ELEVENLABS_API_KEY ?? '').trim();
    if (!elevenlabsKey) stop('tal_nyckel_saknas', 'ELEVENLABS_API_KEY saknas (miljön eller .env.local). Inget hämtat.');
    const blobToken = (env.BLOB_READ_WRITE_TOKEN ?? '').trim();
    if (!blobToken) stop('tal_blob_saknas', 'BLOB_READ_WRITE_TOKEN saknas (jobbens filer). Inget hämtat.');
    if (values['expect-store'] && TOKEN.exec(blobToken)?.[1]?.toLowerCase() !== values['expect-store'].replace(/^store_/, '').toLowerCase()) stop('tal_fel_lager', 'BLOB_READ_WRITE_TOKEN hör till ett annat lager.');
    // Inloggningen och kontrakten före första hämtningen: ett fel här lämnar jobben köade.
    const client = createAdminClient({ origin, apply: true, sessionCache: Boolean(values['session-cache']), env });
    const me = await client.signIn();
    const contracts = await loadUploadContracts();
    console.log(`Admin ${origin}: ${me.username} (${me.role})`);

    const queue = createStudioJobQueue({ pool, scope, workerId: workerId({ host: `tal-${hostname()}` }) });
    const jobBlob = createStudioJobBlob({ env: { BLOB_READ_WRITE_TOKEN: blobToken }, client: () => import('@vercel/blob') });
    const tal = createTalKind({ jobBlob, chainJobs: (kind, kedja) => queue.chainJobs(kind, kedja), client, contracts, python, dealerFactory: DEALER_FACTORY, workRoot,
      rost: values.rost ?? env.ELEVENLABS_VOICE_ID ?? null, elevenlabsKey, wslDistro, log: line => console.log(line) });
    let worker;
    // Utan --vanta: när kön inte har något mer att ge stannar köraren (efter det pågående försöket).
    const owned = Object.freeze({ ...queue, async claim(kinds) { const job = await queue.claim(kinds); if (!job && !values.vanta) setImmediate(() => worker.stop()); return job; } });
    worker = createStudioWorker({ queue: owned, blob: jobBlob, kinds: { tal }, root: path.join(workRoot, 'jobb'), heartbeatMs: 30_000,
      log: (event, fields = {}) => console.log(`[${new Date().toISOString()}] ${event} ${JSON.stringify(fields)}`) });
    process.on('SIGINT', () => { console.log('Avslutar (Ctrl+C)…'); worker.stop(); });
    await worker.start();
    const counts = worker.status().counts;
    console.log(`Klart: ${counts.succeeded} lyckade, ${counts.failed} misslyckade, ${counts.cancelled} avbrutna. Tagningarna är godkända och kopplade i talfacken; spelborden får dem när spelbordet publiceras.`);
    if (counts.failed) process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(`STOPP: ${error.code ?? ''} ${error.message}`); process.exit(2); });
}
