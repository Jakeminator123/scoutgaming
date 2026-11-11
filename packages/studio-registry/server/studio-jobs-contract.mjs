// Studio-jobb: kontraktet som Studio-API:t (apps/admin/lib/studio-jobs-api.mjs) och workern
// (services/studio-worker) delar. Kön är tabellerna croupier_studio.studio_jobs och
// studio_job_cancellations (migrering 025); journal och artefakter ligger i privat Blob under
// croupier/jobs/<id>/. Inget I/O här, och den enda importen är grannfilen snabb-omgor.mjs (omgörningens klipp, också utan
// I/O; den läser klippnivåerna i packages/presentation/contracts/clip-tiers.mjs, ren data). Workerns image kopierar hela
// packages/studio-registry/server/ och packages/presentation/.
//
// Blob-nycklarna under croupier/jobs/ är arbetsmaterial, aldrig produktens material:
// validatePrivateMedia (private-media-contract.mjs) godtar bara croupier/media/ och de äldre
// videos/zones-vägarna, så Studio och spelmotorn kan varken publicera, spela upp eller radera dem
// som media. Ett jobb som ska bli material laddas upp i Admin som allt annat.

import { omgorFilmbank, omgorKlipp, omgorOmfattning } from './snabb-omgor.mjs';

export class StudioJobError extends Error {
  constructor(code, statusCode = 400, detail = null) {
    super(code);
    this.name = 'StudioJobError';
    this.code = code;
    this.statusCode = statusCode;
    if (detail !== null) this.detail = String(detail).slice(0, 300);
  }
}
const invalid = detail => { throw new StudioJobError('studio_job_invalid', 400, detail); };

export const STUDIO_JOB_STATUSES = Object.freeze(['queued', 'running', 'succeeded', 'failed', 'cancelled']);
export const STUDIO_JOB_TERMINAL = Object.freeze(['succeeded', 'failed', 'cancelled']);
export const STUDIO_JOB_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const STUDIO_JOB_KIND = /^[a-z][a-z0-9-]{0,39}$/;
export const STUDIO_WORKER_ID = /^[A-Za-z0-9._:-]{1,128}$/;
/** Största tillåtna payload och progress som kanonisk JSON (samma gräns som CHECK i 025). */
export const STUDIO_JOB_PAYLOAD_LIMIT = 16384;
export const STUDIO_JOB_PROGRESS_LIMIT = 16384;
export const STUDIO_JOB_ERROR_LIMIT = 2000;
/** Hur många jobb listan i Studio-API:t visar, nyast först. */
export const STUDIO_JOB_LIST_LIMIT = 50;

export const isStudioJobId = value => typeof value === 'string' && STUDIO_JOB_ID.test(value);
export const isStudioJobTerminal = status => STUDIO_JOB_TERMINAL.includes(status);

// Sorterade nycklar och ingen odefinierad eller icke-ändlig data: samma bytes i API, kö och journal.
export function canonicalJobJson(value) {
  const walk = item => {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return item;
    if (typeof item === 'number') { if (!Number.isFinite(item)) invalid('Ogiltigt tal.'); return item; }
    if (Array.isArray(item)) return item.map(walk);
    if (typeof item === 'object' && Object.getPrototypeOf(item) === Object.prototype) {
      return Object.fromEntries(Object.keys(item).sort().map(key => {
        if (item[key] === undefined) invalid('Odefinierat värde.');
        return [key, walk(item[key])];
      }));
    }
    return invalid('Ogiltig JSON.');
  };
  return JSON.stringify(walk(value));
}

const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.getPrototypeOf(value) === Object.prototype;
const exactKeys = (value, required, optional = []) => plainObject(value)
  && required.every(key => Object.hasOwn(value, key))
  && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const text = (value, max) => typeof value === 'string' && value.trim() === value && value.length >= 1 && value.length <= max
  && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value);
const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

