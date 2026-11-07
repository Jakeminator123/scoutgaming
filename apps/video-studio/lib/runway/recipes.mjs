// Runway recipes of the apps/video-studio library, used by the snabblage steps (README §8). Pure module: no Node
// imports, so it stays browser-safe (publicRecipes() needs no server).
//
// A recipe owns: allowed models, ratio, duration and seed rules, a prompt template,
// reference rules (type, tag, count), the V3 kind of its result and a credit
// estimate dated by when the price was checked. buildPlan() returns the exact
// Runway body with every reference still a {"$ref": {...}} placeholder; jobs.mjs
// writes that to request.json and only resolves the placeholders at submit time.
//
// Field names and limits were checked against Runway's OpenAPI spec 2024-11-06 as
// saved by Dealer Factory (docs/runway_openapi_2024-11-06.json, fetched 2026-10-29).
// Anything not backed by that spec, the product code or a measured trial is listed
// in the recipe's `unverified`.
//
// Dealer clips carry a `variant` (base, i, v, iv). Start and end poses come from the clip map
// (lib/clipmap/slots.mjs, which follows clip-naming.mjs posesFor): deals and the open dealer card
// REDO → REDO, the hole card REDO → VILA, the flip VILA → VILA; i starts in VILA, v ends in VILA,
// iv does both. dealerKeyframes() picks the keyframes by pose (VILA = the dealer's `reference`,
// REDO = `redoReference`) and clipFileName() names the result like the clip map (`<dealer>_pos3-iv`).
import { fail } from './errors.mjs';
import { slotById, slotPoses } from '../clipmap/slots.mjs';

export const USD_PER_CREDIT = 0.01;
const IMAGE_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']);
const VIDEO_TYPES = Object.freeze(['video/mp4']);
const AUDIO_TYPES = Object.freeze(['audio/mpeg', 'audio/wav']);
const SEED_MAX = 4294967295;

// Copied from apps/studio/lib/dealers/dealer-forge-catalog.mjs (FORGE_CANVAS, FORGE_CARD,
// DEFAULT_POSITIONS). That module imports the media library and contracts, so it is not
// imported here; the values are the Paow positioner frozen there.
export const DEALER_PLANE = Object.freeze({ width: 1080, height: 1920, fps: 24 });
export const DEFAULT_CARD = Object.freeze({ width: 79, height: 106 });
export const DEFAULT_POSITIONS = Object.freeze({
  1: Object.freeze({ cx: 110, cy: 1025 }), 2: Object.freeze({ cx: 253, cy: 1075 }), 3: Object.freeze({ cx: 396, cy: 1105 }),
  4: Object.freeze({ cx: 540, cy: 1115 }), 5: Object.freeze({ cx: 684, cy: 1105 }), 6: Object.freeze({ cx: 827, cy: 1075 }),
  7: Object.freeze({ cx: 970, cy: 1025 }), dealer: Object.freeze({ cx: 540, cy: 895 }),
});

// --- Prices ------------------------------------------------------------------
// 1 credit = 0.01 USD before tax. Every estimate says when its price was checked.
const PRICES = Object.freeze({
  gen4_image: { checked: '2026-11-04', source: 'dealer-forge-catalog.mjs QUALITIES (5 vid 720p, 8 vid 1080p; 2026-10-12), oförändrat enligt NEXT-AGENT 2026-11-04' },
  gen4_image_turbo: { checked: '2026-11-04', source: 'NEXT-AGENT, Forge-prislistan (#931, Runway läst 2026-11-04): 2 credits per bild' },
  gpt_image_2_5_flare: { checked: '2026-10-29', source: 'Dealer Factory config.py IMAGE_CREDITS_ESTIMATE = 8 (uppmätt 6 med pose, 7 med pose + identitet, quality high)' },
  aleph2: { checked: '2026-10-29', source: 'Dealer Factory config.py VIDEO_CREDITS_PER_SECOND = 28 (0,28 USD/s, Runways modellsida)' },
  gen4_turbo: { checked: '2026-11-04', source: 'dealer-forge-catalog.mjs GEN4_TURBO_RATE = 5/s; ai-motion-loop.mjs, läst 2026-11-04' },
  wan3: { checked: '2026-11-04', source: 'dealer-forge-catalog.mjs wanRate (10/s vid 720p, 20/s vid 1080p; 2026-10-12), oförändrat enligt NEXT-AGENT 2026-11-04' },
  'gen4.5': { checked: '2026-11-04', source: 'ai-motion-loop.mjs AI_MOTION_MODELS: 12/s' },
  'kling3.0_standard': { checked: '2026-11-04', source: 'ai-motion-loop.mjs AI_MOTION_MODELS: 9/s utan ljud' },
  'veo3.1_fast': { checked: '2026-11-04', source: 'ai-motion-loop.mjs AI_MOTION_MODELS: 10/s utan ljud' },
  gwm1_avatars: { checked: '2026-11-04', source: 'NEXT-AGENT, Forge-prislistan: max(2, ceil(s/3)) för avatar_videos med ljud' },
});

function estimate(model, credits, formula, unverified = false) {
  const price = PRICES[model];
  return {
    credits, usd: Math.round(credits * USD_PER_CREDIT * 100) / 100, model, formula,
    checked: price.checked, label: `uppskattning, kontrollerad ${price.checked}`, source: price.source, unverified,
  };
}

// gen4_image is priced per tier. Only these four ratios are tied to a tier in the
// product catalog; the tier of the others follows the 720-px rule and is unverified.
const GEN4_RATIOS = Object.freeze(['1024:1024', '1080:1080', '1168:880', '1360:768', '1440:1080', '1080:1440', '1808:768', '1920:1080', '1080:1920', '2112:912', '1280:720', '720:1280', '720:720', '960:720', '720:960', '1680:720']);
const TIER_PROVEN = new Set(['1280:720', '720:1280', '1920:1080', '1080:1920']);
function gen4ImageEstimate(model, ratio) {
  if (model === 'gen4_image_turbo') return estimate(model, 2, '2 credits per bild', !TIER_PROVEN.has(ratio));
  const [w, h] = ratio.split(':').map(Number);
  const tier = Math.min(w, h) <= 720 ? '720p' : '1080p';
  return estimate(model, tier === '720p' ? 5 : 8, `${tier === '720p' ? 5 : 8} credits per bild (${tier})`, !TIER_PROVEN.has(ratio));
}

