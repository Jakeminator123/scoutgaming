'use client';

// System › AI-agenter › Roller. En roll i taget: dess texter (personlighet, namn och stil, vem du är, minne),
// vad den får göra och dess färdigheter. Läsning, sparande, lås och återläsning är OpenClawWorkspace:s
// (saveRole); här finns bara utkasten. Instruktionerna från driften (AGENTS.md) visas men ändras i repot.
import { useEffect, useState } from 'react';
import type { OpenClawViewState } from '../openclaw-workspace';
import type { OpenClawAdminAgent, OpenClawRoleFile, OpenClawToolChoice } from '../../lib/openclaw-admin.mjs';
import { OPENCLAW_FILE_MAX_CHARS, OPENCLAW_SKILL_AGENTS, OPENCLAW_SKILL_MAX, OPENCLAW_TOOL_AGENTS, isOpenClawSkillName }
  from '../../../../packages/director/studio-admin-contract.mjs';
import { Badge, Btn, Card, Note, TechnicalDetails } from '../portal/ui';
import { AGENT_ORDER, agentWords } from './admin-system.mjs';

const TEXTS = [
  ['SOUL.md', 'Personlighet', 'Hur rollen låter och tänker: ton, värderingar, vad den undviker.'],
  ['IDENTITY.md', 'Namn och stil', 'Vad rollen heter och hur den presenterar sig.'],
  ['USER.md', 'Vem du är', 'Vem som skriver till rollen och vad du vill att den hjälper till med.'],
  ['MEMORY.md', 'Minne', 'Det rollen ska komma ihåg mellan samtal.'],
] as const;
const CHOICES: [OpenClawToolChoice, string, string][] = [
  ['none', 'Inget', 'Inga verktyg. Rollen svarar bara med text.'],
  ['read', 'Läsa', 'Läser filer och minne i sin egen mapp.'],
  ['write', 'Läsa och skriva', 'Läser och skriver filer och minne i sin egen mapp.'],
];
const count = new Intl.NumberFormat('sv-SE');
// Alla osparade val på sidan, per roll: `<roll>/<fil>` är en text, `<roll>/tools` verktygsvalet och
// `<roll>/skills` färdighetslistan. De ligger här och inte i varje del, så att de överlever rollbyte och
// räknas som osparade av navigeringsvakten och av låset på dashboardknappen.
type Draft = string | string[];
type Drafts = Record<string, Draft>;
const draftKey = (agentId: string, part: string) => `${agentId}/${part}`;
const sameDraft = (left: Draft | undefined, right: Draft) => JSON.stringify(left) === JSON.stringify(right);
const savedSkills = (agent: OpenClawAdminAgent) => Array.isArray(agent.skills) ? agent.skills : [];
/** Om ett utkast skiljer sig från det som senast lästes. Ett utkast för en roll som inte längre finns räknas. */
function changed(key: string, value: Draft, roles: OpenClawAdminAgent[]) {
  const slash = key.indexOf('/'), agent = roles.find(item => item.id === key.slice(0, slash)), part = key.slice(slash + 1);
  if (!agent) return true;
  if (part === 'tools') return value !== agent.tools?.choice;
  if (part === 'skills') return !sameDraft(value, savedSkills(agent));
  const file = agent.files?.find(item => item.name === part);
  return !file || value !== (file.content ?? '');
}
type DraftProps = { drafts: Drafts; setDraft(key: string, value: Draft | undefined): void; clearDraft(key: string, sent: Draft): void };

