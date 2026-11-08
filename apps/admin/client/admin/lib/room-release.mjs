import {labUrl} from '../../../lib/lab-url.mjs';
import {blockerView} from './blocker-view.mjs';
import {presentationPackageSize} from '../../../../../packages/presentation/contracts/presentation-package-size.mjs';
import {CHIP_SKINS, CONSOLE_THEMES} from '../../../../../packages/presentation/contracts/table-look.mjs';

// Spelbordets publicering i Admin (docs/plans/ADMIN-FORENKLING.md §7). Servern äger alla
// kontroller (apps/admin/lib/rooms/room-release.mjs); här läses förhandsvisningen, kroppen byggs
// exakt av den, kvittot kontrolleras och felkontraktet {error, code, step} översätts till
// svenska. Klienten försöker aldrig igen automatiskt: varje nytt försök börjar med att
// användaren läser in förhandsvisningen igen.

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const code = value => typeof value === 'string' && /^[a-z][a-z0-9_]{0,100}$/.test(value);
const revision = value => typeof value === 'string' && value.length > 0 && value.length <= 200;
const token = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const count = value => Number.isSafeInteger(value) && value >= 0;

export const ROOM_RELEASE_READ_PATH = '/api/admin/room-release';
export const ROOM_RELEASE_PUBLISH_PATH = '/api/admin/operator-package';

const languages = Object.freeze({en:'engelska', sv:'svenska'});
const limits = Object.freeze({casual:'Casual', prive:'Privé', high:'High'});
const roles = Object.freeze({background:'Bakgrund', dealer:'Dealer', table:'Bordsgrafik'});
// Utseendets nycklar (packages/operators/contracts/branding.mjs PARTNER_BRANDING_FIELDS).
const appearanceKeys = Object.freeze({...roles, lane:'Miljö', color:'Färg', console:'Panel', chips:'Marker'});
// Delarna i bolagets version som följer med (servern: packageChangeDetail i apps/admin/lib/rooms/room-release.mjs).
const laneParts = Object.freeze({added:'läggs till', removed:'tas bort', name:'namn', background:'bakgrunder', table:'bord', dealer:'dealers',
  placement:'placering', idle:'vila', material:'bilder', other:'inställningar'});
const dealerParts = Object.freeze({added:'läggs till', removed:'tas bort', name:'namn', clips:'klipp och tal', idle:'vila', lobby:'lobbybild',
  persona:'personlighet', recording:'inspelning', other:'inställningar'});
const parts = (row, words) => (Array.isArray(row?.parts) ? row.parts : []).map(part => words[part] ?? words.other);
export const languageLabel = value => languages[value] ?? String(value ?? '–');
export const limitLabel = value => limits[value] ?? String(value ?? '–');

const conflictSteps = Object.freeze({
  package:'Bolagets publicering har ändrats sedan förhandsvisningen.',
  project:'Miljöerna har sparats om sedan förhandsvisningen.',
  administration:'Spelbordets uppgifter har ändrats sedan förhandsvisningen.',
  room_config_head:'Spelinställningarna har publicerats från ett annat håll.',
  media:'Ett klipp har ändrats medan publiceringen förbereddes.',
  materials:'Bolagsmaterialet har ändrats sedan förhandsvisningen.',
  room_choices:'Utkastet för materialval har ändrats sedan förhandsvisningen.',
});
const RELOAD = ' Läs in igen.';
// "Inget publicerades" sägs bara när servern med en känd kod har vägrat före commit. Ett 5xx-svar
// utan känd kod kan komma från en proxy eller en timeout efter commit: utfallet är då okänt.
const NOTHING = ' Inget publicerades.';
const UNCERTAIN = ' Läs in igen för att se om publiceringen gick igenom.';

/**
 * Begriplig svensk text för felkontraktet {error, code, step} och HTTP-status. `phase` är
 * 'publish' (standard) eller 'read' (förhandsvisningen, där inget kan ha publicerats).
 */