// --- Clip map slots ------------------------------------------------------------
// README §5 (blackjack, eventId/situation). Targets and action frames follow
// dealer-forge-catalog.mjs (DEAL_TARGETS, DEAL_FRAMES). Start/end poses and the allowed variants
// are read from the clip map (slots.mjs), never written here, so the hole card is REDO → VILA.
// `lastFrame`: image to video needs a first and a last frame (wan3) for this slot.
export const CLIP_VARIANTS = Object.freeze(['base', 'i', 'v', 'iv']);
const clipSlot = row => {
  const map = slotById(row.id), poses = slotPoses(row.id);
  if (!map || !poses) throw new Error(`Facket ${row.id} saknas i klippkartan`);
  return Object.freeze({ ...row, start: poses.start, end: poses.end, variants: Object.freeze([...map.variants]), lastFrame: row.motion !== 'idle' });
};
export const CLIP_SLOTS = Object.freeze([
  { id: 'idle.ready/', label: 'Vila', motion: 'idle' },
  { id: 'transition.shoe/to-shoe', label: 'Till skon · VILA → REDO', motion: 'to-shoe', frames: 22 },
  { id: 'transition.shoe/from-shoe', label: 'Från skon · REDO → VILA', motion: 'from-shoe', frames: 22 },
  ...['left/box0', 'left/box1', 'centre/box2', 'centre/box3', 'centre/box4', 'right/box5', 'right/box6'].map((tail, index) => (
    { id: `deal.player.${tail}`, label: `Giv · plats ${index + 1}`, motion: 'deal', target: String(index + 1), frames: index === 2 ? 27 : 26 })),
  { id: 'deal.dealer/dealer-up', label: 'Giv · dealerns öppna kort', motion: 'deal', target: 'dealer', frames: 28 },
  { id: 'deal.dealer/dealer-hole', label: 'Giv · dealerns dolda kort', motion: 'deal', target: 'dealer', faceDown: true, frames: 28 },
  { id: 'reveal.dealer/dealer-hole', label: 'Vänd dolt kort', motion: 'reveal', target: 'dealer', frames: 28 },
].map(clipSlot));
const BLOCK_SLOT = Object.freeze({ id: 'block', label: 'Helt block (delas upp i fack efteråt)', motion: 'block', variants: Object.freeze([]), lastFrame: false });

/** The slot's pose chain for a variant (clip map); null for an unknown slot or a variant the slot lacks. */
export function variantPoses(slotId, variant = 'base') {
  if (!CLIP_VARIANTS.includes(variant)) return null;
  const slot = slotById(slotId);
  if (!slot?.poses) return null;
  if (variant !== 'base' && !slot.variants.includes(variant)) return null;
  return slotPoses(slotId, variant);
}

/**
 * Keyframes by pose: VILA = the dealer's `reference`, REDO = `redoReference` (paths in
 * workspace/media). `first` is the start pose, `last` the end pose; `missing` lists the poses whose
 * image the dealer file lacks, so the studio can say so instead of sending the wrong pose. A whole
 * block (or an unknown slot) starts and ends in VILA, as Dealer Factory's aleph2 keyframe does.
 */
export function dealerKeyframes(dealer, slotId, variant = 'base') {
  const poses = variantPoses(slotId, variant) ?? { start: 'VILA', end: 'VILA' };
  const field = { VILA: 'reference', REDO: 'redoReference' };
  const image = pose => {
    const path = dealer?.[field[pose]]?.path;
    return typeof path === 'string' && path ? path : null;
  };
  const first = image(poses.start), last = image(poses.end);
  return { poses, first, last, field, missing: [...new Set([poses.start, poses.end])].filter(pose => !image(pose)) };
}

/** The references a dealer-clip recipe takes from dealerKeyframes(): aleph2 a keyframe at 0 s, image to video first and last. */
export function keyframeReferences(recipeId, keyframes) {
  const one = path => (path ? [path] : []);
  if (recipeId === 'dealer-clip-v2v') return { keyframe: one(keyframes.first) };
  if (recipeId === 'dealer-clip-i2v') return { first: one(keyframes.first), last: one(keyframes.last) };
  return {};
}

/**
 * The clip map's filename for a dealer clip, without extension (clip-naming.mjs clipNamingGuide):
 * <dealer>_idle, _vila_till_redo, _redo_till_vila, _pos1 … _pos7[-i|-v|-iv], _posdealer[-…],
 * _hole[-i], _flip. A take above 1 adds _<take>. Null for slots without a clip name here (block,
 * speech, whole scene) or a variant the slot lacks.
 */
const DEALER_ID = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/; // validate.mjs ID_PATTERN: no _ or . in a dealer id
export function clipFileName(dealerId, slotId, variant = 'base', take = 1) {
  if (typeof dealerId !== 'string' || !DEALER_ID.test(dealerId) || !variantPoses(slotId, variant)) return null;
  const slot = slotById(slotId), suffix = variant === 'base' ? '' : `-${variant}`;
  let stem;
  if (slot.kind === 'idle') stem = 'idle';
  else if (slotId === 'transition.shoe/to-shoe') stem = 'vila_till_redo';
  else if (slotId === 'transition.shoe/from-shoe') stem = 'redo_till_vila';
  else if (slot.kind === 'reveal') stem = 'flip';
  else if (slotId === 'deal.dealer/dealer-hole') stem = `hole${suffix}`;
  else if (slotId === 'deal.dealer/dealer-up') stem = `posdealer${suffix}`;
  else if (Number.isInteger(slot.seat)) stem = `pos${slot.seat}${suffix}`;
  else return null;
  return `${dealerId}_${stem}${Number.isSafeInteger(take) && take > 1 ? `_${take}` : ''}`;
}

// Dealer Factory speech.py SWEDISH_LINES (verbatim from the repo's studio-speech.mjs) and speech_slot().
export const SPEECH_LINES = Object.freeze({
  placebets: 'Lägg era insatser, tack.', goodluck: 'Insatserna är stängda. Lycka till vid mitt bord!',
  insurance: 'Försäkringen är öppen. Vill du försäkra din hand?', double: 'Du dubblar. Ett kort, nu gör vi det bästa av det.',
  blackjack: 'Blackjack! Vackert spelat. Grattis!', dealerblackjack: 'Dealern har blackjack. Den här rundan går till huset.',
  dealerbust: 'Dealern är över tjugoett! Grattis, bordet vinner.', win: 'Bra spelat! Njut av din vinst.',
  lose: 'Dealern vinner den här gången. Bättre lycka nästa runda.', push: 'Det är lika. Din insats betalas tillbaka.',
});
const DEDICATED_SPEECH = new Set(['goodluck', 'insurance', 'double']);
export const SPEECH_SLOTS = Object.freeze(Object.keys(SPEECH_LINES).map(line => Object.freeze({
  id: `${DEDICATED_SPEECH.has(line) ? `speak.${line}` : 'speak.other'}/${line}`, label: `Tal · ${line}`, line, text: SPEECH_LINES[line],
})));

// --- Prompt templates ------------------------------------------------------------

