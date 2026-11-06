'use client';

// Integration: Ny nyckel, Spellänk med Fyll på, och Återkalla. Logiken ligger i integration-keys.mjs.
// Nyckel, hemlighet och spellänk finns bara medan dialogen är öppen; de töms när den stängs eller sidan lämnas.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Btn, ConfirmDialog, KV, Note } from '../portal/ui';
import { createKeyLaunch, createNewKey, KEY_NAME_MAX, KEY_RIGHTS, LAUNCH_CURRENCIES, LAUNCH_LANGUAGES, newKeyView, revokeKey,
  type IntegrationCompany, type IntegrationKey, type IntegrationPermissions } from './integration-keys.mjs';
import { Pick } from './new-table-button';

const LANGUAGES = LAUNCH_LANGUAGES.map(row => [row.id, row.label] as const), CURRENCIES = LAUNCH_CURRENCIES.map(row => [row, row] as const);

/** Ett värde att kopiera: fältet markeras om urklipp inte går. Värdet lämnar aldrig fältet på annat sätt. */
function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  const [copied, setCopied] = useState<'' | 'copied' | 'manual'>('');
  const field = useRef<HTMLInputElement>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied('copied'); } catch { field.current?.select(); setCopied('manual'); }
  };
  return <div className="field"><label htmlFor={id}>{label}</label>
    <div className="actions">
      <input id={id} ref={field} className="input" readOnly value={value} autoComplete="off" spellCheck={false} onFocus={event => event.currentTarget.select()} />
      <Btn small onClick={() => void copy()}>{copied === 'copied' ? 'Kopierad' : 'Kopiera'}</Btn>
    </div>
    {copied === 'manual' ? <span className="hint" role="status">Fältet är markerat. Kopiera med Ctrl+C.</span> : null}
  </div>;
}

/** Sidan lämnas: värden som bara visas en gång tas bort ur minnet. */
function useForgetOnLeave(forget: () => void) {
  useEffect(() => {
    window.addEventListener('pagehide', forget);
    return () => { window.removeEventListener('pagehide', forget); forget(); };
  }, [forget]);
}

