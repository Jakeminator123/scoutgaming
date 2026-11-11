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
import { TABLE_CARD_FIELDS, TABLE_CARD_REASONS, tableCardScope, type TableCardField, type TableCardKey, type TableCardRoom } from '../lib/rooms/table-card.mjs';
import type { PartnerAppearanceInitial } from './partner-appearance-state.mjs';
import type { PublicOperatorPreview } from '../../../packages/presentation/contracts/operator-preview-contract.mjs';
import { Badge, Btn, Note } from './portal/ui';
import './table-card.css';

const LAYERS: readonly TableCardKey[] = ['background', 'table', 'dealer'];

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

function Lost({ field }: { field: TableCardField }) {
  return field.lost ? <p className="tcard-lost" role="note">Valet {field.lost.label} gäller inte här: {field.lost.reason} Spelarna ser {field.valueLabel ?? 'scenens förval'}.</p> : null;
}

function TileField({ field, picked, roomId, disabled, onPick, payload, dealerPayloads }: { field: TableCardField; picked: string | null; roomId: string; disabled: boolean;
  onPick: (id: string) => void; payload: PublicOperatorPreview | null; dealerPayloads: Record<string, PublicOperatorPreview | null> }) {
  const name = `${useId()}-${roomId}-${field.key}`, current = picked ?? field.value;
  const kind = field.key as 'background' | 'table' | 'dealer';
  return <fieldset className="tcard-field" data-field={field.key} disabled={disabled}>
    <legend className="tcard-label">{field.label}</legend>
    <Lost field={field} />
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
      if (!field.editable) return <div key={key}><FixedField field={field} said={shut} /><Lost field={field} /></div>;
      const props = { field, picked: state.picks[key] ?? null, roomId: model.roomId, disabled: state.saving, onPick: (id: string) => flow.pick(key, id) };
      return LAYERS.includes(key) ? <TileField key={key} {...props} payload={payload} dealerPayloads={dealerPayloads} /> : <ChipField key={key} {...props} />;
    })}
  </div>;
}

/** Raden längst ned: vad som ändrats (eller varför inget går), Ångra och knappen. */
export function TableCardFoot({ flow, label, sticky = false, extra = null }: { flow: TableCardFlow; label: string; sticky?: boolean; extra?: ReactNode }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const view = flow.view();
  const text = view.text || state.notice || (state.model && !state.model.stop ? 'Allt är publicerat.' : '');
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

/** De fyra värdena som gäller nu, för kortets översikt i Admin. */
export function TableCardSummary({ flow }: { flow: TableCardFlow }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  if (state.status === 'loading') return <p className="small muted" role="status">Läser spelbordet…</p>;
  if (!state.model) return null;
  if (state.model.stop) return <p className="small muted">{state.model.stop}</p>;
  const rows = (['background', 'table', 'limitPreset', 'language'] as const).map(key => state.model?.fields[key]).filter((field): field is TableCardField => Boolean(field));
  return <dl className="tcard-summary">{rows.map(field => <div key={field.key}><dt>{field.label.replace(' från början', '')}</dt><dd>{field.valueLabel ?? 'Inget valt'}{field.lost ? ' *' : ''}</dd></div>)}</dl>;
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
  const editable = Boolean(state.model && !state.model.stop && Object.values(state.model.fields).some(field => field?.editable));
  return <section className="tcard" data-surface="admin" aria-label={`Bakgrund, bord, nivå och språk för ${room.name ?? ''}`.trim()}>
    <TableCardSummary flow={flow} />
    {state.status === 'error' && !state.model ? <Note tone="danger" role="alert">{state.error} <Btn tone="ghost" small onClick={() => void flow.reload()}>Läs in igen</Btn></Note> : null}
    {editable ? <details className="tcard-edit" open={open || view.dirty} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Ändra bakgrund, bord, nivå och språk</summary>
      <TableCardFields flow={flow} payload={payload} />
    </details> : null}
    {open || view.dirty || state.error || state.notice ? <TableCardFoot flow={flow} label="Spara och publicera" /> : null}
  </section>;
}

/** Bolagets materialval med kortets val på spelbordet: det förhandsvisningen ritar. */
function previewBranding(state: PartnerAppearanceInitial, roomId: string, picks: Partial<Record<TableCardKey, string>>) {
  const live = appearanceBranding(state.branding);
  const own = Object.fromEntries(LAYERS.filter(key => picks[key]).map(key => [key, picks[key] as string]));
  return Object.keys(own).length ? appearanceBranding({ ...live, roomOverrides: { ...(live.roomOverrides ?? {}), [roomId]: { ...(live.roomOverrides?.[roomId] ?? {}), ...own } } }) : live;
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