// Jobbtyperna. maxAttempts räknar varje start (en krasch är ett försök); leaseSeconds är hur länge
// ett körande jobb får vara utan livstecken innan det räknas som avbrutet; timeoutSeconds är hur
// länge workern låter ett försök köra innan den avbryter det. Ett betalt jobb ska ha
// maxAttempts 1: workern startar då aldrig om det av sig själv, och journalens PLAN/BETALT visar
// vad som redan har betalats innan någon köar det igen.
//
// Adapterpunkt: en ny jobbtyp är en rad här (validering av payload, försök och lease) och en modul i
// services/studio-worker/kinds/ som registreras i kinds/index.mjs; se workerns README.
export const STUDIO_JOB_KINDS = Object.freeze({
  // Gratis rökprov för kedjan API → kö → worker → Blob: inga anrop utanför Neon och Blob.
  echo: Object.freeze({
    label: 'Eko (prov)',
    maxAttempts: 3,
    leaseSeconds: 300,
    timeoutSeconds: 120,
    paid: false,
    validate(payload) {
      if (!exactKeys(payload, ['message'], ['steps', 'delayMs'])) invalid('Eko tar message och valfria steps och delayMs.');
      if (!text(payload.message, 500)) invalid('message ska vara 1–500 tecken.');
      if (payload.steps !== undefined && !integer(payload.steps, 1, 5)) invalid('steps ska vara 1–5.');
      if (payload.delayMs !== undefined && !integer(payload.delayMs, 0, 10_000)) invalid('delayMs ska vara 0–10000.');
      return { message: payload.message, steps: payload.steps ?? 1, delayMs: payload.delayMs ?? 0 };
    },
  }),
  // Snabbläget: en beskrivning blir ett dealer-rum-paket, ett steg per jobb (services/studio-worker/
  // pipelines/snabblage). steg 'plan' tar beskrivningarna och skriver planen (gratis); övriga steg kräver
  // en aktuell plan. Betalda steg skickar bara med send: true; utan planeras jobben (request.json).
  // Betalt: aldrig automatisk omstart, och ett avbrutet försök räknas som betalt tills journalen visar annat.
  snabblage: Object.freeze({
    label: 'Snabbläge',
    maxAttempts: 1,
    leaseSeconds: 900,
    timeoutSeconds: 4 * 3600,
    paid: true,
    validate(payload) {
      if (!exactKeys(payload, ['namn', 'steg'], ['send', 'indata', 'val', 'tvinga', 'klipp', 'filmbank'])) invalid('Snabbläget tar namn, steg och valfria send, indata, val, tvinga, klipp och filmbank.');
      if (typeof payload.namn !== 'string' || !/^[a-z][a-z0-9-]{1,38}$/.test(payload.namn)) invalid('namn ska vara gemener, siffror och bindestreck (2–39 tecken).');
      if (!SNABBLAGE_STEPS.includes(payload.steg)) invalid(`steg ska vara ett av ${SNABBLAGE_STEPS.join(', ')}.`);
      if (payload.send !== undefined && typeof payload.send !== 'boolean') invalid('send ska vara sant eller falskt.');
      if ((payload.steg === 'plan') !== (payload.indata !== undefined)) invalid('indata hör till steget plan, och bara dit.');
      const result = { namn: payload.namn, steg: payload.steg, send: payload.send === true, val: {}, tvinga: [] };
      if (payload.indata !== undefined) result.indata = snabblageIndata(payload.indata);
      if (payload.val !== undefined) {
        if (!plainObject(payload.val) || Object.keys(payload.val).length > 20
          || Object.entries(payload.val).some(([key, value]) => !/^[a-z0-9][a-z0-9-]{0,39}$/.test(key) || typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,19}$/.test(value))) invalid('val ska vara {steg eller zon: kandidat}.');
        result.val = { ...payload.val };
      }
      if (payload.tvinga !== undefined) {
        if (!Array.isArray(payload.tvinga) || new Set(payload.tvinga).size !== payload.tvinga.length
          || payload.tvinga.some(value => !SNABBLAGE_FORCE.includes(value))) invalid(`tvinga godtar bara ${SNABBLAGE_FORCE.join(', ')}.`);
        result.tvinga = [...payload.tvinga];
      }
      // omgor gör om enskilda klipp för en dealer som redan finns (grundloopen, ett blockklipp, till och från bord eller en
      // vilovariant, som också kan vara ny), och bara dit hör klipp.
      if ((payload.steg === 'omgor') !== (payload.klipp !== undefined)) invalid('klipp hör till steget omgor, och omgor kräver klipp.');
      // filmbank: kedjans filmbank (Standard 2, astrid2) för omgörningen, så att blockens innehåll prövas mot rätt bank;
      // utan fältet PAOW (en kedja från före Standard 2). Workern prövar mot kedjans sparade bank och nekar en annan.
      if (payload.filmbank !== undefined && (payload.steg !== 'omgor' || !omgorFilmbank(payload.filmbank) || payload.filmbank === 'paow')) invalid('filmbank hör till steget omgor och är astrid2 (utan fältet: paow).');
      if (payload.klipp !== undefined) {
        // snabb-omgor.mjs omgorKlipp: 1–8 olika kända klipp, och inget helt block tillsammans med ett av dess egna klipp.
        if (!omgorKlipp(payload.klipp, { filmbank: payload.filmbank ?? 'paow' })) invalid('klipp ska vara 1–8 olika av grundloop, tillbord, gest, talkropp, pos1–pos7 och posdealer (med -i, -v eller -iv), hole, hole-i, flip, vila_till_redo, redo_till_vila, beteende:<blinkar, kliar-huvud, blick, nickar eller ler>, vantbit:<1–3> och ett av filmbankens block (block:block_01–05 i PAOW, block:block_01–10 i Standard 2), och ett helt block inte tillsammans med ett av dess egna klipp; eller ensamt niva:utokad (påfyllningen till Utökad).');
        result.klipp = [...payload.klipp];
        if (payload.filmbank !== undefined) result.filmbank = payload.filmbank;
      }
      return result;
    },
  }),
  // Snabbjobbet (/studio/snabb): en dealer ur ett foto och/eller en beskrivning, som en kedja av jobb med ett
  // steg per jobb (packages/studio-registry/server/snabb-chain.mjs). Bara Studio-servern köar kedjan. Varje jobb
  // bär kedjans id, sitt nummer och `efter` (föregående jobb): workern hämtar ett jobb först när det i `efter`
  // har lyckats, och städningen avbryter de köade stegen efter ett steg som misslyckats eller avbrutits
  // (services/studio-worker/lib/queue.mjs). En worker som inte känner typen lämnar jobben köade, så ordningen
  // håller även under en deploy. Betalt som snabbläget: ett försök, aldrig automatisk omstart. `tak` är
  // kedjans godkända tak i credits (lib/snabb-api.mjs); workern nekar ett betalt steg över det.
  snabb: Object.freeze({
    label: 'Snabbjobb',
    // Köas bara av snabbjobbets väg (apps/admin/lib/snabb-api.mjs), som bygger kedjan och taket själv;
    // den allmänna POST /admin-app/api/jobs nekar typen.
    direct: false,
    maxAttempts: 1,
    leaseSeconds: 900,
    timeoutSeconds: 4 * 3600,
    paid: true,
    validate(payload) {
      if (!exactKeys(payload, ['kedja', 'nr', 'efter', 'steg', 'namn', 'etikett', 'prov'], ['beskrivning', 'foto', 'tak', 'omfattning'])) invalid('Snabbjobbet tar kedja, nr, efter, steg, namn, etikett, prov och för steget valfria beskrivning, foto, omfattning och tak.');
      if (!isStudioJobId(payload.kedja)) invalid('kedja ska vara ett jobb-id.');
      if (!integer(payload.nr, 1, 40)) invalid('nr ska vara 1–40.');
      if (!SNABB_STEPS.includes(payload.steg)) invalid(`steg ska vara ett av ${SNABB_STEPS.join(', ')}.`);
      if (!(payload.efter === null || isStudioJobId(payload.efter)) || (payload.steg === 'plan') !== (payload.efter === null)) invalid('efter är föregående jobb; bara planen saknar det.');
      if (typeof payload.namn !== 'string' || !/^[a-z][a-z0-9-]{1,38}$/.test(payload.namn) || /--|-$/.test(payload.namn)) invalid('namn ska vara gemener, siffror och enkla bindestreck (2–39 tecken).');
      if (!text(payload.etikett, 80)) invalid('etikett ska vara 1–80 tecken.');
      if (typeof payload.prov !== 'boolean') invalid('prov ska vara sant eller falskt.');
      const plan = payload.steg === 'plan';
      if (!plan && (payload.beskrivning !== undefined || payload.foto !== undefined || payload.omfattning !== undefined)) invalid('beskrivning, foto och omfattning hör till steget plan.');
      // omfattning: klippnivån som planen gör (packages/presentation/contracts/clip-tiers.mjs); utan fältet utokad.
      if (payload.omfattning !== undefined && !omgorOmfattning(payload.omfattning)) invalid('omfattning ska vara grund eller utokad.');
      if (plan && payload.tak !== undefined) invalid('tak hör till stegen efter planen.');
      if (!plan && !integer(payload.tak, 0, 100_000)) invalid('tak ska vara 0–100000 credits.');
      if (payload.beskrivning !== undefined && !text(payload.beskrivning, 2000)) invalid('beskrivning ska vara 1–2000 tecken.');
      if (payload.foto !== undefined && !snabbFoto(payload.foto)) invalid('foto ska vara {jobb, sha256, size, typ}.');
      if (plan && payload.beskrivning === undefined && payload.foto === undefined) invalid('Planen behöver ett foto eller en beskrivning.');
      return Object.fromEntries(Object.keys(payload).sort().map(key => [key, key === 'foto' ? { ...payload.foto } : payload[key]]));
    },
  }),
  // Talkedjan: dealerns bakade talklipp (ElevenLabs-röst, MuseTalk-mun på dealerns tal-kropp) för en klar snabbkedja.
  // Köas bara av snabbjobbets väg (POST /admin-app/api/jobs/snabb/<kedja>/tal) med `efter` = kedjans lyckade import, och
  // körs aldrig av Render-workern (den har ingen GPU och känner inte typen, så jobbet ligger köat): talköraren på en
  // dator med NVIDIA-GPU (services/studio-worker/tools/tal-korare.mjs) hämtar det ur samma kö. Betalt (ElevenLabs):
  // ett försök, aldrig automatisk omstart. Tagningarna laddas upp som alternativ med granskning pending; jobbet
  // godkänner aldrig tal och sätter aldrig standard.
  tal: Object.freeze({
    label: 'Tal',
    direct: false,
    // Körs bara av en talkörare med GPU (aldrig Render-workern, WORKER_KINDS i services/studio-worker/kinds/index.mjs).
    gpu: true,
    maxAttempts: 1,
    leaseSeconds: 900,
    timeoutSeconds: 6 * 3600,
    paid: true,
    validate(payload) {
      if (!exactKeys(payload, ['kedja', 'efter', 'namn', 'sprak'], ['rost', 'repliker'])) invalid('Talet tar kedja, efter, namn, sprak och valfria rost och repliker.');
      if (!isStudioJobId(payload.kedja) || !isStudioJobId(payload.efter)) invalid('kedja och efter ska vara jobb-id.');
      if (typeof payload.namn !== 'string' || !/^[a-z][a-z0-9-]{1,38}$/.test(payload.namn)) invalid('namn ska vara dealerns id.');
      if (!Array.isArray(payload.sprak) || !payload.sprak.length || new Set(payload.sprak).size !== payload.sprak.length
        || payload.sprak.some(value => !STUDIO_TAL_SPRAK.includes(value))) invalid(`sprak ska vara ${STUDIO_TAL_SPRAK.join(' och/eller ')}.`);
      if (payload.rost !== undefined && (typeof payload.rost !== 'string' || !/^[A-Za-z0-9]{8,64}$/.test(payload.rost))) invalid('rost ska vara ett ElevenLabs röst-id.');
      if (payload.repliker !== undefined && (!Array.isArray(payload.repliker) || !payload.repliker.length || payload.repliker.length > 20
        || new Set(payload.repliker).size !== payload.repliker.length || payload.repliker.some(value => typeof value !== 'string' || !/^[a-z][a-z0-9]{1,29}$/.test(value)))) invalid('repliker ska vara 1–20 olika replik-id.');
      return Object.fromEntries(Object.keys(payload).sort().map(key => [key, Array.isArray(payload[key]) ? [...payload[key]] : payload[key]]));
    },
  }),
  // Talbanken: dealerns förberedelse för rörligt tal (läppsynk) ur vilan, skoövergångarna och givklippen, byggd i molnet. Köas bara av
  // Admins väg (POST /admin-app/api/jobs/talbank/<dealer>, apps/admin/lib/talbank-route.mjs), som väljer klippen ur dealerns
  // publicerade medier. Render-workern bygger CPU-poolen, låter endpointen göra op "prep" (RunPod, betalt) och lämnar
  // banken till Admin (POST /admin-app/api/jobs/<id>/talbank), som kontrollerar den och sparar dealers[].movingSpeech.
  // Ett försök, aldrig automatisk omstart; ett misslyckat eller avbrutet jobb lämnar dealern oförändrad. endpointId är dealerns
  // GPU-plats när jobbet köades (bara en uppgift): workern bygger på platsen som Admin svarar med när jobbet körs, och en dealer
  // utan plats får ingen bank. efter (valfri) är jobbet som ska ha lyckats först: GPU-platsen i Sätt upp tal (tal-route.mjs).
  talbank: Object.freeze({
    label: 'Talbank',
    direct: false,
    maxAttempts: 1,
    leaseSeconds: 900,
    timeoutSeconds: 3600,
    paid: true,
    validate(payload) {
      if (!exactKeys(payload, ['dealerId', 'clips', 'rest', 'endpointId'], ['efter'])) invalid('Talbanken tar dealerId, clips, rest, endpointId och valfri efter.');
      if (typeof payload.dealerId !== 'string' || !TALBANK_DEALER.test(payload.dealerId)) invalid('dealerId ska vara dealerns id.');
      if (!Array.isArray(payload.clips) || !payload.clips.length || payload.clips.length > STUDIO_TALBANK_MAX_CLIPS
        || new Set(payload.clips).size !== payload.clips.length || payload.clips.some(id => !TALBANK_VIDEO.test(id ?? ''))) invalid(`clips ska vara 1–${STUDIO_TALBANK_MAX_CLIPS} olika video-id.`);
      if (!exactKeys(payload.rest, ['videoId', 'frame']) || !payload.clips.includes(payload.rest.videoId) || !integer(payload.rest.frame, 0, 599)) invalid('rest ska vara {videoId, frame} i ett av klippen.');
      if (!(payload.endpointId === null || (typeof payload.endpointId === 'string' && STUDIO_TALBANK_ENDPOINT.test(payload.endpointId)))) invalid('endpointId ska vara en endpoint eller null.');
      if (!(payload.efter === undefined || payload.efter === null || isStudioJobId(payload.efter))) invalid('efter ska vara ett jobb-id eller null.');
      return { dealerId: payload.dealerId, clips: [...payload.clips].sort(), rest: { videoId: payload.rest.videoId, frame: payload.rest.frame }, endpointId: payload.endpointId,
        ...(payload.efter ? { efter: payload.efter } : {}) };
    },
  }),
  // Replikerna: dealerns tio inspelade repliker (talfackens talklipp) byggda i molnet, alltid med dealerns egen röst ur
  // talprofilen (aldrig en röst i jobbet). Köas bara av Admins väg (POST /admin-app/api/jobs/tal/<dealer>,
  // apps/admin/lib/tal-route.mjs). Render-workern (kinds/repliker.mjs) gör per replik ElevenLabs-ljudet och låter endpointen
  // baka munnen på viloklippet (op "bake", RunPod; båda betalda), lägger klippen i dealerns mediamapp och lämnar listan till
  // Admin (POST /admin-app/api/jobs/<id>/repliker), som registrerar, mäter, godkänner och kopplar tagningarna. sprak är ett
  // språk per körning. efter är talbankjobbet som ska ha lyckats först (köns egen ordning, services/studio-worker/lib/queue.mjs:
  // jobbet hämtas först när jobbet i efter har lyckats och avbryts utan kostnad om det misslyckats), annars null.
  // Ett försök, aldrig automatisk omstart: ett betalt anrop med okänt utfall skickas aldrig om.
  repliker: Object.freeze({
    label: 'Repliker',
    direct: false,
    maxAttempts: 1,
    leaseSeconds: 900,
    timeoutSeconds: 2 * 3600,
    paid: true,
    validate(payload) {
      if (!exactKeys(payload, ['dealerId', 'sprak', 'endpointId', 'efter'])) invalid('Replikerna tar dealerId, sprak, endpointId och efter.');
      if (typeof payload.dealerId !== 'string' || !TALBANK_DEALER.test(payload.dealerId)) invalid('dealerId ska vara dealerns id.');
      if (!STUDIO_TAL_SPRAK.includes(payload.sprak)) invalid(`sprak ska vara ${STUDIO_TAL_SPRAK.join(' eller ')}.`);
      if (!(payload.endpointId === null || (typeof payload.endpointId === 'string' && STUDIO_TALBANK_ENDPOINT.test(payload.endpointId)))) invalid('endpointId ska vara en endpoint eller null.');
      if (!(payload.efter === null || isStudioJobId(payload.efter))) invalid('efter ska vara ett jobb-id eller null.');
      return { dealerId: payload.dealerId, sprak: payload.sprak, endpointId: payload.endpointId, efter: payload.efter };
    },
  }),
  // GPU-platsen: dealerns egen serverless-endpoint hos RunPod (dealers[].movingEndpoint). Köas bara av Admins väg
  // (POST /admin-app/api/jobs/talplats/<dealer>, apps/admin/lib/talplats-route.mjs), som väljer sättet: endpointId är
  // dealerns endpoint i miljövariabeln som tas över utan att något skapas (Maud och Vera), annars null och referens är
  // endpointen vars inställningar den nya kopierar. motor är spelmotorns adress (MOVING_CALLBACK_ORIGIN). Render-workern
  // (kinds/talplats.mjs) skapar eller tar över endpointen, läser tillbaka den och lämnar den till Admin
  // (POST /admin-app/api/jobs/<id>/talplats). Ett försök, aldrig automatisk omstart: en endpoint med okänt utfall skapas aldrig
  // en gång till av sig själv (en endpoint med dealerns namn stoppar en omkörning tills ledaren avgjort). Betalt konto, men en endpoint med 0 workers i vila
  // kostar inget.
  // Borttagningen (Ta bort GPU-plats, talplats-route.mjs) är samma typ med payload {dealerId, endpointId, bort}: bort är jobbet
  // som skapade endpointen, och workern raderar den hos RunPod först när Admin bekräftat att ingen rad eller profil har den
  // och att det jobbet skapade just den. En skyddad endpoint (STUDIO_TALPLATS_SKYDDADE) går aldrig att köa för radering.
  talplats: Object.freeze({
    label: 'GPU-plats',
    direct: false,
    maxAttempts: 1,
    leaseSeconds: 900,
    timeoutSeconds: 1800,
    paid: true,
    validate(payload) {
      if (plainObject(payload) && Object.hasOwn(payload, 'bort')) {
        if (!exactKeys(payload, ['dealerId', 'endpointId', 'bort'])) invalid('Borttagningen tar dealerId, endpointId och bort.');
        if (typeof payload.dealerId !== 'string' || !TALBANK_DEALER.test(payload.dealerId)) invalid('dealerId ska vara dealerns id.');
        if (typeof payload.endpointId !== 'string' || !STUDIO_TALBANK_ENDPOINT.test(payload.endpointId)) invalid('endpointId ska vara en endpoint.');
        if (STUDIO_TALPLATS_SKYDDADE.includes(payload.endpointId)) invalid('Endpointen är skyddad och raderas aldrig.');
        if (!isStudioJobId(payload.bort)) invalid('bort ska vara jobbet som skapade endpointen.');
        return { dealerId: payload.dealerId, endpointId: payload.endpointId, bort: payload.bort };
      }
      if (!exactKeys(payload, ['dealerId', 'endpointId', 'referens', 'motor'])) invalid('GPU-platsen tar dealerId, endpointId, referens och motor.');
      if (typeof payload.dealerId !== 'string' || !TALBANK_DEALER.test(payload.dealerId)) invalid('dealerId ska vara dealerns id.');
      const endpoint = value => value === null || (typeof value === 'string' && STUDIO_TALBANK_ENDPOINT.test(value));
      if (!endpoint(payload.endpointId) || !endpoint(payload.referens)) invalid('endpointId och referens ska vara endpoints eller null.');
      if ((payload.endpointId === null) === (payload.referens === null)) invalid('Ange endpointId (ta över) eller referens (skapa), inte båda.');
      if (studioTalplatsMotor(payload.motor) !== payload.motor) invalid('motor ska vara spelmotorns https-ursprung.');
      return { dealerId: payload.dealerId, endpointId: payload.endpointId, referens: payload.referens, motor: payload.motor };
    },
  }),
});

