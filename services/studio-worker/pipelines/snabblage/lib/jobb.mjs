// Betalda Runway-jobb som går direkt mot API:t (porträtt, dealerplansklipp med wan3/aleph2, entré/utgång).
// Samma regler som produktens runway-client.mjs, studions submit.mjs och skript/entre-utgang/runway-i2v.mjs:
//   - request.json skrivs FÖRE anropet (referenserna som filnamn + sha256), och dess sha256 är godkännandet.
//   - Ett POST görs högst en gång per jobbmapp: status måste vara "planned" och sätts till "sending" före anropet.
//   - Timeout, 408, 5xx, oläsbart svar eller 2xx utan task-id = "unknown": räknas som betalt, skickas ALDRIG om.
//     Kontrollera Runway-portalen (dev.runwayml.com) och koppla task-id med --koppla <jobb>=<task-id>.
//   - Ett säkert avvisat anrop (4xx) blir "rejected": inget startades och inget debiterades. Nästa planering (nästa
//     körning av steget, till exempel Försök igen) gör det planerat igen, så det skickas högst en gång per körning.
//     Antalet avvisningar och Runways senaste svar (statuskod och felmeddelande) sparas i status.json.
//   - Runways svar på en avvisning skrivs i BETALT-raden (felText) och i loggen; nyckeln finns aldrig i svaret.
//   - PLAN-raden skrivs i journalen före anropet och BETALT-raden (task-id, faktiska credits) efter.
// ctx.runway.client() ger { asset, task, download, submit(path, body) }; nyckeln syns aldrig här.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { ensureDir, layout, readJson, sha256, writeJson } from './util.mjs';

const TERMINAL = new Set(['done', 'failed', 'cancelled']);
const CONTENT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4' };
export const jobbDir = (ctx, id) => join(layout(ctx).jobb, id);
export async function jobbStatus(ctx, id) { return readJson(join(jobbDir(ctx, id), 'status.json'), { status: 'saknas' }); }

/**
 * Ersätter {"$ref": "<namn>"} i body med filens identitet (för request.json) eller med Runway-uri (vid skick).
 * request.json behåller namnet ({"$ref": "<namn>", file, sha256, bytes}); annars går referensen inte att byta mot en
 * uri vid skick. Felet 2026-11-06 (Arga Clownen): request.json hade bara {file, sha256, bytes}, den objekten gick som
 * uri till Runway, och alla sju jobben (vila, beteenden, gest) avvisades med 4xx.
 */
function mapRefs(value, fn) {
  if (Array.isArray(value)) return Promise.all(value.map(v => mapRefs(v, fn)));
  if (value && typeof value === 'object') {
    if (typeof value.$ref === 'string') return fn(value.$ref);
    return Promise.all(Object.entries(value).map(async ([k, v]) => [k, await mapRefs(v, fn)])).then(Object.fromEntries);
  }
  return Promise.resolve(value);
}

const SENDABLE_URI = /^(data:[a-z]+\/[a-z0-9.+-]+;base64,|https:\/\/|runway:\/\/)/i;
/** Det som inte får gå till Runway: en kvarlämnad referens, eller ett uri-fält (uri, videoUri …) som inte är en adress. */
export function osandbart(body, path = 'body') {
  if (Array.isArray(body)) return body.flatMap((v, i) => osandbart(v, `${path}[${i}]`));
  if (!body || typeof body !== 'object') return [];
  if ('$ref' in body) return [`${path} är en oersatt referens`];
  return Object.entries(body).flatMap(([k, v]) => (/uri$/i.test(k) && (typeof v !== 'string' || !SENDABLE_URI.test(v))
    ? [`${path}.${k} är ingen adress (${typeof v === 'string' ? 'text' : Array.isArray(v) ? 'lista' : typeof v})`]
    : osandbart(v, `${path}.${k}`)));
}

