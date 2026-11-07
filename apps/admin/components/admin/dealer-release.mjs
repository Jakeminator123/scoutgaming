import {publishRoomRelease,readRoomRelease,roomReleaseAreas,roomReleaseCanPublish,roomReleaseReceiptText} from '../../client/admin/lib/room-release.mjs';
import {dealerUses} from '../../client/admin/lib/dealers/dealer-coverage.mjs';

// "Spara och publicera" på dealerns sida (Jakob 2026-11-05: en handling i stället för Spara utkast
// och sedan Publicera per spelbord). Knappen står på alla dealerns flikar (dealer-publish.tsx).
// Inga nya serveranrop: projektets sparning (PUT /admin-app/api/project),
// lobbymedia ur grundloopen, spelbordets förhandsvisning (GET room-release) och publicering
// (POST operator-package {action:'publish-room'}) i den ordningen.
//
// publish-room bygger bolagets version N → N+1 (en helhet), men bara spelbord vars egen effekt ändras får nya
// spelinställningar (J08, room-game-publication.mjs); övriga står kvar. Det görs ett anrop per bolag: det första
// spelbord som är redo och saknar egna ändringar
// (spelinställningar, materialval). Övriga spelbord hos bolaget läses om efteråt. Inget anrop
// upprepas automatiskt; en plan kan bara köras en gång.

const enc = encodeURIComponent;
const roomHref = (roomId, flik) => '/admin/rooms/' + enc(roomId) + (flik ? '?flik=' + flik : '');
// Områden som hör till spelbordet och inte till dealerns utkast. De publiceras från spelbordet.
const OWN_AREAS = Object.freeze(['settings', 'roomChoices', 'appearance']);

/** Publiceras härifrån: öppet, publicerat blackjack-spelbord (samma villkor som spelbordets egen Publicera). */
// An older room row without `game` is blackjack, as everywhere else in Admin.
const gameOf = room => room?.game ?? 'blackjack';
export const dealerReleaseEligible = room => room?.published === true && room.state === 'live' && gameOf(room) === 'blackjack';

/** Spelborden som använder dealern: de som kan publiceras här och de som inte kan, med skäl och länk. */
export function dealerReleaseRooms(catalog, dealerId) {
  const administration = catalog?.administration;
  if (!administration || !dealerId) return {eligible:[], skipped:[]};
  const operatorName = id => administration.operators?.find(row => row.id === id)?.name ?? id;
  const eligible = [], skipped = [];
  for (const room of dealerUses(catalog, dealerId).rooms) {
    const row = {roomId:room.id, roomName:room.name || room.id, operatorId:room.operatorId, operatorName:operatorName(room.operatorId)};
    if (dealerReleaseEligible(room)) { eligible.push(row); continue; }
    const reason = gameOf(room) !== 'blackjack' ? 'Roulette publiceras från spelbordet.'
      : room.state !== 'live' ? 'Pausat. Spelbordet publiceras när det är öppet.'
        : 'Ingår inte i bolagets publicerade version ännu.';
    skipped.push({...row, reason, href:roomHref(room.id)});
  }
  return {eligible, skipped};
}

/** Okänt utfall vid publicering: inget svar, 5xx eller ett kvitto som inte kunde bekräftas. */
export const dealerReleaseUnknownOutcome = failure => { const status = failure?.status ?? 0; return status === 0 || status >= 500 || (status >= 200 && status < 300); };

/** Felets omfång: 'all' avbryter resten, 'operator' stoppar bolaget, 'room' bara spelbordet. */
export function dealerReleaseFailureScope(failure, phase = 'publish') {
  const status = Number.isSafeInteger(failure?.status) ? failure.status : 0;
  if (status === 401 || status === 403) return 'all';
  if (failure?.code === 'studio_conflict' && ['project', 'administration'].includes(failure.step)) return 'all';
  if (phase === 'read') return 'room';
  // Okänt utfall: servern kan ha publicerat (inget svar, 5xx, eller ett 2xx-svar vars kvitto inte kunde bekräftas).
  // Inget mer skickas förrän någon läst in igen.
  if (status === 0 || status >= 500 || (status >= 200 && status < 300)) return 'all';
  return 'operator';
}

