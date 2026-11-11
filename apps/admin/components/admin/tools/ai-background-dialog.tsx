'use client';
import {Check, ImagePlus, Layers, RefreshCw, Sparkles} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import type {StudioProject} from '../../../../../packages/presentation/contracts/studio-model.mjs';
import type {CompositionSettings} from '../../../../../packages/presentation/contracts/composition-settings.mjs';
import {AI_IMAGE_MAX_PROPOSALS, AI_IMAGE_PRESETS, AI_IMAGE_PROMPT_LENGTH, AI_IMAGE_REFERENCE_TYPES, aiImageLabel, type AiImagePresetId} from '../../../lib/ai-image-contract.mjs';
import {adoptInRoom, adoptInTemplate, aiImageErrorMessage, aiLandingsFor, aiReferenceMaterials, aiSceneTemplates, aiTableDealers, aiTableShapePreview, aiTableWidthSuggestion, prepareMaterialReference, prepareReferenceImage, readAiImageStatus,
  registerAiProposal, requestAiProposals, type AiAdoptMaterial, type AiImageStatus, type AiProposal, type AiSceneTemplate} from '../lib/ai-background.mjs';
import type {AiTableFit} from '../../../lib/ai-image-contract.mjs';
import {layerUploadFailureMessage} from '../../../../../packages/presentation/contracts/layer-upload-errors.mjs';
import type {VideoInventory} from '../lib/admin-client.mjs';
import {AiLandingBadge, AiProposalPreview} from './ai-proposal-preview';
import {clsx} from 'clsx';
import {Button, Checkbox, Dialog, Label, buttonClass, chipClass} from '../../portal/form';

/** The spelbord the dialog was opened from (Admin › spelbordet › Utseende). */
export type AiDialogRoom = {id: string; name: string; operatorId: string; compositionId: string};
export type AiBackgroundDialogProps = {
  /** Bakgrund (default) or filmed-dealer bordsgrafik. */
  role?: 'background' | 'table';
  /** Table graphics exist only for Blackjack dealers with a filmed profile. */
  game?: 'blackjack' | 'roulette';
  /** Registered dealers; table mode lists those with a filmed profile. */
  dealers?: readonly {id: string; label: string}[];
  /** Scene templates (project.lanes); a table is drawn for one template's composition. */
  templates?: readonly AiSceneTemplate[];
  /** The saved project and video register for the preview on a scene template (background, dealer, table). */
  project?: StudioProject | null;
  inventory?: VideoInventory | null;
  /** Opened from a spelbord: "Använd" can also publish it there (steg D). */
  room?: AiDialogRoom | null;
  /** Saves the project draft (admin-client save); needed for "Använd i miljön" without a spelbord. */
  saveProject?: (project: StudioProject, signal?: AbortSignal) => Promise<StudioProject>;
  disabled?: boolean;
  onRegistered: (project: StudioProject, id: string) => void;
  onBusyChange?: (busy: boolean) => void;
  /** The button's text (default Skapa med AI); the scene check opens the dialog as Nytt utkast. */
  triggerLabel?: string;
  /** A description filled in when the dialog opens with an empty one (the scene check's recipe). */
  initialPrompt?: string;
};

type Phase = 'form' | 'generating' | 'results' | 'saving';
type Role = 'background' | 'table';
// What a generation was drawn for; "Använd" adopts exactly that.
type Drawn = {theme: boolean; templateId: string; tableWidth: {mobile: number; desktop: number} | null; composition: CompositionSettings | undefined};
const PUBLICATION_NOTE = 'Bilden hamnar i materialbiblioteket. Inget bolag ser den förrän den ligger i en miljö som publiceras.';
const UNSUPPORTED = 'Bordsgrafik med AI kräver Blackjack och en dealer med filmad profil.';
// Portalens fält (portal.css) med kitets textstorlek; notisen är portalens ruta (form.css).
const field = 'input fm-ai-field';
const notice = 'fm-box';
const percent = (value: number) => value.toLocaleString('sv-SE', {maximumFractionDigits: 1}) + ' %';
const share = (value: number) => Math.round(value * 100) + ' %';