/** Jobbtyperna som bygger en dealers tal: högst ett köat eller körande jobb av dem per dealer (studio-jobs-store.mjs). */
export const STUDIO_DEALER_TAL_KINDS = Object.freeze(['repliker', 'talbank', 'talplats']);
/** Jobbtyperna där högst ett jobb är köat eller körs i hela miljön (studio-jobs-store.mjs exclusiveKinds): en GPU-plats åt gången. */
export const STUDIO_ENVIRONMENT_EXCLUSIVE_KINDS = Object.freeze(['talplats']);
/**
 * Endpoints hos RunPod som koden aldrig raderar, oavsett rad, jobb eller namn: Mauds och Veras platser och två endpoints
 * med jobbets namnmönster som skapades för hand (photo-2b6f3f97bacb och kevin-v3). Kontraktet nekar en borttagning av dem,
 * Admin bekräftar ingen och workern raderar ingen (talplats-route.mjs, services/studio-worker/kinds/talplats.mjs).
 */
export const STUDIO_TALPLATS_SKYDDADE = Object.freeze(['bo8xu23swg5cmr', '1pt07624s5iqfg', 'xdtgzndix4mcyb', '7rc53e1qr8cefa']);
/**
 * Steget i ett talplats-jobbs progress som bokför att jobbet självt skapade endpointen (workern skriver det direkt efter
 * skapandet, aldrig när en endpoint togs över). Admin raderar en GPU-plats hos RunPod bara när det skapande jobbet har steget.
 */