const ownAreas = preview => roomReleaseAreas(preview).filter(area => OWN_AREAS.includes(area.area) && area.changed);

/**
 * Det användaren bekräftar för ett spelbord: om något ändras, raderna per område och hindren. Samma
 * nyckel vid omläsningen före nästa bolag betyder att samma sak publiceras.
 */
export function dealerReleaseKey(preview) {
  return JSON.stringify({changed:preview?.changed === true, package:preview?.revisions?.package ?? null,
    areas:roomReleaseAreas(preview).map(area => [area.area, area.rows]),
    blockers:(preview?.blockers ?? []).map(row => [row.code, row.area, row.reason ?? null, row.materialReason ?? null, row.roomId ?? null])});
}

/** Spelbordets läge i rutan: ready, blocked, unchanged, own (egna ändringar) eller error. */
export function dealerReleaseRoomState(read) {
  if (!read?.ok) return 'error';
  const preview = read.preview;
  if (preview.blockers.length) return 'blocked';
  if (!preview.changed) return 'unchanged';
  if (ownAreas(preview).length) return 'own';
  return roomReleaseCanPublish(preview) ? 'ready' : 'blocked';
}

/**
 * Planen per bolag ur förhandsvisningarna ({room, read} i ordning). Varje bolag får högst ett mål:
 * det första spelbordet som är redo. Övriga redo spelbord hos samma bolag följer med i bolagets
 * nya version (de använder dealern, så deras effekt ändras) och räknas i "Publicera N spelbord".
 */
export function planDealerRelease(reads) {
  const operators = [];
  for (const {room, read} of reads) {
    let operator = operators.find(row => row.operatorId === room.operatorId);
    if (!operator) operators.push(operator = {operatorId:room.operatorId, operatorName:room.operatorName, packageRevision:null, targetRoomId:null, rooms:[]});
    const state = dealerReleaseRoomState(read);
    const preview = read?.ok ? read.preview : null;
    if (preview && operator.packageRevision === null) operator.packageRevision = preview.revisions.package;
    operator.rooms.push({...room, state, preview, error:read?.ok ? '' : read?.error ?? 'Jämförelsen kunde inte läsas.',
      failure:read?.ok ? null : read ?? null, key:preview ? dealerReleaseKey(preview) : '',
      own:preview ? ownAreas(preview).map(area => area.label) : [], href:roomHref(room.roomId, 'utseende')});
    if (state === 'ready' && !operator.targetRoomId) operator.targetRoomId = room.roomId;
  }
  const ready = operators.reduce((sum, operator) => sum + operator.rooms.filter(row => row.state === 'ready').length, 0);
  return {operators, ready, publishable:operators.filter(row => row.targetRoomId).length};
}

const failed = (scope, failure, text) => ({ok:false, scope, status:failure?.status ?? 0, code:failure?.code, error:text ?? failure?.error ?? 'Åtgärden misslyckades.', failure});

/**
 * Före publiceringen: spara utkastet (bara om det är osparat), skapa lobbymedia om grundloopen kräver det,
 * och läs varje spelbords förhandsvisning. `control.saveForPublish` är klippkartans sparning; `read` är
 * readRoomRelease med injicerad fetch. onStep får {step:'save'|'lobby'|'read', state, text, done, total}.
 */
