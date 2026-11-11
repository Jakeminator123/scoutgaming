// Tilldelningen: det Scoutgaming ger bolaget, i det publicerade paketets branding under `assignment`:
// { allow, limitPresets, languages } och valfritt listorna dealers, backgrounds och tables. Partnerns
// utseendeutkast kan aldrig skriva den (partner-branding-api.mjs tar bara PARTNER_BRANDING_FIELDS).
//
// companyAssignment är den enda källan för bolagets gällande tilldelning: Admin (adminAssignmentView),
// Partnerportalen (partnerAssignment, partnerAllow, partner-branding-api.mjs) och publiceringen
// (assignedLists → frozen-presentation-capture.mjs) läser den. En uttrycklig lista är sanningen för sitt
// lager; saknas listan härleds den som förut ur de frysta scenerna, och allt beter sig som i dag.
//
// `allow`: utan lista kan dealer, bordsgrafik och bakgrund bara smalna av det scenens operatorAdjustable
// ger bolaget. Med lista avgör `allow` ensamt; valet prövas då mot listan och mot det scenen erbjuder.
// Språk, insatsprofil och paus finns inte i scenen och är stängda tills Admin uttryckligen ger dem.
import { materialLabel } from '../../../packages/presentation/contracts/material-catalog.mjs';
import { ROOM_LIMIT_PRESETS } from '../../../packages/presentation/contracts/room-game-config.mjs';
import { backgroundTooSmall } from '../../../packages/presentation/contracts/appearance-options.mjs';
import { isPresentationRoom } from '../../../packages/presentation/contracts/presentation-room.mjs';
import { resolveRoomBranding } from '../../../packages/operators/contracts/branding.mjs';
import { PARTNER_ASSIGNMENT_KEY, publicPackageBranding, readPackagePresentation } from '../../../packages/presentation/server/presentation-package.mjs';
import { listPackageRooms } from '../../../packages/presentation/server/package-rooms.mjs';
import { validatePresentationBranding } from '../../../packages/presentation/server/presentation-storage.mjs';
import { effectivePartnerAdjustments, partnerLayerChoices } from './partner-package-view.mjs';

export { PARTNER_ASSIGNMENT_KEY };
export const PARTNER_ALLOW_KEYS = Object.freeze(['dealer', 'tableAsset', 'background', 'language', 'limit', 'pause']);
// Samma språk som validateRoomGameConfig godtar.
export const PARTNER_LANGUAGES = Object.freeze(['en', 'sv']);
export const ASSIGNMENT_LIMIT_PRESETS = Object.freeze(Object.keys(ROOM_LIMIT_PRESETS));
// Listorna, deras brytare i `allow` och vad varje id ska vara: en dealer i projektet eller en bild med rollen.
export const ASSIGNMENT_LISTS = Object.freeze({
  dealers: Object.freeze({ allow: 'dealer', role: 'dealer' }),
  backgrounds: Object.freeze({ allow: 'background', role: 'background' }),
  tables: Object.freeze({ allow: 'tableAsset', role: 'table' }),
});
export const MAX_ASSIGNED = 32;
// Skälen i ett 422 från Admins skrivning (assignmentInvalidBody). in-use: ett av bolagets spelbord har dealern (roomId säger
// vilket); no-scene: dealern finns inte i någon av bolagets scener, så inget spelbord kan få den.
export const ASSIGNMENT_INVALID_REASONS = Object.freeze(['not-list', 'too-many', 'duplicate', 'unknown', 'role', 'not-image', 'too-large', 'in-use', 'no-scene']);
const LAYER_TOKENS = Object.freeze({ dealer: 'dealer', tableAsset: 'table', background: 'background' });
const LIST_OF_ALLOW = Object.freeze(Object.fromEntries(Object.entries(ASSIGNMENT_LISTS).map(([list, { allow }]) => [allow, list])));

const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function stated(pack) {
  const value = pack?.branding?.[PARTNER_ASSIGNMENT_KEY];
  return plain(value) ? value : {};
}
function knownList(value, known) {
  return Array.isArray(value) ? [...new Set(value.filter(item => typeof item === 'string' && known.includes(item)))] : null;
}

/** De uttryckliga listorna i paketets tilldelning, bara de som finns. Publiceringen skickar backgrounds och tables vidare. */
export function assignedLists(pack) {
  const given = stated(pack);
  return Object.fromEntries(Object.keys(ASSIGNMENT_LISTS).filter(list => Array.isArray(given[list]))
    .map(list => [list, [...new Set(given[list].filter(id => typeof id === 'string'))]]));
}

