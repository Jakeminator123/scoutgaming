// Klippkartans blackjackfack för biblioteket i apps/studio (README §5). Webbläsarsäker: inga fs-anrop.
//
// Facken läses ur produktens kontrakt, inte ur en egen lista:
//   packages/presentation/contracts/policies/studio-contract.json (events: id + situations)
// och byggs som produkten gör (apps/admin/lib/dealers/dealer-media-library.mjs, slotsForEvents):
// fack-id = `${eventId}/${situation}`, idle.ready får tom situation, turn.* och settle.* är inga
// mediafack. Klippnamn tolkas med produktens parseClipFilename (ren modul, importeras direkt).
import contract from '../../../../packages/presentation/contracts/policies/studio-contract.json' with { type: 'json' };
import { parseClipFilename, clipPosesForVariant, clipVariantForPoses, CLIP_POSE_VARIANTS }
  from '../../../../packages/presentation/contracts/clip-naming.mjs';
import { SPEECH_LINES } from '../../../../packages/presentation/contracts/speech-lines.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../../packages/presentation/contracts/native-room-game-budget.mjs';

/** Allt i klippkartan räknas i hela bildrutor med 24 fps (dealerplanet, README §6). */
export const CLIPMAP_FPS = 24;
export const POSES = Object.freeze(['VILA', 'REDO']);
export { CLIP_POSE_VARIANTS };

/** Fackets art. speech = talfack (talklipp med ljud eller tyst gest), scene = helscen 1920×1080, opak. */
export const SLOT_KINDS = Object.freeze(['idle', 'shoe', 'deal', 'reveal', 'speech', 'scene']);

// Svenska visningsnamn. Speglar apps/admin/lib/clip-label.mjs (clipLabel, labelFromFamily och
// SITUATIONS) så att studion och Admin visar samma ord; provet clipmap-slots jämför dem.
const SPEECH_LABELS = Object.freeze({
  goodluck: 'Lycka till', insurance: 'Försäkring', double: 'Dubbling', placebets: 'Lägg insatser',
  dealerblackjack: 'Dealerns blackjack', blackjack: 'Blackjack', dealerbust: 'Dealern över 21', win: 'Vinst',
  push: 'Lika', lose: 'Förlust', greeting: 'Välkomsthälsning', peek: 'Titt', bust: 'Över 21', sidebet: 'Sidospel',
  chatter1: 'Prat 1', chatter2: 'Prat 2', farewell: 'Avsked', nofunds: 'Smet slut',
});
const SCENE_LABELS = Object.freeze({ enter: 'Dealer kommer in', exit: 'Dealer går ut' });
// Klippkartans ordning (README §5): vila, skon, givar plats 1–7, dealerns kort, vändning, tal, helscen.
const KIND_ORDER = Object.freeze({ idle: 0, shoe: 1, deal: 2, reveal: 3, speech: 4, scene: 5 });

function kindOf(eventId, sourceType) {
  if (eventId === 'idle.ready') return 'idle';
  if (eventId === 'transition.shoe') return 'shoe';
  if (eventId === 'transition.scene') return 'scene';
  if (sourceType === 'speak') return 'speech';
  return sourceType === 'reveal' ? 'reveal' : 'deal';
}

/**
 * Fackets naturliga poskedja i det filmade materialet (clip-naming.mjs, posesFor): givar och
 * dealerns öppna kort REDO → REDO, dolt kort REDO → VILA, vändning, vila och tal VILA → VILA,
 * till skon VILA → REDO, från skon REDO → VILA. Helscen har ingen poskedja (null).
 */
function basePoses(kind, id) {
  if (kind === 'scene') return null;
  if (kind === 'idle' || kind === 'speech' || kind === 'reveal') return { start: 'VILA', end: 'VILA' };
  if (id === 'transition.shoe/to-shoe') return { start: 'VILA', end: 'REDO' };
  if (id === 'transition.shoe/from-shoe') return { start: 'REDO', end: 'VILA' };
  return id === 'deal.dealer/dealer-hole' ? { start: 'REDO', end: 'VILA' } : { start: 'REDO', end: 'REDO' };
}

function label(kind, situation) {
  if (kind === 'idle') return 'Grundloop';
  if (kind === 'shoe') return situation === 'to-shoe' ? 'Till skon' : 'Från skon';
  if (kind === 'scene') return SCENE_LABELS[situation] ?? situation;
  if (kind === 'speech') return SPEECH_LABELS[situation] ?? situation;
  if (kind === 'reveal') return 'Vänd dolt kort · Dealer';
  if (situation === 'dealer-up') return 'Ge öppet kort · Dealer';
  if (situation === 'dealer-hole') return 'Ge dolt kort · Dealer';
  const box = /^box([0-6])$/.exec(situation);
  return box ? `Ge kort · Spelarplats ${Number(box[1]) + 1}` : situation;
}

function slotRow(event, situation) {
  const id = `${event.id}/${situation}`, kind = kindOf(event.id, event.sourceType);
  const box = /^box([0-6])$/.exec(situation);
  const variants = kind !== 'deal' ? [] : id === 'deal.dealer/dealer-hole' ? ['base', 'i'] : ['base', 'i', 'v', 'iv'];
  const poses = basePoses(kind, id);
  return Object.freeze({
    id, eventId: event.id, situation, sourceType: event.sourceType, kind, label: label(kind, situation),
    /** Plats 1–7 för spelarplatserna (box0 = plats 1, som i Admin), 'dealer' för dealerns kort, annars null. */
    seat: box ? Number(box[1]) + 1 : kind === 'deal' || kind === 'reveal' ? 'dealer' : null,
    /** Fackets kedja utan suffix (base). Varianterna i, v och iv flyttar en ände till VILA. */
    poses: poses && Object.freeze(poses),
    variants: Object.freeze(variants),
    /** Talfack: talklipp med ljud eller en tyst gest. */
    speech: kind === 'speech',
    /** Helscen (transition.scene/*): opak 1920×1080, döljer bakgrund, stol, bord och kort. */
    fullScene: kind === 'scene',
    /** Talfack som delat bord kräver (native-room-game-budget.mjs, NATIVE_ROOM_SPEECH_SLOTS). */
    requiredSpeech: kind === 'speech' && NATIVE_ROOM_SPEECH_SLOTS.includes(situation),
    speechText: kind === 'speech' ? SPEECH_LINES[situation] ?? null : null,
  });
}

