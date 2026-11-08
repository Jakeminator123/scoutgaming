'use client';

// Bordets plats: gamla Admins placeringsverktyg (StudioCompositionPanel) för en scen, oförändrat och med samma
// läsning och sparning som gamla Admins scensida (useEnvironmentWorkspace i environment-editor.tsx): hela projektet
// sparas med sin revision, och en samtidig ändring stoppar sparningen tills den är jämförd.
import { StudioCompositionPanel } from '../../client/admin/components/studio/studio-composition-panel';
import { useEnvironmentWorkspace } from '../../client/admin/components/studio/environment-workspace';
import { compositionUses } from '../../client/admin/lib/connected-studio.mjs';
import { Btn, Crumbs, Note, Page } from '../portal/ui';
import { SCENES_HREF } from './dealer-page.mjs';
import { sceneHref } from './scene-edit.mjs';
import { ToolSurface } from './tool-surface';

const SAVED = /^Utkastet är sparat/;
const noop = () => {};

/** `standard` säger att scenen följer bordsstandarden, så att bordet står på sin uppmätta plats; `sameMeasures` att bordet är ett
 * annat än bord A med standardens mått (märket Följer standardens mått). */
export function ScenePlaceTool({ sceneId, name, standard, sameMeasures = false }: { sceneId: string; name: string; standard: boolean; sameMeasures?: boolean }) {
  const workspace = useEnvironmentWorkspace({ active: true, refreshKey: 0, onChanged: noop });
  const { data, base, status, busy, dirty, error, notice, conflicts, stale } = workspace;
  const lane = data?.project.lanes?.find(row => row.id === sceneId) ?? null;
  const locked = busy || status !== 'ready';
  const crumbs = <Crumbs items={[{ label: 'Scener', href: SCENES_HREF }, { label: name, href: sceneHref(sceneId) }, { label: 'Bordets plats' }]} />;
  const discard = () => { if (window.confirm('Kasta det du har flyttat och läs in den sparade scenen?')) workspace.discard(); };
  return <Page eyebrow={crumbs} title="Bordets plats"
    intro="Här flyttar du bordet i scenens bild, och vid behov dealern och bakgrunden, för mobil och dator var för sig. Börja med knappen Redigera i verktyget och tryck Spara överst när du är klar. Spelborden med scenen får ändringen när de publiceras."
    actions={<>
      {dirty ? <Btn disabled={busy} onClick={discard}>Ångra ändringar</Btn> : null}
      <Btn tone="primary" disabled={locked || !dirty || conflicts.length > 0} onClick={() => void workspace.save()}>{busy ? 'Vänta…' : 'Spara'}</Btn>
    </>}>
    {standard ? <Note role="status">{sameMeasures ? 'Scenen följer standardens mått' : 'Scenen följer standarden'}: bordet står redan på sin uppmätta plats. Flytta det bara om scenen ska avvika.</Note> : null}
    {error ? <Note tone="danger" role="alert">{error} {stale ? <Btn small onClick={() => void workspace.compare()}>Jämför med det senast sparade</Btn> : null}
      {!data ? <Btn small onClick={() => void workspace.load()}>Läs in igen</Btn> : null}</Note> : null}
    {conflicts.length ? <Note tone="warn" role="alert">Någon annan har ändrat samma sak: {conflicts.join(', ')}. Det du har flyttat finns kvar, men Spara väntar tills du väljer.
      <Btn small onClick={workspace.keepDraft}>Behåll mina ändringar</Btn></Note> : null}
    {notice ? <Note tone="accent" role="status">{SAVED.test(notice) ? 'Sparat. Spelborden får ändringen när de publiceras.' : notice}</Note> : null}
    {!data && !error ? <p className="small muted" role="status">Läser scenen…</p> : null}
    {data && !lane ? <Note tone="warn" role="alert">Scenen finns inte längre. <Btn small href={SCENES_HREF}>Till Scener</Btn></Note> : null}
    {data && lane ? <ToolSurface><StudioCompositionPanel inEnvironment project={data.project} savedProject={base} inventory={data.inventory} compositionId={lane.id} game="blackjack"
      dealerId={lane.layers.dealer.default} uses={compositionUses(data.catalog, lane.id)} roomChoicesPath={null} blocked={locked} projectDirty={dirty}
      onEdit={workspace.edit} onSaved={workspace.savedRemote} onBusyChange={workspace.setChildBusy}
      onRegistered={(remote, id, role, options) => workspace.registered(remote, id, role, lane.id, options)} /></ToolSurface> : null}
  </Page>;
}
