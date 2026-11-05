'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {validateProject,type StudioProject,type LayerAsset} from '../../../packages/presentation/contracts/studio-model.mjs';
import type {MaterialTrashImpact} from '../lib/material-trash.mjs';
import {layerAssetReferences} from '../lib/layer-asset-removal.mjs';
import {requestJson} from './studio-types';
import {validateStandardAppearance} from '../../../packages/presentation/contracts/standard-appearance.mjs';
import {DeleteDialog} from '../client/admin/components/studio/delete-dialog';
import {deletionNotice,type DeletionCheck,type DeletionReceipt} from '../client/admin/lib/deletion.mjs';

export function validMaterialTrashImpact(value:unknown,id:string,archived:boolean):value is MaterialTrashImpact {
 const row=value as MaterialTrashImpact|null;
 if(row?.standardAppearance!==undefined){try{validateStandardAppearance(row.standardAppearance);}catch{return false;}
  if(!row.replacement||!Number.isSafeInteger(row.retainedWindows)||(row.retainedWindows??-1)<0)return false;
 }else if(row?.retainedWindows!==undefined)return false;
 return Boolean(row&&row.id===id&&row.archived===archived&&(row.archiveBlocked===undefined||typeof row.archiveBlocked==='boolean')&&/^[a-f0-9]{64}$/.test(row.token)&&typeof row.label==='string'
  &&['table','background','background-audio'].includes(row.role)&&Array.isArray(row.compositions)&&Array.isArray(row.rooms)&&Array.isArray(row.operators)
  &&row.compositions.every(item=>typeof item?.id==='string'&&typeof item.label==='string')
  &&row.rooms.every(item=>typeof item?.id==='string'&&typeof item.name==='string'&&typeof item.operatorId==='string')
  &&row.operators.every(item=>typeof item?.id==='string'&&typeof item.name==='string'));
}
export type MaterialReplacePlanView={impact:MaterialTrashImpact;busy:boolean;onConfirm:()=>void;onCancel:()=>void;replacementControl:ReactNode};
export type MaterialAssetActions={disabled:boolean;onReplace:(replacementId:string)=>void;onDelete:()=>void};
const files=(count:number)=>`${count} ${count===1?'fil':'filer'}`;
const STANDARD='@standard';
/** The material of one role: Ta bort (Jakobs beslut Q7) through the server's check, and Ersätt, which moves
 *  every active choice to another file (or the standard's) and keeps the original. Material archived before
 *  Ta bort is listed and can only be removed. `renderAsset` and `renderPlan` let Admin show its own cards and
 *  confirmation dialog for the same actions. */
