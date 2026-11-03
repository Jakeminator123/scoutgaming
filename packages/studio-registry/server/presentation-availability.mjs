import {StudioStorageError} from './storage-contract.mjs';
import {assertLayerAssetsAvailable} from './layer-asset-lifecycle.mjs';
import {publicPackageBranding} from '../../presentation/server/presentation-package.mjs';
import {canonicalStudioJson} from './document-contract.mjs';

const fail=(code='studio_presentation_resource_unavailable',status=409)=>{throw new StudioStorageError(code,status);};
const decode=value=>typeof value==='string'?JSON.parse(value):value;
const strings=value=>{const found=new Set();const visit=item=>{if(typeof item==='string')found.add(item);
 else if(item&&typeof item==='object')Object.values(item).forEach(visit);};visit(value);return found;};

/** New publication/restore is checked against today's scoped register, while
 * historical reads remain readable for already pinned game windows. The caller
 * holds the existing scope/transaction fence; this shares deletion's writer and
 * exact-object locks before checking durable tombstones. */
export async function assertPresentationAvailable(query,scope,{presentation=null,branding={},...value}={}, {allowMissingMedia=false,retainedPresentation=null,retainedBranding={}}={}){
 // An unchanged current publication can be carried through room lifecycle or
 // branding changes after visual retirement. Only its structurally captured
 // identities are exempt; new/changed presentations still require live data.
 if(presentation&&retainedPresentation&&canonicalStudioJson(presentation)===canonicalStudioJson(retainedPresentation)){
  const ids=new Set([...presentation.lanes.flatMap(lane=>[...lane.dealers,...lane.layers.dealer.allowed]),
   ...presentation.assets.flatMap(row=>[row.id,row.pathname]),
   ...(presentation.registeredDealers??[]).flatMap(row=>row.idle?[row.idle.id,row.idle.pathname]:[]),
   ...(presentation.playback?.media??[]).flatMap(row=>[row.id,row.pathname])]);
  const retained=(value,old)=>typeof value==='string'&&ids.has(value)&&value===old?null:Array.isArray(value)?value.map((child,index)=>retained(child,old?.[index]))
   :value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,child])=>[key,retained(child,old?.[key])])):value;
  presentation=null;branding=retained(branding,retainedBranding);
  delete branding._scoutPresentation;
 }
 const playable={...value,presentation,branding:publicPackageBranding(branding)};
 await assertLayerAssetsAvailable(query,scope,playable);
 const refs=strings(playable),dealers=new Set(presentation?.lanes.flatMap(row=>[...row.dealers,...row.layers.dealer.allowed])??[]);
 const layers=new Set(presentation?.assets.map(row=>row.id)??[]);
 for(const choice of [branding,...Object.values(branding.roomOverrides??{})]){
  if(typeof choice?.dealer==='string')dealers.add(choice.dealer);
  for(const role of ['table','background'])if(typeof choice?.[role]==='string')layers.add(choice[role]);
 }
 const captured=[...(presentation?.registeredDealers??[]).flatMap(row=>row.idle?[row.idle]:[]),...(presentation?.playback?.media??[])];
 const requiredMedia=new Set(captured.map(row=>row.id));
 const visit=item=>{if(item&&typeof item==='object')for(const [key,child]of Object.entries(item)){
  // These are contract-defined media identities. Layer and arbitrary UUIDs
  // must not be mistaken for missing dealer clips.
  if(['videoGenerationId','videoId','mediaId'].includes(key)&&typeof child==='string'
   &&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(child))requiredMedia.add(child);
  visit(child);
 }};visit(playable);
 const read=async(sql,values=[])=>{const result=await query(sql,[scope.environment,scope.workspaceId,...values]);
  const rows=Array.isArray(result)?result:result?.rows;if(!Array.isArray(rows)||rows.length>5000)fail('studio_media_delete_coverage_incomplete',503);return rows;};
 if(dealers.size||layers.size){
  const projects=await read(`/* studio:presentation-project */ SELECT value FROM croupier_studio.documents
   WHERE environment_id=$1 AND workspace_id=$2 AND kind='project'`);
  if(projects.length!==1)fail();const project=decode(projects[0].value);
  if(!Array.isArray(project?.dealers))fail('studio_media_delete_coverage_incomplete',503);
  for(const id of dealers)if(!project.dealers.some(row=>row.id===id)||project.dealerTrash?.some(row=>row.dealer.id===id))fail();
  for(const id of layers)if(project.layerAssetTrash?.some(row=>row.asset.id===id))fail();
 }
 // Even an ID-only legacy branding reference must not resurrect an archived or
 // deleted media row. No hash/name heuristic, and no reinterpretation of retained
 // banks or provider reservations: those stay exact persisted references.
 const ids=[...refs].filter(id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id));
 const paths=[...refs].filter(path=>path.startsWith('croupier/media/'));
 if(ids.length||paths.length){
  const rows=await read(`/* studio:presentation-media */ SELECT id,record FROM croupier_studio.media_records
   WHERE environment_id=$1 AND workspace_id=$2 AND (id=ANY($3::uuid[]) OR record->>'pathname'=ANY($4::text[])) LIMIT 5001`,[ids,paths]);
  const current=new Map(rows.map(row=>[row.id,decode(row.record)]));
  for(const record of current.values())if(record?.deletion||record?.classification?.archived===true)fail();
  if(!allowMissingMedia)for(const id of requiredMedia)if(!current.has(id))fail();
  for(const frozen of captured){
   const record=current.get(frozen.id);
   if(!record||record.sha256!==frozen.sha256||record.pathname!==frozen.pathname
    ||record.classification?.dealerId!==frozen.classification?.dealerId)fail();
  }
 }
}
