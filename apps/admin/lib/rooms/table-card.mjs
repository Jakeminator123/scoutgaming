// Spelbordskortet (uppdrag B, våg 3): vad ett spelbord kan få för bakgrund, bord, nivå och språk (och, när bolaget får
// byta dealer, dealer), vad som gäller nu och varför ett val inte går. Det här är den enda platsen för de besluten:
// Admins kort (components/admin/table-card-controls.tsx) och Partnerportalens spelbord (components/partner/views/rooms.jsx)
// läser den, och servern prövar samma regler igen (partner-package-view.mjs layerRights i partner-branding-api.mjs,
// tilldelningen i partner-table-api.mjs). Bara data in och data ut; publiceringen ligger i table-card-flow.mjs.
//
// Underlaget är två läsningar som redan finns: bolagets materialval (GET /admin-app/api/partner/branding, `state`) och
// tilldelningen med spelborden och deras publicerade inställningar (GET /admin-app/api/partner/assignment, `detail`).
// Valen för bakgrund och bord är bolagets listor (companyAssignment) och det spelbordets frysta scen erbjuder
// (companyAppearance lade dem där vid publiceringen). Ett val scenen inte erbjuder visas med orsak, aldrig tyst: ett bord
// som inte är uppmätt för dealerns plats går inte att välja, och ett sparat val som inte längre gäller sägs ut med det
// spelarna ser i stället (spelet faller tillbaka till scenens förval, player-choices.mjs). Servern nekar varje publicering
// av materialvalen så länge ett sådant gammalt val finns kvar, också vid ett annat öppet spelbord (partner-branding-api.mjs
// validateDraft): kortet låter användaren byta bort det och säger var det ligger.
//
// Nivå och språk finns bara för blackjack: spelinställningarna (room-game-config-api.mjs) gäller inget annat spel.
import { publicEditableBranding, resolveRoomBranding } from '../../../../packages/operators/contracts/branding.mjs';
import { backgroundTooSmall } from '../../../../packages/presentation/contracts/appearance-options.mjs';
import { materialLabel } from '../../../../packages/presentation/contracts/material-catalog.mjs';
import { CHIP_SKINS, CONSOLE_THEMES, TABLE_LOOK_BRANDING_FIELDS } from '../../../../packages/presentation/contracts/table-look.mjs';
import { layerRights, partnerLayerChoices } from '../partner-package-view.mjs';
import { roomLimitProfiles } from './room-limit-profiles.mjs';

export const TABLE_CARD_LANGUAGES = Object.freeze([['sv', 'Svenska'], ['en', 'Engelska']]);
/** Kortets fält i den ordning de visas. dealer finns bara när bolaget själv får byta dealer, nivå och språk bara för blackjack. */
export const TABLE_CARD_FIELDS = Object.freeze(['background', 'table', 'dealer', 'limitPreset', 'language']);
export const MATERIAL_FIELDS = Object.freeze(['background', 'table', 'dealer']);
export const SETTINGS_FIELDS = Object.freeze(['limitPreset', 'language']);
/** Valet att ta bort spelbordets egen panel och egna marker (picks.look). */
export const LOOK_REMOVED = 'remove';
const LABELS = Object.freeze({ background: 'Bakgrund från början', table: 'Bord från början', dealer: 'Dealer', limitPreset: 'Nivå', language: 'Språk' });
const WORDS = Object.freeze({ background: 'bakgrunden från början', table: 'bordet från början', dealer: 'dealern', limitPreset: 'nivån', language: 'språket', look: 'panel och marker' });
// Ett gammalt val i ett fält: vad användaren väljer i stället.
const PICK_ONE = Object.freeze({ background: 'en bakgrund', table: 'ett bord' });
const NAMED = Object.freeze({ background: 'Bakgrunden', table: 'Bordet' });
const LOOK_NAMES = Object.freeze({ console: ['panel', CONSOLE_THEMES], chips: ['marker', CHIP_SKINS] });
const LEVELS = roomLimitProfiles();
const object = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unique = values => [...new Set(values.filter(value => typeof value === 'string' && value))];
const listed = names => names.length > 1 ? `${names.slice(0, -1).join(', ')} och ${names.at(-1)}` : names[0] ?? '';
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : object(value) ? `{${Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',')}}` : JSON.stringify(value ?? null);

