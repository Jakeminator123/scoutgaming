// Klippens namn på dealerns sida Klipp: samma namn som facket klippet matchar mot (Jakob 8 nov 2026). Vilans klipp heter
// som i klippkartan (Grundloop, Blinkar lugnt, Kliar sig i huvudet), övriga "Tagning N" eller fackets namn (Plats 3).
// Aldrig filnamnet, hashen eller dealerns namn; de står under Tekniska detaljer. En namnfunktion för vilan
// (idleClipNames) används av både klippkartan (dealer-clips.mjs) och tagningslistan (dealer-slot.mjs).
import { clipsForSlot, currentClipId } from '../../client/admin/lib/connected-studio.mjs';
import { slotCaption } from '../../client/admin/lib/studio-layout.mjs';
import { studioPolicyContext } from '../../client/admin/lib/studio-policy.mjs';
import { clipIdleBehaviour } from '../../../../packages/presentation/contracts/clip-naming.mjs';

// Ett beteende som filnamnet antyder (clip-naming.mjs clipIdleBehaviour), i klartext. Bara när beskrivningen saknas.
const BEHAVIOUR_WORDS = Object.freeze({ blink: 'Blinkar', blinkning: 'Blinkar', klia: 'Kliar sig', blick: 'Tittar åt sidan', glance: 'Tittar åt sidan',
  nick: 'Nickar', smile: 'Ler', leende: 'Ler', axlar: 'Rör axlarna', huvud: 'Rör huvudet', fingrar: 'Rör fingrarna', yawn: 'Gäspar', gasp: 'Gäspar',
  gaspning: 'Gäspar', hand: 'Rör handen', vink: 'Vinkar', ogon: 'Rör ögonen', lutfram: 'Lutar sig fram', lutbak: 'Lutar sig bakåt', vridhoger: 'Vrider sig åt höger',
  vridvanster: 'Vrider sig åt vänster', djupandetag: 'Andas djupt', rakrygg: 'Rätar på ryggen', harsvep: 'Stryker håret', vikt: 'Flyttar vikten' });

/** Tagningsnumret i ett klippnamn ("goodluck_3", "box1-2"), eller null. */
export const takeNumber = value => { const match = typeof value === 'string' ? value.match(/(?:^|[_\-\s])(\d{1,3})(?:\.[a-z0-9]{2,4})?$/i) : null; return match ? Number(match[1]) : null; };
const clipTake = video => takeNumber(video?.classification?.label) ?? takeNumber(video?.label);

/** Beteendeklippets beskrivning är skriven som "Vad dealern gör: när det passar". Namnet är det före kolonet. */
export const describeVariant = variant => { const [what, ...rest] = String(variant?.description ?? '').split(':'); return { what: what.trim(), detail: rest.join(':').trim() }; };

// Ett namn någon har skrivit själv (clipLabels) används när det inte är ett filnamn: filändelse, ord_med_understreck,
// en hash (minst åtta hextecken med både siffra och bokstav) eller dealerns namn som eget ord.
const FILE_ENDING = /\.(?:mp4|webm|mov|m4v|mkv|png|jpe?g|webp|gif|wav|mp3|m4a|aac|json)$/i;
const SNAKE = /[\p{L}\d]_[\p{L}\d]/u;
const HASH = /(?:^|[^0-9a-f])(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}(?:$|[^0-9a-f])/i;
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function technicalName(text, dealerLabel = '') {
  if (FILE_ENDING.test(text) || SNAKE.test(text) || HASH.test(text)) return true;
  return Boolean(dealerLabel) && new RegExp(`(?:^|[^\\p{L}])${escape(dealerLabel)}(?:$|[^\\p{L}])`, 'iu').test(text);
}
const ownName = (project, id, dealerLabel) => { const own = project.clipLabels?.[id]; return typeof own === 'string' && own.trim() && !technicalName(own.trim(), dealerLabel) ? own.trim() : ''; };

function behaviourWord(video, dealerLabel) {
  for (const name of [video?.classification?.label, video?.label]) {
    const word = name ? BEHAVIOUR_WORDS[clipIdleBehaviour(name, { ignore: dealerLabel ? [dealerLabel] : [] })] : undefined;
    if (word) return word;
  }
  return '';
}