function TextField({ agent, file, label, help, draft, busy, blocked, onDraft, onSave }: { agent: OpenClawAdminAgent; file: OpenClawRoleFile; label: string; help: string;
  draft: string | undefined; busy: boolean; blocked: boolean; onDraft(value: string | undefined): void; onSave(content: string): void }) {
  const id = `role-${agent.id}-${file.name.replace('.md', '').toLowerCase()}`;
  if (file.unavailable) return <div className="field mt"><label>{label}</label>
    <Note tone="warn">Texten kunde inte läsas just nu. Läs in igen om en stund.</Note></div>;
  if (file.tooLarge) return <div className="field mt"><label>{label}</label>
    <Note tone="warn">Texten är längre än {count.format(OPENCLAW_FILE_MAX_CHARS)} tecken och kan bara ändras i OpenClaws egen dashboard.</Note></div>;
  const saved = file.content ?? '', value = draft ?? saved, edited = draft !== undefined && draft !== saved, long = value.length > OPENCLAW_FILE_MAX_CHARS;
  return <div className="field mt">
    <label htmlFor={id}>{label}</label>
    <p className="small muted" id={`${id}-help`}>{help}{file.missing ? ' Tom än så länge; sparas som en ny text.' : ''}</p>
    <textarea id={id} className="input" rows={6} value={value} aria-describedby={`${id}-help ${id}-count`} aria-invalid={long ? 'true' : undefined}
      onChange={event => onDraft(event.target.value === saved ? undefined : event.target.value)} />
    <div className="actions mt">
      <span className="small muted" id={`${id}-count`} role={long ? 'alert' : undefined}>{long ? `För lång: ${count.format(value.length)} av högst ${count.format(OPENCLAW_FILE_MAX_CHARS)} tecken.` : `${count.format(value.length)} av ${count.format(OPENCLAW_FILE_MAX_CHARS)} tecken`}</span>
      {edited ? <Badge tone="warn">Inte sparat</Badge> : null}
      <span style={{ flex: 1 }} />
      {edited ? <Btn small disabled={busy} onClick={() => onDraft(undefined)}>Ångra</Btn> : null}
      <Btn small disabled={!edited || long || blocked} aria-label={`Spara ${label.toLowerCase()}`} onClick={() => onSave(value)}>{busy ? 'Sparar…' : 'Spara'}</Btn>
    </div>
  </div>;
}

function ToolsPart({ agent, state, blocked, drafts, setDraft, clearDraft }: { agent: OpenClawAdminAgent; state: OpenClawViewState; blocked: boolean } & DraftProps) {
  const current = agent.tools?.choice ?? 'custom', key = draftKey(agent.id, 'tools'), draft = drafts[key];
  const choice = typeof draft === 'string' && draft !== current ? draft as OpenClawToolChoice : null;
  const selected = choice ?? (current === 'custom' ? null : current), busy = state.busy === `role:${agent.id}:tools`;
  const label = CHOICES.find(([value]) => value === current)?.[1] ?? 'Eget val';
  if (!OPENCLAW_TOOL_AGENTS.includes(agent.id)) return <Card title="Får göra" aside={<Badge>{label}</Badge>}><p className="small muted">Produktroll, kan inte ändras här.</p></Card>;
  return <Card title="Får göra" aside={choice !== null ? 'Inte sparat' : undefined}>
    {current === 'custom' ? <Note tone="warn">Verktygen är ändrade i OpenClaws egen dashboard. Ett val här ersätter dem.</Note> : null}
    <fieldset className="mt" disabled={busy}>
      <legend className="sr-only">Vad {agentWords(agent.id).name.toLowerCase()} får göra</legend>
      {CHOICES.map(([value, name, text]) => <label key={value} className="field" style={{ display: 'flex', flexDirection: 'row', gap: 8, alignItems: 'flex-start', minHeight: 40 }}>
        <input type="radio" name={`tools-${agent.id}`} value={value} checked={selected === value} onChange={() => setDraft(key, value === current ? undefined : value)} style={{ flex: 'none', width: 16, height: 16, margin: '2px 0 0' }} />
        <span><strong>{name}</strong>{value === 'none' ? ' (förval)' : ''}<br /><span className="small muted">{text}</span></span>
      </label>)}
    </fieldset>
    <div className="actions end mt">
      {choice !== null ? <Btn small disabled={busy} onClick={() => setDraft(key, undefined)}>Ångra</Btn> : null}
      <Btn small disabled={choice === null || blocked} aria-label="Spara vad rollen får göra"
        onClick={() => { if (choice) void state.saveRole({ version: 2, kind: 'tools', baseHash: state.data!.baseHash, agentId: agent.id, choice }).then(done => { if (done.ok) clearDraft(key, choice); }); }}>{busy ? 'Sparar…' : 'Spara'}</Btn>
    </div>
  </Card>;
}