/** Ett namn utan märkning och tekniska suffix: "Bord A (V3)" → "Bord A", "Natt · natt-20261104" → "Natt". */
export function plainName(label) {
  return String(label ?? '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s*[·(|–-]\s*[a-z0-9]+(?:[-_][a-z0-9]+)*[-_]\d{6,}\)?$/i, '').replace(/\s+V[23]$/, '').trim();
}

/** Varför hela kortet eller ett fält inte kan ändras. */
export const TABLE_CARD_REASONS = Object.freeze({
  paused: 'Spelbordet är pausat. Öppna det för att ändra.',
  closed: 'Spelbordet är inte öppnat än.',
  unreadable: 'Spelbordet går inte att läsa just nu. Läs in igen.',
  'fixed-background': 'Bakgrunden ingår i dealerns film.',
  'fixed-table': 'Bordet ingår i dealerns film.',
  'role-material': 'Din roll kan inte ändra bakgrund och bord.',
  'role-settings': 'Din roll kan inte ändra nivå och språk.',
  'not-allowed-background': 'Scoutgaming väljer bakgrunden.',
  'not-allowed-table': 'Scoutgaming väljer bordet.',
  'not-allowed-limitPreset': 'Scoutgaming väljer nivån.',
  'not-allowed-language': 'Scoutgaming väljer språket.',
  small: 'Liten bild, under 1920 × 1080.',
  'not-offered': 'Erbjuds inte vid det här spelbordet.',
  'level-not-given': 'Bolaget har inte nivån. Bocka i den under Får använda.',
  'language-not-given': 'Bolaget har inte språket. Bocka i det under Får använda.',
});
const notMeasured = dealer => dealer ? `Inte uppmätt för ${dealer}.` : 'Inte uppmätt för dealerns plats.';
// Ett lager med ett värde som scenen inte erbjuder: det servern nekar (partner-branding-api.mjs checkedValues).
const lostKeys = (lane, values) => lane ? ['background', 'table'].filter(key => typeof values?.[key] === 'string' && !partnerLayerChoices(lane, key).includes(values[key])) : [];

/**
 * Kortets underlag för ett spelbord.
 * state: bolagets materialval (branding-läsningen); detail: tilldelningen (assignment-läsningen);
 * room: { id, name?, state?, laneId? } (laneId behövs för ett pausat spelbord, som materialvalens läsning utelämnar);
 * admin: Scoutgaming (Admin) i stället för bolaget själv.
 * Fälten: { key, label, editable, reason, value, valueLabel, options:[{id,label,note?,small?,available,reason}], lost? }.
 */
export function tableCardModel({ state, detail, room, admin = false }) {
  const presentation = state?.presentation ?? null, lanes = presentation?.lanes ?? [];
  const live = state?.rooms?.find(row => row.id === room?.id) ?? null, read = detail?.rooms?.find(row => row.id === room?.id) ?? null;
  const laneId = live?.presentationLaneId ?? room?.laneId ?? null, lane = lanes.find(row => row.id === laneId) ?? null;
  const roomState = read?.state ?? room?.state ?? (live ? 'live' : null), open = roomState === 'live';
  const shut = roomState === 'preview' ? 'closed' : 'paused';
  const game = read?.game ?? live?.game ?? 'blackjack', blackjack = game === 'blackjack';
  const assignment = detail?.assignment ?? null, assets = presentation?.assets ?? [];
  const branding = publicEditableBranding(state?.branding), companyLaneId = branding.lane ?? lanes[0]?.id;
  const own = object(branding.roomOverrides?.[room?.id]) ? branding.roomOverrides[room.id] : {};
  const resolved = lane ? resolveRoomBranding({ lane: companyLaneId, ...branding }, room.id, lane.id) : {};
  const dealerLabel = id => presentation?.registeredDealers?.find(row => row.id === id)?.label ?? assignment?.dealers?.find(row => row.id === id)?.label ?? null;
  const dealerId = lane ? (typeof resolved.dealer === 'string' && lane.layers.dealer.allowed.includes(resolved.dealer) ? resolved.dealer : lane.layers.dealer.default ?? null) : read?.dealer?.id ?? null;
  const dealerName = plainName(dealerLabel(dealerId) ?? read?.dealer?.label ?? '');
  const settings = blackjack ? read?.settings?.published ?? null : null;
  const settingsDraft = blackjack ? read?.settings?.draft ?? null : null;
  const base = { roomId: room?.id ?? '', name: room?.name ?? read?.name ?? live?.label ?? '', open, state: roomState, laneId, game,
    dealer: dealerId ? { id: dealerId, name: dealerName } : null, settings, settingsDraft, settingsMissing: blackjack && !settings, packageRevision: state?.packageRevision ?? null };
  if (!lane || !presentation) return { ...base, stop: TABLE_CARD_REASONS.unreadable, fields: {}, look: null, settingsPending: null, blockedBy: null, pause: pauseOf() };

  const rights = layerRights(lane, { admin, assignment });
  const canMaterial = state?.canConfigure === true;
  const canSettings = admin || detail?.canConfigure?.tables === true;
  const assetLabel = (id, role) => {
    const listedRow = (role === 'background' ? assignment?.backgrounds : assignment?.tables)?.find(row => row.id === id);
    const asset = assets.find(item => item.id === id && item.role === role);
    const name = plainName(asset ? materialLabel(asset) : listedRow && listedRow.label !== id ? listedRow.label : '');
    return { label: name || 'Material som inte finns längre', small: Boolean(listedRow?.small || asset && backgroundTooSmall(asset)) };
  };

  function layerField(key) {
    const layer = lane.layers[key];
    const fixed = !lane.composition || !layer?.enabled || key === 'background' && layer.mode === 'baked';
    const offered = fixed ? [] : partnerLayerChoices(lane, key);
    const given = (key === 'background' ? assignment?.backgrounds : assignment?.tables)?.map(row => row.id) ?? [];
    const chosen = typeof resolved[key] === 'string' ? resolved[key] : null;
    const value = chosen && offered.includes(chosen) ? chosen : layer?.default ?? null;
    const whyNot = id => key === 'table' ? notMeasured(dealerName) : assetLabel(id, key).small ? TABLE_CARD_REASONS.small : TABLE_CARD_REASONS['not-offered'];
    const options = fixed ? [] : unique([layer.default, ...given, ...offered]).map(id => {
      const available = offered.includes(id), { label, small } = assetLabel(id, key);
      return { id, label, ...(small ? { small: true } : {}), available, reason: available ? '' : whyNot(id) };
    });
    // own: den som tittar styr valet (rätt och roll); pausat stänger det bara tills spelbordet öppnas.
    const mine = !fixed && canMaterial && rights.has(key);
    const reason = fixed ? TABLE_CARD_REASONS[`fixed-${key}`] : !canMaterial ? TABLE_CARD_REASONS['role-material']
      : !rights.has(key) ? TABLE_CARD_REASONS[`not-allowed-${key}`] : !open ? TABLE_CARD_REASONS[shut] : '';
    // Ett sparat val som scenen inte (längre) erbjuder: spelet visar förvalet, och kortet säger det. inherited: valet är
    // bolagets förval (Bolagets standard), inte spelbordets eget, och byts där.
    const lost = chosen && chosen !== value ? { id: chosen, label: assetLabel(chosen, key).label, reason: whyNot(chosen),
      ...(Object.hasOwn(own, key) ? {} : { inherited: true }) } : null;
    return { key, label: LABELS[key], own: mine, editable: !reason, reason, value,
      valueLabel: value ? assetLabel(value, key).label : null, options, ...(lost ? { lost } : {}) };
  }

  function settingsField(key) {
    const level = key === 'limitPreset';
    const all = level ? LEVELS.map(row => ({ id: row.id, label: row.label, note: row.stakes })) : TABLE_CARD_LANGUAGES.map(([id, label]) => ({ id, label }));
    const given = (level ? assignment?.limitPresets : assignment?.languages) ?? [];
    const value = settings?.[key] ?? null;
    // Bolaget ser det Scoutgaming gett; Admin ser alla, och de bolaget inte har med orsak.
    const options = all.filter(row => admin || given.includes(row.id) || row.id === value).map(row => {
      const available = given.includes(row.id) || row.id === value;
      return { ...row, available, reason: available ? '' : TABLE_CARD_REASONS[level ? 'level-not-given' : 'language-not-given'] };
    });
    const allowed = admin || assignment?.allow?.[level ? 'limit' : 'language'] === true;
    const reason = !canSettings ? TABLE_CARD_REASONS['role-settings'] : !allowed ? TABLE_CARD_REASONS[`not-allowed-${key}`] : !open ? TABLE_CARD_REASONS[shut] : '';
    return { key, label: LABELS[key], own: canSettings && allowed, editable: !reason, reason, value, valueLabel: all.find(row => row.id === value)?.label ?? null, options };
  }
  const settingsLabel = (key, id) => key === 'limitPreset' ? LEVELS.find(row => row.id === id)?.label ?? id : TABLE_CARD_LANGUAGES.find(([value]) => value === id)?.[1] ?? id;

  // Dealern hör till spelbordet. Bolaget byter den själv bara när Scoutgaming gett rätten och spelbordet har fler att välja bland.
  function dealerField() {
    const choices = state?.roomDealerChoices?.[room.id] ?? [];
    if (admin || !rights.has('dealer') || choices.length < 2) return null;
    const reason = !canMaterial ? TABLE_CARD_REASONS['role-material'] : !open ? TABLE_CARD_REASONS[shut] : '';
    return { key: 'dealer', label: LABELS.dealer, own: canMaterial, editable: !reason, reason, value: dealerId, valueLabel: dealerName || null,
      options: choices.map(id => ({ id, label: plainName(dealerLabel(id) ?? '') || 'Dealer', available: true, reason: '' })) };
  }

  // Ett utkast för nivå och språk som skiljer sig från det publicerade och inte publicerades (sparat före kortet, eller
  // när kortet inte kunde lägga tillbaka det publicerade efter ett nej): spelbordets publicering i Admin använder det.
  function pendingSettings() {
    const draft = settingsDraft?.gameConfig;
    if (!settings || !object(draft) || SETTINGS_FIELDS.every(key => draft[key] === settings[key])) return null;
    const allowed = admin || assignment?.allow?.limit === true || assignment?.allow?.language === true;
    const reason = !canSettings ? TABLE_CARD_REASONS['role-settings'] : !allowed ? 'Scoutgaming väljer nivå och språk.' : !open ? TABLE_CARD_REASONS[shut] : '';
    return { label: listed(SETTINGS_FIELDS.filter(key => draft[key] !== settings[key]).map(key => `${WORDS[key]} ${settingsLabel(key, draft[key])}`)), editable: !reason, reason };
  }

  // Spelbordets egen panel och egna marker (bolagets standard gäller annars). Kortet visar dem och kan ta bort dem.
  function ownLook() {
    const keys = TABLE_LOOK_BRANDING_FIELDS.filter(key => typeof own[key] === 'string');
    if (!keys.length) return null;
    const reason = !canMaterial ? 'Din roll kan inte ändra panel och marker.' : !open ? TABLE_CARD_REASONS[shut] : '';
    return { keys, label: listed(keys.map(key => `${LOOK_NAMES[key][0]} ${LOOK_NAMES[key][1].find(row => row.id === own[key])?.label ?? own[key]}`)), editable: !reason, reason };
  }

  // Gamla val som stoppar varje publicering av materialvalen: bolagets förval och de andra öppna spelborden.
  function blockers() {
    const company = lostKeys(lanes.find(row => row.id === companyLaneId), branding).length > 0;
    const rooms = (state?.rooms ?? []).filter(row => row.id !== room.id && object(branding.roomOverrides?.[row.id])
      && lostKeys(lanes.find(item => item.id === row.presentationLaneId), branding.roomOverrides[row.id]).length).map(row => plainName(row.label) || 'ett annat spelbord');
    return company || rooms.length ? { company, rooms } : null;
  }

  function pauseOf() {
    if (admin) return { can: false, reason: '' };
    // Bolaget kan bara öppna ett spelbord som har publicerade spelinställningar (partner-table-api.mjs room-state):
    // utan dem pausas det inte heller härifrån, så att det aldrig blir stängt utan väg tillbaka.
    const can = assignment?.allow?.pause === true && detail?.canConfigure?.tables === true && ['live', 'pending'].includes(roomState) && Boolean(settings);
    return { can, reason: can ? '' : 'Scoutgaming öppnar och pausar spelbordet.' };
  }

  const dealer = dealerField();
  return { ...base, stop: '', fields: { background: layerField('background'), table: layerField('table'), ...(dealer ? { dealer } : {}),
    ...(blackjack ? { limitPreset: settingsField('limitPreset'), language: settingsField('language') } : {}) },
  look: ownLook(), settingsPending: blackjack ? pendingSettings() : null, blockedBy: blockers(), pause: pauseOf() };
}

/**
 * Det som skiljer valen från det publicerade, i kortets ordning: [{ key, before, after, beforeLabel, afterLabel }].
 * picks[key] === null tar bort spelbordets eget gamla val (som scenen inte längre erbjuder): spelbordet följer då Bolagets
 * standard. Att välja det som visas (förvalet) i ett fält med ett gammalt val är också en ändring: det ersätter valet.
 */
export function tableCardChanges(model, picks = {}) {
  const changes = TABLE_CARD_FIELDS.flatMap(key => {
    const field = model?.fields?.[key];
    if (!field || !Object.hasOwn(picks, key) || picks[key] === field.value && !field.lost || picks[key] === null && !field.lost) return [];
    return [{ key, before: field.lost?.id ?? field.value, after: picks[key], beforeLabel: field.lost?.label ?? field.valueLabel,
      afterLabel: picks[key] === null ? 'Bolagets standard' : field.options.find(option => option.id === picks[key])?.label ?? null }];
  });
  if (picks.look === LOOK_REMOVED && model?.look) changes.push({ key: 'look', before: null, after: null, beforeLabel: 'egna', afterLabel: 'Bolagets standard' });
  return changes;
}

/** "Ändrat: bordet från början (Bord A → Natt)." Tomt när inget ändrats. */
export function tableCardChangeText(changes) {
  return changes.length ? `Ändrat: ${listed(changes.map(row => `${WORDS[row.key]} (${row.beforeLabel ?? 'inget'} → ${row.afterLabel ?? 'inget'})`))}.` : '';
}

/** Vad som stoppar en publicering av materialvalen: ett gammalt val som scenen inte längre erbjuder. Tomt när inget gör det. */
export function tableCardLostProblem(model, picks = {}, { admin = false } = {}) {
  if (model?.blockedBy?.company) return admin ? 'Bolagets standard har ett val som scenen inte längre erbjuder. Byt det under Bolagets standard i Partnerportalen först.'
    : 'Bolagets standard har ett val som scenen inte längre erbjuder. Byt det under Bolagets standard först.';
  const room = model?.blockedBy?.rooms?.[0];
  if (room) return `Spelbordet ${room} har ett val som scenen inte längre erbjuder. Byt det där först.`;
  const key = ['background', 'table'].find(name => model?.fields?.[name]?.lost && !Object.hasOwn(picks, name));
  return key ? `${NAMED[key]} ${model.fields[key].lost.label} erbjuds inte längre här. Välj ${PICK_ONE[key]} också, så tas det gamla valet bort.` : '';
}

/**
 * Vad Spara och publicera ska göra: materialvalen (bakgrund, bord, dealer, och spelbordets egen panel och egna marker som
 * tas bort, med värdet null) och spelinställningarna (nivå och språk, båda), eller problemet som stoppar innan något
 * skickas. Ett val som inte går (eller ett fält som inte får ändras) stoppar.
 */
export function tableCardPlan(model, picks = {}, { admin = false } = {}) {
  const changes = tableCardChanges(model, picks);
  const fail = problem => ({ changes, material: null, settings: null, problem });
  if (model?.stop) return fail(model.stop);
  for (const change of changes) {
    if (change.key === 'look') { if (model.look.reason) return fail(model.look.reason); continue; }
    const field = model.fields[change.key], option = field.options.find(row => row.id === change.after);
    if (field.reason) return fail(field.reason);
    if (change.after === null) { if (!field.lost || field.lost.inherited) return fail('Valet går inte längre. Läs in igen.'); continue; }
    if (!option?.available) return fail(option?.reason || 'Valet går inte längre. Läs in igen.');
  }
  const material = Object.fromEntries(changes.filter(row => MATERIAL_FIELDS.includes(row.key)).map(row => [row.key, row.after]));
  if (changes.some(row => row.key === 'look')) for (const key of model.look.keys) material[key] = null;
  const settingsChanged = changes.some(row => SETTINGS_FIELDS.includes(row.key));
  const settings = settingsChanged ? { language: picks.language ?? model.fields.language.value, limitPreset: picks.limitPreset ?? model.fields.limitPreset.value } : null;
  if (settings && (!settings.language || !settings.limitPreset)) return fail('Välj både nivå och språk.');
  const hasMaterial = Object.keys(material).length > 0;
  // Materialvalet publiceras med spelbordets spelinställningar; ett spelbord utan sådana får dem i samma steg, av den som
  // kan välja dem. Admins smala väg (publish-room-material) kräver dem. Bolagets publicering gör det inte, så ett bolag som
  // inte får välja nivå och språk (Scoutgaming väljer dem) publicerar bakgrund och bord ändå i stället för att stoppas här.
  const settable = admin || SETTINGS_FIELDS.every(key => model.fields[key]?.editable);
  if (hasMaterial && model.settingsMissing && !settings && settable) return fail('Spelbordet har ingen nivå och inget språk än. Välj dem också.');
  const lost = hasMaterial ? tableCardLostProblem(model, picks, { admin }) : '';
  if (lost) return fail(lost);
  return { changes, material: hasMaterial ? material : null, settings, problem: '' };
}

/** Bara spelbordets egna val skiljer: bolagets förval och andra spelbord är lika. */
function onlyRoomChanged(left, right, roomId) {
  const { roomOverrides: before = {}, ...companyBefore } = left, { roomOverrides: after = {}, ...companyAfter } = right;
  if (canonical(companyBefore) !== canonical(companyAfter)) return false;
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].every(id => id === roomId || canonical(before[id]) === canonical(after[id]));
}

