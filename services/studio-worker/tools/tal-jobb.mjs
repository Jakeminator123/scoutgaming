// Talkedjans jobb (typen tal, studio-jobs-contract.mjs) som talköraren (tal-korare.mjs) kör på en dator med NVIDIA-GPU.
// Ett jobb är en klar snabbkedjas dealer: grundloopen och tal-kroppen ur kedjans leverans → Dealer Factorys bank
// (cli.py speech-bank, lokal Docker-GPU, gratis) → talserien per språk (cli.py speech-series --talbas talkropp:
// ElevenLabs-ljud med dealerns röst ur Admin (talRost), betalt, och MuseTalk-bakning lokalt) → tagningarna till Admin (tal-upload.mjs: alternativ, Mät speltid,
// där servern godkänner tagningen automatiskt, och standard i talfacken enligt talkedjans regel i en projektsparning, utan att
// ett språks standarder blandar röster) → kvitto i jobbets journal.
//
// Fabrikens arbetsmapp ligger utanför jobbets tillfälliga mapp (arbetsmapp/dealer_outputs/<dealer>/), så att talseriens
// journal (series_journal.jsonl) överlever ett avbrutet försök: ett ElevenLabs-anrop med okänt utfall skickas aldrig om,
// färdigt ljud och färdiga tagningar återanvänds, och samma bytes laddas aldrig upp två gånger.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { studioJobBlobKey } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { normalizeDealerSpeechProfile } from '../../../packages/presentation/contracts/dealer-speech-profile.mjs';
import { TalError, bindTakeStandards, checkTake, journalVoices, notesVoice, sha256, takesInDir, uploadTake } from './tal-upload.mjs';

const fail = (code, message) => { throw Object.assign(new TalError(code, message), { detail: message }); };
export const TALKROPP_REL = /(?:^|\/)[a-z0-9-]+_vila_talkropp_01\.mp4$/;

/** Rösternas källor i loggen och kvittot; voiceSource är samma källa i cli.py:s resultatrad (dealer_factory/voice.py). */
export const TAL_ROST_KALLOR = Object.freeze({
  jobbet: { text: 'ur jobbet (rost)', voiceSource: 'flag' },
  talprofilen: { text: 'ur dealerns talprofil i Admin', voiceSource: 'profile' },
  forvalet: { text: 'talkörarens förval (--rost eller ELEVENLABS_VOICE_ID): dealern har ingen sparad röst', voiceSource: 'default' },
});

/**
 * Rösten för ett tal-jobb (Jakob 2026-11-10: Mauds repliker gjordes med en annan röst än den hon har i Admin):
 * jobbets uttryckliga rost, annars dealerns sparade talprofil (dealers[].speechProfile.voice, samma röst som det rörliga
 * talet), annars talkörarens förval, bara när dealern saknar sparad röst. En profil hos en annan leverantör än
 * ElevenLabs eller en ogiltig profil stoppar jobbet innan något betalt görs, och likaså en dealer som inte finns i Admin
 * (client.dealer svarar null): det är inte samma sak som en dealer utan röst. Svarar {kalla, voice, args, env}: args går
 * till cli.py speech-series, env bär förvalet som ELEVENLABS_VOICE_ID (så att fabriken själv säger att det är förvalet).
 */
export function talRost({ rost = null, dealer, forval = null, dealerId = dealer?.id } = {}) {
  if (!dealer) fail('tal_dealer_saknas', `Dealern${dealerId ? ` ${dealerId}` : ''} finns inte i Admins projekt (borttagen eller ett annat id). Inget betalt är gjort.`);
  if (rost) return { kalla: 'jobbet', voice: { provider: 'elevenlabs', voiceId: rost }, args: ['--voice-id', rost], env: {} };
  let saved = null;
  if (dealer?.speechProfile) {
    try { saved = normalizeDealerSpeechProfile(dealer.speechProfile).voice; }
    catch { fail('tal_talprofil_ogiltig', `Talprofilen för ${dealer.id} går inte att läsa. Spara dealerns röst i Admin igen; inget betalt är gjort.`); }
  }
  if (saved && saved.provider !== 'elevenlabs') fail('tal_rost_leverantor', `${dealer.id} har sin röst hos ${saved.provider}; talserien gör bara ElevenLabs-ljud. Spara en ElevenLabs-röst i Admin eller köa talet med rost. Inget betalt är gjort.`);
  if (saved) return { kalla: 'talprofilen', voice: saved, args: ['--voice-profile', JSON.stringify(saved)], env: {} };
  if (forval) return { kalla: 'forvalet', voice: { provider: 'elevenlabs', voiceId: forval }, args: [], env: { ELEVENLABS_VOICE_ID: forval } };
  return fail('tal_rost_saknas', `Ingen röst för ${dealer?.id ?? 'dealern'}: spara dealerns röst i Admin, köa talet med rost eller ge talköraren --rost/ELEVENLABS_VOICE_ID.`);
}

