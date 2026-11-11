#!/usr/bin/env node
// Följa upp dealerns rörliga tal: läser motorns JSON-rader ur Renders logg (croupier-v3) och skriver
// en begriplig tabell, en rad per fråga eller öppningsreplik, plus en sammanfattning. Bara läsning.
//
//   node tools/tal-logg.mjs [--minutes 60] [--from <ISO> --to <ISO>] [--dealer maud] [--json]
//
// RENDER_API_KEY läses ur processmiljön eller ur .env.local (denna checkout eller huvudcheckouten) och
// skrivs aldrig ut. Händelserna förklaras i docs/media/TALKEDJA-RUNPOD.md#följa-upp-talet.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gitAdapter, readRenderKey } from './render-deploy.mjs';

const toolRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_PAGES = 60;
export const COLD_MS = 25_000;
export const GAP_MS = 1_000;
const USAGE = 'Användning: node tools/tal-logg.mjs [--minutes 60] [--from <ISO> --to <ISO>] [--dealer <id>] [--json]';
const TZ = 'Europe/Stockholm';

// ---- Argument ----------------------------------------------------------------------------------
export function parseArgs(argv, now = Date.now()) {
  const opts = { minutes: 60, from: null, to: null, dealer: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { if (i + 1 >= argv.length) throw new Error(USAGE); return argv[++i]; };
    if (a === '--json') opts.json = true;
    else if (a === '--minutes') opts.minutes = Number(value());
    else if (a === '--from') opts.from = value();
    else if (a === '--to') opts.to = value();
    else if (a === '--dealer') opts.dealer = value().toLowerCase();
    else throw new Error(USAGE);
  }
  if (!(opts.minutes > 0)) throw new Error(USAGE);
  const to = opts.to ? Date.parse(opts.to) : now;
  const from = opts.from ? Date.parse(opts.from) : to - opts.minutes * 60_000;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new Error(`${USAGE}\nTidsfönstret är ogiltigt.`);
  return { ...opts, fromMs: from, toMs: to };
}

