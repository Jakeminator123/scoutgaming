'use client';

// Nytt spelbord: sidans primära knapp och dialogen. Logiken ligger i new-table-flow.mjs.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Badge, Btn, ConfirmDialog, Note, type Tone } from '../portal/ui';
import { companyPageHref } from './admin-companies.mjs';
import { createNewTable, LIMIT_OPTIONS, NO_DEALER_TEXT, TABLE_STEPS, tableView, type NewTableCompany } from './new-table-flow.mjs';
import './admin-companies.css';

const STEP_CHIPS: Record<string, [Tone, string]> = { running: ['info', 'Pågår'], done: ['ok', 'Klart'], skipped: ['', 'Behövs inte'], stopped: ['warn', 'Hinder'] };

/** Ett val: [värde, text] eller [värde, text, true] för ett som visas men inte går att välja (en för liten bakgrund). */
export type PickOption = readonly [string, string] | readonly [string, string, boolean];
export function Pick({ id, label, value, disabled, options, onChange }: { id: string; label: string; value: string; disabled: boolean; options: readonly PickOption[]; onChange: (value: string) => void }) {
  return <div className="field"><label htmlFor={id}>{label}</label>
    <select id={id} className="input" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>{options.map(([key, text, off]) => <option key={key} value={key} disabled={off || undefined}>{text}</option>)}</select></div>;
}

export function NewTableButton({ company }: { company: NewTableCompany & { status: string } }) {
  const [flow] = useState(() => createNewTable({ company }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useEffect(() => () => flow.stop(), [flow]);
  const view = tableView(state, company), { choice, busy, result } = state, { stop } = view;
  const active = company.status === 'active';
  const pickLocked = busy || view.finished || state.started || state.uncertain, settingsLocked = busy || view.finished || state.uncertain;
  const close = () => { if (!busy && state.changed) window.location.reload(); else flow.close(); };
  const confirmLabel = view.finished || stop?.link ? undefined : stop?.action ? stop.actionLabel : busy ? 'Skapar…' : 'Skapa och publicera';
  const confirm = () => { if (stop?.action === 'reload') void flow.reload(); else void flow.start(); };
  let body: ReactNode = null;
  if (choice && view.ready) body = <div className="stack">
    <div className="field"><label htmlFor="table-name">Namn</label>
      <input id="table-name" className="input" value={choice.name} maxLength={100} disabled={pickLocked} onChange={event => flow.change({ name: event.target.value })} /></div>
    <p className="small muted">{view.summary}</p>
    {!choice.dealerId ? <Note tone="warn" role="status">{NO_DEALER_TEXT} <a href={companyPageHref(company.id, 'settings')}>Öppna Inställningar</a></Note> : null}
    {view.newScene ? <p className="small muted" role="status">{view.newScene}</p> : null}
    {state.started && !view.finished ? <p className="small muted">Scenen är klar sedan förra försöket: dealer, scen och namn står fast.</p> : null}
    <details open={!choice.dealerId || undefined}><summary className="small">Avancerat</summary>
      <div className="grid c2 mt">
        <Pick id="table-game" label="Spel" value={choice.game} disabled={pickLocked} options={[['blackjack', 'Blackjack'], ['roulette', 'Roulette · enkel nolla']]} onChange={value => flow.change({ game: value as typeof choice.game })} />
        {choice.game === 'roulette' ? <>
          <Pick id="table-dealer" label="Dealer" value={choice.dealerId} disabled={pickLocked} onChange={value => flow.change({ dealerId: value })}
            options={[...(choice.dealerId ? [] : [['', 'Välj dealer'] as const]), ...state.dealers.map(row => [row.id, row.label + (row.complete ? '' : ' · klippen räcker inte än')] as const)]} />
          <Pick id="table-scene" label="Scen" value={choice.laneId} disabled={pickLocked} onChange={value => flow.change({ laneId: value })}
            options={[...view.lanes.map(row => [row.id, row.label] as const), ['', `Ny scen för ${view.dealerLabel(choice.dealerId)} (utan vald bakgrund)`] as const]} />
        </> : <>
          <Pick id="table-language" label="Bordsspråk" value={choice.language} disabled={settingsLocked} options={[['en', 'Engelska'], ['sv', 'Svenska']]} onChange={value => flow.change({ language: value as typeof choice.language })} />
          <Pick id="table-limit" label="Insatsprofil" value={choice.limitPreset} disabled={settingsLocked} options={LIMIT_OPTIONS} onChange={value => flow.change({ limitPreset: value as typeof choice.limitPreset })} />
        </>}
      </div>
    </details>
    {busy || result ? <ol className="table-steps" aria-label="Stegen">{TABLE_STEPS.map(([id, label]) => { const row = state.steps[id], chip = row ? STEP_CHIPS[row.status] : (['', 'Väntar'] as [Tone, string]);
      return <li key={id} data-step={id}><Badge tone={chip[0]}>{chip[1]}</Badge><b>{label}</b>{row?.text ? <span className="small muted">{row.text}</span> : null}</li>; })}</ol> : null}
    {stop ? <Note tone="warn" role="alert">{stop.text}</Note> : null}
    {stop?.link ? <div className="actions end"><Btn tone="primary" href={stop.link.href}>{stop.link.label}</Btn></div> : null}
    {result?.ok ? <>
      <Note tone="accent" role="status">{result.room.name} är öppet och publicerat. Spelare kan sätta sig nu.</Note>
      <div className="actions end"><Btn href={view.tableHref}>Öppna i Partnerportalen</Btn><Btn tone="primary" href={result.playUrl} target="_blank" rel="noopener">Öppna i spelet</Btn></div>
    </> : null}
  </div>;
  return <>
    <Btn tone="primary" disabled={!active} title={active ? undefined : 'Bolaget är avstängt.'} onClick={() => void flow.open()}>Nytt spelbord</Btn>
    <ConfirmDialog open={state.open} danger={false} title={`Nytt spelbord hos ${company.name}`} description="Allt är förvalt. Spelbordet blir öppet och spelbart när alla steg är klara."
      cancelLabel={view.finished ? 'Stäng' : 'Avbryt'} confirmLabel={confirmLabel} confirmDisabled={stop?.action ? busy : !view.canStart} onConfirm={confirm} onCancel={close}>
      {state.loadError ? <Note tone="danger" role="alert">{state.loadError} <Btn small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
      {state.loading ? <p className="small muted" role="status">Väljer dealer, scen och språk…</p> : null}
      {body}
    </ConfirmDialog>
  </>;
}