export function roomReleaseErrorMessage({status = 0, code: errorCode, step, reason, materialReason, details, phase = 'publish'} = {}) {
  switch (errorCode) {
    case 'studio_release_preview_stale': return blockerView(errorCode).text;
    case 'studio_conflict': return (conflictSteps[step] ?? 'Uppgifterna har ändrats under tiden.') + NOTHING + RELOAD;
    case 'studio_room_choices_draft_pending': case 'studio_room_not_found': case 'studio_presentation_runtime_update_required':
    case 'studio_room_config_storage_missing': case 'studio_media_registry_unavailable':
      return blockerView(errorCode).text + NOTHING;
    case 'studio_room_game_material_unavailable': return blockerView(errorCode, {materialReason}).text + NOTHING;
    // 413: storleken och gränsen ur details när servern skickar dem.
    case 'studio_presentation_package_too_large': return blockerView(errorCode, {details}).text + NOTHING;
    // Inget att publicera är besked, inget fel (roomReleaseNotice).
    case 'studio_release_invalid': return blockerView(errorCode, {reason}).text + (reason === 'studio_release_unchanged' ? '' : NOTHING);
    default: break;
  }
  if (status === 401) return 'Logga in igen för att fortsätta.';
  if (status === 403) return 'Du saknar behörighet att publicera spelbordet.';
  if (status === 409) return 'Uppgifterna har ändrats.' + NOTHING + RELOAD;
  // Bolagets version (presentationen komprimerad) är större än gränsen för en publicerad version.
  if (status === 413) return 'Bolagets publicerade version blir för stor med ändringarna. Ta bort miljöer eller material ur bolagets tilldelning.' + NOTHING;
  if (status === 0 || status >= 500) return phase === 'read' ? 'Jämförelsen med den publicerade versionen kunde inte läsas.' + RELOAD
    : 'Servern kunde inte bekräfta publiceringen.' + UNCERTAIN;
  if (phase === 'read') return 'Jämförelsen med den publicerade versionen kunde inte göras.' + RELOAD;
  return 'Publiceringen gick inte igenom.' + NOTHING;
}

/** Ett svar som är besked och inte fel: "Inget skiljer sig från den publicerade versionen" (studio_release_unchanged). */
export const roomReleaseNotice = failure => failure?.code === 'studio_release_invalid' && failure.reason === 'studio_release_unchanged';

// Ett hinder i förhandsvisningen: en mening och en knapp (blocker-view.mjs). `run` är en
// åtgärd som knappen utför direkt ('measure', 'reload'); annars leder `href` dit den görs.
/** @returns {{text:string;href:string|null;linkLabel:string|null;run:string|null;detail:string}} */
export function roomReleaseBlocker(blocker, {operatorId = '', roomId = '', dealerId = null, dealerName = '', rooms = [], language} = {}) {
  const rebound = blocker?.code === 'studio_room_game_material_unavailable' && blocker.area === 'rooms' && id(blocker.roomId)
    ? {id:blocker.roomId, name:rooms.find(row => row?.id === blocker.roomId)?.name ?? blocker.roomId} : null;
  const view = blockerView(blocker?.code, {operatorId, roomId, dealerId:id(dealerId) ? dealerId : null, dealerName:typeof dealerName === 'string' ? dealerName : '',
    compositionId:blocker?.compositionId, materialReason:blocker?.materialReason, reason:blocker?.reason, reboundRoom:rebound,
    roomReason:rebound ? blocker.roomReason : undefined, language, details:blocker?.details});
  return {text:view.text, href:view.action?.href ?? null, linkLabel:view.action?.label ?? null, run:view.action?.run ?? null, detail:view.detail};
}