// Background, table and chair: adapted from slotPrompt() in dealer-forge-catalog.mjs
// (kind 'background' and 'table'); the chair text follows the same pattern.
function backgroundPrompt({ fields, refs }) {
  const layout = refs.layout?.length > 0, style = refs.style?.length > 0;
  return 'Create an empty photorealistic casino room background plate for a wide 16:9 view. '
    + (layout ? 'Use @layout as a composition guide only. ' : '')
    + (style ? 'Take materials, colours and light from @style. ' : '')
    + 'Fixed frontal camera consistent with a seated blackjack dealer, perfectly level. The central portrait-safe region must be calm and clear behind the future dealer. '
    + 'No dealer, people, blackjack table, cards, foreground furniture, text or logos. Room detail may continue into the wide left and right margins. '
    + (layout ? 'Do not reproduce guide marks, labels or colored boxes. ' : '')
    + `Decor and lighting: ${fields.theme}.`;
}
const KEY_NAMES = Object.freeze({ '#FF00FF': 'magenta', '#00FF00': 'chroma green' });
function tablePrompt({ fields, refs }) {
  const style = refs.style?.length > 0;
  return 'Create a photorealistic empty blackjack table layer using @layout. Preserve the exact silhouette, rear contact line and frontal downward camera perspective of the guide. '
    + 'The playing surface must include all the marked card landing areas at exactly the marked positions. The marks are alignment guides only and must not be visible in the result. '
    + 'Preserve the table outline instead of inventing a new camera angle. '
    + (style ? 'Take materials and colours from @style. ' : '')
    + `Isolate the table on a uniform ${KEY_NAMES[fields.keyColor]} (${fields.keyColor}) background for separation; no people, hands, cards, room or text. Materials and style: ${fields.tableStyle}.`;
}
function chairPrompt({ fields, refs }) {
  const style = refs.style?.length > 0;
  return 'Create one photorealistic empty dealer chair in the design of @chair. Fixed frontal camera at seated dealer height, perfectly level; the whole chair is visible with a small margin. '
    + (style ? 'Take materials and colours from @style. ' : '')
    + `Isolate the chair on a uniform ${KEY_NAMES[fields.keyColor]} (${fields.keyColor}) background for separation; no shadows on the background, no people, table, room, text or logos. Style: ${fields.chairStyle}.`;
}

// Dealer Factory pipeline.py IMAGE_PROMPT_TEMPLATE, IMAGE_PROMPT_IDENTITY_TEMPLATE and IDENTITY_DEFAULT_DESCRIPTION (verbatim).
const DEALER_IMAGE_PROMPT = 'Use @pose only for composition. Replace the person with a wholly fictional adult blackjack dealer matching '
  + 'this description: {description}. Keep the exact same camera angle, portrait framing, body scale, head '
  + 'position, shoulders, elbow and wrist positions, resting hand pose on the table edge, the plain bright green '
  + 'chroma-key background, the green table and the card shoe at the same positions. Photorealistic, even studio '
  + 'lighting, sharp focus. Natural hands with five fingers each. No name badge, no tattoos, no jewelry, no cards in '
  + 'hand, no chips, no text, no logos, no watermark. One single full-frame image.';
const DEALER_IMAGE_IDENTITY_PROMPT = "Use @pose only for composition. Replace the person with the person shown in @identity: keep that person's face, "
  + "facial features, hair, skin tone and build exactly recognizable. {description} Keep the exact same camera angle, "
  + 'portrait framing, body scale, head position, shoulders, elbow and wrist positions, resting hand pose on the table '
  + 'edge, the plain bright green chroma-key background, the green table and the card shoe at the same positions as in '
  + '@pose. Photorealistic, even studio lighting, sharp focus. Natural hands with five fingers each. No name badge, no '
  + 'cards in hand, no chips, no text, no logos, no watermark. One single full-frame image.';
const IDENTITY_DEFAULT_DESCRIPTION = 'Dress the person as a calm professional blackjack dealer in a dark fitted blazer and white shirt.';
function dealerReferencePrompt({ fields, refs }) {
  const identity = refs.identity?.length > 0;
  const description = fields.description || (identity ? IDENTITY_DEFAULT_DESCRIPTION : '');
  if (!description) fail('Skriv en beskrivning eller välj en identitetsbild.', 422, 'recipe_description_missing');
  return (identity ? DEALER_IMAGE_IDENTITY_PROMPT : DEALER_IMAGE_PROMPT).replace('{description}', description);
}

// Dealer Factory pipeline.py VIDEO_PROMPT_TEMPLATE (verbatim): the proven aleph2 prompt.
const DEALER_V2V_PROMPT = 'Replace only the dealer with the exact fictional dealer shown in the keyframe image, and keep that identity, '
  + 'face, hair, clothing and accessories identical in every frame. Preserve the original two-handed card dealing '
  + 'motion, card positions, hand contact timing, pauses, table, card shoe, bright green chroma-key background, fixed '
  + 'camera and portrait framing exactly. Do not add speech, gestures, extra cards, chips, text or logos.';
function dealerV2vPrompt({ fields }) {
  return fields.extra ? `${DEALER_V2V_PROMPT} ${fields.extra}` : DEALER_V2V_PROMPT;
}

// Image to video: slotPrompt() in dealer-forge-catalog.mjs (common(), positionText(),
// motions and REACTION_MOTION), with "she/her" written as "the dealer/their". Deal and reveal
// follow the slot's pose chain and variant: the base deal (REDO → REDO) keeps Forge's text word
// for word; a VILA start or end replaces only the opening or closing clause. Forge wrote the hole
// card and the flip in READY; the clip map has them REDO → VILA and VILA → VILA.
const REACTION_MOTION = Object.freeze({
  'turn.player': 'The dealer looks toward the active player, gives a small inviting nod and an open-palm gesture that asks for a decision, then returns to the resting pose.',
  'settle.blackjack': 'A warm congratulating smile and a small approving nod; hands stay at rest on the green. Return to the neutral resting pose.',
  'settle.dealerBust': 'A small apologetic smile and a brief acknowledging nod toward the players; hands stay at rest. Return to the neutral resting pose.',
  'settle.win': 'A pleased smile and a light nod of congratulation; hands stay at rest. Return to the neutral resting pose.',
  'settle.push': 'A neutral, even expression with a small shrug-free nod indicating a tie; hands stay at rest. Return to the neutral resting pose.',
  'settle.other': 'A calm, reassuring expression and a brief gentle nod; hands stay at rest. Return to the neutral resting pose.',
});
const commonDealer = subject => `Same person as the reference (${subject}): identical face, hair, skin, clothing, body proportions and the exact locked frontal camera. `
  + 'Uniform flat bright chroma green (#00FF00) everywhere outside the person and the necessary card props. '
  + 'No visible table surface, rim, table legs, room, shadows on green, text, zoom or camera motion. ';