export const studioTalplatsCreatedStep = endpointId => `skapad.${endpointId}`;

/** Spelmotorns ursprung (https, ingen sökväg, fråga eller inloggning) som det ska stå i MOVING_CALLBACK_ORIGIN, annars null. */
export function studioTalplatsMotor(value) {
  if (typeof value !== 'string' || value.length > 200) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && ['', '/'].includes(url.pathname) && !url.port ? url.origin : null;
}

/** Talbankens gränser: högst 128 klipp (motorns källmängd, createMovingSpeechSourceSet) och endpointens id-form. */
export const STUDIO_TALBANK_MAX_CLIPS = 128;
export const STUDIO_TALBANK_ENDPOINT = /^[a-z0-9]{8,40}$/;
const TALBANK_DEALER = /^[a-z][a-z0-9-]{0,39}$/, TALBANK_VIDEO = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

/** Talkedjans språk (Dealer Factory speech_series.line_texts: sv och en). */
export const STUDIO_TAL_SPRAK = Object.freeze(['sv', 'en']);

/** Snabbjobbets steg i ordning (en dealer ur foto och/eller beskrivning): typen snabb, ett steg per jobb. */
export const SNABB_STEPS = Object.freeze(['plan', 'portratt', 'dealer', 'klippkarta', 'import']);
/** Fotots filtyper i jobbets mapp (artifacts/foto.<typ>) och största storlek i byte. Sidan gör om andra bilder till JPEG. */
export const SNABB_FOTO_TYPES = Object.freeze({ jpg: 'image/jpeg', png: 'image/png' });
export const SNABB_FOTO_LIMIT = 4 * 1024 * 1024;
const snabbFoto = value => exactKeys(value, ['jobb', 'sha256', 'size', 'typ']) && isStudioJobId(value.jobb) && /^[a-f0-9]{64}$/.test(value.sha256 ?? '')
  && integer(value.size, 1, SNABB_FOTO_LIMIT) && Object.hasOwn(SNABB_FOTO_TYPES, value.typ);

