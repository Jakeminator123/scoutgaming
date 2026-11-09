import { addVariant, removeVariant, validateProject, allowedPathDescriptors } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { mediaVariantPolicy } from '../../../../packages/presentation/runtime/media-family-policy.mjs';
import { selectionFor } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { isChatClipPath } from '../../../../packages/presentation/contracts/chat-clip-conditions.mjs';
import { bindClip, clipsForSlot, currentClipId } from './lib/admin-client.mjs';
import { addStudioIdleClip, applyStudioChatClipCondition, applyStudioIdlePolicy, applyStudioVariantPolicy, setStudioBaseWeight, studioChatClipConditions,
  studioPolicyContext } from './lib/clip-policy.mjs';
import { readIdleVideoDuration } from '../../lib/idle-video-duration.mjs';
import { saveErrorText } from './dealer-slot.mjs';

// Varianter i dealerns fack, i rutan till höger på sidan Klipp (dealer-slot-variants.tsx). Två delar som fanns i gamla
// klippkartan och föll bort i Admin steg 3 (5545c0467, Jakob 8 nov 2026: "man kan inte längre välja olika varianter"):
// - Varianter i ett fack (inte vilan): alternativa tagningar som spelet kan välja i stället för standardklippet, var och en
//   med hur den väljs (Slump, Regler, OpenClaw), prioritet, villkor och en fras spelaren kan säga.
// - Flera grundloopar i vilan, med andel och huvudklipp.
// Skrivningen går genom lib/clip-policy.mjs (samma väg som gamla körregelpanelen) och projektets vanliga sparning: varje
// ändring sparas direkt, och spelborden får den med Spara och publicera. Inga egna anrop här utom klippets längd.

/** Hur en variant väljs, i den ordning valen visas. `mode` är scenens Klippval där den räknas (presentation selection.mjs). */
export const VARIANT_WAYS = Object.freeze([
  { id: 'random', label: 'Slump', hint: 'Kan spelas i stället för standardklippet när scenens Klippval står på Slump.' },
  { id: 'rules', label: 'Regler', hint: 'Spelas när villkoren stämmer, när scenens Klippval står på Automatiskt.' },
  { id: 'model', label: 'OpenClaw', hint: 'OpenClaw får välja den utifrån chatten, när scenens Klippval står på OpenClaw.' },
]);
/** En ny variant spelas på Slump (förval): den ändrar inget i Automatiskt eller OpenClaw förrän man väljer det. */
export const NEW_VARIANT_SELECTION = Object.freeze({ rules: false, model: false, random: true });
export const PRIORITY_LIMITS = Object.freeze({ min: -100, max: 100 });

const fail = message => { throw Error(message); };
const words = selection => VARIANT_WAYS.filter(way => selection?.[way.id]).map(way => way.label);
/** Hur varianten väljs, i ord: "Slump · OpenClaw", eller "Bara prov" när inget är valt. */
export const variantWayText = selection => words(selection).join(' · ') || 'Bara prov';

// Spelet väljer variant bara för spelhändelser (giv, vända kort, tal: presentation selection.mjs); skon och Dealer kommer
// in / går ut är klippfack med en standard per riktning, och vilan har grundloopar och körregler.
const VARIANT_SOURCES = new Set(['deal', 'reveal', 'speak']);
function lineScope(project, inventory, dealerId, slot) {
  if (!slot || !VARIANT_SOURCES.has(slot.sourceType) || slot.game === 'roulette') return null;
  try { return studioPolicyContext(project, inventory, dealerId, slot); } catch { return null; }
}

/**
 * Fackets varianter. `kind` är 'line' (projektets klipplinje: varianter kan läggas till och tas bort), 'family' (en
 * registrerad mediefamilj: varianterna är fasta) eller 'none' (vilan, roulette eller ett fack som inte går att läsa).
 * Tagningar ur dealerns filmade givbank (`bank`, slotBank) räknas inte: där väljer spelet själv efter händernas läge.
 * Varje rad: `key` (variantens id, eller klippets id i en familj), `videoId`, `selection`, `priority`, `triggerIds`.
 * @returns {{ kind: 'line' | 'family' | 'none', rows: { key: string, videoId: string, selection: { rules: boolean, model: boolean, random: boolean }, priority: number, triggerIds: string[] }[] }}
 */
