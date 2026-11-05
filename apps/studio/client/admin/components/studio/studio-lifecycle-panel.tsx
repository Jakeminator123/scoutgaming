'use client';
import { useEffect, useRef, useState } from 'react';
import { Archive, RotateCcw } from 'lucide-react';
import type { StudioProject } from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import { validateProject } from '../../../../../../packages/presentation/contracts/studio-model.mjs';
import { createDealerSet, dealerSetsForClip, editDealerSet, removeDealerSet, validateDealerSetBindings } from '../../../../../../packages/presentation/contracts/dealer-sets.mjs';
import type { Catalog, VideoInventory } from '../../lib/connected-studio.mjs';
import { lifecycleBank, lifecycleClipReferences, lifecycleMessage } from '../../lib/studio-lifecycle.mjs';
import Link from '../../../runtime/navigation';
import { ClipDeleteAction, type ClipDeleteResult } from './clip-delete-action';

const button = 'inline-flex items-center justify-center gap-2 rounded border border-sg-line px-3 py-2 text-xs disabled:opacity-40';
const input = 'min-w-0 rounded border border-sg-line bg-sg-bg p-2 text-xs';
// Clips and categories of one dealer. Each clip has Ta bort (Q7) with the server's check; the whole dealer
// is removed under Dealers (dealer-directory.tsx).
export type StudioLifecyclePanelProps = {
  project: StudioProject; inventory: VideoInventory; catalog: Catalog; dealerId: string; blocked?: boolean;
  onReload: () => void|Promise<void>; onBusyChange?: (busy: boolean) => void;
  onEdit?: (project: StudioProject) => void; editBlocked?: boolean;
};

