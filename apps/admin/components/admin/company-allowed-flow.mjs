// Får använda: sidans läge och Spara och publicera. Underlaget (korten, märkena, vilka dealers ett bord passar) räknas på
// servern i company-allowed.mjs; här finns bockarna, vad som ändrats och sparningen. Servern prövar allt igen.
//
// Spara och publicera publicerar listorna, inget annat (Jakob 11 november 2026). Ändras bara rättigheter, nivåer eller
// språk skrivs bara tilldelningen (`publish-assignment`) och ingen scen rörs. Ändras listorna, eller görs de härledda
// listorna till bolagets egna första gången, läggs de ovanpå det som redan är publicerat (`publish-company-assignment`,
// med bolagets revision som CAS; apps/admin/lib/company-assignment-publication.mjs): bolagets frysta scener står kvar och
// får bara listornas bakgrunder och bord, och projektets sparade scenändringar följer inte med. Scenerna visas inte: en
// ibockad dealer får sin scen med i bolagets urval (dealerns scen bakom standarden eller dess äldsta; finns ingen görs en
// som Sätt vid bord gör, och den tas bort igen om publiceringen nekas), och en publicerad scen följer med så länge en
// ibockad dealer står i den frysta scenen (inte i projektets sparade) eller ett av bolagets spelbord använder den. En dealer som ett spelbord har kan inte bockas ur. Innan Admin
// sparar säger sidan hur många öppna spelbord som får ändrade val (`preview-company-assignment`, samma beräkning utan skrivning).
import { ASSIGNMENT_ALLOW_KEYS, COMPANY_RETRY_AFTER_PUBLISH, previewCompanyAssignment, publishAssignment, publishCompanyAssignment } from '../../lib/operator-assignment-client.mjs';
import { PACKAGE_RECEIPT_MISMATCH, PACKAGE_UNCONFIRMED, publishOperatorPackage } from '../../lib/operator-package-client.mjs';
import { labUrl } from '../../lib/lab-url.mjs';
import { createStudioClient } from './lib/admin-client.mjs';
import { laneDealersOf } from './company-allowed.mjs';
import { standardScene } from './dealer-table-flow.mjs';
import { publishWords } from './table-publish.mjs';

const ENDPOINT = '/admin-app/api/admin/operator-package';
const CATALOG = '/admin/_data/catalog';
/** Listorna med kort, i sidans ordning. */
export const CARD_LISTS = Object.freeze(['dealers', 'backgrounds', 'tables']);
export const LANGUAGES = Object.freeze([['sv', 'Svenska'], ['en', 'Engelska']]);
export const MAX_LISTED = 32;
const CONFLICT = 'Någon annan har sparat bolaget sedan du läste det. Inget publicerades, och dina bockar finns kvar. Läs in igen och tryck Spara och publicera på nytt.';
/** Första sparningen, när listorna ännu är härledda ur scenerna och inget annat ändrats. */
export const FIRST_SAVE = 'Gör listorna till bolagets egna. Inga scenändringar publiceras.';
const PAUSED = name => `Spelbordet ${name} är pausat. Öppna det eller ta bort det, och spara sedan igen.`;
const SHARED = 'Den nya scenen går inte ihop med det bolaget redan har publicerat. Inget publicerades.';
const READ_FAILED = 'Bolaget kunde inte läsas. Läs in igen.';
const UNCONFIRMED = 'Publiceringen kunde inte bekräftas. Dina bockar finns kvar. Läs in igen innan du försöker på nytt.';
// Ett fruset klipp eller material som bolagets publicering visar har tagits bort sedan det publicerades
// (presentation-availability.mjs). Att läsa in igen hjälper inte; det borttagna byts ut när spelbordet eller dealern publiceras igen.
const GONE = 'Något som bolagets publicering visar finns inte längre: ett klipp eller ett material har tagits bort sedan det publicerades. '
  + 'Inget publicerades, och dina bockar finns kvar. Publicera spelbordet eller dealern igen, så att det borttagna byts ut, och spara sedan här igen.';
