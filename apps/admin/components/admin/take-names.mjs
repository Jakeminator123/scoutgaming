// Klippens namn på dealerns sida Klipp: samma namn som facket klippet matchar mot (Jakob 8 nov 2026). Vilans klipp heter
// som i klippkartan (Grundloop, Blinkar lugnt, Kliar sig i huvudet), övriga "Tagning N" eller fackets namn (Plats 3).
// Aldrig filnamnet, hashen eller dealerns namn; de står under Tekniska detaljer. Används av dealer-clips.mjs (rutans rubrik)
// och dealer-slot.mjs (tagningslistan).
import { slotCaption } from '../../client/admin/lib/studio-layout.mjs';
import { studioPolicyContext } from '../../client/admin/lib/studio-policy.mjs';
import { clipIdleBehaviour } from '../../../../packages/presentation/contracts/clip-naming.mjs';

// Ett beteende som filnamnet antyder (clip-naming.mjs clipIdleBehaviour), i klartext. Bara när beskrivningen saknas.
const BEHAVIOUR_WORDS = Object.freeze({ blink: 'Blinkar', blinkning: 'Blinkar', klia: 'Kliar sig', blick: 'Tittar åt sidan', glance: 'Tittar åt sidan',
  nick: 'Nickar', smile: 'Ler', leende: 'Ler', axlar: 'Rör axlarna', huvud: 'Rör huvudet', fingrar: 'Rör fingrarna', yawn: 'Gäspar', gasp: 'Gäspar',
  gaspning: 'Gäspar', hand: 'Rör handen', vink: 'Vinkar', ogon: 'Rör ögonen', lutfram: 'Lutar sig fram', lutbak: 'Lutar sig bakåt', vridhoger: 'Vrider sig åt höger',
  vridvanster: 'Vrider sig åt vänster', djupandetag: 'Andas djupt', rakrygg: 'Rätar på ryggen', harsvep: 'Stryker håret', vikt: 'Flyttar vikten' });
const dealerLabelOf = (project, dealerId) => project.dealers?.find(row => row.id === dealerId)?.label ?? '';
// Ett namn någon har skrivit själv (clipLabels) används bara när det inte ser ut som ett filnamn eller nämner dealern.
const technical = (text, dealerLabel) => /[_/\\]|\.[a-z0-9]{2,4}$|\b[0-9a-f]{7,}\b/i.test(text) || Boolean(dealerLabel) && text.toLowerCase().includes(dealerLabel.toLowerCase());

/** Beteendet som klippets filnamn antyder, i klartext, eller tom sträng. Dealerns eget namn räknas inte. */
function behaviourWord(video, dealerLabel) {
  for (const name of [video?.classification?.label, video?.label]) {
    const word = name ? BEHAVIOUR_WORDS[clipIdleBehaviour(name, { ignore: dealerLabel ? [dealerLabel] : [] })] : undefined;
    if (word) return word;
  }
  return '';
}

/** Ett beteendeklipps namn: beskrivningen före kolonet, annars beteendet filnamnet antyder, annars Beteende N (index från 0). */
export function idleVariantName(project, inventory, dealerId, variant, index) {
  const what = String(variant?.description ?? '').split(':')[0].trim();
  return what || behaviourWord(inventory.videos.find(row => row.id === variant?.videoId), dealerLabelOf(project, dealerId)) || `Beteende ${index + 1}`;
}

/** Vilans namn per klipp-id ur schemat (Grundloop, Grundloop 2 …, beteendeklippen) och namnet för ett klipp utanför schemat. */
function idleNames(project, inventory, dealerId, slot) {
  let policy = null;
  try { policy = studioPolicyContext(project, inventory, dealerId, slot).policy; } catch { /* utan läsbart schema finns inga namn ur schemat */ }
  const names = new Map(), base = policy?.base ?? [];
  base.forEach((row, index) => { if (!names.has(row.videoId)) names.set(row.videoId, base.length > 1 ? `Grundloop ${index + 1}` : 'Grundloop'); });
  for (const [index, variant] of (policy?.variants ?? []).entries()) if (!names.has(variant.videoId)) names.set(variant.videoId, idleVariantName(project, inventory, dealerId, variant, index));
  const dealerLabel = dealerLabelOf(project, dealerId);
  return id => names.get(id) ?? (behaviourWord(inventory.videos.find(row => row.id === id), dealerLabel) || 'Viloklipp');
}

/**
 * Tagningarna med sitt namn (`name`) i listans ordning. Två lika namn på samma språk får ett löpnummer räknat nedifrån
 * (listan står med det nyaste först), så att den äldsta är 1: Blinkar lugnt · 2, Blinkar lugnt · 1.
 * @template {{ id: string, take: number | null, language: string }} T
 * @param {T[]} rows
 * @returns {(T & { name: string })[]}
 */
export function withTakeNames(project, inventory, dealerId, slot, rows) {
  const dealerLabel = dealerLabelOf(project, dealerId);
  const idle = slot?.eventId === 'idle.ready' ? idleNames(project, inventory, dealerId, slot) : null;
  const named = rows.map(row => {
    const own = project.clipLabels?.[row.id];
    if (typeof own === 'string' && own.trim() && !technical(own, dealerLabel)) return own.trim();
    if (idle) return idle(row.id);
    return row.take === null || row.take === undefined ? slotCaption(slot) : `Tagning ${row.take}`;
  });
  const keyOf = index => `${named[index]}|${rows[index].language}`, count = new Map(), seen = new Map();
  named.forEach((_name, index) => count.set(keyOf(index), (count.get(keyOf(index)) ?? 0) + 1));
  return rows.map((row, index) => {
    const key = keyOf(index), total = count.get(key);
    if (total < 2) return { ...row, name: named[index] };
    const number = total - (seen.get(key) ?? 0); seen.set(key, (seen.get(key) ?? 0) + 1);
    return { ...row, name: `${named[index]} · ${number}` };
  });
}