// ---- Hämtning ----------------------------------------------------------------------------------
const pause = ms => new Promise(done => setTimeout(done, ms));
export async function fetchLogs({ fetchImpl = fetch, key, workspace, resource, fromMs, toMs, maxPages = MAX_PAGES, sleep = pause }) {
  const entries = [];
  let start = new Date(fromMs).toISOString();
  const end = new Date(toMs).toISOString();
  let pages = 0;
  let capped = false;
  while (true) {
    if (pages >= maxPages) { capped = true; break; }
    const url = `https://api.render.com/v1/logs?ownerId=${workspace}&resource=${resource}&startTime=${encodeURIComponent(start)}&endTime=${encodeURIComponent(end)}&limit=100&direction=forward`;
    let response;
    for (let attempt = 0; ; attempt++) {
      response = await fetchImpl(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
      if (response.status !== 429 || attempt >= 8) break;
      // Renders gräns är per minut: vänta så länge Retry-After säger (högst 60 s), annars växande paus.
      const wait = Number(response.headers?.get?.('retry-after'));
      await sleep(Math.min(60_000, Number.isFinite(wait) && wait > 0 ? wait * 1000 : 2000 * 2 ** attempt));
    }
    if (!response.ok) throw new Error(`Renders logg-API svarade ${response.status}`);
    const body = await response.json();
    pages++;
    for (const log of body.logs ?? []) entries.push({ timestamp: log.timestamp, message: log.message ?? '' });
    if (!body.hasMore || !body.nextStartTime) break;
    start = body.nextStartTime;
  }
  return { entries, pages, capped };
}

// ---- Tolkning ----------------------------------------------------------------------------------
const EVENTS = new Set(['shared_room_chat_timing', 'moving_speech_start', 'moving_speech_stream_timing', 'moving_speech_stream_interrupted',
  'moving_speech_preparation_failed', 'moving_speech_session_end', 'moving_speech_warm', 'moving_speech_warm_hold', 'moving_speech_preload',
  'opening_line_requested', 'opening_line_text', 'opening_line_ready', 'opening_line_buffered', 'opening_line_used', 'opening_line_dropped', 'opening_line_unheard']);
const KEEP = /Ms$|^(ms|event|outcome|chunks|frames|workerState|warmHit|reserveWarm|ttsStartedBeforeReady|escalated|roundChanged|speech|reaction|routeStage|requestedModel|dealerId|room|code|phase|cause|reason|cancel|status|error|ver|renders|streamId|mode|detail|attempt|speechReason|speechDetail|sockets)$/;

export function parseEntries(entries) {
  const events = [];
  for (const { timestamp, message } of entries) {
    const t = Date.parse(timestamp);
    const open = String(message).indexOf('{');
    if (!Number.isFinite(t) || open < 0) continue;
    let ev;
    try { ev = JSON.parse(String(message).slice(open)); } catch { continue; }
    if (!ev || typeof ev.event !== 'string' || !EVENTS.has(ev.event)) continue;
    if (ev.source !== undefined && ev.source !== 'game') continue;
    const fields = {};
    for (const [k, v] of Object.entries(ev)) if (KEEP.test(k) && (v === null || ['string', 'number', 'boolean'].includes(typeof v))) fields[k] = v;
    events.push({ t, name: ev.event, ev: fields });
  }
  return events.sort((a, b) => a.t - b.t);
}

const REASONS = {
  drift_not_admitting: 'banan tog inte emot (laddade eller var avstängd)',
  moving_speech_no_listeners: 'ingen lyssnade längre (webbläsaren stängde talet)',
  // Från 10 november stoppar ett rundbyte inte längre en fråga vid delat bord; där betyder koden att frågaren lämnat
  // bordet eller att bordets dealer eller inställning bytts före textsvaret. Vid solobordet är det fortfarande rundan.
  stale_round_revision: 'frågan blev inaktuell (solo: rundan bytte; delat bord: platsen släpptes eller bordet bytte inställning)',
  opening_line_late: 'repliken hann inte bli klar före given',
  opening_line_plan_changed: 'given blev en annan än den repliken gjordes för',
  moving_speech_busy: 'banan var upptagen av ett annat svar',
  shared_room_chat_busy: 'banan var upptagen av ett annat svar',
  // 11 nov 2026: kapacitetskontrollen (vid antagningen eller precis före anropet till RunPod). Inget skickades, och
  // sedan samma dag släpps sessionen direkt som ej skickad (motorns rad moving_speech_submission_unsent).
  generated_speech_moving_capacity_unverified: 'endpointens workers och hälsa sa olika (oftast: den varmhållna workern startade just); inget skickades',
  generated_speech_moving_submission_unknown: 'anropet till RunPod gav inget jobb (osäker sändning); banan är spärrad tills sessionen släpps',
};
export const reasonText = code => (code ? (REASONS[code] ? `${REASONS[code]} (${code})` : String(code)) : null);
// Varför banan inte tog emot (detail, 11 nov 2026): driftens underorsak bakom drift_not_admitting.
const DETAILS = {
  worker_starting: 'den varmhållna workern startar fortfarande',
  worker_unknown: 'workern väntar på en GPU eller är ohälsosam',
  session_open: 'ett annat jobb för dealern är öppet i journalen',
  submission_pending: 'en osäker sändning väntar på att släppas',
  provider_busy: 'RunPod visar ett jobb på endpointen',
  queued_jobs: 'ett jobb står i kö på endpointen',
  off: 'driftläget är Av',
  draining: 'banan töms efter Av',
  applying: 'driftläget har inte hunnit slå igenom',
  observation_stale: 'driftens avläsning är för gammal',
  observation_missing: 'driften har ingen avläsning (motorn startade nyss eller en avläsning föll)',
  // Vilken del av planen som skilde (opening_line_plan_changed, 11 nov 2026).
  start_reveals: 'given vände eller avgjorde direkt (blackjack): då sägs ingen replik',
  round: 'given hörde till en annan runda',
  takes: 'given delades med andra klipp än repliken gjordes för (platserna ändrades)',
  takes_unfilmed: 'givens kort hade inga filmade klipp',
  reservation: 'rundans reservation gällde inte längre repliken',
  renders: 'platserna ändrades fler gånger än en runda gör om repliken',
  no_seats: 'ingen plats med insats fanns kvar',
};
export const detailText = code => (code ? (DETAILS[code] ? `${DETAILS[code]} (${code})` : String(code)) : null);
const withDetail = (text, detail) => [text, detailText(detail)].filter(Boolean).join(': ');
const PROVIDER = 'jobbet avbröts hos RunPod: nästa svar blir kallt (cancel:provider)';
// Förladdningen (moving_speech_preload): varför den hoppades över.
const PRELOAD_SKIPS = {
  loaded: 'modellen var redan laddad av ett tidigare jobb',
  busy: 'en fråga eller replik var redan på väg (dess eget jobb laddar modellen); motorn frågar igen',
  running: 'en förladdning eller ett jobb som får ladda klart pågick redan; motorn frågar igen',
  unsupported: 'dealern har ingen talbank i motorn',
  bank_not_ready: 'dealerns talbank verifieras fortfarande (efter en motordeploy); motorn frågar igen',
  unconfigured: 'motorn saknar läsningen av bankens underlag',
};

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const sec = ms => (ms === null ? null : Math.round(ms / 100) / 10);
const median = values => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2 * 10) / 10;
};

