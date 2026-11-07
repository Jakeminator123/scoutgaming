'use client';

// System › AI-agenter › Roller. En roll i taget: dess texter (personlighet, namn och stil, vem du är, minne),
// vad den får göra och dess färdigheter. Läsning, sparande, lås och återläsning är OpenClawWorkspace:s
// (saveRole); här finns bara utkasten. Instruktionerna från driften (AGENTS.md) visas men ändras i repot.
import { useEffect, useState } from 'react';
import type { OpenClawViewState } from '../openclaw-workspace';
import type { OpenClawAdminAgent, OpenClawRoleFile, OpenClawToolChoice } from '../../lib/openclaw-admin.mjs';
import { Badge, Btn, Card, Note, TechnicalDetails } from '../portal/ui';
import { AGENT_ORDER, agentWords } from './admin-system.mjs';

// Samma gränser som kontraktet (packages/director/studio-admin-contract.mjs) och OpenClaws budget per fil.
const MAX_CHARS = 20000;
const TOOL_AGENTS = ['croupier-operator'], SKILL_AGENTS = ['croupier-operator', 'croupier-chat', 'croupier-director'];
const SKILL_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/, SKILL_MAX = 32;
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
const fileKey = (agentId: string, name: string) => `${agentId}/${name}`;

function TextField({ agent, file, label, help, draft, busy, blocked, onDraft, onSave }: { agent: OpenClawAdminAgent; file: OpenClawRoleFile; label: string; help: string;
  draft: string | undefined; busy: boolean; blocked: boolean; onDraft(value: string | undefined): void; onSave(content: string): void }) {
  const id = `role-${agent.id}-${file.name.replace('.md', '').toLowerCase()}`;
  if (file.tooLarge) return <div className="field mt"><label>{label}</label>
    <Note tone="warn">Texten är längre än {count.format(MAX_CHARS)} tecken och kan bara ändras i OpenClaws egen dashboard.</Note></div>;
  const saved = file.content ?? '', value = draft ?? saved, changed = draft !== undefined && draft !== saved, long = value.length > MAX_CHARS;
  return <div className="field mt">
    <label htmlFor={id}>{label}</label>
    <p className="small muted" id={`${id}-help`}>{help}{file.missing ? ' Tom än så länge; sparas som en ny text.' : ''}</p>
    <textarea id={id} className="input" rows={6} value={value} aria-describedby={`${id}-help ${id}-count`} aria-invalid={long ? 'true' : undefined}
      onChange={event => onDraft(event.target.value === saved ? undefined : event.target.value)} />
    <div className="actions mt">
      <span className="small muted" id={`${id}-count`} role={long ? 'alert' : undefined}>{long ? `För lång: ${count.format(value.length)} av högst ${count.format(MAX_CHARS)} tecken.` : `${count.format(value.length)} av ${count.format(MAX_CHARS)} tecken`}</span>
      {changed ? <Badge tone="warn">Inte sparat</Badge> : null}
      <span style={{ flex: 1 }} />
      {changed ? <Btn small disabled={busy} onClick={() => onDraft(undefined)}>Ångra</Btn> : null}
      <Btn small disabled={!changed || long || busy || blocked} aria-label={`Spara ${label.toLowerCase()}`} onClick={() => onSave(value)}>{busy ? 'Sparar…' : 'Spara'}</Btn>
    </div>
  </div>;
}

