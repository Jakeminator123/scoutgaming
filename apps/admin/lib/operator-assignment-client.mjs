// Bolag › Tilldelat: Admins fält för bolagets `assignment` (allow, insatsprofiler
// och språk). Publiceras som en ny paketrevision genom paketets vanliga väg
// (POST operator-package med CAS; kombinerat urval/tilldelning skrivs atomiskt).
// Servern avgör allt: fältet erbjuder bara det miljön ger bolaget och
// skickar ändå hela tilldelningen, som servern validerar igen.
import { publishOperatorPackage, publishedPackageMessage, verifiedPackageRevision, PACKAGE_RECEIPT_MISMATCH, PACKAGE_UNCONFIRMED, packagePublishError } from './operator-package-client.mjs';

export const ASSIGNMENT_ALLOW_KEYS = Object.freeze(['dealer', 'tableAsset', 'background', 'language', 'limit', 'pause']);
export const ASSIGNMENT_LAYER_KEYS = Object.freeze(['dealer', 'tableAsset', 'background']);
export const ASSIGNMENT_LABELS = Object.freeze({
  dealer: 'Dealer', tableAsset: 'Bordsgrafik', background: 'Bakgrund',
  language: 'Bordsspråk', limit: 'Insatsprofil', pause: 'Pausa och öppna spelbord',
  casual: 'Casual', prive: 'Privé', high: 'High', sv: 'Svenska', en: 'Engelska',
});
const label = id => ASSIGNMENT_LABELS[id] ?? id;
export { label as assignmentLabel };

/**
 * Utkastet ur katalogens tilldelning (design-preview-catalog.mjs → adminAssignmentView). Admins listor
 * (dealers, bakgrunder, bord; `view.lists`) följer med oförändrade, så att en sparning här inte tar bort dem.
 */
export function assignmentDraft(view) {
  const lists = view?.lists && typeof view.lists === 'object' ? Object.fromEntries(Object.entries(view.lists)
    .filter(([, ids]) => Array.isArray(ids)).map(([list, ids]) => [list, [...ids]])) : {};
  return {
    allow: Object.fromEntries(ASSIGNMENT_ALLOW_KEYS.map(key => [key, view?.allow?.[key] === true])),
    limitPresets: [...(view?.limitPresets ?? [])],
    languages: [...(view?.languages ?? [])],
    ...(Object.keys(lists).length ? { lists } : {}),
  };
}
// Det tilldelningen skickas som: allow, insatsprofiler, språk och listorna som de står.
const assignmentBody = draft => ({ allow: { ...draft.allow }, limitPresets: [...draft.limitPresets], languages: [...draft.languages],
  ...Object.fromEntries(Object.entries(draft.lists ?? {}).map(([list, ids]) => [list, [...ids]])) });

// Ett lager som miljön inte ger bolaget kan inte låsas upp här (servern nekar också).
export const allowLocked = (view, key) => ASSIGNMENT_LAYER_KEYS.includes(key) && view?.adjustable?.[key] !== true;

export function toggleAllow(draft, key, on) {
  return { ...draft, allow: { ...draft.allow, [key]: on === true } };
}
export function toggleListItem(draft, list, id, on, order = []) {
  const next = on ? [...new Set([...draft[list], id])] : draft[list].filter(item => item !== id);
  return { ...draft, [list]: order.length ? order.filter(item => next.includes(item)) : next };
}

const canonical = draft => JSON.stringify({ allow: ASSIGNMENT_ALLOW_KEYS.map(key => draft.allow[key] === true),
  limitPresets: [...draft.limitPresets].sort(), languages: [...draft.languages].sort(),
  lists: Object.keys(draft.lists ?? {}).sort().map(list => [list, draft.lists[list]]) });
export const assignmentDirty = (view, draft) => canonical(assignmentDraft(view)) !== canonical(draft);

// Det som stoppar publiceringen innan något skickas.
export function assignmentProblem(view, draft) {
  if (!view) return 'Bolaget har ingen publicerad miljö ännu. Tilldela en miljö och publicera först.';
  if (ASSIGNMENT_LAYER_KEYS.some(key => draft.allow[key] && allowLocked(view, key))) return 'Ett val som miljön inte ger bolaget kan inte låsas upp.';
  if (draft.allow.limit && !draft.limitPresets.length) return 'Välj minst en insatsprofil när insatsprofilen är upplåst.';
  if (draft.allow.language && !draft.languages.length) return 'Välj minst ett språk när bordsspråket är upplåst.';
  return '';
}

const LIST_LABELS = Object.freeze({ dealers: 'Dealerlistan', backgrounds: 'Bakgrundslistan', tables: 'Bordslistan' });
const LIST_REASONS = Object.freeze({ unknown: 'finns inte i biblioteket', role: 'har fel roll', duplicate: 'står två gånger', 'too-many': 'har fler än 32',
  'not-list': 'är ingen lista', 'not-image': 'är ingen bild', 'in-use': 'används av ett spelbord', 'no-scene': 'har ingen scen hos bolaget' });
