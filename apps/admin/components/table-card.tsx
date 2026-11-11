'use client';

// Spelbordskortet: bakgrund, bord, nivå och språk för ett spelbord, med en knapp som sparar och publicerar. Samma fält i
// Admin (bolagets sida, components/admin/table-card-controls.tsx) och i Partnerportalen (spelbordet,
// components/partner/views/rooms.jsx). Vad som går att välja och varför något inte går kommer från lib/rooms/table-card.mjs,
// läget och publiceringen från table-card-flow.mjs.
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { appearanceBranding } from './partner-appearance-state.mjs';
import { PartnerAppearancePreview } from './partner-appearance-preview';
import { choiceInitials, loadPreviewMedia, previewChoiceMedia } from './partner-preview-media.mjs';
import { createTableCardFlow, type TableCardFlow, type TableCardFreshRoom } from './table-card-flow.mjs';
import { LOOK_REMOVED, TABLE_CARD_FIELDS, TABLE_CARD_REASONS, tableCardScope, tableCardWords, type TableCardField, type TableCardKey, type TableCardModel, type TableCardPicks, type TableCardRoom } from '../lib/rooms/table-card.mjs';
import type { PartnerAppearanceInitial } from './partner-appearance-state.mjs';
import type { PublicOperatorPreview } from '../../../packages/presentation/contracts/operator-preview-contract.mjs';
import { Badge, Btn, Note } from './portal/ui';
import './table-card.css';

const LAYERS: readonly TableCardKey[] = ['background', 'table', 'dealer'];
const OTHER: Partial<Record<TableCardKey, string>> = { background: 'en annan bakgrund', table: 'ett annat bord' };
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function useTableCardFlow(make: () => TableCardFlow) {
  const [flow] = useState(make);
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useEffect(() => { void flow.load(); return () => flow.close(); }, [flow]);
  return { flow, state, view: flow.view() };
}

function Thumb({ kind, label, media }: { kind: TableCardKey; label: string; media: { src: string; contentType: string } | null }) {
  return <span className="tcard-thumb" data-kind={kind} aria-hidden="true">
    {media ? media.contentType.startsWith('video/') ? <video src={media.src + '#t=0.5'} muted playsInline preload="metadata" tabIndex={-1} /> : <img src={media.src} alt="" loading="lazy" />
      : <span className="tcard-plate">{choiceInitials(label)}</span>}
  </span>;
}

/** Ett fält som inte kan ändras: det som gäller och varför, på en rad. */
function FixedField({ field, said }: { field: TableCardField; said: string }) {
  return <div className="tcard-field tcard-fixed" data-field={field.key}>
    <span className="tcard-label">{field.label}</span>
    <span className="tcard-value">{field.valueLabel ?? 'Inget valt'}</span>
    {field.reason && field.reason !== said ? <span className="tcard-why">{field.reason}</span> : null}
  </div>;
}

/**
 * Ett sparat val som scenen inte längre erbjuder. Det stoppar varje publicering av materialvalen tills det är borta, så
 * texten säger vad som ska göras: välja något annat, eller ta bort det så att spelbordet följer Bolagets standard.
 */
function Lost({ field, flow, picks, busy }: { field: TableCardField; flow: TableCardFlow; picks: TableCardPicks; busy: boolean }) {
  if (!field.lost) return null;
  const released = picks[field.key] === null, own = !field.lost.inherited && field.editable;
  const todo = field.lost.inherited ? ' Valet kommer från Bolagets standard och byts där.'
    : own ? ` Välj ${OTHER[field.key] ?? 'något annat'} eller ta bort det gamla valet, och publicera.` : '';
  return <div className="tcard-lost" role="note" data-lost={field.key}>
    <p>Valet {field.lost.label} gäller inte här: {field.lost.reason} Spelarna ser {field.valueLabel ?? 'scenens förval'}.{todo}</p>
    {own ? released ? <span className="small">Tas bort när du publicerar.</span>
      : <Btn tone="ghost" small disabled={busy} onClick={() => flow.release(field.key)}>Ta bort det gamla valet</Btn> : null}
  </div>;
}

