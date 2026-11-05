'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {validateProject,type StudioProject,type LayerAsset} from '../../../packages/presentation/contracts/studio-model.mjs';
import type {MaterialTrashImpact} from '../lib/material-trash.mjs';
import {layerAssetReferences} from '../lib/layer-asset-removal.mjs';
import {requestJson} from './studio-types';
import {validateStandardAppearance} from '../../../packages/presentation/contracts/standard-appearance.mjs';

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
export type MaterialTrashPlanView={impact:MaterialTrashImpact;busy:boolean;onConfirm:()=>void;onCancel:()=>void;replacementControl:ReactNode};
const files=(count:number)=>`${count} ${count===1?'fil':'filer'}`;
/** `view` picks the library (files only), the trash (archived files only) or both, as before.
 *  `renderPlan` lets the caller show the server's consequence check in its own confirmation dialog. */
import {LayerAssetDeleteAction} from './layer-asset-delete-action';

export function LayerAssetManager({project,role,disabled,onSaved,onBusyChange,expanded=false,filterAsset,renderAsset,view='all',renderPlan}: {
 project:StudioProject;role:'table'|'background'|'background-audio';disabled:boolean;expanded?:boolean;
 filterAsset?:(asset:LayerAsset)=>boolean;
 renderAsset?:(asset:LayerAsset,actions:{disabled:boolean;onTrash:()=>void})=>ReactNode;
 view?:'all'|'library'|'trash';
 renderPlan?:(plan:MaterialTrashPlanView)=>ReactNode;
 onEdit?:(change:(project:StudioProject)=>StudioProject)=>void;
 onSaved:(project:StudioProject)=>void;onBusyChange?:(busy:boolean)=>void;
}){
 const [plan,setPlan]=useState<{impact:MaterialTrashImpact;revision:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[uncertain,setUncertain]=useState(false);
 const confirmation=useRef<HTMLFieldSetElement>(null);
 useEffect(()=>{if(plan)confirmation.current?.focus();},[plan]);
 const lock=useRef(false),epoch=useRef(0),callbacks=useRef({onSaved,onBusyChange});callbacks.current={onSaved,onBusyChange};
 useEffect(()=>()=>{epoch.current++;callbacks.current.onBusyChange?.(false);},[]);
 useEffect(()=>{setPlan(null);},[project.revision]);
 const assets=(project.layerAssets??[]).filter(asset=>asset.role===role&&(!filterAsset||filterAsset(asset))),trash=(project.layerAssetTrash??[]).filter(entry=>entry.asset.role===role&&(!filterAsset||filterAsset(entry.asset)));
 const blocked=disabled||busy||uncertain,heading=view==='trash'?<>Papperskorg · {role==='table'?'bordsgrafik':role==='background-audio'?'bakgrundsljud':'bakgrunder'} · {files(trash.length)}</>:view==='library'?<>{role==='table'?'Bordsgrafik':role==='background-audio'?'Bakgrundsljud':'Bakgrunder'} · {files(assets.length)}</>:<>Hantera {role==='table'?'bord':role==='background-audio'?'bakgrundsljud':'bakgrunder'} · {files(assets.length)}</>;
 const Container=expanded?'section':'details';
 async function run(id:string,archived:boolean,apply=false,replacementId?:string){
  if(blocked||lock.current||apply&&(!plan||plan.impact.archiveBlocked||plan.revision!==project.revision||plan.impact.id!==id||plan.impact.archived!==archived))return;
  const ticket=epoch.current;lock.current=true;setBusy(true);callbacks.current.onBusyChange?.(true);setError('');setNotice('');
  try{
   const useStandard=apply?Boolean(plan!.impact.standardAppearance):replacementId==='@standard';
   const chosen=apply?plan!.impact.replacement?.id:useStandard?undefined:replacementId;
   const replacing=useStandard||Boolean(chosen),finalArchived=replacing?false:archived;
   const body={id,expectedRevision:project.revision,...(useStandard?{useStandard:true}:chosen?{replacementId:chosen}:{archived}),...(apply?{impactToken:plan!.impact.token}:{})};
   const action=replacing?'material-replace':'material-trash';
   const result=await requestJson<{impact:unknown;ok?:boolean;project?:StudioProject}>('/api/admin/'+action+(apply?'':'-check'),{method:'POST',body:JSON.stringify(body)});
   if(ticket!==epoch.current)return;
   if(!validMaterialTrashImpact(result.impact,id,finalArchived))throw Error('invalid_receipt');
   const impact=result.impact;
   if(impact.role!==role||Boolean(impact.standardAppearance)!==useStandard
    ||useStandard&&(!project.standardAppearance||Object.entries(project.standardAppearance).some(([key,value])=>impact.standardAppearance?.[key as keyof typeof project.standardAppearance]!==value))
    ||(!useStandard||apply)&&impact.replacement?.id!==chosen
    ||replacing&&(!impact.replacement||typeof impact.replacement.label!=='string'
      ||!(project.layerAssets??[]).some(asset=>asset.id===impact.replacement?.id&&asset.role===role&&asset.id!==id)))throw Error('invalid_receipt');
   if(!apply){setPlan({impact,revision:project.revision});return;}
   if(result.ok!==true||!result.project)throw Error('invalid_receipt');
   validateProject(result.project);
   const saved=await requestJson<{project:StudioProject}>('/api/project');validateProject(saved.project);
   if(saved.project.revision!==result.project.revision||saved.project.revision===project.revision
    ||(saved.project.layerAssetTrash?.some(entry=>entry.asset.id===id)===true)!==finalArchived
    ||(saved.project.layerAssets?.some(asset=>asset.id===id)===true)===finalArchived
    ||replacing&&!saved.project.layerAssets?.some(asset=>asset.id===impact.replacement?.id))throw Error('invalid_receipt');
   if(ticket!==epoch.current)return;
   callbacks.current.onSaved?.(saved.project);setPlan(null);setNotice(replacing?'Materialet är ersatt. Originalet kan arkiveras eller raderas separat.':archived?'Filen ligger i papperskorgen. Spelborden fortsätter med reservmaterial eller utan lagret.':'Filen är återställd i biblioteket. Välj den på nytt där den ska användas.');
  }catch(error){
   const unknown=apply||error instanceof Error&&error.message==='invalid_receipt';
   if(ticket===epoch.current){setPlan(null);setUncertain(unknown);setError(unknown?'Åtgärden kunde inte bekräftas. Läs in aktuella uppgifter innan du fortsätter.':'Valet kunde inte förberedas. Standardmaterialvalet måste vara aktuellt och ersättaren passa alla berörda spelbord utan att ändra andra spel. Bordsgrafik måste redan vara tillåten och ha egen kalibrering där den behövs.');}
  }finally{lock.current=false;if(ticket===epoch.current)setBusy(false);callbacks.current.onBusyChange?.(false);}
 }
 async function refresh(){
  if(lock.current||disabled)return;lock.current=true;setBusy(true);callbacks.current.onBusyChange?.(true);
  const ticket=epoch.current;
  try{const saved=await requestJson<{project:StudioProject}>('/api/project');validateProject(saved.project);
   if(ticket===epoch.current){callbacks.current.onSaved?.(saved.project);setUncertain(false);setError('');setPlan(null);}
  }catch{if(ticket===epoch.current)setError('Aktuella uppgifter kunde inte läsas. Försök igen.');}
  finally{lock.current=false;if(ticket===epoch.current)setBusy(false);callbacks.current.onBusyChange?.(false);}
 }
 const replacementControl=role!=='background-audio'&&plan&&(plan.impact.archived||plan.impact.replacement)?<label>Ersätt materialet med <select aria-label="Ersätt materialet med" disabled={blocked} value={plan.impact.standardAppearance?'@standard':plan.impact.replacement?.id??''}
  onChange={event=>void run(plan.impact.id,true,false,event.target.value||undefined)}>
  <option value="">Ta bort – använd tillåtet reservmaterial eller tomt lager</option>
  <option value="@standard" disabled={!project.standardAppearance}>Använd standardmaterialvalets {role==='table'?'bordsgrafik':'bakgrund'}{!project.standardAppearance?' – välj standard under Bolag först':''}</option>
  {assets.filter(asset=>asset.id!==plan.impact.id).map(asset=><option key={asset.id} value={asset.id}>{asset.label}</option>)}
 </select></label>:null;
 return <Container>{expanded?<h3>{heading}</h3>:<summary>{heading}</summary>}
  {!renderAsset&&<p>Flytta en fil till papperskorgen. Kontrollera först vilka miljöer och publicerade spelbord som påverkas. Ändringen sparas direkt.</p>}
  {error?<p role="alert">{error} <button type="button" data-action="refresh" disabled={disabled||busy} onClick={()=>void refresh()}>Läs in aktuella uppgifter</button></p>:null}
  {notice?<p role="status">{notice}</p>:null}
  {view!=='trash'&&(assets.length?<ul className={renderAsset?'material-card-list':undefined}>{assets.map(asset=><li key={asset.id}>{renderAsset?renderAsset(asset,{disabled:blocked,onTrash:()=>void run(asset.id,true)}):<><strong>{asset.label}</strong> · {layerAssetReferences(project,asset.id).map(row=>row.label).join(', ')||'Oanvänd i utkast'} <button type="button" data-action="trash" disabled={blocked} onClick={()=>void run(asset.id,true)}>Flytta till papperskorgen</button></>}</li>)}</ul>:<p>Inga filer i det här urvalet.</p>)}
  {view==='all'?<details><summary>Papperskorg · {trash.length}</summary><p>Återställning lägger tillbaka filen i biblioteket. Gamla val och publiceringar återställs inte automatiskt.</p>
   {trash.length?<ul data-trash-count={trash.length}>{trash.map(entry=><li key={entry.asset.id}>{entry.asset.label} <button type="button" data-action="restore" disabled={blocked} onClick={()=>void run(entry.asset.id,false)}>Återställ</button> <LayerAssetDeleteAction asset={entry.asset} project={project} disabled={blocked} onSaved={onSaved} onBusyChange={onBusyChange}/></li>)}</ul>:<p>Papperskorgen är tom.</p>}
  </details>:view==='trash'?<>
   <p>Återställning lägger tillbaka filen i biblioteket. Gamla val och publiceringar återställs inte automatiskt.</p>
   {trash.length?<ul className="material-trash-list" data-trash-count={trash.length}>{trash.map(entry=><li key={entry.asset.id}><span>{entry.asset.label}</span> <button type="button" data-action="restore" disabled={blocked} onClick={()=>void run(entry.asset.id,false)}>Återställ</button> <LayerAssetDeleteAction asset={entry.asset} project={project} disabled={blocked} onSaved={onSaved} onBusyChange={onBusyChange}/></li>)}</ul>:<p>Papperskorgen är tom.</p>}
  </>:null}
  {plan&&plan.revision===project.revision&&renderPlan?renderPlan({impact:plan.impact,busy,replacementControl,onConfirm:()=>void run(plan.impact.id,plan.impact.archived,true),onCancel:()=>setPlan(null)}):null}
  {plan&&plan.revision===project.revision&&!renderPlan?<fieldset ref={confirmation} tabIndex={-1} disabled={blocked} data-plan={plan.impact.replacement?'replace':plan.impact.archived?'trash':'restore'}><legend>{plan.impact.replacement?'Ersätt':plan.impact.archived?'Flytta till papperskorgen':'Återställ'}: {plan.impact.label}</legend>
   {replacementControl}
   {plan.impact.archived||plan.impact.replacement?<><p>{plan.impact.replacement?`Aktiva val ersätts med ${plan.impact.replacement.label}. Spelborden behålls. Originalet kan raderas separat. Händelsestyrda klipp för den gamla filen tas bort från de nya valen.`:`Filen kopplas loss från ${plan.impact.compositions.length} miljöer, även arkiverade dealerutkast. Spelborden fortsätter med tillåtet reservmaterial eller utan lagret.`}</p>
    {plan.impact.compositions.length?<ul>{plan.impact.compositions.map((item,index)=><li key={item.id+':'+index}>{item.label}</li>)}</ul>:null}
    {plan.impact.rooms.length?<ul>{plan.impact.rooms.map(room=><li key={room.id}>{room.name} · {plan.impact.operators.find(operator=>operator.id===room.operatorId)?.name}</li>)}</ul>:<p>Inga publicerade spelbord påverkas.</p>}
    {plan.impact.replacement&&plan.impact.operators.length?<p>Publiceringen ändras hos: {plan.impact.operators.map(item=>item.name).join(', ')}.</p>:null}
    <p>Originalfilen och publicerad historik behålls.</p></>:<p>Filen blir valbar igen. Miljöer och spelbord förblir oförändrade.</p>}
   <button type="button" data-action="confirm" disabled={plan.impact.archiveBlocked} onClick={()=>void run(plan.impact.id,plan.impact.archived,true)}>{plan.impact.replacement?'Ersätt':'Bekräfta'}</button> <button type="button" data-action="cancel" onClick={()=>setPlan(null)}>Avbryt</button>
  </fieldset>:null}
 </Container>;
}
