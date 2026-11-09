#!/usr/bin/env node
// Övergången för talbankerna (PR C2, release 1 av 2): visar hur dealerns env-post i
// CROUPIER_MOVING_SPEECH_BANK_RECORDS blir fältet dealers[].movingSpeech i projektdokumentet.
//
//   node --env-file=<render-env> tools/moving-bank-migrate.mjs [--dealer vera-v1 --dealer maud]
//   node --env-file=<render-env> tools/moving-bank-migrate.mjs --apply --url <Admins skrivväg>
//
// Torrkörning är förval: läser bankkartan och driftprofilerna ur miljön, läser varje manifest ur privat Blob
// (hashkontrollerad GET, inget betalt, ingen skrivning) och skriver ett kvitto på stdout. --apply skickar
// fältet till Admins serverägda skrivväg med Bearer STUDIO_WORKER_ADMIN_TOKEN; ledaren kör det. Kvittot
// innehåller aldrig nycklar. Env-posten tas inte bort här: den tas bort i en senare release (villkor 3).
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {movingDriftConfiguration, movingDriftDealerProfile} from '../packages/presentation/contracts/moving-drift/moving-drift.mjs';
import {movingBankRecord, movingSpeechDocumentBank} from '../packages/presentation/server/moving-speech-bank-record.mjs';

export const DEFAULT_DEALERS = Object.freeze(['vera-v1', 'maud']);
const SHA = /^[a-f0-9]{64}$/;

function parseArgs(argv) {
  const options = {apply:false, url:null, dealers:[]};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') options.apply = false;
    else if (arg === '--dealer' && argv[i + 1]) options.dealers.push(argv[++i]);
    else if (arg === '--url' && argv[i + 1]) options.url = argv[++i];
    else throw Error(`okänt argument: ${arg}`);
  }
  if (!options.dealers.length) options.dealers = [...DEFAULT_DEALERS];
  return options;
}

/** Fältet per dealer ur env-posten och dess verifierade manifest. Ingen I/O utöver loadBank. */
export async function planMovingBankMigration({env, dealers = DEFAULT_DEALERS, loadBank, now = Date.now}) {
  let records = null, configuration = null;
  try { records = JSON.parse(env.CROUPIER_MOVING_SPEECH_BANK_RECORDS ?? 'null'); } catch { records = null; }
  try { configuration = movingDriftConfiguration(env); } catch { configuration = null; }
  const plan = [];
  for (const dealerId of dealers) {
    const row = {dealerId, status:'ready', reason:null, field:null, clipCount:null};
    try {
      if (!records || typeof records !== 'object' || !Object.hasOwn(records, dealerId)) throw Error('env_bank_missing');
      let record;
      try { record = movingBankRecord(dealerId, records[dealerId]); } catch { throw Error('env_bank_invalid'); }
      let bank;
      try { bank = await loadBank(record); } catch { throw Error('manifest_unreadable'); }
      if (bank?.sourceSet?.dealerId !== dealerId || !SHA.test(bank?.archive?.sha256 ?? '') || !SHA.test(bank?.sourceSet?.sourceSetSha256 ?? '')) throw Error('manifest_mismatch');
      // The env profile's bankHash is what the engine checks today; the document field must say the same.
      const profile = movingDriftDealerProfile(configuration, dealerId);
      if (profile && SHA.test(profile.bankHash ?? '') && profile.bankHash !== bank.archive.sha256) throw Error('profile_bank_mismatch');
      const field = {schemaVersion:1, record:{...record}, bankHash:bank.archive.sha256,
        sourceSetSha256:bank.sourceSet.sourceSetSha256, enabled:true, jobId:null, builtAtMs:now()};
      movingSpeechDocumentBank(dealerId, field);
      Object.assign(row, {field, clipCount:Array.isArray(bank.sourceSet.clips) ? bank.sourceSet.clips.length : null,
        endpointProfile:Boolean(profile)});
    } catch (error) {
      Object.assign(row, {status:'skipped', reason:error.message});
    }
    plan.push(row);
  }
  return plan;
}

async function defaultLoadBank(env) {
  const require = createRequire(new URL('../services/game/package.json', import.meta.url));
  const {loadMovingBankArtifacts, movingBankStorageOptions} = await import('../services/game/speech/moving/moving-speech-bank-artifacts.mjs');
  const options = {...movingBankStorageOptions(require('@vercel/blob')), env};
  return record => loadMovingBankArtifacts(record, options);
}

export async function main(argv = process.argv.slice(2), {env = process.env, loadBank, fetchImpl = fetch, out = console.log, now = Date.now} = {}) {
  let options;
  try { options = parseArgs(argv); } catch (error) { out(JSON.stringify({ok:false, reason:error.message})); return 2; }
  const token = env.STUDIO_WORKER_ADMIN_TOKEN;
  if (options.apply) {
    let url = null;
    try { url = new URL(options.url); } catch { /* checked below */ }
    if (!url || url.protocol !== 'https:' || typeof token !== 'string' || token.length < 32) {
      out(JSON.stringify({ok:false, mode:'apply', reason:'apply_requires_https_url_and_admin_token'})); return 2;
    }
  }
  const plan = await planMovingBankMigration({env, dealers:options.dealers, loadBank:loadBank ?? await defaultLoadBank(env), now});
  const receipt = {ok:plan.every(row => row.status === 'ready'), mode:options.apply ? 'apply' : 'dry-run', dealers:plan};
  if (options.apply) {
    for (const row of plan) {
      if (row.status !== 'ready') continue;
      try {
        const response = await fetchImpl(options.url, {method:'POST', headers:{authorization:`Bearer ${token}`, 'content-type':'application/json'},
          body:JSON.stringify({dealerId:row.dealerId, movingSpeech:row.field})});
        row.applied = response.ok; row.httpStatus = response.status;
        if (!response.ok) receipt.ok = false;
      } catch { row.applied = false; row.httpStatus = null; receipt.ok = false; }
    }
  }
  out(JSON.stringify(receipt, null, 2));
  return receipt.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) process.exitCode = await main();