/**
 * Bolagets gällande tilldelning ur det publicerade paketet och dess frysta presentation.
 * dealers, backgrounds och tables är { id, label } (en bakgrund under 1920 × 1080 bär small: true);
 * source säger per lista om den är Admins uttryckliga (`explicit`) eller härledd ur scenerna (`derived`).
 * project (valfritt) ger namn åt material som ännu inte finns i paketet; settings är spelbordens
 * publicerade inställningar, som insatsprofilerna härleds ur när Admin inte angett några.
 */
export function companyAssignment(pack, presentation, { project = null, settings = new Map() } = {}) {
  const given = stated(pack), lists = assignedLists(pack), lanes = presentation?.lanes ?? [];
  const assets = [...(presentation?.assets ?? []), ...(project?.layerAssets ?? [])];
  const material = role => id => {
    const asset = assets.find(item => item?.id === id && item.role === role);
    return { id, label: asset ? materialLabel(asset) : id, ...(backgroundTooSmall(asset) ? { small: true } : {}) };
  };
  const derived = role => [...new Set(lanes.flatMap(lane => partnerLayerChoices(lane, role)))];
  const dealerLabel = id => presentation?.registeredDealers?.find(row => row.id === id)?.label ?? project?.dealers?.find(row => row?.id === id)?.label ?? id;
  // A listed dealer stands in a published scene when it is written (assertDealerList). One the frozen scenes no longer carry
  // (removed or put in the trash since) is left out, so nobody sees a raw id; Admin's next save drops it from the list.
  const published = id => (presentation?.registeredDealers ?? []).some(row => row?.id === id)
    || lanes.some(lane => (lane?.dealers ?? []).includes(id) || (lane?.layers?.dealer?.allowed ?? []).includes(id));
  const dealers = lists.dealers ? lists.dealers.filter(published).map(id => ({ id, label: dealerLabel(id) }))
    : presentation?.registeredDealers?.length ? presentation.registeredDealers.map(dealer => ({ id: dealer.id, label: dealer.label ?? dealer.id }))
      : [...new Set(lanes.flatMap(lane => lane.layers?.dealer?.allowed ?? []))].map(id => ({ id, label: id }));
  const allowGiven = plain(given.allow) ? given.allow : {};
  const allow = Object.freeze(Object.fromEntries(PARTNER_ALLOW_KEYS.map(key => {
    if (lists[LIST_OF_ALLOW[key]]) return [key, allowGiven[key] === true];
    const token = LAYER_TOKENS[key];
    if (token) return [key, allowGiven[key] !== false && lanes.some(lane => effectivePartnerAdjustments(lane).includes(token))];
    return [key, allowGiven[key] === true];
  })));
  const limitPresets = knownList(given.limitPresets, ASSIGNMENT_LIMIT_PRESETS);
  return {
    dealers,
    backgrounds: (lists.backgrounds ?? derived('background')).map(material('background')),
    tables: (lists.tables ?? derived('table')).map(material('table')),
    limitPresets: limitPresets ?? [...new Set([...settings.values()].map(row => row.limitPreset))].sort(),
    languages: knownList(given.languages, PARTNER_LANGUAGES) ?? [...PARTNER_LANGUAGES],
    allow,
    source: Object.freeze({ ...Object.fromEntries(Object.keys(ASSIGNMENT_LISTS).map(list => [list, lists[list] ? 'explicit' : 'derived'])),
      limitPresets: limitPresets ? 'explicit' : 'derived' }),
  };
}

export function partnerAllow(pack, presentation) {
  return companyAssignment(pack, presentation).allow;
}

// Snapshotens tilldelning (partner-data.mjs). Insatsprofilerna är Admins
// uttryckliga lista, annars de profiler bolagets spelbord har publicerade.
export function partnerAssignment(pack, presentation, settings = new Map()) {
  const { dealers, backgrounds, tables, limitPresets, source } = companyAssignment(pack, presentation, { settings });
  return {
    games: [...(Array.isArray(pack?.games) ? pack.games : [])],
    dealers, lanes: (presentation?.lanes ?? []).map(lane => ({ id: lane.id, label: lane.label })),
    backgrounds, tables,
    ...(limitPresets.length ? { limitPresets } : {}),
    source,
  };
}

// Admins fält (Bolag › Får använda): vad bolaget får ändra, om scenerna eller en lista
// öppnar lagret (adjustable), Admins uttryckliga insatsprofiler och språk, och listorna så
// som de står (lists), så att sidan skickar tillbaka dem oförändrade. current är de gällande
// listorna (uttryckliga eller härledda ur scenerna) och source varifrån; Får använda börjar där,
// och första sparningen gör det härledda uttryckligt. null utan fryst presentation.
export function adminAssignmentView(pack, presentation) {
  if (!presentation) return null;
  const assignment = companyAssignment(pack, presentation), lists = assignedLists(pack), layers = laneLayers(presentation);
  const ids = rows => rows.map(row => row.id);
  return {
    allow: assignment.allow,
    adjustable: Object.fromEntries(Object.keys(LAYER_TOKENS).map(key => [key, layers[key] || Boolean(lists[LIST_OF_ALLOW[key]])])),
    limitPresets: assignment.source.limitPresets === 'explicit' ? assignment.limitPresets : [],
    languages: assignment.languages,
    options: { limitPresets: [...ASSIGNMENT_LIMIT_PRESETS], languages: [...PARTNER_LANGUAGES] },
    ...(Object.keys(lists).length ? { lists } : {}),
    current: { dealers: ids(assignment.dealers), backgrounds: ids(assignment.backgrounds), tables: ids(assignment.tables) },
    source: { ...assignment.source },
  };
}