function DealerSetManager({ project, inventory, dealerId, disabled, onEdit }: { project: StudioProject; inventory: VideoInventory; dealerId: string; disabled: boolean; onEdit?: (project: StudioProject) => void }) {
  const [chosen, setChosen] = useState(''), [name, setName] = useState(''), [newName, setNewName] = useState('');
  const [message, setMessage] = useState('');
  const [intent, setIntent] = useState<{ id: string; action: 'archive'|'restore'|'detach'|'remove'; fingerprint: string }|null>(null);
  const sets = (project.dealerSets ?? []).filter(row => row.dealerId === dealerId);
  const set = sets.find(row => row.id === chosen);
  const canEdit = !disabled && Boolean(onEdit) && project.dealers.some(row => row.id === dealerId);
  useEffect(() => { setChosen(''); setNewName(''); setMessage(''); setIntent(null); }, [dealerId]);
  useEffect(() => { setName(set?.name ?? ''); setIntent(null); }, [set]);
  function apply(next: StudioProject, notice: string) {
    if (!canEdit) return;
    try { validateProject(next); validateDealerSetBindings(next, inventory); onEdit?.(next); setMessage(notice + ' Spara Studio-utkastet för att behålla ändringen.'); setIntent(null); }
    catch (cause) { setMessage(lifecycleMessage(cause)); }
  }
  function create() {
    if (!newName.trim() || !canEdit) return;
    const id = 'set-' + crypto.randomUUID();
    try { apply(createDealerSet(project, { id, name: newName, dealerId }), 'Kategorin skapades under denna dealer.'); setChosen(id); setNewName(''); }
    catch (cause) { setMessage(lifecycleMessage(cause)); }
  }
  const intentSet = intent && intent.fingerprint === JSON.stringify(set) && intent.id === set?.id ? set : null;
  function confirmIntent() {
    if (!intent || !intentSet || !canEdit) return;
    try {
      const next = intent.action === 'remove' ? removeDealerSet(project, intent.id)
        : editDealerSet(project, intent.id, intent.action === 'detach' ? { clipIds: [] } : { archived: intent.action === 'archive' });
      apply(next, intent.action === 'remove' ? 'Kategori och medlemskap borttagna. Alla mediafiler är kvar.'
        : intent.action === 'detach' ? 'Medlemskap bortkopplade. Kategorin och alla mediafiler är kvar.'
        : intent.action === 'archive' ? 'Kategorin arkiverades. Klippen och deras användning är oförändrade.' : 'Kategorin återställdes med samma klippmedlemskap.');
    } catch (cause) { setMessage(lifecycleMessage(cause)); }
  }
  const clips = inventory.videos.filter(row => row.classification?.dealerId === dealerId && !row.classification.archived && !(row as { deletion?: unknown }).deletion);
  return <section className="space-y-3" aria-label="Set och kategorier">
    <p className="text-sg-muted">Ett set är en egen kategori under dealeridentiteten. Du kan exempelvis skapa PAOW3 under PAOW utan att registrera en ny dealer. Kategorier är arbetsmaterial; publicerade bolagspaket behåller sina frysta versioner.</p>
    {!onEdit && <p role="status" className="text-amber-300">Kategoriernas utkastredigering är inte ansluten i denna vy.</p>}
    <div className="flex gap-2"><label className="flex min-w-0 flex-1 flex-col gap-1 text-sg-muted">Ny kategori<input className={input} maxLength={120} placeholder="Exempel: PAOW3" value={newName} disabled={!canEdit} onChange={event => setNewName(event.target.value)} /></label><button type="button" className={button + ' self-end'} disabled={!canEdit || !newName.trim()} onClick={create}>Skapa</button></div>
    <label className="flex flex-col gap-1 text-sg-muted">Kategori<select className={input} value={chosen} disabled={disabled} onChange={event => { setChosen(event.target.value); setMessage(''); }}><option value="">Välj kategori ({sets.length})</option>{sets.map(row => <option key={row.id} value={row.id}>{row.name}{row.archived ? ' · arkiv' : ''} · {row.clipIds.length} klipp</option>)}</select></label>
    {message && <p role="status" className="text-sg-muted">{message}</p>}
    {set && <>
      <div className="rounded border border-sg-line p-3"><p className="text-sg-muted">{set.archived ? 'Arkiverad kategori' : 'Aktiv kategori'} · {set.clipIds.length} medlemskap · <code>{set.id}</code></p>
        <div className="mt-3 flex gap-2"><label className="flex min-w-0 flex-1 flex-col gap-1">Namn<input className={input} value={name} maxLength={120} disabled={!canEdit} onChange={event => setName(event.target.value)} /></label><button className={button + ' self-end'} type="button" disabled={!canEdit || !name.trim() || name.trim() === set.name} onClick={() => { try { apply(editDealerSet(project, set.id, { name }), 'Kategorins namn ändrades.'); } catch (cause) { setMessage(lifecycleMessage(cause)); } }}>Byt namn</button></div>
        <button type="button" className={button + ' mt-3'} disabled={!canEdit} onClick={() => setIntent({ id: set.id, action: set.archived ? 'restore' : 'archive', fingerprint: JSON.stringify(set) })}>{set.archived ? <RotateCcw size={13} /> : <Archive size={13} />}{set.archived ? 'Återställ bara kategorin' : 'Arkivera bara kategorin'}</button>
      </div>
      <div className="max-h-72 space-y-2 overflow-y-auto" aria-label="Exakta klippmedlemskap">
        {clips.map(video => {
          const others = dealerSetsForClip(project, video.id).filter(row => row.id !== set.id);
          return <div className="rounded border border-sg-line p-2" key={video.id}><label className="flex items-start gap-2"><input type="checkbox" checked={set.clipIds.includes(video.id)} disabled={!canEdit || set.archived || !(video as { revision?: string }).revision || !video.available || video.integrity === 'unavailable'} onChange={event => { try { apply(editDealerSet(project, set.id, { clipIds: event.target.checked ? [...set.clipIds, video.id] : set.clipIds.filter(id => id !== video.id) }), 'Kategorins medlemskap ändrades. Mediafilen är kvar.'); } catch (cause) { setMessage(lifecycleMessage(cause)); } }} /><span className="min-w-0">{video.classification?.label ?? video.label}<code className="mt-1 block break-all text-[10px] text-sg-muted">{video.id}</code></span></label>{others.length > 0 && <p className="mt-1 text-sg-muted">Delas med: {others.map(row => row.name + (row.archived ? ' (arkiv)' : '')).join(', ')}</p>}</div>;
        })}
        {!clips.length && <p className="text-sg-muted">Inga aktiva registrerade klipp för denna dealer.</p>}
      </div>
      <details className="rounded border border-sg-line p-3"><summary className="cursor-pointer">Koppla loss eller ta bort kategorietiketten</summary><p className="my-2 text-sg-muted">Detta ändrar bara kategorin och dess medlemskap. Klippen ligger kvar och deras andra kategorier, spelkopplingar och publiceringar bevaras.</p><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={!canEdit || !set.clipIds.length} onClick={() => setIntent({ id: set.id, action: 'detach', fingerprint: JSON.stringify(set) })}>Koppla loss alla medlemskap</button><button type="button" className={button} disabled={!canEdit} onClick={() => setIntent({ id: set.id, action: 'remove', fingerprint: JSON.stringify(set) })}>Ta bort kategorietiketten</button></div></details>
      {intent && intentSet && <div className="rounded border border-sg-lime/40 p-3"><strong>{intent.action === 'archive' ? 'Arkivera bara' : intent.action === 'restore' ? 'Återställ bara' : intent.action === 'detach' ? 'Koppla loss medlemmar från' : 'Ta bort etiketten'} {intentSet.name}?</strong><p className="my-2 text-sg-muted">{intentSet.clipIds.length} klipp {['archive', 'restore'].includes(intent.action) ? 'behåller sina medlemskap' : 'kopplas loss från denna kategori'}. Alla mediafiler och publicerade versioner är kvar.</p><ul className="my-2 space-y-1">{intentSet.clipIds.map(id => <li key={id}>{inventory.videos.find(row => row.id === id)?.label ?? id}{dealerSetsForClip(project, id).filter(row => row.id !== intentSet.id).length ? ' · finns även i ' + dealerSetsForClip(project, id).filter(row => row.id !== intentSet.id).map(row => row.name).join(', ') : ''}</li>)}</ul><div className="flex gap-2"><button type="button" className={button} disabled={!canEdit} onClick={confirmIntent}>Bekräfta kategoriändringen</button><button type="button" className={button} onClick={() => setIntent(null)}>Avbryt</button></div></div>}
    </>}
  </section>;
}