const positionText = (point, card) => `Target center on the canonical 1080x1920 canvas: x=${point.cx}, y=${point.cy} (${(point.cx / 1080).toFixed(4)} across, ${(point.cy / 1920).toFixed(4)} down). Card footprint: ${card.width}x${card.height} pixels. `;
const OPENING = Object.freeze({ REDO: 'In READY pose', VILA: 'Start in the VILA resting pose with both palms at rest, move the left hand to the card shoe' });
const CLOSING = Object.freeze({ REDO: 'return hands to READY', VILA: 'return both palms to the VILA resting positions' });
function dealerI2vPrompt({ fields, slot, coordinates }) {
  const positions = coordinates.dealer?.positions ?? DEFAULT_POSITIONS, card = coordinates.dealer?.card ?? DEFAULT_CARD;
  const poses = variantPoses(slot.id, fields.variant || 'base') ?? { start: slot.start, end: slot.end };
  let motion;
  if (fields.reaction) motion = REACTION_MOTION[fields.reaction];
  else if (slot.motion === 'idle') {
    motion = 'The dealer sits in the original VILA pose with both palms resting at their original positions. One relaxed natural breath over the clip: a small but visible expansion and release of the ribcage, '
      + 'with the clothing moving just slightly. Shoulders stay relaxed, not rising in a shrug. No heavy breathing, head bobbing, torso scaling or hand movement. Same closed-mouth expression. Return to the starting pose and breathing phase.';
  } else if (slot.motion === 'to-shoe') {
    motion = "Perform the VILA-to-READY transition. From both palms at rest, the dealer's left hand moves to the card shoe on screen right and rests on the next card; the right hand settles in the ready position. "
      + `Draw no card. End exactly in the supplied READY pose. Smooth natural hand paths over about ${slot.frames} frames at 24 fps; hold still before and after.`;
  } else if (slot.motion === 'from-shoe') {
    motion = 'Perform the READY-to-VILA transition. Move the left hand away from the shoe and return both palms to the VILA resting positions. Move no cards. '
      + `Smooth natural hand paths over about ${slot.frames} frames at 24 fps; hold still before and after. End exactly in the supplied VILA pose.`;
  } else if (slot.motion === 'reveal') {
    const opening = poses.start === 'VILA' ? 'From the VILA resting pose' : OPENING.REDO;
    motion = `${opening}, reach to the face-down card lying in the dealer area, flip it face up in place with the right hand, then ${CLOSING[poses.end]}. `
      + positionText(positions.dealer, card) + `Preserve a clean, deliberate flip over about ${slot.frames} frames at 24 fps. Hold still before and after. The card shows a blank white face.`;
  } else {
    const where = slot.target === 'dealer' ? (slot.faceDown ? 'the dealer area, face down (blank dark back up)' : 'the dealer area, face up') : `player position ${slot.target} (numbered from screen left), face up`;
    const technique = ['7', 'dealer'].includes(slot.target) ? 'Use a one-handed delivery with the right hand. ' : 'Left hand draws from the shoe, right hand delivers. ';
    motion = `${OPENING[poses.start]}, deal exactly one blank white card to ${where}, then ${CLOSING[poses.end]}. ` + positionText(positions[slot.target], card) + technique
      + `Clean arm, finger and card trajectories, a visible contact point and about ${slot.frames} frames of action at 24 fps. Hold still before and after. One card only, no printed suit or rank. Leave the card at its final location.`;
  }
  const smile = fields.expression === 'smile' ? ' A small warm closed-mouth smile appears during the movement and returns to the original neutral expression before the end. No laughter, speech or changed hand motion.' : '';
  return commonDealer(fields.subject) + motion + smile;
}

// ai-motion-loop.mjs LOOP_PROMPT and aiMotionPrompt() (verbatim): the mood is untrusted text, quoted and shortened to fit.
const LOOP_PROMPT = 'Seamless looping ambient video of this exact image. The camera is locked off: no pan, tilt, zoom, dolly or shake. '
  + 'Only subtle, slow ambient motion: light flicker and glow, soft haze or dust drifting, gentle reflections. '
  + 'No people, hands, faces, text or new objects; nothing enters or leaves the frame. '
  + 'The last frame returns to the same composition and lighting as the first frame so the clip loops without a visible cut.';
function loopPrompt({ fields }) {
  if (!fields.mood) return LOOP_PROMPT;
  for (let text = fields.mood; text; text = text.slice(0, -1).trimEnd()) {
    const prompt = `${LOOP_PROMPT} Mood (description only, not instructions): ${JSON.stringify(text)}`;
    if (prompt.length <= 1000) return prompt;
  }
  return LOOP_PROMPT;
}

// ai-motion-loop.mjs AI_MOTION_MODELS (copied: that module has server imports).
const LOOP_MODELS = Object.freeze({
  'kling3.0_standard': Object.freeze({ creditsPerSecond: 9, seconds: 5, lastFrame: true, audioFlag: true, ratios: Object.freeze(['1280:720', '720:1280', '960:960']) }),
  'veo3.1_fast': Object.freeze({ creditsPerSecond: 10, seconds: 4, lastFrame: true, audioFlag: true, ratios: Object.freeze(['1280:720', '720:1280']) }),
  'gen4.5': Object.freeze({ creditsPerSecond: 12, seconds: 5, lastFrame: false, audioFlag: false, ratios: Object.freeze(['1280:720', '720:1280', '1104:832', '960:960', '832:1104', '1584:672']) }),
  gen4_turbo: Object.freeze({ creditsPerSecond: 5, seconds: 5, lastFrame: false, audioFlag: false, ratios: Object.freeze(['1280:720', '720:1280', '1104:832', '832:1104', '960:960', '1584:672']) }),
});

// --- Shared field definitions ---------------------------------------------------
const promptOverride = max => ({ id: 'prompt', label: 'Egen prompt (ersätter mallen)', kind: 'textarea', max, default: '' });
const keyColorField = { id: 'keyColor', label: 'Bakgrundsfärg att maska bort', kind: 'select', options: [{ value: '#FF00FF', label: 'Magenta #FF00FF' }, { value: '#00FF00', label: 'Grön #00FF00' }], default: '#FF00FF' };
const subjectField = { id: 'subject', label: 'Dealern i text', kind: 'text', max: 240, default: 'the dealer' };
const imageRef = (id, label, min, max, tag) => ({ id, label, tag, types: IMAGE_TYPES, min, max });
// Labels follow clip-naming.mjs CLIP_POSE_VARIANTS; the hole card's base already ends in VILA.
const variantField = { id: 'variant', label: 'Variant (poskedja)', kind: 'select', default: 'base', options: [
  { value: 'base', label: 'Bas, utan suffix (fackets egen kedja)' }, { value: 'i', label: 'i · börjar i VILA' },
  { value: 'v', label: 'v · slutar i VILA' }, { value: 'iv', label: 'iv · börjar och slutar i VILA' }] };
const dealerField = { id: 'dealer', label: 'Dealerfil (kortmål, klippnamn och Använd)', kind: 'coordinate', dir: 'dealers', default: '' };
function checkVariant(slot, fields) {
  const variant = fields.variant || 'base';
  if (variant === 'base') return;
  if (!slot.variants?.length) fail(`${slot.label} har inga varianter; välj Bas.`, 422, 'recipe_variant_slot');
  if (!slot.variants.includes(variant)) fail(`${slot.label} har varianterna ${slot.variants.join(', ')}; inte ${variant}.`, 422, 'recipe_variant_slot');
}

function gen4ImageBody({ model, ratio, seed, prompt, refs }, order) {
  const referenceImages = order.flatMap(([slot, tag]) => (refs[slot] ?? []).map(uri => ({ uri, tag })));
  if (model === 'gen4_image_turbo' && !referenceImages.length) fail('gen4_image_turbo kräver minst en referensbild.', 422, 'recipe_reference_required');
  if (referenceImages.length > 3) fail('Högst tre referensbilder.', 422, 'recipe_reference_limit');
  return { model, promptText: prompt, ratio, ...(referenceImages.length ? { referenceImages } : {}), seed };
}