export function slotVariants(project, inventory, dealerId, slot, bank) {
  const scope = lineScope(project, inventory, dealerId, slot);
  if (!scope || scope.kind === 'idle') return { kind: 'none', rows: [] };
  const clips = new Map(scope.clips.map(video => [video.id, video])), inBank = id => bank?.shas.has(clips.get(id)?.sha256) === true;
  if (scope.family) {
    return { kind: 'family', rows: scope.clips.filter(video => scope.family.variantIds.includes(video.id) && !inBank(video.id)).map(video => {
      const policy = mediaVariantPolicy(project, scope.family, video.id);
      return { key: video.id, videoId: video.id, selection: { ...policy.selection }, priority: policy.priority, triggerIds: [...policy.triggerIds] };
    }) };
  }
  const standard = currentClipId(project, dealerId, slot, undefined, inventory);
  return { kind: 'line', rows: scope.line.variants.filter(row => row.id !== scope.line.baselineVariantId && row.videoGenerationId && row.videoGenerationId !== standard
    && clips.has(row.videoGenerationId) && !inBank(row.videoGenerationId))
    .map(row => ({ key: row.id, videoId: row.videoGenerationId, selection: { ...selectionFor(row) }, priority: row.priority, triggerIds: [...row.triggerIds] })) };
}

/**
 * Den valda tagningens roll i fackets varianter: 'variant' (med `row`), 'candidate' (kan läggas till som variant),
 * 'standard', 'bank' (filmad givbank) eller 'none' (med `text` som säger varför den inte kan bli variant, eller tom).
 */
export function takeVariantState(project, inventory, dealerId, slot, takeId, bank) {
  const variants = slotVariants(project, inventory, dealerId, slot, bank);
  if (variants.kind === 'none' || !takeId) return { kind: 'none', text: '', variants };
  const video = clipsForSlot(inventory, dealerId, slot).find(row => row.id === takeId);
  if (!video) return { kind: 'none', text: '', variants };
  if (bank?.shas.has(video.sha256)) return { kind: 'bank', text: '', variants };
  const row = variants.rows.find(item => item.videoId === takeId);
  if (row) return { kind: 'variant', row, text: '', variants };
  const standard = currentClipId(project, dealerId, slot, undefined, inventory);
  // Utan standard läser spelet fackets första klipp som standard (currentClipId), så en ny variant blev standarden och
  // nästa Sätt som standard skrev över den.
  if (!standard) return { kind: 'none', text: 'Sätt en standard i facket först.', variants };
  if (standard === takeId) return { kind: 'standard', text: '', variants };
  if (variants.kind === 'family') return { kind: 'none', text: 'Fackets varianter är fasta. Klippet kan inte läggas till här.', variants };
  // bindClip läser filmbanken för varje koppling och stoppar med bankens eget fel (som standardChoice i dealer-slot.mjs).
  if (bank?.error) return { kind: 'none', text: 'Dealerns filmbank kunde inte läsas, så tagningen kan inte läggas till som variant. Läs in sidan igen.', variants };
  return { kind: 'candidate', text: '', variants };
}

/**
 * Projektet med tagningen tillagd som variant i facket: en ny variant i klipplinjen, kopplad till klippet (bindClip med
 * variantens id, som sätter fackets platsvillkor där facket har dem), som väljs på Slump (NEW_VARIANT_SELECTION).
 */
export function withSlotVariant(project, inventory, dealerId, slot, videoId, bank = null) {
  const state = takeVariantState(project, inventory, dealerId, slot, videoId, bank);
  if (state.kind !== 'candidate') fail(state.text || 'Tagningen kan inte läggas till som variant här.');
  const video = clipsForSlot(inventory, dealerId, slot).find(row => row.id === videoId);
  let next;
  try { next = addVariant(project, dealerId, slot.eventId, String(video?.label ?? 'Variant').slice(0, 80)); }
  catch { fail('Facket har redan så många varianter som går. Ta bort en först.'); }
  const variantId = next.lines.find(row => row.dealerId === dealerId && row.eventId === slot.eventId).variants.at(-1).id;
  next = bindClip(next, inventory, dealerId, slot, videoId, { variantId });
  const line = next.lines.find(row => row.dealerId === dealerId && row.eventId === slot.eventId);
  const added = line.variants.findLast(row => row.videoGenerationId === videoId && row.id !== line.baselineVariantId);
  if (!added) fail('Varianten kunde inte kopplas.');
  return applyStudioVariantPolicy(next, inventory, dealerId, slot, added.id, { selection: { ...NEW_VARIANT_SELECTION } });
}

