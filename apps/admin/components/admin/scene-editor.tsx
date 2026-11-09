'use client';

// Scenens sida: namn, bakgrund och bord med en förhandsbild, klippvalet (scene-clip-choice-card.tsx), scenkontrollen och Ta bort. Logiken ligger i scene-edit.mjs
// och scene-check.mjs (scenkontrollen körs efter Spara och med Kontrollera, scene-check-panel.tsx).
// Sparningen är projektets vanliga (lib/admin-client.mjs); spelborden får ändringen när de publiceras.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { StudioLane, StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { DeleteButton } from './tools/delete-dialog';
import { createStudioClient, type Workspace } from './lib/admin-client.mjs';
import { labUrl } from '../../lib/lab-url.mjs';
import { Badge, Btn, Card, Crumbs, Note, Page, Row, Rows, type Tone } from '../portal/ui';
import { SceneCover } from './admin-cards';
import { SCENES_HREF } from './dealer-page.mjs';
import { Pick } from './new-table-button';
import { DETAIL_PLACE_FIELDS, detailPlacePercent, dropsMotion, sceneBackgroundOptions, sceneBackgrounds, sceneChanged, sceneDetails, scenePlaceHref, sceneTablesInUse, withBackground, withDetail, withDetailPlace, withScene, withTable, type SceneTableChoice } from './scene-edit.mjs';
import { SceneCheckPanel, type SceneCheckRequest } from './scene-check-panel';
import { SceneClipChoice } from './scene-clip-choice-card';
import { clipChoiceLabel, clipChoiceOf } from './scene-clip-choice.mjs';
import { dealerRest, laneCover } from './scene-list.mjs';
import { ToolSurface } from './tool-surface';
import { DRAFT_PARTS, isRevisionConflict, reconcileSceneDraft, type DraftChoices } from './scene-draft';
import './scene-editor.css';

const client = createStudioClient();
const chosen = (layer: { default: string | null; allowed: string[] }) => layer.default ?? layer.allowed[0] ?? '';

function DraftSummary({ lane, project, inventory }: { lane: StudioLane; project: StudioProject; inventory: Workspace['inventory'] }) {
  const assetName = (id: string) => project.layerAssets?.find(asset => asset.id === id)?.label ?? (id ? 'Materialet saknas i senaste registret' : 'Inget separat material');
  return <div className="stack"><SceneCover cover={laneCover(lane, project.layerAssets ?? [], dealerRest(project, inventory, chosen(lane.layers.dealer)))} />
    <p><strong>{lane.label}</strong></p><p className="small">Bakgrund: {assetName(chosen(lane.layers.background))}<br />Bord: {assetName(chosen(lane.layers.table))}<br />Klippval: {clipChoiceLabel(clipChoiceOf(lane))}</p>
    <p className="small muted">Placeringar och klippbindningar följer med det valda alternativet.</p></div>;
}

