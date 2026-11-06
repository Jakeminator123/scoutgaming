'use client';

// Kontons åtgärder. Spelare: Ny spelare, Spärra eller Öppna, Byt lösenord, Stäng för gott. Personal: Bjud in, Skicka nytt mejl, Ta bort.
// Logiken ligger i account-actions.mjs.
// Lösenord hålls bara i dialogens fält och töms när dialogen stängs.
import { useRouter } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { Btn, ConfirmDialog, Note } from '../portal/ui';
import { accountCommand, CLOSE_CONSEQUENCE, CLOSE_REFUSED, closeAllowed, closeBody, INVITE_REFUSED, inviteBody, inviteProblem, mailNotice, newPlayerBody, newPlayerProblem, passwordProblem, PLAYER_CURRENCIES, playerStateAction, reasonProblem, REMOVE_REFUSED, RESEND_REFUSED } from './account-actions.mjs';

type FieldProps = { id: string; label: string; value: string; onChange: (value: string) => void; type?: string; disabled?: boolean; hint?: string; autoComplete?: string; maxLength?: number };
function Field({ id, label, value, onChange, type = 'text', disabled, hint, autoComplete = 'off', maxLength }: FieldProps) {
  return <div className="field"><label htmlFor={id}>{label}</label>
    <input id={id} className="input" type={type} value={value} disabled={disabled} maxLength={maxLength} autoComplete={autoComplete} onChange={event => onChange(event.target.value)} />
    {hint ? <span className="hint">{hint}</span> : null}</div>;
}

