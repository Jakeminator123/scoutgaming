import { labUrl } from '../lab-url.mjs';

// Ett spelbords spelinställningar (språk och nivå): spara ett utkast och publicera det, bara för det spelbordet
// (room-game-config-api.mjs). Admin skriver på sin väg med administrationens revision; bolaget på partnerns väg
// (partner-table-api.mjs room-settings), som aldrig visar den revisionen. Kvittot prövas lika för båda.
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const revision = id;
const equal = (a,b) => a?.language === b?.language && a?.limitPreset === b?.limitPreset;
export const ROOM_GAME_DEFAULTS = Object.freeze({ language: 'en', limitPreset: 'prive' });
export function validRoomGameConfig(value) {
  return object(value) && Object.keys(value).length === 2 && ['en','sv'].includes(value.language) && ['casual','prive','high'].includes(value.limitPreset);
}
export class RoomGameConfigError extends Error {
  constructor(message, status=0, extra={}) { super(message); this.status=status; this.name='RoomGameConfigError'; Object.assign(this, extra); }
}
// partner: kvittot från partnerns väg saknar administrationens revision.
function receipt(value, context, {partner=false}={}) {
  if (!object(value) || value.ok !== true || value.operatorId !== context.operatorId || value.roomId !== context.roomId
    || !(partner ? value.administrationRevision === undefined : id(value.administrationRevision)) || !Number.isSafeInteger(value.packageRevision) || value.packageRevision < 1
    || !(value.draft === null || object(value.draft) && revision(value.draft.revision) && validRoomGameConfig(value.draft.gameConfig))
    || !(value.published === null || object(value.published) && revision(value.published.configVersion)
      && Number.isSafeInteger(value.published.packageRevision) && value.published.packageRevision > 0
      && validRoomGameConfig(value.published.gameConfig) && value.published.betMs === 20000 && value.published.actionMs === 15000)
    || !object(value.publication) || typeof value.publication.ready !== 'boolean') throw new RoomGameConfigError('Serverns kvitto stämmer inte med spelbordet. Läs in aktuella uppgifter.');
  return value;
}
const MESSAGES = Object.freeze({401:'Logga in igen för att fortsätta.',403:'Du saknar åtkomst till spelbordet.',
  404:'Spelinställningarna är inte tillgängliga för det här spelbordet.',409:'Uppgifterna har ändrats. Läs in aktuella uppgifter; dina fält finns kvar.',
  422:'Valen kan inte publiceras. Kontrollera språk, insatsprofil och spelbordets inspelade material.',503:'Spelinställningarna är tillfälligt otillgängliga.'});
async function send(fetchImpl, url, body, signal) {
  let response;
  try { response = await fetchImpl(url, {method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal,
    headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})}); }
  catch(error) { if(signal?.aborted)throw error; throw new RoomGameConfigError('Svaret kunde inte bekräftas. Läs in aktuella uppgifter innan du försöker igen.'); }
  if (!response.ok) {
    // Ett nej om materialet (422) bär sitt skäl ur en fast lista, aldrig leverantörstext.
    const refused = await response.json().catch(() => null);
    const reason = typeof refused?.materialReason === 'string' && /^native_material_[a-z_]{1,60}$/.test(refused.materialReason) ? { materialReason: refused.materialReason } : {};
    throw new RoomGameConfigError(MESSAGES[response.status] || 'Åtgärden kunde inte bekräftas.',response.status,reason);
  }
  try { return await response.json(); } catch { throw new RoomGameConfigError('Serverns kvitto kunde inte läsas. Läs in aktuella uppgifter.'); }
}
const saved = (next, previous, gameConfig) => {
  if(!next.draft || !equal(next.draft.gameConfig,gameConfig) || next.packageRevision!==previous.packageRevision)throw new RoomGameConfigError('Sparandet kunde inte verifieras. Läs in aktuella uppgifter.');
  return next;
};
const publishedReceipt = (next, previous) => {
  if(next.draft!==null || !next.published || !equal(next.published.gameConfig,previous.draft.gameConfig)
    || next.packageRevision!==previous.packageRevision+1 || next.published.packageRevision!==next.packageRevision
    || next.published.configVersion===previous.published?.configVersion)throw new RoomGameConfigError('Publiceringen kunde inte verifieras. Läs in aktuella uppgifter.');
  return next;
};
const ready = previous => { if(!previous?.draft || !previous.publication.ready)throw new RoomGameConfigError('Spara ett giltigt utkast innan du publicerar.',409); };

export function createRoomGameConfigClient({fetchImpl=fetch}={}) {
  async function call(context, body, signal) {
    if (!id(context?.roomId) || !id(context?.operatorId)) throw new RoomGameConfigError('Välj ett registrerat spelbord.');
    const endpoint = labUrl('/api/admin/room-game-config');
    return receipt(await send(fetchImpl, body ? endpoint : endpoint+'?'+new URLSearchParams(context), body, signal), context);
  }
  return {
    read(context,{signal}={}) { return call(context,null,signal); },
    async save(context, previous, gameConfig, {signal}={}) {
      if(!validRoomGameConfig(gameConfig))throw new RoomGameConfigError('Välj ett giltigt språk och en insatsprofil.',422);
      const next=saved(await call(context,{action:'save-draft',...context,expectedAdministrationRevision:previous.administrationRevision,
        expectedPackageRevision:previous.packageRevision,gameConfig},signal),previous,gameConfig);
      if(next.administrationRevision===previous.administrationRevision)throw new RoomGameConfigError('Sparandet kunde inte verifieras. Läs in aktuella uppgifter.');
      return next;
    },
    async publish(context, previous,{signal}={}) {
      ready(previous);
      return publishedReceipt(await call(context,{action:'publish',...context,expectedAdministrationRevision:previous.administrationRevision,
        expectedPackageRevision:previous.packageRevision,expectedDraftRevision:previous.draft.revision},signal),previous);
    },
  };
}

/**
 * Bolagets egen väg (Partnerportalen): samma utkast och publicering, med bolaget ur sessionen och `?operator=<slug>`.
 * Det bolaget får välja prövar servern mot tilldelningen. previous är { packageRevision, draft } ur tilldelningens läsning
 * (spelbordets settings.draft) eller ett tidigare kvitto.
 */
export function createPartnerRoomSettingsClient({apiBase='/admin-app/api/partner', operatorSlug, fetchImpl=fetch}={}) {
  const url = `${apiBase}/room-settings?operator=${encodeURIComponent(operatorSlug ?? '')}`;
  async function call(context, body, signal) {
    if (!id(context?.roomId) || !id(context?.operatorId) || typeof operatorSlug !== 'string' || !operatorSlug) throw new RoomGameConfigError('Välj ett registrerat spelbord.');
    return receipt(await send(fetchImpl, url, body, signal), context, {partner:true});
  }
  return {
    async save(context, previous, gameConfig, {signal}={}) {
      if(!validRoomGameConfig(gameConfig))throw new RoomGameConfigError('Välj ett giltigt språk och en insatsprofil.',422);
      return saved(await call(context,{action:'save-draft',roomId:context.roomId,expectedPackageRevision:previous.packageRevision,
        expectedDraftRevision:previous.draft?.revision??null,gameConfig},signal),previous,gameConfig);
    },
    async publish(context, previous,{signal}={}) {
      ready(previous);
      return publishedReceipt(await call(context,{action:'publish',roomId:context.roomId,expectedPackageRevision:previous.packageRevision,
        expectedDraftRevision:previous.draft.revision},signal),previous);
    },
  };
}