export async function prepareDealerRelease({control, version = null, rooms, read = readRoomRelease, fetchImpl, onStep = () => {}, signal} = {}) {
  if (!control || typeof control.saveForPublish !== 'function') return failed('all', null, 'Klippkartan är inte inläst. Läs in sidan igen.');
  const saved = await control.saveForPublish({signal, onStep});
  // Avbrutet efter sparningen: utkastet (och lobbymedia) kan vara sparade; anroparen läser om registret.
  if (signal?.aborted) return {...failed('all', null, 'Avbrutet.'), saved};
  if (!saved?.ok) return {...failed('all', saved, saved?.error ?? 'Utkastet kunde inte sparas.'), step:'save'};
  // En ändrad miljöversion under fliken Miljö sparas också (POST /api/forge/<dealer>/studio). Den är en kandidat och
  // publiceras inte; är den inte giltig säger rutan exakt varför, och publiceringen av utkastet fortsätter.
  let versionSaved = false;
  if (version?.dirty) {
    if (!version.valid) onStep({step:'version', state:'warning', text:'Miljöversionen sparas inte: ' + version.reason + '. Ändringen finns kvar under fliken Miljö.'});
    else {
      onStep({step:'version', state:'running', text:'Sparar miljöversionen…'});
      const result = await version.save();
      versionSaved = result.ok;
      onStep(result.ok ? {step:'version', state:'done', text:'Miljöversion ' + result.sequence + ' är sparad som kandidat. Den publiceras inte.'}
        : {step:'version', state:'warning', text:'Miljöversionen kunde inte sparas: ' + result.error + ' Ändringen finns kvar under fliken Miljö.'});
    }
    if (signal?.aborted) return {...failed('all', null, 'Avbrutet.'), saved, versionSaved};
  }
  // Från det sparade utkastet tills rutan stängs tar kartan inga ändringar: det som jämförs är det som publiceras.
  control.hold?.(true);
  const reads = [];
  const total = rooms.length;
  onStep({step:'read', state:'running', done:0, total});
  for (const room of rooms) {
    if (signal?.aborted) return failed('all', null, 'Avbrutet.');
    let result;
    try { result = await read({operatorId:room.operatorId, roomId:room.roomId, signal, ...(fetchImpl ? {fetchImpl} : {})}); }
    catch (error) { if (signal?.aborted) return failed('all', null, 'Avbrutet.'); throw error; }
    reads.push({room, read:result});
    onStep({step:'read', state:'running', done:reads.length, total});
    if (!result.ok && dealerReleaseFailureScope(result, 'read') === 'all') {
      // Utloggad eller samtidig sparning: övriga spelbord läses inte.
      for (const rest of rooms.slice(reads.length)) reads.push({room:rest, read:{ok:false, status:result.status, error:'Lästes inte: ' + result.error}});
      onStep({step:'read', state:'failed', done:reads.length, total, text:result.error});
      // Inget publiceras efter ett sådant stopp: planen har inget mål förrän någon läst in igen.
      const plan = planDealerRelease(reads);
      for (const operator of plan.operators) operator.targetRoomId = null;
      return {ok:true, saved, versionSaved, plan:{...plan, ready:0, publishable:0}, stopped:result.error};
    }
  }
  onStep({step:'read', state:'done', done:total, total});
  return {ok:true, saved, versionSaved, plan:planDealerRelease(reads)};
}

const runPlans = new WeakSet();

/**
 * Publicerar planen: ett anrop per bolag med målets förhandsvisning. Före bolag 2+ läses målet om
 * (en publicering kan ha höjt projektets eller administrationens revision); samma rader → publicera
 * med den nya token, annars "Ändrat sedan du bekräftade". Efter varje publicering läses bolagets
 * övriga spelbord om. Resultatet är en rad per spelbord: {state, text, receipt?, failure?}.
 * onStep({roomId, state:'publishing'|'reading'|..., text}) för förloppet per rad.
 */
