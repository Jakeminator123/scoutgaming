// Får använda: sidans läge och Spara och publicera. Underlaget (korten, märkena, vilka dealers ett bord passar) räknas på
// servern i company-allowed.mjs; här finns bockarna, vad som ändrats och sparningen. Servern prövar allt igen.
//
// Spara och publicera skriver bolagets fem listor uttryckligt (det som var härlett ur scenerna blir uttryckligt) och
// publicerar bolagets scener på nytt i samma steg (`publish-company-assignment`, med bolagets revision som CAS), så att
// listorna gäller i spelet. Scenerna visas inte: en ibockad dealer får sin scen med i bolagets urval (dealerns scen bakom
// standarden eller dess äldsta; finns ingen görs en som Sätt vid bord gör), och en scen följer med så länge en ibockad
// dealer står i den eller ett av bolagets spelbord använder den. En dealer som ett spelbord har kan inte bockas ur.
import { ASSIGNMENT_ALLOW_KEYS, publishCompanyAssignment } from '../../lib/operator-assignment-client.mjs';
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
const READ_FAILED = 'Bolaget kunde inte läsas. Läs in igen.';
const UNCONFIRMED = 'Publiceringen kunde inte bekräftas. Dina bockar finns kvar. Läs in igen innan du försöker på nytt.';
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

