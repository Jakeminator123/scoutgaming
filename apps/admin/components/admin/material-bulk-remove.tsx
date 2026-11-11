'use client';

// Ta bort flera material: en dialog med serverns kontroll för varje fil, sammanslagen (vad påverkas, vad måste
// ersättas först, vad finns kvar), och en bekräftelse. Ordningen och texterna står i material-bulk-removal.mjs.
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmDialog, Note } from '../portal/ui';
import { createDeletionClient } from './lib/deletion.mjs';
import { holdCleanup } from './lib/pending-deletions.mjs';
import { requestJson } from '../studio-types';
import { bulkRemovalNotice, bulkRemovalView, checkMaterials, removeMaterials } from './material-bulk-removal.mjs';

import type { BulkClient, BulkEntry, BulkOutcome, BulkRow } from './material-bulk-removal.mjs';

const defaultClient = createDeletionClient();
/** Projektets revision efter en radering: samma läsning som Ersätt gör (material-replace-tool.tsx). */
const readProjectRevision = async () => (await requestJson<{ project: { revision: string } }>('/api/project')).project.revision;

function List({ label, items, note, warn = false }: { label: string; items: string[]; note?: string; warn?: boolean }) {
  if (!items.length) return null;
  return <div className={`material-consequence${warn ? ' warn' : ''}`} data-section={label}>
    <p className="material-consequence-label">{label}</p>
    <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>
    {note ? <p className="small muted">{note}</p> : null}
  </div>;
}

/** `kind` och `noun` gör samma dialog till Töm papperskorgen för dealers (kind 'dealer'). */
export function MaterialBulkRemove({ open, title, entries, blocked, remaining, onClose, client = defaultClient, readRevision = readProjectRevision, kind = 'material', noun }: {
  open: boolean; title: string; entries: BulkEntry[]; blocked: { name: string; reason: string }[]; remaining: string[];
  onClose: (done: boolean) => void; client?: BulkClient; readRevision?: () => Promise<string>; kind?: 'material' | 'dealer'; noun?: readonly [string, string];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<BulkRow[] | null>(null), [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(''), [outcome, setOutcome] = useState<BulkOutcome | null>(null);
  const request = useRef(0), key = entries.map(row => row.key).join(',');
  useEffect(() => {
    const current = ++request.current;
    setRows(null); setOutcome(null); setProgress('');
    if (open && entries.length) void checkMaterials(client, entries, { kind }).then(value => { if (request.current === current) setRows(value); });
    // En ny uppsättning är en ny dialog; kontrollen körs en gång per öppning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key]);
  // Ingen städkörning startar medan dialogen är öppen; Ta bort går före (lib/pending-deletions.mjs).
  useEffect(() => open ? holdCleanup() : undefined, [open]);
  const view = rows ? bulkRemovalView(rows, { blocked, remaining, kind, noun }) : open && !entries.length ? bulkRemovalView([], { blocked, remaining, kind, noun }) : null;
  const confirm = async () => {
    if (!view?.ready.length || busy) return;
    setBusy(true);
    try {
      setOutcome(await removeMaterials(client, view.ready, { readRevision, kind, onProgress: ({ done, total }) => setProgress(done < total ? `Tar bort ${done + 1} av ${total}…` : '') }));
      router.refresh();
    } finally { setBusy(false); setProgress(''); }
  };
  const close = () => { if (!busy) onClose(Boolean(outcome?.removed.length)); };
  return <ConfirmDialog open={open} title={title} description={outcome ? bulkRemovalNotice(outcome, { noun }) : view?.summary}
    confirmLabel={!outcome && view?.ready.length ? (busy ? 'Tar bort…' : 'Bekräfta') : undefined} confirmDisabled={busy}
    cancelLabel={outcome ? 'Stäng' : 'Avbryt'} onConfirm={() => void confirm()} onCancel={close}>
    {open && !view ? <p className="small muted" role="status">Kontrollerar vad som påverkas…</p> : null}
    {progress ? <p className="small muted" role="status">{progress}</p> : null}
    {view && !outcome ? <div className="material-consequences">
      <List label="Tas bort" items={view.ready.map(row => row.name)} />
      {view.sections.map(section => <List key={section.label} label={`Påverkas: ${section.label.toLowerCase()}`} items={section.items} note={section.note} />)}
      {view.ready.length && !view.sections.length ? <p className="small">Ingen scen, inget spelbord och inget bolag påverkas.</p> : null}
      <List label="Kan inte tas bort än" items={view.stopped.map(row => `${row.name}: ${row.text}`)} warn />
      <List label="Finns kvar" items={view.remaining} />
      {view.coverage ? <Note tone="warn">{view.coverage}</Note> : null}
      {view.keepsText ? <p className="small muted">{view.keepsText}</p> : null}
      {view.cleanupText ? <p className="small muted">{view.cleanupText}</p> : null}
    </div> : null}
  </ConfirmDialog>;
}