/** Projektet utan varianten (bara klipplinjens egna varianter; klippet finns kvar i facket). */
export function withoutSlotVariant(project, inventory, dealerId, slot, key) {
  const variants = slotVariants(project, inventory, dealerId, slot, null);
  if (variants.kind !== 'line' || !variants.rows.some(row => row.key === key)) fail('Varianten finns inte i facket.');
  let next = project;
  // Frasvillkoren tas bort först, så att inget ensamt villkor blir kvar.
  for (const row of studioChatClipConditions(next, inventory, dealerId, slot, key)) next = applyStudioChatClipCondition(next, inventory, dealerId, slot, key, { triggerId: row.id, remove: true });
  return validateProject(removeVariant(next, dealerId, slot.eventId, key));
}

/** Projektet med variantens val (`selection`, `priority` eller `triggerIds`) ändrat. */
export function withVariantPolicy(project, inventory, dealerId, slot, key, patch) {
  if (patch.priority !== undefined && (!Number.isInteger(patch.priority) || patch.priority < PRIORITY_LIMITS.min || patch.priority > PRIORITY_LIMITS.max)) {
    fail(`Prioriteten är ett heltal från ${PRIORITY_LIMITS.min} till ${PRIORITY_LIMITS.max}.`);
  }
  return applyStudioVariantPolicy(project, inventory, dealerId, slot, key, patch);
}

/**
 * Villkoren en variant kan ha (spelets händelser och läge, inte chattfraserna, som har ett eget fält), med `checked`.
 * Facket egna platsvillkor (studio.slot.*) står med som låsta: de håller varianten i rätt fack.
 */
export function variantConditions(project, row) {
  return (project.triggers ?? []).filter(trigger => !isChatClipPath(trigger.path)).map(trigger => ({ id: trigger.id,
    label: trigger.label || allowedPathDescriptors.find(item => item.path === trigger.path)?.label || trigger.path,
    checked: row.triggerIds.includes(trigger.id), locked: trigger.id.startsWith('studio.slot.') }))
    .filter(item => item.checked || !item.locked);
}

/** Frasen spelaren säger för varianten (källa Spelaren säger), eller tom sträng. Familjens varianter har ingen fras här. */
export function variantPhrase(project, inventory, dealerId, slot, key) {
  try { return studioChatClipConditions(project, inventory, dealerId, slot, key).find(row => row.source === 'player')?.value ?? ''; } catch { return ''; }
}
/** Projektet med variantens fras satt, ändrad eller (tom text) borttagen. */
export function withVariantPhrase(project, inventory, dealerId, slot, key, phrase) {
  const value = String(phrase ?? '').normalize('NFC').trim();
  const current = studioChatClipConditions(project, inventory, dealerId, slot, key).find(row => row.source === 'player');
  if (current ? current.value === value : !value) return project;
  if (!value) return applyStudioChatClipCondition(project, inventory, dealerId, slot, key, { triggerId: current.id, remove: true });
  return applyStudioChatClipCondition(project, inventory, dealerId, slot, key, current ? { triggerId: current.id, source: 'player', value } : { source: 'player', value });
}

// Grundloopar ------------------------------------------------------------------------------------------------------------

/**
 * Vilans grundloopar: klippen som loopar när inget annat spelas, med andel i procent; det första är huvudklippet (det
 * spelbordets lobbybild och standarden utgår från). `available` är false i en vilosekvens, som väljer själv.
 * @returns {{ available: boolean, rows: { videoId: string, weight: number, durationMs: number, main: boolean }[], max: number }}
 */
export function baseLoops(project, inventory, dealerId, slot) {
  if (!slot || slot.eventId !== 'idle.ready') return { available: false, rows: [], max: 4 };
  let scope;
  try { scope = studioPolicyContext(project, inventory, dealerId, slot); } catch { return { available: false, rows: [], max: 4 }; }
  const policy = scope.policy;
  if (!policy || policy.rotation) return { available: false, rows: [], max: 4 };
  return { available: true, rows: policy.base.map((row, index) => ({ videoId: row.videoId, weight: row.weight, durationMs: row.durationMs, main: index === 0 })), max: 4 };
}