/** Bolagets del av katalogen: revision, scener, tilldelningen, spelborden med sina dealers och scenernas dealers. null när bolaget saknas. */
export function sliceOf(administration, operatorId) {
  const operator = administration?.operators?.find(row => row.id === operatorId && !row.archivedAt);
  if (!operator) return null;
  const compositions = administration.compositions ?? [];
  const defaults = Object.fromEntries(compositions.map(scene => [scene.id, scene.defaultDealerId ?? null]));
  const rooms = (administration.rooms ?? []).filter(room => room.operatorId === operatorId && room.state !== 'archived')
    .map(room => ({ id: room.id, name: room.name, laneId: room.compositionId, dealerId: room.dealerId ?? defaults[room.compositionId] ?? null }));
  return { revision: operator.packageRevision ?? null, lanes: [...(operator.packageLanes ?? [])], view: operator.assignment ?? null, rooms, laneDealers: laneDealersOf(compositions) };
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
 * Scenerna som skickas: bolagets scener som ett spelbord använder eller där en ibockad dealer står (en scen utan dealer
 * står kvar), och för varje ibockad dealer utan scen dealerns scen (`create` när dealern inte har någon).
 */
export function planLanes({ slice, model, draft }) {
  const checked = new Set(draft.dealers), roomLanes = new Set(slice.rooms.map(room => room.laneId)), dealersOf = id => slice.laneDealers[id];
  const lanes = slice.lanes.filter(id => roomLanes.has(id) || Boolean(dealersOf(id)) && (!dealersOf(id).length || dealersOf(id).some(dealer => checked.has(dealer))));
  const create = [];
  for (const dealer of draft.dealers) {
    if (lanes.some(id => dealersOf(id)?.includes(dealer))) continue;
    const scene = model.dealers.find(row => row.id === dealer)?.scene;
    if (scene && dealersOf(scene)) lanes.push(scene); else create.push(dealer);
  }
  return { lanes, create };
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
  const canSave = (dirty || !explicit) && !problem && !state.saving && !state.reading && !state.needsRefresh;
  const footer = state.saving ? state.step || 'Sparar och publicerar…' : state.reading ? 'Läser in…' : problem || changes
    || (!explicit ? 'Listorna följer i dag bolagets scener. Spara och publicera gör dem till bolagets egna.' : '')
    || state.notice || `Allt är publicerat${slice.revision ? ` (publicering ${slice.revision})` : ''}.`;
  return {
    dealers, backgrounds, tables, counts: { dealers: count('dealers', dealers), backgrounds: count('backgrounds', backgrounds), tables: count('tables', tables) },
    levels: model.levels.map(row => ({ ...row, on: draft.limitPresets.includes(row.id) })),
    languages: LANGUAGES.map(([id, label]) => ({ id, label, on: draft.languages.includes(id) })),
    allow: ALLOW_ROWS.map(([key, label, hint]) => ({ key, label, hint, on: draft.allow[key] === true })),
    dirty, explicit, problem, canSave, footer, notOffered: notOfferedLines(state.notOffered ?? [], model),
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
  if (result.status === 409 || /^Den publicerade versionen kunde inte uppdateras/.test(result.error ?? '')) return CONFLICT;
  if (result.status === 403) return 'Du saknar rätt att ändra det här. Inget publicerades.';
  if (result.status === 404) return 'Bolaget finns inte längre. Inget publicerades.';
  if (refusal?.reason === 'in-use') {
    const room = slice.rooms.find(row => row.id === refusal.roomId)?.name;
    return `${dealer(refusal.id)} kan inte bockas ur: ${room ? `spelbordet ${room}` : 'ett av bolagets spelbord'} har dealern. Inget publicerades.`;
  }
  if (refusal?.reason === 'no-scene') return `${dealer(refusal.id)} har ingen scen hos bolaget. Inget publicerades; läs in igen och försök på nytt.`;
  if (refusal?.reason === 'too-large') return 'Listorna ryms inte i bolagets publicering. Bocka ur något och försök igen.';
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
  let state = Object.freeze({ slice, baseline, draft: startDraft(baseline, slice, model), saving: false, reading: false, needsRefresh: false, error: '', notice: '', step: '', notOffered: [] });
  const listeners = new Set(), scenes = {};
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const edit = next => set({ ...next, error: '', notice: '' });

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
  // ibockade, annars bibliotekets första). Scenen sparas i projektet en gång; ett nytt försök använder samma.
  async function sceneFor(dealerId) {
    if (scenes[dealerId]) return { laneId: scenes[dealerId] };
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
      return { laneId: plan.laneId };
    } catch { return { stop: `Scenen för ${name} kunde inte sparas. Läs in igen och försök på nytt.` }; }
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
    async save() {
      if (!allowedView(state, model).canSave) return;
      const { draft } = state;
      edit({ saving: true, notOffered: [], step: '' });
      const stop = (error, extra = {}) => set({ saving: false, step: '', error, ...extra });
      const plan = planLanes({ slice: state.slice, model, draft }), lanes = [...plan.lanes];
      for (const dealerId of plan.create) {
        set({ step: `Gör en scen åt ${model.dealers.find(row => row.id === dealerId)?.name ?? dealerId}…` });
        const made = await sceneFor(dealerId);
        if (made.stop) return stop(made.stop);
        if (!lanes.includes(made.laneId)) lanes.push(made.laneId);
      }
      set({ step: 'Sparar och publicerar…' });
      let revision = state.slice.revision;
      // Ett bolag utan publicering får först sina scener; listorna publiceras sedan ovanpå dem.
      if (revision === null) {
        const first = await publishOperatorPackage({ endpoint: ENDPOINT, operatorId, lanes, revision: null, fetchImpl });
        if (!first.ok) return stop(refusalText(first, { model, slice: state.slice }), { needsRefresh: first.needsRefresh });
        revision = first.revision;
        set({ slice: { ...state.slice, revision, lanes } });
      }
      const result = await publishCompanyAssignment({ endpoint: ENDPOINT, operatorId, revision, lanes, fetchImpl,
        draft: { allow: { ...draft.allow }, limitPresets: [...draft.limitPresets], languages: [...draft.languages],
          lists: { dealers: [...draft.dealers], backgrounds: [...draft.backgrounds], tables: [...draft.tables] } } });
      if (!result.ok) return stop(refusalText(result, { model, slice: state.slice }), { needsRefresh: result.needsRefresh });
      set({ saving: false, step: '', notice: `Sparat och publicerat. Publicering ${result.revision}.`, notOffered: result.notOffered ?? [],
        slice: { ...state.slice, revision: result.revision, lanes } });
      await read();
    },
  };
}
