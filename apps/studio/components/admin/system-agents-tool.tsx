'use client';

// System › AI-agenter. Läsningen, sparandet med återläsning och kontrollerna är OpenClawWorkspace (components/
// openclaw-workspace.tsx), orörda. Här ritas bara sidan med nya Admins delar: en agent per kort, en modell, Spara.
import { OPENCLAW_RUNTIME_TEXT, OpenClawWorkspace, openClawChoice, type OpenClawViewState } from '../openclaw-workspace';
import { Badge, Btn, Card, Crumbs, Note, Page, TechnicalDetails } from '../portal/ui';
import { agentWords, systemHref } from './admin-system.mjs';

export function AgentsView(state: OpenClawViewState) {
  const { data, busy } = state;
  const key = data?.openaiKeyConfigured;
  const lost = data ? Object.keys(state.drafts).filter(id => !data.agents.some(agent => agent.id === id)) : [];
  return <Page eyebrow={<Crumbs items={[{ label: 'System', href: systemHref }, { label: 'AI-agenter' }]} />} title="AI-agenter" intro="Välj vilken modell varje AI-agent använder. Varje agent sparas för sig."
    actions={<Btn disabled={Boolean(busy)} onClick={state.load}>{busy === 'load' ? 'Läser…' : 'Läs in igen'}</Btn>}>
    {state.error ? <Note tone="danger" role="alert">{state.error}</Note> : null}
    {state.notice ? <Note tone="accent" role="status">{state.notice}</Note> : null}
    {!data && busy === 'load' ? <p className="small muted" role="status">Läser AI-agenternas inställningar…</p> : null}
    {data ? <>
      <div className="actions" role="status">
        <Badge tone="ok" dot>AI-tjänsten är ansluten</Badge>
        {typeof key === 'boolean' ? <Badge tone={key ? 'ok' : 'danger'} dot>{key ? 'OpenAI-nyckeln finns' : 'OpenAI-nyckeln saknas'}</Badge> : null}
        {state.dirty ? <Badge tone="warn">Osparade val</Badge> : null}
      </div>
      {data.agents.length ? <div className="grid c2">{data.agents.map(agent => {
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
          <TechnicalDetails items={[['Agentens id', agent.id], ['Sparad modell', agent.model.primary], ['Reservmodeller', agent.model.fallbacks.length ? agent.model.fallbacks.join(', ') : 'Inga']]} />
        </Card>;
      })}</div> : <Note tone="warn" role="status">Inga AI-agenter kunde läsas.</Note>}
      {lost.map(id => <Note tone="warn" role="alert" key={id}>{agentWords(id).name} finns inte längre hos AI-tjänsten. <Btn small disabled={Boolean(busy)} onClick={() => state.dropDraft(id)}>Ta bort valet</Btn></Note>)}
      <p className="small muted" data-runtime={state.runtime}>{OPENCLAW_RUNTIME_TEXT[state.runtime]}</p>
    </> : null}
    <Card title="Mer hos AI-tjänsten" aside={state.dashboard ? <Btn small disabled={Boolean(busy) || state.dirty} onClick={state.openDashboard}>{busy === 'dashboard' ? 'Öppnar…' : 'Öppna dashboarden'}<span aria-hidden="true"> ↗</span></Btn> : undefined}>
      <p className="small muted">Agentchatt, sessioner och avancerade inställningar finns i AI-tjänstens egen dashboard. Den öppnas med din Admin-inloggning och har en egen session, som finns kvar när du loggar ut härifrån.</p>
      {state.dashboard ? null : <Note tone="warn" role="alert">Dashboardens adress är ogiltig.</Note>}
    </Card>
  </Page>;
}

export function SystemAgentsTool() {
  return <OpenClawWorkspace view={AgentsView} />;
}
