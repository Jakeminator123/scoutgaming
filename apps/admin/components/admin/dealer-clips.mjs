import { clipSlots, clipsForSlot, currentClipId } from '../../client/admin/lib/connected-studio.mjs';
import { groupSlots, slotCaption, slotExplanation } from '../../client/admin/lib/studio-layout.mjs';
import { studioIdleEventRule, studioPolicyContext } from '../../client/admin/lib/studio-policy.mjs';
import { clipEventWord } from './dealer-clip-rule.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../../packages/presentation/contracts/native-room-game-budget.mjs';

// Dealerns klipp som spelets gång: stegen i den ordning de spelas, varje steg med sina klipp, och en mening om
// när varje klipp används. Varje rad bär sitt fack (`slotId`), så att facket kan öppnas till höger
// (dealer-slot.mjs). `part` säger vad raden är: facket självt, vilans grundloop eller ett av vilans beteendeklipp.
// Facken, kopplingarna och vilans schema kommer ur connected-studio.mjs, studio-layout.mjs och studio-policy.mjs.

// Stegen i den ordning en runda går. `loop` säger att rundan går tillbaka till vilan efter steget.
const STEPS = Object.freeze({
  wait: { title: 'Vila', text: 'Dealern väntar mellan händelserna.' },
  ready: { title: 'Redo', text: 'Handen går till skon före första kortet och tillbaka efter sista.' },
  players: { title: 'Dela till spelare', text: 'Ett klipp per plats vid bordet.' },
  dealer: { title: 'Dealerns kort', text: 'Öppet kort, dolt kort och vändningen.', loop: true },
  speech: { title: 'Tal', text: 'Repliker som sägs under rundan.', side: true },
  stage: { title: 'In och ut', text: 'Dealern kommer in före spelet och går ut efter.', side: true },
});