function coldness(ev) {
  const ready = num(ev.workerReadyMs);
  if (ready !== null && ready > COLD_MS) return 'kall';
  if (ev.workerState === 'cold') return 'kall';
  if (ev.workerState === 'warm' || ev.warmHit === true) return 'varm';
  return null;
}

// Kopplar ihop raderna till rader. Osäker koppling syns i `anmarkning` hellre än att gissas.
export function buildReport(events, { dealer = null } = {}) {
  const used = new Set();
  const by = name => events.filter(e => e.name === name);
  const starts = by('moving_speech_start');
  const streams = by('moving_speech_stream_timing');
  const interrupts = by('moving_speech_stream_interrupted');
  const failures = by('moving_speech_preparation_failed');
  const ends = by('moving_speech_session_end');
  const providerCancels = ends.filter(e => e.ev.cancel === 'provider').map(e => e.t);
  const rows = [];

  const take = (list, ok, near) => {
    const c = list.filter(e => !used.has(e) && ok(e));
    c.sort((a, b) => Math.abs(a.t - near) - Math.abs(b.t - near));
    return c;
  };
  const streamStuff = (stream, row) => {
    const id = stream.ev.streamId;
    const interrupt = id ? interrupts.find(e => e.ev.streamId === id) : null;
    const end = id ? ends.find(e => e.ev.streamId === id) : null;
    if (interrupt) used.add(interrupt);
    if (end) used.add(end);
    if (interrupt) row.anmarkningar.push(`avbröts: ${reasonText(interrupt.ev.cause ?? interrupt.ev.code)}`);
    if (end?.ev.cancel === 'provider') row.anmarkningar.push(PROVIDER);
  };

  // Frågor: en rad per shared_room_chat_timing.
  for (const chat of by('shared_room_chat_timing')) {
    const total = num(chat.ev.totalMs) ?? 0;
    const qStart = chat.t - total;
    const row = { typ: 'fråga', t: qStart, utfall: null, dealerId: null, vantanS: sec(num(chat.ev.firstFrameMs)), temp: coldness(chat.ev), tider: null, anmarkningar: [], extra: { chat: chat.ev } };
    row.tider = {
      textS: sec(['memberMs', 'contextMs', 'memoryMs', 'speechSelectMs', 'modelMs', 'answerCheckMs', 'reactionWaitMs'].reduce((s, k) => s + (num(chat.ev[k]) ?? 0), 0)),
      forvarmningS: sec(num(chat.ev.prewarmMs)),
      workerRedoS: sec(num(chat.ev.workerReadyMs)),
    };
    const speech = chat.ev.speech;
    if (speech === 'stream') {
      const near = take(starts, s => s.t >= qStart - 1000 && s.t <= chat.t + 2000, chat.t);
      const start = near[0];
      if (!start) { row.utfall = 'tal, ström ej funnen'; row.anmarkningar.push('ingen moving_speech_start hittades i fönstret: kopplingen är osäker'); }
      else {
        used.add(start);
        if (near.length > 1) row.anmarkningar.push('flera svar överlappade: kopplingen till talet är osäker');
        row.dealerId = start.ev.dealerId ?? null;
        row.extra.start = start.ev;
        if (row.vantanS === null) row.vantanS = sec(num(start.ev.textToFirstFrameMs));
        if (!row.temp) row.temp = coldness(start.ev);
        const next = starts.find(s => s.t > start.t && s.ev.dealerId === start.ev.dealerId);
        const stream = take(streams, s => s.t >= start.t && s.ev.dealerId === start.ev.dealerId && (!next || s.t <= next.t + 1000), start.t)
          .sort((a, b) => a.t - b.t)[0];
        if (!stream) { row.utfall = 'tal, ström ej funnen'; row.anmarkningar.push('ingen talström hittades efter starten'); }
        else {
          used.add(stream);
          row.extra.stream = stream.ev;
          row.utfall = stream.ev.outcome === 'interrupted' ? 'tal, avbrutet' : 'tal, klart';
          if (num(stream.ev.maxGapMs) > GAP_MS) row.anmarkningar.push(`glapp i munrutorna: ${fmt(sec(num(stream.ev.maxGapMs)))} s (ljudet pausade troligen)`);
          streamStuff(stream, row);
        }
      }
    } else {
      row.utfall = speech === 'none' ? 'inget tal' : 'bara text';
      const fail = take(failures, f => f.t >= qStart - 1000 && f.t <= chat.t + 2000, chat.t)[0];
      if (fail) { used.add(fail); row.anmarkningar.push(reasonText(fail.ev.cause ?? fail.ev.code)); row.extra.failure = fail.ev; }
    }
    if (chat.ev.roundChanged === true) row.anmarkningar.push('rundan bytte före textsvaret; svaret gick ut ändå');
    if (chat.ev.error) row.anmarkningar.push(`fel: ${chat.ev.error}`);
    row.provider = providerCancels.some(c => qStart >= c - 5000 && qStart - c < 10 * 60_000 && !rowsBetween(rows, c, qStart));
    rows.push(row);
  }

  // Svar som började talas utan chattfråga (till exempel reaktioner).
  for (const start of starts.filter(s => !used.has(s))) {
    used.add(start);
    const row = { typ: 'svar utan chattfråga', t: start.t, utfall: 'tal', dealerId: start.ev.dealerId ?? null, vantanS: sec(num(start.ev.textToFirstFrameMs)), temp: coldness(start.ev), tider: null, anmarkningar: [], extra: { start: start.ev } };
    const next = starts.find(s => s.t > start.t && s.ev.dealerId === start.ev.dealerId);
    const stream = take(streams, s => s.t >= start.t && s.ev.dealerId === start.ev.dealerId && (!next || s.t <= next.t + 1000), start.t).sort((a, b) => a.t - b.t)[0];
    if (stream) {
      used.add(stream);
      row.extra.stream = stream.ev;
      row.utfall = stream.ev.outcome === 'interrupted' ? 'tal, avbrutet' : 'tal, klart';
      if (num(stream.ev.maxGapMs) > GAP_MS) row.anmarkningar.push(`glapp i munrutorna: ${fmt(sec(num(stream.ev.maxGapMs)))} s (ljudet pausade troligen)`);
      streamStuff(stream, row);
    } else row.anmarkningar.push('ingen talström hittades: osäker koppling');
    rows.push(row);
  }

  // Avbrott och misslyckade förberedelser som inte hörde till en fråga.
  for (const e of interrupts.filter(x => !used.has(x))) {
    used.add(e);
    const end = e.ev.streamId ? ends.find(x => x.ev.streamId === e.ev.streamId && !used.has(x)) : null;
    if (end) used.add(end);
    const row = { typ: 'avbrott', t: e.t, utfall: 'tal, avbrutet', dealerId: e.ev.dealerId ?? null, vantanS: null, temp: null, tider: null, anmarkningar: [`avbröts: ${reasonText(e.ev.cause ?? e.ev.code)}`], extra: { interrupt: e.ev } };
    if (end?.ev.cancel === 'provider') row.anmarkningar.push(PROVIDER);
    rows.push(row);
  }
  for (const e of failures.filter(x => !used.has(x))) {
    used.add(e);
    rows.push({ typ: 'avbrott', t: e.t, utfall: 'bara text', dealerId: e.ev.dealerId ?? null, vantanS: null, temp: null, tider: null, anmarkningar: [withDetail(reasonText(e.ev.cause ?? e.ev.code), e.ev.detail)], extra: { failure: e.ev } });
  }
  for (const e of ends.filter(x => !used.has(x) && x.ev.cancel === 'provider')) {
    used.add(e);
    rows.push({ typ: 'avbrott', t: e.t, utfall: 'GPU-jobb avbrutet', dealerId: null, vantanS: null, temp: null, tider: null, anmarkningar: [PROVIDER], extra: { end: e.ev } });
  }

  // Förladdningen av modellen när varmhållningen börjar: started -> ready -> (adopted | failed), eller started -> failed.
  // Ett försök per dealer i taget; skipped är en egen rad. ready är inte sista steget: en fråga kan ta över jobbet.
  const loading = new Map();
  const finishPreload = group => {
    const last = group.steps.at(-1), ready = group.steps.find(s => s.ev.mode === 'ready'), mode = last.ev.mode;
    const row = { typ: 'förladdning', t: group.t, utfall: 'förladdning utan slut i fönstret', dealerId: group.dealerId, vantanS: sec(num((ready ?? last).ev.ms)), temp: null, tider: null,
      anmarkningar: [], extra: { steps: group.steps.map(s => ({ t: new Date(s.t).toISOString(), ...s.ev })) }, preload: mode };
    const kept = group.steps.find(s => s.ev.mode === 'kept');
    if (kept) row.anmarkningar.push(kept.ev.reason === 'opening_dropped' ? 'jobbet var en sen öppningsreplik som fick ladda klart' : 'jobbet var en fråga som försvann och fick ladda klart');
    const attempt = num(group.steps.find(s => num(s.ev.attempt) !== null)?.ev.attempt);
    if (attempt) row.anmarkningar.push(`omförsök ${attempt}`);
    if (mode === 'ready') row.utfall = 'modellen laddad';
    else if (mode === 'adopted') { row.utfall = 'modellen laddad, jobbet övertaget av en fråga'; row.vantanS = sec(num(last.ev.ms)); }
    else if (mode === 'failed') {
      row.utfall = ready ? 'modellen laddad, avslutet misslyckades' : 'förladdning misslyckades';
      row.anmarkningar.push(withDetail([last.ev.reason, reasonText(last.ev.code)].filter(Boolean).join(': '), last.ev.detail) || 'ingen orsak angiven');
    }
    rows.push(row);
  };
  for (const e of by('moving_speech_preload')) {
    const key = e.ev.dealerId ?? '', dealerId = e.ev.dealerId ?? null;
    if (e.ev.mode === 'skipped') {
      rows.push({ typ: 'förladdning', t: e.t, utfall: 'förladdning hoppades över', dealerId, vantanS: null, temp: null, tider: null,
        anmarkningar: [PRELOAD_SKIPS[e.ev.reason] ? `${PRELOAD_SKIPS[e.ev.reason]} (${e.ev.reason})` : e.ev.reason ?? 'ingen orsak angiven'], extra: { preload: e.ev }, preload: 'skipped' });
      continue;
    }
    if (['started', 'kept'].includes(e.ev.mode) && loading.has(key)) { finishPreload(loading.get(key)); loading.delete(key); }
    if (!loading.has(key)) loading.set(key, { t: e.t - (e.ev.mode === 'started' ? 0 : num(e.ev.ms) ?? 0), dealerId, steps: [] });
    loading.get(key).steps.push(e);
    if (['adopted', 'failed'].includes(e.ev.mode)) { finishPreload(loading.get(key)); loading.delete(key); }
  }
  for (const group of loading.values()) finishPreload(group);

  // Öppningsreplikens steg hör ihop per dealer: requested -> ... -> used/dropped/unheard.
  const open = new Map();
  const finish = (group, endEvent) => {
    const steps = group.steps;
    const ready = steps.find(s => s.name === 'opening_line_ready');
    const row = { typ: 'öppningsreplik', t: group.t, utfall: 'öppningsreplik, utfall okänt', dealerId: group.dealerId, vantanS: null, temp: null, tider: null, anmarkningar: [], extra: { steps: steps.map(s => ({ name: s.name, t: new Date(s.t).toISOString(), ...s.ev })) }, opening: null };
    const sinceMs = num((endEvent ?? ready)?.ev.sinceMs);
    row.vantanS = sec(sinceMs ?? (ready ? num(ready.ev.sinceMs) : null));
    // Förbuffring (11 nov 2026): biljetten gick ut när repliken var klar, så webbläsaren hade den laddad före given.
    const buffered = steps.find(s => s.name === 'opening_line_buffered');
    if (buffered) row.anmarkningar.push(`förbuffrad i ${num(buffered.ev.sockets) ?? '?'} webbläsare före given`);
    if (!endEvent) { row.anmarkningar.push('rundan saknar slutsteg i fönstret'); }
    else if (endEvent.name === 'opening_line_used') { row.utfall = 'öppningsreplik sagd under given'; row.opening = { sagd: true }; }
    else if (endEvent.name === 'opening_line_dropped') {
      // En klar replik som given inte kunde bära (till exempel blackjack direkt) hann, men sades inte.
      row.utfall = endEvent.ev.reason === 'opening_line_plan_changed' ? 'öppningsreplik sades inte' : 'öppningsreplik hann inte';
      row.opening = { slappt: endEvent.ev.reason ?? 'okänd orsak' };
      row.anmarkningar.push(withDetail(reasonText(endEvent.ev.reason), endEvent.ev.detail) || 'ingen orsak angiven');
    } else { row.utfall = 'öppningsreplik hördes inte'; row.opening = { ohord: true }; }
    rows.push(row);
  };
  for (const e of events.filter(x => x.name.startsWith('opening_line_'))) {
    const key = e.ev.dealerId ?? '';
    const terminal = ['opening_line_used', 'opening_line_dropped', 'opening_line_unheard'].includes(e.name);
    if (e.name === 'opening_line_requested') {
      if (open.has(key)) finish(open.get(key), null);
      open.set(key, { t: e.t, dealerId: e.ev.dealerId ?? null, steps: [e] });
    } else if (open.has(key)) {
      const group = open.get(key);
      group.steps.push(e);
      if (terminal) { finish(group, e); open.delete(key); }
    } else if (terminal) {
      finish({ t: e.t, dealerId: e.ev.dealerId ?? null, steps: [e] }, e);
    }
  }
  for (const group of open.values()) finish(group, null);

  let out = rows.sort((a, b) => a.t - b.t);
  if (dealer) out = out.filter(r => r.dealerId === dealer);
  return { rows: out, summary: summarize(out, streams, dealer) };
}

