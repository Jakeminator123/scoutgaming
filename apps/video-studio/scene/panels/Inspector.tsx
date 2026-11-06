'use client';
// Inspektören: egenskaper och koordinater för valt lager, per vy (dator eller mobil). Ändringar syns
// direkt i scenen; Spara koordinater skriver filen med PUT /api/coordinates/<typ>/<id>.
import type { BackgroundDoc, ChairDoc, DealerClip, DealerDoc, InteractiveState, Layout, MediaIndex, MediaRef, TableDoc, TablePoint } from '../../lib/coordinates/types.mjs';
import { slotLabel } from '../../lib/clipmap/slots.mjs';
import { clipRole } from '../timeline.mjs';
import type { InteractAction } from '../PhotoBackground';
import type { Selection } from '../EditHandles';
import type { SceneGeometry } from '../StudioScene';
import type { DealerComposition, Deviation } from '../geometry.mjs';
import { mediaStatus } from '../model';
import { NumberField, decimal } from './fields';
import { MissingMedia } from './MissingMedia';

export type SaveState = { dirty: boolean; saving: boolean; message: string | null; error: boolean };
/** Kalibreringen dealer ↔ bord för vyn: avvikelsen nu, en aktiv passning och knappen Passa. */
export type CalibrationView = {
  deviation: Deviation; active: DealerComposition | null; canFit: boolean; reason: string | null;
  busy: boolean; message: string | null; error: boolean; sceneFile: string | null; onFit: () => void; onClear: () => void;
};
type Kind = 'table' | 'chair' | 'dealer';
type Props = {
  selection: Selection; layout: Layout; geometry: SceneGeometry; index: MediaIndex | null;
  background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null;
  onTable: (doc: TableDoc) => void; onChair: (doc: ChairDoc) => void; onDealer: (doc: DealerDoc) => void;
  save: Record<Kind, SaveState>; onSave: (kind: Kind) => void; onRevert: (kind: Kind) => void;
  interactive: InteractiveState; onInteract: (action: InteractAction) => void; onNeon: () => void;
  seat: number | null; onSeat: (seat: number | null) => void;
  calibration?: CalibrationView | null;
  /** På webben: lagret är privat Blob, och saknade filer kan laddas upp (MissingMedia). */
  web?: boolean; onUploaded?: () => void;
};
const VIEW = { desktop: 'dator', mobile: 'mobil' } as const;
const TITLE = { background: 'bakgrund', table: 'bord', chair: 'stol', dealer: 'dealer' } as const;
const RULE = { filmTemplate: 'bordsmall', palma: 'Palma-kalibrering', card: 'kortbredd', fit: 'passning mot bordet' } as const;
const px = (n: number) => `${n.toFixed(1).replace('.', ',')} px`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1).replace('.', ',')}`;

function Head({ selection, title, meta }: { selection: Selection; title: string; meta: string }) {
  return <div className="vs-inspector-head">
    <div className="vs-eyebrow">Inspektör · {TITLE[selection]}</div>
    <div className="vs-inspector-title">{title}</div>
    <div className="vs-mono vs-muted">{meta}</div>
  </div>;
}

function Manifest({ media, index, placement }: { media: MediaRef & { width?: number; height?: number }; index: MediaIndex | null; placement: { ok: boolean; text: string } }) {
  const status = mediaStatus(index, media.path, media.sha256), entry = index?.files?.[media.path];
  const size = entry && media.width ? entry.width === media.width && entry.height === media.height : null;
  return <div className="vs-box">
    <div className="vs-box-title">V3-manifest</div>
    <div className="vs-chips">
      <span className="vs-chip" data-tone={status === 'ok' ? 'ok' : 'warn'}>{status === 'ok' ? 'sha256 stämmer' : status === 'sha-mismatch' ? 'sha256 skiljer sig' : 'filen är inte importerad'}</span>
      {size !== null && <span className="vs-chip" data-tone={size ? 'ok' : 'warn'}>{size ? 'mått stämmer' : 'mått skiljer sig'}</span>}
      {entry?.measuredBy === 'client' && <span className="vs-chip">klientmätt, inte mätt med ffprobe</span>}
      <span className="vs-chip" data-tone={placement.ok ? 'ok' : 'warn'}>{placement.text}</span>
    </div>
  </div>;
}

function SaveBar({ kind, state, onSave, onRevert, file }: { kind: Kind; state: SaveState; onSave: Props['onSave']; onRevert: Props['onRevert']; file: string }) {
  return <div className="vs-savebar">
    <button type="button" className="vs-btn vs-btn-primary vs-btn-wide" disabled={!state.dirty || state.saving} onClick={() => onSave(kind)}>{state.saving ? 'Sparar…' : 'Spara koordinater'}</button>
    {state.dirty && !state.saving && <button type="button" className="vs-btn" onClick={() => onRevert(kind)}>Ångra ändringar</button>}
    <span className="vs-mono vs-faint vs-path">{file}</span>
    {state.message && <p className="vs-note" role="status" data-error={state.error || undefined}>{state.message}</p>}
  </div>;
}

function PointFields({ label, point, onChange }: { label: string; point: TablePoint; onChange: (p: TablePoint) => void }) {
  return <fieldset className="vs-fieldset vs-grid2"><legend>{label}</legend>
    <NumberField label="X" value={point.x} min={0} max={1} onChange={x => onChange({ ...point, x })} />
    <NumberField label="Y" value={point.y} min={0} max={1} onChange={y => onChange({ ...point, y })} />
  </fieldset>;
}

export function Inspector(props: Props) {
  const { selection, background, table, chair, dealer } = props;
  return <aside className="vs-inspector" aria-label="Inspektör">
    {selection === 'background' && (background ? <BackgroundInspector {...props} background={background} /> : <Empty selection={selection} text="Ingen bakgrund vald." />)}
    {selection === 'table' && (table ? <TableInspector {...props} table={table} /> : <Empty selection={selection} text="Inget bord valt." />)}
    {selection === 'chair' && (chair ? <ChairInspector {...props} chair={chair} /> : <Empty selection={selection} text="Ingen stol vald." />)}
    {selection === 'dealer' && (dealer ? <DealerInspector {...props} dealer={dealer} /> : <Empty selection={selection} text="Ingen dealer vald." />)}
    {props.web && props.onUploaded && <MissingMedia doc={{ background, table, chair, dealer }[selection] ?? null} index={props.index} onUploaded={props.onUploaded} />}
    {props.index === null && (props.web
      ? <p className="vs-note" data-error="">Medieindexet saknas i lagret. Media läggs upp från datorn med scripts/push-media.mjs; enstaka filer kan laddas upp ovan.</p>
      : <p className="vs-note" data-error="">workspace/media/index.json saknas. Kör npm run media:import.</p>)}
  </aside>;
}
const tenths = (value: number) => decimal(Math.round(value * 10) / 10, Math.round(value * 10) % 10 ? 1 : 0);
const percent = (share: number) => tenths(share * 100);
const Empty = ({ selection, text }: { selection: Selection; text: string }) => <><Head selection={selection} title="–" meta="" /><p className="vs-empty">{text}</p></>;

function BackgroundInspector({ background, index, interactive, onInteract, onNeon, selection }: Props & { background: BackgroundDoc }) {
  const a = background.anchors ?? {}, names = Object.keys(a), three = background.renderer === 'three';
  return <>
    <Head selection={selection} title={background.label ?? background.id} meta={`${background.id} · ${three ? `3D · ${background.model}` : `${background.frame.width}×${background.frame.height}`}`} />
    <div className="vs-section">
      <div className="vs-section-title">Klickbart</div>
      <div className="vs-actions">
        {(a.lampHit || three) && <button type="button" className="vs-btn" aria-pressed={interactive.lampOn} onClick={() => onInteract('lamp')}>{interactive.lampOn ? 'Släck lampan' : 'Tänd lampan'}</button>}
        {(a.musicHit || three) && <button type="button" className="vs-btn" aria-pressed={interactive.musicOn} onClick={() => onInteract('music')}>{interactive.musicOn ? 'Släck skivspelaren' : 'Tänd skivspelaren'}</button>}
        {(a.projector || three) && <button type="button" className="vs-btn" aria-pressed={interactive.projectorOn} onClick={() => onInteract('projector')}>{interactive.projectorOn ? 'Projektor av' : 'Projektor på'}</button>}
        {(a.chair || three) && <button type="button" className="vs-btn" onClick={() => onInteract('chair')}>{three ? 'Snurra stolen' : 'Gunga stolen'}</button>}
        {three && <button type="button" className="vs-btn" aria-pressed={interactive.curtainsOpen} onClick={() => onInteract('curtains')}>{interactive.curtainsOpen ? 'Dra för gardinerna' : 'Öppna gardinerna'}</button>}
        <button type="button" className="vs-btn" onClick={onNeon}>Neon: {['av', 'violett', 'bärnsten'][interactive.neon]}</button>
      </div>
    </div>
    <div className="vs-section">
      <div className="vs-section-title">Ankare <span className="vs-muted">{names.length}</span></div>
      <p className="vs-note">{names.length ? names.join(', ') : 'Inga ankare: inga klickytor eller effekter.'} Pixlar i bildramen; Visa mått ritar dem.</p>
      <p className="vs-note">{background.events?.length ?? 0} av 25 händelser.</p>
    </div>
    {background.pan && <div className="vs-section">
      <div className="vs-section-title">Panorering <span className="vs-muted">{background.pan.enabled ? 'på' : 'av'}</span></div>
      <p className="vs-note">Räckvidd {percent(background.pan.rangeDesktop)} % på dator och {percent(background.pan.rangeMobile)} % i mobil · återcentrering {background.pan.recenterMs ? `efter ${tenths(background.pan.recenterMs / 1000)} s` : 'av'} · zoom {decimal(background.pan.zoom, 2)}.
        {background.pan.enabled && ' Dra i bakgrunden för att prova; export och fast tid visar mitten.'}</p>
    </div>}
    {background.media && <Manifest media={background.media} index={index} placement={{ ok: names.length > 0, text: names.length ? 'ankare validerade' : 'inga ankare' }} />}
  </>;
}

function TableInspector({ table, layout, geometry, onTable, save, onSave, onRevert, index, seat, onSeat, selection, calibration }: Props & { table: TableDoc }) {
  const l = table.layouts[layout];
  const setLayout = (patch: Partial<typeof l>) => onTable({ ...table, layouts: { ...table.layouts, [layout]: { ...l, ...patch } } });
  const setAnchors = (patch: Partial<typeof l.anchors>) => setLayout({ anchors: { ...l.anchors, ...patch } });
  const setSeat = (i: number, key: 'card' | 'bet', point: TablePoint) => setAnchors({ seats: l.anchors.seats.map((s, j) => j === i ? { ...s, [key]: point } : s) });
  const chosen = seat !== null && seat < l.anchors.seats.length ? seat : null;
  const calibrated = table.filmTemplate ? { ok: true, text: 'bordsmall: platser ur filmplanet' } : { ok: false, text: 'placering ej verifierad' };
  return <>
    <Head selection={selection} title={table.label ?? table.id} meta={`${table.id} · ${table.media.width}×${table.media.height} · alfa`} />
    <fieldset className="vs-fieldset">
      <legend>Placering · {VIEW[layout]}</legend>
      <div className="vs-grid3">
        <NumberField label="Bredd" value={l.placement.width} min={.1} max={4} onChange={width => setLayout({ placement: { ...l.placement, width } })} />
        <NumberField label="X" value={l.placement.x} min={-2} max={2} onChange={x => setLayout({ placement: { ...l.placement, x } })} />
        <NumberField label="Y" value={l.placement.y} min={-2} max={2} onChange={y => setLayout({ placement: { ...l.placement, y } })} />
      </div>
      <div className="vs-grid2">
        <NumberField label="Kontaktrad" value={table.contactFraction} min={.001} max={.999} step={.0005} onChange={contactFraction => onTable({ ...table, contactFraction })} />
        <NumberField label="Kortbredd" value={l.anchors.cardWidth} min={.02} max={.15} step={.0005} onChange={cardWidth => setAnchors({ cardWidth })} />
      </div>
      {geometry.table && <p className="vs-note vs-mono">bord {geometry.table.rect.map(n => Math.round(n)).join(', ')} px · kontaktrad {Math.round(geometry.table.contactY)} px</p>}
    </fieldset>
    <div className="vs-section">
      <div className="vs-section-head"><span className="vs-section-title">Var korten landar</span><span className="vs-muted">{l.anchors.seats.length} platser</span></div>
      <div className="vs-seats" role="list">
        <div className="vs-seat-head" aria-hidden="true"><span /><span>Kort</span><span>Insats</span></div>
        {l.anchors.seats.map((s, i) => <button key={i} type="button" role="listitem" className="vs-seat" aria-pressed={chosen === i} aria-label={`Plats ${i + 1}, kort ${decimal(s.card.x)} och ${decimal(s.card.y)}, insats ${decimal(s.bet.x)} och ${decimal(s.bet.y)}`} onClick={() => onSeat(chosen === i ? null : i)}>
          <span className="vs-seat-n">Plats {i + 1}</span><span className="vs-mono">{decimal(s.card.x)} · {decimal(s.card.y)}</span><span className="vs-mono vs-muted">{decimal(s.bet.x)} · {decimal(s.bet.y)}</span>
        </button>)}
      </div>
      {chosen !== null && <div className="vs-grid2 vs-seat-edit">
        <PointFields label={`Plats ${chosen + 1} · kort`} point={l.anchors.seats[chosen].card} onChange={p => setSeat(chosen, 'card', p)} />
        <PointFields label={`Plats ${chosen + 1} · insats`} point={l.anchors.seats[chosen].bet} onChange={p => setSeat(chosen, 'bet', p)} />
      </div>}
      <PointFields label="Dealerns kort" point={l.anchors.dealer} onChange={dealer => setAnchors({ dealer })} />
      <p className="vs-note">Dra i scenen eller skriv värden. Andel av hela bordsgrafiken (0–1). Vald plats blir givfacket när du genererar ett dealerklipp.</p>
      {calibration?.deviation.max != null && <p className="vs-note">Dealerns kortpositioner avviker upp till {px(calibration.deviation.max)} från platserna ({calibration.deviation.worst?.label}). Se Dealer · Kalibrering.</p>}
    </div>
    <Manifest media={table.media} index={index} placement={calibrated} />
    <SaveBar kind="table" state={save.table} onSave={onSave} onRevert={onRevert} file={`coordinates/tables/${table.id}.json`} />
  </>;
}

function ChairInspector({ chair, layout, onChair, save, onSave, onRevert, index, selection }: Props & { chair: ChairDoc }) {
  const l = chair.layouts[layout], set = (patch: Partial<typeof l>) => onChair({ ...chair, layouts: { ...chair.layouts, [layout]: { ...l, ...patch } } });
  return <>
    <Head selection={selection} title={chair.label ?? chair.id} meta={`${chair.id} · ${chair.media.width}×${chair.media.height} · alfa`} />
    <fieldset className="vs-fieldset">
      <legend>Placering · {VIEW[layout]}</legend>
      <div className="vs-grid3">
        <NumberField label="Bredd" value={l.width} min={.01} max={4} onChange={width => set({ width })} />
        <NumberField label="X" value={l.x} min={-1} max={2} onChange={x => set({ x })} />
        <NumberField label="Y" value={l.y} min={-1} max={2} onChange={y => set({ y })} />
      </div>
      <p className="vs-note">X och Y är stolens mittpunkt nedtill, som andel av scenen. Stolen ligger bakom dealern.</p>
    </fieldset>
    <Manifest media={chair.media} index={index} placement={{ ok: Boolean(chair.transform), text: chair.transform ? 'transform kalibrerad' : 'transform saknas' }} />
    <SaveBar kind="chair" state={save.chair} onSave={onSave} onRevert={onRevert} file={`coordinates/chairs/${chair.id}.json`} />
  </>;
}

function Calibration({ calibration, layout, table }: { calibration: CalibrationView; layout: Layout; table: TableDoc | null }) {
  const { deviation, active } = calibration;
  return <div className="vs-section" aria-labelledby="vs-calibration-title">
    <div className="vs-section-head"><span className="vs-section-title" id="vs-calibration-title">Kalibrering mot bordet</span><span className="vs-muted">{table?.id ?? 'inget bord'} · {VIEW[layout]}</span></div>
    {deviation.rows.length ? <>
      <table className="vs-table vs-deviation">
        <caption className="vs-sr">Avvikelse mellan dealerns kortposition och bordets kortplats, i scenpixlar</caption>
        <thead><tr><th scope="col">Plats</th><th scope="col">Position</th><th scope="col">dx</th><th scope="col">dy</th><th scope="col">Avvikelse</th></tr></thead>
        <tbody>{deviation.rows.map(row => <tr key={row.name} data-worst={deviation.worst?.name === row.name || undefined}>
          <th scope="row">{row.label}</th><td className="vs-mono">{row.name}</td><td className="vs-mono">{signed(row.dx)}</td><td className="vs-mono">{signed(row.dy)}</td><td className="vs-mono">{px(row.distance)}</td>
        </tr>)}</tbody>
      </table>
      <p className="vs-note vs-mono">RMS {px(deviation.rms!)} · störst {px(deviation.max!)} ({deviation.worst?.label})</p>
    </> : <p className="vs-empty">{table ? 'Dealerfilen har inga positions för bordets platser.' : 'Välj ett bord för att se avvikelsen.'}</p>}
    {active && <p className="vs-note" role="status"><span className="vs-chip" data-tone="ok">Passning används</span> scale {decimal(active.scale, 4)} · x {decimal(active.x, 4)} · y {decimal(active.y, 4)}</p>}
    <div className="vs-actions">
      <button type="button" className="vs-btn vs-btn-outline" disabled={!calibration.canFit || calibration.busy} onClick={calibration.onFit}>{calibration.busy ? 'Passar…' : 'Passa dealern till bordet'}</button>
      {active && <button type="button" className="vs-btn" disabled={calibration.busy} onClick={calibration.onClear}>Ta bort passningen</button>}
    </div>
    {calibration.reason && <p className="vs-note">{calibration.reason}</p>}
    {!calibration.reason && <p className="vs-note">Minsta kvadrat för skala och förskjutning. Sparas som dealerFit ({VIEW[layout]}) i {calibration.sceneFile}, som Admins dealer {'{scale, x, y}'}; scenen och exporten använder den.</p>}
    {calibration.message && <p className="vs-note" role="status" data-error={calibration.error || undefined}>{calibration.message}</p>}
  </div>;
}

/** Fack med varianter (klippkartans role): standardklippet som sekvensen väljer och varianterna, med chip. */
function SlotRoles({ dealer }: { dealer: DealerDoc }) {
  const slots = new Map<string, DealerClip[]>();
  for (const clip of dealer.clips) slots.set(clip.slot, [...slots.get(clip.slot) ?? [], clip]);
  const rows = [...slots].filter(([, clips]) => clips.some(clip => clipRole(clip) === 'variant'));
  if (!rows.length) return null;
  const name = (path: string) => path.split('/').at(-1) ?? path;
  return <div className="vs-section" aria-labelledby="vs-roles-title">
    <div className="vs-section-head"><span className="vs-section-title" id="vs-roles-title">Fackvarianter</span><span className="vs-muted">{rows.length} fack</span></div>
    {rows.map(([slot, clips]) => <div key={slot}>
      <p className="vs-note"><strong>{slotLabel(slot)}</strong> <span className="vs-mono">{slot}</span></p>
      <ul className="vs-role-list">{clips.map(clip => { const role = clipRole(clip); return <li key={clip.path}>
        <span className="vs-chip" data-tone={role === 'variant' ? 'variant' : 'ok'}>{role}</span> <span className="vs-mono">{name(clip.path)}</span>
      </li>; })}</ul>
    </div>)}
    <p className="vs-note">Sekvensen väljer standardklippet. Ett steg med variant (index eller sökväg) eller behaviour: true väljer en variant, och scenens idle.variants blandar in varianterna i holdMs-vilan.</p>
  </div>;
}

function DealerInspector({ dealer, onDealer, save, onSave, onRevert, geometry, index, selection, calibration, layout, table }: Props & { dealer: DealerDoc }) {
  const positions = Object.entries(dealer.positions ?? {});
  const set = (name: string, key: 'cx' | 'cy') => (value: number) => onDealer({ ...dealer, positions: { ...dealer.positions, [name]: { ...dealer.positions![name], [key]: value } } });
  const p = geometry.dealer;
  return <>
    <Head selection={selection} title={dealer.label ?? dealer.id} meta={`${dealer.id} · ${dealer.plane.width}×${dealer.plane.height} · ${dealer.plane.fps} fps`} />
    <div className="vs-section">
      <p className="vs-note vs-mono">huvud {dealer.body.crownY} · händer {dealer.body.handY} · midja {dealer.body.waistY} · beskärning {dealer.body.cropHeight}</p>
      {p && <p className="vs-note vs-mono">skala {decimal(p.s, 4)} ({RULE[p.rule]}) · x {Math.round(p.x)} · y {Math.round(p.y)} px</p>}
      <p className="vs-note">{dealer.clips.length} klipp, {dealer.clips.filter(clip => clip.sourceFit).length} med klippassning, {dealer.clips.filter(clip => clipRole(clip) === 'variant').length} fackvarianter.</p>
    </div>
    <SlotRoles dealer={dealer} />
    {calibration && <Calibration calibration={calibration} layout={layout} table={table} />}
    <div className="vs-section">
      <div className="vs-section-head"><span className="vs-section-title">Kortpositioner i dealerplanet</span><span className="vs-muted">{positions.length}</span></div>
      {positions.length ? <table className="vs-table">
        <thead><tr><th scope="col">Position</th><th scope="col">cx</th><th scope="col">cy</th></tr></thead>
        <tbody>{positions.map(([name, pos]) => <tr key={name}><th scope="row">{name}</th>
          <td><NumberField label={`${name} cx`} value={pos.cx} step={1} digits={2} compact onChange={set(name, 'cx')} /></td>
          <td><NumberField label={`${name} cy`} value={pos.cy} step={1} digits={2} compact onChange={set(name, 'cy')} /></td></tr>)}</tbody>
      </table> : <p className="vs-empty">Dealerfilen har inga positions.</p>}
      <p className="vs-note">Källpixlar i {dealer.plane.width}×{dealer.plane.height}. Dra de rosa punkterna i scenen eller skriv värden.</p>
    </div>
    {dealer.reference && <Manifest media={dealer.reference} index={index} placement={{ ok: false, text: 'positioner ej verifierade' }} />}
    <SaveBar kind="dealer" state={save.dealer} onSave={onSave} onRevert={onRevert} file={`coordinates/dealers/${dealer.id}.json`} />
  </>;
}