/** Ett val av nivå och språk som sparats men aldrig publicerats (före kortet, eller när det inte kunde läggas tillbaka). */
function PendingSettings({ model, flow, busy, said }: { model: TableCardModel; flow: TableCardFlow; busy: boolean; said: string }) {
  const pending = model.settingsPending;
  if (!pending) return null;
  return <div className="tcard-lost" role="note" data-pending="settings">
    <p>Sparat men inte publicerat: {pending.label}.{pending.reason && pending.reason !== said ? ` ${pending.reason}` : ''}</p>
    {pending.editable ? <Btn tone="ghost" small disabled={busy} onClick={() => void flow.dropSettingsDraft()}>Ta bort</Btn> : null}
  </div>;
}

/** Spelbordets egen panel och egna marker: de gäller i stället för Bolagets standard och kan tas bort här. */
function OwnLook({ model, flow, picks, busy, said }: { model: TableCardModel; flow: TableCardFlow; picks: TableCardPicks; busy: boolean; said: string }) {
  const look = model.look;
  if (!look) return null;
  const removing = picks.look === LOOK_REMOVED;
  return <div className="tcard-field tcard-fixed" data-field="look">
    <span className="tcard-label">Panel och marker</span>
    <span className="tcard-value">{removing ? 'Bolagets standard' : capital(look.label)}</span>
    <span className="tcard-why">{removing ? 'Spelbordets egna val tas bort när du publicerar.' : 'Spelbordets egna val. De gäller i stället för Bolagets standard.'}
      {look.reason && look.reason !== said ? ` ${look.reason}` : ''}</span>
    {look.editable ? <div className="tcard-why"><Btn tone="ghost" small disabled={busy} onClick={() => flow.removeLook(!removing)}>{removing ? 'Behåll dem' : 'Ta bort dem'}</Btn></div> : null}
  </div>;
}

function TileField({ field, picked, roomId, disabled, onPick, payload, dealerPayloads, lost }: { field: TableCardField; picked: string | null; roomId: string; disabled: boolean;
  onPick: (id: string) => void; payload: PublicOperatorPreview | null; dealerPayloads: Record<string, PublicOperatorPreview | null>; lost: ReactNode }) {
  const name = `${useId()}-${roomId}-${field.key}`, current = picked ?? field.value;
  const kind = field.key as 'background' | 'table' | 'dealer';
  return <fieldset className="tcard-field" data-field={field.key} disabled={disabled}>
    <legend className="tcard-label">{field.label}</legend>
    {lost}
    <div className="tcard-tiles" data-kind={field.key}>
      {field.options.map(option => {
        const media = previewChoiceMedia(kind === 'dealer' ? dealerPayloads[option.id] ?? null : payload, kind, option.id);
        const why = option.reason || (option.small ? 'Liten bild' : '');
        return <label key={option.id} className="tcard-tile" data-on={option.id === current ? 'true' : undefined} data-off={option.available ? undefined : 'true'}>
          <input type="radio" name={name} value={option.id} checked={option.id === current} disabled={!option.available}
            aria-describedby={why ? `${name}-${option.id}` : undefined} onChange={() => onPick(option.id)} />
          <Thumb kind={field.key} label={option.label} media={media} />
          <span className="tcard-tile-name">{option.label}</span>
          {why ? <span id={`${name}-${option.id}`} className="tcard-why">{why}</span> : null}
        </label>;
      })}
    </div>
  </fieldset>;
}

