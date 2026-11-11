'use client';

// The card Tal on the dealer's page Röst och persona: the rows (voice, bank, moving speech, takes) from the page's own
// data and the server, and the one button Bygg tal. The button opens a dialog that asks what to build; the server binds
// the build to the dealer's saved voice. While it builds, the card follows each started job by its id and reads the rows
// again when every job has ended. The row Rörligt tal says on or off with one button; while it is being turned on, the
// card asks the server to take the last step every poll. View logic: dealer-tal-view.mjs.
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Badge, Btn, Card, KV, Note } from '../portal/ui';
import { Button, cn } from './kit/kit';
import { Dialog } from './kit/dialog';
import { ToolSurface } from './tool-surface';
import type { Workspace } from './lib/admin-client.mjs';
import { RORLIGT_FAILED, RORLIGT_UNREAD, TAL_START_FAILED, jobHref, rorligtError, rorligtView, talButton, talChoices, talCostText, talHref, talJobsFromStore, talJobsKey,
  talJobsToStore, talJobsView, talStartError, talStartedJobs, talStatus, talbankHref, talbankNotes, type RorligtWanted, type TalChoiceId, type TalJob } from './dealer-tal-view.mjs';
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
  const hint = useId(), name = useId();
  const latest = useRef({ jobs, onRefresh }); latest.current = { jobs, onRefresh };

  // The moving speech's own state: building (also when started elsewhere), the last build failed, what it is built from.
  const reading = useRef<AbortController | null>(null);
  const loadBank = useCallback(async () => {
    reading.current?.abort();
    const controller = new AbortController(); reading.current = controller;
    try {
      const response = await fetch(talbankHref(dealerId), { ...request, signal: controller.signal });
      const body = await response.json().catch(() => null);
      if (!controller.signal.aborted && response.ok && body) setBank(body);
    } catch { /* the rows come from the project; this only adds detail */ }
  }, [dealerId]);
  useEffect(() => { void loadBank(); return () => reading.current?.abort(); }, [loadBank]);
  const notes = talbankNotes(bank);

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

  // Jobs started from this tab survive a reload; otherwise a build of moving speech already under way is followed.
  useEffect(() => {
    let stored: TalJob[] = [];
    try { stored = talJobsFromStore(sessionStorage.getItem(talJobsKey(dealerId))).map(row => ({ ...row, job: null })); } catch { stored = []; }
    if (stored.length) setJobs(current => current.length ? current : stored);
  }, [dealerId]);
  useEffect(() => {
    if (notes.jobId) setJobs(current => current.length ? current : [{ id: notes.jobId as string, kind: 'talbank', job: null }]);
  }, [notes.jobId]);

  const view = talJobsView(jobs), ids = jobs.map(row => row.id).join(' ');
  useEffect(() => {
    if (!view.open) return undefined;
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
      if (!stopped) setJobs(next.filter((row): row is TalJob => row !== null));
    };
    void tick();
    const timer = setInterval(() => void tick(), POLL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [view.open, ids]);
  // When every job has ended, the rows and the moving speech's state are read again.
  const following = useRef(false);
  useEffect(() => {
    if (view.open) { following.current = true; return; }
    if (!following.current) return;
    following.current = false;
    remember(dealerId, []);
    void latest.current.onRefresh(); void loadBank(); void loadMoving();
  }, [view.open, dealerId, loadBank, loadMoving]);

  const building = view.open || notes.building;
  const button = talButton(status, { building, voiceChanging });
  const choices = talChoices(status);
  const allowed = !choices.find(row => row.id === choice)?.disabled;

  function openDialog() { setError(''); setChoice('allt'); setOpen(true); }
  async function start() {
    if (busy || !allowed) return;
    setBusy(true); setError('');
    try {
      const response = await fetch(talHref(dealerId), { ...request, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ omfang: choice }) });
      const body = await response.json().catch(() => null);
      const started = response.ok ? talStartedJobs(body) : null;
      if (!started) { setError(talStartError(body, response.status)); return; }
      const rows = started.map(row => ({ ...row, job: null }));
      remember(dealerId, rows); setJobs(rows); setOpen(false);
    } catch { setError(TAL_START_FAILED); }
    finally { setBusy(false); }
  }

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
  return <Card title="Tal" aside={building ? <Badge tone="info" dot>Byggs…</Badge> : undefined} data-card="tal">
    <KV items={[['Röst', <span key="voice" data-field="tal-voice">{status.voice.text}</span>], ['Talbank', <span key="bank" data-field="tal-bank">{status.moving.text}</span>],
      ['Rörligt tal', moving], ['Repliker', takes]]} />
    {switchError ? <Note tone="warn" role="alert">{switchError}</Note> : null}
    {notes.includes ? <p className="small muted tal-includes" data-field="talbank-includes">{notes.includes}</p> : null}
    {notes.problem ? <Note tone="warn" role="status">{notes.problem}</Note> : null}
    {notes.failed && !jobs.length ? <Note tone="warn" role="status">{notes.failed}</Note> : null}
    {jobs.length ? <ol className="tal-jobs" role="status" aria-label="Bygget">
      {view.rows.map(row => <li key={row.id} data-state={row.state}><span className="tal-job-label">{row.label}</span><span className="tal-job-text">{row.text}</span></li>)}
    </ol> : null}
    <div className="actions tal-actions">
      <Btn tone="primary" data-action="build-tal" disabled={!button.enabled} aria-describedby={button.reason ? hint : undefined} onClick={openDialog}>Bygg tal</Btn>
      {button.reason ? <span id={hint} className="small muted">{button.reason}</span> : null}
    </div>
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
  </Card>;
}