function SkillsPart({ agent, state, blocked, drafts, setDraft, clearDraft }: { agent: OpenClawAdminAgent; state: OpenClawViewState; blocked: boolean } & DraftProps) {
  const stored = agent.skills ?? null, key = draftKey(agent.id, 'skills'), draft = drafts[key];
  const [name, setName] = useState('');
  const savedList = savedSkills(agent), shown = Array.isArray(draft) ? draft : savedList, busy = state.busy === `role:${agent.id}:skills`;
  const edited = Array.isArray(draft) && !sameDraft(draft, savedList);
  const candidate = name.trim(), valid = isOpenClawSkillName(candidate) && !shown.includes(candidate) && shown.length < OPENCLAW_SKILL_MAX;
  const id = `skill-${agent.id}`;
  const edit = (list: string[]) => setDraft(key, sameDraft(list, savedList) ? undefined : list);
  const add = () => { edit([...shown, candidate]); setName(''); };
  if (!OPENCLAW_SKILL_AGENTS.includes(agent.id)) return <Card title="Färdigheter" aside={<Badge>{savedList.length ? savedList.length : 'Inga'}</Badge>}><p className="small muted">Produktroll, kan inte ändras här.</p></Card>;
  if (stored === 'custom') return <Card title="Färdigheter"><p className="small muted">Ändrade i OpenClaws egen dashboard. Visa och ändra dem där.</p></Card>;
  return <Card title="Färdigheter" aside={edited ? 'Inte sparat' : undefined}>
    <p className="small muted">Färdigheter är namngivna tillägg i OpenClaw som rollen får använda. {stored === null && !edited ? 'Ingen egen lista är sparad, så OpenClaw använder sitt förval.' : ''}</p>
    {shown.length ? <ul className="list mt" aria-label="Rollens färdigheter">{shown.map(skill => <li key={skill} className="actions">
      <span>{skill}</span><Btn small disabled={busy} aria-label={`Ta bort ${skill}`} onClick={() => edit(shown.filter(item => item !== skill))}>Ta bort</Btn></li>)}</ul>
      : <p className="small mt">Inga färdigheter.</p>}
    <div className="field mt"><label htmlFor={id}>Lägg till färdighet</label>
      <div className="actions">
        <input id={id} className="input" style={{ flex: 1, minWidth: 160 }} value={name} disabled={busy} aria-describedby={`${id}-help`} onChange={event => setName(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && valid) { event.preventDefault(); add(); } }} />
        <Btn small disabled={!valid || busy} onClick={add}>Lägg till</Btn>
      </div>
      <p className="small muted" id={`${id}-help`}>Namnet som färdigheten har i OpenClaw, till exempel github. Bokstäver, siffror, punkt, bindestreck och understreck.</p>
    </div>
    <div className="actions end mt">
      {edited ? <Btn small disabled={busy} onClick={() => setDraft(key, undefined)}>Ångra</Btn> : null}
      <Btn small disabled={!edited || blocked} aria-label="Spara färdigheter"
        onClick={() => { const skills = [...shown]; void state.saveRole({ version: 2, kind: 'skills', baseHash: state.data!.baseHash, agentId: agent.id, skills }).then(done => { if (done.ok) clearDraft(key, skills); }); }}>{busy ? 'Sparar…' : 'Spara'}</Btn>
    </div>
  </Card>;
}

