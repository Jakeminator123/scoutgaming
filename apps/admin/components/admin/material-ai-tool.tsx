'use client';

// Skapa med AI för bakgrunder: gamla Admins dialog (ai-background-dialog.tsx) oförändrad, med samma sammanhang som
// materialbiblioteket ger den (registered-material-library.tsx): det sparade projektet och videoregistret från samma
// läsning, inget spelbord. Det som kostar pengar och dess bekräftelse finns bara i dialogen.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { AiBackgroundDialog } from '../../client/admin/components/studio/ai-background-dialog';
import { createStudioClient, type VideoInventory } from '../../client/admin/lib/connected-studio.mjs';
import { useLeaveGuard } from './leave-guard';

const client = createStudioClient();

export function MaterialAiTool() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<{ project: StudioProject; inventory: VideoInventory | null } | null>(null);
  const [failed, setFailed] = useState(false), [busy, setBusy] = useState(false);
  // Medan förslag skapas eller sparas frågar webbläsaren innan sidan lämnas, som i biblioteket.
  useLeaveGuard(busy);
  useEffect(() => {
    const controller = new AbortController();
    void client.load(controller.signal).then(value => { if (!controller.signal.aborted) setWorkspace({ project: value.project, inventory: value.inventory ?? null }); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  // Dialogen ger det sparade projektet; nästa förslag utgår från det, och sidan läses om med den nya bakgrunden.
  function registered(project: StudioProject) {
    setWorkspace(current => current && { ...current, project });
    router.refresh();
  }
  const project = workspace?.project ?? null;
  return <div className="grid min-w-[200px] place-content-center justify-items-center gap-1.5 rounded-[10px] border border-sg-border bg-sg-surface-2 px-5 py-4 text-center">
    <AiBackgroundDialog role="background" dealers={project?.dealers} templates={project?.lanes} project={project} inventory={workspace?.inventory ?? null} room={null}
      saveProject={(next, signal) => client.save(next, signal)} disabled={!workspace} onBusyChange={setBusy} onRegistered={registered} />
    <span className="text-xs text-sg-faint">{failed ? 'Kunde inte läsas. Läs om sidan.' : 'Förslag efter din beskrivning'}</span>
  </div>;
}
