'use client';

// Bolagets inställningar. Logiken ligger i company-settings-flow.mjs. Spara är sidans enda primära knapp.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Btn, Card, ConfirmDialog, Empty, KV, Note } from '../portal/ui';
import { COMPANIES_HREF } from './admin-companies.mjs';
import { createCompanyJournal, createCompanyRemoval, createStandardChoice, journalRows, removalView } from './company-settings-flow.mjs';
import './admin-companies.css';

type Company = { id: string; slug: string; name: string };
type Table = { id: string; name: string };

function StandardCard({ company, tables }: { company: Company; tables: Table[] }) {
  const [flow] = useState(() => createStandardChoice({ operatorId: company.id }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const only = tables.length === 1 ? tables[0].id : '';
  useEffect(() => { if (only) void flow.check(only); return () => flow.stop(); }, [flow, only]);
  const { preview } = state;
  return <Card title="Standard för nya spel">
    {tables.length ? <div className="stack">
      <p className="small muted">Ett publicerat blackjackbord blir gemensam standard för nya blackjackspel. Befintliga spel behåller sina val.</p>
      <div className="field"><label htmlFor="standard-table">Spelbord</label>
        <select id="standard-table" className="input" value={state.roomId} disabled={state.saving} onChange={event => void flow.check(event.target.value)}>
          <option value="">Välj spelbord</option>{tables.map(table => <option key={table.id} value={table.id}>{table.name}</option>)}
        </select></div>
      {state.status === 'checking' ? <p className="small muted" role="status">Kontrollerar spelbordet…</p> : null}
      {preview ? <KV items={[['Spelbord', preview.summary.game], ['Dealer', preview.summary.dealer]]} /> : null}
      {preview && !preview.writeReady ? <Note tone="warn" role="status">Väntar på spelmotorns uppdatering. <Btn small onClick={() => void flow.check(state.roomId)}>Kontrollera igen</Btn></Note> : null}
      {state.error ? <Note tone="danger" role="alert">{state.error}</Note> : null}
      {state.notice ? <Note tone="accent" role="status">{state.notice}</Note> : null}
      <div className="actions end"><Btn tone="primary" disabled={!preview?.writeReady || state.saving} onClick={() => void flow.save()}>{state.saving ? 'Sparar…' : 'Spara'}</Btn></div>
    </div> : <Empty title="Inget publicerat blackjackbord än" text="Standarden väljs från ett publicerat blackjackbord hos bolaget." />}
  </Card>;
}

function JournalCard({ company }: { company: Company }) {
  const [flow] = useState(() => createCompanyJournal({ operatorId: company.id, operatorSlug: company.slug }));
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  useEffect(() => { void flow.load(); return () => flow.stop(); }, [flow]);
  const rows = journalRows(state.entries), loading = state.status === 'loading';
  return <Card title="Journal">
    {state.status === 'error' ? <Note tone="danger" role="alert">Journalen kunde inte läsas. <Btn small onClick={() => void flow.load()}>Läs in igen</Btn></Note> : null}
    {loading && !rows.length ? <p className="small muted" role="status">Hämtar journalen…</p> : null}
    {state.status === 'ready' && !rows.length ? <p className="small muted">Inga ändringar registrerade än.</p> : null}
    {rows.length ? <div className="scroll-x"><table className="table">
      <thead><tr>{['Tid', 'Vem', 'Ändring'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><td><time dateTime={row.iso}>{row.time}</time></td><td>{row.actor}<div className="small muted">{row.who}</div></td><td>{row.change}</td></tr>)}</tbody>
    </table></div> : null}
    {state.status === 'page-error' ? <Note tone="danger" role="alert">Äldre rader kunde inte hämtas. Försök igen.</Note> : null}
    {state.nextCursor ? <div className="mt"><Btn small disabled={loading} onClick={() => void flow.more()}>Hämta äldre</Btn></div> : null}
  </Card>;
}

function RemovalCard({ flow, company }: { flow: ReturnType<typeof createCompanyRemoval>; company: Company }) {
  return <Card title="Ta bort bolaget" aside={<Btn tone="danger" small aria-haspopup="dialog" onClick={() => void flow.open()}>Ta bort</Btn>}>
    <p className="small muted">Bolaget stängs och går inte att återställa. Du ser vad som påverkas innan du bekräftar.</p>
    <CompanyRemovalDialog flow={flow} company={company} />
  </Card>;
}

/** Ta bort-dialogen med serverns kontroll. Används också för arkiverade bolag i bolagslistan. */
export function CompanyRemovalDialog({ flow, company }: { flow: ReturnType<typeof createCompanyRemoval>; company: Pick<Company, 'id' | 'name'> }) {
  const state = useSyncExternalStore(flow.subscribe, flow.getState, flow.getState);
  const view = state.check ? removalView(state.check, company.id) : null;
  return <ConfirmDialog open={state.open} title={`Ta bort ${company.name}?`} description={view?.summary} consequences={view?.consequences ?? []} cancelLabel={view ? 'Avbryt' : 'Stäng'}
    confirmLabel={view ? (state.busy ? 'Tar bort…' : 'Ta bort') : undefined} confirmDisabled={!view?.ready || state.busy} onConfirm={() => void flow.confirm()} onCancel={() => flow.close()}>
    {state.checking ? <p className="small muted" role="status">Kontrollerar vad som påverkas…</p> : null}
    {view?.requires.map(row => <Note tone="warn" key={row.code}>{row.text}{row.items.length ? ` ${row.items.join(', ')}.` : ''}</Note>)}
    {view?.coverage ? <Note tone="warn">{view.coverage}</Note> : null}
    {view?.keeps ? <p className="small muted">{view.keeps}</p> : null}
    {view?.cleanup ? <p className="small muted">{view.cleanup}</p> : null}
    {state.error ? <Note tone="danger" role="alert">{state.error} <Btn small disabled={state.checking} onClick={() => void flow.check()}>Kontrollera igen</Btn></Note> : null}
  </ConfirmDialog>;
}

export function CompanySettingsCards({ company, tables }: { company: Company; tables: Table[] }) {
  const [removal] = useState(() => createCompanyRemoval({ company }));
  const { removed } = useSyncExternalStore(removal.subscribe, removal.getState, removal.getState);
  if (removed) return <Card><Note tone="accent" role="status">{removed}</Note><div className="mt"><Btn href={COMPANIES_HREF}>Till Bolag</Btn></div></Card>;
  return <div className="stack">
    <StandardCard company={company} tables={tables} />
    <JournalCard company={company} />
    <RemovalCard flow={removal} company={company} />
  </div>;
}