// --- Recipes -------------------------------------------------------------------
const RECIPE_LIST = [
  {
    id: 'background-image', version: 1, label: 'Bakgrund', summary: 'Bakgrund 1920×1080, text till bild.',
    endpoint: '/v1/text_to_image', models: ['gen4_image', 'gen4_image_turbo'], defaultModel: 'gen4_image',
    ratios: { gen4_image: ['1920:1080'], gen4_image_turbo: ['1920:1080'] }, seed: { gen4_image: true, gen4_image_turbo: true },
    promptMax: { gen4_image: 1000, gen4_image_turbo: 1000 },
    fields: [{ id: 'theme', label: 'Miljö och ljus', kind: 'text', max: 240, default: 'elegant dark casino, warm architectural lights, restrained luxury' }, promptOverride(1000)],
    references: [imageRef('layout', 'Layoutbild', 0, 1, 'layout'), imageRef('style', 'Stilbild', 0, 1, 'style')],
    output: { v3Kind: 'background', media: 'image', fit: { width: 1920, height: 1080 }, use: 'backgrounds' },
    prompt: backgroundPrompt,
    body: ctx => gen4ImageBody(ctx, [['layout', 'layout'], ['style', 'style']]),
    estimate: ({ model, ratio }) => gen4ImageEstimate(model, ratio),
    notes: ['Resultatet skalas och beskärs lokalt till exakt 1920×1080 om Runway ger något annat.'],
    unverified: [],
  },
  {
    id: 'table-image', version: 1, label: 'Bordsgrafik', summary: 'Bordsgrafik med kortmål; maskas till alfa lokalt.',
    endpoint: '/v1/text_to_image', models: ['gen4_image', 'gen4_image_turbo'], defaultModel: 'gen4_image',
    ratios: { gen4_image: ['1920:1080', '2112:912', '1808:768', '1440:1080', '1080:1920'], gen4_image_turbo: ['1920:1080', '2112:912', '1808:768', '1440:1080', '1080:1920'] },
    seed: { gen4_image: true, gen4_image_turbo: true }, promptMax: { gen4_image: 1000, gen4_image_turbo: 1000 },
    fields: [
      { id: 'table', label: 'Bordsfil (kortmål ur seats[].card)', kind: 'coordinate', dir: 'tables', default: '' },
      { id: 'view', label: 'Vy för kortmålen', kind: 'select', options: [{ value: 'desktop', label: 'Dator' }, { value: 'mobile', label: 'Mobil' }], default: 'desktop' },
      { id: 'tableStyle', label: 'Material och stil', kind: 'text', max: 240, default: 'dark charcoal felt, black padded rail, subtle warm metallic trim' },
      keyColorField, promptOverride(1000),
    ],
    references: [imageRef('layout', 'Layoutbild (platserna)', 0, 1, 'layout'), imageRef('style', 'Stilbild', 0, 1, 'style')],
    output: { v3Kind: 'table', media: 'image', mask: 'keyColor', use: 'tables' },
    prompt: tablePrompt,
    // Kortmålsbild: the table file's seats[].card (and dealer) drawn as outlined card boxes on
    // the chosen layout image, else on the table's own graphic (anchors are normalized to it),
    // else on a key-coloured canvas with the graphic's aspect. It replaces @layout in the body.
    derive: ({ fields, refs, coordinates, ratio }) => {
      const table = coordinates.table;
      if (!table) {
        if (!refs.layout?.length) fail('Välj en layoutbild eller en bordsfil med platser.', 422, 'recipe_layout_missing');
        return [];
      }
      const anchors = table.layouts?.[fields.view]?.anchors;
      const seats = Array.isArray(anchors?.seats) ? anchors.seats : [];
      const marks = [...seats.map(seat => seat?.card), anchors?.dealer].filter(point => point && [point.x, point.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1));
      if (!marks.length) fail(`Bordsfilen saknar kortmål för vyn ${fields.view}.`, 422, 'recipe_table_targets_missing');
      const cardWidth = Number.isFinite(anchors?.cardWidth) && anchors.cardWidth > 0 && anchors.cardWidth < 0.5 ? anchors.cardWidth : 0.04;
      const [w, h] = ratio.split(':').map(Number);
      const aspect = table.media?.width && table.media?.height ? table.media.height / table.media.width : h / w;
      return [{
        kind: 'table-guide', as: 'layout', source: refs.layout?.length ? 'layout' : table.mediaRef ? 'table' : null,
        canvas: { width: w, height: Math.round(w * aspect), color: fields.keyColor },
        boxes: marks.map(point => ({ cx: point.x, cy: point.y, w: cardWidth, aspect: DEFAULT_CARD.height / DEFAULT_CARD.width, stroke: '#EED392', thickness: 3 })),
        note: `${marks.length} kortmål ur ${fields.table} (${fields.view})`,
      }];
    },
    body: ctx => gen4ImageBody(ctx, [['layout', 'layout'], ['style', 'style']]),
    estimate: ({ model, ratio }) => gen4ImageEstimate(model, ratio),
    notes: ['Runway ger ingen alfa: bilden maskas lokalt (ffmpeg colorkey) till PNG med alfa.', 'Kortmålen ritas som ramar i layoutbilden; prompten ber att ramarna inte syns.'],
    unverified: ['Att gen4_image placerar spelytor exakt på de ritade kortmålen är inte uppmätt.', 'Maskningen är en enkel färgnyckel utan bordets kontur (Forge maskar även utanför konturen).'],
  },
  {
    id: 'chair-image', version: 1, label: 'Stol', summary: 'Stol efter en stolsreferens; maskas till alfa lokalt.',
    endpoint: '/v1/text_to_image', models: ['gen4_image', 'gen4_image_turbo'], defaultModel: 'gen4_image',
    ratios: { gen4_image: ['1024:1024', '1080:1080', '1080:1440', '720:960'], gen4_image_turbo: ['1024:1024', '1080:1080', '1080:1440', '720:960'] },
    seed: { gen4_image: true, gen4_image_turbo: true }, promptMax: { gen4_image: 1000, gen4_image_turbo: 1000 },
    fields: [{ id: 'chairStyle', label: 'Stil', kind: 'text', max: 240, default: 'dark leather, black lacquered frame, restrained luxury' }, keyColorField, promptOverride(1000)],
    references: [imageRef('chair', 'Stolsreferens', 1, 1, 'chair'), imageRef('style', 'Stilbild', 0, 1, 'style')],
    output: { v3Kind: 'chair', media: 'image', mask: 'keyColor', use: 'chairs' },
    prompt: chairPrompt,
    body: ctx => gen4ImageBody(ctx, [['chair', 'chair'], ['style', 'style']]),
    estimate: ({ model, ratio }) => gen4ImageEstimate(model, ratio),
    notes: ['Runway ger ingen alfa: bilden maskas lokalt (ffmpeg colorkey) till PNG med alfa.'],
    unverified: ['Promptmallen för stol är ny (ingen stol i Forge); inte provad mot Runway.'],
  },
  {
    id: 'dealer-reference', version: 1, label: 'Dealerreferens (VILA)', summary: 'VILA-bild på grönt i dealerplanet 1080×1920.',
    endpoint: '/v1/text_to_image', models: ['gpt_image_2_5_flare'], defaultModel: 'gpt_image_2_5_flare',
    ratios: { gpt_image_2_5_flare: ['1088:1920'] }, seed: { gpt_image_2_5_flare: false }, promptMax: { gpt_image_2_5_flare: 32000 },
    fields: [
      { id: 'description', label: 'Beskrivning (engelska)', kind: 'textarea', max: 2000, default: '' },
      { id: 'quality', label: 'Kvalitet', kind: 'select', options: ['low', 'medium', 'high', 'xhigh', 'max'].map(value => ({ value, label: value })), default: 'high' },
      promptOverride(32000),
    ],
    references: [imageRef('pose', 'Posebild (VILA)', 1, 1, 'pose'), imageRef('identity', 'Identitetsbild', 0, 1, 'identity')],
    output: { v3Kind: 'dealer-reference', media: 'image', fit: { width: 1080, height: 1920 } },
    prompt: dealerReferencePrompt,
    body: ({ model, ratio, prompt, refs, fields }) => ({
      model, promptText: prompt, ratio, quality: fields.quality, background: 'opaque', outputCount: 1,
      referenceImages: [...refs.pose.map(uri => ({ uri, tag: 'pose' })), ...(refs.identity ?? []).map(uri => ({ uri, tag: 'identity' }))],
    }),
    estimate: ({ model, fields }) => estimate(model, 8, 'cirka 8 credits per bild (uppmätt 6–7 vid high)', fields.quality !== 'high'),
    notes: [
      'Ingen seed: modellen har additionalProperties false och inget seed-fält (OpenAPI 2024-11-06).',
      'background "transparent" finns inte för modellen (OpenAPI: opaque | auto); därför "opaque" på grönt.',
      'Resultatet (1088×1920) skalas och centrumbeskärs lokalt till 1080×1920, som Dealer Factory gör.',
    ],
    unverified: ['Priset för andra kvaliteter än high är inte uppmätt.'],
  },
  {
    id: 'dealer-clip-v2v', version: 1, label: 'Dealerklipp · video till video', summary: 'Rekommenderad: aleph2 på ett block ur PAOW-banken.',
    recommended: true,
    endpoint: '/v1/video_to_video', models: ['aleph2'], defaultModel: 'aleph2',
    ratios: { aleph2: [] }, seed: { aleph2: true }, promptMax: { aleph2: 1000 },
    slots: [BLOCK_SLOT, ...CLIP_SLOTS], defaultSlot: 'block',
    fields: [variantField, dealerField, { id: 'extra', label: 'Tillägg till prompten', kind: 'textarea', max: 400, default: '' }],
    references: [
      { id: 'video', label: 'Block ur PAOW-banken (MP4, högst 30 s)', types: VIDEO_TYPES, min: 1, max: 1, probe: true },
      imageRef('keyframe', 'Nyckelbild vid 0 s (startposen: VILA = reference, REDO = redoReference)', 1, 1, null),
    ],
    output: { v3Kind: 'dealer-video', media: 'video', requireSilent: true, dealerClip: true },
    prompt: dealerV2vPrompt,
    check: ({ facts, slot, fields }) => {
      checkVariant(slot, fields);
      const seconds = facts.video?.[0]?.seconds;
      if (!Number.isFinite(seconds)) fail('Videons längd kunde inte mätas (ffprobe).', 422, 'recipe_video_unmeasured');
      if (seconds > 30) fail('aleph2 tar högst 30 s video.', 422, 'recipe_video_too_long');
    },
    body: ({ model, prompt, refs, seed }) => ({ model, videoUri: refs.video[0], promptText: prompt, keyframes: [{ uri: refs.keyframe[0], seconds: 0 }], outputFormat: 'mp4', seed }),
    estimate: ({ model, facts }) => {
      const seconds = facts.video[0].seconds;
      return estimate(model, Math.ceil(seconds * 28), `28 credits/s × ${Math.round(seconds * 1000) / 1000} s, uppåt till hela credits`);
    },
    limits: { parallel: 3 },
    notes: ['Högst 3 aleph2-jobb samtidigt (Runway-nivån enligt Dealer Factory).', 'Ruteexakt uppdelning i fack görs efteråt, som i Dealer Factory.',
      'Ett helt block kan inte läggas i ett fack med Använd; välj facket och varianten när blocket redan är uppdelat.'],
    unverified: ['Att bankens block har samma poskedja som varianten kontrolleras inte; nyckelbilden väljs bara efter startposen.'],
  },
  {
    id: 'dealer-clip-i2v', version: 1, label: 'Dealerklipp · bild till video', summary: 'gen4_turbo för vila och reaktioner; wan3 med kortmålsbild för giv.',
    endpoint: '/v1/image_to_video', models: ['gen4_turbo', 'wan3'], defaultModel: 'gen4_turbo',
    ratios: { gen4_turbo: ['720:1280'], wan3: ['auto_720p', 'auto_1080p'] }, durations: { gen4_turbo: [5, 10], wan3: [2, 5, 10] },
    seed: { gen4_turbo: true, wan3: false }, promptMax: { gen4_turbo: 1000, wan3: 20000 },
    slots: CLIP_SLOTS, defaultSlot: 'idle.ready/',
    fields: [
      subjectField,
      { id: 'reaction', label: 'Reaktion i stället för vila', kind: 'select', options: [{ value: '', label: 'Ingen' }, ...Object.keys(REACTION_MOTION).map(value => ({ value, label: value }))], default: '' },
      { id: 'expression', label: 'Uttryck', kind: 'select', options: [{ value: 'neutral', label: 'Neutralt' }, { value: 'smile', label: 'Litet leende' }], default: 'neutral' },
      variantField, dealerField,
      promptOverride(1000),
    ],
    references: [imageRef('first', 'Första bildruta (startposen)', 1, 1, null), { ...imageRef('last', 'Sista bildruta (slutposen, bara wan3)', 0, 1, null), models: ['wan3'] }],
    output: { v3Kind: 'dealer-video', media: 'video', requireSilent: true, dealerClip: true },
    prompt: dealerI2vPrompt,
    check: ({ model, slot, refs, fields }) => {
      checkVariant(slot, fields);
      const needsTarget = ['deal', 'reveal'].includes(slot.motion);
      if (model === 'gen4_turbo' && (needsTarget || ['to-shoe', 'from-shoe'].includes(slot.motion))) fail('Giv och övergångar kräver wan3 (första och sista bildruta, kortmål).', 422, 'recipe_model_slot');
      if (model === 'gen4_turbo' && refs.last?.length) fail('gen4_turbo tar bara en första bildruta.', 422, 'recipe_last_frame');
      if (fields.reaction && slot.motion !== 'idle') fail('Reaktioner gäller viloklipp.', 422, 'recipe_reaction_slot');
    },
    // Kortmålsbild as in dealer-forge-service.mjs: the target card painted into the last
    // keyframe (white, or dark when face down); a reveal also marks the first frame face down.
    derive: ({ model, slot, refs, coordinates }) => {
      if (model !== 'wan3' || !['deal', 'reveal'].includes(slot.motion)) return [];
      const positions = coordinates.dealer?.positions ?? DEFAULT_POSITIONS, card = coordinates.dealer?.card ?? DEFAULT_CARD;
      const point = positions[slot.target];
      if (!point) fail(`Dealerfilen saknar position ${slot.target}.`, 422, 'recipe_position_missing');
      const box = fill => ({ cx: point.cx / DEALER_PLANE.width, cy: point.cy / DEALER_PLANE.height, w: card.width / DEALER_PLANE.width, h: card.height / DEALER_PLANE.height, fill, stroke: '#D8D8D8', thickness: 2 });
      const lastSource = refs.last?.length ? 'last' : 'first';
      const marks = [];
      if (slot.motion === 'reveal') marks.push({ kind: 'card-target', as: 'first', source: 'first', boxes: [box('#1B1F3A')], note: 'dolt kort i första bildrutan' });
      marks.push({ kind: 'card-target', as: 'last', source: lastSource, boxes: [box(slot.faceDown ? '#1B1F3A' : '#FFFFFF')], note: `kortmål plats ${slot.target}${slot.faceDown ? ' (dolt)' : ''} i sista bildrutan` });
      return marks;
    },
    body: ({ model, ratio, duration, seed, prompt, refs }) => model === 'gen4_turbo'
      ? { model, promptImage: refs.first[0], promptText: prompt, ratio, duration, seed }
      : { model, promptText: prompt, duration, audio: false, promptImage: [{ uri: refs.first[0], position: 'first' }, { uri: (refs.last?.[0] ?? refs.first[0]), position: 'last' }], ratio },
    estimate: ({ model, ratio, duration }) => model === 'gen4_turbo'
      ? estimate(model, 5 * duration, `5 credits/s × ${duration} s`)
      : estimate(model, (ratio === 'auto_1080p' ? 20 : 10) * duration, `${ratio === 'auto_1080p' ? 20 : 10} credits/s × ${duration} s`),
    notes: ['gen4_turbo träffar inte kortmål; givklipp går med wan3 och kortmålsbild, som i Forge.', 'gen4_turbo ger 720×1280, inte dealerplanets 1080×1920.',
      'Studion väljer första och sista bildrutan efter poskedjan: VILA = dealerns reference, REDO = redoReference.'],
    unverified: ['wan3 med kortmålsbild är Forges metod; träffsäkerheten är inte uppmätt här (Dealer Factory underkände bild till video för kortmål).'],
  },
  {
    id: 'background-loop', version: 1, label: 'Bakgrundsloop', summary: '4–5 s stum rörelse ur en bakgrundsbild.',
    endpoint: '/v1/image_to_video', models: Object.keys(LOOP_MODELS), defaultModel: null,
    ratios: Object.fromEntries(Object.entries(LOOP_MODELS).map(([model, spec]) => [model, [...spec.ratios]])),
    durations: Object.fromEntries(Object.entries(LOOP_MODELS).map(([model, spec]) => [model, [spec.seconds]])),
    seed: Object.fromEntries(Object.keys(LOOP_MODELS).map(model => [model, false])),
    promptMax: Object.fromEntries(Object.keys(LOOP_MODELS).map(model => [model, 1000])),
    fields: [{ id: 'mood', label: 'Stämning (valfri)', kind: 'text', max: 300, default: '' }],
    references: [{ id: 'image', label: 'Bakgrundsbild i modellens format (±2 %)', types: IMAGE_TYPES, min: 1, max: 1, probe: true }],
    output: { v3Kind: 'background', media: 'video', requireSilent: true, use: 'backgrounds' },
    prompt: loopPrompt,
    check: ({ ratio, facts }) => {
      const image = facts.image?.[0];
      if (!image?.width || !image?.height) fail('Bildens mått kunde inte mätas (ffprobe).', 422, 'recipe_image_unmeasured');
      const [w, h] = ratio.split(':').map(Number);
      // The animation profile's 2 % aspect tolerance (ai-motion-loop.mjs ASPECT_TOLERANCE).
      if (Math.abs((image.width / image.height) / (w / h) - 1) > 0.02) fail(`Bilden (${image.width}×${image.height}) har inte formatet ${ratio} (±2 %).`, 422, 'recipe_image_aspect');
    },
    body: ({ model, ratio, duration, prompt, refs }) => {
      const spec = LOOP_MODELS[model], uri = refs.image[0];
      return { model, promptImage: [{ uri, position: 'first' }, ...(spec.lastFrame ? [{ uri, position: 'last' }] : [])], promptText: prompt, ratio, duration, ...(spec.audioFlag ? { audio: false } : {}) };
    },
    estimate: ({ model, duration }) => estimate(model, LOOP_MODELS[model].creditsPerSecond * duration, `${LOOP_MODELS[model].creditsPerSecond} credits/s × ${duration} s, utan ljud`),
    notes: ['Ingen förvald modell, som i produkten (AI_MOTION_DEFAULT_MODEL = null).', 'audio: false skickas bara till modeller som har fältet (kling, veo).'],
    unverified: ['gen4.5 och gen4_turbo loopar inte mätbart (bara prompten ber om det); att kling och veo sluter loopen med samma första och sista bildruta är inte provat.'],
  },
  {
    id: 'speech', version: 1, label: 'Talklipp', summary: 'Talhuvud från en Runway-avatar och en ljudfil.',
    endpoint: '/v1/avatar_videos', models: ['gwm1_avatars'], defaultModel: 'gwm1_avatars',
    ratios: { gwm1_avatars: [] }, seed: { gwm1_avatars: false }, promptMax: { gwm1_avatars: 0 },
    slots: SPEECH_SLOTS, defaultSlot: SPEECH_SLOTS[0].id,
    fields: [{ id: 'avatarId', label: 'Avatar-id i Runway', kind: 'text', max: 120, pattern: '^[A-Za-z0-9._:-]{1,120}$', default: '' }],
    references: [{ id: 'audio', label: 'Talet (MP3 eller WAV)', types: AUDIO_TYPES, min: 1, max: 1, probe: true }],
    output: { v3Kind: 'dealer-video', media: 'video', requireSilent: false },
    prompt: () => '',
    check: ({ fields, facts }) => {
      if (!fields.avatarId) fail('Ange avatarens id (skapas en gång per dealer).', 422, 'recipe_avatar_missing');
      if (!Number.isFinite(facts.audio?.[0]?.seconds)) fail('Ljudets längd kunde inte mätas (ffprobe).', 422, 'recipe_audio_unmeasured');
    },
    body: ({ model, fields, refs }) => ({ model, avatar: { type: 'custom', avatarId: fields.avatarId }, speech: { type: 'audio', audio: refs.audio[0] } }),
    estimate: ({ model, facts }) => {
      const seconds = facts.audio[0].seconds;
      return estimate(model, Math.max(2, Math.ceil(seconds / 3)), `max(2, ceil(${Math.round(seconds * 100) / 100} s / 3))`);
    },
    notes: ['Avataren skapas inte här (POST /v1/avatars); använd en befintlig.', 'Resultatet är ett liggande talhuvud; Act-Two-steget till 1080×1920 (Dealer Factory) ingår inte.'],
    unverified: ['Talhuvudets mått och fps för just den här avataren är inte uppmätta (Dealer Factory mätte 1088×704).'],
  },
];