/** Om tagningen kan läggas till som grundloop: tom sträng, eller varför inte. */
export function baseLoopBlocker(project, inventory, dealerId, slot, videoId) {
  const loops = baseLoops(project, inventory, dealerId, slot);
  if (!loops.available) return 'Vilan har ingen grundloop att lägga till i här.';
  if (loops.rows.some(row => row.videoId === videoId)) return 'Klippet är redan en grundloop.';
  const policy = studioPolicyContext(project, inventory, dealerId, slot).policy;
  if (policy.variants.some(row => row.videoId === videoId)) return 'Klippet är ett beteendeklipp i vilan (se Körregel) och kan inte samtidigt vara grundloop.';
  if (loops.rows.length >= loops.max) return `Vilan har redan ${loops.max} grundloopar. Ta bort en först.`;
  if (!loops.rows.some(row => row.weight > 1)) return 'Grundlooparna behöver minst en procent var.';
  return '';
}

const policyOf = (project, inventory, dealerId, slot) => {
  const policy = studioPolicyContext(project, inventory, dealerId, slot).policy;
  if (!policy) fail('Sätt en grundloop som standard först.');
  return structuredClone(policy);
};
/** Projektet med en grundloops andel ändrad; de andra tar upp skillnaden (setStudioBaseWeight). */
export function withBaseWeight(project, inventory, dealerId, slot, videoId, weight) {
  return applyStudioIdlePolicy(project, inventory, dealerId, slot, setStudioBaseWeight(policyOf(project, inventory, dealerId, slot), videoId, weight));
}
/** Projektet med grundloopen som huvudklipp (först i listan). */
export function withMainLoop(project, inventory, dealerId, slot, videoId) {
  const policy = policyOf(project, inventory, dealerId, slot), item = policy.base.find(row => row.videoId === videoId);
  if (!item) fail('Klippet är ingen grundloop.');
  return applyStudioIdlePolicy(project, inventory, dealerId, slot, { ...policy, base: [item, ...policy.base.filter(row => row !== item)] });
}
/** Projektet utan grundloopen; dess andel går till huvudklippet (eller nästa, när huvudklippet tas bort). Den sista kan inte tas bort. */
export function withoutBaseLoop(project, inventory, dealerId, slot, videoId) {
  const policy = policyOf(project, inventory, dealerId, slot), item = policy.base.find(row => row.videoId === videoId);
  if (!item) fail('Klippet är ingen grundloop.');
  if (policy.base.length < 2) fail('Vilan behöver minst en grundloop.');
  const base = policy.base.filter(row => row !== item);
  base[0].weight += item.weight;
  return applyStudioIdlePolicy(project, inventory, dealerId, slot, { ...policy, base });
}
/** Lägger till tagningen som grundloop (andel 1 %, som gamla Basloop); klippets längd läses ur filen. Svarar med projektet. */
export async function withBaseLoop({ project, inventory, dealerId, slot, videoId, signal, readDuration = readIdleVideoDuration }) {
  const blocker = baseLoopBlocker(project, inventory, dealerId, slot, videoId);
  if (blocker) fail(blocker);
  const video = clipsForSlot(inventory, dealerId, slot).find(row => row.id === videoId);
  if (!video?.previewUrl) fail('Filen går inte att läsa.');
  const durationMs = await readDuration(video.previewUrl, { signal });
  return addStudioIdleClip(project, inventory, dealerId, slot, videoId, durationMs, true);
}

const NOT_VALID = 'Ändringen går inte ihop med dealerns klipp. Läs in sidan igen och försök på nytt.';
/**
 * Ett fel i ord för rutan. Projektkontrollens fel (StudioValidationError, som bär statusCode 400 fast det aldrig nått
 * servern) och andra tekniska valideringsfel får en vanlig mening; serverns svar går genom saveErrorText;
 * clip-policy.mjs egna fel är redan ord.
 */
export function variantErrorText(cause) {
  const message = cause instanceof Error ? cause.message : '';
  if (cause?.name === 'StudioValidationError' || /^Ogiltigt labbprojekt|^Ogiltig idlepolicy|^variants:/.test(message)) return NOT_VALID;
  if (cause?.statusCode ?? cause?.status) return saveErrorText(cause);
  return message || NOT_VALID;
}
