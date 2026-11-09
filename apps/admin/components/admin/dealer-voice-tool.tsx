'use client';

// Dealerns sida Röst och persona: personligheten och ett formulär för rösten. Båda sparas direkt i projektet, så
// sidan har inget utkast. Spara och publicera står överst, som på dealerns andra flikar.
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { DealerPersonaProfile } from './tools/dealer-persona-profile';
import { createStudioClient, type Workspace } from './lib/admin-client.mjs';
import { dealerUses, dealerTemplates } from './lib/dealers/dealer-coverage.mjs';
import { DEALER_VOICE_PRESETS, dealerVoiceDraft, dealerVoicePreset, matchingDealerVoicePreset, type DealerVoiceDraft } from '../../../../packages/presentation/contracts/dealer-voice-catalog.mjs';
import { DEALER_VOICE_DEFAULT_MODEL, DEALER_VOICE_GENDERS, dealerVoiceProfileView, randomDealerVoice } from '../../../../packages/presentation/contracts/dealer-voice-profile.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { Badge, Btn, Card, Crumbs, Note, Page, Row, Rows } from '../portal/ui';
import { AdminTabs } from './admin-tabs';
import { DEALERS_HREF, dealerHref, dealerIntro, dealerTabs, pausedSpeechTools } from './dealer-page.mjs';
import { DealerPublish } from './dealer-publish';
import { DealerTalbank } from './dealer-talbank';
import { DealerProvaTal } from './dealer-prova-tal';
import { LANGUAGES, saveVoice, voiceErrorText, voiceFormProblem, voiceFormStart, voiceFromForm } from './dealer-voice.mjs';
import { ToolSurface } from './tool-surface';
import { useLeaveGuard } from './use-leave-guard';

const client = createStudioClient();
type Dealer = StudioProject['dealers'][number];
const GENDERS = DEALER_VOICE_GENDERS as Record<string, string>;

/**
 * Dealerns röst: leverantör (förval ElevenLabs), röst-id, modell (förval eleven_multilingual_v2) och språk. Egna
 * röstinställningar och färdiga röster ligger bakom Visa fler val. Slumpa väljer en av ElevenLabs egna röster och
 * sparar den direkt.
 */