function RolePanel({ agent, state, ...draftProps }: { agent: OpenClawAdminAgent; state: OpenClawViewState } & DraftProps) {
  const { drafts, setDraft, clearDraft } = draftProps;
  const words = agentWords(agent.id), files = agent.files ?? [], blocked = Boolean(state.busy) || state.needsRefresh;
  const instructions = files.find(file => file.name === 'AGENTS.md');
  return <div className="grid c1 mt" data-role={agent.id}>
    <Card title={words.name}>
      <p className="small">{words.text}</p>
      <p className="small muted mt">Vem skriver till rollen: {words.writer}</p>
      {TEXTS.map(([name, label, help]) => {
        const file = files.find(item => item.name === name);
        if (!file) return null;
        const key = draftKey(agent.id, name), draft = drafts[key];
        // Text skriven medan sparandet pågick är ett nytt utkast och ligger kvar; bara det skickade rensas.
        return <TextField key={name} agent={agent} file={file} label={label} help={help} draft={typeof draft === 'string' ? draft : undefined}
          busy={state.busy === `role:${agent.id}:${name}`} blocked={blocked} onDraft={value => setDraft(key, value)}
          onSave={content => void state.saveRole({ version: 2, kind: 'file', agentId: agent.id, name, content, expectedHash: file.missing ? null : file.hash })
            .then(done => { if (done.ok) clearDraft(key, content); })} />;
      })}
      {instructions ? <TechnicalDetails className="mt" title="Instruktioner från driften">
        <p className="small muted">Skrivs vid varje start av tjänsten och ändras i repot, inte här.</p>
        {instructions.unavailable ? <p className="small">Instruktionerna kunde inte läsas just nu.</p> : instructions.missing ? <p className="small">Inga instruktioner än.</p> : instructions.tooLarge
          ? <p className="small">Texten är för lång för att visas här. Läs den i OpenClaws egen dashboard.</p>
          : <textarea className="input mt" rows={10} readOnly value={instructions.content ?? ''} aria-label="Instruktioner från driften" />}
      </TechnicalDetails> : null}
      <TechnicalDetails className="mt" items={[['Rollens id', agent.id], ...files.map(file => [file.name,
        file.unavailable ? 'Kunde inte läsas' : file.missing ? 'Saknas' : `${count.format(file.size)} byte`] as [string, string])]} />
    </Card>
    <div className="grid c2">
      <ToolsPart key={`tools-${agent.id}`} agent={agent} state={state} blocked={blocked} {...draftProps} />
      <SkillsPart key={`skills-${agent.id}`} agent={agent} state={state} blocked={blocked} {...draftProps} />
    </div>
  </div>;
}

/** Rollerna. Mot en äldre Director (version 1) finns bara modellerna, och sidan säger vad som saknas. */
export function RolesView({ state }: { state: OpenClawViewState }) {
  const { data } = state;
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const roles = data?.version === 2 ? AGENT_ORDER.map(id => data.agents.find(agent => agent.id === id)).filter((agent): agent is OpenClawAdminAgent => Boolean(agent?.files)) : [];
  // Ett utkast som är lika med det sparade efter en ny läsning är inget utkast längre.
  const open = Object.entries(drafts).filter(([key, value]) => changed(key, value, roles));
  const unsaved = open.length > 0;
  useEffect(() => { state.setRoleDirty(unsaved); }, [unsaved]);
  useEffect(() => () => state.setRoleDirty(false), []);
  if (!data) return null;
  if (data.version !== 2) return <Note tone="warn" role="status">{data.rolesUnavailable
    ? 'Rollerna kunde inte läsas just nu. Modellerna visas ändå. Läs in igen om en stund.'
    : 'Roller och personlighet kräver att Director deployas om.'}</Note>;
  if (!roles.length) return <Note tone="warn" role="status">Inga roller kunde läsas.</Note>;
  const agent = roles.find(item => item.id === selected) ?? roles[0];
  const setDraft = (key: string, value: Draft | undefined) => setDrafts(previous => {
    const next = { ...previous }; if (value === undefined) delete next[key]; else next[key] = value; return next;
  });
  const clearDraft = (key: string, sent: Draft) => setDrafts(previous => {
    if (!sameDraft(previous[key], sent)) return previous;
    const next = { ...previous }; delete next[key]; return next;
  });
  return <>
    <div className="seg mt" role="group" aria-label="Välj roll">{roles.map(role => {
      const pending = open.some(([key]) => key.startsWith(`${role.id}/`));
      return <button key={role.id} type="button" aria-pressed={role.id === agent.id ? 'true' : 'false'} onClick={() => setSelected(role.id)}>
        {agentWords(role.id).name}{pending ? <><span aria-hidden="true"> •</span><span className="sr-only"> (inte sparat)</span></> : null}</button>;
    })}</div>
    <RolePanel key={agent.id} agent={agent} state={state} drafts={drafts} setDraft={setDraft} clearDraft={clearDraft} />
  </>;
}