/** Snabblägets steg i ordning (biblioteket: pipelines/snabblage/lib/planera.mjs STEG, utom publicera, och omgor). */
export const SNABBLAGE_STEPS = Object.freeze(['plan', 'status', 'portratt', 'bakgrund', 'bord', 'stol', 'dealer', 'omgor', 'placering', 'scen', 'entre', 'loopar', 'lobbymedia', 'paket']);
const SNABBLAGE_FORCE = Object.freeze(['nyckelprov', 'inramning', 'block', 'df-omstart', 'klippkontroll']);
const SNABBLAGE_CANDIDATES = Object.freeze(['portratt', 'bakgrund', 'stol', 'entre', 'loop', 'beteende']);
// Beskrivningarna på svenska (och valfri engelsk prompt). Foto och färdiga filer (CLI:ts --foto,
// --bakgrund-fil, --stol-fil, --bord-fil) tas inte emot här ännu: de kräver uppladdning till jobbets mapp.
function snabblageIndata(indata) {
  const texts = ['rum', 'bord', 'stol', 'dealer'], optionalTexts = ['rumEn', 'dealerEn', 'stolEn'], labels = ['etikett', 'rumsnamn'];
  if (!exactKeys(indata, texts, [...optionalTexts, ...labels, 'adminId', 'kandidater', 'zonerMax', 'filmbank', 'omfattning'])) invalid('indata tar rum, bord, stol och dealer (och valfria fält).');
  const result = {};
  for (const key of texts) { if (!text(indata[key], 2000)) invalid(`indata.${key} ska vara 1–2000 tecken.`); result[key] = indata[key]; }
  for (const key of optionalTexts) if (indata[key] !== undefined) { if (!text(indata[key], 2000)) invalid(`indata.${key} ska vara 1–2000 tecken.`); result[key] = indata[key]; }
  for (const key of labels) if (indata[key] !== undefined) { if (!text(indata[key], 80)) invalid(`indata.${key} ska vara 1–80 tecken.`); result[key] = indata[key]; }
  if (indata.adminId !== undefined) { if (typeof indata.adminId !== 'string' || !/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(indata.adminId) || indata.adminId.length > 40) invalid('indata.adminId är ett dealer-id.'); result.adminId = indata.adminId; }
  if (indata.kandidater !== undefined) {
    if (!plainObject(indata.kandidater) || Object.entries(indata.kandidater).some(([key, value]) => !SNABBLAGE_CANDIDATES.includes(key) || !integer(value, 1, 4))) invalid('indata.kandidater ska vara 1–4 per steg.');
    result.kandidater = { ...indata.kandidater };
  }
  if (indata.zonerMax !== undefined) { if (!integer(indata.zonerMax, 1, 8)) invalid('indata.zonerMax ska vara 1–8.'); result.zonerMax = indata.zonerMax; }
  // filmbank: banken dealern görs ur (paow eller astrid2, snabb-omgor.mjs SNABB_BLOCKBANKER). Utan fältet behåller en befintlig
  // kedja sin sparade bank och en ny får standardbanken (workern, kinds/snabblage.mjs).
  if (indata.filmbank !== undefined) { if (!omgorFilmbank(indata.filmbank)) invalid('indata.filmbank ska vara paow eller astrid2.'); result.filmbank = indata.filmbank; }
  // omfattning: klippnivån (grund eller utokad, förval utokad; clip-tiers.mjs).
  if (indata.omfattning !== undefined) { if (!omgorOmfattning(indata.omfattning)) invalid('indata.omfattning ska vara grund eller utokad.'); result.omfattning = indata.omfattning; }
  return result;
}