const seatOrder = slot => slot.seat === 'dealer' ? 8 + (slot.situation === 'dealer-hole' ? 1 : 0) : slot.seat ?? 0;

/** Alla blackjackfack, i klippkartans ordning. */
export const SLOTS = Object.freeze(contract.events
  .filter(event => !['turn', 'settle'].includes(event.sourceType))
  .flatMap(event => (event.situations.length ? event.situations : ['']).map(situation => slotRow(event, situation)))
  .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.kind === 'deal' ? seatOrder(a) - seatOrder(b) : 0)));

const BY_ID = new Map(SLOTS.map(slot => [slot.id, slot]));
export const SLOT_IDS = Object.freeze(SLOTS.map(slot => slot.id));
export function slotById(id) { return typeof id === 'string' ? BY_ID.get(id) ?? null : null; }
export function isKnownSlot(id) { return BY_ID.has(id); }
export function isSpeechSlot(id) { return slotById(id)?.kind === 'speech'; }
export function isFullSceneSlot(id) { return slotById(id)?.kind === 'scene'; }
export function slotLabel(id) { return slotById(id)?.label ?? String(id ?? ''); }

/** Fackets id för spelarplats 1–7 (plats 1 = box0). */
export function seatSlot(seat) {
  if (!Number.isInteger(seat) || seat < 1 || seat > 7) return null;
  const box = seat - 1;
  return `deal.player.${box < 2 ? 'left' : box < 5 ? 'centre' : 'right'}/box${box}`;
}

/** Poskedjan för ett fack och en variant (base, i, v, iv). Okänt fack eller variant ger null. */
export function slotPoses(slotId, variant = null) {
  const slot = slotById(slotId);
  if (!slot || !slot.poses) return null;
  if (variant === null || variant === undefined || variant === 'base') return { ...slot.poses };
  if (!slot.variants.includes(variant)) return null;
  return { start: variant === 'i' || variant === 'iv' ? 'VILA' : slot.poses.start, end: variant === 'v' || variant === 'iv' ? 'VILA' : slot.poses.end };
}

/** Klippets poskedja: klippets egna `poses`, annars fackets kedja med klippets variant (base, i, v, iv). */
export function clipPoses(clip) {
  if (clip?.poses && POSES.includes(clip.poses.start) && POSES.includes(clip.poses.end)) return { start: clip.poses.start, end: clip.poses.end };
  return slotPoses(clip?.slot, clip?.variant ?? null);
}

/**
 * Vad ett klipp i sitt fack är: 'tal' (talfack med ljud), 'tyst gest' (talfack utan ljud),
 * 'helscen', 'vila' eller 'handling'. Okänt hasAudio i ett talfack räknas som tal.
 */
export function clipMode(clip) {
  const slot = slotById(clip?.slot);
  if (!slot) return null;
  if (slot.kind === 'speech') return clip.hasAudio === false ? 'tyst gest' : 'tal';
  if (slot.kind === 'scene') return 'helscen';
  if (slot.kind === 'idle') return 'vila';
  return 'handling';
}

/**
 * Filnamn → fack, med produktens parseClipFilename. Bara fack som finns i klippkartan behålls.
 * `slotId` är satt när namnet pekar ut exakt ett fack, annars null. Filnamnet är bara ett
 * förslag; facket i dealerfilen avgör (README §5).
 */
export function slotForFilename(name, { path = '', type = 'video/mp4' } = {}) {
  const parsed = parseClipFilename(name, { path, type });
  const slotIds = parsed.slotIds.filter(id => BY_ID.has(id));
  const slotId = slotIds.length === 1 ? slotIds[0] : null;
  const slot = slotId ? BY_ID.get(slotId) : null;
  const poses = slot ? parsed.poses ?? (slot.poses && { ...slot.poses }) : null;
  return {
    slotId, slotIds, kind: slot?.kind ?? null, poses,
    variant: slot ? slotVariant(slot.id, poses) : null,
    explicitPose: Boolean(slot && parsed.explicitPose),
    language: parsed.language, take: parsed.take,
  };
}

/**
 * Varianten (base, i, v, iv) som ger poserna i facket, räknat från fackets egen kedja. Dolt kort
 * är REDO → VILA redan utan suffix, så där är REDO → VILA 'base' och VILA → VILA 'i'
 * (produktens clipVariantForPoses räknar bara mot REDO → REDO). Fack utan varianter ger null.
 */
export function slotVariant(slotId, poses) {
  const slot = slotById(slotId);
  if (!slot?.variants.length || !poses) return null;
  return slot.variants.find(variant => {
    const row = slotPoses(slot.id, variant);
    return row?.start === poses.start && row?.end === poses.end;
  }) ?? null;
}

/** Produktens variant ur poserna, mot REDO → REDO (clip-naming.mjs). */
export function productVariantForPoses(poses) { return clipVariantForPoses(poses); }

/** Variantens poser enligt produktens tabell (clip-naming.mjs, CLIP_POSE_VARIANTS). */
export function variantPoses(variant) { return clipPosesForVariant(variant); }
