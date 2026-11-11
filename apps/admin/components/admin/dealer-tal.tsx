'use client';

// The card Tal on the dealer's page Röst och persona: the rows (voice, bank, moving speech, takes) from the page's own
// data and the server, and one main button. A dealer without a GPU place gets Sätt upp tal: one click sets up the place, the
// talbank and the lines, and the server's sentence says beforehand what is missing. A dealer with a place gets Bygg tal, whose
// dialog asks what to build. While it builds, the card follows each started job by its id and shows the step under way in one
// line; after a failure it names the step and offers to try again from it. The row Rörligt tal says on or off with one button;
// while it is being turned on, the card asks the server to take the last step every poll. A place in the dealer's own row can
// be removed with a small text button and a confirmation. View logic: dealer-tal-view.mjs.
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Badge, Btn, Card, KV, Note } from '../portal/ui';
import { Button, cn } from './kit/kit';
import { ConfirmDialog, Dialog } from './kit/dialog';
import { ToolSurface } from './tool-surface';
import type { Workspace } from './lib/admin-client.mjs';
import { RORLIGT_FAILED, RORLIGT_UNREAD, STEG_SLAS_PA, TAL_START_FAILED, jobHref, platsView, removeConfirm, removeError, removeNote, rorligtError, rorligtView, talChoices,
  talCostText, talHref, talJobsFromStore, talJobsKey, talJobsToStore, talMainButton, talStartError, talStartedJobs, talStatus, talStegView, talbankHref, talbankNotes,
  talplatsBortHref, talplatsHref, type RorligtWanted, type TalChoiceId, type TalJob } from './dealer-tal-view.mjs';
import './admin-overview.css';

const POLL_MS = 15_000;
const request = { credentials: 'same-origin', cache: 'no-store', redirect: 'error' } as const;

function remember(dealerId: string, jobs: TalJob[]) {
  try { if (jobs.length) sessionStorage.setItem(talJobsKey(dealerId), talJobsToStore(jobs)); else sessionStorage.removeItem(talJobsKey(dealerId)); } catch { /* a convenience only */ }
}

