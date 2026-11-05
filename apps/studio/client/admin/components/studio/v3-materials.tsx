import {useState} from 'react';
import Link from '../../../runtime/navigation';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {ActionMenu,Empty,Note} from '../ui/hub';
import {Loading,plural} from '../ui/kit';
import {Sheet} from '../ui/dialog';
import {Label,Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '../ui/form';
import {dealerEnvironmentHref,v3Materials} from '../../lib/scenes/v3-environments.mjs';
import {AiChairDialog} from './ai-chair-dialog';
import {MaterialMarks,materialMediaClass,materialMetaClass,materialTileClass,usedBy} from './registered-material-library';
import {StudioMaterialIntake} from './studio-material-intake';
import {useDealerStudios} from './v3-environments';

type Dealer={id:string;label:string};
type Role='background'|'table'|'chair';
type MeasuredRow=ReturnType<typeof v3Materials>[number];
const nouns={background:'bakgrunder',table:'bordsgrafik',chair:'stolar'};
const intro=(role:Role)=>role==='chair'
  ?'En stol finns bara som uppmätt material (standard V3): servern mäter filen och binder den till en dealers miljöversioner. Välj dealer för att lägga till en egen bild; Skapa med AI ritar stolen efter dealerns filmade profil.'
  :'Servern mäter varje fil och binder den till en dealers miljöversioner (standard V3). Välj dealer för att lägga till; utan dealer laddas filen upp som äldre material nedan.';
/** Material › the measured files (V3 intake) of one role, before the older library. Uploading here needs a dealer:
 *  the server measures the file and binds it to that dealer's versions. Without a dealer, upload under Äldre material.
 *  A chair has no older library; Skapa med AI draws it for one filmed dealer and saves it through the same intake.
 *  The cards use the same pattern as the older library (registered-material-library.tsx). */
export function V3MaterialSection({role,dealers,active,disabled,refreshKey,onChanged}:{role:Role;dealers:readonly Dealer[];active:boolean;disabled:boolean;refreshKey:string|number;onChanged:()=>void}) {
  const studios=useDealerStudios({active,dealers,refreshKey});
  const [dealer,setDealer]=useState(''),[busy,setBusy]=useState(false);
  const rows=v3Materials(studios.states,role),chosen=studios.states.find(state=>state.dealer.id===dealer);
  const saved=()=>{studios.reload();onChanged();};
  return <section className="grid gap-3" aria-labelledby={'v3-material-'+role}>
    <div className="flex flex-wrap items-end justify-between gap-3"><div className="grid gap-1"><h2 id={'v3-material-'+role} className="m-0 text-[16px] font-semibold">Uppmätt material</h2>
      <p className="m-0 max-w-[72ch] text-[12.5px] text-sg-muted">{intro(role)}</p></div>
      <div className="flex flex-wrap items-end gap-2"><div className="grid gap-1.5"><Label htmlFor={'v3-material-dealer-'+role}>Dealer</Label>
        <Select value={dealer} onValueChange={setDealer} disabled={disabled||busy}><SelectTrigger id={'v3-material-dealer-'+role} className="w-48"><SelectValue placeholder="Välj dealer"/></SelectTrigger>
          <SelectContent>{dealers.map(row=><SelectItem key={row.id} value={row.id}>{row.label}</SelectItem>)}</SelectContent></Select></div>
        {chosen&&<StudioMaterialIntake dealerId={chosen.dealer.id} revision={chosen.revision} initialRole={role} disabled={disabled} onBusyChange={setBusy}
          onSaved={saved} onRefresh={async()=>{studios.reload();}}/>}
        {role==='chair'&&<AiChairDialog dealers={studios.states.map(state=>({id:state.dealer.id,label:state.dealer.label,revision:state.revision}))} dealerId={dealer}
          loading={studios.status!=='ready'} disabled={disabled||busy} onBusyChange={setBusy} onSaved={saved}/>}</div></div>
    {studios.failed.length>0&&<Note tone="warn">{plural(studios.failed.length,'dealer','dealers')} kunde inte läsas: {studios.failed.map(row=>row.label).join(', ')}.</Note>}
    {studios.status!=='ready'?<Loading label="Läser uppmätt material…" rows={1}/>
      :rows.length?<div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4" role="list" aria-label={'Uppmätta '+nouns[role]}>{rows.map(row=><MeasuredCard key={row.dealerId+':'+row.id} row={row}/>)}</div>
      :<Empty chip={null} title={'Inga uppmätta '+nouns[role]+' ännu'} text={role==='chair'?'Stolar läggs till här med vald dealer, skapas med AI eller läggs till på dealerns flik Miljö.':'Uppmätt material läggs till här med vald dealer eller på dealerns flik Miljö.'}/>}
  </section>;
}

/** One measured file: thumbnail, facts, the V3 mark and status, the dealer and the versions that use it. */
function MeasuredCard({row}:{row:MeasuredRow}) {
  const [panel,setPanel]=useState<''|'uses'|'details'>('');
  const names=row.uses.map(use=>use.title||'Version '+use.sequence),format=row.contentType.split('/')[1]?.toUpperCase()||'FIL';
  const uses=usedBy(names,'Inte vald i någon version');
  return <article role="listitem" aria-label={row.label} className={materialTileClass}>
    <div className={materialMediaClass}><img src={labUrl(row.url)} alt={row.label} loading="lazy" className="absolute inset-0 size-full object-contain"/></div>
    <div className="grid gap-1.5 p-3.5">
      <div className="flex items-start gap-2"><h3 title={row.label} className="m-0 min-w-0 flex-1 truncate text-[14px] font-semibold leading-8 text-sg-text">{row.label}</h3>
        <ActionMenu small name={row.label} actions={[{id:'uses',label:'Visa var den används',onSelect:()=>setPanel('uses')},{id:'details',label:'Tekniska detaljer',onSelect:()=>setPanel('details')}]}/></div>
      <p className={materialMetaClass}>{format} · {row.width} × {row.height}{row.manifest?' · manifest':''}</p>
      <MaterialMarks measured/>
      <p className="m-0 truncate text-[12.5px] text-sg-muted" title={row.dealerLabel}>Dealer: {row.dealerLabel}</p>
      <p className="m-0 truncate text-[12.5px] text-sg-muted" title={names.join(', ')||undefined}>{uses}</p>
    </div>
    <Sheet open={panel==='uses'} title={'Var '+row.label+' används'} description={row.dealerLabel+' · '+uses} onClose={()=>setPanel('')}>
      {row.uses.length?<ul className="m-0 grid list-none gap-2 p-0 text-[13.5px]">{row.uses.map(use=><li key={use.id} className="rounded-lg bg-sg-surface-2 px-3 py-2">
        <Link href={dealerEnvironmentHref(row.dealerId,use.id)} className="flex min-h-10 flex-wrap items-center justify-between gap-2 font-semibold text-inherit no-underline hover:underline"><span>{use.title||'Version '+use.sequence}</span><span className="text-xs text-sg-accent-text">Öppna versionen</span></Link></li>)}</ul>
        :<p className="m-0 text-[13.5px] text-sg-muted">Filen är inte vald i någon miljöversion hos {row.dealerLabel}. Den väljs på dealerns flik Miljö.</p>}
    </Sheet>
    <Sheet open={panel==='details'} title="Tekniska detaljer" description={row.label} onClose={()=>setPanel('')}>
      <dl className="m-0 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[13px]">
        <dt className="text-sg-muted">Dealer</dt><dd className="m-0">{row.dealerLabel}</dd>
        <dt className="text-sg-muted">Format</dt><dd className="m-0">{format}</dd>
        <dt className="text-sg-muted">Storlek</dt><dd className="m-0">{row.width} × {row.height}</dd>
        <dt className="text-sg-muted">V3-manifest</dt><dd className="m-0">{row.manifest?'Ja':'Nej'}</dd>
        <dt className="text-sg-muted">Material-id</dt><dd className="m-0 break-all font-mono text-xs">{row.id}</dd>
        <dt className="text-sg-muted">SHA-256</dt><dd className="m-0 break-all font-mono text-xs">{row.sha256}</dd>
      </dl>
    </Sheet>
  </article>;
}
