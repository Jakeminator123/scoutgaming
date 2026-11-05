import {useEffect,useRef,useState} from 'react';
import Link,{navigate,useSearchParams} from '../../../runtime/navigation';
import type {StudioProject,LayerAsset} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {validateProject} from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import {LayerLibrary} from '../../../../components/layer-library';
import {LayerAssetManager,type MaterialAssetActions,type MaterialReplacePlanView} from '../../../../components/layer-asset-manager';
import {Play} from 'lucide-react';
import {ActionMenu} from '../ui/hub';
import {Badge,Button,buttonVariants,chipVariants,cn,focusRing,plural} from '../ui/kit';
import {AiBackgroundDialog} from './ai-background-dialog';
import {ConfirmDialog,Dialog,Sheet} from '../ui/dialog';
import {layerAssetReferences} from '../../../../lib/layer-asset-removal.mjs';
import {materialLabel} from '../../../../../../packages/presentation/contracts/material-catalog.mjs';
import {layerAssetFitsGame} from '../../../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {createStudioClient,type Room,type VideoInventory} from '../../lib/connected-studio.mjs';
import {environmentHref,materialHref} from '../../lib/admin-navigation';
import {requestJson} from '../../../../components/studio-types';

type MaterialReference={id:string;label:string;href:string|null};
const client=createStudioClient();
// Mounted per filter under Material (Bakgrund, Bordsgrafik). Ta bort and Ersätt run through LayerAssetManager.
export function RegisteredMaterialLibrary({role,base='/admin/material',disabled,onChanged,refreshKey,visible=true}:{role:'background'|'table';base?:string;disabled:boolean;onChanged:()=>void;refreshKey:string;visible?:boolean}){
  const [project,setProject]=useState<StudioProject|null>(null),[error,setError]=useState('');
  // The video register only feeds the AI dialog's scene preview (the dealer's idle).
  const [inventory,setInventory]=useState<VideoInventory|null>(null);
  // Opened from a spelbord (?room=<id>, the shared context key that survives the tabs):
  // the AI dialog can also publish there. Several rooms in the context name none.
  const [rooms,setRooms]=useState<Room[]>([]);
  const query=useSearchParams();
  const game=query.get('game')==='roulette'?'roulette':'blackjack';
  const roomIds=query.getAll('room'),fromRoom=roomIds.length===1?rooms.find(row=>row.id===roomIds[0]&&row.state==='live'&&row.published&&row.game!=='roulette'):undefined;
  const aiRoom=fromRoom?{id:fromRoom.id,name:fromRoom.name,operatorId:fromRoom.operatorId,compositionId:fromRoom.compositionId}:null;
  // The game choice keeps the other context (a company, a dealer) and lands on Material's own address. A room follows
  // only when it is a known room of the chosen game; several rooms stay several, so no room is ever picked silently.
  function select(key:'game',value:string){
    const roulette=value==='roulette',params=new URLSearchParams();
    for(const [name,item] of query){
      if(['tab','filter',key].includes(name))continue;
      if(name==='room'){const room=rooms.find(row=>row.id===item);if(!room||(room.game==='roulette')!==roulette)continue;}
      params.append(name,item);
    }
    params.set(key,value);
    const filter=role==='background'?'bakgrund':'bordsgrafik',tail=params.toString();
    navigate((base==='/admin/material'?materialHref(filter):base+'?filter='+filter)+(tail?'&'+tail:''));
  }
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0);
  const active=useRef(new Set<string>()),busyRef=useRef(false);
  const preview=useRef<HTMLMediaElement|null>(null);
  useEffect(()=>{if(!visible)preview.current?.pause();return()=>preview.current?.pause();},[visible]);
  useEffect(()=>{const hide=()=>{if(document.hidden)preview.current?.pause();};document.addEventListener('visibilitychange',hide);return()=>{document.removeEventListener('visibilitychange',hide);preview.current?.pause();};},[]);
  useEffect(()=>{if(busy)return;const controller=new AbortController();setLoading(true);setError('');void client.load(controller.signal).then(value=>{
    if(!controller.signal.aborted){setProject(value.project);setInventory(value.inventory??null);setRooms(value.catalog?.administration?.rooms??[]);}
  }).catch(()=>{if(!controller.signal.aborted)setError('Biblioteket kunde inte läsas. Kontrollera inloggningen och läs om.');})
    .finally(()=>{if(!controller.signal.aborted)setLoading(false);});return()=>controller.abort();},[refreshKey,busy,reload]);
  useEffect(()=>{
    if(!visible||busy||disabled||!project?.layerAssetDeletions?.some(row=>row.state==='pending'))return;
    let running=false;
    const controller=new AbortController(),timer=window.setInterval(()=>{if(document.hidden||running)return;running=true;
      void requestJson('/api/videos/rescan',{method:'POST',body:'{}',signal:controller.signal}).then(()=>{if(!controller.signal.aborted)setReload(value=>value+1);}).catch(()=>{}).finally(()=>{running=false;});
    },60_000);
    return()=>{window.clearInterval(timer);controller.abort();};
  },[visible,busy,disabled,project]);
  useEffect(()=>{const unload=(event:BeforeUnloadEvent)=>{if(busyRef.current){event.preventDefault();event.returnValue='';}};
    const leave=(event:Event)=>{if(busyRef.current)event.preventDefault();};
    window.addEventListener('beforeunload',unload);window.addEventListener('scout:navigate',leave);
    return()=>{window.removeEventListener('beforeunload',unload);window.removeEventListener('scout:navigate',leave);};},[]);
  const blocked=disabled||busy||loading||Boolean(error);
  function operation(key:string,value:boolean){if(value)active.current.add(key);else active.current.delete(key);busyRef.current=active.current.size>0;setBusy(busyRef.current);}
  function saved(remote:StudioProject){validateProject(remote);setProject(remote);setError('');onChanged();}
  const pendingCleanup=project?.layerAssetDeletions?.filter(row=>row.state==='pending'&&row.asset.role===role).length??0;
  const reference=(row:{id:string;label:string}):MaterialReference=>({...row,href:project?.lanes?.some(lane=>lane.id===row.id)?environmentHref(row.id,{game})+'#lager':null});
  // Upload and AI register through the same layer-asset commit; the returned project must hold the
  // new asset with this role, fitting the chosen game, before the library accepts it.
  function registered(remote:StudioProject,id:string){
    if(!remote.layerAssets?.some(asset=>asset.id===id&&asset.role===role&&layerAssetFitsGame(asset,game))){setError('Registreringen kunde inte bekräftas för valt spel. Läs om innan du fortsätter.');return;}saved(remote);
  }
  const planDialog=(plan:MaterialReplacePlanView)=>{const impact=plan.impact,rooms=impact.rooms.map(room=>`${room.name} · ${impact.operators.find(operator=>operator.id===room.operatorId)?.name??'okänt bolag'}`);
    return <ConfirmDialog open title={`Ersätt ${impact.label}?`} busy={plan.busy} busyLabel="Sparar…"
      description={`Aktiva val ersätts med ${impact.replacement?.label??'ersättaren'}. Originalet finns kvar och kan tas bort separat. Historiken behålls.`}
      consequences={[`Ersätts i ${plural(impact.compositions.length,'miljö','miljöer')}${impact.compositions.length?': '+impact.compositions.map(row=>row.label).join(', '):''}`,
        rooms.length?`${plural(rooms.length,'publicerat spelbord','publicerade spelbord')} får ersättaren: ${rooms.join(', ')}`:'Inga publicerade spelbord påverkas',
        'Händelsestyrda klipp för den gamla filen tas bort från de nya valen. Arkiverade dealerutkast behålls.',
        ...(impact.standardAppearance?[`Standardmaterialvalets ${impact.role==='table'?'bordsgrafik':'bakgrund'} används. ${impact.retainedWindows??0} låsta spelfönster behåller originalet.`]:[]),
        ...(impact.operators.length?[`Publiceringen ändras hos ${impact.operators.map(row=>row.name).join(', ')}`]:[])]}
      confirmLabel="Ersätt" confirmDisabled={impact.archiveBlocked} danger={false} onConfirm={plan.onConfirm} onCancel={plan.onCancel}>
      {plan.replacementControl}
    </ConfirmDialog>;};
  return <section className="grid gap-5" aria-label={role==='background'?'Bakgrunder':'Bordsgrafik'} onPlayCapture={event=>{const media=event.target as HTMLMediaElement;if(preview.current!==media)preview.current?.pause();preview.current=media;if(!visible||document.hidden)media.pause();}}>
    {<p className="m-0 max-w-[72ch] text-sg-muted">{role==='background'?'Bakgrunder':'Bordsgrafik'} är delat material: ladda upp här, tillåt i en miljö och välj per spelbord.</p>}
    {disabled&&<p role="status" className="m-0 rounded-lg bg-sg-warn-bg px-3.5 py-2.5 text-[13px] text-sg-warn">Spara klippkartans utkast innan du ändrar biblioteket.</p>}
    {pendingCleanup>0&&<p role="status" className="m-0 text-[13px] text-sg-muted">{pendingCleanup} borttagna material väntar på fysisk städning. Den fortsätter automatiskt medan biblioteket är öppet.</p>}
    {error&&<p role="alert" className="m-0 flex flex-wrap items-center gap-3 rounded-lg bg-sg-warn-bg px-3.5 py-2.5 text-[13px] text-sg-warn">{error} <Button size="sm" disabled={busy||loading} onClick={()=>setReload(value=>value+1)}>Läs om biblioteket</Button></p>}
    {loading&&!project&&<div role="status" aria-label="Läser biblioteket…" className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">{[0,1,2,3].map(index=><div key={index} className="aspect-[4/3] animate-pulse rounded-[10px] border border-sg-border bg-sg-surface-2"/>)}</div>}
    {/* The game switch is a 40 px chip pair (R2), like the filters above it. */}
    {role==='table'&&<div className="flex flex-wrap items-center gap-2" role="group" aria-label="Bordsgrafikens spel">{(['blackjack','roulette'] as const).map(value=><button key={value} type="button" aria-pressed={game===value} disabled={blocked} onClick={()=>select('game',value)}
      className={cn(chipVariants({selected:game===value}),'cursor-pointer disabled:cursor-not-allowed disabled:opacity-50')}>{value==='blackjack'?'Blackjack':'Roulette'}</button>)}</div>}
    {project&&<div className="grid gap-5">
      {<LayerLibrary role={role} game={game} disabled={blocked} onBusyChange={value=>operation('upload',value)} onRegistered={registered}
        aside={<div className="grid min-w-[200px] place-content-center justify-items-center gap-1.5 rounded-[10px] border border-sg-border bg-sg-surface-2 px-5 py-4 text-center">
          <AiBackgroundDialog role={role} game={game} dealers={project.dealers} templates={project.lanes} project={project} inventory={inventory} room={aiRoom}
            saveProject={(next,signal)=>client.save(next,signal)} disabled={blocked} onBusyChange={value=>operation('ai',value)} onRegistered={registered}/>
          <span className="text-xs text-sg-faint">{role==='background'?'Förslag efter din beskrivning':'Ritas efter dealerns landningar'}</span></div>}/>}
      <div className="material-library"><LayerAssetManager key={role+game} project={project} role={role} disabled={blocked} expanded
        filterAsset={asset=>layerAssetFitsGame(asset,game)} onBusyChange={value=>operation('material',value)} onSaved={saved} renderPlan={planDialog}
        renderAsset={(asset,actions)=><MaterialCard asset={asset} references={layerAssetReferences(project,asset.id).map(reference)}
          replacements={(project.layerAssets??[]).filter(row=>row.role===role&&row.id!==asset.id&&layerAssetFitsGame(row,game)).map(row=>({id:row.id,label:materialLabel(row)}))}
          standard={Boolean(project.standardAppearance)} {...actions}/>}/></div>
    </div>}
  </section>;
}