/**
 * Bolagets nya materialval för ett spelbord: det publicerade med spelbordets egna val ändrade, inget annat. Ett öppet
 * utkast med andra ändringar än det här spelbordets egna val skrivs aldrig över (det är någon annans arbete): då stoppar
 * kortet med orsak. Ett utkast med bara det här spelbordets val (ett tidigare försök) ersätts.
 * state: materialvalens läsning; material: { background?, table?, dealer?, console?: null, chips?: null } (null tar bort).
 */
export function roomMaterialDraft(state, roomId, material, { admin = false } = {}) {
  const live = publicEditableBranding(state?.branding);
  const open = state?.draft ? publicEditableBranding(state.draft.branding) : null;
  if (open && canonical(open) !== canonical(live) && !onlyRoomChanged(live, open, roomId)) return { problem: admin
    ? 'Bolaget har opublicerade val i Partnerportalen. Publicera eller ta bort dem där först.'
    : 'Bolaget har sparade val som inte är publicerade. Publicera eller kasta dem under Bolagets standard först.' };
  const overrides = { ...(live.roomOverrides ?? {}) };
  const next = { ...(overrides[roomId] ?? {}) };
  for (const [key, value] of Object.entries(material)) if (value === null) delete next[key]; else next[key] = value;
  if (Object.keys(next).length) overrides[roomId] = next; else delete overrides[roomId];
  const branding = { ...live, roomOverrides: overrides };
  if (canonical(branding.roomOverrides) === canonical(live.roomOverrides ?? {})) return { problem: 'Inget att publicera.' };
  return { branding };
}