async function readStandardBody(dealerId: string, laneId: string, tableId: string) {
  const table = tableId ? `/${encodeURIComponent(tableId)}` : '';
  const response = await fetch(labUrl(`/api/forge/${encodeURIComponent(dealerId)}/studio/table-standard/${encodeURIComponent(laneId)}${table}`),
    { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
  if (!response.ok) throw Error('Bordets plats kunde inte läsas.');
  return await response.json();
}
/** Det scenkontrollen läser: bordsstandarden och det valda bordets egen plats (null utan bord). */
export async function readSceneStandards(dealerId: string, laneId: string, tableId: string) {
  const body = await readStandardBody(dealerId, laneId, tableId);
  return { standard: body.standard ?? null, table: body.table ?? null };
}
/** Det bordsväljaren sätter: bordets egen uppmätta plats för scenens filmbank (Natt, Bläck), annars standarden. Läses bara. */
export async function readTableChoice(dealerId: string, laneId: string, tableId: string) {
  const body = await readStandardBody(dealerId, laneId, tableId);
  return body.table?.status === 'ready' ? body.table : body.standard ?? null;
}

/** `tables`: borden att välja, räknade av sidan ur alla dealers bordsmanifest (scene-edit.mjs sceneTables). */
export function SceneEditor({ sceneId, name, badge, gaps, sameMeasures = false, tables }: { sceneId: string; name: string; badge: { label: string; tone: string }; gaps: string | null; sameMeasures?: boolean; tables: SceneTableChoice[] }) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null), [draft, setDraft] = useState<StudioLane | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [checkRequest, setCheckRequest] = useState<SceneCheckRequest | null>(null);
  // Byts när en annan sparad version läses in: scenkontrollen ritas om så att ett gammalt resultat (Inga fynd, Rätta)
  // aldrig gäller den nya versionen.
  const [checkRound, setCheckRound] = useState(0);
  const [needsReload, setNeedsReload] = useState(false);
  const [recovery, setRecovery] = useState<{ base: StudioLane; mine: StudioLane; latest: Workspace; choices: DraftChoices } | null>(null);
  const load = useCallback(async (signal?: AbortSignal) => {
    setError(''); setBusy(true);
    try {
      const value = await client.load(signal);
      if (signal?.aborted) return;
      const lane = value.project.lanes?.find(lane => lane.id === sceneId) ?? null;
      setWorkspace(value); setDraft(lane); setRecovery(null); setNeedsReload(false);
      if (!lane) setError('Scenen finns inte längre. Gå tillbaka till Scener för att välja en annan.');
    } catch (problem) { if (!signal?.aborted) setError(problem instanceof Error ? problem.message : 'Scenen kunde inte läsas.'); }
    finally { if (!signal?.aborted) setBusy(false); }
  }, [sceneId]);
  useEffect(() => { const controller = new AbortController(); void load(controller.signal); return () => controller.abort(); }, [load]);
  const project: StudioProject | null = workspace?.project ?? null, saved = project?.lanes?.find(lane => lane.id === sceneId) ?? null;
  const backgrounds = useMemo(() => project && saved ? sceneBackgrounds(project, saved) : [], [project, saved]);
  const dealerId = draft ? chosen(draft.layers.dealer) : '', inventory = workspace?.inventory ?? null;
  const rest = useMemo(() => project && dealerId ? dealerRest(project, inventory, dealerId) : null, [project, inventory, dealerId]);
  const inUse = useMemo(() => sceneTablesInUse(workspace?.catalog, sceneId), [workspace, sceneId]);
  const changed = Boolean(saved && draft && sceneChanged(saved, draft)), locked = busy || !draft || needsReload;
  const latestLane = recovery?.latest.project.lanes?.find(lane => lane.id === sceneId);
  const comparison = recovery && latestLane ? reconcileSceneDraft(recovery.base, recovery.mine, latestLane, recovery.choices) : null;
  useEffect(() => {
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed]);

  function applyRecovery(latest: Workspace, lane: StudioLane) {
    const latestSaved = latest.project.lanes?.find(row => row.id === sceneId);
    setWorkspace(latest); setDraft(lane); setRecovery(null); setNeedsReload(false); setError('');
    setCheckRequest(null); setCheckRound(round => round + 1);
    setNotice(latestSaved && sceneChanged(latestSaved, lane) ? 'Senaste versionen är inläst med dina ändringar. Granska och tryck Spara utkast.'
      : 'Senaste versionen är inläst. Du har inga osparade ändringar.');
    router.refresh();
  }
  async function reloadKeepingDraft() {
    if (!saved || !draft) return;
    setBusy(true); setError('');
    try {
      const latest = await client.load(), lane = latest.project.lanes?.find(row => row.id === sceneId);
      // Scenen är borta: ingen omläsning hjälper, så spärren släpps och Ångra ändringar går att trycka.
      if (!lane) { setNeedsReload(false); throw new Error('Scenen har tagits bort. Ditt utkast finns kvar här men kan inte sparas över en borttagen scen.'); }
      const result = reconcileSceneDraft(saved, draft, lane);
      if (result.unresolved.length) setRecovery({ base: saved, mine: draft, latest, choices: {} });
      else applyRecovery(latest, result.draft);
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Senaste versionen kunde inte läsas. Ditt utkast finns kvar.'); }
    finally { setBusy(false); }
  }

  async function chooseTable(tableId: string) {
    if (!project || !draft || !saved || tableId === chosen(draft.layers.table)) return;
    if (tableId === chosen(saved.layers.table)) { setDraft({ ...draft, layers: { ...draft.layers, table: structuredClone(saved.layers.table) }, composition: structuredClone(saved.composition) }); return; }
    setBusy(true); setError('');
    try {
      const standard = await readTableChoice(chosen(draft.layers.dealer), sceneId, tableId);
      const next = standard?.status === 'ready' ? withTable(project, draft, tableId, standard) : null;
      if (next) setDraft(next); else setError('Bordet är inte uppmätt för dealern och kan inte väljas här.');
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Bordet kunde inte väljas.'); }
    finally { setBusy(false); }
  }
  // Scenkontrollens Rätta och Nytt utkast sparar själva; sidan tar det sparade projektet och läser om.
  function adopt(next: StudioProject) {
    setWorkspace(current => current ? { ...current, project: next } : current); setDraft(next.lanes?.find(lane => lane.id === sceneId) ?? null);
    router.refresh();
  }
  async function save() {
    if (!project || !draft || !changed || locked) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const next = await client.save(withScene(project, { ...draft, label: draft.label.trim() }));
      setWorkspace(current => current ? { ...current, project: next } : current); setDraft(next.lanes?.find(lane => lane.id === sceneId) ?? null);
      setNotice(inUse.length ? 'Utkastet är sparat. Spelet visar det först när spelbordet publicerats (Öppna bolaget under Spelbord nedan) och nästa runda börjar.' : 'Utkastet är sparat. Inget spelbord använder scenen än.');
      setCheckRequest({ trigger: 'sparad', at: Date.now() });
      router.refresh();
    } catch (problem) { setNeedsReload(isRevisionConflict(problem)); setError(problem instanceof Error ? problem.message : 'Scenen kunde inte sparas.'); }
    finally { setBusy(false); }
  }

  return <Page eyebrow={<Crumbs items={[{ label: 'Scener', href: SCENES_HREF }, { label: name }]} />} title={<>{name}<Badge tone={badge.tone as Tone}>{badge.label}</Badge></>}
    intro={gaps ?? (sameMeasures ? 'Följer standardens mått: bordet har bord A:s mått och plats, bara utseendet skiljer. Bakgrunden är minst 1920 × 1080.'
      : 'Följer standarden: standardbordet (bord A) på sin uppmätta plats och bakgrund i minst 1920 × 1080.')}
    actions={<Btn tone="primary" disabled={locked || !changed || !draft?.label.trim()} onClick={() => void save()}>{busy ? 'Vänta…' : 'Spara utkast'}</Btn>}>
    {error ? <Note tone="danger" role="alert">{error} {!workspace ? <Btn small disabled={busy} onClick={() => void load()}>Läs in igen</Btn>
      : needsReload && !recovery ? <Btn small disabled={busy} onClick={() => void reloadKeepingDraft()}>Läs senaste och behåll utkast</Btn> : null}</Note> : null}
    {recovery && comparison && latestLane ? <Card title="Välj hur ändringarna ska kombineras">
      <p>Inget skrivs över nu. Delar som bara ändrats av en av er behålls. Välj nedan där båda har ändrat.</p>
      {comparison.conflicts.includes('content') ? <div className="grid c2"><Card title="Mitt utkast"><DraftSummary lane={recovery.mine} project={workspace!.project} inventory={workspace!.inventory} /></Card>
        <Card title="Senast sparat"><DraftSummary lane={latestLane} project={recovery.latest.project} inventory={recovery.latest.inventory} /></Card></div> : null}
      {comparison.conflicts.map(part => <fieldset className="scene-conflict-options" key={part}><legend>{DRAFT_PARTS[part]}</legend>
        <label><input type="radio" name={`resolve-${part}`} checked={recovery.choices[part] === 'mine'} onChange={() => setRecovery({ ...recovery, choices: { ...recovery.choices, [part]: 'mine' } })} />
          Behåll mitt utkast{part === 'label' ? `: ${recovery.mine.label}` : ' för bild, placering och klipp'}</label>
        <label><input type="radio" name={`resolve-${part}`} checked={recovery.choices[part] === 'latest'} onChange={() => setRecovery({ ...recovery, choices: { ...recovery.choices, [part]: 'latest' } })} />
          Använd senast sparat{part === 'label' ? `: ${latestLane.label}` : ' för bild, placering och klipp'}</label>
      </fieldset>)}
      <Btn disabled={comparison.unresolved.length > 0} onClick={() => applyRecovery(recovery.latest, comparison.draft)}>Använd valen i utkastet</Btn>
    </Card> : null}
    {notice ? <Note tone="accent" role="status">{notice}</Note> : null}
    {!draft && !error ? <p className="small muted" role="status">Läser scenen…</p> : null}
    {draft && project && saved ? <div className="scene-editor-layout">
      <Card title="Förhandsbild"><SceneCover cover={laneCover(draft, project.layerAssets ?? [], rest)} />
        <p className="small muted mt">{rest ? 'Dealern, bakgrunden och bordet som spelaren ser dem på en dator.' : 'Bakgrunden och bordet som spelaren ser dem. Dealern har ingen vila än och syns inte här.'}</p></Card>
      <Card title="Scenen"><div className="stack">
        <div className="field"><label htmlFor="scene-name">Namn</label>
          <input id="scene-name" className="input" value={draft.label} maxLength={80} disabled={locked} onChange={event => setDraft({ ...draft, label: event.target.value })} /></div>
        <Pick id="scene-background" label="Bakgrund" value={chosen(draft.layers.background)} disabled={locked}
          options={[...(chosen(draft.layers.background) ? [] : [['', 'Bakgrunden ligger i dealerns klipp'] as const]),
            ...sceneBackgroundOptions(backgrounds, saved, draft)]}
          onChange={value => { if (value) setDraft(withBackground(saved, draft, value)); }} />
        {dropsMotion(saved, draft) ? <Note tone="warn" role="status">Rörelsen och panoreringen hör till den gamla bakgrunden och följer inte med. Välj den gamla bakgrunden igen för att behålla dem, eller slå på panoreringen igen under Bordets plats.</Note> : null}
        <Pick id="scene-table" label="Bord" value={chosen(draft.layers.table)} disabled={locked}
          options={[...(chosen(draft.layers.table) ? [] : [['', 'Inget bord valt'] as const]), ...tables.map(row => [row.id, row.own ? `${row.name} · egen plats` : row.name] as const)]}
          onChange={value => { if (value) void chooseTable(value); }} />
        <p className="small muted">Borden i listan är uppmätta för dealern. Bordet hamnar på sin uppmätta plats, och dealern får bordets plats.</p>
        {sceneDetails(project, draft).map(detail => <div key={detail.kind}>
          <Pick id={`scene-detail-${detail.kind}`} label={detail.label} value={detail.assetId} disabled={locked}
            options={[['', 'Ingen'] as const, ...detail.assets.map(row => [row.id, row.name] as const)]} onChange={value => setDraft(withDetail(draft, detail, value))} />
          {detail.assetId ? <fieldset className="actions" disabled={locked}><legend className="small muted">{detail.label}: plats i procent av dealerns bild</legend>
            {DETAIL_PLACE_FIELDS.map(([field, label]) => <label key={field} className="small">{label}{' '}
              <input className="input" type="number" step="0.1" style={{ width: '6em' }} value={detailPlacePercent(detail.place)[field]}
                onChange={event => setDraft(withDetailPlace(draft, detail.kind, field, event.target.valueAsNumber))} /></label>)}
          </fieldset> : null}
        </div>)}
        {changed ? <div><Btn small tone="ghost" disabled={busy} onClick={() => { setDraft(structuredClone(saved)); setNeedsReload(false); setRecovery(null); setNotice(''); setError(''); }}>Ångra ändringar</Btn></div> : null}
      </div></Card>
    </div> : null}
    {draft ? <SceneClipChoice lane={draft} tables={inUse.length} disabled={locked} onChange={setDraft} /> : null}
    {project && saved ? <div className="stack">{changed ? <Note>Spara utkastet för att kontrollera dina senaste ändringar.</Note> : null}<SceneCheckPanel key={checkRound} sceneId={sceneId} project={project} lane={saved} inventory={workspace?.inventory ?? null} request={checkRequest}
      disabled={locked || changed} loadStandard={readSceneStandards} saveProject={next => client.save(next)} onSaved={adopt} /></div> : null}
    {draft ? <Card title="Spelbord">
      {inUse.length ? <><p className="small muted">{changed || needsReload ? 'Spara utkastet först. ' : ''}Spelbordet visar ändringen när du publicerat det på bolagets sida.</p>
        <Rows>{inUse.map(room => <Row key={room.id} title={room.name} text={room.company}
          action={<Btn small href={room.href} disabled={changed || locked}>Öppna bolaget</Btn>} />)}</Rows></>
      : <p className="small muted">Inget spelbord använder scenen. Sätt en dealer vid bord från dealerns sida.</p>}</Card> : null}
    {draft ? <Card title="Mer"><div className="actions">
      <Btn small href={scenePlaceHref(sceneId)} disabled={locked || changed}>Finjustera bordets plats</Btn>
      <ToolSurface><DeleteButton kind="composition" name={name} target={{ id: sceneId }} disabled={locked || changed} onDeleted={() => { window.location.assign(SCENES_HREF); }} /></ToolSurface>
    </div></Card> : null}
    {/* Raden längst ned syns bara när det finns något att göra: osparade ändringar eller en annan sparad version. */}
    {draft && (changed || needsReload) ? <div className="scene-editor-savebar" role="status">
      {recovery ? <span className="small">Välj ovan hur ändringarna ska kombineras.</span>
        : needsReload ? <><span className="small">Någon annan har sparat scenen. Ditt utkast är kvar.</span>
          <Btn disabled={busy} onClick={() => void reloadKeepingDraft()}>Läs senaste och behåll utkast</Btn></>
        : <><span className="small">Osparade ändringar.</span>
          <Btn tone="primary" disabled={locked || !draft.label.trim()} onClick={() => void save()}>{busy ? 'Vänta…' : 'Spara utkast'}</Btn></>}
    </div> : null}
  </Page>;
}