/**
 * Lika namn (på samma språk) får ett nummer: tagningsnumret när varje klipp har ett eget, annars ordningen efter
 * tagningsnummer och id. Numret hänger alltså på klippet, inte på var det står i listan.
 * @param {{ id: string, name: string, take: number | null, language?: string }[]} rows
 */
function numbered(rows) {
  const groups = new Map(), names = new Map();
  for (const row of rows) { const key = `${row.name}|${row.language ?? ''}`; groups.set(key, [...(groups.get(key) ?? []), row]); }
  for (const group of groups.values()) {
    if (group.length < 2) { names.set(group[0].id, group[0].name); continue; }
    const takes = group.map(row => row.take);
    if (takes.every(take => Number.isInteger(take)) && new Set(takes).size === takes.length) { for (const row of group) names.set(row.id, `${row.name} · ${row.take}`); continue; }
    [...group].sort((a, b) => (a.take ?? Infinity) - (b.take ?? Infinity) || a.id.localeCompare(b.id)).forEach((row, index) => names.set(row.id, `${row.name} · ${index + 1}`));
  }
  return names;
}

/** Vilans schema för facket, eller null när det inte går att läsa. */
export function idlePolicyOf(project, inventory, dealerId, slot) {
  try { return studioPolicyContext(project, inventory, dealerId, slot).policy; } catch { return null; }
}

/**
 * Namnen på vilans klipp, klipp-id → namn, för både klippkartan och tagningslistan: ett eget skrivet namn, grundloopen
 * (Grundloop, Grundloop 2 …; utan schema det kopplade klippet), beteendeklippen efter sin beskrivning, annars beteendet
 * filnamnet antyder, annars Beteende N eller Viloklipp. Lika namn numreras (numbered). `policy` sparar en läsning.
 */
export function idleClipNames(project, inventory, dealerId, slot, policy = idlePolicyOf(project, inventory, dealerId, slot)) {
  const dealerLabel = project.dealers?.find(row => row.id === dealerId)?.label ?? '';
  const videos = new Map(inventory.videos.map(video => [video.id, video]));
  const raw = new Map(), base = policy?.base ?? [];
  const add = (id, name) => { if (id && !raw.has(id)) raw.set(id, ownName(project, id, dealerLabel) || name); };
  base.forEach((row, index) => add(row.videoId, base.length > 1 ? `Grundloop ${index + 1}` : 'Grundloop'));
  for (const [index, variant] of (policy?.variants ?? []).entries()) add(variant.videoId, describeVariant(variant).what || behaviourWord(videos.get(variant.videoId), dealerLabel) || `Beteende ${index + 1}`);
  if (!policy) { let current = ''; try { current = currentClipId(project, dealerId, slot, undefined, inventory) || ''; } catch { /* inget kopplat klipp */ } add(current, 'Grundloop'); }
  let clips = [];
  try { clips = clipsForSlot(inventory, dealerId, slot); } catch { clips = []; }
  for (const video of clips) add(video.id, behaviourWord(video, dealerLabel) || 'Viloklipp');
  return numbered([...raw].map(([id, name]) => ({ id, name, take: clipTake(videos.get(id)) })));
}

/**
 * Tagningarna med sitt namn (`name`), i samma ordning. Vilan namnges med idleClipNames; övriga fack "Tagning N" när
 * numret är känt, annars fackets namn (Plats 3), och lika namn på samma språk numreras.
 * @template {{ id: string, take: number | null, language: string }} T
 * @param {T[]} rows
 * @returns {(T & { name: string })[]}
 */
export function withTakeNames(project, inventory, dealerId, slot, rows, policy) {
  if (slot?.eventId === 'idle.ready') {
    const names = idleClipNames(project, inventory, dealerId, slot, policy === undefined ? idlePolicyOf(project, inventory, dealerId, slot) : policy);
    return rows.map(row => ({ ...row, name: names.get(row.id) ?? 'Viloklipp' }));
  }
  const dealerLabel = project.dealers?.find(row => row.id === dealerId)?.label ?? '';
  const names = numbered(rows.map(row => ({ id: row.id, take: row.take, language: row.language,
    name: ownName(project, row.id, dealerLabel) || (Number.isInteger(row.take) ? `Tagning ${row.take}` : slotCaption(slot)) })));
  return rows.map(row => ({ ...row, name: names.get(row.id) }));
}