const firstSentence = text => { const end = String(text).indexOf('. '); return end < 0 ? String(text) : String(text).slice(0, end + 1); };
/** "var 45:e sekund" upp till två minuter, sedan hela minuter. */
const every = ms => { const seconds = Math.max(1, Math.round(ms / 1000)); return seconds < 120 ? `var ${seconds}:e sekund` : `var ${Math.round(seconds / 60)}:e minut`; };
// Beteendeklippets beskrivning är skriven som "Vad dealern gör: när det passar". Namnet är det före kolonet.
const describe = variant => { const [what, ...rest] = String(variant.description ?? '').split(':'); return { what: what.trim(), detail: rest.join(':').trim() }; };
const playable = video => video ? { id: video.id, name: video.label, url: video.previewUrl, image: /^image\//.test(video.contentType ?? '') } : null;

/** När ett beteendeklipp i vilan används, med körregelns ord (dealer-clip-rule.mjs). `eventId` är klippets spelhändelse. */
function variantWhen(variant, eventId = '') {
  if (variant.use === 'automatic' && variant.automatic) return `Ibland · ${every(variant.automatic.averageEveryMs)}`;
  if (variant.use === 'openclaw') return variant.description?.trim() ? `OpenClaw · ”${variant.description.trim()}”` : 'OpenClaw · saknar Vad klippet visar';
  if (variant.use === 'rotation') return 'I vilosekvensen';
  if (variant.use === 'manual') return 'Av · spelas bara vid prov';
  if (variant.use === 'rules') return `Vid spelhändelse · ${clipEventWord(eventId).toLowerCase() || 'egna villkor'}`;
  return 'Spelas när klippets villkor stämmer.';
}

/** Vilans klipp: grundloopen först, sedan beteendeklippen i schemats ordning. Utan schema: det kopplade klippet. */
function idleClips(project, inventory, dealerId, slot) {
  const video = id => inventory.videos.find(row => row.id === id && row.available !== false);
  let policy = null;
  try { policy = studioPolicyContext(project, inventory, dealerId, slot).policy; } catch { /* utan läsbart schema visas bara det kopplade klippet */ }
  const base = policy?.base.length ? policy.base.map(row => row.videoId) : [currentClipId(project, dealerId, slot, undefined, inventory)].filter(Boolean);
  const rows = base.map((id, index) => ({ key: `${slot.id}#bas-${index}`, slotId: slot.id, part: index ? 'variant' : 'base', label: base.length > 1 ? `Grundloop ${index + 1}` : 'Grundloop', when: 'Spelas hela tiden medan dealern väntar.', clip: playable(video(id)), required: index === 0 }));
  if (!rows.length) rows.push({ key: `${slot.id}#bas-0`, slotId: slot.id, part: 'base', label: 'Grundloop', when: 'Spelas hela tiden medan dealern väntar.', clip: null, required: true });
  for (const [index, variant] of (policy?.variants ?? []).entries()) {
    const clip = playable(video(variant.videoId));
    rows.push({ key: `${slot.id}#variation-${index}`, slotId: slot.id, part: 'variant', label: describe(variant).what || clip?.name || `Beteende ${index + 1}`, when: variantWhen(variant, variant.use === 'rules' ? studioIdleEventRule(project, dealerId, variant.videoId) : ''), clip, required: false });
  }
  return rows;
}

function slotClips(project, inventory, dealerId, slot) {
  if (slot.eventId === 'idle.ready') return idleClips(project, inventory, dealerId, slot);
  const id = currentClipId(project, dealerId, slot, undefined, inventory);
  const video = id ? clipsForSlot(inventory, dealerId, slot).find(row => row.id === id) ?? inventory.videos.find(row => row.id === id && row.available !== false) : null;
  const required = /^(?:deal|reveal)\./.test(slot.eventId) || slot.sourceType === 'speak' && NATIVE_ROOM_SPEECH_SLOTS.includes(slot.situation);
  return [{ key: slot.id, slotId: slot.id, part: 'slot', label: slotCaption(slot), when: firstSentence(slotExplanation(slot)), clip: playable(video), required }];
}

/**
 * Dealerns klipp som steg i spelets ordning.
 * @returns {{ id: string, title: string, text: string, color: string, loop: boolean, side: boolean, clips: { key: string, slotId: string, part: 'slot' | 'base' | 'variant', label: string, when: string, clip: { id: string, name: string, url: string, image: boolean } | null, required: boolean }[], bound: number, missing: number }[]}
 */
export function dealerClipFlow(project, inventory, dealerId) {
  const slots = clipSlots(project, inventory, dealerId, 'blackjack').filter(slot => !slot.planned && !slot.intakeOnly && !slot.localOnly);
  return groupSlots(slots).map(group => {
    const words = STEPS[group.id] ?? { title: group.title, text: group.subtitle };
    const clips = group.slots.flatMap(slot => slotClips(project, inventory, dealerId, slot));
    return { id: group.id, title: words.title, text: words.text, color: group.color, loop: words.loop === true, side: words.side === true, clips,
      bound: clips.filter(row => row.clip).length, missing: clips.filter(row => !row.clip && row.required).length };
  });
}

/** Stegets läge som ett märke: något som krävs saknas, allt som krävs finns, eller steget är frivilligt och tomt. */
export function stepStatus(step) {
  if (step.missing) return { tone: 'warn', label: `${step.missing} saknas` };
  return step.bound ? { tone: 'ok', label: 'Klart' } : { tone: '', label: 'Frivilligt' };
}

/**
 * Alla klipp i ett svep, i den ordning de spelas: in, vila, redo, giv, dealerns kort, tal, ut. Ett klipp som
 * saknas står med i listan, så att luckan syns.
 */
export function dealerReel(flow) {
  const row = (step, clip) => ({ ...clip, stepId: step.id, step: step.title, color: step.color });
  const of = id => flow.find(step => step.id === id);
  const stage = of('stage'), entering = stage?.clips.filter(clip => /enter/.test(clip.key)) ?? [], leaving = stage?.clips.filter(clip => !/enter/.test(clip.key)) ?? [];
  return [...entering.map(clip => row(stage, clip)), ...flow.filter(step => step.id !== 'stage').flatMap(step => step.clips.map(clip => row(step, clip))), ...leaving.map(clip => row(stage, clip))];
}

/** Det Spela alla visar: klippen som finns, och luckorna som krävs för spel. En frivillig lucka hoppas över. */
export const reelToPlay = reel => reel.filter(row => row.clip || row.required);

/** Nästa klipp efter `index`, eller -1 när svepet är slut. */
export const nextInReel = (reel, index) => index + 1 < reel.length ? index + 1 : -1;
