import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, fetchLogs, parseArgs, parseEntries, reasonText, renderText, runTalLogg } from '../../tools/tal-logg.mjs';

// Fasta loggrader (verkliga former från 10 november 2026). Nätet är en attrapp.
const T0 = Date.parse('2026-11-10T15:00:00.000Z');
const at = (sec, ev) => ({ timestamp: new Date(T0 + sec * 1000).toISOString(), message: JSON.stringify({ source: 'game', ...ev }) });
const chat = (totalMs, extra) => ({ event: 'shared_room_chat_timing', totalMs, memberMs: 179, contextMs: 589, memoryMs: 1025, speechSelectMs: 153, modelMs: 2243, answerCheckMs: 1239,
  reactionWaitMs: 0, speechMs: 10846, prewarmMs: 7856, workerReadyMs: 14560, ttsFirstByteMs: 9770, firstFrameMs: 17048, warmHit: true, speech: 'stream', reaction: 'none', routeStage: 'relay', ...extra });
const start = extra => ({ event: 'moving_speech_start', dealerId: 'maud', room: true, workerState: 'warm', warmHit: true, textToFirstFrameMs: 8266, ...extra });
const stream = (id, extra) => ({ event: 'moving_speech_stream_timing', streamId: id, dealerId: 'maud', room: true, outcome: 'complete', chunks: 12, frames: 136, firstChunkMs: 1062, totalMs: 3583, maxGapMs: 312, meanGapMs: 171, ...extra });
const ID1 = 'a'.repeat(32), ID2 = 'b'.repeat(32), ID3 = 'c'.repeat(32), ID4 = 'd'.repeat(32);

const entries = [
  // 1. varmt svar med tal
  at(10, start({ extraMs: 5 })), at(14, stream(ID1)), at(20, chat(16528)),
  // 2. avbrott hos RunPod, sedan kallt svar
  at(100, { event: 'moving_speech_session_end', streamId: ID2, reason: 'cancelled', cancel: 'provider', status: 'CANCELLED', outcome: 'released', ms: 337 }),
  at(130, start({ workerState: 'cold', warmHit: false, textToFirstFrameMs: 50000 })), at(140, stream(ID3, { maxGapMs: 1400 })),
  at(150, chat(40000, { workerReadyMs: 49000, firstFrameMs: 52000, warmHit: false })),
  // 3. bara text, banan tog inte emot
  at(200, { event: 'moving_speech_preparation_failed', code: 'moving_speech_unavailable', phase: 'guard', streamId: null, requestId: null, cause: 'drift_not_admitting' }),
  at(201, chat(6000, { speech: 'text-only', workerReadyMs: undefined, firstFrameMs: undefined, prewarmMs: undefined, warmHit: undefined })),
  // 4. avbruten ström
  at(300, start()), at(304, stream(ID4, { outcome: 'interrupted' })),
  at(305, { event: 'moving_speech_stream_interrupted', code: 'moving_speech_no_listeners', phase: 'chunk-current', streamId: ID4, cause: 'moving_speech_no_listeners' }),
  at(308, chat(9000)),
  // 5. öppningsrepliker: sagd och släppt
  at(400, { event: 'opening_line_requested', dealerId: 'maud' }), at(402, { event: 'opening_line_text', dealerId: 'maud', sinceMs: 2000 }),
  at(406, { event: 'opening_line_ready', dealerId: 'maud', sinceMs: 6000 }), at(410, { event: 'opening_line_used', dealerId: 'maud', sinceMs: 10000 }),
  at(500, { event: 'opening_line_requested', dealerId: 'maud' }), at(521, { event: 'opening_line_dropped', dealerId: 'maud', reason: 'opening_line_late', sinceMs: 21000 }),
  // 6. förladdningar: klar, övertagen av en fråga, misslyckad och överhoppad
  at(700, { event: 'moving_speech_preload', dealerId: 'maud', mode: 'started', ms: 0, reason: 'auto' }), at(783, { event: 'moving_speech_preload', dealerId: 'maud', mode: 'ready', ms: 83000 }),
  at(800, { event: 'moving_speech_preload', dealerId: 'vera-v1', mode: 'started', ms: 0, reason: 'auto' }), at(860, { event: 'moving_speech_preload', dealerId: 'vera-v1', mode: 'ready', ms: 60000 }),
  at(861, { event: 'moving_speech_preload', dealerId: 'vera-v1', mode: 'adopted', ms: 60400 }),
  at(900, { event: 'moving_speech_preload', dealerId: 'maud', mode: 'started', ms: 0, reason: 'auto' }),
  at(905, { event: 'moving_speech_preload', dealerId: 'maud', mode: 'failed', ms: 5000, reason: 'guard', code: 'drift_not_admitting' }),
  at(950, { event: 'moving_speech_preload', dealerId: 'maud', mode: 'skipped', ms: 0, reason: 'loaded' }),
  { timestamp: new Date(T0 + 600e3).toISOString(), message: 'inte json alls' },
  at(601, { event: 'annan_handelse' }),
];

