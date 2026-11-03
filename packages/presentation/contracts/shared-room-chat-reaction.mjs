// A server-selected silent reaction. Names never grant access to a media version.
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
export const CHAT_REACTION_QUERY = '?chat-reactions=1';
// Old motors ignore this media-type parameter while accepting the same JSON body.
export const CHAT_REACTION_ACCEPT = 'application/x-ndjson; chat-reactions=1';
export const chatReactionRound = snapshot => snapshot?.roundId ?? 'window:' + snapshot?.windowId;
export function validChatReaction(value) {
  const context = value?.presentationContext;
  return Boolean(exact(value, ['requestId','videoId','sha256','presentationContext','configVersion','windowId','roundRevision','expiresAt'])
    && /^q-[a-f0-9]{24}$/.test(value.requestId) && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.videoId)
    && /^[a-f0-9]{64}$/.test(value.sha256) && id(value.configVersion) && id(value.windowId)
    && typeof value.roundRevision === 'string' && value.roundRevision.length > 0 && value.roundRevision.length <= 200
    && Number.isSafeInteger(value.expiresAt) && value.expiresAt > 0
    && exact(context, ['operatorSlug','roomId','packageRevision','dealerId'])
    && ['operatorSlug','roomId','dealerId'].every(key => typeof context[key] === 'string' && /^[a-z0-9_-]{1,128}$/.test(context[key]))
    && Number.isSafeInteger(context.packageRevision) && context.packageRevision > 0);
}
export function currentChatReaction(value, snapshot, context, now = Date.now()) {
  return validChatReaction(value) && snapshot?.roomId === context?.roomId
    && Object.keys(value.presentationContext).every(key => value.presentationContext[key] === context[key])
    && value.configVersion === snapshot.configVersion && value.windowId === snapshot.windowId
    && value.roundRevision === chatReactionRound(snapshot) && value.expiresAt > now && value.expiresAt <= now + 30000;
}
