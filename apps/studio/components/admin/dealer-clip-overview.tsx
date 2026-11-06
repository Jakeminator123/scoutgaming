'use client';

// Dealerns sida Klipp: klippen som spelets gång (dealer-clip-flow.tsx), lästa ur samma arbetsyta som klippkartan.
// Sidan läser bara. Klippen läggs till, byts och mäts i klippkartan, som har en egen adress (dealerMapHref).
import { useEffect, useMemo, useState } from 'react';
import { createStudioClient, type Workspace } from '../../client/admin/lib/connected-studio.mjs';
import { dealerCoverage, dealerTemplates, dealerUses } from '../../client/admin/lib/dealers/dealer-coverage.mjs';
import { Badge, Btn, Crumbs, Note, Page } from '../portal/ui';
import { AdminTabs } from './admin-tabs';
import './admin-overview.css';
import { ClipFlowView } from './dealer-clip-flow';
import { dealerClipFlow, dealerMapHref } from './dealer-clips.mjs';
import { DEALERS_HREF, dealerIntro, dealerTabs } from './dealer-page.mjs';
import { DealerTableButton } from './dealer-table-button';

const client = createStudioClient();

export function DealerClipOverview({ dealerId, name }: { dealerId: string; name: string }) {
  const [{ workspace, error }, setState] = useState<{ workspace: Workspace | null; error: string }>({ workspace: null, error: '' }), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({ workspace: null, error: '' });
    client.load(controller.signal).then(value => { if (!controller.signal.aborted) setState({ workspace: value, error: '' }); },
      cause => { if (!controller.signal.aborted) setState({ workspace: null, error: (cause as Error)?.message || 'Dealern kunde inte läsas.' }); });
    return () => controller.abort();
  }, [attempt]);
  const view = useMemo(() => {
    if (!workspace || !workspace.project.dealers.some(row => row.id === dealerId)) return null;
    const uses = dealerUses(workspace.catalog, dealerId);
    return { flow: dealerClipFlow(workspace.project, workspace.inventory, dealerId), complete: dealerCoverage(workspace.project, workspace.inventory, dealerId).complete, tables: uses.rooms.length,
      intro: dealerIntro({ operators: uses.operators, rooms: uses.rooms.length, scenes: dealerTemplates(workspace.project, dealerId).length }) };
  }, [workspace, dealerId]);
  const mapHref = dealerMapHref(dealerId);
  return <Page eyebrow={<Crumbs items={[{ label: 'Dealers', href: DEALERS_HREF }, { label: name }]} />}
    title={<>{name}{view ? <Badge tone={view.complete ? 'ok' : 'warn'} dot>{view.complete ? 'Redo för spel' : 'Klipp saknas'}</Badge> : null}</>}
    intro={view?.intro ?? (error ? undefined : 'Läser dealern…')}
    actions={<>{view && !view.tables ? <DealerTableButton dealerId={dealerId} name={name} /> : null}<Btn href={mapHref}>Ändra klipp</Btn></>}>
    <AdminTabs label="Dealern" items={dealerTabs(dealerId, 'klipp')} />
    {error ? <Note tone="danger" role="alert">{error} <Btn small onClick={() => setAttempt(value => value + 1)}>Läs in igen</Btn></Note> : null}
    {workspace && !view ? <Note tone="warn" role="status">Dealern finns inte i det sparade projektet än. Öppna Ändra klipp för att lägga till klipp.</Note> : null}
    {view ? <ClipFlowView flow={view.flow} mapHref={mapHref} /> : null}
  </Page>;
}