function ToolsPart({ agent, state, blocked }: { agent: OpenClawAdminAgent; state: OpenClawViewState; blocked: boolean }) {
  const current = agent.tools?.choice ?? 'custom', editable = TOOL_AGENTS.includes(agent.id);
  const [choice, setChoice] = useState<OpenClawToolChoice | null>(null);
  const selected = choice ?? (current === 'custom' ? null : current), busy = state.busy === `role:${agent.id}:tools`;
  useEffect(() => { if (choice !== null && choice === current) setChoice(null); }, [choice, current]);
  const label = CHOICES.find(([value]) => value === current)?.[1] ?? 'Eget val';
  if (!editable) return <Card title="Får göra" aside={<Badge>{label}</Badge>}><p className="small muted">Produktroll, kan inte ändras här.</p></Card>;
  return <Card title="Får göra" aside={choice !== null && choice !== current ? 'Inte sparat' : undefined}>
    {current === 'custom' ? <Note tone="warn">Verktygen är ändrade i OpenClaws egen dashboard. Ett val här ersätter dem.</Note> : null}
    <fieldset className="mt" disabled={busy}>
      <legend className="sr-only">Vad {agentWords(agent.id).name.toLowerCase()} får göra</legend>
      {CHOICES.map(([value, name, text]) => <label key={value} className="field" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', minHeight: 40 }}>
        <input type="radio" name={`tools-${agent.id}`} value={value} checked={selected === value} onChange={() => setChoice(value)} />
        <span><strong>{name}</strong>{value === 'none' ? ' (förval)' : ''}<br /><span className="small muted">{text}</span></span>
      </label>)}
    </fieldset>
    <div className="actions end mt">
      {choice !== null && choice !== current ? <Btn small disabled={busy} onClick={() => setChoice(null)}>Ångra</Btn> : null}
      <Btn small disabled={choice === null || choice === current || busy || blocked} aria-label="Spara vad rollen får göra"
        onClick={() => { if (choice) void state.saveRole({ version: 2, kind: 'tools', baseHash: state.data!.baseHash, agentId: agent.id, choice }).then(done => { if (done.ok) setChoice(null); }); }}>{busy ? 'Sparar…' : 'Spara'}</Btn>
    </div>
  </Card>;
}

