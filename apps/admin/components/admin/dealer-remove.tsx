'use client';

// Ta bort dealern: gamla Admins dialog med serverns kontroll först (delete-dialog.tsx), i verktygsytan.
import { DeleteButton } from '../../client/admin/components/studio/delete-dialog';
import { DEALERS_HREF } from './dealer-page.mjs';
import { ToolSurface } from './tool-surface';

export function DealerRemove({ dealerId, name, revision }: { dealerId: string; name: string; revision: string }) {
  return <ToolSurface><DeleteButton kind="dealer" name={name} target={{ dealerId, expectedRevision: revision, active: true }}
    onDeleted={() => { window.location.assign(DEALERS_HREF); }} /></ToolSurface>;
}