export function StudioLifecyclePanel({ project, inventory, catalog, dealerId, blocked = false, onReload, onBusyChange, onEdit, editBlocked = blocked }: StudioLifecyclePanelProps) {
  const [selectedDealer, setSelectedDealer] = useState(dealerId);
  const [view, setView] = useState<'sets'|'clips'>('sets');
  const [busy, setBusy] = useState(false), [invalidated, setInvalidated] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const current = useRef({ onReload, onBusyChange });
  current.current = { onReload, onBusyChange };
  useEffect(() => { setSelectedDealer(dealerId); }, [dealerId]);
  useEffect(() => { setError(''); setNotice(''); }, [selectedDealer]);
  useEffect(() => { setInvalidated(false); }, [project, inventory]);
  const bank = lifecycleBank(project, inventory, catalog, selectedDealer);
  const disabled = blocked || busy || invalidated;
  async function reload() {
    setInvalidated(true);
    try { await current.current.onReload(); } catch { setError('Registret kunde inte läsas om.'); }
  }
  function clipDone(result: ClipDeleteResult) {
    if (result.kind !== 'deleted') return;
    setError(''); setNotice(result.notice);
    void reload();
  }
  function childBusy(value: boolean) { setBusy(value); current.current.onBusyChange?.(value); }
  return <section className="studio-lifecycle-panel flex flex-col gap-4 text-xs" aria-label="Klipp och kategorier">
    <header><p className="font-mono text-[10px] uppercase tracking-widest text-sg-muted">Registrerade resurser</p><h2 className="mt-1 text-base font-semibold">Klipp och kategorier</h2></header>
    <label className="flex flex-col gap-1 text-sg-muted">Dealeridentitet
      <select className={input} value={selectedDealer} disabled={busy} onChange={event => setSelectedDealer(event.target.value)}>
        {!catalog.administration.dealers.some(row => row.id === selectedDealer) && <option value="">Välj en registrerad dealer</option>}
        {catalog.administration.dealers.map(row => <option key={row.id} value={row.id}>{row.name} · {row.id}{row.archived ? ' · arkiverad' : ''}</option>)}
      </select>
    </label>
    {blocked && (view === 'clips' || editBlocked) && <p role="status" className="text-amber-300">Spara eller kasta det pågående utkastet innan du tar bort klipp.</p>}
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {notice && <p role="status" className="text-sg-lime">{notice}</p>}
    {invalidated && !busy && <button type="button" className={button} disabled={blocked} onClick={() => void onReload()}><RotateCcw size={13} /> Läs om registret</button>}
    {!bank ? <p>Ingen sådan dealer finns i de inlästa registren. En ny setversion måste registreras innan den får media och åtgärder.</p> : <>
      <div className="rounded border border-sg-line p-3"><strong>{bank.dealer.label}</strong><p className="mt-1 text-sg-muted" title={'Dealer-id: '+bank.dealer.id}>{bank.archived ? 'Arkiverad' : 'Aktiv'} · {bank.videos.length===1?'1 mediafil':`${bank.videos.length} mediafiler`}</p>
        <p className="mt-2 text-sg-muted">Namnet är en etikett för denna identitet. Namn och versionsliknande ID:n skapar inte separata set.</p>
      </div>
      <nav className="flex gap-2" aria-label="Klipp och kategorier"><button type="button" className={button} disabled={busy} aria-pressed={view === 'sets'} onClick={() => setView('sets')}>Set & kategorier</button><button type="button" className={button} disabled={busy} aria-pressed={view === 'clips'} onClick={() => setView('clips')}>Klipp</button></nav>
      {view === 'sets' ? <DealerSetManager project={project} inventory={inventory} dealerId={selectedDealer} disabled={editBlocked || busy || invalidated} onEdit={onEdit} /> : <>
      <details className="rounded border border-sg-line p-3"><summary className="cursor-pointer">Miljöer & användning ({bank.compositions.length})</summary>
        {bank.compositions.length ? <ul className="mt-2 space-y-1">{bank.compositions.map(row => <li key={row.id}>{row.label} <code className="text-sg-muted">{row.id}</code></li>)}</ul> : <p className="mt-2 text-sg-muted">Inga kopplade miljöer.</p>}
        <p className="mt-3 text-sg-muted">Spelbord som använder dealeridentiteten:</p>
        {bank.rooms.length ? <ul className="mt-1 space-y-1">{bank.rooms.map(row => <li key={row.id}>{row.name} · {catalog.administration.operators.find(operator => operator.id === row.operatorId)?.name ?? row.operatorId} · {row.published ? 'Publicerat' : 'Sparat utkast'}</li>)}</ul> : <p className="mt-1 text-sg-muted">Inga sådana spelbord i detta register.</p>}
        <p className="mt-3 text-sg-muted">Ta bort visar serverns kontroll av andra arbetsytor och publicerade versioner innan du bekräftar.</p>
      </details>
      <p className="text-sg-muted">Ta bort visar först var klippet används. Klippet försvinner ur klippkartan och spelarens val; filen raderas när inget annat pekar på den.</p>
      <div className="max-h-80 space-y-2 overflow-y-auto" aria-label="Registrerade klipp">
        {!bank.videos.length && <p className="text-sg-muted">Inga klipp för denna dealer.</p>}
        {bank.videos.map(video => {
          const references = lifecycleClipReferences(project, video.id, { includeArchive: true });
          return <article key={video.id} className="rounded border border-sg-line p-3">
            <p className="m-0"><strong>{video.classification?.label ?? video.label}</strong><span className="mt-1 block break-all text-[10px] text-sg-muted">{video.id} · {video.classification?.eventId ?? 'Äldre bank'}{video.classification?.situation ? ` · ${video.classification.situation}` : ''}{video.classification?.archived ? ' · arkiverat' : ''}</span></p>
            {references.length > 0 && <ul className="mt-2 space-y-1 text-sg-muted">{references.map(row => <li key={row.kind + row.label}>Används: {row.label}</li>)}</ul>}
            {video.deletion ? <p className="mt-2 text-sg-muted">Borttaget. Filen raderas senare, när inget annat pekar på den.</p>
              : <div className="mt-2 flex flex-wrap gap-2"><ClipDeleteAction inventory={inventory} catalog={catalog} dealerId={selectedDealer} videoId={video.id} disabled={disabled} onBusyChange={childBusy} onDone={clipDone} /></div>}
          </article>;
        })}
      </div>
      <p className="text-sg-muted">Hela dealern tas bort under <Link href="/admin/dealers">Dealers</Link>.</p>
      </>}
    </>}
  </section>;
}
