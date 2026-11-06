'use client';

// Scenens sida: namn, bakgrund och bord med en förhandsbild, och Ta bort. Logiken ligger i scene-edit.mjs.
// Sparningen är projektets vanliga (connected-studio.mjs); spelborden får ändringen när de publiceras.
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { environmentHref } from '../../../../packages/navigation/admin-navigation.mjs';
import type { StudioLane, StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { DeleteButton } from '../../client/admin/components/studio/delete-dialog';
import { createStudioClient, type Workspace } from '../../client/admin/lib/connected-studio.mjs';
import { labUrl } from '../../lib/lab-url.mjs';
import { Badge, Btn, Card, Crumbs, Note, Page, Row, Rows, type Tone } from '../portal/ui';
import { SceneCover } from './admin-cards';
import { SCENES_HREF } from './dealer-page.mjs';
import { Pick } from './new-table-button';
import { dropsMotion, sceneBackgrounds, sceneChanged, sceneDetails, sceneTables, sceneTablesInUse, withBackground, withDetail, withScene, withTable } from './scene-edit.mjs';
import { laneCover } from './scene-list.mjs';
import { ToolSurface } from './tool-surface';

const client = createStudioClient();
const chosen = (layer: { default: string | null; allowed: string[] }) => layer.default ?? layer.allowed[0] ?? '';

async function readStandard(dealerId: string, laneId: string, tableId: string) {
  const response = await fetch(labUrl(`/api/forge/${encodeURIComponent(dealerId)}/studio/table-standard/${encodeURIComponent(laneId)}/${encodeURIComponent(tableId)}`),
    { credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
  if (!response.ok) throw Error('Bordets plats kunde inte läsas.');
  return (await response.json()).standard ?? null;
}

export function SceneEditor({ sceneId, name, badge, gaps }: { sceneId: string; name: string; badge: { label: string; tone: string }; gaps: string | null }) {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null), [draft, setDraft] = useState<StudioLane | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    setError('');
    try {
      const value = await client.load();
      setWorkspace(value); setDraft(value.project.lanes?.find(lane => lane.id === sceneId) ?? null);
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Scenen kunde inte läsas.'); }
  }, [sceneId]);
  useEffect(() => { void load(); }, [load]);
  const project: StudioProject | null = workspace?.project ?? null, saved = project?.lanes?.find(lane => lane.id === sceneId) ?? null;
  const backgrounds = useMemo(() => project && saved ? sceneBackgrounds(project, saved) : [], [project, saved]);
  const tables = useMemo(() => project && saved ? sceneTables(project, saved) : [], [project, saved]);
  const inUse = useMemo(() => sceneTablesInUse(workspace?.catalog, sceneId), [workspace, sceneId]);
  const changed = Boolean(saved && draft && sceneChanged(saved, draft)), locked = busy || !draft;

  async function chooseTable(tableId: string) {
    if (!project || !draft || !saved || tableId === chosen(draft.layers.table)) return;
    if (tableId === chosen(saved.layers.table)) { setDraft({ ...draft, layers: { ...draft.layers, table: structuredClone(saved.layers.table) }, composition: structuredClone(saved.composition) }); return; }
    setBusy(true); setError('');
    try {
      const standard = await readStandard(chosen(draft.layers.dealer), sceneId, tableId);
      const next = standard?.status === 'ready' ? withTable(project, draft, tableId, standard) : null;
      if (next) setDraft(next); else setError('Bordet är inte uppmätt för dealern och kan inte väljas här.');
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Bordet kunde inte väljas.'); }
    finally { setBusy(false); }
  }
  async function save() {
    if (!project || !draft || !changed) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const next = await client.save(withScene(project, { ...draft, label: draft.label.trim() }));
      setWorkspace(current => current ? { ...current, project: next } : current); setDraft(next.lanes?.find(lane => lane.id === sceneId) ?? null);
      setNotice(inUse.length ? 'Sparat. Spelborden får ändringen när de publiceras.' : 'Sparat.');
      router.refresh();
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Scenen kunde inte sparas.'); }
    finally { setBusy(false); }
  }

  return <Page eyebrow={<Crumbs items={[{ label: 'Scener', href: SCENES_HREF }, { label: name }]} />} title={<>{name}<Badge tone={badge.tone as Tone}>{badge.label}</Badge></>}
    intro={gaps ?? 'Standard 4: djupt brett bord på sin uppmätta plats och bakgrund i 1920 × 1080.'}
    actions={<Btn tone="primary" disabled={locked || !changed || !draft?.label.trim()} onClick={() => void save()}>{busy ? 'Vänta…' : 'Spara'}</Btn>}>
    {error ? <Note tone="danger" role="alert">{error} {!workspace ? <Btn small onClick={() => void load()}>Läs in igen</Btn> : null}</Note> : null}
    {notice ? <Note tone="accent" role="status">{notice}</Note> : null}
    {!draft && !error ? <p className="small muted" role="status">Läser scenen…</p> : null}
    {draft && project && saved ? <div className="grid c2">
      <Card title="Förhandsbild"><SceneCover cover={laneCover(draft, project.layerAssets ?? [])} />
        <p className="small muted mt">Bakgrund och bord som spelaren ser dem. Dealern visas i spelet.</p></Card>
      <Card title="Scenen"><div className="stack">
        <div className="field"><label htmlFor="scene-name">Namn</label>
          <input id="scene-name" className="input" value={draft.label} maxLength={80} disabled={locked} onChange={event => setDraft({ ...draft, label: event.target.value })} /></div>
        <Pick id="scene-background" label="Bakgrund" value={chosen(draft.layers.background)} disabled={locked}
          options={[...(chosen(draft.layers.background) ? [] : [['', 'Bakgrunden ligger i dealerns klipp'] as const]), ...backgrounds.map(row => [row.id, row.name] as const)]}
          onChange={value => { if (value) setDraft(withBackground(saved, draft, value)); }} />
        {dropsMotion(saved, draft) ? <Note tone="warn" role="status">Rörelsen i den gamla bakgrunden följer inte med. Välj den gamla bakgrunden igen för att behålla den.</Note> : null}
        <Pick id="scene-table" label="Bord" value={chosen(draft.layers.table)} disabled={locked}
          options={[...(chosen(draft.layers.table) ? [] : [['', 'Inget bord valt'] as const]), ...tables.map(row => [row.id, row.own ? `${row.name} · egen plats` : row.name] as const)]}
          onChange={value => { if (value) void chooseTable(value); }} />
        <p className="small muted">Ett standardbord hamnar på sin uppmätta plats, och dealern får standardens plats.</p>
        {sceneDetails(project, draft).map(detail => <Pick key={detail.kind} id={`scene-detail-${detail.kind}`} label={detail.label} value={detail.assetId} disabled={locked}
          options={[['', 'Ingen'] as const, ...detail.assets.map(row => [row.id, row.name] as const)]} onChange={value => setDraft(withDetail(draft, detail, value))} />)}
        {changed ? <div><Btn small tone="ghost" disabled={busy} onClick={() => { setDraft(structuredClone(saved)); setNotice(''); setError(''); }}>Ångra ändringar</Btn></div> : null}
      </div></Card>
    </div> : null}
    {draft ? <Card title="Spelbord">{inUse.length ? <Rows>{inUse.map(room => <Row key={room.id} href={room.href} title={room.name} text={`${room.company} · publiceras på bolagets sida`} action={<span aria-hidden="true">→</span>} />)}</Rows>
      : <p className="small muted">Inget spelbord använder scenen. Sätt en dealer vid bord från dealerns sida.</p>}</Card> : null}
    {draft ? <Card title="Mer"><div className="actions">
      <Btn small href={environmentHref(sceneId)}>Finjustera bordets plats i gamla Admin</Btn>
      <ToolSurface><DeleteButton kind="composition" name={name} target={{ id: sceneId }} disabled={busy || changed} onDeleted={() => { window.location.assign(SCENES_HREF); }} /></ToolSurface>
    </div></Card> : null}
  </Page>;
}
