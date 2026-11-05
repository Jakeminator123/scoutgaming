import {useState} from 'react';
import Link from '../../../runtime/navigation';
import {labUrl} from '../../../../lib/lab-url.mjs';
import {Chip,Empty,Note} from '../ui/hub';
import {Loading,plural} from '../ui/kit';
import {Label,Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from '../ui/form';
import {dealerEnvironmentHref,v3Materials} from '../../lib/scenes/v3-environments.mjs';
import {AiChairDialog} from './ai-chair-dialog';
import {StudioMaterialIntake} from './studio-material-intake';
import {useDealerStudios} from './v3-environments';

type Dealer={id:string;label:string};
type Role='background'|'table'|'chair';
const nouns={background:'bakgrunder',table:'bordsgrafik',chair:'stolar'};
const intros={
  background:'Servern mäter varje fil och binder den till en dealers miljöversioner (standard V3). Välj dealer för att lägga till; utan dealer laddas filen upp som äldre material nedan.',
  table:'Servern mäter varje fil och binder den till en dealers miljöversioner (standard V3). Välj dealer för att lägga till; utan dealer laddas filen upp som äldre material nedan.',
  chair:'En stol finns bara som uppmätt material (standard V3): servern mäter filen och binder den till en dealers miljöversioner. Välj dealer för att lägga till en egen bild; Skapa med AI ritar stolen efter dealerns filmade profil.',
};
/** Material › the measured files (V3 intake) of one role, before the older library. Uploading here needs a dealer:
 *  the server measures the file and binds it to that dealer's versions. Without a dealer, upload under Äldre material.
 *  A chair has no older library; Skapa med AI draws it for one filmed dealer and saves it through the same intake. */
export function V3MaterialSection({role,dealers,active,disabled,refreshKey,onChanged}:{role:Role;dealers:readonly Dealer[];active:boolean;disabled:boolean;refreshKey:string|number;onChanged:()=>void}) {
  const studios=useDealerStudios({active,dealers,refreshKey});
  const [dealer,setDealer]=useState(''),[busy,setBusy]=useState(false);
  const rows=v3Materials(studios.states,role),chosen=studios.states.find(state=>state.dealer.id===dealer);
  const saved=()=>{studios.reload();onChanged();};
  return <section className="grid gap-3" aria-labelledby={'v3-material-'+role}>
    <div className="flex flex-wrap items-end justify-between gap-3"><div className="grid gap-1"><h2 id={'v3-material-'+role} className="m-0 text-[16px] font-semibold">Uppmätt material</h2>
      <p className="m-0 max-w-[72ch] text-[12.5px] text-sg-muted">{intros[role]}</p></div>
      <div className="flex flex-wrap items-end gap-2"><div className="grid gap-1.5"><Label htmlFor={'v3-material-dealer-'+role}>Dealer</Label>
        <Select value={dealer} onValueChange={setDealer} disabled={disabled||busy}><SelectTrigger id={'v3-material-dealer-'+role} className="w-48"><SelectValue placeholder="Välj dealer"/></SelectTrigger>
          <SelectContent>{dealers.map(row=><SelectItem key={row.id} value={row.id}>{row.label}</SelectItem>)}</SelectContent></Select></div>
        {chosen&&<StudioMaterialIntake dealerId={chosen.dealer.id} revision={chosen.revision} initialRole={role} disabled={disabled} onBusyChange={setBusy}
          onSaved={saved} onRefresh={async()=>{studios.reload();}}/>}
        {role==='chair'&&<AiChairDialog dealers={studios.states.map(state=>({id:state.dealer.id,label:state.dealer.label,revision:state.revision}))} dealerId={dealer}
          loading={studios.status!=='ready'} disabled={disabled||busy} onBusyChange={setBusy} onSaved={saved}/>}</div></div>
    {studios.failed.length>0&&<Note tone="warn">{plural(studios.failed.length,'dealer','dealers')} kunde inte läsas: {studios.failed.map(row=>row.label).join(', ')}.</Note>}
    {studios.status!=='ready'?<Loading label="Läser uppmätt material…" rows={1}/>
      :rows.length?<div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3" role="list" aria-label={'Uppmätta '+nouns[role]}>{rows.map(row=><article key={row.dealerId+':'+row.id} role="listitem" aria-label={row.label} className="grid min-w-0 overflow-hidden rounded-xl border border-sg-border bg-sg-surface">
        <div className="relative aspect-video overflow-hidden bg-sg-surface-2"><img src={labUrl(row.url)} alt={row.label} loading="lazy" className="absolute inset-0 size-full object-contain"/></div>
        <div className="grid gap-1 p-3.5"><span className="flex items-center justify-between gap-2"><strong title={row.label} className="truncate text-[14px]">{row.label}</strong><Chip tone="ok" dot>Uppmätt (V3)</Chip></span>
          <span className="text-[12.5px] text-sg-muted">{row.dealerLabel} · {row.width} × {row.height}{row.manifest?' · med manifest':''}</span>
          <span className="text-[12.5px] text-sg-muted">{row.uses.length?<Link href={dealerEnvironmentHref(row.dealerId,row.uses[0].id)} className="text-inherit">{`Används i ${plural(row.uses.length,'version','versioner')}`}</Link>:'Inte vald i någon version'}</span></div>
      </article>)}</div>
      :<Empty chip={null} title={'Inga uppmätta '+nouns[role]+' ännu'} text={role==='chair'?'Stolar läggs till här med vald dealer, skapas med AI eller läggs till under Dealer › Miljö.':'Uppmätt material läggs till här med vald dealer eller under Dealer › Miljö.'}/>}
  </section>;
}
