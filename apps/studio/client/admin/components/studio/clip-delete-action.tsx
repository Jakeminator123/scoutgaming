'use client';
import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Catalog, VideoInventory } from '../../lib/connected-studio.mjs';
import type { LifecycleVideo } from '../../lib/studio-lifecycle.mjs';
import { deletionNotice } from '../../lib/deletion.mjs';
import { DeleteDialog } from './delete-dialog';

const defaultClass = 'inline-flex items-center justify-center gap-2 rounded border border-sg-line px-3 py-2 text-xs disabled:opacity-40';
export type ClipDeleteResult =
  | { kind: 'deleted'; videoId: string; dealerId: string; notice: string }
  | { kind: 'kept'; videoId: string; dealerId: string };
export type ClipDeleteActionProps = {
  inventory: VideoInventory; catalog: Catalog; dealerId: string; videoId: string;
  disabled?: boolean; onDone?: (result: ClipDeleteResult) => void;
  onBusyChange?: (busy: boolean) => void; className?: string; label?: string;
};

// Ta bort (Jakobs beslut Q7) for one clip: the server's check for exactly this registered revision and hash,
// then one Bekräfta. Only a clip of a registered dealer, with its hash and revision read, can be offered.
export function ClipDeleteAction({ inventory, catalog, dealerId, videoId, disabled = false, onDone, onBusyChange, className, label }: ClipDeleteActionProps) {
  const [open, setOpen] = useState(false);
  const video = inventory.videos.find(row => row.id === videoId) as LifecycleVideo | undefined;
  const registered = catalog.source === 'registered' && catalog.administration.dealers.some(row => row.id === dealerId);
  const ready = Boolean(video && registered && video.classification?.dealerId === dealerId && video.sha256 && video.revision && !video.deletion);
  const name = video?.classification?.label ?? video?.label ?? 'klippet';
  return <>
    <button type="button" data-action="delete" className={className ?? defaultClass} disabled={disabled || !ready} aria-haspopup="dialog" onClick={() => setOpen(true)}><Trash2 size={13} />{label ?? 'Ta bort'}</button>
    {video && ready && <DeleteDialog open={open} kind="clip" name={name} target={{ id: video.id, sha256: video.sha256!, expectedRevision: video.revision! }} disabled={disabled} onBusyChange={onBusyChange}
      onClose={() => { setOpen(false); onDone?.({ kind: 'kept', videoId, dealerId }); }}
      onDeleted={(receipt, check) => { setOpen(false); onDone?.({ kind: 'deleted', videoId, dealerId, notice: deletionNotice(name, receipt, check) }); }} />}
  </>;
}
