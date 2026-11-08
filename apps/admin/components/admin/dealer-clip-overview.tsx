'use client';

// Dealerns sida Klipp: klippen som spelets gång (dealer-clip-flow.tsx) och facket till höger (dealer-slot-panel.tsx),
// där tagningar byts, bedöms och laddas upp. Varje ändring sparas direkt; Spara och publicera står överst.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createStudioClient, type VideoInventory, type Workspace } from '../../client/admin/lib/connected-studio.mjs';
import { dealerCoverage, dealerTemplates, dealerUses } from '../../client/admin/lib/dealers/dealer-coverage.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { Badge, Btn, Crumbs, Note, Page } from '../portal/ui';
import { AdminTabs } from './admin-tabs';
import './admin-overview.css';
import { ClipFlowView, type RenderPanel } from './dealer-clip-flow';
import { dealerClipFlow } from './dealer-clips.mjs';
import { DEALERS_HREF, dealerIntro, dealerLandingsNote, dealerTabs } from './dealer-page.mjs';
import { DealerPublish } from './dealer-publish';
import { busyHold } from './dealer-slot.mjs';
import { DealerSlotPanel } from './dealer-slot-panel';
import { DealerTableButton } from './dealer-table-button';
import { useLeaveGuard } from './use-leave-guard';

const client = createStudioClient();

export function DealerClipOverview({ dealerId, name }: { dealerId: string; name: string }) {
  const [{ workspace, error }, setState] = useState<{ workspace: Workspace | null; error: string }>({ workspace: null, error: '' }), [attempt, setAttempt] = useState(0);
  // Upptagenheten räknas (busyHold): en sparning som blir klar släpper inte en uppladdning som pågår.
  const [busyCount, setBusyCount] = useState(0), [held, setHeld] = useState(false), busy = busyCount > 0;
  const holdBusy = useMemo(() => busyHold(setBusyCount), []);
  useEffect(() => {
    const controller = new AbortController();
    client.load(controller.signal).then(value => { if (!controller.signal.aborted) setState({ workspace: value, error: '' }); },
      cause => { if (!controller.signal.aborted) setState(current => ({ workspace: current.workspace, error: (cause as Error)?.message || 'Dealern kunde inte läsas.' })); });
    return () => controller.abort();
  }, [attempt]);
  const reload = useCallback(() => setAttempt(value => value + 1), []);
  const project = useCallback((value: StudioProject) => setState(current => ({ ...current, workspace: current.workspace && { ...current.workspace, project: value } })), []);
  const inventory = useCallback((value: VideoInventory) => setState(current => ({ ...current, workspace: current.workspace && { ...current.workspace, inventory: value } })), []);
  useLeaveGuard(busy, 'En uppladdning eller sparning pågår. Lämna sidan ändå?');
  const view = useMemo(() => {
    if (!workspace || !workspace.project.dealers.some(row => row.id === dealerId)) return null;
    const uses = dealerUses(workspace.catalog, dealerId);
    return { flow: dealerClipFlow(workspace.project, workspace.inventory, dealerId), complete: dealerCoverage(workspace.project, workspace.inventory, dealerId).complete, tables: uses.rooms.length,
      landings: dealerLandingsNote(workspace.project, dealerId),
      intro: dealerIntro({ operators: uses.operators, rooms: uses.rooms.length, scenes: dealerTemplates(workspace.project, dealerId).length }) };
  }, [workspace, dealerId]);
  const renderPanel = useCallback<RenderPanel>((row, nav) => workspace ? <DealerSlotPanel row={row} nav={nav} dealerId={dealerId} workspace={workspace} locked={held}
    holdBusy={holdBusy} pageBusy={busy} onProject={project} onInventory={inventory} onReload={reload} /> : null, [workspace, dealerId, held, holdBusy, busy, project, inventory, reload]);
  return <Page eyebrow={<Crumbs items={[{ label: 'Dealers', href: DEALERS_HREF }, { label: name }]} />}
    title={<>{name}{view ? <Badge tone={view.complete ? 'ok' : 'warn'} dot>{view.complete ? 'Redo för spel' : 'Klipp saknas'}</Badge> : null}</>}
    intro={view?.intro ?? (error ? undefined : 'Läser dealern…')}
    actions={<>{view && !view.tables ? <DealerTableButton dealerId={dealerId} name={name} /> : null}
      <DealerPublish dealerId={dealerId} dealerName={name} workspace={workspace} blockedBy={busy ? 'Vänta tills uppladdningen eller sparningen är klar.' : ''}
        onProject={project} onHold={setHeld} onChanged={reload} /></>}>
    <AdminTabs label="Dealern" items={dealerTabs(dealerId, 'klipp')} />
    {error ? <Note tone="danger" role="alert">{error} <Btn small onClick={reload}>Läs in igen</Btn></Note> : null}
    {view?.landings ? <Note role="status">{view.landings}</Note> : null}
    {workspace && !view ? <Note tone="warn" role="status">Dealern finns inte i det sparade projektet än.</Note> : null}
    {view ? <ClipFlowView flow={view.flow} renderPanel={renderPanel} /> : null}
  </Page>;
}