/** Runways svar som en läsbar rad: HTTP-status, kod och meddelande. Data-uri:er och nyckelliknande text tas bort. */
export function felText(fel) {
  if (!fel) return '';
  const message = String(fel.message ?? '').replace(/data:[^\s"',\]}]{16,}/g, 'data:…').replace(/Bearer\s+\S+/gi, 'Bearer …').replace(/\bkey_[A-Za-z0-9]{8,}/g, 'key_…');
  return [fel.http ? `HTTP ${fel.http}` : null, fel.code ?? null].filter(Boolean).join(' ') + (message ? `: ${message}` : '');
}

/**
 * Planerar ett jobb (gratis, idempotent). spec = { id, steg, endpoint, model, body (med {$ref:"namn"}), refs: {namn: fil}, credits: {ovre, forvantat}, text }.
 * Finns jobbet redan med samma payload händer inget; har payloaden ändrats får bara ett osänt jobb skrivas om.
 */
export async function planeraJobb(ctx, spec) {
  const dir = await ensureDir(jobbDir(ctx, spec.id));
  const refs = {};
  for (const [name, file] of Object.entries(spec.refs ?? {})) {
    if (!existsSync(file)) { refs[name] = { file: basename(file), saknas: true }; continue; }
    const bytes = await readFile(file);
    refs[name] = { file: basename(file), path: file, sha256: sha256(bytes), bytes: bytes.length };
  }
  const missing = Object.entries(refs).filter(([, r]) => r.saknas).map(([n]) => n);
  const body = await mapRefs(spec.body, name => (refs[name] ? { $ref: name, file: refs[name].file, sha256: refs[name].sha256 ?? null, bytes: refs[name].bytes ?? null } : { $ref: name, saknas: true }));
  const request = { schemaVersion: 1, jobb: spec.id, steg: spec.steg, endpoint: spec.endpoint, model: spec.model, body, refs, credits: spec.credits, text: spec.text ?? '', pendingRefs: missing };
  const text = `${JSON.stringify(request, null, 2)}\n`, requestSha256 = sha256(Buffer.from(text));
  const status = await jobbStatus(ctx, spec.id);
  // Ett avvisat jobb (4xx: inget startat, inget debiterat) planeras om, med samma eller ändrad payload.
  const avvisat = status.status === 'rejected';
  if (status.status !== 'saknas' && !avvisat) {
    if (status.requestSha256 === requestSha256) return { id: spec.id, requestSha256, status: status.status, ändrad: false };
    if (!['planned', 'väntar-på-indata'].includes(status.status)) throw new Error(`${spec.id}: payloaden har ändrats efter skick (status ${status.status}); planera ett nytt jobb-id i stället`);
  }
  await writeFile(join(dir, 'request.json'), text);
  const historik = { ...(status.avvisningar ? { avvisningar: status.avvisningar } : {}), ...(status.senasteAvvisning ? { senasteAvvisning: status.senasteAvvisning } : {}) };
  const next = { status: missing.length ? 'väntar-på-indata' : 'planned', requestSha256, credits: spec.credits, planeradAt: new Date().toISOString(), ...historik, ...(missing.length ? { saknar: missing } : {}) };
  if (avvisat) ctx.log?.(`${spec.id}: avvisades förra gången (${felText(status.senasteAvvisning ?? status.fel) || 'okänt svar'}); planeras om och skickas en gång till`);
  await writeJson(join(dir, 'status.json'), next);
  return { id: spec.id, requestSha256, status: next.status, ändrad: true };
}

/** EN betald POST för ett planerat jobb. Kräver ctx.send. Returnerar statusen efter anropet. */
export async function skickaJobb(ctx, id) {
  if (!ctx.send) throw new Error(`${id}: betalt jobb, kör med --send (eller --kör)`);
  const dir = jobbDir(ctx, id), status = await jobbStatus(ctx, id);
  if (status.status !== 'planned') { ctx.log(`${id}: skickas inte (status ${status.status}; ett jobb skickas högst en gång)`); return status; }
  const text = await readFile(join(dir, 'request.json'), 'utf8');
  if (sha256(Buffer.from(text)) !== status.requestSha256) throw new Error(`${id}: request.json har ändrats sedan planen (sha)`);
  const request = JSON.parse(text);
  // Referenserna måste vara exakt de planerade byten.
  for (const [name, r] of Object.entries(request.refs)) {
    const bytes = await readFile(r.path);
    if (sha256(bytes) !== r.sha256) throw new Error(`${id}: referensen ${name} (${r.file}) har ändrats sedan planen`);
  }
  const client = await ctx.runway.client();
  const uris = {};
  for (const [name, r] of Object.entries(request.refs)) uris[name] = await client.asset(await readFile(r.path), CONTENT[extname(r.path).toLowerCase()] ?? 'application/octet-stream', r.file);
  const body = await mapRefs(request.body, name => uris[name]);
  // Före varje POST: inga referenser kvar och varje uri-fält en adress. Annars skickas inget (jobbet förblir planerat).
  const osand = osandbart(body);
  if (osand.length) throw new Error(`${id}: begäran är inte sändbar (${osand.join('; ')}); inget skickat`);
  const planned = request.credits?.ovre ?? null;
  await writeJson(join(dir, 'status.json'), { ...status, status: 'sending', sendingAt: new Date().toISOString() });
  await ctx.journal.plan({ steg: request.steg, jobb: id, modell: request.model, endpoint: request.endpoint, planerat: planned, forvantat: request.credits?.forvantat ?? null, text: request.text });
  let next;
  try {
    const { taskId, estimatedCredits } = await client.submit(request.endpoint, body);
    next = { ...status, status: 'submitted', taskId, runwayUppskattning: estimatedCredits, submittedAt: new Date().toISOString() };
    await writeJson(join(dir, 'submit.json'), { status: 'submitted', taskId, estimatedCredits, at: next.submittedAt });
  } catch (error) {
    const fel = { code: error?.code ?? null, http: error?.httpStatus ?? null, message: String(error?.message ?? error).slice(0, 600) };
    // Fel som uppstår innan något skickats (ingen nyckel, okänd endpoint, okodbar body): jobbet är fortfarande bara planerat.
    if (['runway_key_missing', 'runway_bad_endpoint', 'runway_bad_body'].includes(error?.code)) {
      await writeJson(join(dir, 'status.json'), { ...status, status: 'planned', senasteFel: fel });
      await ctx.journal.betalt({ steg: request.steg, jobb: id, modell: request.model, planerat: planned, faktiskt: 0, utfall: 'EJ SKICKAT (inget anrop gjordes)', fel, felText: felText(fel) });
      throw new Error(`${id}: inte skickat: ${fel.message}`);
    }
    const rejected = !error?.submitUnknown && error?.httpStatus >= 400 && error?.httpStatus < 500;
    const at = new Date().toISOString();
    next = { ...status, status: rejected ? 'rejected' : 'unknown', fel, at, ...(rejected ? { avvisningar: (status.avvisningar ?? 0) + 1, senasteAvvisning: { ...fel, at } } : {}) };
    await writeJson(join(dir, 'submit.json'), { status: next.status, ...fel, at });
    // Runways svar (statuskod och meddelande) i loggen och i BETALT-raden, så att nästa avvisning går att läsa direkt.
    ctx.log(`${id}: ${rejected ? `AVVISAD av Runway (gång ${next.avvisningar}, inget debiterat)` : 'OKÄNT UTFALL (räknas som betalt, skickas inte om)'}: ${felText(fel)}`);
    // AVVISAD (4xx) debiteras inte: 0 credits. OKÄNT UTFALL har inget belopp och räknas med jobbets högsta pris.
    await ctx.journal.betalt({ steg: request.steg, jobb: id, modell: request.model, planerat: planned, ...(rejected ? { faktiskt: 0 } : {}), utfall: rejected ? 'AVVISAD (4xx, inget debiterat)' : 'OKÄNT UTFALL (räknas som betalt, skickas inte om; kontrollera Runway-portalen)', fel, felText: felText(fel) });
  }
  await writeJson(join(dir, 'status.json'), next);
  return next;
}

/** Hämtar status (gratis GET) och resultatet för ett skickat jobb. Skriver BETALT-raden när jobbet är klart. */
export async function hamtaJobb(ctx, id, { maxMinutes = 30, pollMs = 8000 } = {}) {
  const dir = jobbDir(ctx, id); let status = await jobbStatus(ctx, id);
  if (TERMINAL.has(status.status)) return status;
  if (!status.taskId) return status;
  const client = await ctx.runway.client();
  const request = await readJson(join(dir, 'request.json'));
  const deadline = Date.now() + maxMinutes * 60_000;
  let task;
  for (;;) {
    try { task = await client.task(status.taskId); await writeJson(join(dir, 'task.json'), { ...task, checkedAt: new Date().toISOString() }); }
    catch (error) { ctx.log(`${id}: status gick inte att läsa (${error.message}); försöker igen`); }
    if (task && ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(task.status)) break;
    if (Date.now() > deadline) { ctx.log(`${id}: väntar fortfarande (${task?.status ?? '?'}); kör --poll senare`); return status; }
    await new Promise(r => setTimeout(r, pollMs));
  }
  if (task.status === 'SUCCEEDED') {
    const ext = request.endpoint === '/v1/text_to_image' ? '.png' : '.mp4';
    const out = join(dir, `output${ext}`);
    if (!existsSync(out)) await writeFile(out, await client.download(task.output[0]));
    const bytes = await readFile(out);
    status = { ...status, status: 'done', credits: task.credits ?? null, output: out, outputSha256: sha256(bytes), doneAt: new Date().toISOString() };
    await writeJson(join(dir, 'result.json'), { taskId: status.taskId, status: task.status, credits: status.credits, outputSha256: status.outputSha256, bytes: bytes.length, at: status.doneAt });
  } else {
    status = { ...status, status: task.status === 'FAILED' ? 'failed' : 'cancelled', credits: task.credits ?? null, failure: task.failure ?? null, doneAt: new Date().toISOString() };
  }
  await writeJson(join(dir, 'status.json'), status);
  await ctx.journal.betalt({ steg: request.steg, jobb: id, modell: request.model, planerat: request.credits?.ovre ?? null, faktiskt: status.credits, taskId: status.taskId,
    utfall: status.status === 'done' ? 'BETALT' : `BETALT? (${task.status}: ${task.failure ?? ''})`, fil: status.output ?? null });
  return status;
}

/** Skicka (om planerat) och vänta in. Används av stegen när ctx.send är satt. */
export async function korJobb(ctx, id, opts) {
  const s = await skickaJobb(ctx, id);
  if (['submitted', 'sending'].includes(s.status) && s.taskId) return hamtaJobb(ctx, id, opts);
  return s;
}

/** Kopplar ett task-id till ett "unknown"-jobb (efter kontroll i Runway-portalen). Inget POST. */
export async function kopplaTask(ctx, id, taskId) {
  const status = await jobbStatus(ctx, id);
  if (status.status !== 'unknown') throw new Error(`${id}: bara jobb med status unknown kan kopplas (nu ${status.status})`);
  if (!/^[A-Za-z0-9._:-]{1,120}$/.test(taskId)) throw new Error('ogiltigt task-id');
  await writeJson(join(jobbDir(ctx, id), 'status.json'), { ...status, status: 'submitted', taskId, kopplad: new Date().toISOString() });
  return hamtaJobb(ctx, id);
}