function ChipField({ field, picked, roomId, disabled, onPick }: { field: TableCardField; picked: string | null; roomId: string; disabled: boolean; onPick: (id: string) => void }) {
  const name = `${useId()}-${roomId}-${field.key}`, current = picked ?? field.value;
  const off = field.options.filter(option => !option.available);
  return <fieldset className="tcard-field" data-field={field.key} disabled={disabled}>
    <legend className="tcard-label">{field.label}</legend>
    <div className="tcard-chips">
      {field.options.map(option => <label key={option.id} className="tcard-chip" data-on={option.id === current ? 'true' : undefined} data-off={option.available ? undefined : 'true'}>
        <input type="radio" name={name} value={option.id} checked={option.id === current} disabled={!option.available} onChange={() => onPick(option.id)} />
        <span>{option.label}</span>{option.note ? <small>{option.note}</small> : null}
      </label>)}
    </div>
    {!current ? <span className="tcard-why">Inget valt än.</span> : null}
    {off.map(option => <span key={option.id} className="tcard-why">{option.label}: {option.reason}</span>)}
  </fieldset>;
}

/** Kortets fält i ordning. Ett fält som inte kan ändras är en lugn rad med orsaken. */
export function TableCardFields({ flow, payload = null, dealerPayloads = {} }: { flow: TableCardFlow; payload?: PublicOperatorPreview | null; dealerPayloads?: Record<string, PublicOperatorPreview | null> }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const model = state.model;
  if (!model) return null;
  // Ett stängt spelbord säger det en gång, inte vid varje fält.
  const shut = model.open ? '' : TABLE_CARD_REASONS[model.state === 'preview' ? 'closed' : 'paused'];
  return <div className="tcard-fields">
    {shut ? <p className="tcard-why" role="note">{shut}</p> : null}
    {TABLE_CARD_FIELDS.map(key => {
      const field = model.fields[key];
      if (!field) return null;
      const lost = <Lost field={field} flow={flow} picks={state.picks} busy={state.saving} />;
      if (!field.editable) return <div key={key}><FixedField field={field} said={shut} />{lost}</div>;
      const props = { field, picked: state.picks[key] ?? null, roomId: model.roomId, disabled: state.saving, onPick: (id: string) => flow.pick(key, id) };
      return LAYERS.includes(key) ? <TileField key={key} {...props} payload={payload} dealerPayloads={dealerPayloads} lost={lost} /> : <ChipField key={key} {...props} />;
    })}
    <PendingSettings model={model} flow={flow} busy={state.saving} said={shut} />
    <OwnLook model={model} flow={flow} picks={state.picks} busy={state.saving} said={shut} />
  </div>;
}

/** Raden längst ned: vad som ändrats (eller varför inget går), Ångra och knappen. */
export function TableCardFoot({ flow, label, sticky = false, extra = null }: { flow: TableCardFlow; label: string; sticky?: boolean; extra?: ReactNode }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const view = flow.view();
  // Ett sparat men inte publicerat val står ovanför; då är inte allt publicerat.
  const text = view.text || state.notice || (state.model && !state.model.stop && !state.model.settingsPending ? 'Allt är publicerat.' : '');
  return <div className="tcard-foot" data-sticky={sticky ? 'true' : undefined}>
    <span className="tcard-status small" role="status" aria-live="polite">{text}</span>
    <div className="tcard-actions">
      {extra}
      {view.dirty && !state.saving ? <Btn tone="ghost" small={!sticky} onClick={() => flow.undo()}>Ångra</Btn> : null}
      <Btn tone={view.canSave ? 'primary' : 'default'} small={!sticky} disabled={!view.canSave} data-action="table-card-save" onClick={() => void flow.save()}>{state.saving ? 'Publicerar…' : label}</Btn>
    </div>
    {state.error ? <Note tone="danger" role="alert" className="tcard-error">{state.error} {!state.saving ? <Btn tone="ghost" small onClick={() => void flow.reload()}>Läs in igen</Btn> : null}</Note> : null}
  </div>;
}