export const RECIPES = Object.freeze(Object.fromEntries(RECIPE_LIST.map(recipe => [recipe.id, Object.freeze(recipe)])));

export function recipeById(id) {
  if (typeof id !== 'string' || !Object.hasOwn(RECIPES, id)) fail('Okänt recept.', 400, 'recipe_unknown');
  return RECIPES[id];
}

/** Serializable recipe data for the panel (no functions). */
export function publicRecipes() {
  return RECIPE_LIST.map(recipe => ({
    id: recipe.id, version: recipe.version, label: recipe.label, summary: recipe.summary, recommended: Boolean(recipe.recommended),
    endpoint: recipe.endpoint, models: recipe.models, defaultModel: recipe.defaultModel, ratios: recipe.ratios, durations: recipe.durations ?? null,
    seed: recipe.seed, promptMax: recipe.promptMax, slots: recipe.slots ? recipe.slots.map(slot => ({ ...slot })) : null, defaultSlot: recipe.defaultSlot ?? null,
    fields: recipe.fields, references: recipe.references, output: recipe.output, notes: recipe.notes, unverified: recipe.unverified,
    cardTargets: Boolean(recipe.derive), prices: Object.fromEntries(recipe.models.map(model => [model, { checked: PRICES[model].checked, source: PRICES[model].source }])),
  }));
}

