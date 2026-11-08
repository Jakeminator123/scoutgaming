'use client';

// System › AI-agenter: OpenClaws roller och deras modeller. Läsningen, sparandet med återläsning och kontrollerna är
// OpenClawWorkspace (components/openclaw-workspace.tsx). Här ritas sidan med nya Admins delar: flikarna Roller
// (texter, vad rollen får göra, färdigheter; system-roles-view.tsx) och Modeller (en modell per roll, Spara).
import { useState } from 'react';
import { OPENCLAW_RUNTIME_TEXT, OpenClawWorkspace, openClawChoice, type OpenClawViewState } from '../openclaw-workspace';
import { Badge, Btn, Card, Crumbs, Note, Page, TechnicalDetails } from '../portal/ui';
import { AGENT_ORDER, agentWords, systemHref } from './admin-system.mjs';
import { RolesView } from './system-roles-view';

type Tab = 'roles' | 'models';

function ModelsView({ state }: { state: OpenClawViewState }) {
  const { data, busy } = state;
  if (!data) return null;
  const lost = Object.keys(state.drafts).filter(id => !data.agents.some(agent => agent.id === id));
  const agents = [...data.agents].sort((a, b) => (AGENT_ORDER.indexOf(a.id) + 1 || 99) - (AGENT_ORDER.indexOf(b.id) + 1 || 99));
  return <>
    {agents.length ? <div className="grid c2 mt">{agents.map(agent => {
      const choice = openClawChoice(state, agent), words = agentWords(agent.id), id = `agent-model-${agent.id}`;
      return <Card key={agent.id} title={words.name} aside={choice.changed ? 'Inte sparat' : undefined}>
        <p className="small muted">{words.text}</p>
        <div className="field mt"><label htmlFor={id}>Modell</label>
          <select id={id} className="input" value={choice.primary} disabled={Boolean(busy)} onChange={event => state.setDraft(agent.id, event.target.value)}>
            {choice.inCatalog ? null : <option value={choice.primary} disabled>{choice.primary} (finns inte längre)</option>}
            {data.models.map(item => <option key={item.id} value={item.id} disabled={agent.model.fallbacks.includes(item.id)}>{item.id}{agent.model.fallbacks.includes(item.id) ? ' (reserv)' : ''}</option>)}
          </select></div>
        <div className="actions end mt">
          {choice.changed ? <Btn small disabled={Boolean(busy)} onClick={() => state.dropDraft(agent.id)}>Ångra</Btn> : null}
          <Btn small tone="primary" disabled={!choice.canSave} aria-label={`Spara modell för ${words.name}`} onClick={() => state.save(agent)}>{busy === agent.id ? 'Sparar…' : 'Spara'}</Btn>
        </div>
        <TechnicalDetails items={[['Rollens id', agent.id], ['Sparad modell', agent.model.primary], ['Reservmodeller', agent.model.fallbacks.length ? agent.model.fallbacks.join(', ') : 'Inga']]} />
      </Card>;
    })}</div> : <Note tone="warn" role="status">Inga AI-agenter kunde läsas.</Note>}
    {lost.map(id => <Note tone="warn" role="alert" key={id}>{agentWords(id).name} finns inte längre hos AI-tjänsten. <Btn small disabled={Boolean(busy)} onClick={() => state.dropDraft(id)}>Ta bort valet</Btn></Note>)}
  </>;
}

/** Flikarna. Förvalet är Roller när Director kan visa dem, annars Modeller. */
function AgentTabs({ state }: { state: OpenClawViewState }) {
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab: Tab = chosen ?? (state.data?.version === 2 ? 'roles' : 'models');
  const modelDrafts = Object.keys(state.drafts).length > 0;
  return <>
    <div className="tabs mt" role="group" aria-label="Visa">
      {([['roles', 'Roller'], ['models', 'Modeller']] as [Tab, string][]).map(([id, label]) =>
        <button key={id} type="button" data-state={tab === id ? 'active' : undefined} aria-pressed={tab === id ? 'true' : 'false'} onClick={() => setChosen(id)}>
          {label}{id === 'models' && modelDrafts ? <span className="count">Inte sparat</span> : null}</button>)}
    </div>
    {/* Rollernas utkast ligger kvar när fliken byts; båda vyerna finns, bara en syns. */}
    <div hidden={tab !== 'roles'}><RolesView state={state} /></div>
    <div hidden={tab !== 'models'}><ModelsView state={state} /></div>
  </>;
}

export function AgentsView(state: OpenClawViewState) {
  const { data, busy } = state;
  const key = data?.openaiKeyConfigured;
  return <Page eyebrow={<Crumbs items={[{ label: 'System', href: systemHref }, { label: 'AI-agenter' }]} />} title="AI-agenter"
    intro="OpenClaws roller: vad de är, vad de får göra och vilken modell de använder. Varje ändring sparas för sig."
    actions={<Btn disabled={Boolean(busy)} onClick={state.load}>{busy === 'load' ? 'Läser…' : 'Läs in igen'}</Btn>}>
    {state.error ? <Note tone="danger" role="alert">{state.error}</Note> : null}
    {state.notice ? <Note tone="accent" role="status">{state.notice}</Note> : null}
    {!data && busy === 'load' ? <p className="small muted" role="status">Läser AI-agenternas inställningar…</p> : null}
    {data ? <>
      <div className="actions" role="status">
        <Badge tone="ok" dot>AI-tjänsten är ansluten</Badge>
        {typeof key === 'boolean' ? <Badge tone={key ? 'ok' : 'danger'} dot>{key ? 'OpenAI-nyckeln finns' : 'OpenAI-nyckeln saknas'}</Badge> : null}
        {state.dirty ? <Badge tone="warn">Osparade ändringar</Badge> : null}
      </div>
      <AgentTabs state={state} />
      <p className="small muted mt" data-runtime={state.runtime}>{OPENCLAW_RUNTIME_TEXT[state.runtime]}</p>
    </> : null}
    <Card title="Mer i OpenClaw" aside={state.dashboard ? <Btn small disabled={Boolean(busy) || state.dirty} onClick={state.openDashboard}>{busy === 'dashboard' ? 'Öppnar…' : 'Öppna OpenClaws egen dashboard'}<span aria-hidden="true"> ↗</span></Btn> : undefined}>
      <p className="small muted">Agentchatt, sessioner och allt annat finns i OpenClaws egen dashboard. Den öppnas med din Admin-inloggning och har en egen session, som finns kvar när du loggar ut härifrån.</p>
      {state.dashboard ? null : <Note tone="warn" role="alert">Dashboardens adress är ogiltig.</Note>}
    </Card>
  </Page>;
}

export function SystemAgentsTool() {
  return <OpenClawWorkspace view={AgentsView} />;
}