test('tolkar bara kända JSON-rader och hoppar över resten', () => {
  assert.equal(parseEntries(entries).length, entries.length - 2);
  assert.equal(parseEntries([{ timestamp: entries[0].timestamp, message: '{"event":"moving_speech_start","source":"web"}' }]).length, 0);
});

test('kopplar ihop frågor, tal, avbrott, bara-text och öppningsrepliker', () => {
  const { rows, summary } = buildReport(parseEntries(entries));
  const q = rows.filter(r => r.typ === 'fråga');
  assert.equal(q.length, 4);
  assert.deepEqual(q.map(r => r.utfall), ['tal, klart', 'tal, klart', 'bara text', 'tal, avbrutet']);
  assert.deepEqual(q.map(r => r.temp), ['varm', 'kall', null, 'varm']);
  assert.equal(q[0].vantanS, 17);
  assert.equal(q[0].dealerId, 'maud');
  assert.equal(q[1].provider, true, 'det kalla svaret följde på cancel:provider');
  assert.ok(q[1].anmarkningar.some(n => n.includes('glapp')));
  assert.ok(q[2].anmarkningar[0].includes('banan tog inte emot') && q[2].anmarkningar[0].includes('drift_not_admitting'));
  assert.ok(q[3].anmarkningar.some(n => n.includes('ingen lyssnade längre')));
  assert.ok(rows.some(r => r.typ === 'avbrott' && r.anmarkningar.some(n => n.includes('cancel:provider'))));
  const open = rows.filter(r => r.typ === 'öppningsreplik');
  assert.deepEqual(open.map(r => r.utfall), ['öppningsreplik sagd under given', 'öppningsreplik hann inte']);
  assert.ok(open[1].anmarkningar[0].includes('hann inte bli klar före given'));
  const preloads = rows.filter(r => r.typ === 'förladdning');
  assert.deepEqual(preloads.map(r => [r.dealerId, r.utfall, r.vantanS]), [['maud', 'modellen laddad', 83], ['vera-v1', 'modellen laddad, jobbet övertaget av en fråga', 60.4],
    ['maud', 'förladdning misslyckades', 5], ['maud', 'förladdning hoppades över', null]]);
  assert.ok(preloads[2].anmarkningar[0].includes('guard') && preloads[2].anmarkningar[0].includes('drift_not_admitting'));
  assert.ok(preloads[3].anmarkningar[0].includes('redan laddad'));
  assert.deepEqual(summary.forladdningar, { klara: 2, overtagna: 1, misslyckade: 1, overhoppade: 1 });
  assert.equal(summary.fragor, 4);
  assert.equal(summary.medTal, 2);
  assert.equal(summary.bataraText, 1);
  assert.equal(summary.avbrutna, 1);
  assert.equal(summary.kallstarter, 1);
  assert.equal(summary.kallstarterEfterRunpodAvbrott, 1);
  assert.equal(summary.oppningSagda, 1);
  assert.deepEqual(summary.oppningSlappta, { opening_line_late: 1 });
  assert.equal(summary.storstaGlappMs, 1400);
  assert.equal(summary.stromMedGlapp, 1);
  assert.equal(summary.varm.samstS, 17);
});

// 11 nov 2026: repliken förbuffras i webbläsaren före given, och en klar replik som given inte bar säger vilken del som skilde.
test('öppningsrepliken: förbuffringen syns, och en släppt klar replik säger varför', () => {
  const { rows } = buildReport(parseEntries([
    at(10, { event: 'opening_line_requested', dealerId: 'blankurius' }), at(14, { event: 'opening_line_ready', dealerId: 'blankurius', sinceMs: 4100, renders: 1 }),
    at(14, { event: 'opening_line_buffered', dealerId: 'blankurius', sinceMs: 4110, sockets: 2 }), at(31, { event: 'opening_line_used', dealerId: 'blankurius', sinceMs: 21000, ver: 26 }),
    at(60, { event: 'opening_line_requested', dealerId: 'blankurius' }), at(64, { event: 'opening_line_ready', dealerId: 'blankurius', sinceMs: 4000, renders: 1 }),
    at(64, { event: 'opening_line_buffered', dealerId: 'blankurius', sinceMs: 4010, sockets: 1 }),
    at(80, { event: 'opening_line_dropped', dealerId: 'blankurius', reason: 'opening_line_plan_changed', detail: 'start_reveals', sinceMs: 20652 }),
  ]));
  const open = rows.filter(r => r.typ === 'öppningsreplik');
  assert.deepEqual(open.map(r => r.utfall), ['öppningsreplik sagd under given', 'öppningsreplik sades inte']);
  assert.ok(open[0].anmarkningar.some(n => n === 'förbuffrad i 2 webbläsare före given'));
  assert.ok(open[1].anmarkningar.some(n => n.includes('opening_line_plan_changed') && n.includes('blackjack') && n.includes('start_reveals')));
});

