'use client';

// Sätt vid bord: knappen på dealerns sida och dialogen. Logiken ligger i dealer-table-flow.mjs.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Badge, Btn, ConfirmDialog, Note, type Tone } from '../portal/ui';
import { createDealerTable, DEALER_TABLE_STEPS, dealerTableView } from './dealer-table-flow.mjs';
import { LIMIT_OPTIONS } from './new-table-flow.mjs';
import { Pick } from './new-table-button';
import './admin-companies.css';

const STEP_CHIPS: Record<string, [Tone, string]> = { running: ['info', 'Pågår'], done: ['ok', 'Klart'], stopped: ['warn', 'Hinder'] };
const LANGUAGES = [['en', 'Engelska'], ['sv', 'Svenska']] as const;

/** `start` öppnar dialogen direkt och utan egen knapp (Ny scen på Scener); `onClosed` säger till när den stängs. */
export function DealerTableButton({ dealerId, name, start = false, onClosed }: { dealerId: string; name: string; start?: boolean; onClosed?: () => void }) {
  const [flow] = useState(() => createDealerTable({ dealerId, dealerLabel: name }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useEffect(() => { if (start) void flow.open(); return () => flow.stop(); }, [flow, start]);
  const view = dealerTableView(state), { choice, busy, result } = state, { stop, finished, background } = view;
  const locked = busy || finished || state.uncertain;
  const close = () => { if (!busy && state.changed) window.location.reload(); else { flow.close(); onClosed?.(); } };
  const confirmLabel = finished || stop?.link ? undefined : stop?.action ? stop.actionLabel : busy ? 'Skapar…' : 'Sätt vid bord';
  const confirm = () => { if (stop?.action === 'reload') void flow.reload(); else void flow.start(); };
  return <>
    {start ? null : <Btn onClick={() => void flow.open()}>Sätt vid bord</Btn>}
    <ConfirmDialog open={state.open} danger={false} title={`Sätt ${name} vid bord`} description="Scenen får standardbordet. Spelbordet blir öppet och spelbart när stegen är klara."
      cancelLabel={finished ? 'Stäng' : 'Avbryt'} confirmLabel={state.hinder ? undefined : confirmLabel} confirmDisabled={stop?.action ? busy : !view.canStart} onConfirm={confirm} onCancel={close}>
      {state.loadError ? <Note tone="danger" role="alert">{state.loadError} <Btn small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
      {state.loading ? <p className="small muted" role="status">Läser bolag, bakgrunder och standardbord…</p> : null}
      {state.hinder ? <Note tone="warn" role="status">{state.hinder}</Note> : null}
      {choice && !state.hinder ? <div className="stack">
        <Pick id="dealer-table-company" label="Bolag" value={choice.operatorId} disabled={locked} options={[...(choice.operatorId ? [] : [['', 'Välj bolag'] as const]), ...state.companies.map(row => [row.id, row.name] as const)]} onChange={value => { if (value) flow.change({ operatorId: value }); }} />
        <Pick id="dealer-table-background" label="Bakgrund" value={choice.backgroundId} disabled={locked} onChange={value => flow.change({ backgroundId: value })}
          options={[['', 'Välj bakgrund'] as const, ...state.backgrounds.map(row => [row.id, row.name] as const), ...state.small.map(row => [row.id, `${row.name} · ${row.gap}`, true] as const)]} />
        {background ? <img src={background.image} alt="" className="dealer-table-preview" /> : null}
        <details><summary className="small">Namn, språk och insats</summary>
          <div className="grid c2 mt">
            <div className="field"><label htmlFor="dealer-table-name">Spelbordets namn</label>
              <input id="dealer-table-name" className="input" value={choice.name} maxLength={100} disabled={locked} onChange={event => flow.change({ name: event.target.value })} /></div>
            <Pick id="dealer-table-language" label="Bordsspråk" value={choice.language} disabled={locked} options={LANGUAGES} onChange={value => flow.change({ language: value as typeof choice.language })} />
            <Pick id="dealer-table-limit" label="Insatsprofil" value={choice.limitPreset} disabled={locked} options={LIMIT_OPTIONS} onChange={value => flow.change({ limitPreset: value as typeof choice.limitPreset })} />
          </div>
        </details>
        {busy || result ? <ol className="table-steps" aria-label="Stegen">{DEALER_TABLE_STEPS.map(([id, label]) => { const row = state.steps[id], chip = row ? STEP_CHIPS[row.status] ?? ['', ''] : (['', 'Väntar'] as [Tone, string]);
          return <li key={id} data-step={id}><Badge tone={chip[0]}>{chip[1]}</Badge><b>{label}</b>{row?.text ? <span className="small muted">{row.text}</span> : null}</li>; })}</ol> : null}
        {stop ? <Note tone="warn" role="alert">{stop.text}</Note> : null}
        {stop?.link ? <div className="actions end"><Btn tone="primary" href={stop.link.href}>{stop.link.label}</Btn></div> : null}
        {result?.ok ? <>
          <Note tone="accent" role="status">{result.room.name} är öppet och publicerat. Spelare kan sätta sig nu.</Note>
          <div className="actions end"><Btn href={view.tableHref}>Öppna bolaget</Btn><Btn tone="primary" href={result.playUrl} target="_blank" rel="noopener">Öppna i spelet</Btn></div>
        </> : null}
      </div> : null}
    </ConfirmDialog>
  </>;
}
