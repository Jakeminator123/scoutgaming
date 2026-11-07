'use client';

// Dealerns sida Röst och persona: gamla Admins röstprofil, persona och röstväljare, sparade med samma anrop.
// Båda skriver direkt i projektet, så sidan har inget utkast. Spara och publicera gör samma sak som på Klipp.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DealerPersonaProfile } from '../../client/admin/components/studio/dealer-persona-profile';
import { DealerRelease } from '../../client/admin/components/studio/dealer-release';
import { DealerVoiceProfile, saveDealerVoice } from '../../client/admin/components/studio/dealer-voice-profile';
import { Button } from '../../client/admin/components/ui/kit';
import { createStudioClient, type Workspace } from '../../client/admin/lib/connected-studio.mjs';
import type { DealerDraftControl } from '../../client/admin/lib/dealer-release.mjs';
import { dealerUses, dealerTemplates } from '../../client/admin/lib/dealers/dealer-coverage.mjs';
import { dealerVoiceDraft, dealerVoiceFromDraft, initialDealerVoiceDraft } from '../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { DealerVoicePicker } from '../dealer-voice-picker';
import { Badge, Btn, Card, Crumbs, Note, Page, Row, Rows } from '../portal/ui';
import { AdminTabs } from './admin-tabs';
import { DEALERS_HREF, dealerIntro, dealerSpeechHref, dealerTabs, pausedSpeechTools } from './dealer-page.mjs';
import { ToolSurface } from './tool-surface';
import { useLeaveGuard } from './use-leave-guard';

const client = createStudioClient();
type Dealer = StudioProject['dealers'][number];