export function NewKeyButton({ companies, permissions, hinder }: { companies: IntegrationCompany[]; permissions: IntegrationPermissions; hinder: string }) {
  const router = useRouter();
  const [flow] = useState(() => createNewKey({ companies, permissions, hinder }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useForgetOnLeave(flow.forget);
  const view = newKeyView(state), { choice, result, error, busy } = state;
  const close = () => { const closed = flow.close(); if (closed && closed.refresh) router.refresh(); };
  const allRights = choice.rights.length === KEY_RIGHTS.length;
  return <>
    <Btn tone="primary" disabled={Boolean(hinder)} title={hinder || undefined} onClick={() => flow.open()}>Ny nyckel</Btn>
    <ConfirmDialog open={state.open} danger={false} title={result ? 'Nyckeln är skapad' : 'Ny nyckel'}
      description={result ? undefined : 'Med nyckeln kan bolagets system starta spel hos oss. Den gäller bara det bolag du väljer.'}
      cancelLabel={result ? 'Klar' : 'Avbryt'} confirmLabel={result || error?.unsure ? undefined : busy ? 'Skapar…' : 'Skapa nyckel'} confirmDisabled={!view.canStart}
      onConfirm={() => void flow.start()} onCancel={close}>
      {result ? <div className="stack">
        <Note tone="warn" role="status">Kopiera nyckel och hemlighet nu och lämna dem till bolaget. De visas inte igen.</Note>
        <CopyField id="integration-key" label="Nyckel" value={result.key} />
        <CopyField id="integration-secret" label="Hemlighet" value={result.secret} />
        <KV items={[['Namn', result.name], ['Bolag', view.company?.name ?? '—']]} />
      </div> : <div className="stack">
        {state.checkList ? <Note tone="warn" role="status">Förra försöket kunde inte bekräftas. Se efter i listan att nyckeln inte redan finns.</Note> : null}
        <Pick id="integration-company" label="Bolag" value={choice.operatorId} disabled={busy}
          options={[...(choice.operatorId ? [] : [['', 'Välj bolag'] as const]), ...companies.map(row => [row.id, row.name] as const)]} onChange={value => { if (value) flow.change({ operatorId: value }); }} />
        <div className="field"><label htmlFor="integration-name">Namn</label>
          <input id="integration-name" className="input" value={choice.name} maxLength={KEY_NAME_MAX} autoComplete="off" disabled={busy} onChange={event => flow.change({ name: event.target.value })} />
          <span className="hint">Så att ni känner igen nyckeln i listan.</span></div>
        <details><summary className="small">Rättigheter: {allRights ? 'alla' : KEY_RIGHTS.filter(right => choice.rights.includes(right.id)).map(right => right.label.toLowerCase()).join(', ') || 'inga'}</summary>
          <div className="stack mt">{KEY_RIGHTS.map(right => <label key={right.id} className="small">
            <input type="checkbox" checked={choice.rights.includes(right.id)} disabled={busy} onChange={event => flow.change({ right: right.id, on: event.target.checked })} /> {right.label}
          </label>)}</div>
        </details>
        {busy ? <p className="small muted" role="status">Skapar nyckeln…</p> : null}
        {!busy && !error && view.missing ? <p className="small muted" role="status">{view.missing}</p> : null}
        {error ? <Note tone="danger" role="alert">{error.message}{state.revoking === 'done' ? ' Nyckeln är återkallad.' : ''}</Note> : null}
        {view.orphan && permissions.canRevoke ? <div className="actions end">
          <Btn tone="danger" small disabled={state.revoking === 'busy'} onClick={() => void flow.revokeOrphan()}>{state.revoking === 'busy' ? 'Återkallar…' : 'Återkalla nyckeln'}</Btn></div> : null}
        {state.revokeError ? <Note tone="danger" role="alert">{state.revokeError}</Note> : null}
      </div>}
    </ConfirmDialog>
  </>;
}

/** Radens åtgärder för en aktiv nyckel: Spellänk (med Fyll på) och Återkalla, efter behörighet. */
export function KeyActions({ keyRow, permissions }: { keyRow: IntegrationKey; permissions: IntegrationPermissions }) {
  if (keyRow.revoked) return null;
  return <div className="actions">
    {keyRow.launch && permissions.canLaunch ? <LaunchButton keyRow={keyRow} permissions={permissions} /> : null}
    {permissions.canRevoke ? <RevokeButton keyRow={keyRow} /> : null}
  </div>;
}

function LaunchButton({ keyRow, permissions }: { keyRow: IntegrationKey; permissions: IntegrationPermissions }) {
  const [flow] = useState(() => createKeyLaunch({ key: keyRow, permissions }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useForgetOnLeave(flow.forget);
  const { form, result, busy } = state;
  const credit = Boolean(keyRow.credit && permissions.canCredit && result?.playerId);
  return <>
    <Btn small onClick={() => flow.open()}>Spellänk</Btn>
    <ConfirmDialog open={state.open} danger={false} title={`Spellänk för ${keyRow.name}`}
      description={result ? undefined : 'En länk där du spelar som testspelare med den här nyckeln, så som bolagets spelare gör.'}
      cancelLabel={result ? 'Stäng' : 'Avbryt'} confirmLabel={result ? undefined : busy ? 'Skapar…' : 'Skapa spellänk'} confirmDisabled={busy}
      onConfirm={() => void flow.start()} onCancel={() => { flow.close(); }}>
      {result ? <div className="stack">
        <Note tone="accent" role="status">Spellänken är klar. Den visas inte igen när du stänger.</Note>
        <CopyField id={`launch-link-${keyRow.id}`} label="Spellänk" value={result.link} />
        {result.balance ? <KV items={[['Startsaldo', result.balance]]} /> : null}
        {credit ? <div className="stack">
          <div className="field"><label htmlFor={`credit-${keyRow.id}`}>Fyll på testspelarens saldo</label>
            <div className="actions">
              <input id={`credit-${keyRow.id}`} className="input" inputMode="decimal" value={state.amount} autoComplete="off" disabled={state.crediting || state.creditUnsure} onChange={event => flow.setAmount(event.target.value)} />
              <Btn small disabled={!flow.canCredit()} onClick={() => void flow.credit()}>{state.crediting ? 'Fyller på…' : 'Fyll på'}</Btn>
            </div><span className="hint">Högst 100 000 per gång.</span></div>
          {state.credited ? <Note tone="accent" role="status">{state.credited}</Note> : null}
          {state.creditError ? <Note tone="danger" role="alert">{state.creditError}</Note> : null}
        </div> : null}
      </div> : <div className="stack">
        <div className="field"><label htmlFor={`launch-name-${keyRow.id}`}>Spelarens namn i spelet</label>
          <input id={`launch-name-${keyRow.id}`} className="input" value={form.displayName} maxLength={40} autoComplete="off" disabled={busy} onChange={event => flow.change({ displayName: event.target.value })} /></div>
        <details><summary className="small">Språk och valuta</summary>
          <div className="grid c2 mt">
            <Pick id={`launch-language-${keyRow.id}`} label="Språk i spelet" value={form.language} disabled={busy} options={LANGUAGES} onChange={value => flow.change({ language: value })} />
            <Pick id={`launch-currency-${keyRow.id}`} label="Valuta" value={form.currency} disabled={busy} options={CURRENCIES} onChange={value => flow.change({ currency: value })} />
          </div>
        </details>
        {busy ? <p className="small muted" role="status">Skapar spellänken…</p> : null}
        {state.error ? <Note tone="danger" role="alert">{state.error}</Note> : null}
      </div>}
    </ConfirmDialog>
  </>;
}

function RevokeButton({ keyRow }: { keyRow: IntegrationKey }) {
  const router = useRouter();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const close = () => { if (busy) return; setOpen(false); setError(''); };
  async function revoke() {
    if (busy) return;
    setBusy(true); setError('');
    try { await revokeKey(fetch, keyRow.id); setOpen(false); router.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Nyckeln kunde inte återkallas.'); }
    finally { setBusy(false); }
  }
  return <>
    <Btn small onClick={() => setOpen(true)}>Återkalla</Btn>
    <ConfirmDialog open={open} title={`Återkalla ${keyRow.name}`} description={`${keyRow.company} kan inte längre starta spel med nyckeln, och länkar som skapats med den slutar fungera. Det går inte att ångra; skapa en ny nyckel om det behövs.`}
      confirmLabel={busy ? 'Återkallar…' : 'Återkalla'} confirmDisabled={busy} onConfirm={() => void revoke()} onCancel={close}>
      {error ? <Note tone="danger" role="alert">{error}</Note> : null}
    </ConfirmDialog>
  </>;
}