export function assignmentPublishError(status, payload = null) {
  if (status === 403) return 'Du saknar rätt att ändra bolagets tilldelning. Inget publicerades.';
  if (status === 409) return 'Bolagets publicerade version har ändrats sedan du läste den. Inget publicerades; läs in bolaget igen.';
  // Ett nekat listval (partner-assignment.mjs assignmentInvalidBody) namnger listan, id:t och skälet.
  if (status === 422 && payload?.code === 'assignment_invalid' && payload.reason === 'too-large')
    return 'Tilldelningen godtogs inte: listorna ryms inte i bolagets publicering. Inget publicerades.';
  if (status === 422 && payload?.code === 'assignment_invalid' && LIST_LABELS[payload.field] && LIST_REASONS[payload.reason])
    return `Tilldelningen godtogs inte: ${LIST_LABELS[payload.field]}${payload.id ? ` (${payload.id})` : ''} ${LIST_REASONS[payload.reason]}. Inget publicerades.`;
  if (status === 422) return 'Tilldelningen godtogs inte: ett val går utöver miljön eller saknar alternativ. Inget publicerades.';
  if (status === 404) return 'Bolaget eller dess publicerade version finns inte längre. Inget publicerades.';
  return 'Publiceringen gick inte igenom. Inget publicerades.';
}

// Ett nekat listval (partner-assignment.mjs assignmentInvalidBody) som sidan kan säga med egna ord.
const refusalOf = payload => payload?.code === 'assignment_invalid'
  ? { field: payload.field ?? null, id: payload.id ?? null, reason: payload.reason ?? null, ...(payload.roomId ? { roomId: payload.roomId } : {}) } : null;
/**
 * Får använda: nej som står kvar tills något annat har publicerats (ett pausat spelbord öppnas, något borttaget publiceras
 * om). Att läsa in igen hjälper inte, så sidan behåller knappen och läser in bolaget först vid nästa sparning.
 */
export const COMPANY_RETRY_AFTER_PUBLISH = Object.freeze(['studio_company_room_paused', 'studio_presentation_resource_unavailable', 'studio_layer_asset_deletion_pending']);
// Scenerna stämde inte med bolagets frysta scener: sidan läste ett äldre läge och behöver läsa in igen.
const LANES_MISMATCH_CODE = 'studio_company_lanes_mismatch';
// Serverns fasta kod (aldrig leverantörstext) och, för ett pausat spelbord, dess id.
const codeOf = payload => typeof payload?.code === 'string' && /^[a-z][a-z0-9_]{0,100}$/.test(payload.code) ? payload.code : null;
const roomOf = payload => typeof payload?.roomId === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(payload.roomId) ? payload.roomId : null;

/**
 * Bara tilldelningen (rättigheter, nivåer, språk och listorna som de står): ingen scen fryses om.
 * Ett nej bär också `status`, `code` och `refusal`, som publishCompanyAssignment.
 * @returns {Promise<{ok:true;revision:number;view:object;notOffered:object[]}|{ok:false;error:string;needsRefresh:boolean;status?:number;code?:string|null;refusal?:object|null}>}
 */
export async function publishAssignment({ endpoint, operatorId, revision, draft, fetchImpl = fetch }) {
  try {
    const response = await fetchImpl(endpoint, { method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ action: 'publish-assignment', operatorId, expectedPackageRevision: revision, assignment: assignmentBody(draft) }) });
    const payload = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, error: assignmentPublishError(response.status, payload), needsRefresh: response.status === 409 || response.status >= 500,
      status: response.status, code: codeOf(payload), refusal: refusalOf(payload) };
    // Kvittot ska gälla det här bolaget och nästa revision.
    if (payload?.ok !== true || payload.operatorId !== operatorId || payload.packageRevision !== revision + 1 || !payload.assignment)
      return { ok: false, error: 'Publiceringen kunde inte bekräftas. Läs in bolaget igen.', needsRefresh: true };
    return { ok: true, revision: payload.packageRevision, view: payload.assignment,
      notOffered: Array.isArray(payload.notOffered) ? payload.notOffered.filter(row => row && typeof row === 'object') : [] };
  } catch {
    return { ok: false, error: 'Publiceringen kunde inte bekräftas. Läs in bolaget igen.', needsRefresh: true };
  }
}

/**
 * Får använda före sparningen: vilka av bolagets spelbord som får ändrade val om listorna publiceras (servern räknar samma
 * sak som publiceringen, utan att skriva). rooms är öppna spelbord, paused pausade spelbord som stoppar publiceringen.
 * @returns {Promise<{ok:true;rooms:{id:string;name:string}[];paused:{id:string;name:string}[]}|{ok:false}>}
 */
