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
// spelarna ser i stället (spelet faller tillbaka till scenens förval, player-choices.mjs).
import { isRoomMaterialChange, publicEditableBranding, resolveRoomBranding } from '../../../../packages/operators/contracts/branding.mjs';
import { backgroundTooSmall } from '../../../../packages/presentation/contracts/appearance-options.mjs';
import { materialLabel } from '../../../../packages/presentation/contracts/material-catalog.mjs';
import { layerRights, partnerLayerChoices } from '../partner-package-view.mjs';
import { roomLimitProfiles } from './room-limit-profiles.mjs';

export const TABLE_CARD_LANGUAGES = Object.freeze([['sv', 'Svenska'], ['en', 'Engelska']]);
/** Kortets fält i den ordning de visas. dealer finns bara när bolaget själv får byta dealer. */
export const TABLE_CARD_FIELDS = Object.freeze(['background', 'table', 'dealer', 'limitPreset', 'language']);
export const MATERIAL_FIELDS = Object.freeze(['background', 'table', 'dealer']);
export const SETTINGS_FIELDS = Object.freeze(['limitPreset', 'language']);
const LABELS = Object.freeze({ background: 'Bakgrund från början', table: 'Bord från början', dealer: 'Dealer', limitPreset: 'Nivå', language: 'Språk' });
const WORDS = Object.freeze({ background: 'bakgrunden från början', table: 'bordet från början', dealer: 'dealern', limitPreset: 'nivån', language: 'språket' });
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
  const assignment = detail?.assignment ?? null, assets = presentation?.assets ?? [];
  const branding = publicEditableBranding(state?.branding);
  const resolved = lane ? resolveRoomBranding({ lane: branding.lane ?? lanes[0]?.id, ...branding }, room.id, lane.id) : {};
  const dealerLabel = id => presentation?.registeredDealers?.find(row => row.id === id)?.label ?? assignment?.dealers?.find(row => row.id === id)?.label ?? null;
  const dealerId = lane ? (typeof resolved.dealer === 'string' && lane.layers.dealer.allowed.includes(resolved.dealer) ? resolved.dealer : lane.layers.dealer.default ?? null) : read?.dealer?.id ?? null;
  const dealerName = plainName(dealerLabel(dealerId) ?? read?.dealer?.label ?? '');
  const settings = read?.settings?.published ?? null;
  const base = { roomId: room?.id ?? '', name: room?.name ?? read?.name ?? live?.label ?? '', open, state: roomState, laneId, dealer: dealerId ? { id: dealerId, name: dealerName } : null,
    settings, settingsDraft: read?.settings?.draft ?? null, settingsMissing: !settings, packageRevision: state?.packageRevision ?? null };
  if (!lane || !presentation) return { ...base, stop: TABLE_CARD_REASONS.unreadable, fields: {}, pause: pauseOf() };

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
    const own = !fixed && canMaterial && rights.has(key);
    const reason = fixed ? TABLE_CARD_REASONS[`fixed-${key}`] : !canMaterial ? TABLE_CARD_REASONS['role-material']
      : !rights.has(key) ? TABLE_CARD_REASONS[`not-allowed-${key}`] : !open ? TABLE_CARD_REASONS[shut] : '';
    // Ett sparat val som scenen inte (längre) erbjuder: spelet visar förvalet, och kortet säger det.
    const lost = chosen && chosen !== value ? { id: chosen, label: assetLabel(chosen, key).label, reason: whyNot(chosen) } : null;
    return { key, label: LABELS[key], own, editable: !reason, reason, value,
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

  // Dealern hör till spelbordet. Bolaget byter den själv bara när Scoutgaming gett rätten och spelbordet har fler att välja bland.
  function dealerField() {
    const choices = state?.roomDealerChoices?.[room.id] ?? [];
    if (admin || !rights.has('dealer') || choices.length < 2) return null;
    const reason = !canMaterial ? TABLE_CARD_REASONS['role-material'] : !open ? TABLE_CARD_REASONS[shut] : '';
    return { key: 'dealer', label: LABELS.dealer, own: canMaterial, editable: !reason, reason, value: dealerId, valueLabel: dealerName || null,
      options: choices.map(id => ({ id, label: plainName(dealerLabel(id) ?? '') || 'Dealer', available: true, reason: '' })) };
  }

  function pauseOf() {
    if (admin) return { can: false, reason: '' };
    const can = assignment?.allow?.pause === true && detail?.canConfigure?.tables === true && ['live', 'pending'].includes(roomState);
    return { can, reason: can ? '' : 'Scoutgaming öppnar och pausar spelbordet.' };
  }

  const dealer = dealerField();
  return { ...base, stop: '', fields: { background: layerField('background'), table: layerField('table'), ...(dealer ? { dealer } : {}),
    limitPreset: settingsField('limitPreset'), language: settingsField('language') }, pause: pauseOf() };
}

