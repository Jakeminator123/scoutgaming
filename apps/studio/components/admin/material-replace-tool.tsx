'use client';

// Ersätt på ett materialkort: gamla Admins steg oförändrade. Valet och bekräftelsen kommer från material-replace.tsx
// och ersättningen går genom LayerAssetManager, som i biblioteket. Projektet läses först när Ersätt väljs, så att
// kontrollen alltid utgår från det senast sparade.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import { validateProject, type LayerAsset, type StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { materialLabel } from '../../../../packages/presentation/contracts/material-catalog.mjs';
import { layerAssetFitsGame } from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import { replaceChoiceDialog, replacePlanDialog } from '../../client/admin/components/studio/material-replace';
import { Button } from '../../client/admin/components/ui/kit';
import { LayerAssetManager } from '../layer-asset-manager';
import { requestJson } from '../studio-types';
import { ToolSurface } from './tool-surface';
import './material-replace-tool.css';

export const REPLACE_TEXT = 'Scener som använder filen får den nya i stället. Den gamla filen finns kvar tills du tar bort den.';

/** Samma ersättare som biblioteket erbjuder: andra filer med samma roll som passar spelet filen visas för. */
export function replacementsFor(project: StudioProject, asset: LayerAsset) {
  const game = asset.role === 'table' && layerAssetFitsGame(asset, 'roulette') ? 'roulette' : 'blackjack';
  return (project.layerAssets ?? []).filter(row => row.role === asset.role && row.id !== asset.id && layerAssetFitsGame(row, game)).map(row => ({ id: row.id, label: materialLabel(row) }));
}

export function MaterialReplace({ id, name, role }: { id: string; name: string; role: 'background' | 'table' }) {
  const router = useRouter();
  const [project, setProject] = useState<StudioProject | null>(null), [open, setOpen] = useState(false), [choice, setChoice] = useState('');
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  async function start() {
    if (loading || busy) return;
    setLoading(true); setFailed(false);
    try {
      const saved = await requestJson<{ project: StudioProject }>('/api/project');
      validateProject(saved.project);
      setProject(saved.project); setChoice(''); setOpen(true);
    } catch { setFailed(true); } finally { setLoading(false); }
  }
  return <ToolSurface>
    <Button size="sm" variant="ghost" data-action="replace" aria-haspopup="dialog" disabled={loading || busy} onClick={() => void start()}><RefreshCw aria-hidden="true" />Ersätt</Button>
    {failed ? <p role="alert" className="material-replace-note">Filerna kunde inte läsas. Försök igen.</p> : null}
    {project ? <div className="material-replace"><LayerAssetManager project={project} role={role} disabled={false} expanded filterAsset={asset => asset.id === id}
      onBusyChange={setBusy} onSaved={next => { setProject(next); router.refresh(); }} renderPlan={replacePlanDialog}
      renderAsset={(asset, actions) => replaceChoiceDialog({ open, label: name, role: asset.role, standard: Boolean(project.standardAppearance), replacements: replacementsFor(project, asset),
        choice, disabled: actions.disabled, description: REPLACE_TEXT, onChoice: setChoice, onClose: () => setOpen(false), onReplace: actions.onReplace })} /></div> : null}
  </ToolSurface>;
}
