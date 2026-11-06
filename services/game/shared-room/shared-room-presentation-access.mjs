import { createHash } from 'node:crypto';
import { cloneStudioJson, canonicalStudioJson } from '../../../packages/studio-registry/server/storage-contract.mjs';
import { validateRoomGameMaterial } from '../../../packages/presentation/contracts/room-game-config.mjs';
import { isActiveDealerId } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import { isOperatorSlug } from '../../../packages/navigation/operator-slug.mjs';
import { assertSharedPostgresOwner } from '../../../packages/storage/server/postgres-transaction-context.mjs';
import { createActiveRoomPresentationContext } from './shared-room-presentation-context.mjs';
import { revalidatePrivateMedia } from '../../../packages/studio-registry/server/private-media-revalidation.mjs';

const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const roomId = value => typeof value === 'string' && /^[a-z0-9_-]{1,128}$/.test(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const fail = (code = 'shared_room_presentation_unavailable', statusCode = 503) => { throw Object.assign(new Error(code), { code, statusCode }); };
const stale = () => fail('shared_room_presentation_stale', 409);
const denied = () => fail('shared_room_presentation_forbidden', 403);
const digest = value => createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
const abort = signal => signal.throwIfAborted();
const mediaId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

// Read grants for clip and layer bytes. Production 5 Nov 2026: every presentation read then passed the scope lock and
// twice the global serialized lock (repository.mjs, lock_timeout 3 s), and the 2-3 s of that, not the 0.4 s of Blob
// reading, decided each clip's time; four clips at once gave two 503s. A full read of the active room (binding,
// config, clip or layer) that passes both captures grants that player session, for GRANT_MS and never past the
// session's expiry, exactly the clips and layers that config serves. A grant names immutable bytes of one package
// revision. The server's sign-in gate still checks the session on every request; the grant moves no room,
// wallet, round or window state. Only a key derived from the session token is kept, never the token.
// The same grant also answers POST select and the config read (production 5 Nov 2026: select took 4-7 s and config
// 3.4-3.7 s through the same two captures, so a gesture began seconds into its plan). The granting read keeps what it
// captured of the active config (frozen package, config, current availability and authority); identical captures
// share one copy, at most CONTEXT_LIMIT of them. Select checks the requested line against the room's accepted public
// presentation, which the receiver serves every socket without a lock; no room, seat, round, window, wallet or
// deadline state is read. The binding read (reuseGrant) may also answer from the session's latest grant for the room,
// but only when that grant names exactly the expected config and window and the room's committed row (one unlocked
// read) still has both: it confirms the room's current window as the full read does.
// Production 5-6 Nov 2026: 81 % of the app role's database time was lock waits (docs/plans/PRESTANDA-1106.md), and the
// binding took 2.8 s at p50 through two captures under G. Each capture is therefore a shared read snapshot
// (repository sharedTransaction snapshot:true: REPEATABLE READ READ ONLY, no G, scope, room, audit lock or row lock).
// A capture sees one committed state; a write committed between the two captures changes the second fingerprint
// and the read answers stale (or forbidden) exactly as under the locks. A write still in flight at the second capture
// is not waited for: the read is consistent as of that capture, like the receiver's unlocked socket reads.
const GRANT_MS = 60000, GRANT_LIMIT = 1024, CONTEXT_LIMIT = 16;
const sessionToken = request => /(?:^|;\s*)player_session=([a-f0-9]{64})(?:;|$)/.exec(request?.headers?.get?.('cookie') ?? '')?.[1] ?? null;
const grantKey = (token, actorId, context) => digest({ session: createHash('sha256').update(token).digest('hex'), actorId,
  operatorSlug: context?.operatorSlug ?? null, roomId: context?.roomId ?? null, packageRevision: context?.packageRevision ?? null });
// The session's latest grant for a room, for a read that names no context (the binding).
const roomGrantKey = (token, actorId, roomId) => digest({ session: createHash('sha256').update(token).digest('hex'), actorId, roomId, latest: true });

function inputOf(body) {
  let copy;
  try { copy = cloneStudioJson(body, { maxBytes: 16384 }); } catch { fail('shared_room_presentation_invalid', 400); }
  if (!object(copy)) fail('shared_room_presentation_invalid', 400);
  const keys = ['dealerId', 'mode', 'version', 'event', 'presentationContext', 'sharedRoom'];
  if (Object.hasOwn(copy, 'shoeTransitions')) keys.push('shoeTransitions');
  const shared = copy.sharedRoom, context = copy.presentationContext;
  if (!exact(copy, keys) || !isActiveDealerId(copy.dealerId) || !['off', 'rules', 'random', 'shadow', 'active'].includes(copy.mode)
    || !integer(copy.version) || copy.version < 1 || !object(copy.event)
    || !exact(shared, ['roomId', 'ver', 'talkId']) || !roomId(shared.roomId) || shared.ver !== copy.version || !id(shared.talkId)
    || !exact(context, ['operatorSlug', 'roomId', 'packageRevision', 'dealerId']) || !isOperatorSlug(context.operatorSlug)
    || context.roomId !== shared.roomId || context.dealerId !== copy.dealerId || !integer(context.packageRevision) || context.packageRevision < 1
    || Object.hasOwn(copy, 'shoeTransitions') && typeof copy.shoeTransitions !== 'boolean') fail('shared_room_presentation_invalid', 400);
  return freeze(copy);
}

function committedEvent(requested, published) {
  let matches;
  if (requested.type === 'speak' && typeof requested.line === 'string' && /^[a-z]{2,40}$/.test(requested.line)) {
    matches = published.filter(event => event.type === 'speak' && event.line === requested.line);
  } else if (['deal', 'reveal'].includes(requested.type) && integer(requested.shoeDraw)) {
    matches = published.filter(event => event.type === requested.type && event.shoeDraw === requested.shoeDraw
      && event.to === requested.to && (requested.type === 'reveal' || event.box === requested.box));
  } else if (requested.type === 'turn' && integer(requested.box) && integer(requested.handIndex)) {
    matches = published.filter(event => event.type === 'turn' && event.box === requested.box && event.handIndex === requested.handIndex);
  } else if (requested.type === 'settle') matches = published.filter(event => event.type === 'settle');
  if (matches?.length !== 1) stale();
  return matches[0];
}

/** Captures authority twice around unlocked media/Director work, each capture in its own shared read snapshot.
 * The selection callback receives no session, writer, SQL client or unprojected game state.
 */
export function createSharedRoomPresentationAccess({ access, repository, withSnapshotRead, readPresentationSnapshot, readCommittedPresentation = null,
  readCommittedRoom = null,
  privateMedia = async () => fail(), createContext = createActiveRoomPresentationContext,
  timeoutMs = 15000, maxResultBytes = 256 * 1024, now = Date.now, grantMs = GRANT_MS, grantLimit = GRANT_LIMIT, contextLimit = CONTEXT_LIMIT } = {}) {
  if (typeof access?.authorize !== 'function' || typeof access?.revalidateLocked !== 'function'
    || typeof access?.readPresentationContextLocked !== 'function' || typeof createContext !== 'function' || typeof privateMedia !== 'function'
    || typeof repository?.sharedTransaction !== 'function' || typeof withSnapshotRead !== 'function' || typeof readPresentationSnapshot !== 'function'
    || readCommittedPresentation !== null && typeof readCommittedPresentation !== 'function'
    || readCommittedRoom !== null && typeof readCommittedRoom !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000
    || !Number.isSafeInteger(maxResultBytes) || maxResultBytes < 1 || maxResultBytes > 1024 * 1024
    || typeof now !== 'function' || !Number.isSafeInteger(grantMs) || grantMs < 0 || grantMs > 300000
    || !Number.isSafeInteger(grantLimit) || grantLimit < 0 || grantLimit > 65536
    || !Number.isSafeInteger(contextLimit) || contextLimit < 0 || contextLimit > 1024) throw new TypeError('Explicit shared presentation ports required');
  const grants = new Map(), contexts = new Map(), roomGrants = new Map();

  // A frozen capture of the active config, shared by identical captures (see CONTEXT_LIMIT).
  function keep(captured) {
    if (!contextLimit || !object(captured?.config) || !object(captured.context) || !object(captured.saved)) return null;
    const key = digest({ config: captured.config, context: captured.context, availability: captured.availability ?? null,
      authority: captured.authority ?? null, roomAuthority: captured.saved.roomAuthorityPackage?.revision ?? null });
    contexts.delete(key); contexts.set(key, captured);
    while (contexts.size > contextLimit) contexts.delete(contexts.keys().next().value);
    return key;
  }
  // After both captures agreed: the session's grant for this config's exact clips and layers (see GRANT_MS).
  async function remember({ binding, frozenDealerContext, request, captured }) {
    const token = sessionToken(request);
    if (!grantMs || !grantLimit || !token || typeof frozenDealerContext?.grantable !== 'function') return;
    const value = await frozenDealerContext.grantable(), context = value?.context;
    if (!object(context) || context.roomId !== binding.roomId || !isOperatorSlug(context.operatorSlug) || !integer(context.packageRevision)
      || !isActiveDealerId(context.dealerId)) return;
    const rows = list => new Map(list.filter(row => mediaId(row?.id) && /^[a-f0-9]{64}$/.test(row.sha256 ?? '')).map(row => [row.id, freeze({ ...row })]));
    const key = grantKey(token, binding.actorId, context);
    // The captured config must be the granted one: same room, company, revision and dealer.
    const kept = captured?.context && digest(captured.context.context) === digest(context) && captured.context.config?.roomId === binding.roomId
      && captured.context.config.operatorId === binding.operatorId ? keep(captured.context) : null;
    // A select's capture names no window; the same capture keeps the window an earlier read confirmed.
    const previous = grants.get(key), windowId = typeof captured?.value?.windowId === 'string' ? captured.value.windowId
      : kept && previous?.contextKey === kept ? previous.windowId : null;
    grants.delete(key);
    grants.set(key, freeze({ dealerId: context.dealerId, expiresAt: Math.min(now() + grantMs, binding.expiresAt),
      media: rows(value.media ?? []), assets: rows(value.assets ?? []), operatorId: binding.operatorId, packageRevision: binding.packageRevision,
      windowId, contextKey: kept }));
    while (grants.size > grantLimit) grants.delete(grants.keys().next().value);
    const room = roomGrantKey(token, binding.actorId, binding.roomId);
    roomGrants.delete(room); roomGrants.set(room, key);
    while (roomGrants.size > grantLimit) roomGrants.delete(roomGrants.keys().next().value);
  }
  // The session's current grant for this context, or null.
  function grantFor(request, playerId, requested) {
    const token = grantMs ? sessionToken(request) : null, key = token ? grantKey(token, playerId, requested) : null;
    let grant = key ? grants.get(key) : null;
    if (grant && grant.expiresAt <= now()) { grants.delete(key); grant = null; }
    return grant ?? null;
  }
  // The session's latest grant for this room (any context), or null.
  function roomGrantFor(request, playerId, room) {
    const token = grantMs ? sessionToken(request) : null, key = token ? roomGrants.get(roomGrantKey(token, playerId, room)) : null;
    let grant = key ? grants.get(key) : null;
    if (grant && grant.expiresAt <= now()) { grants.delete(key); grant = null; }
    return grant ?? null;
  }
  // The granted capture for this dealer's context, or null.
  function grantedCapture(grant, requested) {
    const captured = grant?.dealerId === requested?.dealerId && grant.contextKey ? contexts.get(grant.contextKey) : null;
    return captured && Object.keys(requested).every(key => captured.context[key] === requested[key]) ? captured : null;
  }
  // Selection work for a granted read: no SQL and no lock, with the read's own timeout and cancellation.
  async function unlocked({ request, signal }, work) {
    const controller = new AbortController(), parents = [...new Set([signal, request?.signal].filter(Boolean))];
    if (parents.some(parent => !(parent instanceof AbortSignal))) fail('shared_room_presentation_invalid', 400);
    const relay = () => controller.abort(new DOMException('Presentation cancelled', 'AbortError'));
    for (const parent of parents) parent.addEventListener('abort', relay, { once: true });
    const timer = setTimeout(relay, timeoutMs), active = controller.signal;
    if (parents.some(parent => parent.aborted)) relay();
    let cancel;
    const cancelled = new Promise((_, reject) => { cancel = () => reject(active.reason); active.addEventListener('abort', cancel, { once: true }); });
    try {
      abort(active);
      const selected = await Promise.race([cancelled, Promise.resolve().then(() => { abort(active); return work(active); })]);
      abort(active);
      let detached;
      try { detached = freeze(cloneStudioJson(selected, { maxBytes: maxResultBytes })); } catch { fail(); }
      return cloneStudioJson(detached, { maxBytes: maxResultBytes });
    } finally {
      active.removeEventListener('abort', cancel); clearTimeout(timer);
      for (const parent of parents) parent.removeEventListener('abort', relay);
    }
  }

  async function leased({ request, playerId, signal, roomId: selectedRoom }, captureState, selectFrozen, allowResponse = false, grant = null) {
    // An outer owner would retain its locks while the selector runs. Refuse
    // nesting before authentication rather than silently extending that lease.
    assertSharedPostgresOwner();
    if (typeof selectFrozen !== 'function' || !id(playerId) || !roomId(selectedRoom)) fail('shared_room_presentation_invalid', 400);
    const controller = new AbortController(), parents = [...new Set([signal, request?.signal].filter(Boolean))];
    if (parents.some(parent => !(parent instanceof AbortSignal))) fail('shared_room_presentation_invalid', 400);
    const relay = () => controller.abort(new DOMException('Presentation cancelled', 'AbortError'));
    for (const parent of parents) parent.addEventListener('abort', relay, { once: true });
    const timer = setTimeout(relay, timeoutMs);
    const active = controller.signal;
    if (parents.some(parent => parent.aborted)) relay();
    let response;
    try {
      abort(active);
      const binding = freeze(cloneStudioJson(await access.authorize(request, { roomId: selectedRoom, signal: active })));
      abort(active);
      if (!object(binding) || binding.actorId !== playerId || binding.roomId !== selectedRoom || !id(binding.operatorId)
        || !id(binding.sessionId) || !integer(binding.expiresAt) || !integer(binding.packageRevision) || binding.packageRevision < 1) denied();
      const authority = digest(binding);
      // One shared read snapshot per capture: no G/S/R/P/A and no row lock (see GRANT_MS above).
      async function capture(after) {
        abort(active);
        return repository.sharedTransaction(() => withSnapshotRead({ rooms: [binding.roomId], players: [binding.actorId] }, async reader => {
          abort(active);
          const fresh = await access.revalidateLocked(binding, { signal: active, snapshot: true }); abort(active);
          if (digest(fresh) !== authority) denied();
          const captured = await captureState(reader, binding, active); abort(active);
          const fingerprint = digest({ binding: fresh, state: captured.state });
          const value = freeze(cloneStudioJson(captured.value));
          abort(active);
          const result = after ? after({ value, fingerprint }) : { value, fingerprint, context: freeze(cloneStudioJson(captured.context,{maxBytes:16*1024*1024})) };
          abort(active); return result;
        }), { snapshot: true });
      }
      const first = await capture(); abort(active); assertSharedPostgresOwner();
      const frozenDealerContext = createContext({...first.context,privateMedia,signal:active,request});
      let cancelSelection;
      const cancelled = new Promise((_, reject) => { cancelSelection = () => reject(active.reason); active.addEventListener('abort', cancelSelection, { once: true }); });
      let selected;
      try {
        const work = Promise.resolve().then(() => { abort(active); return selectFrozen(first.value, { signal: active, frozenDealerContext }); });
        // A provider may finish after cancellation. Never leave its unread
        // private response stream alive after the request loses its lease.
        work.then(value => { if (active.aborted && value instanceof Response) value.body?.cancel().catch(()=>{}); },()=>{});
        selected = await Promise.race([cancelled, work]);
        // Abort can land after work's reaction but before this continuation.
        // Own the stream before any abort/shape check can throw it away.
        if(selected instanceof Response)response=selected;
      } finally { active.removeEventListener('abort', cancelSelection); }
      abort(active);
      // Detach any callback-owned aliases immediately; serialize again inside
      // the final transaction so no malformed result can pass its commit.
      let detached;
      if (allowResponse && selected instanceof Response) {
        response = new Response(selected.body,{status:selected.status,statusText:selected.statusText,headers:selected.headers});
      } else try { detached = freeze(cloneStudioJson(selected, { maxBytes: maxResultBytes })); } catch { fail(); }
      const result = await capture(second => {
        if (first.fingerprint !== second.fingerprint) stale();
        return response ?? cloneStudioJson(detached, { maxBytes: maxResultBytes });
      });
      abort(active);
      // A grant is an optimization: failing to derive one never fails this read.
      if (grant) try { await grant({ binding, frozenDealerContext, request, captured: first }); } catch {}
      return result;
    } catch(error) {
      if(response?.body)try{await response.body.cancel();}catch{}
      throw error;
    } finally {
      clearTimeout(timer);
      for (const parent of parents) parent.removeEventListener('abort', relay);
    }
  }
  // POST select within the session's grant: the same checks as the locked capture below, on the granted capture and
  // the receiver's accepted presentation. Anything else (no grant, another config, version or line) is undefined,
  // and the locked read answers it as before.
  async function grantedReceipt(args, input, selectFrozen) {
    if (!readCommittedPresentation || typeof selectFrozen !== 'function' || !id(args.playerId)) return undefined;
    const room = input.sharedRoom.roomId, grant = grantFor(args.request, args.playerId, input.presentationContext);
    const captured = grantedCapture(grant, input.presentationContext), config = captured?.config;
    if (!config || digest(captured.context) !== digest(input.presentationContext) || captured.context.roomId !== room) return undefined;
    let presentation;
    try { presentation = await readCommittedPresentation(room); } catch { return undefined; }
    if (!presentation || presentation.roomId !== room || presentation.status !== 'ready' || presentation.ver !== input.sharedRoom.ver
      || presentation.talkId !== input.sharedRoom.talkId || presentation.configVersion !== config.configVersion
      || !id(presentation.configVersion) || !id(presentation.windowId) || !Array.isArray(presentation.events) || presentation.events.length > 128) return undefined;
    if (config.roomId !== room || config.operatorId !== grant.operatorId || !['en', 'sv'].includes(config.language) || config.language !== presentation.language
      || !integer(config.packageRevision) || config.packageRevision < 1 || config.packageRevision > grant.packageRevision) return undefined;
    let material, sourceEvent;
    try { material = validateRoomGameMaterial(config.material, { dealerId: input.dealerId, language: config.language }); } catch { return undefined; }
    if (config.leadMs !== material.leadMs || config.cardMs !== material.cardMs) return undefined;
    const published = cloneStudioJson(presentation.events).map(event => event.type === 'deal' && event.faceDown ? { ...event, card: null } : event);
    try { sourceEvent = committedEvent(input.event, published); } catch { return undefined; }
    const value = freeze(cloneStudioJson({ sourceEvent, published, material, configVersion: config.configVersion, version: presentation.ver,
      ...(Object.hasOwn(presentation, 'filmedChoices') ? { filmedChoices: cloneStudioJson(presentation.filmedChoices) } : {}),
      roomId: room, talkId: presentation.talkId, language: config.language, presentationContext: captured.context,
      ...(Number.isFinite(presentation.startAt) ? { publishedAt: presentation.startAt } : {}), operatorId: grant.operatorId, packageRevision: config.packageRevision }));
    return unlocked(args, active => selectFrozen(value, { signal: active,
      frozenDealerContext: createContext({ ...captured, privateMedia, signal: active, request: args.request }) }));
  }
  async function withSharedCommittedReceipt(args = {}, selectFrozen) {
    const input = inputOf(args.body);
    const granted = await grantedReceipt(args, input, selectFrozen);
    if (granted !== undefined) return granted;
    return leased({...args,roomId:input.sharedRoom.roomId},async(reader,binding,active)=>{
      const room = await reader.room(binding.roomId); abort(active);
      const presentation = await readPresentationSnapshot(binding.roomId); abort(active);
      if (!room || !presentation || room.roomId !== binding.roomId || presentation.roomId !== binding.roomId || presentation.status !== 'ready'
        || presentation.ver !== input.sharedRoom.ver || presentation.talkId !== input.sharedRoom.talkId || room.presentationVer !== presentation.ver
        || room.configVersion !== presentation.configVersion || room.windowId !== presentation.windowId
        || !id(presentation.configVersion) || !id(presentation.windowId) || !Array.isArray(presentation.events) || presentation.events.length > 128) stale();
      const config = await reader.config(binding.roomId, room.configVersion); abort(active);
      if (!config || config.configVersion !== room.configVersion || config.roomId !== binding.roomId || config.operatorId !== binding.operatorId
        || !['en', 'sv'].includes(config.language) || config.language !== presentation.language
        || !integer(config.packageRevision) || config.packageRevision < 1 || config.packageRevision > binding.packageRevision) stale();
      let material;
      try { material = validateRoomGameMaterial(config.material, { dealerId: input.dealerId, language: config.language }); } catch { stale(); }
      if (config.leadMs !== material.leadMs || config.cardMs !== material.cardMs) stale();
      const context = await access.readPresentationContextLocked(binding,{configVersion:room.configVersion,signal:active,snapshot:true}); abort(active);
      if(digest(context.config)!==digest(config)||digest(context.context)!==digest(input.presentationContext))stale();
      const published = cloneStudioJson(presentation.events).map(event => event.type === 'deal' && event.faceDown ? { ...event, card: null } : event);
      const sourceEvent = committedEvent(input.event, published);
      return {context,state:{presentation,config,context},value:{sourceEvent,published,material,configVersion:config.configVersion,version:presentation.ver,
        ...(Object.hasOwn(presentation,'filmedChoices')?{filmedChoices:cloneStudioJson(presentation.filmedChoices)}:{}),
        roomId:binding.roomId,talkId:presentation.talkId,language:config.language,presentationContext:context.context,
        ...(Number.isFinite(presentation.startAt)?{publishedAt:presentation.startAt}:{}),operatorId:binding.operatorId,packageRevision:config.packageRevision}};
    },selectFrozen,false,remember);
  }
  async function withActiveRoomPresentation(args = {}, selectFrozen) {
    const expected=args.expected==null?null:cloneStudioJson(args.expected),requested=args.presentationContext==null?null:cloneStudioJson(args.presentationContext);
    if(expected&&(!exact(expected,['configVersion','windowId'])||!id(expected.configVersion)||!id(expected.windowId)))fail('shared_room_presentation_invalid',400);
    if(requested&&(!exact(requested,['operatorSlug','roomId','packageRevision',...(Object.hasOwn(requested,'dealerId')?['dealerId']:[])])
      ||!isOperatorSlug(requested.operatorSlug)||requested.roomId!==args.roomId||!integer(requested.packageRevision)||requested.packageRevision<1
      ||Object.hasOwn(requested,'dealerId')&&!isActiveDealerId(requested.dealerId)))fail('shared_room_presentation_invalid',400);
    // The config read (reuseGrant) within the session's grant answers from the granted capture: the same value the
    // locked read builds, without room state. Only a grant from a read that confirmed the room's window serves it.
    // The binding read (reuseGrant with expected) uses the session's latest grant for the room, only when it names
    // exactly the expected config and window and the room's committed row (one unlocked read) still has both.
    const bindingGrant=args.reuseGrant===true&&expected&&!requested&&readCommittedRoom!==null;
    if((bindingGrant||args.reuseGrant===true&&!expected&&requested&&Object.hasOwn(requested,'dealerId'))&&typeof selectFrozen==='function'&&id(args.playerId)) {
      let grant,captured;
      if(bindingGrant) {
        grant=roomGrantFor(args.request,args.playerId,args.roomId);
        captured=grant?.contextKey?contexts.get(grant.contextKey):null;
        if(captured&&(captured.context?.roomId!==args.roomId||captured.context.dealerId!==grant.dealerId||grant.windowId!==expected.windowId
          ||captured.config?.configVersion!==expected.configVersion))captured=null;
        if(captured) {
          let room=null;
          try { room=await readCommittedRoom(args.roomId); } catch { room=null; }
          if(room?.roomId!==args.roomId||room.configVersion!==expected.configVersion||room.windowId!==expected.windowId)captured=null;
        }
      } else { grant=grantFor(args.request,args.playerId,requested);captured=grantedCapture(grant,requested); }
      const config=captured?.config;
      let filmedMaterial,usable=Boolean(config&&typeof grant.windowId==='string'&&config.roomId===args.roomId&&config.operatorId===grant.operatorId&&id(config.configVersion));
      if(usable&&config.material?.revision?.startsWith('native-film-v2-')) {
        try { filmedMaterial=validateRoomGameMaterial(config.material,{dealerId:captured.context.dealerId,language:config.language}); } catch { usable=false; }
        if(filmedMaterial&&(config.leadMs!==filmedMaterial.leadMs||config.cardMs!==filmedMaterial.cardMs))usable=false;
      }
      if(usable) {
        const value=freeze(cloneStudioJson({roomId:args.roomId,configVersion:config.configVersion,windowId:grant.windowId,
          presentationContext:captured.context,operatorId:grant.operatorId,packageRevision:config.packageRevision,...(filmedMaterial?{filmedMaterial}:{})}));
        return unlocked(args,active=>selectFrozen(value,{signal:active,frozenDealerContext:createContext({...captured,privateMedia,signal:active,request:args.request})}));
      }
    }
    return leased(args,async(reader,binding,active)=>{
      const room=await reader.room(binding.roomId);abort(active);
      if(room&&(room.roomId!==binding.roomId||!id(room.configVersion)||!id(room.windowId)||room.windowId==='unopened'))stale();
      const context=await access.readPresentationContextLocked(binding,{configVersion:room?.configVersion??null,signal:active,snapshot:true});abort(active);
      const config=context.config,windowId=room?.windowId??'unopened';
      if(!config||config.roomId!==binding.roomId||config.operatorId!==binding.operatorId||!id(config.configVersion)
        ||room&&config.configVersion!==room.configVersion)stale();
      if(expected&&(expected.configVersion!==config.configVersion||expected.windowId!==windowId))stale();
      if(requested&&Object.keys(requested).some(key=>context.context[key]!==requested[key]))stale();
      let filmedMaterial;
      if(config.material?.revision?.startsWith('native-film-v2-')) {
        try { filmedMaterial=validateRoomGameMaterial(config.material,{dealerId:context.context.dealerId,language:config.language}); } catch { stale(); }
        if(config.leadMs!==filmedMaterial.leadMs||config.cardMs!==filmedMaterial.cardMs)stale();
      }
      return {context,state:{windowId,context},value:{roomId:binding.roomId,configVersion:config.configVersion,windowId,
        presentationContext:context.context,operatorId:binding.operatorId,packageRevision:config.packageRevision,
        ...(filmedMaterial?{filmedMaterial}:{})}};
    },selectFrozen,true,remember);
  }
  // A clip (kind video, the room-video route) or layer (kind layer, room-layers) of the active config. With the
  // session's current grant for this exact package revision the bytes are read without SQL, outside every lock,
  // through the same verified private reader and cache headers; otherwise the full two-capture read runs (and grants).
  async function withRoomMedia(args = {}) {
    const { request, playerId, signal, roomId: selectedRoom, presentationContext: requested, kind, mediaId: wanted } = args;
    if (!['video', 'layer'].includes(kind) || !id(playerId) || !roomId(selectedRoom) || !mediaId(wanted) || !object(requested)
      || requested.roomId !== selectedRoom || kind === 'video' && !isActiveDealerId(requested.dealerId)) fail('shared_room_presentation_invalid', 400);
    const grant = grantFor(request, playerId, requested);
    const record = kind === 'video' ? grant?.dealerId === requested.dealerId ? grant.media.get(wanted) : null : grant?.assets.get(wanted);
    if (!record) {
      const { kind: _kind, mediaId: _media, ...read } = args;
      return withActiveRoomPresentation(read, (_capture, { frozenDealerContext }) =>
        kind === 'video' ? frozenDealerContext.response() : frozenDealerContext.layerResponse());
    }
    if (!['GET', 'HEAD'].includes(request.method)) fail('shared_room_presentation_invalid', 400);
    const parents = [...new Set([signal, request.signal].filter(Boolean))];
    const active = parents.length > 1 ? AbortSignal.any(parents) : parents[0];
    active?.throwIfAborted();
    const { pathname, sha256, size, contentType } = record;
    const media = await privateMedia({ provider: 'vercel-blob', pathname, sha256, size, contentType }, new Request(request, active ? { signal: active } : {}));
    if (active?.aborted) { try { await media.body?.cancel(); } catch {} active.throwIfAborted(); }
    // Same headers as the full read: a room-video file is immutable, a layer revalidates (shared-room-presentation-context.mjs).
    return revalidatePrivateMedia(media, request, sha256, { immutable: kind === 'video' });
  }
  return Object.freeze({ withSharedCommittedReceipt, withActiveRoomPresentation, withRoomMedia });
}
