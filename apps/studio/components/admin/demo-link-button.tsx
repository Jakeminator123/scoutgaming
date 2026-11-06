'use client';

// Demolänk: knappen på bolagets sida och dialogen. Logiken ligger i demo-link-flow.mjs.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DEMO_CURRENCIES, DEMO_LANGUAGES, expiryText, formatMoney } from '../../client/admin/lib/demo-builder.mjs';
import { Btn, ConfirmDialog, KV, Note, TechnicalDetails } from '../portal/ui';
import { createDemoLink, demoLinkView, type DemoLinkCompany, type DemoTable } from './demo-link-flow.mjs';
import { Pick } from './new-table-button';

const LANGUAGES = DEMO_LANGUAGES.map(row => [row.id, row.label] as const), CURRENCIES = DEMO_CURRENCIES.map(row => [row, row] as const);

export function DemoLinkButton({ company, tables }: { company: DemoLinkCompany; tables: DemoTable[] }) {
  const [flow] = useState(() => createDemoLink({ company, tables }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useEffect(() => () => flow.stop(), [flow]);
  const [copied, setCopied] = useState<'' | 'copied' | 'manual'>('');
  const link = useRef<HTMLInputElement>(null);
  const view = demoLinkView(state), { choice, result, error, busy, permissions } = state, { form } = choice;
  const ready = Boolean(permissions && !state.loading && !state.loadError && !view.hinder);
  const ended = state.closing === 'done', ending = state.closing === 'busy';
  const copy = async () => {
    if (!result) return;
    try { await navigator.clipboard.writeText(result.link); setCopied('copied'); } catch { link.current?.select(); setCopied('manual'); }
  };
  const endButton = view.key && permissions?.canRevoke && !ended ? <Btn tone="danger" small disabled={ending || busy} onClick={() => void flow.end()}>{ending ? 'Stänger…' : 'Stäng demon'}</Btn> : null;
  return <>
    <Btn onClick={() => void flow.open()}>Demolänk</Btn>
    <ConfirmDialog open={state.open} danger={false} title={`Demolänk för ${company.name}`} description="En länk att skicka till bolaget. Den som öppnar länken spelar direkt som demospelare, med demokrediter."
      cancelLabel={result ? 'Stäng' : 'Avbryt'} confirmLabel={ready && !result ? busy ? 'Skapar…' : 'Skapa demolänk' : undefined} confirmDisabled={!view.canStart}
      onConfirm={() => void flow.start()} onCancel={() => { if (flow.close()) setCopied(''); }}>
      {state.loadError ? <Note tone="danger" role="alert">{state.loadError} <Btn small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
      {state.loading ? <p className="small muted" role="status">Läser din behörighet…</p> : null}
      {permissions && view.hinder ? <Note tone="warn" role="status">{view.hinder}</Note> : null}
      {ready && !result ? <div className="stack">
        <Pick id="demo-link-table" label="Spelbord" value={choice.tableId} disabled={busy} options={[...(choice.tableId ? [] : [['', 'Välj spelbord'] as const]), ...view.tables.map(row => [row.id, row.name] as const)]} onChange={value => { if (value) flow.change({ tableId: value }); }} />
        {view.table && view.table.dealers.length > 1 ? <Pick id="demo-link-dealer" label="Dealer" value={choice.dealerId} disabled={busy}
          options={[...(choice.dealerId ? [] : [['', 'Välj dealer'] as const]), ...view.table.dealers.map(row => [row.id, row.name] as const)]} onChange={value => { if (value) flow.change({ dealerId: value }); }} /> : null}
        <div className="field"><label htmlFor="demo-link-name">Demons namn</label>
          <input id="demo-link-name" className="input" value={form.name} maxLength={80} autoComplete="off" disabled={busy} onChange={event => flow.change({ name: event.target.value })} /></div>
        <details><summary className="small">Spelarens namn, språk och valuta</summary>
          <div className="grid c2 mt">
            <div className="field"><label htmlFor="demo-link-player">Spelarens namn i spelet</label>
              <input id="demo-link-player" className="input" value={form.displayName} maxLength={40} autoComplete="off" disabled={busy} placeholder="Som demons namn" onChange={event => flow.change({ displayName: event.target.value })} /></div>
            <Pick id="demo-link-language" label="Språk i spelet" value={form.language} disabled={busy} options={LANGUAGES} onChange={value => flow.change({ language: value as typeof form.language })} />
            <Pick id="demo-link-currency" label="Valuta" value={form.currency} disabled={busy} options={CURRENCIES} onChange={value => flow.change({ currency: value })} />
          </div>
        </details>
        <p className="small muted">Demon gäller tills du stänger den. Stäng den här när bolaget har tittat klart.</p>
        {busy ? <p className="small muted" role="status">{state.phase === 'launch' ? 'Startar demospelarens session…' : 'Skapar demon…'}</p> : null}
        {!busy && !view.canStart && view.missing ? <p className="small muted" role="status">{view.missing}</p> : null}
        {error ? <Note tone="danger" role="alert">{error.message}{error.key && !ended ? ' Demon skapades till hälften.' : ''}{ended ? ' Den halvfärdiga demon är stängd.' : ''}</Note> : null}
        {error?.key && endButton ? <div className="actions end">{endButton}</div> : null}
      </div> : null}
      {result && view.table && view.dealer ? <div className="stack">
        <Note tone={ended ? 'warn' : 'accent'} role="status">{ended ? 'Demon är stängd. Länken fungerar inte längre, och demospelaren är utloggad.' : 'Demolänken är klar. Kopiera den nu: den visas inte igen när sidan har lästs om.'}</Note>
        {ended ? null : <>
          <div className="field"><label htmlFor="demo-link-url">Demolänk</label>
            <input id="demo-link-url" ref={link} className="input" readOnly value={result.link} onFocus={event => event.currentTarget.select()} /></div>
          <div className="actions end"><Btn tone="primary" onClick={() => void copy()}>{copied === 'copied' ? 'Kopierad' : 'Kopiera länken'}</Btn></div>
          {copied === 'manual' ? <p className="small muted" role="status">Länken är markerad. Kopiera den med Ctrl+C.</p> : null}
          <KV items={[['Spelar som', result.displayName], ['Spelbord', `${view.table.name} med ${view.dealer.name}`], ['Startsaldo', formatMoney(result.receipt.balance, result.receipt.currency)], ['Länken gäller', `${expiryText(result.receipt.expiresIn)} från nu`]]} />
        </>}
        {state.closeError ? <Note tone="danger" role="alert">{state.closeError}</Note> : null}
        <div className="actions end">{endButton}<Btn small disabled={ending} onClick={() => { flow.reset(); setCopied(''); }}>Ny demolänk</Btn></div>
        <TechnicalDetails items={[['Nyckel', result.key.name], ['Nyckelns id', result.key.id], ...(result.receipt.playerId ? [['Demospelare', result.receipt.playerId] as [string, string]] : [])]} />
      </div> : null}
      {!result && state.closeError ? <Note tone="danger" role="alert">{state.closeError}</Note> : null}
    </ConfirmDialog>
  </>;
}