/**
 * Spelbordets dealer i den publicerade raden: spelbordets eller bolagets val (roomOverrides, branding.dealer) när scenen
 * tillåter det, annars scenens förval. Samma läsning som dealerns vila när den förnyas (operator-package-api.mjs).
 */
export function publishedRoomDealer(pack, presentation, room) {
  const lane = presentation?.lanes?.find(row => row.id === room?.presentationLaneId);
  if (!lane) return null;
  let chosen = null;
  try { chosen = resolveRoomBranding({ lane: presentation.lanes[0].id, ...publicPackageBranding(pack?.branding) }, room.id, lane.id).dealer ?? null; } catch { chosen = null; }
  return chosen && (lane.layers.dealer.allowed ?? []).includes(chosen) ? chosen : lane.layers.dealer.default ?? null;
}

/**
 * Bolagets spelbord som inte är arkiverade, med den dealer var och ett har: de publicerade ur den frysta raden, de som
 * bara är sparade ur scenens förval i projektet. [{ id, name, dealerId }]. Det är dealerlistans golv (assertDealerList).
 */
export function companyRoomDealers({ pack, administration, project, operatorId }) {
  let presentation = null, published = [];
  try { presentation = pack ? readPackagePresentation(pack) : null; } catch { presentation = null; }
  try { published = pack ? listPackageRooms({ administration, package: pack, operatorId }) : []; } catch { published = []; }
  const rows = published.filter(room => room.state !== 'archived').map(room => ({ id: room.id, name: room.name ?? room.id, dealerId: publishedRoomDealer(pack, presentation, room) }));
  for (const room of administration?.rooms ?? []) {
    if (!isPresentationRoom(room) || room.operatorId !== operatorId || room.state === 'archived' || rows.some(row => row.id === room.id)) continue;
    const lane = (project?.lanes ?? []).find(row => row?.id === room.presentationLaneId);
    rows.push({ id: room.id, name: room.name ?? room.id, dealerId: lane?.layers?.dealer?.default ?? null });
  }
  return rows.filter(row => typeof row.dealerId === 'string');
}

/**
 * Dealerlistan prövas mot bolagets spelbord och scener: en dealer som ett spelbord har kan inte tas bort (in-use, med
 * spelbordets id), och varje dealer i listan ska finnas i någon av scenerna (no-scene), så att den går att sätta vid ett
 * spelbord. Utan dealerlista prövas inget.
 */
export function assertDealerList(assignment, { rooms = [], lanes = [] } = {}) {
  if (!Array.isArray(assignment?.dealers)) return;
  for (const room of rooms) if (!assignment.dealers.includes(room.dealerId)) invalid('dealers', room.dealerId, 'in-use', room.id);
  const inScene = id => lanes.some(lane => lane?.layers?.dealer?.default === id || (lane?.layers?.dealer?.allowed ?? []).includes(id) || (lane?.dealers ?? []).includes(id));
  for (const id of assignment.dealers) if (!inScene(id)) invalid('dealers', id, 'no-scene');
}
function laneLayers(presentation) {
  const lanes = presentation?.lanes ?? [];
  return Object.fromEntries(Object.entries(LAYER_TOKENS).map(([key, token]) => [key, lanes.some(lane => effectivePartnerAdjustments(lane).includes(token))]));
}

const invalid = (field = null, id = null, reason = null, roomId = null) => {
  throw Object.assign(new Error('assignment_invalid'), { statusCode: 422, code: 'assignment_invalid', field, id, reason, ...(roomId ? { roomId } : {}) });
};
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;
/** Det fasta svaret på ett nekat listval: fält, id och skäl (för in-use också spelbordets id), aldrig mer. null för andra fel. */
export function assignmentInvalidBody(error) {
  if (error?.code !== 'assignment_invalid' || !ASSIGNMENT_INVALID_REASONS.includes(error.reason)
    || error.field !== null && !Object.hasOwn(ASSIGNMENT_LISTS, error.field)) return null;
  const id = typeof error.id === 'string' && SAFE_ID.test(error.id) ? error.id : null;
  const room = error.reason === 'in-use' && typeof error.roomId === 'string' && SAFE_ID.test(error.roomId) ? { roomId: error.roomId } : {};
  return { error: 'assignment_invalid', code: 'assignment_invalid', field: error.field, id, reason: error.reason, ...room };
}