// En rad per område, i den ordning Admin visar dem. Oförändrade områden visas också.
/** @returns {{area:string;label:string;changed:boolean;rows:string[]}[]} */
export function roomReleaseAreas(preview, {dealerName, rooms = []} = {}) {
  const changes = Array.isArray(preview?.changes) ? preview.changes : [];
  const of = area => changes.filter(row => row?.area === area);
  // A silent gesture (v45) has no take and needs no approval.
  const take = value => value?.silentGesture ? 'tyst gest' : value?.takeId ? 'tagning ' + value.takeId : 'ingen tagning';
  const speech = of('speech').map(row => (row.lineId || 'replik') + ' · ' + (row.language ?? '–') + ': ' + take(row.before) + ' → ' + take(row.after)
    + (row.after?.silentGesture ? '' : row.after?.approvedBy ? ', godkänd av ' + row.after.approvedBy : row.after ? ', inte godkänd' : ''));
  const clips = of('clips').map(row => (count(row.added) ? row.added : 0) + ' tillkommer, ' + (count(row.removed) ? row.removed : 0) + ' tas bort');
  const idle = of('idle').map(row => !row.before?.mediaId && !row.before?.policySha256 ? 'Vila läggs till' : !row.after?.mediaId && !row.after?.policySha256 ? 'Vila tas bort' : 'Vila byts');
  const placement = of('placement').map(() => 'Placeringen i miljön är ändrad');
  const settings = of('settings').map(row => {
    const parts = [];
    if (row.before?.language !== row.after?.language) parts.push('Språk ' + (row.before ? languageLabel(row.before.language) : '–') + ' → ' + languageLabel(row.after?.language));
    if (row.before?.limitPreset !== row.after?.limitPreset) parts.push('Insatsprofil ' + (row.before ? limitLabel(row.before.limitPreset) : '–') + ' → ' + limitLabel(row.after?.limitPreset));
    return parts.join(', ') || 'Inställningarna publiceras';
  });
  // Dealerns namn finns i klienten (registret); bakgrund och bordsgrafik har bara id här.
  const choice = (key, value) => value == null ? '–' : key === 'dealer' && typeof dealerName === 'function' ? dealerName(value) || value : value;
  const appearance = appearanceView(preview, {dealerName, rooms});
  // Ett val i utkastet som ger spelbordets ändring visas här, en gång, med var det kommer ifrån.
  const origin = {company:' (bolagets val i utkastet)', own:' (eget val i utkastet)'};
  const choices = of('roomChoices').map(row => (roles[row.key] ?? row.key) + ': ' + choice(row.key, row.before) + ' → ' + choice(row.key, row.after)
    + (origin[appearance?.folded.get(row.key)] ?? ''));
  // Bara spelbord som verkligen får en ny version (samma regel som servern skriver med). Övriga står kvar och nämns inte.
  const rebinding = (Array.isArray(preview?.affectedRooms) ? preview.affectedRooms : []).filter(row => row?.rebinds)
    .map(row => (row.name || row.id) + ' ändras från nästa runda och behåller sina spelinställningar');
  // Exakt vad som följer med utöver områdena ovan: miljöer och dealers med de delar som ändras.
  const dealerLabel = row => (row.label && row.label !== row.id ? row.label : '') || (typeof dealerName === 'function' ? dealerName(row.id) : '') || row.id;
  const other = of('package').flatMap(row => {
    if (!Array.isArray(row.lanes) && !Array.isArray(row.dealers)) return ['Annat i bolagets tilldelning ändras (andra miljöer eller dealers)'];
    const lanes = (row.lanes ?? []).map(lane => (lane.own ? 'Spelbordets miljö' : 'Miljön ' + (lane.label || lane.id)) + ': ' + parts(lane, laneParts).join(', '));
    const dealers = (row.dealers ?? []).map(dealer => (dealer.own ? 'Spelbordets dealer ' : 'Dealern ') + dealerLabel(dealer) + ': ' + parts(dealer, dealerParts).join(', '));
    // other: något utanför miljöerna och dealerna ändras (servern jämför resten av presentationen).
    const listed = [...lanes, ...dealers, ...(row.other ? ['Annat i bolagets version ändras (utöver miljöer och dealers)'] : [])];
    return listed.length ? listed : ['Bolagets version skrivs om utan ändrat innehåll'];
  });
  const area = (key, label, rows) => ({area:key, label, changed:rows.length > 0, rows});
  return [area('speech', 'Tal per replik', speech), area('clips', 'Klipp', clips), area('idle', 'Vila', idle), area('placement', 'Placering', placement),
    area('settings', 'Inställningar', settings), area('roomChoices', 'Spelbordets val', choices),
    ...(appearance ? [area('appearance', appearance.label, appearance.rows)] : []), area('rooms', 'Andra spelbord', rebinding),
    ...(other.length ? [area('package', 'Följer med', other)] : [])];
}