// The material card, the same for Material's older library and the measured files (v3-materials.tsx): thumbnail,
// title, a mono line with the file's facts, the V3 or Äldre (V2) mark beside its status chip, "används av" and the
// ⋯ menu. Var används and Tekniska detaljer open as side panels. When the kit has its own material card (PR A),
// these pieces move there.
export const materialTileClass='group grid min-w-0 content-start overflow-hidden rounded-[10px] border border-sg-border bg-sg-surface transition-colors hover:border-sg-strong';
export const materialMediaClass='relative aspect-video overflow-hidden bg-sg-surface-2';
export const materialMetaClass='m-0 truncate font-mono text-[11.5px] leading-5 text-sg-muted';
/** Mark and status: a measured V3 file or an older (V2) upload without measurement. */
export function MaterialMarks({measured}:{measured:boolean}){
  return <span className="flex flex-wrap items-center gap-1.5">{measured?<><Badge>V3</Badge><Badge tone="ok" dot>Uppmätt</Badge></>:<><Badge>Äldre (V2)</Badge><Badge tone="off" dot>Ej uppmätt</Badge></>}</span>;
}
/** "Används av A, B och 2 till", or what it means that nothing uses the file. */
export const usedBy=(names:string[],none:string)=>names.length?'Används av '+names.slice(0,2).join(', ')+(names.length>2?` och ${names.length-2} till`:''):none;
export const megabytes=(size:number)=>size<1024*1024?Math.max(1,Math.round(size/1024)).toLocaleString('sv-SE')+' kB':(size/1024/1024).toLocaleString('sv-SE',{maximumFractionDigits:1})+' MB';