/** Loggens och journalens rad om rösten. */
export function talRostRad(val, voice = val.voice) {
  return `Röst: ${voice.provider ?? 'elevenlabs'} ${voice.voiceId}${voice.modelId ? ` · ${voice.modelId}` : ''}${voice.language ? ` · språk ${voice.language}` : ''} · ${TAL_ROST_KALLOR[val.kalla].text}`;
}

/** Samma röst och modell (en tagning ur bakjournalen mot jobbets röst); okänt räknas inte som avvikande. */
const sammaRost = (a, b) => !a || !b || (a.voiceId === b.voiceId && (!a.modelId || !b.modelId || a.modelId === b.modelId));
/** Bevisat samma röst: en okänd röst räknas som en annan (standarderna, blandadeRoster). */
const kandSammaRost = (a, b) => Boolean(a?.voiceId && b?.voiceId) && sammaRost(a, b);

/**
 * Talfackens standarder på ett språk blandar aldrig röster (granskningen av #1267): körningens nya kopplingar på ett språk
 * hålls ('hålls', bindTakeStandards hold) om någon standard på språket efter kopplingarna fortfarande är en tagning med en
 * annan eller okänd röst, till exempel en replik som den här körningen inte hann göra om. När alla repliker har den nya
 * rösten kopplas de tillsammans. En tagnings röst står i postens anteckning (tal-upload.mjs takeNotes) eller, för en äldre
 * post, i bakjournalen (journalRoster: sha256 → röst). Tysta gester, underkända och borttagna klipp räknas inte. Svarar
 * {held: [videoId], saknas: {språk: [{replik, rost}]}}.
 */
export function blandadeRoster({ contracts: C, dealerId, next, videos, outcome, rost, journalRoster = new Map() }) {
  const byId = new Map(videos.map(video => [video.id, video]));
  const nya = new Map();
  for (const [videoId, result] of outcome) {
    const language = byId.get(videoId)?.classification?.recordedSpeech?.language;
    if (result === 'satt' && language) nya.set(language, [...(nya.get(language) ?? []), videoId]);
  }
  const held = [], saknas = {};
  for (const [language, ids] of nya) {
    const andra = [];
    for (const situation of C.SPEECH_SLOT_IDS) {
      let standard = null;
      try { standard = C.speechSlotStandard(next, dealerId, C.speechSlotEventId(situation), situation); } catch { standard = null; }
      const video = standard ? byId.get(standard.videoGenerationId) : null, speech = video?.classification?.recordedSpeech;
      if (!speech || video.deletion || video.archived === true || video.classification.archived === true || video.classification.silentGesture === true
        || speech.language !== language || speech.review?.status === 'rejected') continue;
      const voice = notesVoice(video.classification.notes) ?? journalRoster.get(video.sha256) ?? null;
      if (!kandSammaRost(voice, rost)) andra.push({ replik: situation, rost: voice?.voiceId ?? null });
    }
    if (andra.length) { held.push(...ids); saknas[language] = andra; }
  }
  return { held, saknas };
}

/**
 * Rösten för köns jobb i talkörarens torrkörning (gratis: en inloggning och en läsning av projektet i Admin), samma val
 * som jobbet gör (talRost). Svarar Map jobb-id → raden "Röst: … · ur …", eller varför rösten inte kan läsas än.
 */
