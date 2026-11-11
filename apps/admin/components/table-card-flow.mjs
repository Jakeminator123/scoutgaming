// Spelbordskortets läge och Spara och publicera, för Admin och Partnerportalen. Vad kortet visar och varför ett val inte
// går avgörs i lib/rooms/table-card.mjs; här finns läsningen, valen och publiceringen. Servern prövar allt igen.
//
// Publiceringen använder de smala vägar som redan finns för ett spelbord, så att bara det spelbordet får nya
// spelinställningar och bolagets frysta presentation står kvar:
// 1. Nivå och språk: spelbordets utkast och publicering (room-game-config-api.mjs; Admin på sin väg, bolaget på
//    partnerns room-settings). Först, eftersom det är steget som kan nekas av dealerns material (talet på språket).
//    Nekar dealerns material valet sparas det publicerade tillbaka, så att inget nekat val ligger kvar: spelbordets
//    publicering i Admin (room-release.mjs) använder utkastet och skulle annars stoppa på det.
// 2. Bakgrund och bord (och för bolaget dealer, och spelbordets egen panel och egna marker som tas bort): bolagets
//    materialval med bara spelbordets egna val ändrade, sparat, granskat och publicerat (partner-branding-api.mjs). Admin
//    publicerar ett blackjackbord med `publish-room-material`, som servern bara godtar när utkastets enda ändring är det
//    spelbordets materialval (branding.mjs isRoomMaterialChange); annars, och för bolaget, med `publish`, som förut (Admin
//    publicerade så i Partnerportalen), och kortet skickar bara ett utkast med det spelbordets val.
// Ett öppet utkast med annat än det här spelbordets val skrivs aldrig över. Varje steg läser färska revisioner.
import { isRoomMaterialChange } from '../../../packages/operators/contracts/branding.mjs';
import { appearanceReceipt, appearanceReview, sameAppearance } from './partner-appearance-state.mjs';
import { createPartnerRoomSettingsClient, createRoomGameConfigClient } from '../lib/rooms/room-game-config-client.mjs';
import { LOOK_REMOVED, TABLE_CARD_FIELDS, reviewOnlyRoom, roomMaterialDraft, tableCardChangeText, tableCardChanges, tableCardModel, tableCardPlan } from '../lib/rooms/table-card.mjs';