export function studioJobKind(kind) {
  return typeof kind === 'string' && STUDIO_JOB_KIND.test(kind) && Object.hasOwn(STUDIO_JOB_KINDS, kind) ? STUDIO_JOB_KINDS[kind] : null;
}

/** Begäran {kind, payload} från Admin, validerad och normaliserad, eller StudioJobError (400). */
export function validateStudioJobRequest(body) {
  if (!exactKeys(body, ['kind', 'payload'])) invalid('Begäran ska vara {kind, payload}.');
  const definition = studioJobKind(body.kind);
  if (!definition) throw new StudioJobError('studio_job_kind_unknown', 400);
  if (!plainObject(body.payload)) invalid('payload ska vara ett objekt.');
  const payload = definition.validate(body.payload);
  const json = canonicalJobJson(payload);
  if (Buffer.byteLength(json, 'utf8') > STUDIO_JOB_PAYLOAD_LIMIT) throw new StudioJobError('studio_job_payload_too_large', 413);
  return Object.freeze({ kind: body.kind, payload: JSON.parse(json), maxAttempts: definition.maxAttempts, leaseSeconds: definition.leaseSeconds });
}

// --- Blob ----------------------------------------------------------------------------------------
export const STUDIO_JOB_PREFIX = 'croupier/jobs/';
export const STUDIO_JOB_JOURNAL = 'journal.json';
export const STUDIO_JOB_PACKAGE = 'PAKET.md';
export const STUDIO_JOB_JOURNAL_SCHEMA = 'studio-job-journal/1';
const ARTIFACT = /^artifacts\/[a-z0-9][a-z0-9._-]{0,99}$/;
export const STUDIO_JOB_FILE_TYPES = Object.freeze({
  json: 'application/json', md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8',
  png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm',
  wav: 'audio/wav', mp3: 'audio/mpeg', zip: 'application/zip',
});
const extension = name => /\.([a-z0-9]+)$/.exec(name)?.[1] ?? '';