export function LayerAssetManager({project,role,disabled,onSaved,onBusyChange,expanded=false,filterAsset,renderAsset,renderPlan}: {
 project:StudioProject;role:'table'|'background'|'background-audio';disabled:boolean;expanded?:boolean;
 filterAsset?:(asset:LayerAsset)=>boolean;
 renderAsset?:(asset:LayerAsset,actions:MaterialAssetActions)=>ReactNode;
 renderPlan?:(plan:MaterialReplacePlanView)=>ReactNode;
 onSaved:(project:StudioProject)=>void;onBusyChange?:(busy:boolean)=>void;
}){
 const [plan,setPlan]=useState<{impact:MaterialTrashImpact;revision:string}|null>(null);
 const [removing,setRemoving]=useState<LayerAsset|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[uncertain,setUncertain]=useState(false);
 const confirmation=useRef<HTMLFieldSetElement>(null);
 useEffect(()=>{if(plan)confirmation.current?.focus();},[plan]);
 const lock=useRef(false),epoch=useRef(0),callbacks=useRef({onSaved,onBusyChange});callbacks.current={onSaved,onBusyChange};
 useEffect(()=>()=>{epoch.current++;callbacks.current.onBusyChange?.(false);},[]);
 useEffect(()=>{setPlan(null);},[project.revision]);
 const assets=(project.layerAssets??[]).filter(asset=>asset.role===role&&(!filterAsset||filterAsset(asset))),archived=(project.layerAssetTrash??[]).filter(entry=>entry.asset.role===role&&(!filterAsset||filterAsset(entry.asset)));
 const blocked=disabled||busy||uncertain;
 const noun=role==='table'?'Bordsgrafik':role==='background-audio'?'Bakgrundsljud':'Bakgrunder';
 const heading=<>{noun} · {files(assets.length)}</>;
 const Container=expanded?'section':'details';
 // The lock is taken first and released last: no synchronous step (the parent's onBusyChange included) can start a
 // second attempt while the button still shows work. The button itself stays disabled (busy) until React commits.
 function working(value:boolean){if(value)lock.current=true;setBusy(value);callbacks.current.onBusyChange?.(value);if(!value)lock.current=false;}
 // Ersätt: the check names what changes; the confirmation sends that check's token.
 async function replace(id:string,replacementId:string,apply=false){
  if(blocked||lock.current||!replacementId||apply&&(!plan||plan.impact.archiveBlocked||plan.revision!==project.revision||plan.impact.id!==id))return;
  const ticket=epoch.current;working(true);setError('');setNotice('');
  try{
   const useStandard=apply?Boolean(plan!.impact.standardAppearance):replacementId===STANDARD;
   const chosen=apply?plan!.impact.replacement?.id:useStandard?undefined:replacementId;
   const body={id,expectedRevision:project.revision,...(useStandard?{useStandard:true}:{replacementId:chosen}),...(apply?{impactToken:plan!.impact.token}:{})};
   const result=await requestJson<{impact:unknown;ok?:boolean;project?:StudioProject}>('/api/admin/material-replace'+(apply?'':'-check'),{method:'POST',body:JSON.stringify(body)});
   if(ticket!==epoch.current)return;
   if(!validMaterialTrashImpact(result.impact,id,false))throw Error('invalid_receipt');
   const impact=result.impact;
   if(impact.role!==role||Boolean(impact.standardAppearance)!==useStandard
    ||useStandard&&(!project.standardAppearance||Object.entries(project.standardAppearance).some(([key,value])=>impact.standardAppearance?.[key as keyof typeof project.standardAppearance]!==value))
    ||(!useStandard||apply)&&impact.replacement?.id!==chosen
    ||!impact.replacement||typeof impact.replacement.label!=='string'
    ||!(project.layerAssets??[]).some(asset=>asset.id===impact.replacement?.id&&asset.role===role&&asset.id!==id))throw Error('invalid_receipt');
   if(!apply){setPlan({impact,revision:project.revision});return;}
   if(result.ok!==true||!result.project)throw Error('invalid_receipt');
   validateProject(result.project);
   const saved=await requestJson<{project:StudioProject}>('/api/project');validateProject(saved.project);
   if(saved.project.revision!==result.project.revision||saved.project.revision===project.revision
    ||saved.project.layerAssetTrash?.some(entry=>entry.asset.id===id)===true
    ||saved.project.layerAssets?.some(asset=>asset.id===id)!==true
    ||!saved.project.layerAssets?.some(asset=>asset.id===impact.replacement?.id))throw Error('invalid_receipt');
   if(ticket!==epoch.current)return;
   callbacks.current.onSaved?.(saved.project);setPlan(null);setNotice('Materialet är ersatt. Originalet finns kvar och kan tas bort separat.');
  }catch(error){
   const unknown=apply||error instanceof Error&&error.message==='invalid_receipt';
   if(ticket===epoch.current){setPlan(null);setUncertain(unknown);setError(unknown?'Åtgärden kunde inte bekräftas. Läs in aktuella uppgifter innan du fortsätter.':'Valet kunde inte förberedas. Standardmaterialvalet måste vara aktuellt och ersättaren passa alla berörda spelbord utan att ändra andra spel. Bordsgrafik måste redan vara tillåten och ha egen kalibrering där den behövs.');}
  }finally{if(ticket===epoch.current)working(false);else{callbacks.current.onBusyChange?.(false);lock.current=false;}}
 }
 async function refresh(){
  if(lock.current||disabled)return;working(true);
  const ticket=epoch.current;
  try{const saved=await requestJson<{project:StudioProject}>('/api/project');validateProject(saved.project);
   if(ticket===epoch.current){callbacks.current.onSaved?.(saved.project);setUncertain(false);setError('');setPlan(null);}
  }catch{if(ticket===epoch.current)setError('Aktuella uppgifter kunde inte läsas. Försök igen.');}
  finally{working(false);}
 }
 // Ta bort returns the saved project; the library takes it only when it validates.
 function removed(asset:LayerAsset,receipt:DeletionReceipt,check:DeletionCheck){
  setRemoving(null);
  try{const value=receipt.project as StudioProject;validateProject(value);callbacks.current.onSaved?.(value);setError('');setNotice(deletionNotice(asset.label,receipt,check));}
  catch{setUncertain(true);setError('Materialet är borttaget, men biblioteket kunde inte läsas om. Läs in aktuella uppgifter.');}
 }
 const options=(id:string)=>assets.filter(asset=>asset.id!==id);
 const standardLabel=`Standardutseendets ${role==='table'?'bord':'bakgrund'}`;
 const replacementControl=role!=='background-audio'&&plan?<label>Ersätt materialet med <select aria-label="Ersätt materialet med" disabled={blocked} value={plan.impact.standardAppearance?STANDARD:plan.impact.replacement?.id??''}
  onChange={event=>void replace(plan.impact.id,event.target.value)}>
  <option value={STANDARD} disabled={!project.standardAppearance}>{standardLabel}{!project.standardAppearance?' – välj standard under Bolag först':''}</option>
  {options(plan.impact.id).map(asset=><option key={asset.id} value={asset.id}>{asset.label}</option>)}
 </select></label>:null;
 const actions=(asset:LayerAsset):MaterialAssetActions=>({disabled:blocked,onReplace:replacementId=>void replace(asset.id,replacementId),onDelete:()=>{if(!blocked)setRemoving(asset);}});
 return <Container>{expanded?<h3>{heading}</h3>:<summary>{heading}</summary>}
  {!renderAsset&&<p>Ta bort visar först vilka miljöer och publicerade spelbord som påverkas. Ersätt flyttar alla aktiva val till en annan fil och behåller originalet.</p>}
  {error?<p role="alert">{error} <button type="button" data-action="refresh" disabled={disabled||busy} onClick={()=>void refresh()}>Läs in aktuella uppgifter</button></p>:null}
  {notice?<p role="status">{notice}</p>:null}
  {assets.length?<ul className={renderAsset?'material-card-list':undefined}>{assets.map(asset=><li key={asset.id}>{renderAsset?renderAsset(asset,actions(asset)):<><strong>{asset.label}</strong> · {layerAssetReferences(project,asset.id).map(row=>row.label).join(', ')||'Oanvänd i utkast'}
   {role!=='background-audio'&&<> <select aria-label={'Ersätt '+asset.label+' med'} data-action="replace" disabled={blocked} value="" onChange={event=>{if(event.target.value)void replace(asset.id,event.target.value);}}>
    <option value="">Ersätt med …</option><option value={STANDARD} disabled={!project.standardAppearance}>{standardLabel}</option>
    {options(asset.id).map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select></>}
   {' '}<button type="button" data-action="delete" disabled={blocked} aria-haspopup="dialog" onClick={()=>{if(!blocked)setRemoving(asset);}}>Ta bort</button></>}</li>)}</ul>:<p>Inga filer i det här urvalet.</p>}
  {archived.length>0&&<div className="material-archived" data-archived-count={archived.length}><p>Arkiverat material från före Ta bort. Det kan bara tas bort.</p>
   <ul>{archived.map(entry=><li key={entry.asset.id}><span>{entry.asset.label}</span> <button type="button" data-action="delete" disabled={blocked} aria-haspopup="dialog" onClick={()=>{if(!blocked)setRemoving(entry.asset);}}>Ta bort</button></li>)}</ul></div>}
  <DeleteDialog open={removing!==null} kind="material" name={removing?.label??''} disabled={disabled}
   target={{id:removing?.id??'',pathname:removing?.pathname??'',sha256:removing?.sha256??'',size:removing?.size??0,expectedRevision:project.revision}}
   onBusyChange={working} onClose={()=>setRemoving(null)} onDeleted={(receipt,check)=>{if(removing)removed(removing,receipt,check);}}/>
  {plan&&plan.revision===project.revision&&renderPlan?renderPlan({impact:plan.impact,busy,replacementControl,onConfirm:()=>void replace(plan.impact.id,plan.impact.replacement?.id??STANDARD,true),onCancel:()=>setPlan(null)}):null}
  {plan&&plan.revision===project.revision&&!renderPlan?<fieldset ref={confirmation} tabIndex={-1} disabled={blocked} data-plan="replace"><legend>Ersätt: {plan.impact.label}</legend>
   {replacementControl}
   <p>{`Aktiva val ersätts med ${plan.impact.replacement?.label??'ersättaren'}. Spelborden behålls. Originalet finns kvar och kan tas bort separat. Händelsestyrda klipp för den gamla filen tas bort från de nya valen.`}</p>
   {plan.impact.compositions.length?<ul>{plan.impact.compositions.map((item,index)=><li key={item.id+':'+index}>{item.label}</li>)}</ul>:null}
   {plan.impact.rooms.length?<ul>{plan.impact.rooms.map(room=><li key={room.id}>{room.name} · {plan.impact.operators.find(operator=>operator.id===room.operatorId)?.name}</li>)}</ul>:<p>Inga publicerade spelbord påverkas.</p>}
   {plan.impact.operators.length?<p>Publiceringen ändras hos: {plan.impact.operators.map(item=>item.name).join(', ')}.</p>:null}
   <p>Originalfilen och publicerad historik behålls.</p>
   <button type="button" data-action="confirm" disabled={plan.impact.archiveBlocked} onClick={()=>void replace(plan.impact.id,plan.impact.replacement?.id??STANDARD,true)}>Ersätt</button> <button type="button" data-action="cancel" onClick={()=>setPlan(null)}>Avbryt</button>
  </fieldset>:null}
 </Container>;
}