export async function runDealerRelease({plan, read = readRoomRelease, publish = publishRoomRelease, fetchImpl, onStep = () => {}, signal} = {}) {
  if (!plan || runPlans.has(plan)) return {ok:false, results:{}, error:'Publiceringen är redan skickad. Läs in igen för att se läget.'};
  runPlans.add(plan);
  const results = {}, set = (roomId, value) => { results[roomId] = value; onStep({roomId, ...value}); };
  const withFetch = input => fetchImpl ? {...input, fetchImpl} : input;
  let stopped = '', published = 0;
  for (const operator of plan.operators) {
    const target = operator.rooms.find(row => row.roomId === operator.targetRoomId);
    if (!target) continue;
    const following = operator.rooms.filter(row => row.state === 'ready' && row.roomId !== target.roomId);
    const stop = text => { for (const row of [target, ...following]) set(row.roomId, {state:'stopped', text}); };
    if (stopped) { stop('Inget publicerades: ' + stopped); continue; }
    let preview = target.preview;
    if (published > 0) {
      set(target.roomId, {state:'reading', text:'Läser in igen…'});
      const again = await read(withFetch({operatorId:operator.operatorId, roomId:target.roomId, signal}));
      if (!again.ok) {
        set(target.roomId, {state:'failed', text:again.error, failure:again});
        for (const row of following) set(row.roomId, {state:'stopped', text:'Inget publicerades för bolaget.'});
        if (dealerReleaseFailureScope(again) === 'all') stopped = again.error;
        continue;
      }
      if (dealerReleaseKey(again.preview) !== target.key || !roomReleaseCanPublish(again.preview)) {
        set(target.roomId, {state:'changed', text:'Ändrat sedan du bekräftade. Inget publicerades. Läs in igen och granska.'});
        for (const row of following) set(row.roomId, {state:'stopped', text:'Inget publicerades för bolaget.'});
        continue;
      }
      preview = again.preview;
    }
    set(target.roomId, {state:'publishing', text:'Publicerar…'});
    const result = await publish(withFetch({preview}));
    if (!result.ok) {
      const scope = dealerReleaseFailureScope(result);
      set(target.roomId, {state:'failed', text:result.error, failure:result});
      // 413 och andra fel för bolaget: bolagets övriga spelbord försöks inte.
      for (const row of following) set(row.roomId, {state:'stopped', text:'Inget publicerades för bolaget.'});
      if (scope === 'all') stopped = result.error;
      continue;
    }
    published++;
    set(target.roomId, {state:'published', text:roomReleaseReceiptText(result.receipt), receipt:result.receipt});
    // Bolagets övriga spelbord som använder dealern: läses om för att visa det verkliga läget.
    for (const row of operator.rooms.filter(item => item.roomId !== target.roomId && item.state !== 'error')) {
      if (stopped) { set(row.roomId, {state:'stopped', text:'Lästes inte om.'}); continue; }
      set(row.roomId, {state:'reading', text:'Läser in igen…'});
      const after = await read(withFetch({operatorId:operator.operatorId, roomId:row.roomId, signal}));
      if (!after.ok) {
        set(row.roomId, {state:'failed', text:'Läget efter publiceringen kunde inte läsas: ' + after.error, failure:after});
        if (dealerReleaseFailureScope(after, 'read') === 'all') stopped = after.error;
        continue;
      }
      const state = dealerReleaseRoomState(after);
      if (state === 'unchanged') set(row.roomId, {state:'live', text:'Publicerat i version ' + after.preview.revisions.package + '.'});
      else if (state === 'own') set(row.roomId, {state:'own', text:'Egna ändringar kvar (' + ownAreas(after.preview).map(area => area.label).join(', ') + '). Publicera dem från spelbordet.', href:row.href});
      else set(row.roomId, {state:'pending', text:'Inte publicerat än. Öppna spelbordet och publicera där.', href:row.href});
    }
  }
  return {ok:!stopped, results, published, ...(stopped ? {error:stopped} : {})};
}

/**
 * Knappens läge innan den trycks: aktiv när något finns att spara eller publicera, annars gråad med en kort orsak.
 * `reads` är spelbordens jämförelser ({room, read}), null medan de läses. `lobby` säger att lobbybilden behöver göras
 * om (den görs i samma tryck). `blockedBy` är sidans eget hinder (ett öppet formulär, en pågående åtgärd).
 * @returns {{enabled: boolean, reason: string}}
 */
export function dealerPublishState({eligible = 0, reads = null, lobby = false, blockedBy = ''} = {}) {
  if (blockedBy) return {enabled:false, reason:blockedBy};
  if (!eligible) return {enabled:false, reason:'Inget öppet spelbord använder dealern.'};
  if (lobby) return {enabled:true, reason:''};
  if (!reads) return {enabled:false, reason:'Jämför med det publicerade…'};
  // Ett spelbord som inte gick att jämföra, har hinder eller egna ändringar: rutan säger vad som gäller.
  if (reads.some(({read}) => dealerReleaseRoomState(read) !== 'unchanged')) return {enabled:true, reason:''};
  return {enabled:false, reason:'Allt är publicerat.'};
}