/** En dialog som skickar en begäran: felet visas i dialogen, och efter ett ja läses sidan om. */
function useCommand(onDone: (result: Record<string, unknown>) => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  // Ett dubbeltryck hinner före nästa ritning: spärren sitter i en ref, inte bara i busy.
  const flight = useRef(false);
  async function run(problem: string, action: string, body: () => Record<string, unknown>, refused: Record<number, string> = {}) {
    if (busy || flight.current) return;
    if (problem) { setError(problem); return; }
    flight.current = true; setBusy(true); setError('');
    try { const result = await accountCommand(action, body(), fetch, refused); onDone(result); router.refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Åtgärden gick inte att göra.'); }
    finally { flight.current = false; setBusy(false); }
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

/** Radens åtgärder. `status` är kontots läge; ett stängt konto har inga åtgärder. Dialogen stängs inte medan en begäran pågår. */
export function PlayerActions({ playerId, name, status, passwordAllowed }: { playerId: string; name: string; status: string; passwordAllowed: boolean }) {
  const action = playerStateAction(status);
  const [dialog, setDialog] = useState<'state' | 'password' | 'close' | null>(null), [reason, setReason] = useState(''), [password, setPassword] = useState(''), [repeat, setRepeat] = useState('');
  const close = () => { setDialog(null); setReason(''); setPassword(''); setRepeat(''); command.clear(); };
  const command = useCommand(close);
  const cancel = () => { if (!command.busy) close(); };
  if (!action) return null;
  return <div className="actions">
    <Btn small onClick={() => setDialog('state')}>{action.label}</Btn>
    {passwordAllowed ? <Btn small onClick={() => setDialog('password')}>Byt lösenord</Btn> : null}
    {closeAllowed(status) ? <Btn small tone="ghost" onClick={() => setDialog('close')}>Stäng för gott</Btn> : null}
    <ConfirmDialog open={dialog === 'close'} title={`Stäng ${name} för gott`} description={CLOSE_CONSEQUENCE}
      confirmLabel={command.busy ? 'Stänger…' : 'Stäng för gott'} confirmDisabled={command.busy} onCancel={cancel}
      onConfirm={() => void command.run(reasonProblem(reason), 'players/status', () => closeBody(playerId, reason), CLOSE_REFUSED)}>
      <div className="stack"><Field id={`close-reason-${playerId}`} label="Orsak" value={reason} onChange={setReason} disabled={command.busy} maxLength={500} hint="Sparas med stängningen." />{failure(command.error)}</div>
    </ConfirmDialog>
    <ConfirmDialog open={dialog === 'state'} danger={action.status === 'blocked'} title={`${action.label} ${name}`} description={action.consequence}
      confirmLabel={command.busy ? 'Vänta…' : action.label} confirmDisabled={command.busy} onCancel={cancel}
      onConfirm={() => void command.run(reasonProblem(reason), 'players/status', () => ({ playerId, status: action.status, reason: reason.trim() }))}>
      <div className="stack"><Field id={`reason-${playerId}`} label="Orsak" value={reason} onChange={setReason} disabled={command.busy} maxLength={500} hint="Sparas med ändringen." />{failure(command.error)}</div>
    </ConfirmDialog>
    <ConfirmDialog open={dialog === 'password'} danger={false} title={`Byt lösenord för ${name}`} description="Det gamla lösenordet slutar gälla direkt."
      confirmLabel={command.busy ? 'Vänta…' : 'Byt lösenord'} confirmDisabled={command.busy} onCancel={cancel}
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

/** Efter ett ja står beskedet om mejlet kvar i dialogen tills den stängs. */
function Outcome({ text }: { text: string }) { return <Note tone="accent" role="status">{text}</Note>; }

export function InviteStaffButton() {
  const [open, setOpen] = useState(false), [email, setEmail] = useState(''), [done, setDone] = useState('');
  const close = () => { setOpen(false); setEmail(''); setDone(''); command.clear(); };
  const command = useCommand(result => setDone(mailNotice(result, 'Inbjudan är skickad. Länken i mejlet gäller i 72 timmar.', 'Kontot är skapat, men mejlet gick inte iväg. Skicka ett nytt mejl från listan.')));
  return <>
    <Btn tone="primary" onClick={() => setOpen(true)}>Bjud in</Btn>
    <ConfirmDialog open={open} danger={false} title="Bjud in personal" description={done ? undefined : 'Kontot blir administratör i Admin. Mottagaren väljer sitt lösenord via mejlet.'}
      cancelLabel={done ? 'Stäng' : 'Avbryt'} confirmLabel={done ? undefined : command.busy ? 'Skickar…' : 'Skicka inbjudan'} confirmDisabled={command.busy} onCancel={close}
      onConfirm={() => void command.run(inviteProblem(email), 'users/invite', () => inviteBody(email), INVITE_REFUSED)}>
      {done ? <Outcome text={done} /> : <div className="stack"><Field id="staff-email" label="E-post" type="email" value={email} onChange={setEmail} disabled={command.busy} maxLength={254} />{failure(command.error)}</div>}
    </ConfirmDialog>
  </>;
}

/** Radens åtgärder. Det egna kontot kan inte tas bort härifrån; servern nekar det också. */
export function StaffActions({ username, active, self }: { username: string; active: boolean; self: boolean }) {
  const [dialog, setDialog] = useState<'mail' | 'remove' | null>(null), [done, setDone] = useState('');
  const close = () => { setDialog(null); setDone(''); command.clear(); };
  const command = useCommand(result => { if (dialog === 'mail') setDone(mailNotice(result, 'Mejlet är skickat.', 'Mejlet gick inte iväg. Försök igen om en stund.')); else close(); });
  return <div className="actions">
    <Btn small onClick={() => setDialog('mail')}>{active ? 'Skicka lösenordsmejl' : 'Skicka inbjudan igen'}</Btn>
    {self ? null : <Btn small onClick={() => setDialog('remove')}>Ta bort</Btn>}
    <ConfirmDialog open={dialog === 'mail'} danger={false} title={`Skicka mejl till ${username}`} description={done ? undefined : `Mejlet har en länk där mottagaren väljer ett lösenord. Länken gäller i ${active ? '2' : '72'} timmar.`}
      cancelLabel={done ? 'Stäng' : 'Avbryt'} confirmLabel={done ? undefined : command.busy ? 'Skickar…' : 'Skicka'} confirmDisabled={command.busy} onCancel={close}
      onConfirm={() => void command.run('', 'users/resend', () => ({ username }), RESEND_REFUSED)}>
      {done ? <Outcome text={done} /> : failure(command.error)}
    </ConfirmDialog>
    <ConfirmDialog open={dialog === 'remove'} title={`Ta bort ${username}`} description="Kontot kan inte längre logga in i Admin, Partnerportalen eller spelet. Det går inte att ångra; personen kan bjudas in igen."
      confirmLabel={command.busy ? 'Tar bort…' : 'Ta bort'} confirmDisabled={command.busy} onCancel={close}
      onConfirm={() => void command.run('', 'users/remove', () => ({ username }), REMOVE_REFUSED)}>
      {failure(command.error)}
    </ConfirmDialog>
  </div>;
}