/** Röstlistan. Bara ElevenLabs sparas direkt i projektet; Cartesia hör till realtidstalet i klippkartan. */
function VoiceChoice({ project, dealer, blocked, onSaved, onDirtyChange }: { project: StudioProject; dealer: Dealer; blocked: boolean; onSaved: (project: StudioProject) => void; onDirtyChange: (dirty: boolean) => void }) {
  const savedVoice = dealer.speechProfile?.voice ?? null, key = JSON.stringify(savedVoice);
  const start = useMemo(() => initialDealerVoiceDraft(dealer, savedVoice), [dealer.id, key]);
  const [draft, setDraft] = useState(start), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  useEffect(() => { setDraft(start); }, [start]);
  const voice = dealerVoiceFromDraft(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(dealerVoiceDraft(savedVoice));
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  const cartesia = draft.provider === 'cartesia';
  async function save() {
    if (!voice || cartesia || blocked || busy) return;
    setBusy(true); setError(''); setNotice('');
    try { onSaved((await saveDealerVoice({ dealerId: dealer.id, expectedRevision: project.revision, voice })).project); setNotice('Rösten är sparad.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Rösten kunde inte sparas.'); }
    finally { setBusy(false); }
  }
  return <div className="mt-4 space-y-3">
    <DealerVoicePicker dealer={dealer} value={draft} onChange={setDraft} fieldClass="studio-field" />
    {cartesia && <p className="text-xs text-sg-muted">Cartesia sparas under realtidstal i klippkartan.</p>}
    <Button disabled={!voice || !changed || cartesia || blocked || busy} onClick={() => void save()}>{busy ? 'Sparar…' : 'Spara rösten'}</Button>
    {notice && <p role="status" className="text-sm">{notice}</p>}{error && <p role="alert" className="text-sm text-sg-danger">{error}</p>}
  </div>;
}

export function DealerVoiceTool({ dealerId, name }: { dealerId: string; name: string }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null), [error, setError] = useState('');
  const [personaDirty, setPersonaDirty] = useState(false), [personaBusy, setPersonaBusy] = useState(false), [voiceDirty, setVoiceDirty] = useState(false), [voiceBusy, setVoiceBusy] = useState(false), [held, setHeld] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const load = useCallback(async (): Promise<StudioProject | null> => {
    reading.current?.abort();
    const controller = new AbortController(); reading.current = controller;
    setError('');
    try { const value = await client.load(controller.signal); if (controller.signal.aborted) return null; setWorkspace(value); return value.project; }
    catch (cause) { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Dealern kunde inte läsas.'); return null; }
  }, []);
  useEffect(() => { void load(); return () => reading.current?.abort(); }, [load]);
  const saved = useCallback((project: StudioProject) => setWorkspace(current => current && { ...current, project }), []);
  const dirty = personaDirty || personaBusy || voiceDirty || voiceBusy;
  useLeaveGuard(dirty || held, 'Det finns osparade ändringar. Lämna sidan och kasta dem?');

  const project = workspace?.project ?? null, dealer = project?.dealers.find(row => row.id === dealerId) ?? null;
  const uses = workspace && dealer ? dealerUses(workspace.catalog, dealerId) : null;
  const scenes = project && dealer ? dealerTemplates(project, dealerId).length : 0;
  // Spara och publicera behöver ingen klippkarta här: allt på sidan är redan sparat när knappen används.
  const control = useMemo<DealerDraftControl | null>(() => project && dealer ? { dealerId, dirty: false, unsaved: dirty, revision: project.revision,
    blockedBy: dirty ? 'Spara röst och persona först.' : '',
    saveForPublish: async ({ onStep }) => {
      onStep?.({ step: 'save', state: 'done', text: 'Röst och persona är redan sparade.' });
      return { ok: true, saved: false, revision: project.revision, lobby: { state: 'none', text: '' } };
    },
    hold: setHeld, compareRevision: async () => { await load(); } } : null, [dealerId, dirty, project, dealer, load]);

  return <Page eyebrow={<Crumbs items={[{ label: 'Dealers', href: DEALERS_HREF }, { label: name }]} />} title={name}
    intro={uses ? dealerIntro({ operators: uses.operators, rooms: uses.rooms.length, scenes }) : 'Läser dealern…'}
    actions={dealer ? <ToolSurface><DealerRelease dealerId={dealerId} dealerName={name} workspace={workspace} control={control} onChanged={() => void load()} /></ToolSurface> : null}>
    <AdminTabs label="Dealern" items={dealerTabs(dealerId, 'rost')} />
    {error ? <Note tone="danger" role="alert">{error} <Btn small onClick={() => void load()}>Försök igen</Btn></Note> : null}
    {workspace && !dealer ? <Note tone="warn" role="status">Dealern finns inte längre i projektet.</Note> : null}
    {project && dealer ? <>
      <Card title="Persona"><ToolSurface><DealerPersonaProfile key={dealer.id} project={project} dealer={dealer} blocked={held} projectDirty={voiceDirty} onSaved={saved} onRefresh={load} onBusyChange={setPersonaBusy} onDirtyChange={setPersonaDirty} /></ToolSurface></Card>
      <Card title="Röst"><ToolSurface>
        <DealerVoiceProfile project={project} dealer={dealer} blocked={held} projectDirty={personaDirty || voiceDirty} onSaved={saved} onRefresh={load} onBusyChange={setVoiceBusy} />
        <VoiceChoice key={dealer.id} project={project} dealer={dealer} blocked={held || personaDirty || personaBusy} onSaved={saved} onDirtyChange={setVoiceDirty} />
      </ToolSurface></Card>
      <Card title="Inspelat tal" aside="Godkänn tagningar och realtidstal"><Rows><Row href={dealerSpeechHref(dealerId)} title="Öppna i klippkartan" text="Talpanelen ligger kvar på sidan Klipp." /></Rows></Card>
      <Card title="Talverktyg"><Rows>{pausedSpeechTools.map(tool => <Row key={tool.id} title={tool.title} text={tool.text} chip={<Badge tone="danger">Pausat</Badge>} />)}</Rows></Card>
    </> : null}
  </Page>;
}
