'use client';

// Ta bort dealern: Ta bort-dialogen med serverns kontroll först (delete-dialog.tsx), i portalens utseende.
import { DeleteButton } from './tools/delete-dialog';
import { DEALERS_HREF } from './dealer-page.mjs';

export function DealerRemove({ dealerId, name, revision }: { dealerId: string; name: string; revision: string }) {
  return <DeleteButton kind="dealer" name={name} target={{ dealerId, expectedRevision: revision, active: true }}
    onDeleted={() => { window.location.assign(DEALERS_HREF); }} />;
}
