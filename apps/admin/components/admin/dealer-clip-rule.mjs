import { addStudioIdleClip, applyStudioChatClipCondition, applyStudioIdleEventRule, applyStudioIdleVariantPolicy, CHAT_PHRASE_MAX, clearStudioIdleEventRule,
  IDLE_DESCRIPTION_MAX, IDLE_EVENT_RULES, idleDescription, studioChatClipConditions, studioIdleEventRule, studioPolicyContext } from '../../client/admin/lib/studio-policy.mjs';
import { readIdleVideoDuration } from '../../lib/idle-video-duration.mjs';
import { MAX_IDLE_VARIANTS, validateIdlePolicy } from '../../../../packages/presentation/runtime/idle-policy.mjs';

// Körregeln för ett klipp i vilan, i rutan till höger på dealerns sida Klipp (dealer-clip-rule-card.tsx): hur ett
// beteendeklipp startar medan dealern väntar. Skrivningen går genom studio-policy.mjs (samma väg som den tidigare
// körregelpanelen) och projektets vanliga sparning; spelborden får ändringen med Spara och publicera.

export { CHAT_PHRASE_MAX, IDLE_DESCRIPTION_MAX };

/** Valen, i den ordning de visas. I vilosekvensen visas bara för en dealer vars vila är en sekvens. */
export const CLIP_RULES = Object.freeze([
  { id: 'manual', label: 'Av', hint: 'Spelas bara när du provar klippet. Grundloopen fortsätter.' },
  { id: 'automatic', label: 'Ibland', hint: 'Startar av sig själv medan dealern väntar och går sedan tillbaka till vilan.' },
  { id: 'rules', label: 'Vid spelhändelse', hint: 'Startar efter en händelse i spelet, när kort och tal är klara.' },
  { id: 'openclaw', label: 'OpenClaw', hint: 'OpenClaw väljer klippet i chatten eller vid tur och resultat, utifrån vad klippet visar.' },
  { id: 'rotation', label: 'I vilosekvensen', hint: 'Spelas i dealerns vilosekvens, omväxlande med de andra viloklippen.' },
]);

/** Hur ofta Ibland startar. Ibland är samma schema som importen ger (snabb-import-plan.mjs ADMIN_AUTOMATIC). */
export const CLIP_RATES = Object.freeze([
  { id: 'often', label: 'Ofta', everyMs: 15000 },
  { id: 'sometimes', label: 'Ibland', everyMs: 25000 },
  { id: 'rarely', label: 'Sällan', everyMs: 60000 },
]);

/** "var 25:e sekund" upp till två minuter, sedan hela minuter. */
export const everyText = ms => { const seconds = Math.max(1, Math.round(ms / 1000)); return seconds < 120 ? `var ${seconds}:e sekund` : `var ${Math.round(seconds / 60)}:e minut`; };

/**
 * Schemat för ett av CLIP_RATES: variation en femtedel och minsta paus tre femtedelar av intervallet, och högst så
 * många gånger per minut som intervallet ger (avrundat uppåt). Var 25:e sekund blir 25 ± 5 s, 15 s paus, 3 per minut.
 */
export function clipSchedule(rateId) {
  const rate = CLIP_RATES.find(row => row.id === rateId);
  if (!rate) throw Error('Välj hur ofta klippet ska spelas.');
  const every = rate.everyMs;
  return { averageEveryMs: every, jitterMs: every / 5, cooldownMs: every * 3 / 5, maxPerMinute: Math.min(12, Math.ceil(60000 / every)) };
}
const rateOf = automatic => CLIP_RATES.find(row => row.everyMs === automatic?.averageEveryMs)?.id ?? '';

// Spelhändelserna är de sparade händelsevillkoren i studio-policy.mjs (IDLE_EVENT_RULES), med korta ord.
// Stor och liten vinst (idle-advice.mjs) skiljs bara åt i OpenClaws val och är här samma Vinst.
const EVENT_WORDS = Object.freeze({ turn: 'Spelarens tur', settle: 'Varje resultat', blackjack: 'Blackjack', 'dealer-bust': 'Dealern över 21',
  win: 'Vinst', push: 'Oavgjort', lose: 'Förlust' });
export const CLIP_EVENTS = Object.freeze(IDLE_EVENT_RULES.map(rule => Object.freeze({ id: rule.id, label: EVENT_WORDS[rule.id] ?? rule.label })));
/** Händelsen som ett ord, eller tom sträng för egna villkor. */
export const clipEventWord = eventId => CLIP_EVENTS.find(row => row.id === eventId)?.label ?? '';

const fail = message => { throw Error(message); };

/**
 * Körregeln för klippet `videoId` i vilofacket. `kind` är 'variant' (ett beteendeklipp), 'outside' (ett klipp i facket
 * som inte är med i vilan än), 'base' (grundloopen) eller 'none' (ingen körregel här; `text` säger varför).
 * Varje val bär `blocked`: varför det inte går, eller tom sträng.
 */
