// Talkedjans jobb (typen tal, studio-jobs-contract.mjs) som talköraren (tal-korare.mjs) kör på en dator med NVIDIA-GPU.
// Ett jobb är en klar snabbkedjas dealer: grundloopen och tal-kroppen ur kedjans leverans → Dealer Factorys bank
// (cli.py speech-bank, lokal Docker-GPU, gratis) → talserien per språk (cli.py speech-series --talbas talkropp:
// ElevenLabs-ljud, betalt, och MuseTalk-bakning lokalt) → tagningarna till Admin (tal-upload.mjs: alternativ, Mät speltid,
// där servern godkänner tagningen automatiskt, och standard i talfacket enligt talkedjans regel) → kvitto i jobbets journal.
//
// Fabrikens arbetsmapp ligger utanför jobbets tillfälliga mapp (arbetsmapp/dealer_outputs/<dealer>/), så att talseriens
// journal (series_journal.jsonl) överlever ett avbrutet försök: ett ElevenLabs-anrop med okänt utfall skickas aldrig om,
// färdigt ljud och färdiga tagningar återanvänds, och samma bytes laddas aldrig upp två gånger.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { studioJobBlobKey } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { TalError, checkTake, sha256, takesInDir, uploadTake } from './tal-upload.mjs';

const fail = (code, message) => { throw Object.assign(new TalError(code, message), { detail: message }); };
export const TALKROPP_REL = /(?:^|\/)[a-z0-9-]+_vila_talkropp_01\.mp4$/;