export async function torrkorningensRoster({ rows, client, forval = null }) {
  const out = new Map(), dealers = new Map();
  let admin = null;
  if (rows.length) {
    try { await client.signIn(); } catch (error) { admin = `Admin gick inte att läsa (${error.code ?? error.status ?? ''} ${error.message})`.slice(0, 200); }
  }
  for (const row of rows) {
    const { namn, rost = null } = row.payload;
    try {
      if (admin) {
        out.set(row.id, rost ? `${talRostRad({ kalla: 'jobbet', voice: { provider: 'elevenlabs', voiceId: rost } })}; ${admin}` : `Röst: läses ur dealerns talprofil när jobbet körs; ${admin}`);
        continue;
      }
      if (!dealers.has(namn)) dealers.set(namn, await client.dealer(namn));
      out.set(row.id, talRostRad(talRost({ rost, dealer: dealers.get(namn), dealerId: namn, forval })));
    } catch (error) {
      out.set(row.id, `Röst: STOPP ${error.code ?? ''} ${error.message}`.slice(0, 300));
    }
  }
  return out;
}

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

/** cli.py:s STOPP-rad (stderr), annars utdatans sista rad. */
const stopRad = r => {
  const rows = `${r.stderr ?? ''}\n${r.stdout ?? ''}`.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return (rows.find(line => line.startsWith('STOPP:'))?.slice(6).trim() ?? rows.at(-1) ?? `cli.py slutade med ${r.code}`).slice(0, 600);
};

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
 * (arbetsmapp utanför jobbets tillfälliga mapp), rost (talkörarens förval: bara när varken jobbet eller dealerns
 * talprofil har en röst, talRost), elevenlabsKey, wslDistro, log.
 */
