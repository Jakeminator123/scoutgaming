// Named facts for the existing Director predicate evaluator. Production callers
// derive these from an authenticated message or acknowledged server transcript;
// ordinary observedChat/history and persona prose are never playback evidence.
export const CHAT_CLIP_PATHS = Object.freeze({
  player: 'context.chat.playerPhrases',
  playedDealer: 'context.chat.playedDealerPhrases',
});
export const CHAT_CLIP_LIMITS = Object.freeze({ phrases: 16, phraseChars: 100, textChars: 600, lifetimeMs: 30 * 60 * 1000 });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const control = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u;
const phrase = value => typeof value === 'string' && value.length > 0 && value.length <= CHAT_CLIP_LIMITS.phraseChars
  && value === value.trim() && value === value.normalize('NFC') && !control.test(value) && !/[\r\n\t]/u.test(value);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
export const isChatClipPath = path => Object.values(CHAT_CLIP_PATHS).includes(path);
export const validChatClipPredicate = predicate => isChatClipPath(predicate?.path) && predicate.op === 'includes' && phrase(predicate.value);
export function dealerChatClipTriggers(project, dealerId) {
  const allowed = new Set((project.lines ?? []).filter(line => line.dealerId === dealerId)
    .flatMap(line => line.variants.flatMap(variant => variant.triggerIds)));
  return (project.triggers ?? []).filter(trigger => allowed.has(trigger.id));
}

export function normalizeChatPhraseMatches(value) {
  if (!Array.isArray(value) || value.length > CHAT_CLIP_LIMITS.phrases || value.some(item => !phrase(item))
    || new Set(value).size !== value.length) throw new TypeError('chat_clip_phrases_invalid');
  return [...value];
}

// Match words, ignoring letter case and whitespace. The resulting value is the
// exact configured phrase, so the existing array-includes evaluator is reused.
export function matchChatClipConditions(triggers, text, path) {
  const none = () => ({ phrases: [], triggerIds: [] });
  if (!isChatClipPath(path) || !Array.isArray(triggers) || triggers.length > 128 || typeof text !== 'string'
    || !text.trim() || text.length > CHAT_CLIP_LIMITS.textChars || control.test(text)) return none();
  const normalize = value => value.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
  const observed = normalize(text), phrases = new Set(), triggerIds = new Set();
  for (const trigger of triggers) {
    if (trigger?.path !== path || !validChatClipPredicate(trigger) || !id(trigger.id)) continue;
    const escaped = normalize(trigger.value).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    if (!new RegExp('(?:^|[^\\p{L}\\p{N}\\p{M}])' + escaped + '(?=$|[^\\p{L}\\p{N}\\p{M}])', 'u').test(observed)) continue;
    phrases.add(trigger.value); triggerIds.add(trigger.id);
    // Never silently truncate competing configured conditions.
    if (phrases.size > CHAT_CLIP_LIMITS.phrases || triggerIds.size > CHAT_CLIP_LIMITS.phrases) return none();
  }
  return { phrases: [...phrases], triggerIds: [...triggerIds] };
}

export function playedChatClipContext(triggers, triggerIds) {
  if (!Array.isArray(triggers) || !Array.isArray(triggerIds) || triggerIds.length > CHAT_CLIP_LIMITS.phrases
    || new Set(triggerIds).size !== triggerIds.length) throw new TypeError('chat_clip_triggers_invalid');
  const phrases = triggerIds.map(triggerId => {
    const trigger = triggers.find(row => row.id === triggerId);
    if (trigger?.path !== CHAT_CLIP_PATHS.playedDealer || !validChatClipPredicate(trigger)) throw new TypeError('chat_clip_triggers_changed');
    return trigger.value;
  });
  return { chat: { playedDealerPhrases: normalizeChatPhraseMatches([...new Set(phrases)]) } };
}

const scopeKeys = ['operatorId', 'operatorSlug', 'roomId', 'dealerId', 'packageRevision', 'configVersion', 'personaRevision'];
export function validDealerPlaybackScope(scope) {
  return exact(scope, scopeKeys) && ['operatorId', 'operatorSlug', 'roomId', 'dealerId'].every(key => id(scope[key]))
    && integer(scope.packageRevision) && scope.packageRevision > 0
    && typeof scope.configVersion === 'string' && /^room-config-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(scope.configVersion)
    && hash(scope.personaRevision);
}
// This validates evidence, not authentication. The receiver must recheck this
// exact scope under its room transaction and retain replay protection on consume.
export function validDealerPlaybackCondition(value, { scope, now = Date.now() } = {}) {
  return exact(value, ['schemaVersion', 'source', 'eventId', 'scope', 'textSha256', 'triggerIds', 'issuedAt', 'acknowledgedAt', 'expiresAt'])
    && value.schemaVersion === 1 && value.source === 'dealer-playback-ack' && id(value.eventId) && hash(value.textSha256)
    && validDealerPlaybackScope(value.scope) && (!scope || validDealerPlaybackScope(scope) && scopeKeys.every(key => scope[key] === value.scope[key]))
    && Array.isArray(value.triggerIds) && value.triggerIds.length > 0 && value.triggerIds.length <= CHAT_CLIP_LIMITS.phrases
    && value.triggerIds.every(id) && new Set(value.triggerIds).size === value.triggerIds.length
    && ['issuedAt', 'acknowledgedAt', 'expiresAt'].every(key => integer(value[key])) && integer(now)
    && value.issuedAt <= value.acknowledgedAt && value.acknowledgedAt <= now && now < value.expiresAt
    && value.expiresAt === value.issuedAt + CHAT_CLIP_LIMITS.lifetimeMs;
}
