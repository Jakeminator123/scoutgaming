'use client';

// Publicera på spelbordets kort: läget, knappen och bekräftelsen. Logiken ligger i table-publish.mjs.
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { Badge, Btn, ConfirmDialog, Note } from '../portal/ui';
import { createTablePublish, publishBlockers, publishChanges, publishView } from './table-publish.mjs';
import './admin-companies.css';

type Blocker = { code: string; text: string; href: string | null };
type View = ReturnType<typeof publishView>;
type Names = { dealerNames: Record<string, string>; rooms: { id: string; name: string }[] };
export type TablePublishProps = Names & { operatorId: string; roomId: string; roomName: string };

function BlockerList({ blockers }: { blockers: Blocker[] }) {
  return <Note tone="warn"><ul className="table-publish-list">{blockers.map((blocker, index) => <li key={index} data-blocker={blocker.code}>
    {blocker.text}{blocker.href ? <> <a href={blocker.href}>Öppna</a></> : null}
  </li>)}</ul></Note>;
}

/** Varför Publicera är gråad: tom när det finns något att publicera. */
export function publishReason(kind: View['kind'], publishing = false) {
  if (publishing) return '';
  return kind === 'published' ? 'Inget skiljer från det publicerade.' : kind === 'blocked' ? 'Åtgärda hindret först.' : kind === 'loading' ? 'Jämför först.' : kind === 'error' ? 'Jämförelsen saknas.' : '';
}

/** Kortets rad: Publicera syns alltid, aktiv när det finns något att publicera, annars gråad med orsaken. */
export function TablePublishStatus({ view, blockers = [], error = '', notice = '', publishing = false, onOpen, onReload }:
  { view: View; blockers?: Blocker[]; error?: string; notice?: string; publishing?: boolean; onOpen?: () => void; onReload?: () => void }) {
  const reload = <Btn tone="ghost" small onClick={onReload}>Läs in igen</Btn>;
  const hint = useId(), reason = publishReason(view.kind, publishing), ready = view.kind === 'changed';
  return <div className="table-publish" data-publish-state={view.kind}>
    <div className="table-publish-row">
      <span role="status">{view.kind === 'published' ? <Badge tone="ok" dot>{view.text}</Badge>
        : view.kind === 'changed' ? <Badge tone="accent" dot>{view.text}</Badge>
          : view.kind === 'blocked' ? <Badge tone="warn" dot>{view.text}</Badge>
            : view.kind === 'loading' ? <span className="small muted">{view.text}</span> : null}</span>
      <Btn tone={ready ? 'primary' : 'default'} small disabled={publishing || !ready} onClick={onOpen} aria-describedby={reason ? hint : undefined}>{publishing ? 'Publicerar…' : 'Publicera'}</Btn>
      {reason && view.kind !== 'loading' ? <span id={hint} className="small muted">{reason}</span> : reason ? <span id={hint} hidden>{reason}</span> : null}
      {view.kind === 'blocked' || view.kind === 'published' || (view.kind === 'changed' && error) ? reload : null}
    </div>
    {view.kind === 'blocked' && blockers.length ? <BlockerList blockers={blockers} /> : null}
    {view.kind === 'error' ? <Note tone="danger" role="alert">{view.text} {reload}</Note> : null}
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    {notice && view.kind !== 'published' ? <p className="small muted" role="status">{notice}</p> : null}
  </div>;
}

export function TablePublish({ operatorId, roomId, roomName, dealerNames, rooms }: TablePublishProps) {
  const [flow] = useState(() => createTablePublish({ operatorId, roomId }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useEffect(() => { void flow.load(); return () => flow.stop(); }, [flow]);
  const view = publishView(state);
  const names = { dealerNames, rooms };
  const blockers = publishBlockers(state.preview, { operatorId, roomId, ...names });
  const changes = state.preview ? publishChanges(state.preview, names) : [];
  const confirmable = view.canPublish && !state.publishing;
  const reload = <Btn tone="ghost" small onClick={() => void flow.read()}>Läs in igen</Btn>;
  const description = !view.canPublish ? undefined : changes.length ? 'Det här blir synligt för spelare.' : 'Spelbordets sparade läge blir synligt för spelare.';
  return <>
    <TablePublishStatus view={view} blockers={blockers} error={state.open ? '' : state.error} notice={state.open ? '' : state.notice} publishing={state.publishing}
      onOpen={() => void flow.open()} onReload={() => void flow.read()} />
    <ConfirmDialog open={state.open} title={`Publicera ${roomName}`} danger={false} description={description} consequences={view.canPublish ? changes : []}
      confirmLabel={state.publishing ? 'Publicerar…' : 'Publicera'} confirmDisabled={!confirmable} onConfirm={() => void flow.publish()} onCancel={() => flow.close()}>
      {state.status === 'loading' ? <p className="small muted" role="status">Jämför med det publicerade…</p> : null}
      {state.status === 'ready' && !view.canPublish && !blockers.length && !state.notice ? <p className="small muted" role="status">{view.kind === 'published' ? 'Inget att publicera.' : view.text}</p> : null}
      {blockers.length ? <BlockerList blockers={blockers} /> : null}
      {state.preview?.materialWarnings?.length ? <Note tone="warn">Bolagets material har varningar som följer med publiceringen.</Note> : null}
      {state.status === 'error' ? <Note tone="danger" role="alert">{state.readError} {reload}</Note> : null}
      {state.error ? <Note tone="danger" role="alert">{state.error} {state.status === 'ready' ? reload : null}</Note> : null}
      {state.notice ? <p className="small muted" role="status">{state.notice}</p> : null}
    </ConfirmDialog>
  </>;
}