export function VoiceForm({ workspace, dealer, blocked, onSaved, onRefresh, onBusyChange, onDirtyChange }: { workspace: Workspace; dealer: Dealer; blocked: boolean;
  onSaved: (project: StudioProject) => void; onRefresh: () => Promise<StudioProject | null>; onBusyChange: (busy: boolean) => void; onDirtyChange: (dirty: boolean) => void }) {
  const project = workspace.project, savedVoice = dealer.speechProfile?.voice ?? null, key = JSON.stringify(savedVoice);
  const start = useMemo(() => voiceFormStart(dealer), [dealer.id, key]);
  const view = dealerVoiceProfileView(dealer);
  const [draft, setDraft] = useState<DealerVoiceDraft>(start), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const latest = useRef({ onBusyChange, onDirtyChange }); latest.current = { onBusyChange, onDirtyChange };
  useEffect(() => { setDraft(start); }, [start]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => { latest.current.onDirtyChange(dirty); }, [dirty]);
  useEffect(() => () => { latest.current.onDirtyChange(false); latest.current.onBusyChange(false); }, []);
  const problem = voiceFormProblem(draft), preset = matchingDealerVoicePreset(draft);
  const id = useId(), field = (name: string) => `${id}-${name}`;
  const edit = (patch: Partial<DealerVoiceDraft>) => { setDraft(current => ({ ...current, ...patch })); setNotice(''); setError(''); };
  const disabled = blocked || busy;

  async function submit(voice: unknown, name = '') {
    if (disabled) return;
    setBusy(true); latest.current.onBusyChange(true); setError(''); setNotice('');
    try {
      onSaved(await saveVoice({ project, inventory: workspace.inventory, dealerId: dealer.id, voice: voice as never, refresh: onRefresh, client }));
      setNotice(name ? `Rösten är sparad: ${name}.` : 'Rösten är sparad.');
    } catch (cause) { setError(voiceErrorText((cause as { code?: string })?.code ?? '', draft)); }
    finally { setBusy(false); latest.current.onBusyChange(false); }
  }
  function draw(gender: 'female' | 'male') {
    const voice = randomDealerVoice({ gender, exclude: view.voiceId ?? null });
    if (!voice) { setError('Det finns ingen röst att slumpa.'); return; }
    void submit({ provider: 'elevenlabs', voiceId: voice.voiceId, modelId: voice.modelId }, voice.name ?? '');
  }

  return <form className="voice-form" aria-label="Rösten" data-voice-source={view.source} onSubmit={event => { event.preventDefault(); if (!problem) void submit(voiceFromForm(draft)); }}>
    <p className="small" data-field="voice-current">{view.voiceId ? <>{view.source === 'saved' ? 'Sparad röst: ' : 'Ingen sparad röst. Förslag: '}<b>{view.name ?? 'Egen röst'}</b>{view.gender ? ` · ${GENDERS[view.gender]}` : ''}</> : 'Ingen röst vald än.'}</p>
    <div className="voice-fields">
      <div className="field"><label htmlFor={field('provider')}>Röstleverantör</label>
        <select id={field('provider')} className="input" data-field="provider" value={draft.provider} disabled={disabled}
          onChange={event => edit({ ...dealerVoiceDraft(null), provider: event.target.value as DealerVoiceDraft['provider'], modelId: event.target.value === 'elevenlabs' ? DEALER_VOICE_DEFAULT_MODEL : '', language: draft.language || 'sv' })}>
          <option value="elevenlabs">ElevenLabs</option><option value="cartesia">Cartesia</option>
        </select></div>
      <div className="field"><label htmlFor={field('voice')}>Röst-id</label>
        <input id={field('voice')} className="input" data-field="voice-id" value={draft.voiceId} disabled={disabled} maxLength={128} autoComplete="off" spellCheck={false}
          placeholder={draft.provider === 'elevenlabs' ? '20 tecken' : 'Röstens id'} onChange={event => edit({ voiceId: event.target.value, customSettings: false, stability: '', similarity: '', style: '', speakerBoost: '' })} /></div>
      <div className="field"><label htmlFor={field('model')}>Modell</label>
        <input id={field('model')} className="input" data-field="model" value={draft.modelId} disabled={disabled} maxLength={128} autoComplete="off" spellCheck={false}
          placeholder={draft.provider === 'elevenlabs' ? DEALER_VOICE_DEFAULT_MODEL : 'Modellens id'} onChange={event => edit({ modelId: event.target.value })} /></div>
      {draft.provider === 'elevenlabs' ? <div className="field"><label htmlFor={field('language')}>Språk</label>
        <select id={field('language')} className="input" data-field="language" value={draft.language || 'sv'} disabled={disabled} onChange={event => edit({ language: event.target.value })}>
          {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          {draft.language && !LANGUAGES.some(([code]) => code === draft.language) ? <option value={draft.language}>{draft.language.toUpperCase()}</option> : null}
        </select></div> : null}
    </div>
    <details className="voice-more">
      <summary>Visa fler val</summary>
      <div className="voice-fields">
        <div className="field"><label htmlFor={field('preset')}>Färdig röst</label>
          <select id={field('preset')} className="input" data-field="voice-preset" value={preset ?? ''} disabled={disabled}
            onChange={event => { if (event.target.value) edit(dealerVoiceDraft(dealerVoicePreset(event.target.value, /^[a-z]{2}$/.test(draft.language) ? draft.language : 'sv'))); }}>
            <option value="">Ingen</option>
            {DEALER_VOICE_PRESETS.map(row => <option key={row.id} value={row.id}>{row.label}{row.provider === 'cartesia' ? ' · Cartesia' : ''}</option>)}
          </select></div>
        {draft.provider === 'elevenlabs' ? <>
          <label className="voice-check"><input type="checkbox" data-field="custom-settings" checked={draft.customSettings} disabled={disabled} onChange={event => edit({ customSettings: event.target.checked })} /> Egna röstinställningar</label>
          {draft.customSettings ? <>
            {([['stability', 'Stabilitet'], ['similarity', 'Röstlikhet'], ['style', 'Stil']] as const).map(([name, label]) => <div className="field" key={name}><label htmlFor={field(name)}>{label} (0–1)</label>
              <input id={field(name)} className="input" data-field={name} type="number" min={0} max={1} step={0.01} value={draft[name]} disabled={disabled} onChange={event => edit({ [name]: event.target.value } as Partial<DealerVoiceDraft>)} /></div>)}
            <div className="field"><label htmlFor={field('boost')}>Speaker boost</label>
              <select id={field('boost')} className="input" data-field="speaker-boost" value={draft.speakerBoost} disabled={disabled} onChange={event => edit({ speakerBoost: event.target.value })}>
                <option value="">Leverantörens standard</option><option value="true">På</option><option value="false">Av</option>
              </select></div>
          </> : null}
        </> : null}
      </div>
      <p className="small muted">Servern kontrollerar rösten före tal. API-nycklar stannar på servern.</p>
    </details>
    {problem && (dirty || !savedVoice) ? <p className="small muted" role="status" data-field="voice-problem">{problem}</p> : null}
    <div className="actions">
      <Btn type="submit" tone="primary" data-action="save-voice" disabled={disabled || Boolean(problem) || (!dirty && Boolean(savedVoice))}>{busy ? 'Sparar…' : 'Spara rösten'}</Btn>
      <Btn data-action="random-voice-female" disabled={disabled} onClick={() => draw('female')}>Slumpa kvinnoröst</Btn>
      <Btn data-action="random-voice-male" disabled={disabled} onClick={() => draw('male')}>Slumpa mansröst</Btn>
    </div>
    {notice ? <p className="small" role="status">{notice}</p> : null}
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
  </form>;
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
  const blockedBy = personaBusy || voiceBusy ? 'Vänta tills sparningen är klar.' : personaDirty || voiceDirty ? 'Spara eller ångra ändringen i formuläret först.' : '';

  return <Page eyebrow={<Crumbs items={[{ label: 'Dealers', href: DEALERS_HREF }, { label: name }]} />} title={name}
    intro={uses ? dealerIntro({ operators: uses.operators, rooms: uses.rooms.length, scenes }) : 'Läser dealern…'}
    actions={<DealerPublish dealerId={dealerId} dealerName={name} workspace={workspace} blockedBy={blockedBy} onProject={saved} onHold={setHeld} onChanged={() => void load()} />}>
    <AdminTabs label="Dealern" items={dealerTabs(dealerId, 'rost')} />
    {error ? <Note tone="danger" role="alert">{error} <Btn small onClick={() => void load()}>Försök igen</Btn></Note> : null}
    {workspace && !dealer ? <Note tone="warn" role="status">Dealern finns inte längre i projektet.</Note> : null}
    {workspace && project && dealer ? <>
      <Card title="Persona"><ToolSurface><DealerPersonaProfile key={dealer.id} project={project} dealer={dealer} blocked={held || voiceBusy} projectDirty={voiceDirty} onSaved={saved} onRefresh={load} onBusyChange={setPersonaBusy} onDirtyChange={setPersonaDirty} /></ToolSurface></Card>
      <Card title="Röst"><VoiceForm key={dealer.id} workspace={workspace} dealer={dealer} blocked={held || personaDirty || personaBusy} onSaved={saved} onRefresh={load} onBusyChange={setVoiceBusy} onDirtyChange={setVoiceDirty} /></Card>
      <DealerTalbank key={`talbank-${dealer.id}`} dealerId={dealer.id} />
      <Card title="Prova talet"><DealerProvaTal key={dealer.id} dealerId={dealer.id} workspace={workspace} /></Card>
      <Card title="Inspelat tal" aside="Godkänns automatiskt"><Rows><Row href={dealerHref(dealerId)} title="Öppna klippen" text="Tryck på en replik under Tal för att lyssna, byta tagning eller underkänna den. Nya tagningar är klara direkt." /></Rows></Card>
      <Card title="Talverktyg"><Rows>{pausedSpeechTools.map(tool => <Row key={tool.id} title={tool.title} text={tool.text} chip={<Badge tone="danger">Pausat</Badge>} />)}</Rows></Card>
    </> : null}
  </Page>;
}