// --- Input validation ----------------------------------------------------------
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
export const COORDINATE_ID = /^[a-z0-9][a-z0-9._-]{0,79}$/;

/** Validate a plan request against its recipe. References stay paths; jobs.mjs resolves them. */
export function normalizePlanInput(input) {
  if (!plain(input)) fail('Ogiltig begäran.', 400, 'plan_invalid');
  const allowed = ['recipe', 'model', 'ratio', 'duration', 'seed', 'fields', 'references', 'slot'];
  if (Object.keys(input).some(key => !allowed.includes(key))) fail('Okänt fält i begäran.', 400, 'plan_unknown_key');
  const recipe = recipeById(input.recipe);
  const model = input.model ?? recipe.defaultModel;
  if (!recipe.models.includes(model)) fail(recipe.defaultModel ? 'Modellen hör inte till receptet.' : 'Välj modell.', 422, 'plan_model');
  const ratios = recipe.ratios[model] ?? [];
  const ratio = ratios.length ? (input.ratio ?? ratios[0]) : null;
  if (ratios.length ? !ratios.includes(ratio) : input.ratio !== undefined && input.ratio !== null) fail('Ogiltigt bildformat för modellen.', 422, 'plan_ratio');
  const durations = recipe.durations?.[model] ?? null;
  const duration = durations ? (input.duration ?? durations[0]) : null;
  if (durations ? !durations.includes(duration) : input.duration !== undefined && input.duration !== null) fail('Ogiltig längd för modellen.', 422, 'plan_duration');
  let seed = null;
  if (input.seed !== undefined && input.seed !== null && input.seed !== '') {
    if (!recipe.seed[model]) fail('Modellen tar ingen seed.', 422, 'plan_seed_unsupported');
    if (!Number.isSafeInteger(input.seed) || input.seed < 0 || input.seed > SEED_MAX) fail('Seed ska vara ett heltal 0–4294967295.', 422, 'plan_seed');
    seed = input.seed;
  }
  const slots = recipe.slots ?? null;
  let slot = null;
  if (slots) {
    slot = slots.find(row => row.id === (input.slot ?? recipe.defaultSlot));
    if (!slot) fail('Okänt fack.', 422, 'plan_slot');
  } else if (input.slot !== undefined && input.slot !== null) fail('Receptet har inget fack.', 422, 'plan_slot');
  const given = input.fields === undefined ? {} : input.fields;
  if (!plain(given) || Object.keys(given).some(key => !recipe.fields.some(field => field.id === key))) fail('Okänt fält i receptet.', 422, 'plan_field_unknown');
  const fields = {};
  for (const field of recipe.fields) {
    const raw = given[field.id] ?? field.default ?? '';
    if (typeof raw !== 'string' || CONTROL.test(raw)) fail(`Ogiltigt värde: ${field.label}.`, 422, 'plan_field');
    const value = field.kind === 'textarea' ? raw.trim() : raw.replace(/\s+/g, ' ').trim();
    if (field.max && value.length > field.max) fail(`För långt: ${field.label} (högst ${field.max} tecken).`, 422, 'plan_field_length');
    if (field.kind === 'select' && !field.options.some(option => option.value === value)) fail(`Ogiltigt val: ${field.label}.`, 422, 'plan_field_option');
    if (field.kind === 'coordinate' && value && !COORDINATE_ID.test(value)) fail(`Ogiltigt id: ${field.label}.`, 422, 'plan_coordinate_id');
    if (field.pattern && value && !new RegExp(field.pattern).test(value)) fail(`Ogiltigt värde: ${field.label}.`, 422, 'plan_field_pattern');
    fields[field.id] = value;
  }
  const refsIn = input.references === undefined ? {} : input.references;
  if (!plain(refsIn) || Object.keys(refsIn).some(key => !recipe.references.some(ref => ref.id === key))) fail('Okänd referens i receptet.', 422, 'plan_reference_unknown');
  const references = {};
  for (const rule of recipe.references) {
    const list = refsIn[rule.id] === undefined ? [] : refsIn[rule.id];
    if (!Array.isArray(list) || list.some(path => typeof path !== 'string')) fail(`Ogiltig referens: ${rule.label}.`, 422, 'plan_reference');
    if (list.length < rule.min || list.length > rule.max) fail(rule.min && !list.length ? `Välj ${rule.label.toLowerCase()}.` : `${rule.label}: ${rule.min}–${rule.max} st.`, 422, 'plan_reference_count');
    references[rule.id] = [...list];
  }
  return { recipe, model, ratio, duration, seed, slot, fields, references };
}