/** Granskningen rör bara det här spelbordet: inga bolagsval, inga andra spelbord, inget dolt. */
export function reviewOnlyRoom(review, roomId) {
  return object(review) && Array.isArray(review.changes) && Array.isArray(review.affectedRooms) && !review.hiddenTableChanges
    && review.changes.every(row => row?.roomId === roomId) && review.affectedRooms.every(id => id === roomId);
}

/** Fälten kortet har, med små bokstäver: "bakgrund, bord, nivå och språk" (eller "bakgrund och bord" för roulette). */
const OWN_WORDS = Object.freeze({ background: 'bakgrund', table: 'bord', dealer: 'dealer', limitPreset: 'nivå', language: 'språk' });
export function tableCardWords(model) {
  const keys = TABLE_CARD_FIELDS.filter(key => key !== 'dealer' && model?.fields?.[key]);
  return listed((keys.length ? keys : ['background', 'table']).map(key => OWN_WORDS[key]));
}

/** Vad bolaget själv styr vid spelbordet och vad Scoutgaming sköter, i två korta meningar. */
export function tableCardScope(model) {
  const fields = model?.fields ?? {}, mine = key => fields[key]?.own === true;
  const material = ['background', 'table'].filter(mine).map(key => OWN_WORDS[key]);
  const parts = [model?.pause?.can ? 'öppet eller pausat' : '', material.length ? `${listed(material)} från början` : '',
    ...['dealer', 'limitPreset', 'language'].filter(mine).map(key => OWN_WORDS[key])].filter(Boolean);
  const first = parts.length ? listed(parts) : '';
  // Panel och marker kommer från Bolagets standard, utom när spelbordet har egna (de visas på kortet och kan tas bort där).
  const look = model?.look ? 'Panel och marker: spelbordet har egna, som visas nedan.' : '';
  return {
    own: look ? `${first ? first.charAt(0).toUpperCase() + first.slice(1) + '. ' : ''}${look}`
      : `${first ? first.charAt(0).toUpperCase() + first.slice(1) + ', och' : 'Bara'} panel och marker under Bolagets standard.`,
    scoutgaming: 'Vilka dealers, bakgrunder, bord och nivåer ni har att välja bland, spelregler och gränser.',
  };
}