function SkillsPart({ agent, state, blocked }: { agent: OpenClawAdminAgent; state: OpenClawViewState; blocked: boolean }) {
  const stored = agent.skills ?? null, editable = SKILL_AGENTS.includes(agent.id) && stored !== 'custom';
  const [list, setList] = useState<string[] | null>(null), [name, setName] = useState('');
  const savedList = Array.isArray(stored) ? stored : [], shown = list ?? savedList, busy = state.busy === `role:${agent.id}:skills`;
  const changed = list !== null && list.join('\n') !== savedList.join('\n');
  const candidate = name.trim(), valid = SKILL_NAME.test(candidate) && !shown.includes(candidate) && shown.length < SKILL_MAX;
  const id = `skill-${agent.id}`;
  if (!SKILL_AGENTS.includes(agent.id)) return <Card title="Färdigheter" aside={<Badge>{savedList.length ? savedList.length : 'Inga'}</Badge>}><p className="small muted">Produktroll, kan inte ändras här.</p></Card>;
  if (stored === 'custom') return <Card title="Färdigheter"><p className="small muted">Ändrade i OpenClaws egen dashboard. Visa och ändra dem där.</p></Card>;
  return <Card title="Färdigheter" aside={changed ? 'Inte sparat' : undefined}>
    <p className="small muted">Färdigheter är namngivna tillägg i OpenClaw som rollen får använda. {stored === null && !changed ? 'Ingen egen lista är sparad, så OpenClaw använder sitt förval.' : ''}</p>
    {shown.length ? <ul className="list mt" aria-label="Rollens färdigheter">{shown.map(skill => <li key={skill} className="actions">
      <span>{skill}</span><Btn small disabled={busy || !editable} aria-label={`Ta bort ${skill}`} onClick={() => setList(shown.filter(item => item !== skill))}>Ta bort</Btn></li>)}</ul>
      : <p className="small mt">Inga färdigheter.</p>}
    <div className="field mt"><label htmlFor={id}>Lägg till färdighet</label>
      <div className="actions">
        <input id={id} className="input" style={{ flex: 1, minWidth: 160 }} value={name} disabled={busy} aria-describedby={`${id}-help`} onChange={event => setName(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter' && valid) { event.preventDefault(); setList([...shown, candidate]); setName(''); } }} />
        <Btn small disabled={!valid || busy} onClick={() => { setList([...shown, candidate]); setName(''); }}>Lägg till</Btn>
      </div>
      <p className="small muted" id={`${id}-help`}>Namnet som färdigheten har i OpenClaw, till exempel github. Bokstäver, siffror, punkt, bindestreck och understreck.</p>
    </div>
    <div className="actions end mt">
      {changed ? <Btn small disabled={busy} onClick={() => setList(null)}>Ångra</Btn> : null}
      <Btn small disabled={!changed || busy || blocked} aria-label="Spara färdigheter"
        onClick={() => void state.saveRole({ version: 2, kind: 'skills', baseHash: state.data!.baseHash, agentId: agent.id, skills: shown }).then(done => { if (done.ok) setList(null); })}>{busy ? 'Sparar…' : 'Spara'}</Btn>
    </div>
  </Card>;
}

function RolePanel({ agent, state, drafts, setDraft }: { agent: OpenClawAdminAgent; state: OpenClawViewState; drafts: Record<string, string>;
  setDraft(key: string, value: string | undefined): void }) {
  const words = agentWords(agent.id), files = agent.files ?? [], blocked = Boolean(state.busy) || state.needsRefresh;
  const instructions = files.find(file => file.name === 'AGENTS.md');
  return <div className="grid c1 mt" data-role={agent.id}>
    <Card title={words.name}>
      <p className="small">{words.text}</p>
      <p className="small muted mt">Vem skriver till rollen: {words.writer}</p>
      {TEXTS.map(([name, label, help]) => {
        const file = files.find(item => item.name === name);
        if (!file) return null;
        const key = fileKey(agent.id, name);
        return <TextField key={name} agent={agent} file={file} label={label} help={help} draft={drafts[key]} busy={state.busy === `role:${agent.id}:${name}`} blocked={blocked}
          onDraft={value => setDraft(key, value)}
          onSave={content => void state.saveRole({ version: 2, kind: 'file', agentId: agent.id, name, content, expectedHash: file.missing ? null : file.hash })
            .then(done => { if (done.ok) setDraft(key, undefined); })} />;
      })}
      {instructions ? <TechnicalDetails className="mt" title="Instruktioner från driften">
        <p className="small muted">Skrivs vid varje start av tjänsten och ändras i repot, inte här.</p>
        {instructions.missing ? <p className="small">Inga instruktioner än.</p> : instructions.tooLarge
          ? <p className="small">Texten är för lång för att visas här. Läs den i OpenClaws egen dashboard.</p>
          : <textarea className="input mt" rows={10} readOnly value={instructions.content ?? ''} aria-label="Instruktioner från driften" />}
      </TechnicalDetails> : null}
      <TechnicalDetails className="mt" items={[['Rollens id', agent.id], ...files.map(file => [file.name, file.missing ? 'Saknas' : `${count.format(file.size)} byte`] as [string, string])]} />
    </Card>
    <div className="grid c2">
      <ToolsPart key={`tools-${agent.id}`} agent={agent} state={state} blocked={blocked} />
      <SkillsPart key={`skills-${agent.id}`} agent={agent} state={state} blocked={blocked} />
    </div>
  </div>;
}

/** Rollerna. Mot en äldre Director (version 1) finns bara modellerna, och sidan säger vad som saknas. */
export function RolesView({ state }: { state: OpenClawViewState }) {
  const { data } = state;
  const [selected, setSelected] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const roles = data?.version === 2 ? AGENT_ORDER.map(id => data.agents.find(agent => agent.id === id)).filter((agent): agent is OpenClawAdminAgent => Boolean(agent?.files)) : [];
  // Ett utkast som är lika med den sparade texten efter en ny läsning är inget utkast längre.
  const open = Object.entries(drafts).filter(([key, value]) => {
    const [agentId, name] = key.split('/'), file = roles.find(agent => agent.id === agentId)?.files?.find(item => item.name === name);
    return !file || value !== (file.content ?? '');
  });
  const unsaved = open.length > 0;
  useEffect(() => { state.setRoleDirty(unsaved); }, [unsaved]);
  useEffect(() => () => state.setRoleDirty(false), []);
  if (!data) return null;
  if (data.version !== 2) return <Note tone="warn" role="status">Roller och personlighet kräver att Director deployas om.</Note>;
  if (!roles.length) return <Note tone="warn" role="status">Inga roller kunde läsas.</Note>;
  const agent = roles.find(item => item.id === selected) ?? roles[0];
  const setDraft = (key: string, value: string | undefined) => setDrafts(previous => {
    const next = { ...previous }; if (value === undefined) delete next[key]; else next[key] = value; return next;
  });
  return <>
    <div className="seg mt" role="group" aria-label="Välj roll">{roles.map(role => {
      const pending = open.some(([key]) => key.startsWith(`${role.id}/`));
      return <button key={role.id} type="button" aria-pressed={role.id === agent.id ? 'true' : 'false'} onClick={() => setSelected(role.id)}>
        {agentWords(role.id).name}{pending ? <><span aria-hidden="true"> •</span><span className="sr-only"> (inte sparat)</span></> : null}</button>;
    })}</div>
    <RolePanel key={agent.id} agent={agent} state={state} drafts={drafts} setDraft={setDraft} />
  </>;
}