const checker={backgroundImage:'repeating-conic-gradient(var(--sg-hover) 0 25%, var(--sg-surface) 0 50%)',backgroundSize:'16px 16px'};
function MaterialCard({asset,references,replacements,standard,disabled,onReplace,onDelete}:{asset:LayerAsset;references:MaterialReference[];replacements:{id:string;label:string}[];standard:boolean}&MaterialAssetActions){
  const video=useRef<HTMLVideoElement>(null);
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading');
  const [attempt,setAttempt]=useState(0),[playing,setPlaying]=useState(false),[playError,setPlayError]=useState('');
  const [panel,setPanel]=useState<''|'uses'|'details'|'replace'>(''),[choice,setChoice]=useState('');
  const isVideo=asset.contentType.startsWith('video/'),src='/studio/api/layer-assets/'+asset.id;
  const label=materialLabel(asset).replace(/_+/g,' ').replace(/\s+/g,' ').trim();
  const format=asset.contentType.split('/')[1]?.toUpperCase()||'FIL';
  async function play(){
    const element=video.current;if(!element)return;
    setPlayError('');setPlaying(true);element.muted=false;
    try{await element.play();}catch{setPlaying(false);setPlayError('Uppspelningen kunde inte starta. Försök igen.');}
  }
  return <article className={materialTileClass} aria-label={label}>
    <div className={materialMediaClass} style={checker}>
      {isVideo?<video key={attempt} ref={video} src={src+'#t=0.1'} preload="metadata" playsInline controls={playing}
        aria-label={'Förhandsvisning: '+label} onLoadedMetadata={()=>setState('ready')} onLoadedData={()=>setState('ready')} onError={()=>setState('error')}
        onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} className={cn('absolute inset-0 size-full object-contain transition-opacity',state==='ready'?'opacity-100':'opacity-0')}/>
        :<img key={attempt} src={src} alt={label} loading="lazy" onLoad={()=>setState('ready')} onError={()=>setState('error')}
          className={cn('absolute inset-0 size-full object-contain transition-opacity',state==='ready'?'opacity-100':'opacity-0')}/>}
      {state==='loading'&&<span className="absolute inset-0 grid place-items-center text-xs font-semibold text-sg-muted" role="status"><span className="absolute inset-0 animate-pulse bg-sg-surface-2"/><span className="relative">Läser förhandsvisning…</span></span>}
      {state==='error'&&<div className="absolute inset-0 grid place-content-center justify-items-center gap-2 bg-sg-surface-2 p-3 text-center"><p role="alert" className="m-0 text-[12.5px] text-sg-muted">Förhandsvisningen kunde inte läsas.</p>
        <button type="button" className={buttonVariants({size:'sm'})} onClick={()=>{setState('loading');setPlaying(false);setAttempt(value=>value+1);}}>Försök igen</button></div>}
      {/* Text and scrim on video use the media tokens (light in both modes), never a fixed colour. */}
      {isVideo&&state==='ready'&&!playing&&<button type="button" aria-label={'Spela '+label+' med ljud'} onClick={()=>void play()} className={cn('absolute bottom-2.5 left-2.5 inline-flex h-10 items-center gap-1.5 rounded-full border-0 bg-sg-ink/75 px-3.5 text-xs font-semibold text-[var(--sg-media-text)] backdrop-blur hover:bg-sg-ink/90',focusRing)}><Play className="size-3.5" aria-hidden="true"/>Spela med ljud</button>}
    </div>
    <div className="grid gap-1.5 p-3.5">
      <div className="flex items-start gap-2">
        <h3 title={label} className="m-0 min-w-0 flex-1 truncate text-[14px] font-semibold leading-8 text-sg-text">{label}</h3>
        <ActionMenu small name={label} actions={[
          {id:'uses',label:'Visa var den används',onSelect:()=>setPanel('uses')},
          {id:'details',label:'Tekniska detaljer',onSelect:()=>setPanel('details')},
          {id:'replace',label:'Ersätt …',disabled:disabled?'Vänta tills den pågående ändringen är klar':!replacements.length&&!standard?'Det finns inget annat material att ersätta med':undefined,onSelect:()=>{setChoice('');setPanel('replace');}},
          {id:'delete',label:'Ta bort',tone:'danger',disabled:disabled?'Vänta tills den pågående ändringen är klar':undefined,onSelect:onDelete},
        ]}/>
      </div>
      <p className={materialMetaClass}>{format} · {asset.width} × {asset.height} · {megabytes(asset.size)}</p>
      <MaterialMarks measured={false}/>
      <p className="m-0 truncate text-[12.5px] text-sg-muted" title={references.map(row=>row.label).join(', ')||undefined}>{usedBy(references.map(row=>row.label),'Inte vald i någon miljö')}</p>
      {playError&&<p role="alert" className="m-0 text-[12.5px] text-sg-danger">{playError}</p>}
    </div>
    <Sheet open={panel==='uses'} title={'Var '+label+' används'} description={usedBy(references.map(row=>row.label),'Inte vald i någon miljö')} onClose={()=>setPanel('')}>
      {references.length?<div className="grid gap-3 text-[13.5px]"><p className="m-0 text-sg-muted">Välj Ersätt för att flytta alla aktiva val till en annan fil, eller byt material i miljön och publicera berörda spelbord. Ta bort visar först vad som fortfarande påverkas.</p>
        <ul className="m-0 grid list-none gap-2 p-0">{references.map(row=><li key={row.id} className="rounded-lg bg-sg-surface-2 px-3 py-2">{row.href?<Link href={row.href} className="flex min-h-10 flex-wrap items-center justify-between gap-2 font-semibold text-inherit no-underline hover:underline"><span>{row.label}</span><span className="text-xs text-sg-accent-text">Byt material</span></Link>:<span>{row.label} · Arkiverad miljö</span>}</li>)}</ul></div>
        :<p className="m-0 text-[13.5px] text-sg-muted">Filen är inte vald i någon miljö. Ta bort visar först om ett publicerat spelbord fortfarande använder den.</p>}
    </Sheet>
    <Dialog open={panel==='replace'} title={'Ersätt '+label} description="Alla aktiva val av filen flyttas till ersättaren. Originalet finns kvar." onClose={()=>setPanel('')}
      footer={<><Button onClick={()=>setPanel('')}>Avbryt</Button><Button disabled={disabled||!choice} onClick={()=>{setPanel('');onReplace(choice);}}>Visa vad som ändras</Button></>}>
      <label className="grid gap-1.5 text-[13.5px] font-semibold">Ersättare<select className="h-10 rounded-lg border border-sg-border bg-sg-surface px-3 font-normal" value={choice} onChange={event=>setChoice(event.target.value)}>
        <option value="">Välj material</option>{standard&&<option value="@standard">Standardmaterialvalets {asset.role==='table'?'bordsgrafik':'bakgrund'}</option>}
        {replacements.map(row=><option key={row.id} value={row.id}>{row.label}</option>)}</select></label>
    </Dialog>
    <Sheet open={panel==='details'} title="Tekniska detaljer" description={label} onClose={()=>setPanel('')}>
      <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[13px]">
        <dt className="text-sg-muted">Filnamn</dt><dd className="m-0 break-all">{asset.label}</dd>
        <dt className="text-sg-muted">Format</dt><dd className="m-0">{format}</dd>
        <dt className="text-sg-muted">Storlek</dt><dd className="m-0">{asset.width} × {asset.height} · {megabytes(asset.size)}</dd>
        <dt className="text-sg-muted">Material-id</dt><dd className="m-0 break-all font-mono text-xs">{asset.id}</dd>
        <dt className="text-sg-muted">SHA-256</dt><dd className="m-0 break-all font-mono text-xs">{asset.sha256}</dd>
      </dl>
    </Sheet>
  </article>;
}