'use client';

// Kontons åtgärder för spelare: Ny spelare, Spärra eller Öppna, och Byt lösenord. Logiken ligger i account-actions.mjs.
// Lösenord hålls bara i dialogens fält och töms när dialogen stängs.
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { accountCommand, newPlayerBody, newPlayerProblem, passwordProblem, PLAYER_CURRENCIES, playerStateAction, reasonProblem } from './account-actions.mjs';

type FieldProps = { id: string; label: string; value: string; onChange: (value: string) => void; type?: string; disabled?: boolean; hint?: string; autoComplete?: string; maxLength?: number };
function Field({ id, label, value, onChange, type = 'text', disabled, hint, autoComplete = 'off', maxLength }: FieldProps) {
  return <div className="field"><label htmlFor={id}>{label}</label>
    <input id={id} className="input" type={type} value={value} disabled={disabled} maxLength={maxLength} autoComplete={autoComplete} onChange={event => onChange(event.target.value)} />
    {hint ? <span className="hint">{hint}</span> : null}</div>;
}

/** En dialog som skickar en begäran: felet visas i dialogen, och efter ett ja läses sidan om. */
function useCommand(onDone: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  async function run(problem: string, action: string, body: () => Record<string, unknown>) {
    if (busy) return;
    if (problem) { setError(problem); return; }
    setBusy(true); setError('');
    try { await accountCommand(action, body()); onDone(); router.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Åtgärden gick inte att göra.'); }
    finally { setBusy(false); }
  }
  return { busy, error, run, clear: () => setError('') };
}

const failure = (error: string): ReactNode => error ? <Note tone="danger" role="alert">{error}</Note> : null;

export function NewPlayerButton() {
  const empty = { username: '', name: '', password: '', repeat: '', currency: PLAYER_CURRENCIES[0] };
  const [open, setOpen] = useState(false), [form, setForm] = useState(empty);
  const close = () => { setOpen(false); setForm(empty); command.clear(); };
  const command = useCommand(close);
  const set = (key: keyof typeof empty) => (value: string) => setForm(current => ({ ...current, [key]: value }));
  return <>
    <Btn tone="primary" onClick={() => setOpen(true)}>Ny spelare</Btn>
    <ConfirmDialog open={open} danger={false} title="Ny spelare" description="Kontot kan logga in och spela. Det ger ingen åtkomst till Admin."
      confirmLabel={command.busy ? 'Skapar…' : 'Skapa spelare'} confirmDisabled={command.busy} onCancel={close}
      onConfirm={() => void command.run(newPlayerProblem(form), 'players/create', () => newPlayerBody(form))}>
      <div className="stack">
        <Field id="player-username" label="Inloggningsnamn" value={form.username} onChange={set('username')} disabled={command.busy} maxLength={32} hint="Små bokstäver och siffror, 3–32 tecken." />
        <Field id="player-name" label="Visningsnamn" value={form.name} onChange={set('name')} disabled={command.busy} maxLength={40} />
        <Field id="player-password" label="Lösenord" type="password" value={form.password} onChange={set('password')} disabled={command.busy} maxLength={128} autoComplete="new-password" hint="12–128 tecken." />
        <Field id="player-repeat" label="Upprepa lösenordet" type="password" value={form.repeat} onChange={set('repeat')} disabled={command.busy} maxLength={128} autoComplete="new-password" />
        <div className="field"><label htmlFor="player-currency">Valuta</label>
          <select id="player-currency" className="input" value={form.currency} disabled={command.busy} onChange={event => set('currency')(event.target.value)}>{PLAYER_CURRENCIES.map(code => <option key={code} value={code}>{code}</option>)}</select></div>
        {failure(command.error)}
      </div>
    </ConfirmDialog>
  </>;
}

/** Radens åtgärder. `status` är kontots läge; ett stängt konto har inga åtgärder. */
export function PlayerActions({ playerId, name, status, passwordAllowed }: { playerId: string; name: string; status: string; passwordAllowed: boolean }) {
  const action = playerStateAction(status);
  const [dialog, setDialog] = useState<'state' | 'password' | null>(null), [reason, setReason] = useState(''), [password, setPassword] = useState(''), [repeat, setRepeat] = useState('');
  const close = () => { setDialog(null); setReason(''); setPassword(''); setRepeat(''); command.clear(); };
  const command = useCommand(close);
  if (!action) return null;
  return <div className="actions">
    <Btn small onClick={() => setDialog('state')}>{action.label}</Btn>
    {passwordAllowed ? <Btn small onClick={() => setDialog('password')}>Byt lösenord</Btn> : null}
    <ConfirmDialog open={dialog === 'state'} danger={action.status === 'blocked'} title={`${action.label} ${name}`} description={action.consequence}
      confirmLabel={command.busy ? 'Vänta…' : action.label} confirmDisabled={command.busy} onCancel={close}
      onConfirm={() => void command.run(reasonProblem(reason), 'players/status', () => ({ playerId, status: action.status, reason: reason.trim() }))}>
      <div className="stack"><Field id={`reason-${playerId}`} label="Orsak" value={reason} onChange={setReason} disabled={command.busy} maxLength={500} hint="Sparas med ändringen." />{failure(command.error)}</div>
    </ConfirmDialog>
    <ConfirmDialog open={dialog === 'password'} danger={false} title={`Byt lösenord för ${name}`} description="Det gamla lösenordet slutar gälla direkt."
      confirmLabel={command.busy ? 'Vänta…' : 'Byt lösenord'} confirmDisabled={command.busy} onCancel={close}
      onConfirm={() => void command.run(passwordProblem(password, repeat) || reasonProblem(reason), 'players/password', () => ({ playerId, password, reason: reason.trim() }))}>
      <div className="stack">
        <Field id={`password-${playerId}`} label="Nytt lösenord" type="password" value={password} onChange={setPassword} disabled={command.busy} maxLength={128} autoComplete="new-password" hint="12–128 tecken." />
        <Field id={`repeat-${playerId}`} label="Upprepa lösenordet" type="password" value={repeat} onChange={setRepeat} disabled={command.busy} maxLength={128} autoComplete="new-password" />
        <Field id={`password-reason-${playerId}`} label="Orsak" value={reason} onChange={setReason} disabled={command.busy} maxLength={500} hint="Sparas med ändringen." />
        {failure(command.error)}
      </div>
    </ConfirmDialog>
  </div>;
}