// Bolagets utseendeutkast som följer med publiceringen (servern med steg D v2): Utseendes
// granskningsrader {roomId, key, before, after} och de spelbord utkastet påverkar. Servern
// utan steg D v2 skickar varken området eller appearanceDraft; då visas inget.
function appearanceView(preview, {dealerName, rooms = []} = {}) {
  const changes = Array.isArray(preview?.changes) ? preview.changes : [];
  const entries = changes.filter(row => row?.area === 'appearance');
  const draft = object(preview?.appearanceDraft) ? preview.appearanceDraft : null;
  if (!entries.length && draft?.included !== true) return null;
  const draftRevision = [entries[0]?.draftRevision, draft?.revision].find(count);
  const names = new Map();
  for (const row of [...(Array.isArray(preview?.affectedRooms) ? preview.affectedRooms : []), ...(Array.isArray(rooms) ? rooms : [])])
    if (id(row?.id) && typeof row.name === 'string' && row.name && !names.has(row.id)) names.set(row.id, row.name);
  const roomName = roomId => names.get(roomId) ?? roomId;
  const value = (key, raw) => {
    if (raw == null) return '–';
    if (key === 'dealer' && typeof dealerName === 'function' && typeof raw === 'string') return dealerName(raw) || raw;
    if (key === 'console' || key === 'chips') return (key === 'console' ? CONSOLE_THEMES : CHIP_SKINS).find(row => row.id === raw)?.label ?? String(raw);
    return typeof raw === 'string' || typeof raw === 'number' ? String(raw) : JSON.stringify(raw);
  };
  // Regeln för ett val en gång (rutan och antalet i statusraden):
  // 1. Bolagets rader (roomId null) och raderna roomOverrides.* är val i utkastet.
  // 2. Ett spelbords rad med samma nyckel och samma nya värde som bolagets rad är bara bolagets
  //    val som ärvs; den är inget eget val och spelbordet nämns i stället under "Gäller även".
  //    Övriga spelbordsrader är spelbordets eget val.
  // 3. Ett val som når det valda spelbordet med en nyckel som redan finns under roomChoices
  //    (servern bygger kandidaten på utkastets val) visas och räknas bara där, med sitt ursprung.
  // En ensam dealerändring hos ett bolag med ett spelbord blir då en rad och "1 ändring".
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const selected = preview?.roomId;
  const roomChoiceKeys = new Set(changes.filter(row => row?.area === 'roomChoices' && typeof row.key === 'string').map(row => row.key));
  const list = entries.flatMap(entry => (Array.isArray(entry.changes) ? entry.changes : []).filter(row => object(row) && typeof row.key === 'string'));
  const company = new Map(list.filter(row => !id(row.roomId)).map(row => [row.key, row]));
  const inherited = row => id(row.roomId) && company.has(row.key) && same(row.after, company.get(row.key).after);
  const folded = new Map();
  const rows = [], affected = [];
  for (const row of list) {
    const override = row.key.startsWith('roomOverrides.'), key = override ? row.key.slice('roomOverrides.'.length) : row.key;
    if (!override && inherited(row)) continue;
    if (!override && roomChoiceKeys.has(key)) {
      if (row.roomId === selected) { folded.set(key, 'own'); continue; }
      if (!id(row.roomId) && list.some(other => other.roomId === selected && other.key === key && inherited(other))) {
        if (!folded.has(key)) folded.set(key, 'company');
        continue;
      }
    }
    const subject = id(row.roomId) ? 'Spelbordet ' + roomName(row.roomId) : 'Bolaget';
    rows.push(subject + ' · ' + (appearanceKeys[key] ?? key) + (override ? ' (eget val)' : '') + ': ' + value(key, row.before) + ' → ' + value(key, row.after));
  }
  for (const entry of entries)
    for (const roomId of Array.isArray(entry.affectedRooms) ? entry.affectedRooms : []) if (id(roomId) && !affected.includes(roomId)) affected.push(roomId);
  const changeCount = rows.length;
  if (!rows.length) rows.push('Utkastet' + (draftRevision ? ' ' + draftRevision : '') + ' publiceras samtidigt'
    + (folded.size ? ' (valen står under Spelbordets val)' : ''));
  // Ett bolagsövergripande utkast kan ändra andra spelbord än det valda: det ska synas här.
  const others = affected.filter(roomId => roomId !== preview?.roomId);
  if (others.length) rows.push('Gäller även: ' + others.map(roomName).join(', '));
  return {label:'Materialval' + (draftRevision ? ' (utkast ' + draftRevision + ')' : ' (utkast)'), rows, changeCount, folded};
}

