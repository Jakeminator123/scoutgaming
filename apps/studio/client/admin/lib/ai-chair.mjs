// Browser side of "Skapa med AI: stol" (Material › Stol and Dealer › Miljö). The generate route
// (apps/studio/lib/ai-background-api.mjs) proposes one to three chairs for one filmed dealer, each with the
// server's V3 manifest over its exact bytes, and saves nothing. "Använd" saves the chosen one as the dealer's
// measured material through Dealer Studio's own intake (POST /api/forge/<dealer>/studio/materials, role chair),
// which checks the bytes against the manifest. Only fixed codes become text.
import {labUrl} from '../../../lib/lab-url.mjs';
import {AI_IMAGE_MAX_PROPOSALS,AI_IMAGE_PROPOSAL_MAX_BYTES} from '../../../lib/ai-image-contract.mjs';
import {filmedChairTemplate} from '../../../lib/filmed-chair-template.mjs';
import {validateMediaStandardV3} from '../../../../../packages/presentation/contracts/media-standard-v3.mjs';
import {AI_IMAGE_ENDPOINT,AiImageRequestError,dataUrlFile} from './ai-background.mjs';

const DEALER=/^[a-z0-9-]{1,100}$/,TABLE=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const WEBP=/^data:image\/webp;base64,([A-Za-z0-9+/]+={0,2})$/;
export const AI_CHAIR_LABEL_MAX=120;

/** A chair is drawn from a filmed dealer's profile (size and angle); dealers without one get no chair. */
export function aiChairDealers(dealers) {
  return (dealers??[]).filter(dealer=>{
    if (typeof dealer?.id!=='string'||!DEALER.test(dealer.id)) return false;
    try { return Boolean(filmedChairTemplate(dealer.id)); } catch { return false; }
  });
}
/** The V3 table a chair binds to (the table manifest's binding.tableId), when there is a valid one. */
export const aiChairTableId=value=>typeof value==='string'&&TABLE.test(value)?value:null;

/** "Modell · pris" before anything is ordered: the server's chair model and its estimate for `count` images. */
export function aiChairOffer(status,count) {
  const row=status?.configured===true?status.models?.chair:null;
  if (!row) return null;
  const total=row.estimateUsd===null?null:Math.round(row.estimateUsd*count*100)/100;
  return {model:row.model,renderer:row.renderer,reasoning:row.reasoning??null,estimateUsd:row.estimateUsd,totalUsd:total};
}

async function readCode(response) {
  try { const body=await response.json(); return typeof body?.code==='string'?body.code:null; } catch { return null; }
}
const decodedLength=text=>text.length/4*3-(text.endsWith('==')?2:text.endsWith('=')?1:0);
// One proposal as the dialog may save it: WebP bytes and a chair manifest that names exactly those bytes' size and
// format. The intake checks the hash itself; anything malformed is dropped here.
function chairProposal(image) {
  const match=WEBP.exec(typeof image?.dataUrl==='string'?image.dataUrl:'');
  if (typeof image?.id!=='string'||!match||!Number.isSafeInteger(image.width)||!Number.isSafeInteger(image.height)) return null;
  let manifest;
  try { manifest=validateMediaStandardV3(image.manifest); } catch { return null; }
  const size=decodedLength(match[1]);
  if (manifest.kind!=='chair'||manifest.contentType!=='image/webp'||manifest.width!==image.width||manifest.height!==image.height
    ||manifest.size!==size||size>AI_IMAGE_PROPOSAL_MAX_BYTES) return null;
  return {id:image.id,dataUrl:image.dataUrl,width:image.width,height:image.height,manifest};
}

/** POST /api/layer-assets/generate with role chair: proposals drawn for exactly this dealer (and table). */
export async function requestAiChairs({prompt,preset,count,dealerId,tableId=null},{fetchImpl=fetch,signal}={}) {
  const table=aiChairTableId(tableId);
  const body={role:'chair',prompt,preset,count,dealerId,...(table?{tableId:table}:{})};
  const response=await fetchImpl(labUrl(AI_IMAGE_ENDPOINT),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  if (!response.ok) throw new AiImageRequestError(await readCode(response));
  const value=await response.json().catch(()=>null);
  const images=(Array.isArray(value?.images)?value.images:[]).map(chairProposal).filter(Boolean).slice(0,AI_IMAGE_MAX_PROPOSALS);
  // An answer for another dealer or table is not this order.
  if (!images.length||value?.chair?.dealerId!==dealerId||(value.chair.tableId??null)!==table
    ||images.some(row=>(row.manifest.binding.tableId??null)!==table)) throw new AiImageRequestError(null);
  return {images,remaining:Number(value.remaining)||0};
}

/**
 * "Använd": the chosen chair becomes the dealer's measured material (V3) through the intake, with the server's
 * manifest. The same request id, label and bytes are saved once, so a retry after a lost answer is safe.
 */
export async function saveAiChair(proposal,{dealerId,expectedRevision,label,requestId},{fetchImpl=fetch,signal}={}) {
  const name=typeof label==='string'?label.trim():'';
  if (!DEALER.test(dealerId??'')||!UUID.test(requestId??'')||!name||name.length>AI_CHAIR_LABEL_MAX||!proposal?.manifest)
    throw new Error('Välj ett förslag och ge stolen ett namn.');
  const form=new FormData();
  form.set('file',dataUrlFile(proposal.dataUrl,'ai-stol.webp'));
  form.set('metadata',JSON.stringify({requestId,expectedRevision:expectedRevision??null,label:name,role:'chair',manifest:proposal.manifest}));
  let response;
  try {
    response=await fetchImpl(labUrl('/api/forge/'+encodeURIComponent(dealerId)+'/studio/materials'),{method:'POST',credentials:'same-origin',body:form,signal});
  } catch (cause) {
    if (cause?.name==='AbortError'||signal?.aborted) throw cause;
    throw new Error('Svaret kom inte fram. Försök igen; samma förslag sparas bara en gång.');
  }
  const value=await response.json().catch(()=>null);
  if (!response.ok) throw new Error(typeof value?.message==='string'&&value.message?value.message:'Stolen kunde inte sparas. Läs in dealerns material och försök igen.');
  const material=value?.material;
  if (material?.id!==requestId||material.role!=='chair'||material.sha256!==proposal.manifest.sha256||!Number.isSafeInteger(value.revision)||value.revision<1)
    throw new Error('Sparningen kunde inte bekräftas. Läs in dealerns material innan du försöker igen.');
  return {material,revision:value.revision};
}