const rowsBetween = (rows, from, to) => rows.some(r => r.typ === 'fråga' && r.t > from && r.t < to);

function summarize(rows, streams, dealer) {
  const questions = rows.filter(r => r.typ === 'fråga');
  const waits = temp => questions.filter(r => r.temp === temp && r.vantanS !== null).map(r => r.vantanS);
  const cold = questions.filter(r => r.temp === 'kall');
  const dropped = {};
  for (const r of rows) if (r.opening?.slappt) dropped[r.opening.slappt] = (dropped[r.opening.slappt] ?? 0) + 1;
  const scoped = dealer ? streams.filter(s => s.ev.dealerId === dealer) : streams;
  const gaps = scoped.map(s => num(s.ev.maxGapMs)).filter(v => v !== null);
  return {
    fragor: questions.length,
    medTal: questions.filter(r => r.utfall === 'tal, klart' || r.utfall === 'tal, ström ej funnen').length,
    bataraText: questions.filter(r => r.utfall === 'bara text' || r.utfall === 'inget tal').length,
    avbrutna: questions.filter(r => r.utfall === 'tal, avbrutet').length,
    varm: { antal: questions.filter(r => r.temp === 'varm').length, medianS: median(waits('varm')), samstS: waits('varm').length ? Math.max(...waits('varm')) : null },
    kall: { antal: cold.length, medianS: median(waits('kall')), samstS: waits('kall').length ? Math.max(...waits('kall')) : null },
    kallstarter: cold.length,
    kallstarterEfterRunpodAvbrott: cold.filter(r => r.provider).length,
    runpodAvbrott: rows.filter(r => r.anmarkningar.includes(PROVIDER)).length,
    oppningSagda: rows.filter(r => r.opening?.sagd).length,
    oppningOhorda: rows.filter(r => r.opening?.ohord).length,
    oppningSlappta: dropped,
    forladdningar: { klara: rows.filter(r => r.preload === 'ready' || r.preload === 'adopted').length, overtagna: rows.filter(r => r.preload === 'adopted').length,
      misslyckade: rows.filter(r => r.preload === 'failed').length, overhoppade: rows.filter(r => r.preload === 'skipped').length },
    stromMedGlapp: gaps.filter(g => g > GAP_MS).length,
    stromAntal: gaps.length,
    storstaGlappMs: gaps.length ? Math.max(...gaps) : null,
  };
}