export const PARTNER_API = '/admin-app/api/partner';
const object = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const READ_FAILED = 'Spelbordet kunde inte läsas. Läs in igen.';
const DRAFT_CHANGED = 'Ett annat val av nivå och språk har sparats sedan sidan lästes. Kortet visar det nu; inget togs bort.';
const PUBLISHED = 'Publicerat. Syns för spelarna efter pågående runda.';
const SPEECH = ['native_material_speech_slot_missing', 'native_material_speech_unbound', 'native_material_take_unrecognized'];
const LANGUAGE_WORD = Object.freeze({ sv: 'svenska', en: 'engelska' });
const MATERIAL_WORDS = Object.freeze({ background: 'bakgrunden', table: 'bordet', dealer: 'dealern', console: 'panel och marker', chips: 'panel och marker' });
/** "bakgrunden och bordet", "dealern": det materialsteget publicerar. */
export function materialWords(material) {
  const words = [...new Set(Object.keys(material ?? {}).map(key => MATERIAL_WORDS[key]).filter(Boolean))];
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} och ${words.at(-1)}` : words[0] ?? 'materialvalen';
}

function brandingProblem(status, body) {
  if (status === 409) return 'Bolaget har ändrats sedan sidan lästes. Läs in igen; dina val finns kvar.';
  if (status === 401 || status === 403) return 'Du saknar rätt att ändra spelbordet.';
  if (status === 404) return 'Spelbordet finns inte längre hos bolaget.';
  if (status === 413) return 'Valen ryms inte i bolagets publicering.';
  if (status === 422) return ({ 'not-allowed': 'Scoutgaming väljer det här.', 'not-assigned': 'Valet är inte bland bolagets.',
    'not-offered': 'Ett val som scenen inte längre erbjuder ligger kvar, här eller vid ett annat spelbord. Läs in igen; kortet visar var det ligger.' })[body?.reason]
    ?? 'Valet godtogs inte.';
  return 'Svaret kunde inte bekräftas. Läs in igen innan du försöker på nytt.';
}

/** Varför nivå och språk inte kunde publiceras: dealerns material för valet saknas. */
export function settingsNotReadyText(publication, { dealer = '', language = '' } = {}) {
  const who = dealer || 'Dealern';
  if (SPEECH.includes(publication?.materialReason)) return `${who} saknar godkänt tal på ${LANGUAGE_WORD[language] ?? 'det språket'}.`;
  return `${who} har inte allt material som valet behöver.`;
}

/**
 * Bolagets två läsningar (materialval och tilldelning), en gång per sida och bolag: korten för samma bolag delar dem och
 * läser om tillsammans efter en publicering. Fel ger ett avvisat löfte med en kort text.
 */
export function createCompanySource({ operatorSlug, operatorId, apiBase = PARTNER_API, fetchImpl = (input, init) => fetch(input, init) }) {
  let current = null;
  const listeners = new Set();
  const get = async path => {
    const response = await fetchImpl(`${apiBase}/${path}?operator=${encodeURIComponent(operatorSlug)}`, { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
    if (response.status === 401 || response.status === 403) throw new Error('Du saknar åtkomst till bolagets spelbord.');
    if (!response.ok) throw new Error(READ_FAILED);
    return response.json();
  };
  async function read() {
    let state, detail;
    try { [state, detail] = await Promise.all([get('branding'), get('assignment')]); }
    catch (error) { throw new Error(error?.message?.startsWith('Du saknar') ? error.message : READ_FAILED); }
    if (!appearanceReceipt(state, operatorId) || !state.presentation || !object(detail) || detail.operator?.id !== operatorId || !object(detail.assignment)
      || !Array.isArray(detail.rooms)) throw new Error(READ_FAILED);
    return Object.freeze({ state, detail });
  }
  const source = {
    load({ fresh = false } = {}) {
      if (fresh || !current) { const reading = read(); current = reading; reading.catch(() => { if (current === reading) current = null; }); }
      return current;
    },
    /** Läser om och säger till alla kort för bolaget. */
    async refresh() {
      const value = await source.load({ fresh: true });
      for (const listener of listeners) listener(value);
      return value;
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
  return source;
}
const sources = new Map();
/** Sidans gemensamma läsning för ett bolag. */
export function companySource(options) {
  const key = [options.apiBase ?? PARTNER_API, options.operatorId, options.operatorSlug].join(':');
  if (!sources.has(key) || options.fetchImpl) sources.set(key, createCompanySource(options));
  return sources.get(key);
}

/**
 * Ett spelbords kort. room: { id, name, state, laneId }. admin: Scoutgaming i Admin, annars bolaget i Partnerportalen.
 * onPublished(receipt, room) får materialvalens kvitto när bakgrund eller bord publicerats (annars null) och spelbordets
 * färska rad ur tilldelningen ({ id, state, settings }), så att Partnerportalen kan uppdatera sin lista.
 */
export function createTableCardFlow({ admin = false, operatorId, operatorSlug, room, apiBase = PARTNER_API, fetchImpl = (input, init) => fetch(input, init),
  source = companySource({ operatorId, operatorSlug, apiBase }), settingsClient = null, onPublished = () => {} }) {
  const settings = settingsClient ?? (admin ? createRoomGameConfigClient({ fetchImpl }) : createPartnerRoomSettingsClient({ apiBase, operatorSlug, fetchImpl }));
  const context = { operatorId, roomId: room.id };
  let state = Object.freeze({ status: 'loading', data: null, model: null, picks: {}, saving: false, step: '', error: '', notice: '' });
  const listeners = new Set();
  const set = next => { state = Object.freeze({ ...state, ...next }); for (const listener of listeners) listener(); };
  const modelOf = data => tableCardModel({ state: data.state, detail: data.detail, room, admin });
  // Ett val som redan är det publicerade (eller inte längre finns) faller bort när läget läses om. Ett gammalt val som ska
  // bytas eller tas bort står kvar tills det är borta, och borttagningen av egen panel och egna marker tills de är borta.
  const keptPicks = (model, picks) => Object.fromEntries(Object.entries(picks).filter(([key, id]) => {
    if (key === 'look') return Boolean(model.look);
    const field = model.fields[key];
    return Boolean(field) && (id === null ? Boolean(field.lost && !field.lost.inherited) : field.value !== id || Boolean(field.lost));
  }));
  const take = data => { const model = modelOf(data); set({ status: 'ready', data, model, picks: keptPicks(model, state.picks) }); return model; };
  const freshRoom = data => data?.detail?.rooms?.find(row => row.id === room.id) ?? null;
  // Ett svar som inte kom fram (eller inte kunde bekräftas) kan ändå ha publicerats: läget som läses efteråt avgör.
  const landed = (data, values) => {
    if (!data || !values) return false;
    const model = modelOf(data);
    return Object.entries(values).every(([key, id]) => {
      if (!TABLE_CARD_FIELDS.includes(key)) return !model.look?.keys.includes(key);
      const field = model.fields[key];
      return Boolean(field) && !field.lost && (id === null || field.value === id);
    });
  };
  let stop = () => {};

  async function command(action, body) {
    let response;
    try {
      response = await fetchImpl(`${apiBase}/branding?operator=${encodeURIComponent(operatorSlug)}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ action, ...body }) });
    } catch { throw new Error(brandingProblem(0)); }
    const value = await response.json().catch(() => null);
    if (!response.ok) throw new Error(brandingProblem(response.status, value));
    return value;
  }

  // Bakgrund, bord och dealer: utkastet med bara spelbordets val, granskningen och publiceringen.
  async function publishMaterial(material, game) {
    const { state: live } = await source.load({ fresh: true });
    const draft = roomMaterialDraft(live, room.id, material, { admin });
    if (draft.problem) throw new Error(draft.problem);
    // Admins smala väg finns bara för blackjack och bara för materialval; annat publiceras som förut, med hela utkastet
    // (som bara har det här spelbordets val, och granskningen nedan prövar det).
    const narrow = admin && game === 'blackjack' && isRoomMaterialChange(live.branding, draft.branding, room.id, { dealers: true });
    const saved = await command('save-draft', { expectedDraftRevision: live.draftRevision, expectedPackageRevision: live.packageRevision, branding: draft.branding });
    if (!appearanceReceipt(saved, operatorId) || !saved.draft || saved.packageRevision !== live.packageRevision || !sameAppearance(saved.draft.branding, draft.branding))
      throw new Error(brandingProblem(0));
    const review = await command('review', { expectedDraftRevision: saved.draftRevision, expectedPackageRevision: saved.packageRevision });
    if (!appearanceReview(review, { draftRevision: saved.draftRevision, packageRevision: saved.packageRevision, branding: draft.branding })) throw new Error(brandingProblem(0));
    if (!reviewOnlyRoom(review, room.id)) throw new Error('Publiceringen skulle ändra mer än det här spelbordet, så inget publicerades. Läs in igen.');
    const published = await command(narrow ? 'publish-room-material' : 'publish', { ...(narrow ? { roomId: room.id } : {}), reviewToken: review.reviewToken,
      expectedDraftRevision: saved.draftRevision, expectedPackageRevision: saved.packageRevision });
    if (!appearanceReceipt(published, operatorId) || published.draft !== null || published.packageRevision !== saved.packageRevision + 1) throw new Error(brandingProblem(0));
    return published;
  }

  // Nivå och språk: spelbordets utkast, prövat mot dealerns material, och publiceringen.
  async function publishSettings(gameConfig, model, data) {
    const previous = admin ? await settings.read(context)
      : { packageRevision: data.detail.revisions?.package ?? data.state.packageRevision, draft: model.settingsDraft ?? null };
    const saved = await settings.save(context, previous, gameConfig);
    if (!saved.publication.ready) {
      await restoreSettings(saved, saved.published?.gameConfig ?? previous.draft?.gameConfig ?? null);
      throw Object.assign(new Error(settingsNotReadyText(saved.publication, { dealer: model.dealer?.name, language: gameConfig.language })), { refused: true });
    }
    return settings.publish(context, saved);
  }
  // Ett nekat val får inte ligga kvar sparat: det publicerade (eller utkastet som fanns, när inget är publicerat) sparas
  // tillbaka. Går det inte visar kortet utkastet efter läsningen (settingsPending), så att det kan tas bort.
  async function restoreSettings(saved, gameConfig) {
    if (!gameConfig) return;
    try { await settings.save(context, saved, gameConfig); } catch { /* kortet visar det som ligger kvar */ }
  }

  /** Raden längst ned: vad som ändrats, eller varför inget går. */
  function view() {
    const model = state.model, changes = model ? tableCardChanges(model, state.picks) : [], plan = model ? tableCardPlan(model, state.picks, { admin }) : null;
    const dirty = changes.length > 0, problem = dirty ? plan?.problem ?? '' : '';
    return { changes, dirty, problem, text: state.saving ? state.step || 'Publicerar…' : problem || tableCardChangeText(changes),
      canSave: Boolean(model && dirty && !problem && !state.saving && state.status === 'ready') };
  }

  return {
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** Läser bolagets läge (delat med bolagets andra kort) och följer det när ett annat kort publicerar. */
    async load() {
      stop(); stop = source.subscribe(data => { if (!state.saving) take(data); });
      try { take(await source.load()); }
      catch (error) { set({ status: 'error', error: error.message || READ_FAILED }); }
    },
    async reload() {
      if (state.saving) return;
      set({ error: '', notice: '' });
      try { take(await source.refresh()); } catch (error) { set({ status: state.model ? 'ready' : 'error', error: error.message || READ_FAILED }); }
    },
    close() { stop(); stop = () => {}; },
    /** Ett val i ett fält. Det publicerade valet tar bort ändringen (utom när det ersätter ett gammalt val). */
    pick(key, id) {
      const field = state.model?.fields?.[key];
      if (state.saving || !field?.editable || !field.options.some(option => option.id === id && option.available)) return;
      const picks = { ...state.picks };
      if (id === field.value && !field.lost) delete picks[key]; else picks[key] = id;
      set({ picks, error: '', notice: '' });
    },
    /** Tar bort spelbordets eget gamla val som scenen inte längre erbjuder; spelbordet följer då Bolagets standard. */
    release(key) {
      const field = state.model?.fields?.[key];
      if (state.saving || !field?.editable || !field.lost || field.lost.inherited) return;
      set({ picks: { ...state.picks, [key]: null }, error: '', notice: '' });
    },
    /** Tar bort (eller behåller) spelbordets egen panel och egna marker vid nästa publicering. */
    removeLook(remove = true) {
      if (state.saving || !state.model?.look?.editable) return;
      const picks = { ...state.picks };
      if (remove) picks.look = LOOK_REMOVED; else delete picks.look;
      set({ picks, error: '', notice: '' });
    },
    /**
     * Tar bort det sparade men inte publicerade valet av nivå och språk som kortet visar: det publicerade sparas tillbaka.
     * Har någon annan sparat ett annat val sedan kortet lästes tas inget bort, och kortet visar det nya.
     */
    async dropSettingsDraft() {
      const shown = state.model?.settingsDraft?.revision ?? null;
      if (state.saving || !state.model?.settingsPending?.editable || !shown) return;
      set({ saving: true, step: 'Tar bort…', error: '', notice: '' });
      let error = '';
      try {
        const data = await source.load({ fresh: true }), model = modelOf(data), pending = model.settingsPending;
        if (pending && model.settingsDraft?.revision !== shown) error = DRAFT_CHANGED;
        else if (pending && !pending.editable) error = pending.reason;
        else if (pending) {
          const previous = admin ? await settings.read(context)
            : { packageRevision: data.detail.revisions?.package ?? data.state.packageRevision, draft: model.settingsDraft };
          if (previous.draft?.revision !== shown) error = DRAFT_CHANGED;
          else await settings.save(context, previous, (admin ? previous.published?.gameConfig : null) ?? model.settings);
        }
      } catch (problem) { error = problem?.message || READ_FAILED; }
      const after = await source.refresh().catch(() => null);
      if (after) take(after);
      set({ saving: false, step: '', error, notice: error ? '' : 'Det opublicerade valet är borttaget.' });
    },
    undo() { if (!state.saving) set({ picks: {}, error: '', notice: '' }); },
    view,
    async save() {
      if (state.saving || !view().canSave) return;
      set({ saving: true, step: 'Läser in…', error: '', notice: '' });
      const picks = state.picks;
      let data;
      try { data = await source.load({ fresh: true }); }
      catch (error) { set({ saving: false, step: '', error: error.message || READ_FAILED }); return; }
      const model = modelOf(data), plan = tableCardPlan(model, picks, { admin });
      const fail = (text, extra = {}) => { set({ saving: false, step: '', error: text, ...extra }); };
      if (plan.problem || !plan.material && !plan.settings) { take(data); fail(plan.problem || 'Inget att publicera.'); return; }
      // Ett utkast som inte får skrivas över stoppar innan något skickas.
      if (plan.material) {
        const check = roomMaterialDraft(data.state, room.id, plan.material, { admin });
        if (check.problem) { take(data); fail(check.problem); return; }
      }
      let settingsDone = false;
      if (plan.settings) {
        set({ step: 'Publicerar nivå och språk…' });
        try { await publishSettings(plan.settings, model, data); settingsDone = true; }
        catch (error) {
          const after = await source.refresh().catch(() => null);
          if (after) take(after);
          if (!landed(after, plan.settings)) { fail(`Inget publicerades: ${error.message || 'nivå och språk godtogs inte.'}`); return; }
          settingsDone = true;
        }
      }
      let published = null;
      if (plan.material) {
        set({ step: `Publicerar ${materialWords(plan.material)}…` });
        try { published = await publishMaterial(plan.material, model.game); }
        catch (error) {
          const after = await source.refresh().catch(() => null);
          if (after) take(after);
          if (!landed(after, plan.material)) {
            if (settingsDone) onPublished(null, freshRoom(after));
            fail(settingsDone ? `Nivå och språk är publicerade, men ${materialWords(plan.material)} publicerades inte: ${error.message}` : `Inget publicerades: ${error.message}`);
            return;
          }
        }
      }
      set({ picks: {}, saving: false, step: '', notice: PUBLISHED });
      const after = await source.refresh().catch(() => null);
      if (after) take(after);
      onPublished(published, freshRoom(after));
    },
    /** Bolaget öppnar eller pausar sitt spelbord (partner-table-api.mjs room-state); Admin har sin egen knapp. */
    async setOpen(open) {
      if (admin || state.saving || !state.model?.pause?.can) return;
      set({ saving: true, step: open ? 'Öppnar…' : 'Pausar…', error: '', notice: '' });
      try {
        const data = await source.load({ fresh: true }), model = modelOf(data);
        const response = await fetchImpl(`${apiBase}/room-state?operator=${encodeURIComponent(operatorSlug)}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ roomId: room.id, state: open ? 'live' : 'pending', expectedState: model.state, expectedPackageRevision: data.detail.revisions?.package ?? data.state.packageRevision }) });
        const value = await response.json().catch(() => null);
        if (!response.ok) throw new Error(value?.reason === 'admin-pause' ? 'Scoutgaming har pausat spelbordet. Be oss öppna det under Hjälp och kontakt.'
          : response.status === 409 ? 'Spelbordet har ändrats sedan sidan lästes. Läs in igen.' : response.status === 403 ? 'Du saknar rätt att öppna och pausa spelbordet.'
            : 'Svaret kunde inte bekräftas. Läs in igen.');
        if (value?.ok !== true || value.room?.id !== room.id || value.room.state !== (open ? 'live' : 'pending')) throw new Error('Svaret kunde inte bekräftas. Läs in igen.');
        set({ saving: false, step: '', notice: open ? 'Spelbordet är öppet.' : 'Spelbordet är pausat. Det syns inte i lobbyn.' });
        const after = await source.refresh().catch(() => null);
        if (after) take(after);
        onPublished(null, freshRoom(after));
      } catch (error) { set({ saving: false, step: '', error: error.message || READ_FAILED }); }
    },
  };
}
