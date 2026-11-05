'use client';
// Saknade filer för valt lager, bara på webben: varje mediepost i koordinatfilen som inte finns i lagret
// får en knapp som laddar upp exakt den filen (samma sha256 som koordinatfilen anger) direkt till
// privat Blob. Lokalt importeras media med npm run media:import, så panelen visas inte där (R3).
import { useRef, useState } from 'react';
import type { MediaIndex } from '../../lib/coordinates/types.mjs';
import { mediaEntries } from '../../lib/coordinates/validate.mjs';
import { MEDIA_TYPES, mediaExtension } from '../../lib/storage/keys.mjs';
import { uploadMedia } from '../../lib/media/upload-client.mjs';
import { measureInBrowser } from '../../lib/media/measure-client';
import { mediaStatus, STATUS_LABEL } from '../model';

type Row = { path: string; sha256: string; contentType: string | null };
type State = { busy: boolean; text: string | null; error: boolean };

function UploadRow({ row, status, onUploaded }: { row: Row; status: string; onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<State>({ busy: false, text: null, error: false });
  const name = row.path.split('/').pop() ?? row.path;
  const pick = async (file: File | undefined) => {
    if (!file || !row.contentType) return;
    setState({ busy: true, text: 'Mäter filen…', error: false });
    try {
      await uploadMedia({ file, path: row.path, contentType: row.contentType, expectedSha256: row.sha256 }, {
        measure: measureInBrowser, onStep: text => setState({ busy: true, text, error: false }),
        onProgress: event => setState({ busy: true, text: `Laddar upp ${Math.round(event.percentage)} %`, error: false }),
      });
      setState({ busy: false, text: 'Uppladdad och kontrollerad.', error: false });
      onUploaded();
    } catch (error) {
      setState({ busy: false, text: error instanceof Error ? error.message : String(error), error: true });
    } finally { if (input.current) input.current.value = ''; }
  };
  return <li className="vs-missing-row">
    <span className="vs-mono vs-path" title={row.path}>{name}</span>
    <span className="vs-card-status" data-status={status}>{STATUS_LABEL[status as keyof typeof STATUS_LABEL] ?? status}</span>
    {row.contentType
      ? <>
        <input ref={input} type="file" accept={row.contentType} hidden onChange={event => void pick(event.target.files?.[0])} aria-label={`Välj filen ${name}`} />
        <button type="button" className="vs-btn" disabled={state.busy} onClick={() => input.current?.click()}>{state.busy ? 'Arbetar…' : 'Ladda upp filen'}</button>
      </>
      : <span className="vs-muted">Filtypen tas inte emot på webben.</span>}
    {state.text && <p className="vs-note" role="status" data-error={state.error || undefined}>{state.text}</p>}
  </li>;
}

export function MissingMedia({ doc, index, onUploaded }: { doc: unknown; index: MediaIndex | null; onUploaded: () => void }) {
  const rows = mediaEntries(doc)
    .map(({ entry }) => ({ path: entry.path as string, sha256: entry.sha256 as string, status: mediaStatus(index, entry.path as string, entry.sha256 as string) }))
    .filter((row, at, all) => row.status !== 'ok' && all.findIndex(other => other.path === row.path) === at);
  if (!rows.length) return null;
  return <div className="vs-box">
    <div className="vs-box-title">Saknas i lagret</div>
    <p className="vs-note">Ladda upp exakt den fil som koordinatfilen anger. Filen kontrolleras mot sha256 före och efter uppladdningen.</p>
    <ul className="vs-missing">
      {rows.map(row => {
        const ext = mediaExtension(row.path);
        return <UploadRow key={row.path} row={{ path: row.path, sha256: row.sha256, contentType: ext ? MEDIA_TYPES[ext] : null }} status={row.status} onUploaded={onUploaded} />;
      })}
    </ul>
  </div>;
}