/**
 * Antal ändringar som väntar, för statusraden. Utseendeutkastet räknas med sina val enligt
 * regeln i appearanceView: varje val en gång, och inte igen när det redan räknas under
 * roomChoices. Ett utkast utan ändringsrader räknas som en ändring.
 */
export const roomReleaseChangeCount = preview => {
  const changes = Array.isArray(preview?.changes) ? preview.changes : [];
  const others = changes.filter(row => row?.area !== 'appearance').length;
  if (others === changes.length) return others;
  const view = appearanceView(preview);
  return others + (view?.changeCount || (view?.folded.size ? 0 : 1));
};

/**
 * Huvudknappens läge. Inaktiv med "Inget att publicera" när inget skiljer sig och inget hinder
 * finns; inaktiv när editorn har osparade ändringar; annars öppnar den rutan.
 * @returns {{disabled:boolean;label:string;hint:string}}
 */
export function roomReleaseButton({status, preview, blockedBy = ''} = {}) {
  if (status === 'loading' || status === 'idle') return {disabled:true, label:'Publicera', hint:'Jämför med den publicerade versionen…'};
  if (status === 'error') return {disabled:false, label:'Publicera', hint:'Jämförelsen kunde inte läsas'};
  if (blockedBy) return {disabled:true, label:'Publicera', hint:blockedBy};
  const blockers = Array.isArray(preview?.blockers) ? preview.blockers.length : 0;
  if (!preview?.changed && !blockers) return {disabled:true, label:'Inget att publicera', hint:'Sparat läge är detsamma som den publicerade versionen'};
  const changes = roomReleaseChangeCount(preview);
  return {disabled:false, label:'Publicera', hint:blockers ? (blockers === 1 ? '1 hinder' : blockers + ' hinder') + ' före publicering'
    : changes === 1 ? '1 ändring ej publicerad' : changes + ' ändringar ej publicerade'};
}

/** "Publicera nu" är aktiv bara när servern säger ready och hinderlistan är tom. */
export const roomReleaseCanPublish = preview => preview?.ready === true && preview.changed === true
  && Array.isArray(preview.blockers) && preview.blockers.length === 0 && token(preview.previewToken);

function validPreview(value, {operatorId, roomId}) {
  const r = value?.revisions;
  return object(value) && value.ok === true && value.operatorId === operatorId && value.roomId === roomId
    && object(r) && Number.isSafeInteger(r.package) && r.package > 0 && revision(r.project) && revision(r.administration)
    && typeof value.ready === 'boolean' && typeof value.changed === 'boolean' && Array.isArray(value.changes) && Array.isArray(value.blockers)
    && value.blockers.every(row => object(row) && typeof row.code === 'string') && Array.isArray(value.affectedRooms) && token(value.previewToken)
    && (value.gameConfig === null || object(value.gameConfig));
}

/** Felkontraktet som text, för andra anrop på samma väg (AI-dialogens "Använd i miljön och i spelbordet"). */
export async function roomReleaseFailure(response, phase = 'publish') { return failure(response, phase); }