/** Ett filnamn i jobbets mapp: journal.json, PAKET.md eller artifacts/<namn>.<känd typ>. */
export function isStudioJobFileName(name) {
  if (typeof name !== 'string') return false;
  if (name === STUDIO_JOB_JOURNAL || name === STUDIO_JOB_PACKAGE) return true;
  return ARTIFACT.test(name) && !name.includes('..') && Object.hasOwn(STUDIO_JOB_FILE_TYPES, extension(name));
}
export function studioJobFileType(name) {
  if (!isStudioJobFileName(name)) throw new StudioJobError('studio_job_file_invalid', 404);
  return STUDIO_JOB_FILE_TYPES[extension(name)];
}
export function studioJobBlobKey(jobId, name) {
  if (!isStudioJobId(jobId) || !isStudioJobFileName(name)) throw new StudioJobError('studio_job_file_invalid', 404);
  return `${STUDIO_JOB_PREFIX}${jobId}/${name}`;
}
/** {jobId, name} för en nyckel under croupier/jobs/, annars null. */
export function parseStudioJobBlobKey(key) {
  if (typeof key !== 'string' || !key.startsWith(STUDIO_JOB_PREFIX)) return null;
  const rest = key.slice(STUDIO_JOB_PREFIX.length), slash = rest.indexOf('/');
  const jobId = rest.slice(0, slash), name = rest.slice(slash + 1);
  return slash === 36 && isStudioJobId(jobId) && isStudioJobFileName(name) ? Object.freeze({ jobId, name }) : null;
}
const PRIVATE_HOST = /^[a-z0-9]+\.private\.blob\.vercel-storage\.com$/;
/** Lagrets privata adress för exakt den nyckeln (det journal_url får innehålla), annars null. */
export function studioJobPrivateUrl(url, key) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  return parsed.protocol === 'https:' && PRIVATE_HOST.test(parsed.hostname) && !parsed.username && !parsed.password
    && !parsed.port && !parsed.search && !parsed.hash && parsed.pathname === `/${key}` && parseStudioJobBlobKey(key) ? parsed.href : null;
}

