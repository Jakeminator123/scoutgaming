import {useSyncExternalStore} from 'react';
import Link from '../../../runtime/navigation';
import {HubPage,Note} from '../ui/hub';
import {chipVariants,Footnote} from '../ui/kit';
import {adminMaterialFilterId,adminMaterialFilters,materialHref} from '../../lib/admin-navigation';
import {ENVIRONMENT_DRAFT_MESSAGE,environmentCounts,readEnvironmentDraft,subscribeEnvironmentDraft} from '../../lib/environment-workspace.mjs';
import {readSharedWorkspace,subscribeSharedWorkspace} from '../../lib/connected-studio.mjs';
import {RegisteredMaterialLibrary} from './registered-material-library';

const base='/admin/material';
// Material (/admin/material): one library for the files, filtered by kind. Bakgrund and Bordsgrafik are the
// role's own library (uploads, Skapa med AI, replace, trash); Arkiverat is both roles' trash. The counts come
// from the register the library (or any other page) last read; a page that has read nothing shows none.
export function MaterialPage({filter,game,visible,blocked,onChanged,refreshKey}:{filter:string|null;game:string|null;visible:boolean;blocked:boolean;onChanged:()=>void;refreshKey:string|number}) {
  const materialFilter=adminMaterialFilterId(filter);
  const workspace=useSyncExternalStore(subscribeSharedWorkspace,readSharedWorkspace,readSharedWorkspace);
  // An unsaved environment draft (Miljöer stays mounted) locks the library, as the shared Material tab did.
  const environmentDirty=useSyncExternalStore(subscribeEnvironmentDraft,readEnvironmentDraft,readEnvironmentDraft);
  const counts=workspace?.project?environmentCounts(workspace.project):null;
  const extra=game==='roulette'?{game}:{};
  const locked=blocked||environmentDirty;
  const library=(role:'background'|'table',trashOnly=false)=><RegisteredMaterialLibrary key={role+(trashOnly?':trash':'')} role={role} base={base} visible={visible} disabled={locked} onChanged={onChanged} refreshKey={String(refreshKey)} trashOnly={trashOnly}/>;
  return <HubPage title="Material" intro="Alla bakgrunder och all bordsgrafik på ett ställe. Ladda upp, skapa med AI eller ersätt här; en miljö väljer sedan vad den tillåter, och spelborden får ändringen när de publiceras."
    note={environmentDirty?ENVIRONMENT_DRAFT_MESSAGE:blocked?'Klippkartan har ett osparat utkast eller en pågående import. Spara eller avsluta där innan du ändrar materialet.':undefined}>
    <nav aria-label="Filtrera material" className="mb-4 flex flex-wrap gap-2">{adminMaterialFilters.map(row=><Link key={row.id} href={materialHref(row.id,extra)} aria-current={row.id===materialFilter?'page':undefined}
      className={chipVariants({selected:row.id===materialFilter})}>{row.label}{counts&&<span className="font-mono tabular-nums text-sg-muted">{counts[row.id as 'bakgrund'|'bordsgrafik'|'arkiverat']}</span>}</Link>)}</nav>
    {game==='roulette'&&<Note className="mb-4">Visar material som passar roulette. Blackjackbordens grafik följer dealerns landningar och visas utan spelvalet.</Note>}
    {materialFilter==='arkiverat'&&<Footnote className="mb-3 mt-0">Arkiverat material kan återställas; permanent radering är ett eget steg. Arkiverade dealers finns under Dealers, arkiverade spelbord under Bolag och spelbord.</Footnote>}
    {materialFilter!=='arkiverat'&&library(materialFilter==='bakgrund'?'background':'table')}
    {materialFilter==='arkiverat'&&<div className="grid gap-4">{library('background',true)}{library('table',true)}</div>}
  </HubPage>;
}