export async function previewCompanyAssignment({ endpoint, operatorId, revision, lanes, draft, fetchImpl = fetch }) {
  const rows = value => Array.isArray(value) ? value.filter(row => typeof row?.id === 'string').map(row => ({ id: row.id, name: typeof row.name === 'string' ? row.name : row.id })) : null;
  try {
    const response = await fetchImpl(endpoint, { method: 'POST', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ action: 'preview-company-assignment', operatorId, expectedPackageRevision: revision, lanes, assignment: assignmentBody(draft) }) });
    const payload = await response.json().catch(() => null);
    const rooms = rows(payload?.rooms), paused = rows(payload?.paused);
    if (!response.ok || payload?.ok !== true || payload.operatorId !== operatorId || payload.packageRevision !== revision || !rooms || !paused) return { ok: false };
    return { ok: true, rooms, paused };
  } catch { return { ok: false }; }
}

/**
 * Bolag › Tilldelning: när både urval och tilldelning ändrats publiceras de
 * atomiskt i ett anrop och en revision. Enskilda ändringar behåller sina kontrakt.
 * Ett osäkert kvitto eller nätutfall kräver återläsning innan ett nytt försök.
 * @param {{endpoint:string;operatorId:string;revision:number|null;lanes?:string[]|null;fetchImpl?:typeof fetch;
 *   draft?:{allow:Record<string,boolean>;limitPresets:string[];languages:string[]}|null}} options
 * Det kombinerade svaret bär också `notOffered` (tilldelat material som en scen inte kan erbjuda), och ett nej bär
 * `status` och, för ett nekat listval, `refusal` ({field,id,reason,roomId?}) så att sidan kan säga det med egna ord.
 * @returns {Promise<{ok:true;revision:number;done:string[];message:string;notOffered?:object[]}|{ok:false;revision:number|null;done:string[];error:string;needsRefresh:boolean;status?:number;refusal?:object|null}>}
 */
export async function publishCompanyAssignment({ endpoint, operatorId, revision, lanes = null, draft = null, fetchImpl = fetch }) {
  if(lanes&&draft){
    const failed=(error,needsRefresh,detail={})=>({ok:false,revision,done:[],error,needsRefresh,...detail});
    try{
      const response=await fetchImpl(endpoint,{method:'POST',credentials:'same-origin',
        headers:{'content-type':'application/json',accept:'application/json'},
        body:JSON.stringify({action:'publish-company-assignment',operatorId,expectedPackageRevision:revision,lanes,
          assignment:assignmentBody(draft)})});
      const payload=await response.json().catch(()=>null),code=codeOf(payload),roomId=roomOf(payload);
      // Ett pausat spelbord eller något borttaget är inget att läsa in igen för: det öppnas eller publiceras om, och sedan sparar Admin igen.
      const stays=COMPANY_RETRY_AFTER_PUBLISH.includes(code);
      if(!response.ok)return failed(response.status>=500?PACKAGE_UNCONFIRMED:payload?.code==='assignment_invalid'||!payload?.code?assignmentPublishError(response.status,payload):packagePublishError(response.status,payload),
        !stays&&(response.status===409||response.status>=500||code===LANES_MISMATCH_CODE),
        {status:response.status,code,refusal:refusalOf(payload),...(roomId?{roomId}:{})});
      const next=verifiedPackageRevision(payload,{operatorId,lanes,revision}),view=payload?.assignment;
      if(next===null||!view||ASSIGNMENT_ALLOW_KEYS.some(key=>typeof view.allow?.[key]!=='boolean')
        ||!Array.isArray(view.limitPresets)||!Array.isArray(view.languages)||canonical(view)!==canonical(draft))return failed(PACKAGE_RECEIPT_MISMATCH,true);
      return {ok:true,revision:next,done:['lanes','assignment'],message:`Urvalet och vad bolaget får ändra är publicerade. Version ${next}.`,
        notOffered:Array.isArray(payload.notOffered)?payload.notOffered.filter(row=>row&&typeof row==='object'):[]};
    }catch{return failed(PACKAGE_UNCONFIRMED,true);}
  }
  let current = revision;
  const done = [];
  if (lanes) {
    const result = await publishOperatorPackage({ endpoint, operatorId, lanes, revision: current, fetchImpl });
    if (!result.ok) return { ...result, revision: current, done };
    current = result.revision; done.push('lanes');
  }
  if (draft) {
    const result = await publishAssignment({ endpoint, operatorId, revision: current, draft, fetchImpl });
    if (!result.ok) return { ok: false, needsRefresh: result.needsRefresh, revision: current, done,
      error: result.error };
    current = result.revision; done.push('assignment');
  }
  const message = done[0] === 'assignment' ? `Tilldelningen är publicerad. Version ${current}.` : publishedPackageMessage(current);
  return { ok: true, revision: current, done, message };
}