/** Python-processen (Dealer Factorys cli.py). Rader går till onLine; ett avbrott dödar processen. */
export function runPython({ python, cwd, args, env = {}, signal, onLine = () => {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, args, { cwd, env: { ...process.env, ...env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '', stderr = '';
    const lines = () => { let rest = ''; return chunk => { rest += chunk; const parts = rest.split(/\r?\n/); rest = parts.pop(); for (const line of parts) onLine(line); }; };
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.stdout.on('data', lines()); child.stderr.on('data', lines());
    const abort = () => child.kill();
    signal?.addEventListener('abort', abort, { once: true });
    child.once('error', error => { signal?.removeEventListener('abort', abort); reject(error); });
    child.once('close', code => { signal?.removeEventListener('abort', abort); resolve({ code, stdout, stderr }); });
  });
}

/** Sista JSON-raden i cli.py:s utdata (speech-series skriver resultatet som en rad JSON). */
export function lastJson(stdout) {
  for (const line of String(stdout).split(/\r?\n/).reverse()) {
    const text = line.trim();
    if (text.startsWith('{') && text.endsWith('}')) { try { return JSON.parse(text); } catch { /* nästa */ } }
  }
  return null;
}

/** ElevenLabs-tecken som faktiskt skickades i den här körningen, ur talseriens journal (rader efter `since`). */
export function spentCharacters(journalFile, { language, since }) {
  if (!fs.existsSync(journalFile)) return { characters: 0, ok: [], uncertain: [] };
  const rows = fs.readFileSync(journalFile, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
    .filter(row => row.step === 'tts' && row.language === language && String(row.at) >= since);
  const ok = rows.filter(row => row.status === 'ok'), uncertain = rows.filter(row => row.status === 'uncertain').map(row => row.line);
  return { characters: ok.reduce((sum, row) => sum + (row.characters ?? 0), 0), ok: ok.map(row => row.line), uncertain };
}

async function readBlob(jobBlob, jobId, name, limit = 256 * 1024 * 1024) {
  const found = await jobBlob.get(studioJobBlobKey(jobId, name));
  if (!found) return null;
  const chunks = []; let size = 0;
  for await (const chunk of found.stream) { size += chunk.byteLength; if (size > limit) fail('tal_kalla_for_stor', `${name} är för stor`); chunks.push(Buffer.from(chunk)); }
  return Buffer.concat(chunks);
}

/**
 * Grundloopen (klippkartans vila[0]) och tal-kroppen (vila/<dealer>_vila_talkropp_01.mp4) ur kedjans senaste lyckade
 * klippkarta före importen i `efter`. Svarar med raderna ur leverans.json och klippkartans jobb-id.
 */
export async function leveransKallor({ jobBlob, chainJobs, payload }) {
  const chain = await chainJobs('snabb', payload.kedja);
  const at = chain.findIndex(row => row.id === payload.efter);
  if (at < 0 || chain[at].steg !== 'import' || chain[at].status !== 'succeeded') fail('tal_import_saknas', 'Kedjans import (efter) har inte lyckats.');
  const kk = chain.slice(0, at).reverse().find(row => row.steg === 'klippkarta' && row.status === 'succeeded');
  if (!kk) fail('tal_klippkarta_saknas', 'Kedjan har ingen lyckad klippkarta före importen.');
  const leverans = JSON.parse((await readBlob(jobBlob, kk.id, 'artifacts/leverans.json'))?.toString('utf8') ?? 'null');
  if (leverans?.prov !== false || !Array.isArray(leverans.klipp) || !Array.isArray(leverans.json)) fail('tal_leverans_saknas', 'Klippkartans leverans.json saknas eller är ett provläge.');
  const kkArtifact = leverans.json.find(row => row.rel === 'klippkarta.json')?.artifact;
  const klippkarta = kkArtifact ? JSON.parse((await readBlob(jobBlob, kk.id, `artifacts/${kkArtifact}`))?.toString('utf8') ?? 'null') : null;
  const bas = klippkarta?.vila?.[0];
  const grundloop = bas ? leverans.klipp.find(row => row.rel === bas || row.rel.endsWith(`/${bas}`)) : null;
  if (!grundloop) fail('tal_grundloop_saknas', 'Grundloopen (klippkartans vila[0]) finns inte i leveransen.');
  const talkropp = leverans.klipp.find(row => TALKROPP_REL.test(row.rel));
  if (!talkropp) fail('tal_talkropp_saknas', 'Leveransen har ingen tal-kropp (vila/<dealer>_vila_talkropp_01.mp4). Dealern gjordes före tal-kroppen eller så underkändes den; gör om dealern innan talen bakas.');
  return { klippkartaJobb: kk.id, grundloop, talkropp };
}

/**
 * Jobbtypen tal. deps: jobBlob (studio-job-blob.mjs), chainJobs (queue.chainJobs), client (tal-upload.mjs
 * createAdminClient med apply), contracts (loadUploadContracts), python och dealerFactory (cli.py), workRoot
 * (arbetsmapp utanför jobbets tillfälliga mapp), rost (förvald ElevenLabs-röst), elevenlabsKey, wslDistro, log.
 */
export function createTalKind({ jobBlob, chainJobs, client, contracts, python, dealerFactory, workRoot, rost: rostForval = null, elevenlabsKey = '',
  wslDistro = 'Ubuntu', run = runPython, check = checkTake, upload = uploadTake, log = () => {} }) {
  return async function runTal({ job, journal, signal }) {
    const p = job.payload, dealerId = p.namn;
    const rost = p.rost ?? rostForval;
    if (!rost) fail('tal_rost_saknas', 'Ingen ElevenLabs-röst: ange rost i jobbet eller --rost/ELEVENLABS_VOICE_ID hos talköraren.');
    if (!elevenlabsKey) fail('tal_nyckel_saknas', 'ELEVENLABS_API_KEY saknas hos talköraren.');
    const outRoot = path.join(workRoot, 'dealer_outputs'), dealerDir = path.join(outRoot, dealerId), kallDir = path.join(workRoot, 'kalla', dealerId);
    const cli = async (args, { env = {}, label }) => {
      const result = await run({ python, cwd: dealerFactory, args: ['cli.py', ...args], env, signal, onLine: line => log(`  ${label}: ${line}`) });
      signal?.throwIfAborted();
      return result;
    };

    // 1. Källorna ur kedjans leverans (privat Blob, kedjans klippkarta), kontrollerade mot sha256 och storlek.
    const kallor = await journal.step('kalla', 'Grundloopen och tal-kroppen ur kedjans leverans', async () => {
      const src = await leveransKallor({ jobBlob, chainJobs, payload: p });
      fs.mkdirSync(kallDir, { recursive: true });
      for (const row of [src.grundloop, src.talkropp]) {
        const file = path.join(kallDir, path.basename(row.rel));
        if (fs.existsSync(file) && sha256(fs.readFileSync(file)) === row.sha256) { row.file = file; continue; }
        const bytes = await readBlob(jobBlob, src.klippkartaJobb, `artifacts/${row.artifact}`);
        if (!bytes || bytes.length !== row.size || sha256(bytes) !== row.sha256) fail('tal_kalla_avviker', `${row.rel} i leveransen stämmer inte med sin sha256`);
        fs.writeFileSync(file, bytes);
        row.file = file;
      }
      return src;
    });

    // 2. Klippens video-id i Admin (importen registrerade dem; tal-kroppen som manuell vilovariant).
    const ids = await journal.step('admin', 'Klippens id i Admin', async () => {
      await client.signIn();
      const videos = await client.videos();
      const find = row => videos.find(v => v.sha256 === row.sha256 && v.classification?.dealerId === dealerId && v.classification?.eventId === 'idle.ready');
      const grundloop = find(kallor.grundloop), talkropp = find(kallor.talkropp);
      if (!grundloop) fail('tal_grundloop_inte_i_admin', `Grundloopen ${kallor.grundloop.sha256.slice(0, 12)} finns inte hos ${dealerId} i Admin.`);
      if (!talkropp) fail('tal_talkropp_inte_i_admin', `Tal-kroppen ${kallor.talkropp.sha256.slice(0, 12)} finns inte hos ${dealerId} i Admin (importen lade inte in den).`);
      return { grundloop: grundloop.id, talkropp: talkropp.id };
    });

    // 3. Banken (en gång per dealer och källset; lokal Docker-GPU, gratis).
    await journal.step('bank', 'Talbanken på grafikkortet (gratis)', async () => {
      const r = await cli(['speech-bank', '--out', outRoot, '--name', dealerId, '--admin-id', dealerId, '--idle', kallor.grundloop.file, '--idle-video-id', ids.grundloop,
        '--rest-frame', '0', '--talkropp', kallor.talkropp.file, '--talkropp-video-id', ids.talkropp, '--wsl-distro', wslDistro], { label: 'bank' });
      if (r.code === 3) fail('tal_ingen_gpu', 'Ingen GPU för bankförberedelsen (Docker/WSL/NVIDIA). Inget betalt är gjort.');
      if (r.code !== 0) fail('tal_bank_fel', `speech-bank slutade med ${r.code}: ${(r.stderr || r.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`);
    });

    // 4. Talserien per språk: först planen (gratis), PLAN i journalen, sedan det betalda svepet.
    const serie = {};
    const seriesJournal = path.join(dealerDir, 'generated', 'speech-runpod', 'series_journal.jsonl');
    for (const sprak of p.sprak) {
      serie[sprak] = await journal.step(`tal-${sprak}`, `Repliker på ${sprak === 'sv' ? 'svenska' : 'engelska'}`, async () => {
        const args = ['speech-series', '--out', outRoot, '--name', dealerId, '--admin-id', dealerId, '--language', sprak, '--voice-id', rost, '--talbas', 'talkropp',
          '--wsl-distro', wslDistro, ...(p.repliker ? ['--lines', ...p.repliker] : [])];
        const plan = await cli(args, { label: `plan ${sprak}` });
        const planned = lastJson(plan.stdout);
        if (plan.code === 3) fail('tal_ingen_gpu', 'Ingen GPU att baka på. Inget betalt är gjort.');
        if (!planned || ![0, 1].includes(plan.code)) fail('tal_plan_fel', `speech-series (plan) slutade med ${plan.code}: ${(plan.stderr || plan.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`);
        if (planned.status === 'klar') return { status: 'klar', characters: 0, results: {} };
        const chars = planned.elevenlabsCharacters ?? 0, since = new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
        await journal.plan({ step: `tal-${sprak}`, model: 'elevenlabs', job: `tal-${sprak}`,
          note: `${chars} ElevenLabs-tecken (röst ${rost}) för ${planned.lines - planned.done} repliker; bakning ${planned.bakes} jobb lokalt (gratis)${planned.blocked?.length ? `; osäkra, skickas inte om: ${planned.blocked.join(', ')}` : ''}` });
        const paid = await cli([...args, '--pay-elevenlabs'], { env: { ELEVENLABS_API_KEY: elevenlabsKey }, label: sprak });
        const result = lastJson(paid.stdout);
        const spent = spentCharacters(seriesJournal, { language: sprak, since });
        await journal.paid({ step: `tal-${sprak}`, model: 'elevenlabs', job: `tal-${sprak}`,
          note: `${spent.characters} ElevenLabs-tecken skickade (${spent.ok.length} repliker)${spent.uncertain.length ? `; okänt utfall, skickas inte om: ${spent.uncertain.join(', ')}` : ''}`,
          ...(spent.uncertain.length ? { error: `osäkra ElevenLabs-anrop: ${spent.uncertain.join(', ')}` } : {}) });
        if (!result) fail('tal_serie_fel', `speech-series slutade med ${paid.code} utan resultat: ${(paid.stderr || paid.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`);
        return { status: result.status, characters: spent.characters, results: result.results ?? {}, blocked: result.blocked ?? [] };
      });
    }

    // 5. Tagningarna till Admin: alternativ, speltid mätt (servern godkänner automatiskt), standard i talfacket.
    const speechDir = path.join(dealerDir, 'generated', 'speech-runpod');
    const uppladdat = await journal.step('uppladdning', 'Tagningarna till Admin (godkänns automatiskt och kopplas i talfacken)', async () => {
      const rows = [];
      for (const entry of takesInDir(speechDir)) {
        const d = entry.declaration;
        if (d?.dealerId !== dealerId || !p.sprak.includes(d.language) || (p.repliker && !p.repliker.includes(d.lineId))) continue;
        try {
          const take = await check({ contracts, file: entry.file, declaration: d, dealerId });
          const r = await upload({ client, contracts, take, log });
          rows.push({ fil: path.basename(entry.file), replik: d.lineId, sprak: d.language, sha256: take.sha256, rutor: take.local.frames, ...r });
        } catch (error) {
          rows.push({ fil: path.basename(entry.file), replik: d?.lineId ?? null, sprak: d?.language ?? null, status: 'fel', fel: `${error.code ?? ''} ${error.message}`.trim().slice(0, 300) });
        }
      }
      return rows;
    });

    // 6. Kvittot: resultatet, deklarationerna och bakjournalen som jobbets artefakter.
    const resultat = { schema: 'tal-resultat/1', dealerId, kedja: p.kedja, rost, talbas: 'talkropp', kallor: { grundloop: { videoId: ids.grundloop, sha256: kallor.grundloop.sha256 },
      talkropp: { videoId: ids.talkropp, sha256: kallor.talkropp.sha256 } }, serie, tagningar: uppladdat };
    await journal.artifact('tal-resultat.json', `${JSON.stringify(resultat, null, 2)}\n`, { contentType: 'application/json' });
    for (const name of ['speech_declarations.json', 'bake_journal.json']) {
      const file = path.join(speechDir, name);
      if (fs.existsSync(file)) await journal.artifact(name, fs.readFileSync(file), { contentType: 'application/json' });
    }
    const klara = uppladdat.filter(row => row.status !== 'fel').length, fel = uppladdat.filter(row => row.status === 'fel');
    const ofullstandiga = Object.entries(serie).filter(([, s]) => s.status !== 'klar').map(([sprak, s]) => `${sprak}: ${Object.entries(s.results ?? {}).filter(([, v]) => !String(v).endsWith('.mp4')).map(([line, v]) => `${line} ${String(v).slice(0, 80)}`).join('; ') || s.status}`);
    const godkanda = uppladdat.filter(row => row.review === 'approved'), standard = uppladdat.filter(row => ['satt', 'redan'].includes(row.standard)).length;
    const vantar = klara - godkanda.length, ejKopplade = uppladdat.filter(row => row.standard === 'fel').length;
    const summary = `${klara} tagningar för ${dealerId} ligger i Admin: ${godkanda.length} godkända automatiskt, ${standard} standard i talfacken.`
      + (vantar ? ` ${vantar} väntar på granskning (Admin utan talkedjans automatik).` : '')
      + (ejKopplade ? ` ${ejKopplade} kunde inte kopplas; Sätt som standard i Admin.` : '') + ' Spelborden får dem när spelbordet publiceras.';
    if (fel.length || ofullstandiga.length) {
      await journal.note(summary);
      fail('tal_delvis', [fel.length ? `uppladdning: ${fel.map(row => `${row.fil} ${row.fel}`).join('; ')}` : null, ofullstandiga.length ? `talserien: ${ofullstandiga.join(' · ')}` : null].filter(Boolean).join('. ').slice(0, 900));
    }
    return { summary };
  };
}