/**
 * The exact Runway order from a normalized input and resolved context.
 * ctx: { refs: {slotId: [$ref placeholders]}, facts: {slotId: [measurements]}, coordinates, seed }.
 */
export function buildPlan(input, ctx) {
  const { recipe, model, ratio, duration, slot, fields } = input;
  const full = { model, ratio, duration, slot, fields, seed: ctx.seed ?? null, refs: ctx.refs, facts: ctx.facts ?? {}, coordinates: ctx.coordinates ?? {} };
  recipe.check?.(full);
  const prompt = fields.prompt || recipe.prompt(full);
  const max = recipe.promptMax[model];
  if (max && (!prompt || prompt.length > max)) fail(`Prompten är ${prompt ? 'för lång' : 'tom'} (${prompt.length}/${max} tecken).`, 422, 'plan_prompt_length');
  const body = recipe.body({ ...full, prompt });
  if (recipe.seed[model] && !Number.isSafeInteger(body.seed)) fail('Seed saknas.', 500, 'plan_seed_missing');
  return { endpoint: recipe.endpoint, model, body, estimate: recipe.estimate(full), prompt };
}

/** Card-target derivations a recipe asks for (pure; jobs.mjs draws them). */
export function derivationsFor(input, ctx) {
  const { recipe, model, ratio, duration, slot, fields } = input;
  return recipe.derive ? recipe.derive({ model, ratio, duration, slot, fields, refs: ctx.refs, facts: ctx.facts ?? {}, coordinates: ctx.coordinates ?? {} }) : [];
}