export function clipRuleState(project, inventory, dealerId, slot, videoId) {
  if (!slot || slot.eventId !== 'idle.ready' || !videoId) return { kind: 'none', text: '' };
  let scope;
  try { scope = studioPolicyContext(project, inventory, dealerId, slot); } catch { return { kind: 'none', text: 'Vilans körregler kunde inte läsas. Läs in sidan igen.' }; }
  const policy = scope.policy;
  if (!policy) return { kind: 'none', text: 'Sätt en grundloop som standard först. Sedan kan klippen i vilan få en körregel.' };
  if (policy.base.some(row => row.videoId === videoId)) return { kind: 'base', text: 'Grundloopen spelas hela tiden medan dealern väntar.' };
  if (!scope.clips.some(row => row.id === videoId)) return { kind: 'none', text: 'Klippet går inte att använda i vilan.' };
  const variant = policy.variants.find(row => row.videoId === videoId) ?? null;
  const sequence = Boolean(policy.rotation), place = policy.rotation?.clips.find(row => row.videoId === videoId);
  const atRest = place?.from === 'rest' && place?.to === 'rest';
  const blocked = id => {
    if (!variant && sequence) return 'Klippet är inte med i vilosekvensen.';
    if (!variant && policy.variants.length >= MAX_IDLE_VARIANTS) return `Vilan har redan ${MAX_IDLE_VARIANTS} beteendeklipp. Ta bort ett först.`;
    if (sequence && (id === 'manual' || id === 'automatic')) return 'Går inte i vilosekvensen, som själv väljer när klippet spelas.';
    if (sequence && (id === 'rules' || id === 'openclaw') && !atRest) return 'Går bara för ett klipp som börjar och slutar i vila.';
    return '';
  };
  const choices = CLIP_RULES.filter(rule => rule.id !== 'rotation' || sequence).map(rule => ({ ...rule, blocked: blocked(rule.id) }));
  let phrase = '', phraseBlocked = '';
  if (variant) {
    try { phrase = studioChatClipConditions(project, inventory, dealerId, slot, videoId).find(row => row.source === 'player')?.value ?? ''; }
    catch (cause) { phraseBlocked = cause instanceof Error ? cause.message : 'Frasen kan inte ändras här.'; }
  }
  return { kind: variant ? 'variant' : 'outside', use: variant?.use ?? '', rate: rateOf(variant?.automatic), everyMs: variant?.automatic?.averageEveryMs ?? 0,
    event: variant ? studioIdleEventRule(project, dealerId, videoId) : '', description: variant?.description ?? '', phrase, phraseBlocked, sequence, choices,
    text: variant ? '' : sequence ? 'Klippet är inte med i dealerns vilosekvens och kan inte få en körregel här.' : 'Klippet är inte med i vilan än. Välj hur det ska spelas.' };
}

// Spelaren säger: ett frasvillkor på klippets bindning. Tom text tar bort det; övriga frasvillkor lämnas orörda.
function withPhrase(project, inventory, dealerId, slot, videoId, phrase) {
  const value = String(phrase ?? '').normalize('NFC').trim();
  const current = studioChatClipConditions(project, inventory, dealerId, slot, videoId).find(row => row.source === 'player');
  if (current ? current.value === value : !value) return project;
  if (!value) return applyStudioChatClipCondition(project, inventory, dealerId, slot, videoId, { triggerId: current.id, remove: true });
  return applyStudioChatClipCondition(project, inventory, dealerId, slot, videoId, current ? { triggerId: current.id, source: 'player', value } : { source: 'player', value });
}

/** Ett fel från vilans kontroll i ord; studio-policy.mjs egna fel är redan ord. */
export function clipRuleErrorText(cause) {
  const message = cause instanceof Error ? cause.message : '';
  if (!message || /^Ogiltig (?:idlepolicy|vilosekvens)/.test(message)) return 'Valet går inte ihop med dealerns vila. Läs in sidan igen och försök på nytt.';
  return message;
}

/**
 * Projektet med klippets nya körregel, kontrollerat med validateIdlePolicy. `change.use` är ett av CLIP_RULES;
 * `rate` (Ibland), `event` (Vid spelhändelse), `description` och `phrase` (OpenClaw) hör till sina val.
 * Ett klipp som inte är med i vilan läggs till som beteendeklipp och behöver då sin uppmätta längd (`durationMs`).
 */
export function clipRuleChange(project, inventory, dealerId, slot, videoId, change, { durationMs } = {}) {
  return changeFrom(clipRuleState(project, inventory, dealerId, slot, videoId), project, inventory, dealerId, slot, videoId, change, durationMs);
}