async function failure(response, phase) {
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  const errorCode = code(body?.code) ? body.code : code(body?.error) ? body.error : undefined;
  const detail = {status:response.status, code:errorCode, ...(code(body?.step) ? {step:body.step} : {}),
    ...(code(body?.reason) ? {reason:body.reason} : {}), ...(code(body?.materialReason) ? {materialReason:body.materialReason} : {}),
    ...(presentationPackageSize(body?.details) ? {details:presentationPackageSize(body.details)} : {})};
  return {ok:false, ...detail, error:roomReleaseErrorMessage({...detail, phase})};
}

/** GET room-release: live och kandidat per område, hinder, revisioner och previewToken. */
export async function readRoomRelease({operatorId, roomId, fetchImpl = fetch, signal} = {}) {
  if (!id(operatorId) || !id(roomId)) return {ok:false, status:0, error:'Välj ett registrerat spelbord.'};
  let response;
  try {
    response = await fetchImpl(labUrl(ROOM_RELEASE_READ_PATH) + '?' + new URLSearchParams({operatorId, roomId}), {method:'GET',
      credentials:'same-origin', cache:'no-store', redirect:'error', signal, headers:{accept:'application/json'}});
  } catch (error) {
    if (signal?.aborted) throw error;
    return {ok:false, status:0, error:'Jämförelsen med den publicerade versionen kunde inte läsas. Läs in igen.'};
  }
  if (!response.ok) return failure(response, 'read');
  let value;
  try { value = await response.json(); } catch { value = null; }
  if (!validPreview(value, {operatorId, roomId})) return {ok:false, status:response.status, error:'Serverns jämförelse stämmer inte med spelbordet. Läs in igen.'};
  return {ok:true, preview:value};
}

/** Exakt kropp för publish-room, byggd ur förhandsvisningen: token och alla förväntade revisioner. */
export function roomReleaseBody(preview) {
  return {action:'publish-room', operatorId:preview.operatorId, roomId:preview.roomId, gameConfig:preview.gameConfig,
    expectedPackageRevision:preview.revisions.package, expectedProjectRevision:preview.revisions.project,
    expectedAdministrationRevision:preview.revisions.administration, previewToken:preview.previewToken};
}

function validReceipt(value, preview) {
  return object(value) && value.ok === true && value.operatorId === preview.operatorId && value.roomId === preview.roomId
    && value.previousPackageRevision === preview.revisions.package && value.packageRevision === preview.revisions.package + 1
    && (value.package_revision === undefined || value.package_revision === value.packageRevision)
    && revision(value.configVersion) && typeof value.publishedAt === 'string' && Number.isFinite(Date.parse(value.publishedAt))
    && typeof value.actor === 'string' && value.actor.length > 0 && Array.isArray(value.changes);
}

/**
 * POST operator-package {action:'publish-room'}. Ett anrop per klick; vid fel eller okänt utfall
 * ska användaren läsa in förhandsvisningen igen innan nästa försök.
 */
export async function publishRoomRelease({preview, fetchImpl = fetch} = {}) {
  if (!roomReleaseCanPublish(preview)) return {ok:false, status:0, error:'Det finns hinder eller inget att publicera. Läs in igen.'};
  let response;
  try {
    response = await fetchImpl(labUrl(ROOM_RELEASE_PUBLISH_PATH), {method:'POST', credentials:'same-origin', cache:'no-store', redirect:'error',
      headers:{'content-type':'application/json', accept:'application/json'}, body:JSON.stringify(roomReleaseBody(preview))});
  } catch {
    return {ok:false, status:0, error:'Svaret kom inte fram.' + UNCERTAIN};
  }
  if (!response.ok) return failure(response, 'publish');
  let value;
  try { value = await response.json(); } catch { value = null; }
  if (!validReceipt(value, preview)) return {ok:false, status:response.status, error:'Publiceringskvittot kunde inte bekräftas. Läs in igen innan du fortsätter.'};
  return {ok:true, receipt:value};
}

/** "Publicerat · version N · tid · av vem". */
export function roomReleaseReceiptText(receipt) {
  const at = new Date(receipt.publishedAt);
  const when = at.toLocaleString('sv-SE', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'Europe/Stockholm'});
  return 'Publicerat · version ' + receipt.packageRevision + ' · ' + when + ' · av ' + receipt.actor;
}
