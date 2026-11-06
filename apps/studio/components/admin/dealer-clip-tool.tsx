'use client';

// Dealerns sida Klipp: gamla Admins klippkarta hel, med samma anrop och samma sparning. Sidan kopplar ihop samma
// delar som client/admin/entry.tsx och dealer-hub.tsx gör i gamla Admin. Klippkartan vaktar själv osparat arbete.
import React, { useCallback, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import Link, { useSearchParams } from '../../client/runtime/navigation';
import ClipWorkspace from '../../client/admin/components/studio/clip-workspace';
import { DealerTimingAction } from '../../client/admin/components/studio/clip-timing';
import { ConnectedClipMap, type ClipMapWorkspace } from '../../client/admin/components/studio/connected-clip-map';
import { DealerRelease } from '../../client/admin/components/studio/dealer-release';
import { ScenePreview } from '../../client/admin/components/studio/scene-preview';
import { PreviewFlyout } from '../../client/admin/components/ui/hub';
import { buttonVariants, cn, Footnote, plural } from '../../client/admin/components/ui/kit';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { dealerUnsavedLabel, type DealerDraftControl } from '../../client/admin/lib/dealer-release.mjs';
import { dealerCoverage, dealerTemplates, dealerUses } from '../../client/admin/lib/dealers/dealer-coverage.mjs';
import { Badge, Crumbs, Page } from '../portal/ui';
import { AdminTabs } from './admin-tabs';
import { dealerMapHref } from './dealer-clips.mjs';
import { DEALERS_HREF, SCENES_HREF, dealerHref, dealerIntro, dealerTabs } from './dealer-page.mjs';
import { DealerTableButton } from './dealer-table-button';
import { sceneHref } from './scene-edit.mjs';
import { ToolSurface } from './tool-surface';

function Meter({ label, part }: { label: string; part: { bound: number; total: number } }) {
  const share = part.total ? part.bound / part.total : 0;
  return <div className="grid min-w-[120px] flex-1 gap-1.5"><div className="flex items-baseline justify-between text-xs text-sg-muted"><span>{label}</span><b className="font-semibold tabular-nums text-sg-text">{part.bound}/{part.total}</b></div>
    <div className="h-1.5 overflow-hidden rounded-full bg-sg-hover"><div className={cn('h-full rounded-full', share >= 1 ? 'bg-sg-ok' : 'bg-sg-warn')} style={{ width: `${Math.round(share * 100)}%` }} /></div></div>;
}

function DealerPreview({ dealerId, scenes, saved, workspace }: { dealerId: string; scenes: { id: string; label: string }[]; saved: StudioProject | null; workspace: ClipMapWorkspace | null }) {
  const [open, setOpen] = useState(false), [sceneId, setSceneId] = useState('');
  const scene = scenes.find(row => row.id === sceneId) ?? scenes[0];
  return <PreviewFlyout title="Förhandsvisning · sparad scen" open={open} onOpenChange={setOpen}>
    {scenes.length > 1 && <label className="mb-3 grid gap-1.5 text-[13px] font-semibold">Scen<select value={scene?.id ?? ''} onChange={event => setSceneId(event.target.value)} className="h-9 rounded-lg border border-sg-border bg-sg-surface px-2.5 font-normal text-sg-text">{scenes.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}</select></label>}
    {!scenes.length && <p className="m-0 text-[13px] text-sg-muted">Ingen scen tillåter dealern ännu. <a className="text-sg-accent-text underline" href={SCENES_HREF}>Till Scener</a></p>}
    {scene && <ScenePreview active={open} laneId={scene.id} dealerId={dealerId} game="blackjack" revision={saved?.revision} saved={workspace ? { project: saved ?? workspace.project, inventory: workspace.inventory } : null} />}
    <Footnote>Visar den sparade scenen med dealerns vila, så som den ser ut på dator.</Footnote>
  </PreviewFlyout>;
}

/** `map` säger att klippkartan står på sin egen adress under dealern (dealerMapHref): sidan Klipp är då översikten. */
export function DealerClipTool({ dealerId, name, map = false }: { dealerId: string; name: string; map?: boolean }) {
  const query = useSearchParams();
  const base = map ? dealerMapHref(dealerId) : dealerHref(dealerId);
  const route = useMemo(() => ({ kind: 'dealer' as const, dealerId, base, scenes: { list: SCENES_HREF, scene: sceneHref } }), [dealerId, base]);
  const [dirty, setDirty] = useState(false), [importBusy, setImportBusy] = useState(false), [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState<DealerDraftControl | null>(null);
  const [{ current: workspace, saved }, setWorkspace] = useState<{ current: ClipMapWorkspace | null; saved: StudioProject | null }>({ current: null, saved: null });
  const workspaceChanged = useCallback((current: ClipMapWorkspace | null, value: StudioProject | null) => setWorkspace({ current, saved: value }), []);
  const materialChanged = useCallback(() => setRefresh(value => value + 1), []);

  const known = workspace?.project.dealers.some(row => row.id === dealerId) ?? false;
  const coverage = workspace && known ? dealerCoverage(workspace.project, workspace.inventory, dealerId) : null;
  const scenes = workspace && known ? dealerTemplates(workspace.project, dealerId) : [];
  const uses = workspace && known ? dealerUses(workspace.catalog, dealerId) : null;
  const unsaved = known ? dealerUnsavedLabel({ clipMap: Boolean(draft?.dealerId === dealerId && draft.unsaved), version: false }) : '';

  return <Page eyebrow={<Crumbs items={map ? [{ label: 'Dealers', href: DEALERS_HREF }, { label: name, href: dealerHref(dealerId) }, { label: 'Ändra klipp' }] : [{ label: 'Dealers', href: DEALERS_HREF }, { label: name }]} />}
    title={<>{name}{coverage ? <Badge tone={coverage.complete ? 'ok' : 'warn'} dot>{coverage.complete ? 'Redo för spel' : 'Klipp saknas'}</Badge> : null}{unsaved ? <Badge tone="warn" dot>{unsaved}</Badge> : null}</>}
    intro={uses ? dealerIntro({ operators: uses.operators, rooms: uses.rooms.length, scenes: scenes.length }) : 'Läser dealern…'}
    actions={<>{uses && !uses.rooms.length ? <DealerTableButton dealerId={dealerId} name={name} /> : null}<ToolSurface><div className="flex flex-wrap items-center gap-2">
      {known && <DealerRelease dealerId={dealerId} dealerName={name} workspace={workspace} control={draft} importBusy={importBusy} onChanged={materialChanged} />}
      {known && <Link className={buttonVariants()} href={`${base}?${new URLSearchParams({ flik: 'klipp', panel: 'intake' })}`}><Upload aria-hidden="true" />Lägg till klipp</Link>}
    </div></ToolSurface></>}>
    <AdminTabs label="Dealern" items={dealerTabs(dealerId, 'klipp')} />
    <ToolSurface>
      {coverage && <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-[10px] border border-sg-border bg-sg-surface px-4 py-3">
        <span className="text-[12.5px] font-semibold text-sg-text">Krävs för spel</span>
        <Meter label="Giv" part={coverage.deal} /><Meter label="Tal" part={coverage.speech} /><Meter label="Vila" part={coverage.idle} />
        <span className="text-xs text-sg-faint">Skoövergångar och {plural(coverage.optional.total, 'replik', 'repliker')} är frivilliga.</span>
        <div className="ml-auto"><DealerTimingAction inventory={workspace?.inventory} dealerId={dealerId} onDone={materialChanged} /></div>
      </div>}
      <ClipWorkspace active dealerId={dealerId} base={base} onImportBusyChange={setImportBusy} registrationBlocked={dirty} onRegistered={materialChanged}>
        <ConnectedClipMap route={route} active={query.get('tool') !== 'import'} onDirtyChange={setDirty} onWorkspaceChange={workspaceChanged} refreshKey={refresh} onDraftControl={setDraft} />
      </ClipWorkspace>
      {known && <DealerPreview dealerId={dealerId} scenes={scenes} saved={saved} workspace={workspace} />}
    </ToolSurface>
  </Page>;
}