// Scenerna stämde inte med bolagets frysta scener (company-assignment-publication.mjs assertCompanyLanes): sidan läste ett äldre läge.
const LANES_MISMATCH = 'Sidan räknade med andra scener än de bolaget har publicerat. Inget publicerades, och dina bockar finns kvar. Läs in igen och tryck Spara och publicera på nytt.';
const THING = Object.freeze({ dealers: 'dealern', backgrounds: 'bakgrunden', tables: 'bordet', limitPresets: 'nivån', languages: 'språket' });
const MANY = Object.freeze({ dealers: 'dealers', backgrounds: 'bakgrunder', tables: 'bord' });

/** Vad bolaget får ändra själv i Partnerportalen. */
export const ALLOW_ROWS = Object.freeze([
  ['dealer', 'Byta dealer', 'Vid sina spelbord, bland dealerna ovan.'], ['background', 'Byta bakgrund', 'Bland bakgrunderna ovan.'],
  ['tableAsset', 'Byta bord', 'Bland borden ovan.'], ['limit', 'Välja nivå', 'Bland nivåerna ovan.'],
  ['language', 'Välja bordsspråk', 'Bland språken ovan.'], ['pause', 'Pausa och öppna spelbord', 'Egna spelbord.'],
].map(Object.freeze));