function changeFrom(state, project, inventory, dealerId, slot, videoId, change, durationMs) {
  if (state.kind !== 'variant' && state.kind !== 'outside') fail(state.text || 'Välj ett klipp i vilan.');
  const choice = state.choices.find(row => row.id === change?.use);
  if (!choice) fail('Välj hur klippet ska spelas.');
  if (choice.blocked) fail(`${choice.label}: ${choice.blocked}`);
  let next = project;
  try {
    if (state.kind === 'outside') {
      if (!Number.isInteger(durationMs)) fail('Klippets längd behöver läsas först.');
      next = addStudioIdleClip(next, inventory, dealerId, slot, videoId, durationMs, false);
    }
    const edit = patch => applyStudioIdleVariantPolicy(next, inventory, dealerId, slot, videoId, patch);
    // Alla val utom Vid spelhändelse tar bort klippets händelsevillkor, så att ingen regelväljare spelar det vid en
    // händelse. Frasvillkoren (Spelaren säger) står kvar.
    const leaveEvents = () => { next = clearStudioIdleEventRule(next, inventory, dealerId, slot, videoId); };
    if (change.use === 'manual' || change.use === 'rotation') { next = edit({ use: change.use, automatic: null }); leaveEvents(); }
    else if (change.use === 'automatic') {
      const current = next.dealerIdlePolicies.find(row => row.dealerId === dealerId).policy.variants.find(row => row.videoId === videoId).automatic;
      next = edit({ use: 'automatic', automatic: change.rate ? clipSchedule(change.rate) : current ?? clipSchedule('sometimes') });
      leaveEvents();
    } else if (change.use === 'rules') {
      if (change.event && !CLIP_EVENTS.some(row => row.id === change.event)) fail('Välj en spelhändelse.');
      // Utan vald händelse behåller klippet sin sparade händelse, annars blir det Spelarens tur. Ett frasvillkor är
      // ingen spelhändelse: klippet får alltid ett händelsevillkor. Spelaren säger tas bort, eftersom spelets
      // regelväljare bara tar klipp vars villkor alla är spelhändelser och frasen bara gäller OpenClaw.
      const event = change.event || studioIdleEventRule(next, dealerId, videoId) || 'turn';
      next = applyStudioIdleEventRule(withPhrase(next, inventory, dealerId, slot, videoId, ''), inventory, dealerId, slot, videoId, event);
    } else if (change.use === 'openclaw') {
      const description = idleDescription(change.description ?? state.description).trim();
      if (!description) fail('Skriv vad klippet visar. Utan den texten väljer OpenClaw inte klippet.');
      next = edit({ use: 'openclaw', automatic: null, description });
      leaveEvents();
      if (change.phrase !== undefined) next = withPhrase(next, inventory, dealerId, slot, videoId, change.phrase);
    }
    validateIdlePolicy(structuredClone(next.dealerIdlePolicies.find(row => row.dealerId === dealerId).policy));
  } catch (cause) { throw Error(clipRuleErrorText(cause)); }
  return next;
}

/**
 * Sparar körregeln direkt, samma sparning som Sätt som standard (projektets PUT genom client.save). Ett klipp som
 * inte är med i vilan får sin längd läst ur filen först. Svarar med det sparade projektet.
 */
export async function saveClipRule({ client, project, inventory, dealerId, slot, videoId, change, signal, readDuration = readIdleVideoDuration }) {
  const state = clipRuleState(project, inventory, dealerId, slot, videoId);
  let durationMs;
  if (state.kind === 'outside') {
    const video = inventory.videos.find(row => row.id === videoId);
    if (!video?.previewUrl) throw Error('Filen går inte att läsa.');
    durationMs = await readDuration(video.previewUrl, { signal });
  }
  const next = changeFrom(state, project, inventory, dealerId, slot, videoId, change, durationMs);
  return next === project ? project : client.save(next, signal);
}

/**
 * Rutans sparning: håller sidan upptagen med `hold()` (som svarar med sin frigörare) tills sparningen är klar och
 * lämnar det sparade projektet till `onProject`. Den avbryts inte när rutan stängs eller tagningen byts: servern har
 * redan fått ändringen, och projektet med den nya revisionen ska nå sidan, annars nekas nästa sparning (409).
 * Svarar med valet som ska stå kvar i rutan: inget efter en lyckad sparning; efter ett fel OpenClaw, så att texten och
 * frasen står kvar, och annars det sparade valet. `error` är felet, eller null.
 */
export async function runClipRuleSave({ hold, onProject, change, ...input }) {
  const release = hold();
  try { onProject(await saveClipRule({ ...input, change })); return { pick: '', error: null }; }
  catch (cause) { return { pick: change?.use === 'openclaw' ? 'openclaw' : '', error: cause }; }
  finally { release(); }
}