// --- Progress (kolumnen progress, skriven av workern) ---------------------------------------------
const STEP_STATUSES = Object.freeze(['pending', 'running', 'done', 'failed', 'skipped']);
/** Stegen som Admin ser utan att läsa journalen: högst 40 steg med id, etikett och status. */
export function validateStudioJobProgress(progress) {
  if (!exactKeys(progress, ['steps'], ['note'])) invalid('progress ska vara {steps, note?}.');
  if (!Array.isArray(progress.steps) || progress.steps.length > 40) invalid('Högst 40 steg.');
  const ids = new Set();
  const steps = progress.steps.map(step => {
    if (!exactKeys(step, ['id', 'label', 'status']) || !/^[a-z0-9][a-z0-9.-]{0,59}$/.test(step.id ?? '') || ids.has(step.id)
      || !text(step.label, 120) || !STEP_STATUSES.includes(step.status)) invalid('Ogiltigt steg.');
    ids.add(step.id);
    return { id: step.id, label: step.label, status: step.status };
  });
  if (progress.note !== undefined && !text(progress.note, 300)) invalid('Ogiltig notering.');
  const value = progress.note === undefined ? { steps } : { steps, note: progress.note };
  if (Buffer.byteLength(canonicalJobJson(value), 'utf8') > STUDIO_JOB_PROGRESS_LIMIT) invalid('progress är för stor.');
  return value;
}

/** Felet som sparas i last_error: en fast kod, eventuellt med kort text, aldrig en stack eller hemlighet. */
export function studioJobErrorText(code, detail) {
  const safeCode = typeof code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(code) ? code : 'studio_job_failed';
  const line = typeof detail === 'string' ? detail.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 400) : '';
  return (line ? `${safeCode}: ${line}` : safeCode).slice(0, STUDIO_JOB_ERROR_LIMIT);
}
