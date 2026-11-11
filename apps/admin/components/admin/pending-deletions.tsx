'use client';

// Väntande raderingar (lib/pending-deletions.mjs): CleanupRunner står i Admins skal och återupptar dem, PendingDeletionList
// visar dem på Material med orsaken och Försök igen. Ingen av dem raderar något nytt; de slutför bara det som redan tagits bort.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Btn, Card, Note } from '../portal/ui';
import { CLEANUP_EVENT, CLEANUP_INTERVAL_MS, cleanupHeld, pendingCount, pendingSummary, runCleanup, waitingText, type CleanupReport, type PendingMaterial } from './lib/pending-deletions.mjs';

/**
 * Körs när en Admin-sida öppnas och sedan varje minut medan något väntar och fliken syns. Medan en Ta bort-dialog är
 * öppen eller en borttagning pågår hoppar den över sin tur (holdCleanup i lib/pending-deletions.mjs): Ta bort går före.
 */
export function CleanupRunner() {
  const router = useRouter(), last = useRef<number | null>(null);
  useEffect(() => {
    let stopped = false, timer: ReturnType<typeof setTimeout> | null = null, running = false;
    const tick = async () => {
      if (stopped || running) return;
      if (document.visibilityState !== 'visible' || cleanupHeld()) { timer = setTimeout(tick, CLEANUP_INTERVAL_MS); return; }
      running = true;
      try {
        const report = await runCleanup();
        if (stopped) return;
        window.dispatchEvent(new CustomEvent<CleanupReport>(CLEANUP_EVENT, { detail: report }));
        const count = pendingCount(report);
        if (last.current !== null && count < last.current) router.refresh();
        last.current = count;
        if (count) timer = setTimeout(tick, CLEANUP_INTERVAL_MS);
      } catch { if (!stopped) timer = setTimeout(tick, CLEANUP_INTERVAL_MS); }
      finally { running = false; }
    };
    void tick();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [router]);
  return null;
}

type Entry = { id: string; name: string; requestedAt: string };
const since = (value: string) => { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }); };

/** Materialfiler som tagits bort men vars filer ännu inte raderats, med varför och Försök igen. */
export function PendingDeletionList({ entries }: { entries: Entry[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, PendingMaterial>>({}), [clips, setClips] = useState(0), [busy, setBusy] = useState(''), [error, setError] = useState('');
  useEffect(() => {
    const listen = (event: Event) => {
      const report = (event as CustomEvent<CleanupReport>).detail;
      setClips(report.clips);
      setRows(current => ({ ...current, ...Object.fromEntries(report.materials.filter(row => row.waitingFor).map(row => [row.id, row])) }));
    };
    window.addEventListener(CLEANUP_EVENT, listen);
    return () => window.removeEventListener(CLEANUP_EVENT, listen);
  }, []);
  const retry = async (id: string) => {
    setBusy(id); setError('');
    try {
      const report = await runCleanup(id), row = report.materials.find(item => item.id === id);
      if (!row) { router.refresh(); return; }
      setRows(current => ({ ...current, [id]: row }));
    } catch (value) { setError(value instanceof Error ? value.message : 'Det gick inte att pröva raderingen just nu.'); }
    finally { setBusy(''); }
  };
  if (!entries.length && !clips) return null;
  return <Card title="Väntar på att raderas">
    <p className="small muted">{pendingSummary(entries.length, clips)}</p>
    {entries.length ? <ul className="admin-pending-deletions">{entries.map(entry => {
      const text = waitingText(rows[entry.id]);
      return <li key={entry.id}>
        <strong>{entry.name}</strong> <span className="small muted">Borttagen {since(entry.requestedAt)}</span>
        <p className="small">{text ?? 'Inte prövad sedan sidan öppnades.'}</p>
        <Btn small disabled={busy === entry.id} onClick={() => void retry(entry.id)}>{busy === entry.id ? 'Försöker…' : 'Försök igen'}</Btn>
      </li>;
    })}</ul> : null}
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
  </Card>;
}