// ---- Utskrift ----------------------------------------------------------------------------------
const clock = (ms, tz) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(ms);
const stamp = ms => `${clock(ms, TZ)} (UTC ${clock(ms, 'UTC')})`;
const fmt = v => (v === null || v === undefined ? '-' : String(v).replace('.', ','));

export function renderText(report, { fetched, windowMs, dealer } = {}) {
  const lines = [];
  if (windowMs) lines.push(`Fönster: ${new Date(windowMs[0]).toISOString()} till ${new Date(windowMs[1]).toISOString()}${dealer ? `, dealer ${dealer}` : ''}`);
  if (fetched) {
    lines.push(`Läste ${fetched.entries} loggrader i ${fetched.pages} sidor.`);
    if (fetched.capped) lines.push(`OBS: taket på ${MAX_PAGES} sidor nåddes; fönstrets slut är inte läst. Välj ett kortare fönster.`);
  }
  lines.push('', ['tid (Stockholm)', 'vad', 'utfall', 'väntan s', 'kall/varm', 'var tiden gick (s)', 'anmärkning'].join(' | '));
  for (const r of report.rows) {
    const t = r.tider ? `text ${fmt(r.tider.textS)} / förvärmning ${fmt(r.tider.forvarmningS)} / worker redo ${fmt(r.tider.workerRedoS)}` : '-';
    const note = [...r.anmarkningar, ...(r.provider ? ['följde direkt på ett RunPod-avbrott'] : [])].filter(Boolean).join('; ') || '-';
    lines.push([stamp(r.t), `${r.typ}${r.dealerId ? ` (${r.dealerId})` : ''}`, r.utfall, fmt(r.vantanS), r.temp ?? '-', t, note].join(' | '));
  }
  if (!report.rows.length) lines.push('(inga rader i fönstret)');
  const s = report.summary;
  const w = x => (x.antal ? `${x.antal} st, median ${fmt(x.medianS)} s, sämst ${fmt(x.samstS)} s` : 'inga');
  const dropped = Object.entries(s.oppningSlappta).map(([k, n]) => `${n} x ${reasonText(k)}`).join(', ') || 'inga';
  lines.push('', 'Sammanfattning',
    `- Frågor: ${s.fragor} (tal ${s.medTal}, bara text ${s.bataraText}, avbrutna ${s.avbrutna})`,
    `- Väntan, varma svar: ${w(s.varm)}`,
    `- Väntan, kalla svar: ${w(s.kall)}`,
    `- Kallstarter: ${s.kallstarter}, varav ${s.kallstarterEfterRunpodAvbrott} direkt efter ett RunPod-avbrott (${s.runpodAvbrott} avbrott hos RunPod i fönstret)`,
    `- Öppningsrepliker: sagda ${s.oppningSagda}, hördes inte ${s.oppningOhorda}, släppta: ${dropped}`,
    `- Förladdningar av modellen: klara ${s.forladdningar.klara} (varav ${s.forladdningar.overtagna} övertagna av en fråga), misslyckade ${s.forladdningar.misslyckade}, överhoppade ${s.forladdningar.overhoppade}`,
    `- Talströmmar: ${s.stromAntal}, största glapp ${s.storstaGlappMs === null ? '-' : `${s.storstaGlappMs} ms`}, med glapp över ${GAP_MS} ms: ${s.stromMedGlapp}`);
  return lines.join('\n');
}