/** Det som skiljer valen från det publicerade, i kortets ordning: [{ key, before, after, beforeLabel, afterLabel }]. */
export function tableCardChanges(model, picks = {}) {
  return TABLE_CARD_FIELDS.flatMap(key => {
    const field = model?.fields?.[key];
    if (!field || !Object.hasOwn(picks, key) || picks[key] === field.value) return [];
    return [{ key, before: field.value, after: picks[key], beforeLabel: field.valueLabel, afterLabel: field.options.find(option => option.id === picks[key])?.label ?? null }];
  });
}

/** "Ändrat: bordet från början (Bord A → Natt)." Tomt när inget ändrats. */
export function tableCardChangeText(changes) {
  return changes.length ? `Ändrat: ${listed(changes.map(row => `${WORDS[row.key]} (${row.beforeLabel ?? 'inget'} → ${row.afterLabel ?? 'inget'})`))}.` : '';
}

/**
 * Vad Spara och publicera ska göra: materialvalen (bakgrund, bord, dealer) och spelinställningarna (nivå och språk, båda),
 * eller problemet som stoppar innan något skickas. Ett val som inte går (eller ett fält som inte får ändras) stoppar.
 */
export function tableCardPlan(model, picks = {}) {
  const changes = tableCardChanges(model, picks);
  const fail = problem => ({ changes, material: null, settings: null, problem });
  if (model?.stop) return fail(model.stop);
  for (const change of changes) {
    const field = model.fields[change.key], option = field.options.find(row => row.id === change.after);
    if (field.reason) return fail(field.reason);
    if (!option?.available) return fail(option?.reason || 'Valet går inte längre. Läs in igen.');
  }
  const material = Object.fromEntries(changes.filter(row => MATERIAL_FIELDS.includes(row.key)).map(row => [row.key, row.after]));
  const settingsChanged = changes.some(row => SETTINGS_FIELDS.includes(row.key));
  const settings = settingsChanged ? { language: picks.language ?? model.fields.language.value, limitPreset: picks.limitPreset ?? model.fields.limitPreset.value } : null;
  if (settings && (!settings.language || !settings.limitPreset)) return fail('Välj både nivå och språk.');
  // Materialvalet publiceras med spelbordets spelinställningar; ett spelbord utan sådana får dem i samma steg.
  if (Object.keys(material).length && model.settingsMissing && !settings) return fail('Spelbordet har ingen nivå och inget språk än. Välj dem också.');
  return { changes, material: Object.keys(material).length ? material : null, settings, problem: '' };
}

/**
 * Bolagets nya materialval för ett spelbord: det publicerade med spelbordets egna val ändrade, inget annat. Ett öppet
 * utkast med andra ändringar än det här spelbordets materialval skrivs aldrig över (det är någon annans arbete): då
 * stoppar kortet med orsak. Ett utkast med bara det här spelbordets materialval (ett tidigare försök) ersätts.
 * state: materialvalens läsning; material: { background?, table?, dealer? }.
 */
export function roomMaterialDraft(state, roomId, material, { admin = false } = {}) {
  const live = publicEditableBranding(state?.branding);
  const open = state?.draft ? publicEditableBranding(state.draft.branding) : null;
  if (open && canonical(open) !== canonical(live) && !isRoomMaterialChange(live, open, roomId, { dealers: true })) return { problem: admin
    ? 'Bolaget har opublicerade val i Partnerportalen. Publicera eller ta bort dem där först.'
    : 'Bolaget har sparade val som inte är publicerade. Publicera eller kasta dem under Bolagets standard först.' };
  const overrides = { ...(live.roomOverrides ?? {}) };
  overrides[roomId] = { ...(overrides[roomId] ?? {}), ...material };
  const branding = { ...live, roomOverrides: overrides };
  if (!isRoomMaterialChange(live, branding, roomId, { dealers: true })) return { problem: 'Inget att publicera.' };
  return { branding };
}

/** Granskningen rör bara det här spelbordet: inga bolagsval, inga andra spelbord, inget dolt. */
export function reviewOnlyRoom(review, roomId) {
  return object(review) && Array.isArray(review.changes) && Array.isArray(review.affectedRooms) && !review.hiddenTableChanges
    && review.changes.every(row => row?.roomId === roomId) && review.affectedRooms.every(id => id === roomId);
}

/** Vad bolaget själv styr vid spelbordet och vad Scoutgaming sköter, i två korta meningar. */
const OWN_WORDS = Object.freeze({ background: 'bakgrund', table: 'bord', dealer: 'dealer', limitPreset: 'nivå', language: 'språk' });
export function tableCardScope(model) {
  const fields = model?.fields ?? {}, own = key => fields[key]?.own === true;
  const material = ['background', 'table'].filter(own).map(key => OWN_WORDS[key]);
  const parts = [model?.pause?.can ? 'öppet eller pausat' : '', material.length ? `${listed(material)} från början` : '',
    ...['dealer', 'limitPreset', 'language'].filter(own).map(key => OWN_WORDS[key])].filter(Boolean);
  const first = parts.length ? listed(parts) : '';
  return {
    own: `${first ? first.charAt(0).toUpperCase() + first.slice(1) + ', och' : 'Bara'} panel och marker under Bolagets standard.`,
    scoutgaming: 'Vilka dealers, bakgrunder, bord och nivåer ni har att välja bland, spelregler och gränser.',
  };
}