export function createTalKind({ jobBlob, chainJobs, client, contracts, python, dealerFactory, workRoot, rost: rostForval = null, elevenlabsKey = '',
  wslDistro = 'Ubuntu', run = runPython, check = checkTake, upload = uploadTake, bind = bindTakeStandards, log = () => {} }) {
  return async function runTal({ job, journal, signal }) {
    const p = job.payload, dealerId = p.namn;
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

    // 2. Klippens video-id i Admin (importen registrerade dem; tal-kroppen som manuell vilovariant) och rösten:
    // jobbets rost, annars dealerns sparade talprofil, annars talkörarens förval (talRost). Raden om rösten står i loggen
    // och journalen innan något körs.
    const { rostVal, ...ids } = await journal.step('admin', 'Klippens id och dealerns röst i Admin', async () => {
      await client.signIn();
      const videos = await client.videos();
      const find = row => videos.find(v => v.sha256 === row.sha256 && v.classification?.dealerId === dealerId && v.classification?.eventId === 'idle.ready');
      const grundloop = find(kallor.grundloop), talkropp = find(kallor.talkropp);
      if (!grundloop) fail('tal_grundloop_inte_i_admin', `Grundloopen ${kallor.grundloop.sha256.slice(0, 12)} finns inte hos ${dealerId} i Admin.`);
      if (!talkropp) fail('tal_talkropp_inte_i_admin', `Tal-kroppen ${kallor.talkropp.sha256.slice(0, 12)} finns inte hos ${dealerId} i Admin (importen lade inte in den).`);
      // En dealer som inte finns (null) stoppar här, före banken och allt betalt (tal_dealer_saknas), också med jobbets rost.
      const val = talRost({ rost: p.rost ?? null, dealer: await client.dealer(dealerId), dealerId, forval: rostForval });
      log(talRostRad(val));
      await journal.note(talRostRad(val));
      return { grundloop: grundloop.id, talkropp: talkropp.id, rostVal: val };
    });

    // 3. Banken (en gång per dealer och källset; lokal Docker-GPU, gratis).
    await journal.step('bank', 'Talbanken på grafikkortet (gratis)', async () => {
      const r = await cli(['speech-bank', '--out', outRoot, '--name', dealerId, '--admin-id', dealerId, '--idle', kallor.grundloop.file, '--idle-video-id', ids.grundloop,
        '--rest-frame', '0', '--talkropp', kallor.talkropp.file, '--talkropp-video-id', ids.talkropp, '--wsl-distro', wslDistro], { label: 'bank' });
      if (r.code === 3) fail('tal_ingen_gpu', 'Ingen GPU för bankförberedelsen (Docker/WSL/NVIDIA). Inget betalt är gjort.');
      if (r.code === 4) fail('tal_worker_image', stopRad(r));
      if (r.code !== 0) fail('tal_bank_fel', `speech-bank slutade med ${r.code}: ${(r.stderr || r.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`);
    });

    // 4. Talserien per språk: först planen (gratis), PLAN i journalen, sedan det betalda svepet.
    const serie = {};
    const seriesJournal = path.join(dealerDir, 'generated', 'speech-runpod', 'series_journal.jsonl');
    // Rösten som fabriken faktiskt använder (cli.py:s resultatrad voice/voiceSource); null tills planen lästs.
    let rost = null;
    for (const sprak of p.sprak) {
      serie[sprak] = await journal.step(`tal-${sprak}`, `Repliker på ${sprak === 'sv' ? 'svenska' : 'engelska'}`, async () => {
        const args = ['speech-series', '--out', outRoot, '--name', dealerId, '--admin-id', dealerId, '--language', sprak, ...rostVal.args, '--talbas', 'talkropp',
          '--wsl-distro', wslDistro, ...(p.repliker ? ['--lines', ...p.repliker] : [])];
        const plan = await cli(args, { env: rostVal.env, label: `plan ${sprak}` });
        const planned = lastJson(plan.stdout);
        if (plan.code === 3) fail('tal_ingen_gpu', 'Ingen GPU att baka på. Inget betalt är gjort.');
        // Imagen saknas eller har en annan release än jobben binds till (LocalDocker.check): bakningen skulle neka varje
        // replik först efter att ElevenLabs fått betalt.
        if (plan.code === 4) fail('tal_worker_image', stopRad(plan));
        if (!planned || ![0, 1].includes(plan.code)) fail('tal_plan_fel', `speech-series (plan) slutade med ${plan.code}: ${(plan.stderr || plan.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`);
        // Fabriken ska ha valt samma röst ur samma källa som jobbet; annars betalas ingenting.
        if (planned.voice?.voiceId !== rostVal.voice.voiceId || planned.voiceSource !== TAL_ROST_KALLOR[rostVal.kalla].voiceSource
          || (rostVal.voice.modelId && planned.voice.modelId !== rostVal.voice.modelId)) {
          fail('tal_rost_avviker', `Fabriken valde rösten ${planned.voice?.voiceId ?? 'okänd'} (${planned.voiceSource ?? 'okänd källa'}), jobbet ${rostVal.voice.voiceId} ${TAL_ROST_KALLOR[rostVal.kalla].text}. Inget betalt är gjort.`);
        }
        rost = { ...planned.voice, kalla: rostVal.kalla };
        if (planned.status === 'klar') return { status: 'klar', characters: 0, results: {} };
        const chars = planned.elevenlabsCharacters ?? 0, since = new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
        await journal.plan({ step: `tal-${sprak}`, model: 'elevenlabs', job: `tal-${sprak}`,
          note: `${chars} ElevenLabs-tecken (röst ${rost.voiceId} ${rost.modelId}, ${rostVal.kalla === 'talprofilen' ? 'dealerns talprofil' : rostVal.kalla === 'jobbet' ? 'jobbets rost' : 'förvalet'}) för ${planned.lines - planned.done} repliker; bakning ${planned.bakes} jobb lokalt (gratis)${planned.blocked?.length ? `; osäkra, skickas inte om: ${planned.blocked.join(', ')}` : ''}` });
        const paid = await cli([...args, '--pay-elevenlabs'], { env: { ...rostVal.env, ELEVENLABS_API_KEY: elevenlabsKey }, label: sprak });
        const result = lastJson(paid.stdout);
        const spent = spentCharacters(seriesJournal, { language: sprak, since });
        await journal.paid({ step: `tal-${sprak}`, model: 'elevenlabs', job: `tal-${sprak}`,
          note: `${spent.characters} ElevenLabs-tecken skickade (${spent.ok.length} repliker)${spent.uncertain.length ? `; okänt utfall, skickas inte om: ${spent.uncertain.join(', ')}` : ''}`,
          ...(spent.uncertain.length ? { error: `osäkra ElevenLabs-anrop: ${spent.uncertain.join(', ')}` } : {}) });
        if (!result) fail('tal_serie_fel', `speech-series slutade med ${paid.code} utan resultat: ${(paid.stderr || paid.stdout).trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)}`);
        // copy: fabrikens daterade kopia av speech-runpod före ett röstbyte (speech_series.backup_before_voice_change).
        return { status: result.status, characters: spent.characters, results: result.results ?? {}, blocked: result.blocked ?? [], ...(result.copy ? { kopia: result.copy } : {}) };
      });
    }

    // 5. Tagningarna till Admin: alternativ, speltid mätt (servern godkänner automatiskt), sedan standard i talfacken för
    // alla i en projektsparning (bindTakeStandards), och inte på ett språk där standarderna då skulle blanda röster.
    const speechDir = path.join(dealerDir, 'generated', 'speech-runpod');
    const { tagningar: uppladdat, standardHalls } = await journal.step('uppladdning', 'Tagningarna till Admin (godkänns automatiskt och kopplas i talfacken)', async () => {
      const rows = [];
      for (const entry of takesInDir(speechDir)) {
        const d = entry.declaration;
        if (d?.dealerId !== dealerId || !p.sprak.includes(d.language) || (p.repliker && !p.repliker.includes(d.lineId))) continue;
        // En äldre tagning med en annan röst (en replik som inte gjordes om i den här körningen) laddas aldrig upp.
        if (!sammaRost(entry.voice, rost ?? rostVal.voice)) {
          rows.push({ fil: path.basename(entry.file), replik: d.lineId, sprak: d.language, status: 'annan-rost', rost: entry.voice?.voiceId ?? null });
          log(`  ${path.basename(entry.file)}: gjord med rösten ${entry.voice?.voiceId}, inte ${(rost ?? rostVal.voice).voiceId}; laddas inte upp`);
          continue;
        }
        try {
          // Rösten ur bakjournalen följer med till postens anteckning (tal-upload.mjs uploadTake).
          const take = await check({ contracts, file: entry.file, declaration: d, dealerId, voice: entry.voice ?? null });
          const r = await upload({ client, contracts, take, bind: false, log });
          rows.push({ fil: path.basename(entry.file), replik: d.lineId, sprak: d.language, sha256: take.sha256, rutor: take.local.frames,
            rost: entry.voice?.voiceId ?? null, ...r });
        } catch (error) {
          rows.push({ fil: path.basename(entry.file), replik: d?.lineId ?? null, sprak: d?.language ?? null, status: 'fel', fel: `${error.code ?? ''} ${error.message}`.trim().slice(0, 300) });
        }
      }
      // Standarden: en sparning för alla godkända tagningar. En röst som skiljer sig från språkets befintliga standarder tar
      // dem bara när alla repliker på språket har den nya rösten (blandadeRoster); annars ligger de nya tagningarna i Admin
      // utan att vara standard, och resultatet säger vilka repliker som saknar rösten.
      const ids = rows.filter(row => row.id && row.review === 'approved').map(row => row.id);
      let halls = {};
      if (ids.length) {
        const journalRoster = journalVoices(speechDir), jobbetsRost = rost ?? rostVal.voice;
        try {
          const outcome = await bind({ client, contracts, dealerId, videoIds: ids, log,
            hold: ctx => { const r = blandadeRoster({ ...ctx, contracts, dealerId, rost: jobbetsRost, journalRoster }); halls = r.saknas; return r.held; } });
          for (const row of rows) if (outcome.has(row.id)) row.standard = outcome.get(row.id);
        } catch (error) {
          for (const row of rows) if (ids.includes(row.id)) row.standard = 'fel';
          log(`  standarden kunde inte sättas: ${error.code ?? error.status ?? ''} ${error.message}`);
        }
        for (const [sprak, andra] of Object.entries(halls)) {
          log(`  standarden på ${sprak} hålls: ${andra.map(row => `${row.replik} (${row.rost ?? 'okänd röst'})`).join(', ')} har inte rösten ${jobbetsRost.voiceId} än`);
        }
      }
      return { tagningar: rows, standardHalls: halls };
    });

    // 6. Kvittot: resultatet (rösten {provider, voiceId, modelId, language?, settings, kalla}), deklarationerna och
    // bakjournalen som jobbets artefakter.
    // standardHalls: {språk: [{replik, rost}]}, standarderna som ännu har en annan eller okänd röst, när körningens nya
    // tagningar på språket därför inte blev standard.
    const resultat = { schema: 'tal-resultat/1', dealerId, kedja: p.kedja, rost: rost ?? { ...rostVal.voice, kalla: rostVal.kalla }, talbas: 'talkropp',
      kallor: { grundloop: { videoId: ids.grundloop, sha256: kallor.grundloop.sha256 }, talkropp: { videoId: ids.talkropp, sha256: kallor.talkropp.sha256 } }, serie, tagningar: uppladdat, standardHalls };
    await journal.artifact('tal-resultat.json', `${JSON.stringify(resultat, null, 2)}\n`, { contentType: 'application/json' });
    for (const name of ['speech_declarations.json', 'bake_journal.json']) {
      const file = path.join(speechDir, name);
      if (fs.existsSync(file)) await journal.artifact(name, fs.readFileSync(file), { contentType: 'application/json' });
    }
    const klara = uppladdat.filter(row => !['fel', 'annan-rost'].includes(row.status)).length, fel = uppladdat.filter(row => row.status === 'fel');
    const ofullstandiga = Object.entries(serie).filter(([, s]) => s.status !== 'klar').map(([sprak, s]) => `${sprak}: ${Object.entries(s.results ?? {}).filter(([, v]) => !String(v).endsWith('.mp4')).map(([line, v]) => `${line} ${String(v).slice(0, 80)}`).join('; ') || s.status}`);
    const godkanda = uppladdat.filter(row => row.review === 'approved'), standard = uppladdat.filter(row => ['satt', 'redan'].includes(row.standard)).length;
    const vantar = klara - godkanda.length, ejKopplade = uppladdat.filter(row => row.standard === 'fel').length;
    const andraRoster = uppladdat.filter(row => row.status === 'annan-rost').length;
    const halls = Object.entries(standardHalls).map(([sprak, andra]) => `${uppladdat.filter(row => row.standard === 'hålls' && row.sprak === sprak).length} nya på ${sprak} väntar tills `
      + `${andra.map(row => `${row.replik} (${row.rost ?? 'okänd röst'})`).join(', ')} också har rösten ${(rost ?? rostVal.voice).voiceId}`);
    const summary = `${klara} tagningar för ${dealerId} ligger i Admin: ${godkanda.length} godkända automatiskt, ${standard} standard i talfacken.`
      + (vantar ? ` ${vantar} väntar på granskning (Admin utan talkedjans automatik).` : '')
      + (ejKopplade ? ` ${ejKopplade} kunde inte kopplas; Sätt som standard i Admin.` : '')
      + (halls.length ? ` Standarden hålls så att rösterna inte blandas: ${halls.join('; ')} (kör talet igen för dem).` : '')
      + (andraRoster ? ` ${andraRoster} äldre tagningar med en annan röst laddades inte upp.` : '')
      + Object.values(serie).filter(s => s.kopia).map(s => ` De gamla tagningarna och ljuden ligger kvar i ${s.kopia}.`).join('') + ' Spelborden får dem när spelbordet publiceras.';
    if (fel.length || ofullstandiga.length) {
      await journal.note(summary);
      fail('tal_delvis', [fel.length ? `uppladdning: ${fel.map(row => `${row.fil} ${row.fel}`).join('; ')}` : null, ofullstandiga.length ? `talserien: ${ofullstandiga.join(' · ')}` : null].filter(Boolean).join('. ').slice(0, 900));
    }
    return { summary };
  };
}