// Proposals are drafts in this dialog only. "Använd" registers the chosen ones through the existing
// layer-asset upload and, when asked, allows them in the scene template as its defaults; from a
// spelbord the server also publishes the room in the same transaction.
export function AiBackgroundDialog({role = 'background', game = 'blackjack', dealers = [], templates = [], project = null, inventory = null, room = null, saveProject, disabled = false, onRegistered, onBusyChange, triggerLabel = 'Skapa med AI', initialPrompt = ''}: AiBackgroundDialogProps) {
  const table = role === 'table', filmed = aiTableDealers(dealers), unsupported = table && (game !== 'blackjack' || filmed.length === 0);
  const [open, setOpen] = useState(false), [phase, setPhase] = useState<Phase>('form');
  const [status, setStatus] = useState<AiImageStatus | null>(null), [statusError, setStatusError] = useState('');
  const [prompt, setPrompt] = useState(''), [preset, setPreset] = useState<AiImagePresetId>('dark-luxury'), [count, setCount] = useState(2);
  const [dealerId, setDealerId] = useState(''), [templateId, setTemplateId] = useState(''), [reference, setReference] = useState<string | null>(null), [referenceName, setReferenceName] = useState('');
  const [referenceBusy, setReferenceBusy] = useState(false), referenceRequest = useRef<AbortController | null>(null);
  const [fitWidth, setFitWidth] = useState(true), [adopt, setAdopt] = useState(true), [drawn, setDrawn] = useState<Drawn | null>(null);
  const [proposals, setProposals] = useState<Record<Role, AiProposal[]>>({table: [], background: []});
  const [selected, setSelected] = useState<Record<Role, string | null>>({table: null, background: null}), [fit, setFit] = useState<AiTableFit | null>(null);
  const [error, setError] = useState(''), [progress, setProgress] = useState<number | null>(null), [confirmation, setConfirmation] = useState('');
  const request = useRef<AbortController | null>(null), mounted = useRef(true), busyCallback = useRef(onBusyChange);
  busyCallback.current = onBusyChange;
  const busy = phase === 'generating' || phase === 'saving' || referenceBusy;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); referenceRequest.current?.abort(); busyCallback.current?.(false); }; }, []);
  useEffect(() => { busyCallback.current?.(busy); }, [busy]);
  const filmedIds = filmed.map(row => row.id).join(',');
  useEffect(() => { const ids = filmedIds ? filmedIds.split(',') : []; if (table && !ids.includes(dealerId)) setDealerId(ids[0] ?? ''); }, [table, filmedIds, dealerId]);
  // Default: the spelbord's own scene template, else the first that allows the chosen dealer; '' = the composition defaults.
  const scenes = aiSceneTemplates(templates, dealerId), sceneIds = scenes.map(row => row.id).join(','), roomTemplate = room?.compositionId ?? '';
  useEffect(() => { const ids = sceneIds ? sceneIds.split(',') : []; setTemplateId(current => ids.includes(current) ? current : ids.includes(roomTemplate) ? roomTemplate : ids[0] ?? ''); }, [sceneIds, roomTemplate]);
  const scene = scenes.find(row => row.id === templateId) ?? null;
  // A background is previewed on any scene template; a table on the one it is drawn for.
  const [previewId, setPreviewId] = useState(''), templateIds = templates.map(row => row.id).join(',');
  useEffect(() => { const ids = templateIds ? templateIds.split(',') : []; setPreviewId(current => ids.includes(current) ? current : ids.includes(roomTemplate) ? roomTemplate : ids[0] ?? ''); }, [templateIds, roomTemplate]);
  useEffect(() => {
    if (!open) return undefined;
    const controller = new AbortController();
    setStatusError('');
    readAiImageStatus({signal: controller.signal}).then(value => { if (!controller.signal.aborted) setStatus(value); })
      .catch(cause => { if (!controller.signal.aborted) setStatusError(aiImageErrorMessage(cause)); });
    return () => controller.abort();
  }, [open]);

  // The table follows the dealer's reach: the boxes fill 70-80 % of its width, written to the template's Bordsbredd %.
  // The dealer's own saved landings where it has them, as the server draws the table.
  const profileFor = useMemo(() => aiLandingsFor(project ?? {dealers}), [project, dealers]);
  const suggestion = useMemo(() => table && dealerId ? aiTableWidthSuggestion(dealerId, scene?.composition, {profileFor}) : null, [table, dealerId, scene?.composition, profileFor]);
  const widened = fitWidth && Boolean(suggestion?.changed);
  const drawComposition = widened ? suggestion!.suggested.composition : scene?.composition;
  const shape = useMemo(() => table ? aiTableShapePreview(dealerId, drawComposition, preset, {profileFor}) : null, [table, dealerId, drawComposition, preset, profileFor]);
  const libraryReferences = aiReferenceMaterials(project?.layerAssets, role);
  const noun = table ? 'bordsgrafik' : 'bakgrund', place = table ? 'Bordsgrafik' : 'Bakgrunder';
  const description = prompt.replace(/\s+/g, ' ').trim();
  const text = description || (preset !== 'free' ? AI_IMAGE_PRESETS.find(row => row.id === preset)?.label ?? '' : reference ? 'Följ inspirationsbildens färger och material.' : '');
  const off = status?.enabled === false, misconfigured = status?.enabled === true && status.problem === 'invalid_setting';
  const offline = status?.enabled === true && !status.configured && !misconfigured;
  const available = (theme: boolean) => status?.configured === true && status.remaining >= count * (theme ? 2 : 1);
  const ready = !referenceBusy && text.length >= AI_IMAGE_PROMPT_LENGTH.min && text.length <= AI_IMAGE_PROMPT_LENGTH.max && (!table || Boolean(shape)) && status !== null && !off && !misconfigured && !offline && !unsupported;
  const exhausted = status?.configured === true && !available(false);
  // Where "Använd" puts the material: the drawn table's template (a theme's background too), a background's preview template.
  const target = drawn ? (table ? drawn.templateId : previewId) : '';
  const targetLabel = templates.find(row => row.id === target)?.label ?? '';
  const publishRoom = Boolean(room && target && room.compositionId === target);
  const chosen = (kind: Role) => proposals[kind].find(row => row.id === selected[kind]) ?? null;

  function close(next: boolean) {
    if (next) { setOpen(true); setConfirmation(''); if (initialPrompt && !prompt.trim()) setPrompt(initialPrompt.slice(0, AI_IMAGE_PROMPT_LENGTH.max)); return; }
    request.current?.abort(); request.current = null;
    referenceRequest.current?.abort(); referenceRequest.current = null; setReferenceBusy(false);
    setOpen(false); setPhase('form'); setProposals({table: [], background: []}); setSelected({table: null, background: null}); setFit(null); setDrawn(null); setError(''); setProgress(null);
  }
  async function pickReference(source: File | {id: string; label: string} | undefined) {
    if (!source || busy) return;
    referenceRequest.current?.abort();
    const controller = new AbortController(); referenceRequest.current = controller;
    setError(''); setReferenceBusy(true);
    try {
      const material = 'id' in source;
      const value = material ? await prepareMaterialReference(source.id, {signal: controller.signal}) : await prepareReferenceImage(source);
      if (mounted.current && !controller.signal.aborted) { setReference(value); setReferenceName(material ? source.label : source.name); setPreset('free'); }
    } catch (cause) { if (mounted.current && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Inspirationsbilden kunde inte läsas.'); }
    finally { if (referenceRequest.current === controller) { referenceRequest.current = null; if (mounted.current) setReferenceBusy(false); } }
  }
  // One run: this role's proposals, and with a theme a table and a background from the same description, style and image.
  async function generate(theme = false) {
    if (!ready || busy || !available(theme)) return;
    const controller = new AbortController(); request.current = controller;
    const next: Drawn = {theme, templateId: scene?.id ?? '', tableWidth: table && widened ? suggestion!.suggested.tableWidth : null, composition: drawComposition};
    setPhase('generating'); setError(''); setProposals({table: [], background: []}); setSelected({table: null, background: null}); setFit(null); setDrawn(next);
    const sceneTemplate = scene || widened ? {id: scene?.id ?? 'standardplacering', composition: drawComposition} : null;
    const ask = (kind: Role) => requestAiProposals({role: kind, prompt: text, preset, count, ...(kind === 'table' ? {dealerId, sceneTemplate} : {}), reference}, {signal: controller.signal});
    const kinds: Role[] = theme ? ['table', 'background'] : [role];
    const results = await Promise.allSettled(kinds.map(ask));
    if (request.current === controller) request.current = null;
    if (!mounted.current || controller.signal.aborted) { if (mounted.current) { setError(aiImageErrorMessage(results.find(row => row.status === 'rejected')?.reason)); setPhase('form'); } return; }
    const found: Record<Role, AiProposal[]> = {table: [], background: []};
    const left: number[] = [], problems: unknown[] = [];
    for (const [index, row] of results.entries()) {
      if (row.status === 'rejected') { problems.push(row.reason); continue; }
      found[kinds[index]] = row.value.images; left.push(row.value.remaining);
      if (kinds[index] === 'table') setFit(row.value.fit);
    }
    if (!found.table.length && !found.background.length) { setError(aiImageErrorMessage(problems[0])); setPhase('form'); return; }
    setProposals(found); setSelected({table: found.table[0]?.id ?? null, background: found.background[0]?.id ?? null});
    if (problems.length) setError((theme ? 'En del av temat kunde inte skapas: ' : '') + aiImageErrorMessage(problems[0]));
    if (left.length) setStatus(current => current ? {...current, remaining: Math.min(...left)} : current);
    setPhase('results');
  }
  async function use() {
    const items = (drawn?.theme ? ['background', 'table'] as Role[] : [role]).map(kind => ({kind, proposal: chosen(kind)})).filter(row => row.proposal);
    if (!items.length || busy || !drawn) return;
    const controller = new AbortController(); request.current = controller;
    let commitStarted = false, latest: StudioProject | null = null;
    const ids: Partial<Record<Role, string>> = {};
    setPhase('saving'); setError(''); setProgress(null);
    try {
      for (const {kind, proposal} of items) {
        commitStarted = false;
        const saved = await registerAiProposal(proposal!, {role: kind, prompt: text, fit: kind === 'table' ? fit : null}, {signal: controller.signal,
          onUploadProgress: event => { if (mounted.current) setProgress(Math.round(event.percentage)); },
          onCommit: () => { commitStarted = true; }});
        latest = saved.project; ids[kind] = saved.id;
      }
    } catch (cause) {
      if (mounted.current) { setError(layerUploadFailureMessage(cause, {aborted: controller.signal.aborted, commitStarted})); setPhase('results'); setProgress(null); }
      if (request.current === controller) request.current = null;
      return;
    }
    if (!mounted.current || !latest) return;
    const own = ids[role];
    if (own) onRegistered(latest, own);
    const labels = items.map(({kind}) => `${kind === 'table' ? 'Bordsgrafik' : 'Bakgrunder'} som "${aiImageLabel(text, kind === 'table' ? fit : null)}"`).join(' och ');
    const materials: AiAdoptMaterial[] = items.map(({kind}) => ({role: kind, assetId: ids[kind]!}));
    const tableWidth = materials.some(row => row.role === 'table') ? drawn.tableWidth : null;
    let outcome = `Sparad i ${labels}. ${PUBLICATION_NOTE}`;
    if (adopt && target) {
      try {
        if (publishRoom && room) {
          const result = await adoptInRoom({operatorId: room.operatorId, roomId: room.id, compositionId: target, materials, tableWidth, expectedProjectRevision: latest.revision});
          outcome = result.ok
            ? `Sparad i ${labels}, tillåten och standard i miljön ${targetLabel} och publicerad i spelbordet ${room.name} (version ${result.receipt.packageRevision}).`
            : `Sparad i ${labels}, men inte publicerad: ${result.error}`;
        } else if (saveProject) {
          const saved = await adoptInTemplate({project: latest, compositionId: target, materials, tableWidth}, {save: saveProject, signal: controller.signal});
          if (own && mounted.current) onRegistered(saved, own);
          outcome = `Sparad i ${labels}, tillåten och standard i miljön ${targetLabel}${tableWidth ? ` med Bordsbredd ${percent(tableWidth.desktop * 100)} (dator) och ${percent(tableWidth.mobile * 100)} (mobil)` : ''}. Publicera spelbordet för att visa det för spelarna.`;
        }
      } catch (cause) {
        outcome = `Sparad i ${labels}, men miljön ändrades inte: ${cause instanceof Error ? cause.message : 'försök igen'}.`;
      }
    } else if (tableWidth) outcome += ` Bordsgrafiken är ritad för Bordsbredd ${percent(tableWidth.desktop * 100)} (dator) och ${percent(tableWidth.mobile * 100)} (mobil); sätt dem i miljöns Avancerat innan du väljer det.`;
    if (request.current === controller) request.current = null;
    if (!mounted.current) return;
    setProgress(null); setConfirmation(outcome); close(false);
  }

  const theme = table;
  const footer = phase === 'saving' ? undefined : <>
    {phase === 'generating' ? <Button onClick={() => request.current?.abort()}>Avbryt</Button> : null}
    {phase === 'form' && theme ? <Button disabled={!ready || !available(true)} onClick={() => void generate(true)}><Layers aria-hidden="true" />Skapa bordsgrafik + bakgrund</Button> : null}
    {phase === 'form' ? <Button variant="primary" disabled={!ready || exhausted} onClick={() => void generate(false)}><Sparkles aria-hidden="true" />Skapa förslag</Button> : null}
    {phase === 'results' ? <>
      <Button disabled={!ready || !available(Boolean(drawn?.theme))} onClick={() => void generate(Boolean(drawn?.theme))}><RefreshCw aria-hidden="true" />Skapa nya</Button>
      <Button variant="primary" disabled={!chosen('table') && !chosen('background')} onClick={() => void use()}><Check aria-hidden="true" />Använd</Button>
    </> : null}
  </>;
  const results = (kind: Role) => proposals[kind].length ? <div className="fm-group">
    <p className="fm-ai-heading">{drawn?.theme ? (kind === 'table' ? 'Välj bordsgrafik' : 'Välj bakgrund') : 'Välj ett förslag'}</p>
    <div className="fm-ai-grid" role="radiogroup" aria-label={kind === 'table' ? 'Förslag på bordsgrafik' : 'Förslag på bakgrund'}>
      {proposals[kind].map((row, index) => <button key={row.id} type="button" role="radio" aria-checked={selected[kind] === row.id} disabled={phase === 'saving'}
        className={clsx('fm-ai-proposal', selected[kind] === row.id && 'selected')} onClick={() => setSelected(current => ({...current, [kind]: row.id}))}>
        <img src={row.dataUrl} alt={`Förslag ${index + 1}`} className="fm-ai-proposal-img" />
        {selected[kind] === row.id ? <span className="fm-ai-tick"><Check aria-hidden="true" /></span> : null}
        <AiLandingBadge role={kind} proposal={row} className="fm-ai-badge" />
      </button>)}
    </div>
  </div> : null;
  const shown: Role = drawn?.theme ? 'table' : role, preview = chosen(shown), companion = drawn?.theme ? chosen('background') : null;

  return <span className="fm-ai-trigger">
    <Button variant="ink" aria-haspopup="dialog" disabled={disabled || unsupported} title={unsupported ? UNSUPPORTED : undefined} onClick={() => close(true)}>
      <Sparkles aria-hidden="true" />{triggerLabel}
    </Button>
    <Dialog open={open} size="lg" busy={busy} ariaBusy={busy} onClose={() => close(false)} footer={footer} title={`Skapa ${noun} med AI`}
      description={<>AI tar fram förslag. Inget sparas förrän du väljer ett och klickar Använd. {PUBLICATION_NOTE}{table ? ' Insatsboxarna ritas av servern exakt där dealerns kort landar.' : ''}</>}>
      <div className="fm-stack loose fm-ai">
        {status === null && !statusError ? <p role="status" className="fm-muted">Kontrollerar bildtjänsten…</p> : null}
        {statusError ? <p role="alert" className="fm-danger-text">{statusError}</p> : null}
        {off ? <p role="status" className={notice}><strong>Inte påslaget.</strong> AI-bilder är avstängda på den här servern. Manuell uppladdning fungerar som vanligt.</p> : null}
        {misconfigured ? <p role="status" className={notice}><strong>AI-inställningen är ogiltig.</strong> Kontakta den som driftar Scoutgaming.</p> : null}
        {offline ? <p role="status" className={notice}><strong>Inte anslutet.</strong> OpenAI-nyckeln saknas på servern, så inga förslag kan skapas här ännu. Manuell uppladdning fungerar som vanligt.</p> : null}
        {status?.configured ? <p className="fm-hint">{status.remaining} av {status.dailyLimit} bilder kvar i dag på den här servern.</p> : null}
        {unsupported ? <p role="status" className={notice}>{UNSUPPORTED}</p> : null}
        {room ? <p className="fm-hint">Öppnad från spelbordet {room.name}.</p> : null}

        {phase === 'form' || phase === 'generating' ? <div className="fm-stack loose">
          <label className="fm-group">
            <span className="fm-ai-heading">Beskriv {table ? 'bordsgrafiken' : 'bakgrunden'} · valfritt med vald stil eller bild</span>
            <textarea className={field} rows={3} maxLength={AI_IMAGE_PROMPT_LENGTH.max} value={prompt} disabled={busy}
              placeholder={table ? 'T.ex. svart filt, tjock läderrail och guldkant' : 'T.ex. lugn kvällsstudio med mjukt sidoljus'} onChange={event => setPrompt(event.target.value)} />
            <span className="fm-hint">{description.length}/{AI_IMAGE_PROMPT_LENGTH.max} tecken. Beskriv färg, material och känsla. Perspektiv och storlek anpassas automatiskt.</span>
          </label>
          <fieldset className="fm-group fm-ai-fieldset" disabled={busy}>
            <legend className="fm-ai-heading fm-ai-legend">Stil</legend>
            <div className="fm-choices" role="radiogroup" aria-label="Stil">
              {AI_IMAGE_PRESETS.map(row => <button key={row.id} type="button" role="radio" aria-checked={preset === row.id}
                className={chipClass({selected: preset === row.id})} onClick={() => setPreset(row.id)}>{row.label}</button>)}
            </div>
            {preset === 'free' ? <span className="fm-hint">Fri: din beskrivning och inspirationsbilden styr material och färg.</span> : null}
          </fieldset>
          {table && filmed.length ? <details className="fm-ai-panel">
            <summary className="fm-ai-summary">Placering · {filmed.find(row => row.id === dealerId)?.label ?? 'Dealer'} · {scene?.label ?? 'Standard'}</summary>
            <div className="fm-stack fm-ai-below">
              <label className="fm-group">
                <span className="fm-ai-heading">Dealer</span>
                <select className={field} value={dealerId} disabled={busy} onChange={event => setDealerId(event.target.value)}>
                  {filmed.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
                </select>
                <span className="fm-hint">Bordsgrafiken ritas efter dealerns filmade landningar.</span>
              </label>
              <label className="fm-group">
                <span className="fm-ai-heading">Miljö</span>
                <select className={field} value={templateId} disabled={busy} onChange={event => setTemplateId(event.target.value)}>
                  {scenes.map(row => <option key={row.id} value={row.id}>{row.label}{row.id === roomTemplate ? ' · spelbordets' : ''}</option>)}
                  <option value="">Standardplacering (ingen miljö)</option>
                </select>
                <span className="fm-hint">Bordsgrafiken passar miljöns placering. Ändras placeringen senare behöver bordsgrafiken ritas om.</span>
              </label>
              {suggestion ? <div className="fm-ai-check-row">
                <Checkbox id="ai-fit-width" checked={fitWidth} disabled={busy || !suggestion.changed} onCheckedChange={value => setFitWidth(value === true)} className="fm-ai-nudge" />
                <Label htmlFor="ai-fit-width" className="fm-ai-check-text">
                  <span className="fm-ai-heading">Anpassa bordsgrafikens bredd efter dealerns räckvidd</span>
                  <span className="fm-hint">{suggestion.changed
                    ? `Rekommenderad bredd: ${percent(suggestion.suggested.percent.desktop)} (dator), ${percent(suggestion.suggested.percent.mobile)} (mobil). Boxarna fyller då ${share(suggestion.suggested.share)} av bordsgrafiken. Bredden följer med till miljön.`
                    : `Boxarna fyller redan ${share(suggestion.current.share)} av bordsgrafiken.`}</span>
                </Label>
              </div> : null}
            </div>
          </details> : null}
          {table && shape ? <div className="fm-group fm-ai-panel">
            <p className="fm-ai-heading">Bordsgrafikens form och storlek</p>
            <AiProposalPreview role="table" proposal={shape} project={project} inventory={inventory} laneId={scene?.id ?? ''} dealerId={dealerId} composition={drawComposition} />
            <p className="fm-hint">Formmall före generering. AI ger bordsgrafiken material och ljus; perspektivet, storleken och kortens platser behålls. Inspirationsbilden ändrar bara stilen.</p>
          </div> : null}
          {table && dealerId && !shape ? <p role="alert" className={notice}>Bordsgrafiken kan inte ritas för den här placeringen. Välj en annan miljö eller justera bordsgrafikens och dealerns placering för dator och mobil.</p> : null}
          <div className="fm-group fm-ai-panel fm-ai-drop" onDragOver={event => { event.preventDefault(); }}
            onDrop={event => { event.preventDefault(); void pickReference(event.dataTransfer.files?.[0]); }}>
            <span className="fm-ai-heading">Inspirationsbild · valfri</span>
            {reference ? <div className="fm-ai-reference">
              <img src={reference} alt={'Inspirationsbild: ' + referenceName} className="fm-ai-thumb" />
              <span className="fm-ai-name">{referenceName}</span>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setReference(null); setReferenceName(''); }}>Ta bort</Button>
            </div> : <label className={clsx(buttonClass(), 'fm-ai-file')}>
              <ImagePlus aria-hidden="true" />Välj bild
              <input type="file" className="sr-only" accept={AI_IMAGE_REFERENCE_TYPES.join(',')} disabled={busy} onChange={event => { const input = event.currentTarget, file = input.files?.[0]; input.value = ''; void pickReference(file); }} />
            </label>}
            {libraryReferences.length ? <details>
              <summary className="fm-ai-summary fm-ai-roomy">Välj från materialbiblioteket</summary>
              <div className="fm-ai-library">
                {libraryReferences.map(material => <button key={material.id} type="button" disabled={busy} onClick={() => void pickReference(material)} className="fm-ai-material">
                  <img src={material.url} alt="" loading="lazy" className="fm-ai-material-img" />
                  <span className="fm-ai-small">{material.label}</span>
                </button>)}
              </div>
            </details> : null}
            {referenceBusy ? <p role="status" className="fm-ai-small">Läser inspirationsbilden…</p> : null}
            <span className="fm-hint">Välj en befintlig bild eller ladda upp PNG, JPEG eller WebP (högst 8 MB). Bilden väljer Fri stil och styr färg och material, aldrig perspektiv eller storlek. Den skickas med förfrågan utan att sparas igen.</span>
          </div>
          <label className="fm-group fm-ai-fit">
            <span className="fm-ai-heading">Antal förslag</span>
            <select className={field} value={count} disabled={busy} onChange={event => setCount(Number(event.target.value))}>
              {Array.from({length: AI_IMAGE_MAX_PROPOSALS}, (_, index) => index + 1).map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          {theme ? <p className="fm-hint">Bordsgrafik + bakgrund använder samma beskrivning, stil och inspirationsbild ({count * 2} bilder).</p> : null}
        </div> : null}

        {phase === 'generating' ? <div className="fm-group">
          <p role="status">Skapar förslag… Det kan ta ett par minuter.</p>
          <div className="fm-ai-grid" aria-hidden="true">
            {Array.from({length: count}, (_, index) => <div key={index} className="fm-ai-skeleton" style={{aspectRatio: table ? '3 / 4' : '16 / 9'}} />)}
          </div>
        </div> : null}

        {phase === 'results' || phase === 'saving' ? <div className="fm-stack">
          {drawn?.theme ? <>{results('table')}{results('background')}</> : results(role)}
          {preview ? <div className="fm-group">
            <div className="fm-row fm-ai-between">
              <p className="fm-ai-heading">Förhandsvisning i spelbilden</p>
              {!table && templates.length ? <label className="fm-row fm-hint">Miljö
                <select className={clsx(field, 'fm-ai-compact')} value={previewId} disabled={phase === 'saving'} onChange={event => setPreviewId(event.target.value)}>
                  {templates.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
                </select>
              </label> : null}
            </div>
            <AiProposalPreview role={shown} proposal={preview} companion={companion} project={project} inventory={inventory} laneId={table ? drawn?.templateId ?? '' : previewId}
              dealerId={table ? dealerId : undefined} composition={table ? drawn?.composition : undefined} />
          </div> : null}
          {target && (publishRoom || saveProject) ? <div className="fm-ai-check-row fm-ai-panel">
            <Checkbox id="ai-adopt" checked={adopt} disabled={phase === 'saving'} onCheckedChange={value => setAdopt(value === true)} className="fm-ai-nudge" />
            <Label htmlFor="ai-adopt" className="fm-ai-check-text">
              <span className="fm-ai-heading">{publishRoom && room ? `Använd i miljön ${targetLabel} och i spelbordet ${room.name}` : `Använd i miljön ${targetLabel}`}</span>
              <span className="fm-hint">{publishRoom
                ? 'Tillåts i miljön, blir standard och publiceras i spelbordet i ett steg. Finns andra opublicerade ändringar publiceras inget; materialet ligger då kvar i biblioteket.'
                : 'Tillåts i miljön och blir standard i det sparade utkastet. Publicera spelbordet för att visa det för spelarna.'}{drawn?.tableWidth ? ` Bordsbredd ${percent(drawn.tableWidth.desktop * 100)} (dator) och ${percent(drawn.tableWidth.mobile * 100)} (mobil) följer med.` : ''} Utan bocken sparas bara i biblioteket.</span>
            </Label>
          </div> : null}
          {phase === 'saving' ? <p role="status">{progress === null ? `Sparar i ${drawn?.theme ? 'biblioteket' : place}…` : `Laddar upp · ${progress} %`}</p> : null}
        </div> : null}

        {error ? <p role="alert" className="fm-alert">{error}</p> : null}
      </div>
    </Dialog>
    {confirmation ? <p role="status" className="fm-ok-text fm-ai-confirmation">{confirmation}</p> : null}
  </span>;
}
