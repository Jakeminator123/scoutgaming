'use client';

// Kortet Talbank på dealerns sida Röst och persona: läget (Saknas, Byggs…, Klar <datum>, N klipp), vad som ingår och
// knappen Bygg talbank. Servern väljer klippen (vilan, skoövergångarna och givklippen) och köar jobbet; medan det byggs läses läget om.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Btn, Card, Note } from '../portal/ui';
import { TALBANK_COST, talbankErrorText, talbankHref, talbankView } from './dealer-talbank-view.mjs';

const POLL_MS = 15_000;

export function DealerTalbank({ dealerId }: { dealerId: string }) {
  const [status, setStatus] = useState<Record<string, unknown> | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const reading = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    reading.current?.abort();
    const controller = new AbortController(); reading.current = controller;
    try {
      const response = await fetch(talbankHref(dealerId), { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal });
      const body = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok || !body) { setError(talbankErrorText(body, response.status)); return; }
      setStatus(body); setError('');
    } catch { if (!controller.signal.aborted) setError('Talbanken kunde inte läsas. Försök igen om en stund.'); }
  }, [dealerId]);
  useEffect(() => { void load(); return () => reading.current?.abort(); }, [load]);
  const view = talbankView(status);
  // Medan banken byggs läses läget om med jämna mellanrum.
  useEffect(() => {
    if (!view.building) return undefined;
    const timer = setInterval(() => { void load(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [view.building, load]);

  async function build() {
    if (busy || !view.canBuild) return;
    setBusy(true); setError('');
    try {
      const response = await fetch(talbankHref(dealerId), { method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
        headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const body = await response.json().catch(() => null);
      if (!response.ok) setError(talbankErrorText(body, response.status));
      await load();
    } catch { setError('Talbanken kunde inte startas. Försök igen om en stund.'); }
    finally { setBusy(false); }
  }

  return <Card title="Talbank" aside={<Badge tone={view.tone as '' | 'ok' | 'info' | 'danger'} dot>{view.label}</Badge>} data-card="talbank">
    <p className="small" role="status" data-field="talbank-state">{view.line}</p>
    <p className="small muted" data-field="talbank-includes">{view.planned} {TALBANK_COST}</p>
    {view.problem ? <Note tone="warn" role="status">{view.problem}</Note> : null}
    <div className="actions">
      <Btn tone="primary" data-action="build-talbank" disabled={busy || !view.canBuild} onClick={() => void build()}>{busy ? 'Startar…' : view.buttonText}</Btn>
    </div>
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
  </Card>;
}