export function DealerTal({ workspace, dealerId, voiceChanging = false, onRefresh }: { workspace: Workspace; dealerId: string; voiceChanging?: boolean; onRefresh: () => unknown }) {
  const status = talStatus({ project: workspace.project, inventory: workspace.inventory, dealerId });
  const [bank, setBank] = useState<unknown>(null), [jobs, setJobs] = useState<TalJob[]>([]);
  const [open, setOpen] = useState(false), [choice, setChoice] = useState<TalChoiceId>('allt'), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [startError, setStartError] = useState('');
  const hint = useId(), name = useId();
  const latest = useRef({ jobs, onRefresh }); latest.current = { jobs, onRefresh };

  // A GET that keeps only the newest answer; a failed read keeps the last one.
  const readers = useRef(new Map<string, AbortController>());
  const read = useCallback(async (href: string, set: (body: unknown) => void) => {
    readers.current.get(href)?.abort();
    const controller = new AbortController(); readers.current.set(href, controller);
    try {
      const response = await fetch(href, { ...request, signal: controller.signal });
      const body = await response.json().catch(() => null);
      if (!controller.signal.aborted && response.ok && body) set(body);
    } catch { /* the rows come from the project; this only adds detail */ }
  }, []);
  useEffect(() => () => { for (const controller of readers.current.values()) controller.abort(); }, []);

  // The moving speech's own state: building (also when started elsewhere), the last build failed, what it is built from.
  const loadBank = useCallback(() => read(talbankHref(dealerId), setBank), [read, dealerId]);
  useEffect(() => { void loadBank(); }, [loadBank]);
  const notes = talbankNotes(bank);

  // The GPU place: whether the dealer has one, what stands in the way of Sätt upp tal, and whether it can be removed.
  const [platsBody, setPlatsBody] = useState<unknown>(null);
  const loadPlats = useCallback(() => read(talplatsHref(dealerId), setPlatsBody), [read, dealerId]);
  useEffect(() => { void loadPlats(); }, [loadPlats]);
  const plats = platsView(platsBody);

  // Moving speech on or off: the server's state, the switch, and the last step while it is being turned on. Only the
  // newest answer is shown (an automatic step in flight never overwrites a switch made after it).
  const [rorligt, setRorligt] = useState<unknown>(null), [switching, setSwitching] = useState(false), [switchError, setSwitchError] = useState('');
  const movingNote = useId(), latestMoving = useRef(0);
  const askMoving = useCallback(async (wanted?: RorligtWanted) => {
    const mine = ++latestMoving.current;
    let response: Response | null = null, body: any = null;
    try {
      response = await fetch(talHref(dealerId), wanted ? { ...request, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rorligt: wanted }) } : request);
      body = await response.json().catch(() => null);
    } catch { response = null; }
    const ok = Boolean(response?.ok && body?.rorligt);
    // A read that fails says so in the row; a failed switch keeps the row and says why under it (toggle).
    if (mine === latestMoving.current && (ok || !wanted)) setRorligt(ok ? body : RORLIGT_UNREAD);
    return { ok, status: response?.status ?? 0, body };
  }, [dealerId]);
  const loadMoving = useCallback(async () => { await askMoving(); }, [askMoving]);
  useEffect(() => { void loadMoving(); }, [loadMoving]);
  const movingView = rorligtView(rorligt, { busy: switching });
  useEffect(() => {
    if (!movingView.auto) return undefined;
    const tick = async () => { try { await askMoving('auto'); } catch { /* the next poll asks again */ } };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => clearInterval(timer);
  }, [movingView.auto, askMoving]);
  async function toggle(wanted: 'pa' | 'av') {
    if (switching) return;
    setSwitching(true); setSwitchError('');
    try { const answer = await askMoving(wanted); if (!answer.ok) setSwitchError(rorligtError(answer.body, answer.status)); }
    catch { setSwitchError(RORLIGT_FAILED); }
    finally { setSwitching(false); }
  }

  // Jobs started from this tab survive a reload; otherwise a build already under way elsewhere (the place or the talbank) is followed.
  useEffect(() => {
    let stored: TalJob[] = [];
    try { stored = talJobsFromStore(sessionStorage.getItem(talJobsKey(dealerId))).map(row => ({ ...row, job: null })); } catch { stored = []; }
    if (stored.length) setJobs(current => current.length ? current : stored);
  }, [dealerId]);
  const placeJob = plats.state === 'skapas' ? (platsBody as { job?: { id?: string } } | null)?.job?.id ?? null : null;
  useEffect(() => {
    const found: TalJob[] = [...(placeJob ? [{ id: placeJob, kind: 'talplats', job: null }] : []), ...(notes.jobId ? [{ id: notes.jobId, kind: 'talbank', job: null }] : [])];
    if (found.length) setJobs(current => current.length ? current : found);
  }, [placeJob, notes.jobId]);

  const steg = talStegView(jobs, movingView.state), ids = jobs.map(row => row.id).join(' ');
  useEffect(() => {
    if (!steg.open) return undefined;
    let stopped = false;
    const tick = async () => {
      const next = await Promise.all(latest.current.jobs.map(async row => {
        if (row.job && ['succeeded', 'failed', 'cancelled'].includes(row.job.status ?? '')) return row;
        try {
          const response = await fetch(jobHref(row.id), request);
          const body = await response.json().catch(() => null);
          if (response.status === 404) return null;
          return response.ok && body?.job ? { ...row, job: body.job } : row;
        } catch { return row; }
      }));
      if (stopped) return;
      setJobs(next.filter((row): row is TalJob => row !== null));
      // The rows follow the steps: the place appears, the bank is saved, moving speech is turned on.
      void loadMoving(); void loadPlats();
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [steg.open, ids, loadMoving, loadPlats]);
  // When every job has ended, the rows and the states are read again. A failed build stays in the tab, with its retry.
  const following = useRef(false);
  useEffect(() => {
    if (steg.open) { following.current = true; return; }
    if (!following.current) return;
    following.current = false;
    remember(dealerId, steg.state === 'failed' ? latest.current.jobs : []);
    void latest.current.onRefresh(); void loadBank(); void loadMoving(); void loadPlats();
  }, [steg.open, steg.state, dealerId, loadBank, loadMoving, loadPlats]);
  // A removal under way: the place is read again until it is done.
  useEffect(() => {
    if (plats.state !== 'tas-bort') return undefined;
    const timer = setInterval(() => void loadPlats(), POLL_MS);
    return () => clearInterval(timer);
  }, [plats.state, loadPlats]);
  // "Slås på …" after the last step while the game has not loaded the bank yet (Väntar på talbanken): the row is read again
  // until it moves on, so the line never stays for good (while it is being turned on the automatic step reads it anyway).
  useEffect(() => {
    if (steg.text !== STEG_SLAS_PA || movingView.auto) return undefined;
    const timer = setInterval(() => void loadMoving(), POLL_MS);
    return () => clearInterval(timer);
  }, [steg.text, movingView.auto, loadMoving]);

  const building = steg.open || notes.building || plats.state === 'skapas' || plats.state === 'tas-bort';
  const button = talMainButton(status, plats, { building, voiceChanging });
  const choices = talChoices(status);
  const allowed = !choices.find(row => row.id === choice)?.disabled;

  async function queue(omfang: TalChoiceId) {
    const response = await fetch(talHref(dealerId), { ...request, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ omfang }) });
    const body = await response.json().catch(() => null);
    const started = response.ok ? talStartedJobs(body) : null;
    if (!started) return talStartError(body, response.status);
    const rows = started.map(row => ({ ...row, job: null }));
    remember(dealerId, rows); setJobs(rows); following.current = true;
    void loadBank(); void loadPlats();
    return '';
  }
  function openDialog() { setError(''); setChoice('allt'); setOpen(true); }
  async function start() {
    if (busy || !allowed) return;
    setBusy(true); setError('');
    try { const failed = await queue(choice); if (failed) setError(failed); else setOpen(false); }
    catch { setError(TAL_START_FAILED); }
    finally { setBusy(false); }
  }
  // Sätt upp tal and Försök igen: one click, no dialog.
  async function direct(omfang: TalChoiceId) {
    if (busy) return;
    setBusy(true); setStartError('');
    try { const failed = await queue(omfang); if (failed) setStartError(failed); }
    catch { setStartError(TAL_START_FAILED); }
    finally { setBusy(false); }
  }

  // Ta bort GPU-plats: a small text button and a confirmation that says what happens before the click.
  const [removeOpen, setRemoveOpen] = useState(false), [removing, setRemoving] = useState(false), [removeFailure, setRemoveFailure] = useState(''), [removeNoteText, setRemoveNote] = useState('');
  async function remove() {
    if (removing) return;
    setRemoving(true); setRemoveFailure('');
    try {
      const response = await fetch(talplatsBortHref(dealerId), { ...request, method: 'POST' });
      const body = await response.json().catch(() => null);
      if (!response.ok) { setRemoveFailure(removeError(body, response.status)); return; }
      setRemoveOpen(false); setRemoveNote(removeNote(body));
      void latest.current.onRefresh(); void loadPlats(); void loadMoving();
    } catch { setRemoveFailure(removeError(null, 0)); }
    finally { setRemoving(false); }
  }
  const confirm = removeConfirm(plats);

  const takes = <span data-field="tal-takes" className={status.takes.warn ? 'tal-warn' : undefined}>
    {status.takes.warn ? <TriangleAlert aria-hidden="true" size={15} /> : null}{status.takes.text}</span>;
  const movingButton = movingView.button;
  const moving = <span className="tal-moving-cell">
    <span className="tal-moving" data-field="tal-moving" data-state={movingView.state ?? undefined}>
      <span>{movingView.text}</span>
      {movingButton ? <Btn small data-action={`rorligt-${movingButton.wanted}`} disabled={movingButton.disabled}
        aria-describedby={movingView.note ? movingNote : undefined} onClick={() => void toggle(movingButton.wanted)}>{movingButton.label}</Btn> : null}
    </span>
    {movingView.note ? <span id={movingNote} className="small muted" role="status" data-field="tal-moving-note">{movingView.note}</span> : null}
  </span>;
  const shownFailure = !jobs.length ? plats.failed : '';
  const retrying = Boolean(steg.retry || shownFailure);
  return <Card title="Tal" aside={building ? <Badge tone="info" dot>Byggs…</Badge> : undefined} data-card="tal">
    <KV items={[['Röst', <span key="voice" data-field="tal-voice">{status.voice.text}</span>], ['Talbank', <span key="bank" data-field="tal-bank">{status.moving.text}</span>],
      ['Rörligt tal', moving], ['Repliker', takes]]} />
    {switchError ? <Note tone="warn" role="alert">{switchError}</Note> : null}
    {notes.includes ? <p className="small muted tal-includes" data-field="talbank-includes">{notes.includes}</p> : null}
    {notes.problem && button.mode === 'bygg' ? <Note tone="warn" role="status">{notes.problem}</Note> : null}
    {notes.failed && !jobs.length && !shownFailure ? <Note tone="warn" role="status">{notes.failed}</Note> : null}
    {steg.state ? <div className="tal-steg" role="status" aria-label="Bygget" data-field="tal-steg" data-state={steg.state}>
      {steg.step ? <span className="small muted">{steg.step}</span> : null}
      <span className="tal-steg-text">{steg.text}</span>
      {steg.retry ? <Btn small data-action="tal-retry" disabled={busy} onClick={() => void direct(steg.retry!.omfang)}>{busy ? 'Startar…' : steg.retry.label}</Btn> : null}
    </div> : null}
    {shownFailure ? <div className="tal-steg" role="status" data-field="tal-steg" data-state="failed">
      <span className="tal-steg-text">{shownFailure}</span>
      <Btn small data-action="tal-retry" disabled={busy || !button.enabled} onClick={() => void direct('allt')}>{busy ? 'Startar…' : 'Försök igen'}</Btn>
      {button.reason ? <span className="small muted" data-field="tal-hint">{button.reason}</span> : null}
    </div> : null}
    {removeNoteText ? <Note role="status">{removeNoteText}</Note> : null}
    {plats.removeFailed && !removeNoteText && !jobs.length ? <Note tone="warn" role="status" data-field="tal-remove-failed">{plats.removeFailed}</Note> : null}
    {/* After a failure the retry is the one action: the main button would do the same with another name. */}
    {!retrying ? <div className="actions tal-actions">
      {button.mode === 'uppsatt'
        ? <Btn tone="primary" data-action="satt-upp-tal" disabled={!button.enabled || busy} aria-describedby={button.reason || button.cost ? hint : undefined}
          onClick={() => void direct('allt')}>{busy ? 'Startar…' : button.label}</Btn>
        : <Btn tone="primary" data-action="build-tal" disabled={!button.enabled} aria-describedby={button.reason ? hint : undefined} onClick={openDialog}>{button.label}</Btn>}
      {button.reason || button.cost ? <span id={hint} className="small muted" data-field="tal-hint">{button.reason || button.cost}</span> : null}
      {plats.removable && !building ? <button type="button" className="tal-remove" data-action="ta-bort-gpu-plats"
        onClick={() => { setRemoveFailure(''); setRemoveOpen(true); }}>Ta bort GPU-plats</button> : null}
    </div> : null}
    {startError ? <Note tone="warn" role="alert">{startError}</Note> : null}
    {open ? <ToolSurface><Dialog open={open} title="Vad ska byggas?" busy={busy} ariaBusy={busy} onClose={() => setOpen(false)}
      footer={<>
        <Button onClick={() => setOpen(false)} disabled={busy}>Avbryt</Button>
        <Button variant="primary" data-action="build-tal-confirm" disabled={busy || !allowed} onClick={() => void start()}>{busy ? 'Startar…' : 'Bygg'}</Button>
      </>}>
      <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" disabled={busy}>
        <legend className="sr-only">Vad ska byggas?</legend>
        {choices.map(row => <label key={row.id} data-choice={row.id} className={cn('flex items-start gap-3 rounded-lg border px-3 py-2.5',
          row.disabled ? 'cursor-not-allowed border-sg-border opacity-70' : 'cursor-pointer border-sg-border has-[:checked]:border-sg-text has-[:checked]:bg-sg-surface-2')}>
          <input type="radio" name={name} value={row.id} checked={choice === row.id} disabled={row.disabled} onChange={() => setChoice(row.id)} className="mt-1 size-4 shrink-0 accent-sg-mark" />
          <span className="grid gap-0.5">
            <span className="font-semibold text-sg-text">{row.label}</span>
            <span className="text-[13px] text-sg-muted">{row.help}</span>
            {row.reason ? <span className="text-[13px] font-medium text-sg-text">{row.reason}</span> : null}
          </span>
        </label>)}
      </fieldset>
      <p className="mb-0 mt-3 text-[13.5px] text-sg-text" data-field="tal-cost">{talCostText(choice)}</p>
      {error ? <p role="alert" className="mb-0 mt-3 rounded-lg bg-sg-danger-bg px-3 py-2 text-[13.5px] text-sg-danger">{error}</p> : null}
    </Dialog></ToolSurface> : null}
    {removeOpen ? <ToolSurface><ConfirmDialog open={removeOpen} title={confirm.title} description={confirm.description} consequences={confirm.consequences}
      confirmLabel="Ta bort" busy={removing} busyLabel="Tar bort …" error={removeFailure} onConfirm={() => void remove()} onCancel={() => setRemoveOpen(false)} /></ToolSurface> : null}
  </Card>;
}