/** Värdena som gäller nu (bakgrund, bord och för blackjack nivå och språk), för kortets översikt i Admin. */
export function TableCardSummary({ flow }: { flow: TableCardFlow }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  if (state.status === 'loading') return <p className="small muted" role="status">Läser spelbordet…</p>;
  if (!state.model) return null;
  if (state.model.stop) return <p className="small muted">{state.model.stop}</p>;
  const rows = (['background', 'table', 'limitPreset', 'language'] as const).map(key => state.model?.fields[key]).filter((field): field is TableCardField => Boolean(field));
  return <dl className="tcard-summary">{rows.map(field => <div key={field.key}><dt>{field.label.replace(' från början', '')}</dt><dd>{field.valueLabel ?? 'Inget valt'}{field.lost ? ' *' : ''}</dd></div>)}
    {state.model.look ? <div><dt>Panel och marker</dt><dd>Egna</dd></div> : null}</dl>;
}

/**
 * Admins kort: värdena som gäller och Ändra, som öppnar fälten med Spara och publicera. Bilderna läses först när
 * fälten öppnas. onPublished säger till kortet att läsa om det som hör till hela spelbordet.
 */
export function AdminTableCard({ operatorId, operatorSlug, room, onPublished }: { operatorId: string; operatorSlug: string; room: TableCardRoom; onPublished?: () => void }) {
  const { flow, state, view } = useTableCardFlow(() => createTableCardFlow({ admin: true, operatorId, operatorSlug, room, onPublished: () => onPublished?.() }));
  const [open, setOpen] = useState(false);
  const [payload, setPayload] = useState<PublicOperatorPreview | null>(null);
  const dealerId = state.model?.dealer?.id ?? null, revision = state.model?.packageRevision ?? null;
  useEffect(() => {
    if (!open || !dealerId || !Number.isSafeInteger(revision)) return undefined;
    let live = true;
    void loadPreviewMedia({ operatorSlug, roomId: room.id, dealerId, packageRevision: revision }).then((value: PublicOperatorPreview | null) => { if (live) setPayload(value); });
    return () => { live = false; };
  }, [open, operatorSlug, room.id, dealerId, revision]);
  const model = state.model;
  // Fält som kan ändras, och det som behöver göras på kortet: ett gammalt val, ett opublicerat val, egen panel och marker.
  const editable = Boolean(model && !model.stop && (Object.values(model.fields).some(field => field?.editable || field?.lost)
    || model.look || model.settingsPending));
  const words = tableCardWords(model);
  return <section className="tcard" data-surface="admin" aria-label={`${capital(words)} för ${room.name ?? ''}`.trim()}>
    <TableCardSummary flow={flow} />
    {state.status === 'error' && !state.model ? <Note tone="danger" role="alert">{state.error} <Btn tone="ghost" small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
    {editable ? <details className="tcard-edit" open={open || view.dirty} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Ändra {words}</summary>
      <TableCardFields flow={flow} payload={payload} />
    </details> : null}
    {open || view.dirty || state.error || state.notice ? <TableCardFoot flow={flow} label="Spara och publicera" /> : null}
  </section>;
}

/** Bolagets materialval med kortets val på spelbordet: det förhandsvisningen ritar. */
function previewBranding(state: PartnerAppearanceInitial, roomId: string, picks: TableCardPicks) {
  const live = appearanceBranding(state.branding);
  const keys = LAYERS.filter(key => Object.hasOwn(picks, key));
  if (!keys.length) return live;
  // Ett val som tas bort (null) lämnar spelbordet åt Bolagets standard.
  const own: Record<string, string> = { ...(live.roomOverrides?.[roomId] ?? {}) };
  for (const key of keys) { const value = picks[key]; if (typeof value === 'string') own[key] = value; else delete own[key]; }
  return appearanceBranding({ ...live, roomOverrides: { ...(live.roomOverrides ?? {}), [roomId]: own } });
}

/**
 * Partnerportalens spelbord (skiss 6): namn och läge med Pausa eller Öppna, förhandsvisningen med dealern och vad
 * bolaget styr, fälten och raden längst ned med Publicera.
 */
export function PartnerTableCard({ operatorId, operatorSlug, apiBase, room, language = 'sv', onPublished, onDirtyChange, helpHref, crumbs = null }: {
  operatorId: string; operatorSlug: string; apiBase: string; room: TableCardRoom; language?: string; helpHref: string; crumbs?: ReactNode;
  onPublished?: (receipt: PartnerAppearanceInitial | null, room: TableCardFreshRoom | null) => void; onDirtyChange?: (dirty: boolean) => void }) {
  const { flow, state, view } = useTableCardFlow(() => createTableCardFlow({ operatorId, operatorSlug, apiBase, room, onPublished: (receipt, fresh) => onPublished?.(receipt, fresh) }));
  const [payload, setPayload] = useState<PublicOperatorPreview | null>(null);
  useEffect(() => { onDirtyChange?.(view.dirty); }, [view.dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  const model = state.model, server = state.data?.state ?? null;
  const branding = useMemo(() => server ? previewBranding(server, room.id, state.picks) : {}, [server, room.id, state.picks]);
  const scope = model ? tableCardScope(model) : null;
  const open = model?.open ?? room.state === 'live';
  const name = model?.name || room.name || '';
  const pause = model?.pause?.can ? <Btn small onClick={() => void flow.setOpen(!open)} disabled={state.saving}>{open ? 'Pausa spelbordet' : 'Öppna spelbordet'}</Btn> : null;
  return <section className="tcard tcard-panel" data-surface="partner" aria-label={name}>
    <header className="tcard-head">
      <div className="tcard-head-text">
        {crumbs}
        <span className="tcard-eyebrow">Spelbord</span>
        <h2 className="tcard-title" tabIndex={-1}><span>{name}</span><Badge tone={open ? 'ok' : 'warn'} dot>{open ? 'Öppet' : 'Pausat'}</Badge></h2>
      </div>
      <div className="tcard-head-actions">{pause}</div>
    </header>
    {state.status === 'loading' ? <p className="small muted" role="status">Läser spelbordet…</p> : null}
    {state.status === 'error' && !model ? <Note tone="danger" role="alert">{state.error} <Btn tone="ghost" small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
    {model?.stop ? <Note tone="warn">{model.stop}</Note> : null}
    {model && server ? <div className="tcard-body">
      <div className="tcard-side">
        {/* Förhandsvisningen läser det publicerade spelbordet; ett pausat visas inte i den (den skulle välja ett annat). */}
        {model.open ? <div className="tcard-preview"><PartnerAppearancePreview server={server} branding={branding} scope={room.id} operatorSlug={operatorSlug} language={language}
          compact initiallyEnabled active onMedia={setPayload} onStale={() => void flow.reload()} /></div>
          : <div className="tcard-paused">{model.state === 'preview' ? 'Spelbordet är inte öppnat än.' : 'Spelbordet är pausat och syns inte i lobbyn.'} Förhandsvisningen visas när det är öppet.</div>}
        <p className="small muted">Så ser bordet ut när spelaren kommer in. Spelaren kan byta bakgrund och bord i spelet.</p>
        {!model.fields.dealer ? <div className="tcard-box tcard-dealer">
          <div><b>Dealer: {model.dealer?.name || 'ingen'}</b><span className="small muted">Scoutgaming bestämmer vilka dealers ni har.</span></div>
          <Btn small href={`${helpHref}?begar=dealer`}>Be om en dealer</Btn>
        </div> : null}
        {scope ? <div className="tcard-box tcard-scope">
          <span className="tcard-eyebrow">Det här styr ni</span><p>{scope.own}</p>
          <span className="tcard-eyebrow">Det här sköter Scoutgaming</span><p>{scope.scoutgaming}</p>
        </div> : null}
      </div>
      <div className="tcard-main"><TableCardFields flow={flow} payload={payload} /></div>
    </div> : null}
    {model && !model.stop ? <TableCardFoot flow={flow} label="Publicera" sticky /> : null}
  </section>;
}