test('dealerfiltret och utskriften', () => {
  const events = parseEntries(entries);
  assert.equal(buildReport(events, { dealer: 'nobody' }).rows.length, 0);
  const text = renderText(buildReport(events), { fetched: { entries: 5, pages: 1, capped: true }, windowMs: [T0, T0 + 1000] });
  assert.match(text, /taket på 60 sidor nåddes/);
  assert.match(text, /Sammanfattning/);
  assert.equal(reasonText('okand_kod'), 'okand_kod');
  assert.match(reasonText('generated_speech_moving_capacity_unverified'), /inget skickades \(generated_speech_moving_capacity_unverified\)$/);
  assert.match(reasonText('generated_speech_moving_submission_unknown'), /osäker sändning/);
  assert.match(reasonText('stale_round_revision'), /^frågan blev inaktuell .*\(stale_round_revision\)$/);
  // 10 november: ett svar som gick ut fast rundan bytte före texten syns som en anmärkning.
  const moved = buildReport(parseEntries([at(700, chat(9000, { speech: 'none', roundChanged: true }))])).rows[0];
  assert.equal(moved.extra.chat.roundChanged, true);
  assert.ok(moved.anmarkningar.some(n => n.includes('rundan bytte före textsvaret')));
});

test('hämtningen paginerar, väntar på 429 och slår i taket', async () => {
  const pages = [{ logs: [{ timestamp: 'a', message: '1' }], hasMore: true, nextStartTime: 'n1' }, { logs: [{ timestamp: 'b', message: '2' }], hasMore: false }];
  let calls = 0;
  const waits = [];
  const fetchImpl = async (url, init) => {
    calls++;
    assert.equal(init.headers.Authorization, 'Bearer fixture-key');
    if (calls === 1) return new Response('{}', { status: 429, headers: { 'retry-after': '3' } });
    return new Response(JSON.stringify(pages[calls - 2]), { status: 200 });
  };
  const result = await fetchLogs({ fetchImpl, key: 'fixture-key', workspace: 'tea-x', resource: 'srv-y', fromMs: 0, toMs: 1000, sleep: ms => waits.push(ms) });
  assert.equal(result.entries.length, 2);
  assert.equal(result.pages, 2);
  assert.deepEqual(waits, [3000]);
  const endless = async () => new Response(JSON.stringify({ logs: [], hasMore: true, nextStartTime: 'x' }), { status: 200 });
  const capped = await fetchLogs({ fetchImpl: endless, key: 'k', workspace: 'w', resource: 'r', fromMs: 0, toMs: 1000, maxPages: 3 });
  assert.equal(capped.capped, true);
  await assert.rejects(fetchLogs({ fetchImpl: async () => new Response('{}', { status: 401 }), key: 'k', workspace: 'w', resource: 'r', fromMs: 0, toMs: 1000 }), /401/);
});

test('argument och --json utan nyckel i utskriften', async () => {
  assert.throws(() => parseArgs(['--nonsense']));
  assert.throws(() => parseArgs(['--minutes', '0']));
  assert.equal(parseArgs(['--minutes', '30'], 1_800_000).fromMs, 0);
  const lines = [];
  const fetchImpl = async () => new Response(JSON.stringify({ logs: entries, hasMore: false }), { status: 200 });
  await runTalLogg(['--json', '--from', '2026-11-10T14:00:00Z', '--to', '2026-11-10T16:00:00Z'], {
    fetchImpl, getKey: async () => 'fixture-secret-key', registry: { workspace: 'tea-x', services: { 'croupier-v3': { id: 'srv-y' } } }, out: l => lines.push(l) });
  const json = JSON.parse(lines.join('\n'));
  assert.ok(json.rows.length >= 7);
  assert.ok(json.rows.every(r => r.tidStockholm && r.tidUtc));
  assert.equal(json.rows.find(r => r.extra.start)?.extra.start.extraMs, 5, 'extra Ms-fält följer med i --json');
  assert.ok(!lines.join('').includes('fixture-secret-key'));
});
