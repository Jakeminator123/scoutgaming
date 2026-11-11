'use client';

// Får använda: bolagets fyra listor med bockar (Dealers, Bakgrunder, Bord, Nivåer och Språk) och Spara och publicera.
// Korten är Admins listkort (admin-cards.tsx) med en riktig kryssruta; läget och sparningen ligger i company-allowed-flow.mjs.
import { useEffect, useId, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { Btn, Empty, Note } from '../portal/ui';
import { DealerThumb, MaterialThumb } from './admin-cards';
import { allowedView, createCompanyAllowed, type AllowedList, type AllowedSlice } from './company-allowed-flow.mjs';
import type { AllowedModel } from './company-allowed.mjs';
import { useLeaveGuard } from './leave-guard';
import './admin-companies.css';

function PickCard({ title, line, warn, checked, disabled, thumb, onChange }: { title: string; line: string | null; warn: boolean; checked: boolean; disabled: boolean; thumb: ReactNode; onChange: (on: boolean) => void }) {
  const id = useId();
  return <li><label className={`room-card pick-card${checked ? ' on' : ''}`}>
    {thumb}
    <input type="checkbox" className="pick-box" checked={checked} disabled={disabled} aria-label={title} aria-describedby={line ? id : undefined} onChange={event => onChange(event.target.checked)} />
    <span className="room-card-body"><span className="room-card-text">
      <span className="strong ellipsis" title={title}>{title}</span>
      {line ? <span id={id} className={warn ? 'small pick-warn' : 'small muted'}>{line}</span> : null}
    </span></span>
  </label></li>;
}

function PickList({ title, count, kind, empty, children }: { title: string; count: string; kind: string; empty: ReactNode; children: ReactNode[] }) {
  return <fieldset className="allowed-list">
    <legend><h2>{title}</h2><span className="count">{count}</span></legend>
    {children.length ? <ul className={`pick-grid ${kind}`} aria-label={title}>{children}</ul> : empty}
  </fieldset>;
}

function Chip({ label, note, checked, disabled, onChange }: { label: string; note?: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return <label className={`pick-chip${checked ? ' on' : ''}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    <span>{label}</span>{note ? <small>{note}</small> : null}
  </label>;
}

export function CompanyAllowedForm({ operatorId, model, slice }: { operatorId: string; model: AllowedModel; slice: AllowedSlice }) {
  const [flow] = useState(() => createCompanyAllowed({ operatorId, model, slice }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const view = allowedView(state, model);
  useLeaveGuard(view.dirty || state.saving);
  // Vad som händer med spelborden: frågas när bockarna har stått still en stund (servern skriver inget).
  useEffect(() => {
    if (!view.canSave) return undefined;
    const timer = setTimeout(() => void flow.preview(), 350);
    return () => clearTimeout(timer);
  }, [flow, view.canSave, state.draft, state.slice]);
  const busy = state.saving || state.reading;
  const toggle = (list: AllowedList, id: string) => (on: boolean) => flow.toggle(list, id, on);
  const submit = (event: FormEvent) => { event.preventDefault(); void flow.save(); };
  return <form className="stack allowed" aria-label="Får använda" aria-busy={state.saving} onSubmit={submit}>
    <PickList title="Dealers" count={view.counts.dealers} kind="dealers"
      empty={<Empty title="Inga dealers än" text="Skapa en dealer, så går den att ge bolaget." action={<Btn href="/admin/dealers">Till Dealers</Btn>} />}>
      {view.dealers.map(row => <PickCard key={row.id} title={row.name} line={row.line} warn={row.warn} checked={row.on} disabled={busy || row.locked}
        thumb={<DealerThumb image={row.image} initials={row.initials} />} onChange={toggle('dealers', row.id)} />)}
    </PickList>
    <PickList title="Bakgrunder" count={view.counts.backgrounds} kind="backgrounds"
      empty={<Empty title="Inga bakgrunder än" text="Ladda upp en bakgrund under Material." action={<Btn href="/admin/material?filter=bakgrund">Till Material</Btn>} />}>
      {view.backgrounds.map(row => <PickCard key={row.id} title={row.name} line={row.line} warn={row.warn} checked={row.on} disabled={busy}
        thumb={<MaterialThumb image={row.image} />} onChange={toggle('backgrounds', row.id)} />)}
    </PickList>
    <PickList title="Bord" count={view.counts.tables} kind="tables"
      empty={<Empty title="Inga bord än" text="Ladda upp ett bord under Material." action={<Btn href="/admin/material?filter=bord">Till Material</Btn>} />}>
      {view.tables.map(row => <PickCard key={row.id} title={row.name} line={row.line} warn={row.warn} checked={row.on} disabled={busy}
        thumb={<MaterialThumb image={row.image} />} onChange={toggle('tables', row.id)} />)}
    </PickList>
    <div className="allowed-pair">
      <fieldset className="allowed-list"><legend><h2>Nivåer</h2></legend>
        <div className="pick-chips">{view.levels.map(row => <Chip key={row.id} label={row.label} note={row.stakes} checked={row.on} disabled={busy} onChange={toggle('limitPresets', row.id)} />)}</div>
      </fieldset>
      <fieldset className="allowed-list"><legend><h2>Språk</h2></legend>
        <div className="pick-chips">{view.languages.map(row => <Chip key={row.id} label={row.label} checked={row.on} disabled={busy} onChange={toggle('languages', row.id)} />)}</div>
      </fieldset>
    </div>
    <details className="allowed-more">
      <summary>Bolaget får ändra själv</summary>
      <p className="small muted">Det bolagets team får ändra i Partnerportalen. Spelaren väljer bakgrund och bord bland listorna ovan oavsett detta.</p>
      <div className="pick-chips">{view.allow.map(row => <Chip key={row.key} label={row.label} note={row.hint} checked={row.on} disabled={busy} onChange={on => flow.toggleAllow(row.key, on)} />)}</div>
    </details>
    {view.notOffered.length ? <Note tone="warn" role="status"><b>Erbjuds inte i spelet</b><ul className="allowed-lines">{view.notOffered.map(line => <li key={line}>{line}</li>)}</ul></Note> : null}
    {state.error ? <Note tone="danger" role="alert">{state.error}{state.needsRefresh ? <> <Btn small disabled={state.reading} onClick={() => void flow.reload()}>Läs in igen</Btn></> : null}</Note> : null}
    <div className="allowed-foot">
      <span className="allowed-status small" role="status"><span className="muted">{view.footer}</span>{view.impact ? <span className="allowed-impact">{view.impact}</span> : null}</span>
      <div className="actions">
        {view.dirty && !state.saving ? <Btn tone="ghost" onClick={() => flow.undo()}>Ångra</Btn> : null}
        <Btn type="submit" tone="primary" disabled={!view.canSave}>{state.saving ? 'Publicerar…' : 'Spara och publicera'}</Btn>
      </div>
    </div>
  </form>;
}