const listed = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} och ${names.at(-1)}` : names[0] ?? '';
const few = (names, max = 4) => names.length > max ? `${names.slice(0, max).join(', ')} och ${names.length - max} till` : listed(names);
/** "Orbits", men "Blankurius" och "Max". */
export const genitive = name => /[sxz]$/i.test(name) ? name : `${name}s`;

/**
 * Bolagets del av katalogen: revision, scener, tilldelningen, spelborden med sina dealers och scenernas dealers. null när
 * bolaget saknas. Bolagets publicerade scener har sina FRYSTA dealers (katalogens packageLaneDealers), aldrig projektets:
 * en sparad men opublicerad dealer i en publicerad scen får inte avgöra om scenen står kvar. En publicerad scen vars
 * dealers katalogen inte känner har null (den räknas inte; servern nekar då scenerna). Projektets scener gäller bara en
 * scen som är ny för bolaget.
 */
export function sliceOf(administration, operatorId) {
  const operator = administration?.operators?.find(row => row.id === operatorId && !row.archivedAt);
  if (!operator) return null;
  const compositions = administration.compositions ?? [], lanes = [...(operator.packageLanes ?? [])], frozen = operator.packageLaneDealers ?? {};
  const defaults = Object.fromEntries(compositions.map(scene => [scene.id, scene.defaultDealerId ?? null]));
  const rooms = (administration.rooms ?? []).filter(room => room.operatorId === operatorId && room.state !== 'archived')
    .map(room => ({ id: room.id, name: room.name, laneId: room.compositionId, dealerId: room.dealerId ?? defaults[room.compositionId] ?? null }));
  const laneDealers = { ...laneDealersOf(compositions), ...Object.fromEntries(lanes.map(id => [id, Array.isArray(frozen[id]) ? [...frozen[id]] : null])) };
  return { revision: operator.packageRevision ?? null, lanes, view: operator.assignment ?? null, rooms, laneDealers };
}

/** Spelborden per dealer: { dealerId: spelbordens namn[] }. */
export function usedBy(slice) {
  const used = new Map();
  for (const room of slice.rooms) if (room.dealerId) used.set(room.dealerId, [...(used.get(room.dealerId) ?? []), room.name]);
  return used;
}

const order = (rows, ids) => rows.map(row => row.id).filter(id => ids.includes(id));
/** Det publicerade, med sidans kort: de gällande listorna (uttryckliga eller härledda), bara det som finns på sidan. */
export function baselineOf(slice, model) {
  const view = slice?.view, current = view?.current ?? {};
  return {
    dealers: order(model.dealers, current.dealers ?? []), backgrounds: order(model.backgrounds, current.backgrounds ?? []), tables: order(model.tables, current.tables ?? []),
    limitPresets: order(model.levels, view?.limitPresets ?? []),
    // Utan uttryckliga språk har bolaget båda (partner-assignment.mjs companyAssignment).
    languages: LANGUAGES.map(([id]) => id).filter(id => (view?.languages ?? LANGUAGES.map(([code]) => code)).includes(id)),
    allow: Object.fromEntries(ASSIGNMENT_ALLOW_KEYS.map(key => [key, view?.allow?.[key] === true])),
  };
}
/** Bockarna från början: det publicerade, och alltid de dealers som bolagets spelbord har. */
export function startDraft(baseline, slice, model) {
  const used = usedBy(slice);
  return { ...baseline, dealers: model.dealers.map(row => row.id).filter(id => baseline.dealers.includes(id) || used.has(id)), allow: { ...baseline.allow } };
}
/** Alla tre listorna är bolagets egna (inte härledda ur scenerna). */
export const explicitLists = slice => CARD_LISTS.every(list => slice?.view?.source?.[list] === 'explicit');

/**
 * Scenerna som skickas: bolagets scener som ett spelbord använder eller där en ibockad dealer står i den frysta scenen (en
 * scen utan dealer står kvar), och för varje ibockad dealer utan scen dealerns scen ur projektet (`create` när dealern
 * inte har någon). Servern räknar samma sak och nekar annat (company-assignment-publication.mjs assertCompanyLanes).
 */
export function planLanes({ slice, model, draft }) {
  const checked = new Set(draft.dealers), roomLanes = new Set(slice.rooms.map(room => room.laneId)), dealersOf = id => slice.laneDealers[id];
  const lanes = slice.lanes.filter(id => roomLanes.has(id) || Boolean(dealersOf(id)) && (!dealersOf(id).length || dealersOf(id).some(dealer => checked.has(dealer))));
  const create = [];
  for (const dealer of draft.dealers) {
    if (lanes.some(id => dealersOf(id)?.includes(dealer))) continue;
    const scene = model.dealers.find(row => row.id === dealer)?.scene;
    // En av bolagets publicerade scener blir aldrig en ny scen ur projektet: den står kvar fryst eller går.
    if (scene && !slice.lanes.includes(scene) && dealersOf(scene)) lanes.push(scene); else create.push(dealer);
  }
  return { lanes, create };
}

const sameList = (a, b) => a.length === b.length && a.every((id, n) => id === b[n]);
/** Dealers, bakgrunder eller bord skiljer sig från det publicerade. */
export const listsChanged = state => CARD_LISTS.some(list => !sameList(state.draft[list], state.baseline[list]));
/**
 * Spara och publicera rör ingen scen: listorna är redan bolagets egna och oförändrade. Då skrivs bara tilldelningen
 * (rättigheter, nivåer, språk), och ett pausat spelbord stoppar den aldrig. Scenplanen (planLanes) frågas inte: en ändring
 * av bara rättigheter blir aldrig en scenpublicering. Servern prövar dealerlistan mot de publicerade scenerna.
 */
export function onlyAssignment(state) {
  return explicitLists(state.slice) && state.slice.revision !== null && !listsChanged(state);
}
/** Det förhandsvisningen gäller: revisionen, scenerna och listorna (rättigheter, nivåer och språk ändrar ingen scen). */
export function previewKey(state, model) {
  const { lanes } = planLanes({ slice: state.slice, model, draft: state.draft });
  return JSON.stringify([state.slice.revision, lanes, ...CARD_LISTS.map(list => state.draft[list])]);
}
/**
 * Vad som händer med spelborden, kort: hur många öppna spelbord som får ändrade val, och vilka pausade spelbord som
 * stoppar sparningen. Tomt när inget spelbords frysta innehåll ändras.
 */
export function impactText(preview) {
  const open = preview?.rooms?.length ?? 0, paused = (preview?.paused ?? []).map(row => row.name);
  return [open ? `Ändrar valen vid ${open === 1 ? 'ett öppet spelbord' : `${open} öppna spelbord`}. Det syns för spelarna efter pågående runda.` : '',
    paused.length === 1 ? `Spelbordet ${paused[0]} är pausat och får ändrade val. Öppna det eller ta bort det innan du sparar.`
      : paused.length ? `Spelborden ${listed(paused)} är pausade och får ändrade val. Öppna dem eller ta bort dem innan du sparar.` : ''].filter(Boolean).join(' ');
}

const nameIn = (model, list, id) => list === 'languages' ? LANGUAGES.find(([code]) => code === id)?.[1] ?? id
  : (list === 'limitPresets' ? model.levels : model[list]).find(row => row.id === id)?.[list === 'limitPresets' ? 'label' : 'name'] ?? id;

/** Det som skiljer bockarna från det publicerade, som en mening. Tomt när inget skiljer. */
export function changesText(state, model) {
  const added = [], removed = [];
  for (const list of [...CARD_LISTS, 'limitPresets', 'languages']) {
    for (const id of state.draft[list]) if (!state.baseline[list].includes(id)) added.push(`${THING[list]} ${nameIn(model, list, id)}`);
    for (const id of state.baseline[list]) if (!state.draft[list].includes(id)) removed.push(`${THING[list]} ${nameIn(model, list, id)}`);
  }
  const allow = ASSIGNMENT_ALLOW_KEYS.some(key => state.draft.allow[key] !== state.baseline.allow[key]);
  const parts = [added.length ? `lägger till ${few(added)}` : '', removed.length ? `tar bort ${few(removed)}` : '', allow ? 'ändrar vad bolaget får ändra själv' : ''].filter(Boolean);
  return parts.length ? `Inte publicerat än: ${parts.join('; ')}.` : '';
}

/** Det som stoppar Spara och publicera innan något skickas. */
export function allowedProblem(draft) {
  if (!draft.dealers.length) return 'Bocka i minst en dealer.';
  for (const list of CARD_LISTS) if (draft[list].length > MAX_LISTED) return `Högst ${MAX_LISTED} ${MANY[list]}.`;
  if (draft.allow.limit && !draft.limitPresets.length) return 'Bocka i minst en nivå, eftersom bolaget får välja nivå.';
  if (draft.allow.language && !draft.languages.length) return 'Bocka i minst ett språk, eftersom bolaget får välja bordsspråk.';
  return '';
}

/** Sidans vy: korten med bock och märke, räkningen, vad som ändrats och om Spara och publicera går. */
export function allowedView(state, model) {
  const { draft, slice } = state, used = usedBy(slice), checked = draft.dealers;
  const dealers = model.dealers.map(row => {
    const rooms = used.get(row.id) ?? [];
    return { ...row, on: checked.includes(row.id), locked: rooms.length > 0, line: rooms.length ? `Vid ${rooms.length === 1 ? 'spelbordet' : 'spelborden'} ${few(rooms, 2)}` : null, warn: false };
  });
  const backgrounds = model.backgrounds.map(row => ({ ...row, on: draft.backgrounds.includes(row.id), line: row.small ? 'Liten bild' : null, warn: Boolean(row.small) }));
  const tables = model.tables.map(row => {
    const fit = checked.filter(id => row.fits.includes(id)).length, all = checked.length;
    return { ...row, on: draft.tables.includes(row.id), line: !all ? null : fit === all ? 'Passar alla dealers' : `Passar ${fit} av ${all} ${all === 1 ? 'dealer' : 'dealers'}`, warn: all > 0 && fit < all };
  });
  const count = (list, rows) => `${draft[list].length} av ${rows.length} valda`;
  const changes = changesText(state, model), dirty = Boolean(changes), explicit = explicitLists(slice), problem = allowedProblem(draft);
  // Knappen är avstängd när inget skulle ändras; första gången gör den de härledda listorna till bolagets egna.
  const canSave = (dirty || !explicit) && !problem && !state.saving && !state.reading && !state.needsRefresh;
  const footer = state.saving ? state.step || 'Sparar och publicerar…' : state.reading ? 'Läser in…' : problem || changes || (!explicit ? FIRST_SAVE : '')
    || state.notice || `Allt är publicerat${slice.revision ? ` (publicering ${slice.revision})` : ''}.`;
  // Före sparningen: vad som händer med spelborden, bara när förhandsvisningen gäller just de här bockarna.
  const preview = state.preview && state.preview.key === previewKey(state, model) ? state.preview : null;
  const impact = canSave ? impactText(preview) : '';
  return {
    dealers, backgrounds, tables, counts: { dealers: count('dealers', dealers), backgrounds: count('backgrounds', backgrounds), tables: count('tables', tables) },
    levels: model.levels.map(row => ({ ...row, on: draft.limitPresets.includes(row.id) })),
    languages: LANGUAGES.map(([id, label]) => ({ id, label, on: draft.languages.includes(id) })),
    allow: ALLOW_ROWS.map(([key, label, hint]) => ({ key, label, hint, on: draft.allow[key] === true })),
    dirty, explicit, problem, canSave, footer, impact, notOffered: notOfferedLines(state.notOffered ?? [], model),
  };
}

/**
 * Publiceringens `notOffered` ({role,id,laneId,dealerId,reason}, appearance-options.mjs) som korta meningar, en per
 * material, dealer och skäl: "Bordet Natt passar inte dealern Orbit och erbjuds inte vid Orbits spelbord."
 */
export function notOfferedLines(rows, model) {
  const seen = new Set(), lines = [];
  for (const row of rows) {
    const key = [row.role, row.id, row.dealerId, row.reason].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const table = row.role === 'table', thing = table ? 'Bordet' : 'Bakgrunden';
    const name = (table ? model.tables : model.backgrounds).find(item => item.id === row.id)?.name ?? 'som inte längre finns';
    const dealer = model.dealers.find(item => item.id === row.dealerId)?.name ?? null;
    const at = dealer ? `vid ${genitive(dealer)} spelbord` : 'vid ett av bolagets spelbord';
    lines.push({ placement: `${thing} ${name} passar inte ${dealer ? `dealern ${dealer}` : 'en av bolagets scener'} och erbjuds inte ${at}.`,
      'no-table-layer': `${dealer ? `${genitive(dealer)} scen` : 'En av bolagets scener'} har inget bord att byta, så bordet ${name} erbjuds inte där.`,
      'fixed-background': `${dealer ?? 'En av bolagets scener'} står framför en fast bakgrund, så bakgrunden ${name} erbjuds inte ${at}.`,
      missing: `${thing} ${name} finns inte längre i materialet och erbjuds inte.`,
      'not-image': `${thing} ${name} är ingen bild och erbjuds inte.`,
      full: `${thing} ${name} ryms inte bland de ${MAX_LISTED} valen ${at}.`,
    }[row.reason] ?? `${thing} ${name} erbjuds inte ${at}.`);
  }
  return lines;
}

/** Ett nej från servern med sidans ord. */
export function refusalText(result, { model, slice }) {
  const refusal = result.refusal ?? null, dealer = id => model.dealers.find(row => row.id === id)?.name ?? 'En dealer';
  // Ett pausat spelbord är ingen revisionskonflikt: det stoppar tills spelbordet öppnas eller tas bort.
  if (result.code === 'studio_company_room_paused') {
    const room = slice.rooms.find(row => row.id === result.roomId)?.name;
    return room ? PAUSED(room) : 'Ett av bolagets spelbord är pausat. Öppna det eller ta bort det, och spara sedan igen.';
  }
  if (['studio_presentation_shared_dealer_conflict', 'studio_presentation_shared_layer_conflict'].includes(result.code)) return SHARED;
  if (['studio_presentation_resource_unavailable', 'studio_layer_asset_deletion_pending'].includes(result.code)) return GONE;
  if (result.code === 'studio_company_lanes_mismatch') return LANES_MISMATCH;
  if (result.status === 409 || /^Den publicerade versionen kunde inte uppdateras/.test(result.error ?? '')) return CONFLICT;
  if (result.status === 403) return 'Du saknar rätt att ändra det här. Inget publicerades.';
  if (result.status === 404) return 'Bolaget finns inte längre. Inget publicerades.';
  if (refusal?.reason === 'in-use') {
    const room = slice.rooms.find(row => row.id === refusal.roomId)?.name;
    return `${dealer(refusal.id)} kan inte bockas ur: ${room ? `spelbordet ${room}` : 'ett av bolagets spelbord'} har dealern. Inget publicerades.`;
  }
  if (refusal?.reason === 'no-scene') return `${dealer(refusal.id)} har ingen scen hos bolaget. Inget publicerades; läs in igen och försök på nytt.`;
  if (refusal?.reason === 'too-large') return 'Listorna ryms inte i bolagets publicering. Inget publicerades; bocka ur något och försök igen.';
  if (refusal?.reason === 'too-many') return `Högst ${MAX_LISTED} ${MANY[refusal.field] ?? 'val'}. Inget publicerades.`;
  if (refusal && ['unknown', 'role', 'not-image'].includes(refusal.reason)) {
    const name = refusal.field === 'dealers' ? dealer(refusal.id) : model[refusal.field]?.find(row => row.id === refusal.id)?.name;
    return `${name ? `${THING[refusal.field] ?? ''} ${name}`.trim() : 'Något du bockat i'} finns inte längre i materialet. Inget publicerades; läs in igen.`.replace(/^./, first => first.toUpperCase());
  }
  if (result.error === PACKAGE_RECEIPT_MISMATCH) return 'Svaret stämmer inte med det som skickades. Dina bockar finns kvar. Läs in igen innan du fortsätter.';
  if (result.error === PACKAGE_UNCONFIRMED || /kunde inte bekräftas/.test(result.error ?? '')) return UNCONFIRMED;
  if (/^Tilldelningen godtogs inte/.test(result.error ?? '')) return 'Valen godtogs inte. Inget publicerades; läs in igen och försök på nytt.';
  return publishWords(result.error ?? '') || 'Det gick inte att publicera. Inget publicerades.';
}

/** Varför dealerns standardbord inte räcker för en ny scen; null när det gör det (samma krav som Sätt vid bord). */
export function standardHinder(standard) {
  if (!standard) return 'dealern har inget standardbord, eftersom den saknar filmbank.';
  if (standard.status === 'table-missing') return 'standardbordet finns inte i materialet.';
  if (standard.status !== 'ready' || standard.placement?.method !== 'uppmätt') return 'standardbordet är inte uppmätt för dealern.';
  return null;
}

/**
 * Sidans läge. `model` är serverns underlag (company-allowed.mjs allowedModel), `slice` bolagets del av katalogen
 * (sliceOf). `studio` och `newKey` gör en scen åt en dealer som saknar en, som Sätt vid bord.
 */
export function createCompanyAllowed({ operatorId, model, slice, fetchImpl = (input, init) => fetch(input, init), studio = createStudioClient({ fetchImpl }), newKey = () => crypto.randomUUID() }) {
  const baseline = baselineOf(slice, model);
  let state = Object.freeze({ slice, baseline, draft: startDraft(baseline, slice, model), saving: false, reading: false, needsRefresh: false, error: '', notice: '', step: '', notOffered: [], preview: null });
  const listeners = new Set(), scenes = {};
  // Efter ett nej för ett pausat spelbord läser nästa sparning in bolaget igen (med bockarna kvar): att öppna spelbordet
  // är en ny publicering, och texten säger bara "spara sedan igen".
  let rereadFirst = false;
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const edit = next => set({ ...next, error: '', notice: '' });
  const draftBody = draft => ({ allow: { ...draft.allow }, limitPresets: [...draft.limitPresets], languages: [...draft.languages],
    lists: { dealers: [...draft.dealers], backgrounds: [...draft.backgrounds], tables: [...draft.tables] } });

  // Efter en sparning börjar bockarna om från det publicerade; efter en konflikt behålls användarens bockar.
  async function read({ keep = false } = {}) {
    set({ reading: true });
    let fresh = null;
    try {
      const response = await fetchImpl(CATALOG, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { accept: 'application/json' } });
      const value = response.ok ? await response.json() : null;
      fresh = value?.source === 'registered' ? sliceOf(value.administration, operatorId) : null;
    } catch { fresh = null; }
    if (!fresh || (fresh.revision ?? 0) < (state.slice.revision ?? 0)) { set({ reading: false, needsRefresh: true, error: state.error || READ_FAILED }); return; }
    const next = baselineOf(fresh, model), used = usedBy(fresh);
    const draft = keep ? { ...state.draft, dealers: model.dealers.map(row => row.id).filter(id => state.draft.dealers.includes(id) || used.has(id)) } : startDraft(next, fresh, model);
    set({ reading: false, needsRefresh: false, slice: fresh, baseline: next, draft });
  }

  async function readStandard(dealerId) {
    const response = await fetchImpl(labUrl(`/api/forge/${encodeURIComponent(dealerId)}/studio/table-standard`), { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
    if (!response.ok) throw Error('standard_unreadable');
    return (await response.json())?.bankStandard ?? null;
  }
  // En dealer utan scen får en som Sätt vid bord gör: standardbordet och en bakgrund i minst 1920 × 1080 (den första
  // ibockade, annars bibliotekets första). Scenen sparas i projektet precis före publiceringen; nekas publiceringen tas den
  // bort igen (discardScenes), och är svaret osäkert står den kvar och ett nytt försök använder samma.
  // created: scenen sparades nu (inte en som redan fanns).
  async function sceneFor(dealerId) {
    if (scenes[dealerId]) return { laneId: scenes[dealerId], created: false };
    const name = model.dealers.find(row => row.id === dealerId)?.name ?? dealerId;
    const background = [...state.draft.backgrounds, ...model.backgrounds.map(row => row.id)].map(id => model.backgrounds.find(row => row.id === id)).find(row => row && !row.small);
    if (!background) return { stop: `${name} har ingen scen, och en ny scen behöver en bakgrund i minst 1920 × 1080. Ladda upp en under Material.` };
    let standard;
    try { standard = await readStandard(dealerId); } catch { return { stop: `Standardbordet för ${name} kunde inte läsas. Försök igen.` }; }
    const hinder = standardHinder(standard);
    if (hinder) return { stop: `${name} har ingen scen och kan inte få en: ${hinder}` };
    try {
      const plan = standardScene({ project: (await studio.load()).project, dealerId, dealerLabel: name, background: { id: background.id, name: background.name }, standard, newKey });
      if (plan.stop) return { stop: `${name}: ${plan.stop}` };
      if (plan.project) await studio.save(plan.project);
      scenes[dealerId] = plan.laneId;
      return { laneId: plan.laneId, created: Boolean(plan.project) };
    } catch { return { stop: `Scenen för ${name} kunde inte sparas. Läs in igen och försök på nytt.` }; }
  }
  // Scenerna som den här sparningen gjorde tas bort ur projektet igen när publiceringen nekades, så att inget skräp blir
  // kvar. En scen som något annat redan pekar på (standarden för nya spel) står kvar. false när det inte gick.
  async function discardScenes(made) {
    try {
      const ids = made.map(row => row.laneId), { project } = await studio.load();
      const gone = ids.filter(id => id !== project.standardAppearance?.presentationLaneId);
      const lanes = project.lanes.filter(lane => !gone.includes(lane.id));
      if (lanes.length !== project.lanes.length) await studio.save({ ...project, lanes });
      for (const row of made) delete scenes[row.dealerId];
      return gone.length === ids.length;
    } catch { return false; }
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** En bock i en lista (dealers, backgrounds, tables, limitPresets, languages). En dealer som ett spelbord har står kvar. */
    toggle(list, id, on) {
      if (state.saving || list === 'dealers' && !on && usedBy(state.slice).has(id)) return;
      const rows = list === 'languages' ? LANGUAGES.map(([code]) => ({ id: code })) : list === 'limitPresets' ? model.levels : model[list];
      if (!rows?.some(row => row.id === id)) return;
      const next = on ? [...state.draft[list], id] : state.draft[list].filter(item => item !== id);
      edit({ draft: { ...state.draft, [list]: rows.map(row => row.id).filter(item => next.includes(item)) } });
    },
    toggleAllow(key, on) { if (!state.saving && ASSIGNMENT_ALLOW_KEYS.includes(key)) edit({ draft: { ...state.draft, allow: { ...state.draft.allow, [key]: on === true } } }); },
    undo() { if (!state.saving) edit({ draft: startDraft(state.baseline, state.slice, model) }); },
    async reload() { edit({}); await read({ keep: true }); if (!state.needsRefresh) set({ notice: 'Inläst igen. Dina bockar finns kvar.' }); },
    /**
     * Före sparningen: vilka spelbord som får ändrade val med de här bockarna. Servern räknar samma sak som publiceringen
     * utan att skriva. Rör sparningen ingen scen frågas servern inte. Ett svar för äldre bockar används inte.
     */
    async preview() {
      if (state.saving || state.reading || state.needsRefresh || state.slice.revision === null) return;
      const key = previewKey(state, model);
      if (state.preview?.key === key) return;
      const plan = planLanes({ slice: state.slice, model, draft: state.draft });
      if (explicitLists(state.slice) && !listsChanged(state) || allowedProblem(state.draft) || !plan.lanes.length) { set({ preview: { key, rooms: [], paused: [] } }); return; }
      const result = await previewCompanyAssignment({ endpoint: ENDPOINT, operatorId, revision: state.slice.revision, lanes: plan.lanes, draft: draftBody(state.draft), fetchImpl });
      if (previewKey(state, model) !== key) return;
      set({ preview: result.ok ? { key, rooms: result.rooms, paused: result.paused } : null });
    },
    async save() {
      if (!allowedView(state, model).canSave) return;
      if (rereadFirst) {
        rereadFirst = false;
        edit({}); await read({ keep: true });
        if (state.needsRefresh || !allowedView(state, model).canSave) return;
      }
      const { draft } = state;
      edit({ saving: true, notOffered: [], step: '' });
      // Scenerna som sparningen gjorde i projektet; de tas bort igen när servern säkert nekar (4xx), aldrig när svaret är osäkert.
      const made = [];
      const stop = async (error, extra = {}, refused = false) => {
        let text = error;
        if (refused && made.length) {
          set({ step: 'Tar bort scenen som gjordes…' });
          if (!await discardScenes(made)) text += ` Den nya scenen åt ${listed(made.map(row => model.dealers.find(item => item.id === row.dealerId)?.name ?? row.dealerId))} kunde inte tas bort igen.`;
        }
        set({ saving: false, step: '', error: text, ...extra });
      };
      const refused = result => Number.isInteger(result.status) && result.status >= 400 && result.status < 500;
      const published = (revision, notOffered, lanes) => {
        set({ saving: false, step: '', notice: `Sparat och publicerat. Publicering ${revision}.`, notOffered: notOffered ?? [], slice: { ...state.slice, revision, lanes } });
        return read();
      };
      const plan = planLanes({ slice: state.slice, model, draft }), lanes = [...plan.lanes];
      // Bara rättigheter, nivåer eller språk: tilldelningen skrivs, ingen scen rörs.
      if (onlyAssignment(state)) {
        set({ step: 'Sparar och publicerar…' });
        const result = await publishAssignment({ endpoint: ENDPOINT, operatorId, revision: state.slice.revision, draft: draftBody(draft), fetchImpl });
        if (!result.ok) return stop(refusalText(result, { model, slice: state.slice }), { needsRefresh: result.needsRefresh });
        return published(result.revision, result.notOffered, state.slice.lanes);
      }
      for (const dealerId of plan.create) {
        set({ step: `Gör en scen åt ${model.dealers.find(row => row.id === dealerId)?.name ?? dealerId}…` });
        const scene = await sceneFor(dealerId);
        if (scene.stop) return stop(scene.stop, {}, true);
        if (scene.created) made.push({ laneId: scene.laneId, dealerId });
        if (!lanes.includes(scene.laneId)) lanes.push(scene.laneId);
      }
      set({ step: 'Sparar och publicerar…' });
      let revision = state.slice.revision;
      // Ett bolag utan publicering får först sina scener; listorna publiceras sedan ovanpå dem.
      if (revision === null) {
        const first = await publishOperatorPackage({ endpoint: ENDPOINT, operatorId, lanes, revision: null, fetchImpl });
        if (!first.ok) return stop(refusalText(first, { model, slice: state.slice }), { needsRefresh: first.needsRefresh }, refused(first));
        revision = first.revision;
        made.length = 0; // Nu publicerade: scenerna står kvar.
        set({ slice: { ...state.slice, revision, lanes } });
      }
      const result = await publishCompanyAssignment({ endpoint: ENDPOINT, operatorId, revision, lanes, fetchImpl, draft: draftBody(draft) });
      if (!result.ok) {
        if (COMPANY_RETRY_AFTER_PUBLISH.includes(result.code)) rereadFirst = true;
        return stop(refusalText(result, { model, slice: state.slice }), { needsRefresh: result.needsRefresh }, refused(result));
      }
      return published(result.revision, result.notOffered, lanes);
    },
  };
}