/**
 * Listorna i Admins tilldelning, prövade mot projektet: unika, högst 32, varje dealer i projektet
 * och varje bakgrund och bordsgrafik en bild i biblioteket (project.layerAssets) med rätt roll.
 * Bolagets eget material (operator_materials) ligger aldrig i biblioteket, så ett annat bolags
 * material kan inte tilldelas. Returnerar bara de listor som finns, i Admins ordning.
 */
export function validateAssignedLists(value, project) {
  const lists = {};
  for (const [name, { role }] of Object.entries(ASSIGNMENT_LISTS)) {
    if (!plain(value) || !Object.hasOwn(value, name)) continue;
    const items = value[name];
    if (!Array.isArray(items) || Object.getPrototypeOf(items) !== Array.prototype) invalid(name, null, 'not-list');
    if (items.length > MAX_ASSIGNED) invalid(name, null, 'too-many');
    const seen = new Set();
    for (const id of items) {
      if (typeof id !== 'string' || !id || id.length > 100) invalid(name, null, 'not-list');
      if (seen.has(id)) invalid(name, id, 'duplicate');
      seen.add(id);
      if (role === 'dealer') {
        if (!(project?.dealers ?? []).some(row => row?.id === id)) invalid(name, id, 'unknown');
        continue;
      }
      const asset = (project?.layerAssets ?? []).find(row => row?.id === id);
      if (!asset) invalid(name, id, 'unknown');
      if (asset.role !== role) invalid(name, id, 'role');
      if (typeof asset.contentType !== 'string' || !asset.contentType.startsWith('image/')) invalid(name, id, 'not-image');
    }
    lists[name] = [...items];
  }
  return lists;
}

// Admins skrivning av `assignment`: { allow, limitPresets, languages } och valfritt listorna.
// allow har alla sex nycklar som ja/nej. Utan lista får dealer, bordsgrafik och bakgrund bara vara
// ja om scenen ger bolaget lagret (smalnar av, vidgar aldrig); med lista avgör allow ensamt.
// Insatsprofiler och språk är kända, unika värden; ett upplåst val kräver minst ett alternativ.
// project krävs bara när en lista skickas.
export function validateAdminAssignment(value, presentation, project = null) {
  const reject = () => invalid();
  const plainObject = item => plain(item) && Object.getPrototypeOf(item) === Object.prototype;
  const sameKeys = (item, keys) => plainObject(item) && Object.keys(item).sort().join(',') === [...keys].sort().join(',');
  const required = ['allow', 'limitPresets', 'languages'];
  if (!presentation || !plainObject(value) || required.some(key => !Object.hasOwn(value, key))
    || Object.keys(value).some(key => !required.includes(key) && !Object.hasOwn(ASSIGNMENT_LISTS, key)) || !sameKeys(value.allow, PARTNER_ALLOW_KEYS)) reject();
  if (PARTNER_ALLOW_KEYS.some(key => typeof value.allow[key] !== 'boolean')) reject();
  const lists = validateAssignedLists(value, project);
  const layers = laneLayers(presentation);
  if (Object.keys(LAYER_TOKENS).some(key => value.allow[key] && !layers[key] && !lists[LIST_OF_ALLOW[key]])) reject();
  const list = (items, known) => {
    if (!Array.isArray(items) || items.length > known.length || new Set(items).size !== items.length
      || items.some(item => typeof item !== 'string' || !known.includes(item))) reject();
    return known.filter(item => items.includes(item));
  };
  const limitPresets = list(value.limitPresets, ASSIGNMENT_LIMIT_PRESETS), languages = list(value.languages, PARTNER_LANGUAGES);
  if (value.allow.limit && !limitPresets.length || value.allow.language && !languages.length) reject();
  return { allow: Object.fromEntries(PARTNER_ALLOW_KEYS.map(key => [key, value.allow[key]])), limitPresets, languages, ...lists };
}

/** Brandingens egen del med den nya tilldelningen ska rymmas (8 000 byte, 200 noder); annars 422 too-large. */
export function assertAssignmentFits(branding, assignment) {
  try { validatePresentationBranding({ ...branding, [PARTNER_ASSIGNMENT_KEY]: assignment }); }
  catch { invalid(null, null, 'too-large'); }
}

// Hela tilldelningen för läs-API:t och skrivvägarnas kontroll: alltid med
// insatsprofiler, språk och `allow`.
export function partnerAssignmentDetail(pack, presentation, settings = new Map()) {
  return {
    games: [...(Array.isArray(pack?.games) ? pack.games : [])],
    lanes: (presentation?.lanes ?? []).map(lane => ({ id: lane.id, label: lane.label })),
    ...companyAssignment(pack, presentation, { settings }),
  };
}
