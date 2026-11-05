import {useSyncExternalStore} from 'react';
import Link from '../../../runtime/navigation';
import {Chip,HubPage,Note} from '../ui/hub';
import {chipVariants,Footnote} from '../ui/kit';
import {adminMaterialFilterId,adminMaterialFilters,materialHref} from '../../lib/admin-navigation';
import {ENVIRONMENT_DRAFT_MESSAGE,environmentCounts,readEnvironmentDraft,subscribeEnvironmentDraft} from '../../lib/environment-workspace.mjs';
import {readSharedWorkspace,subscribeSharedWorkspace} from '../../lib/connected-studio.mjs';
import {RegisteredMaterialLibrary} from './registered-material-library';
import {V3MaterialSection} from './v3-materials';
import {activeStudioDealers} from '../../../../components/studio-types';

const base='/admin/material';
// Material (/admin/material): one library for the files, filtered by kind. Bakgrund and Bordsgrafik show the measured
// files (V3, per dealer) first and the role's older library (V2: uploads, Skapa med AI, replace, trash) under Äldre
// material; Stol exists only as measured material (V3, with its own Skapa med AI); Arkiverat is both older roles'
// trash. The counts come from the register the library (or any other page) last read; a page that has read nothing
// shows none, and Stol (read per dealer) shows none.
export function MaterialPage({filter,game,visible,blocked,onChanged,refreshKey}:{filter:string|null;game:string|null;visible:boolean;blocked:boolean;onChanged:()=>void;refreshKey:string|number}) {
  const materialFilter=adminMaterialFilterId(filter);
  const workspace=useSyncExternalStore(subscribeSharedWorkspace,readSharedWorkspace,readSharedWorkspace);
  // An unsaved environment draft (Miljöer stays mounted) locks the library, as the shared Material tab did.
  const environmentDirty=useSyncExternalStore(subscribeEnvironmentDraft,readEnvironmentDraft,readEnvironmentDraft);
  const counts=workspace?.project?environmentCounts(workspace.project):null;
  const extra=game==='roulette'?{game}:{};
  const locked=blocked||environmentDirty;
  const dealers=workspace?.project?activeStudioDealers(workspace.project):[];
  const role=materialFilter==='bakgrund'?'background':materialFilter==='stol'?'chair':'table';
  const count=(id:string)=>counts&&Object.hasOwn(counts,id)?counts[id as 'bakgrund'|'bordsgrafik'|'arkiverat']:null;
  const library=(role:'background'|'table',trashOnly=false)=><RegisteredMaterialLibrary key={role+(trashOnly?':trash':'')} role={role} base={base} visible={visible} disabled={locked} onChanged={onChanged} refreshKey={String(refreshKey)} trashOnly={trashOnly}/>;
  return <HubPage title="Material" intro="Alla bakgrunder, all bordsgrafik och alla stolar på ett ställe: uppmätt material per dealer först, äldre material nedan. Ladda upp, skapa med AI eller ersätt här; en miljö väljer sedan vad den tillåter, och spelborden får ändringen när de publiceras."
    note={environmentDirty?ENVIRONMENT_DRAFT_MESSAGE:blocked?'Klippkartan har ett osparat utkast eller en pågående import. Spara eller avsluta där innan du ändrar materialet.':undefined}>
    <nav aria-label="Filtrera material" className="mb-4 flex flex-wrap gap-2">{adminMaterialFilters.map(row=><Link key={row.id} href={materialHref(row.id,extra)} aria-current={row.id===materialFilter?'page':undefined}
      className={chipVariants({selected:row.id===materialFilter})}>{row.label}{count(row.id)!==null&&<span className="font-mono tabular-nums text-sg-muted">{count(row.id)}</span>}</Link>)}</nav>
    {game==='roulette'&&<Note className="mb-4">Visar material som passar roulette. Blackjackbordens grafik följer dealerns landningar och visas utan spelvalet.</Note>}
    {materialFilter==='arkiverat'&&<Footnote className="mb-3 mt-0">Arkiverat material kan återställas; permanent radering är ett eget steg. Arkiverade dealers finns under Dealers, arkiverade spelbord under Bolag och spelbord.</Footnote>}
    {materialFilter!=='arkiverat'&&<div className="grid gap-8">
      <V3MaterialSection key={role} role={role} dealers={dealers} active={visible} disabled={locked} refreshKey={refreshKey} onChanged={onChanged}/>
      {role!=='chair'&&<section className="grid gap-3" aria-labelledby="older-material-title">
        <div className="grid gap-1"><h2 id="older-material-title" className="m-0 flex items-center gap-2 text-[16px] font-semibold">Äldre material <Chip tone="off">Äldre (V2)</Chip></h2>
          <p className="m-0 max-w-[72ch] text-[12.5px] text-sg-muted">Utan manifest och utan mätning per dealer. Äldre miljöer och spelbordens materialval väljer härifrån.</p></div>
        {library(role)}
      </section>}</div>}
    {materialFilter==='arkiverat'&&<div className="grid gap-4">{library('background',true)}{library('table',true)}</div>}
  </HubPage>;
}