// ---- Körning -----------------------------------------------------------------------------------
export async function runTalLogg(argv, { fetchImpl = fetch, now = Date.now(), getKey, registry, out = line => process.stdout.write(`${line}\n`) } = {}) {
  const opts = parseArgs(argv, now);
  const reg = registry ?? JSON.parse(readFileSync(resolve(toolRoot, 'tools/render-services.json'), 'utf8'));
  const key = await getKey();
  const fetched = await fetchLogs({ fetchImpl, key, workspace: reg.workspace, resource: reg.services['croupier-v3'].id, fromMs: opts.fromMs, toMs: opts.toMs });
  const report = buildReport(parseEntries(fetched.entries), { dealer: opts.dealer });
  const meta = { entries: fetched.entries.length, pages: fetched.pages, capped: fetched.capped };
  if (opts.json) {
    out(JSON.stringify({ window: { from: new Date(opts.fromMs).toISOString(), to: new Date(opts.toMs).toISOString(), dealer: opts.dealer }, fetched: meta,
      rows: report.rows.map(r => ({ ...r, t: new Date(r.t).toISOString(), tidStockholm: clock(r.t, TZ), tidUtc: clock(r.t, 'UTC') })), summary: report.summary }, null, 2));
  } else out(renderText(report, { fetched: meta, windowMs: [opts.fromMs, opts.toMs], dealer: opts.dealer }));
  return report;
}

async function defaultKey() {
  if (process.env.RENDER_API_KEY) return process.env.RENDER_API_KEY;
  return readRenderKey(await gitAdapter(toolRoot).envFiles());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runTalLogg(process.argv.slice(2), { getKey: defaultKey }).catch(error => {
    // Felmeddelandet innehåller aldrig nyckeln: den finns bara i Authorization-huvudet.
    process.stderr.write(`${error?.code ?? error?.message ?? 'fel'}\n`);
    process.exitCode = 1;
  });
}
