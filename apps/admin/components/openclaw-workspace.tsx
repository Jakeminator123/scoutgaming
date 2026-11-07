'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { openClawDashboardUrl } from '../lib/openclaw-dashboard.mjs';
import { studioHistory } from '../lib/studio-history.mjs';
import { labUrl } from '../lib/lab-url.mjs';
import type { OpenClawAdminModel, OpenClawAdminSnapshot, OpenClawAdminReceipt, OpenClawRoleChange } from '../lib/openclaw-admin.mjs';
import { PageTemplate } from './page-template.mjs';
import styles from './openclaw-workspace.module.css';

type Model = OpenClawAdminModel;
type Snapshot = OpenClawAdminSnapshot;
type Agent = Snapshot['agents'][number];
type Receipt = Pick<OpenClawAdminReceipt, 'agentId' | 'model' | 'restartScheduled' | 'verifiedAt'>;
type Failure = Error & { status?: number };
/** Utfallet av en rolländring: sparad och återläst, eller ett begripligt fel (konflikt behåller utkastet). */
export type OpenClawRoleOutcome = { ok: true } | { ok: false; conflict: boolean };

const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 256;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
function model(value: unknown): value is Model {
  return record(value) && text(value.primary) && Array.isArray(value.fallbacks) && value.fallbacks.every(text);
}
// Version 2 bär rollernas texter, verktygsval och färdigheter. Servern har redan kontrollerat dem strikt;
// här kontrolleras bara formen som sidan läser.
function role(agent: Record<string, unknown>) {
  const tools = agent.tools, skills = agent.skills;
  return Array.isArray(agent.files) && agent.files.length === 5 && agent.files.every(file => record(file) && text(file.name) && typeof file.missing === 'boolean'
      && typeof file.tooLarge === 'boolean' && (file.hash === null || text(file.hash)) && (file.content === null || typeof file.content === 'string'))
    && record(tools) && typeof tools.choice === 'string' && Array.isArray(tools.allow) && Array.isArray(tools.deny)
    && (skills === null || skills === 'custom' || Array.isArray(skills) && skills.every(text));
}
function snapshot(value: unknown): value is Snapshot {
  if (!record(value) || (value.version !== 1 && value.version !== 2) || !text(value.baseHash) || !record(value.gateway)
    || value.gateway.connected !== true || !text(value.gateway.version)
    || !(value.gateway.applied === null || typeof value.gateway.applied === 'boolean')
    || !Array.isArray(value.agents) || !Array.isArray(value.models)) return false;
  return value.agents.every(agent => record(agent) && text(agent.id) && model(agent.model) && (value.version === 1 || role(agent)))
    && new Set(value.agents.map(agent => agent.id)).size === value.agents.length
    && value.models.every(item => record(item) && text(item.id) && text(item.provider))
    && new Set(value.models.map(item => item.id)).size === value.models.length;
}
const sameList = (left: unknown, right: string[]) => Array.isArray(left) && left.length === right.length && left.every((value, index) => value === right[index]);
function sameModel(left: Model, right: Model) {
  return left.primary === right.primary && left.fallbacks.length === right.fallbacks.length
    && left.fallbacks.every((value, index) => value === right.fallbacks[index]);
}
// role: en version 2-skrivning (text, verktygsval eller färdigheter). Då gäller inga råd om modeller.
function failure(status?: number, code?: unknown, role = false): Failure {
  let message = 'AI-agenterna kunde inte nås. Försök hämta inställningarna igen.';
  if (status === 401) message = 'Din session har löpt ut. Logga in i Admin igen.';
  else if (status === 403) message = 'Ditt Admin-konto saknar behörighet att ändra AI-agenterna.';
  else if (status === 409) message = 'Inställningarna har ändrats av någon annan. Ditt utkast finns kvar. Hämta aktuella val innan du sparar igen.';
  else if (code === 'openclaw_dashboard_unavailable') message = 'Direktöppningen är inte tillgänglig ännu. Den behöver den uppdaterade Director- och agenttjänsten.';
  else if (code === 'openclaw_admin_not_configured' || code === 'openclaw_admin_device_not_configured') message = 'Administrationen av AI-agenterna är inte konfigurerad ännu.';
  else if (code === 'openclaw_admin_pairing_required') message = 'Anslutningen till AI-agenterna behöver godkännas av en administratör.';
  else if (code === 'openclaw_admin_scope_required') message = 'Anslutningen till AI-agenterna saknar behörighet för modellinställningar.';
  else if (code === 'openclaw_admin_version_mismatch') message = 'Agenttjänstens version stöder inte dessa modellinställningar.';
  else if (code === 'openclaw_admin_rejected') message = 'OpenClaw godtog inte ändringen, så inget sparades. Kontrollera namnen och försök igen.';
  else if (code === 'openclaw_admin_save_uncertain') message = 'Sparandet kunde inte bekräftas. Ditt utkast finns kvar. Hämta aktuella val innan du försöker igen.';
  else if (role && (status === 400 || status === 422)) message = 'Ändringen kunde inte sparas. Ditt utkast finns kvar. Hämta aktuella val och försök igen.';
  else if (status === 422) message = 'Modellen är inte längre tillgänglig. Ditt utkast finns kvar. Hämta aktuella val.';
  else if (status === 400) message = 'Modellvalet kunde inte sparas. Hämta aktuella val och kontrollera modellen.';
  return Object.assign(new Error(message), { status });
}
async function request(method: 'GET' | 'PATCH' | 'POST', signal: AbortSignal, body?: unknown) {
  let response: Response;
  try {
    response = await fetch(labUrl('/api/openclaw/admin'), {
      method, signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]), credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw failure();
  }
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok) throw failure(response.status, record(value) ? value.error ?? value.code : null, record(body) && body.version === 2);
  return value;
}

// What the page may say about the Gateway's running configuration. Only `active` claims that the read
// settings are in use; the key is derived once, so the text and its data-claim cannot drift apart.
export const OPENCLAW_RUNTIME_TEXT = {
  stale: 'De här valen kommer från senaste lyckade hämtningen. Hämta aktuella val för att kontrollera statusen.',
  active: 'AI-agenterna använder de hämtade inställningarna.',
  saved: 'Inställningarna är sparade. AI-agenterna har ännu inte tagit dem i bruk.',
  unknown: 'AI-agenterna är nåbara. Det går inte att bekräfta vilka inställningar som används i körningen.',
} as const;
type RuntimeKey = keyof typeof OPENCLAW_RUNTIME_TEXT;
/** Läget och åtgärderna som en egen vy får (`view`). Logiken, anropen och kontrollerna är komponentens egna. */
export type OpenClawViewState = { data: (Snapshot & { openaiKeyConfigured?: unknown }) | null; drafts: Record<string, string>; busy: string | null; error: string; notice: string; needsRefresh: boolean;
  runtime: RuntimeKey; dirty: boolean; dashboard: boolean; load(): void; save(agent: Agent): void; openDashboard(): void; setDraft(agentId: string, model: string): void; dropDraft(agentId: string): void;
  /** Sparar en rolländring (text, verktygsval eller färdigheter) och läser in läget igen. Bara mot version 2. */
  saveRole(change: OpenClawRoleChange): Promise<OpenClawRoleOutcome>;
  /** Vyn säger om den har osparade rolltexter, så att samma varning gäller som för modellvalen. */
  setRoleDirty(dirty: boolean): void };
/** En agents val i en vy: det valda, om det är ändrat och om Spara får tryckas. Samma villkor som save(). */
export function openClawChoice(state: Pick<OpenClawViewState, 'data' | 'drafts' | 'busy' | 'needsRefresh'>, agent: Agent) {
  const primary = state.drafts[agent.id] ?? agent.model.primary, changed = primary !== agent.model.primary;
  const inCatalog = Boolean(state.data?.models.some(item => item.id === primary));
  return { primary, changed, inCatalog, canSave: changed && inCatalog && !agent.model.fallbacks.includes(primary) && !state.busy && !state.needsRefresh && Boolean(state.data?.gateway.connected) };
}
function runtimeKey(needsRefresh: boolean, applied: boolean | null): RuntimeKey {
  return needsRefresh ? 'stale' : applied === true ? 'active' : applied === false ? 'saved' : 'unknown';
}

export function OpenClawWorkspace({ dashboardUrl,navigation,embedded=false,view }: { dashboardUrl?: unknown;navigation?:{models:string;chat:string;studio:string};embedded?:boolean;
  /** Ritar sidan själv med komponentens läge (nya Admin). Utan den ritas gamla Admins vy. */
  view?:(state:OpenClawViewState)=>ReactNode }) {
  const url = openClawDashboardUrl(dashboardUrl);
  const [data, setData] = useState<Snapshot | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>('load');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [roleDirty, setRoleDirty] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(false);
  const receipt = useRef<Receipt | null>(null);

  function accept(next: Snapshot) {
    setData(next);
    if (receipt.current) {
      const saved = receipt.current;
      const actual = next.agents.find(agent => agent.id === saved.agentId);
      if (!actual || !sameModel(actual.model, saved.model)) {
        setError('Det nya valet kunde inte bekräftas hos AI-agenterna. Ditt utkast finns kvar. Kontrollera aktuella val innan du försöker igen.');
        receipt.current = null;
        setNeedsRefresh(true);
        return;
      }
      setNotice(`${saved.agentId}: ${saved.model.primary} sparad och bekräftad i AI-agenternas inställningar.${saved.restartScheduled ? ' Omstart av agenttjänsten är planerad.' : ''}`);
      receipt.current = null;
    }
    setDrafts(previous => Object.fromEntries(Object.entries(previous).filter(([id, primary]) => {
      const current = next.agents.find(agent => agent.id === id);
      return !current || current.model.primary !== primary;
    })));
    setNeedsRefresh(false);
  }

  async function load() {
    if (controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setBusy('load'); setError(''); setNotice('');
    try {
      const next = await request('GET', active.signal);
      if (!snapshot(next)) throw failure();
      if (alive.current && !active.signal.aborted) accept(next);
    } catch (cause) {
      if (alive.current && !active.signal.aborted) { setError((cause as Error).message); setNeedsRefresh(true); }
    } finally {
      if (controller.current === active) {
        controller.current = null;
        if (alive.current) setBusy(null);
      }
    }
  }

  useEffect(() => {
    alive.current = true;
    void load();
    return () => { alive.current = false; controller.current?.abort(); controller.current = null; };
  }, []);

  const runtime = runtimeKey(needsRefresh, data?.gateway.applied ?? null);
  const changedAgents = data?.agents.filter(agent => (drafts[agent.id] ?? agent.model.primary) !== agent.model.primary) ?? [];
  const dirty = roleDirty || changedAgents.length > 0 || Object.keys(drafts).some(id => !data?.agents.some(agent => agent.id === id));
  const unsaved=useRef(false);unsaved.current=dirty;
  useEffect(()=>{
    const owner=studioHistory(window),canLeave=()=>!unsaved.current&&!controller.current;
    const release=owner.guardTraversal(canLeave);
    const guard=(event:Event)=>{if(!canLeave())event.preventDefault();};
    window.addEventListener('studio:before-navigate',guard);
    return()=>{release();window.removeEventListener('studio:before-navigate',guard);};
  },[]);
  useEffect(() => {
    if (!dirty&&!busy) return;
    const warn = (event: BeforeUnloadEvent) => {if(unsaved.current||controller.current){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty,busy]);

  async function save(agent: Agent) {
    const primary = drafts[agent.id];
    if (!data || !data.gateway.connected || needsRefresh || controller.current || !primary
      || primary === agent.model.primary || agent.model.fallbacks.includes(primary) || !data.models.some(item => item.id === primary)) return;
    const active = new AbortController();
    controller.current = active;
    setBusy(agent.id); setError(''); setNotice('');
    const intended = { primary, fallbacks: [...agent.model.fallbacks] };
    try {
      const result = await request('PATCH', active.signal, { version: 1, baseHash: data.baseHash, agentId: agent.id, model: intended });
      if (!record(result) || result.saved !== true || !text(result.baseHash) || result.agentId !== agent.id
        || !model(result.model) || !sameModel(result.model, intended) || typeof result.restartScheduled !== 'boolean' || !text(result.verifiedAt)) throw failure();
      if (!alive.current || active.signal.aborted) return;
      receipt.current = { agentId: agent.id, model: intended, restartScheduled: result.restartScheduled, verifiedAt: result.verifiedAt };
      setNeedsRefresh(true);
      const next = await request('GET', active.signal);
      if (!snapshot(next)) throw failure();
      if (alive.current && !active.signal.aborted) accept(next);
    } catch (cause) {
      if (alive.current && !active.signal.aborted) {
        setNeedsRefresh(true);
        setError(receipt.current
          ? 'AI-agenterna tog emot ändringen, men återläsningen misslyckades. Ditt utkast finns kvar. Hämta aktuella val för att bekräfta resultatet.'
          : (cause as Error).message);
      }
    } finally {
      if (controller.current === active) {
        controller.current = null;
        if (alive.current) setBusy(null);
      }
    }
  }

  // En rolländring i taget, med samma lås som modellvalen. Kvittot måste stämma med det som skickades och
  // återläsningen visa det sparade, annars står ändringen som obekräftad och utkastet finns kvar.
  async function saveRole(change: OpenClawRoleChange): Promise<OpenClawRoleOutcome> {
    if (!data || data.version !== 2 || needsRefresh || controller.current) return { ok: false, conflict: false };
    const active = new AbortController();
    controller.current = active;
    setBusy(`role:${change.agentId}:${change.kind === 'file' ? change.name : change.kind}`); setError(''); setNotice('');
    let received = false;
    try {
      const result = await request('PATCH', active.signal, change);
      if (!record(result) || result.saved !== true || result.version !== 2 || result.kind !== change.kind || result.agentId !== change.agentId
        || (change.kind === 'file' ? result.name !== change.name || !text(result.hash) : change.kind === 'tools' ? result.choice !== change.choice
          : !sameList(result.skills, change.skills))) throw failure(503, 'openclaw_admin_save_uncertain');
      received = true;
      const savedHash = result.hash, restart = result.restartScheduled === true;
      if (!alive.current || active.signal.aborted) return { ok: false, conflict: false };
      setNeedsRefresh(true);
      const next = await request('GET', active.signal);
      if (!snapshot(next)) throw failure();
      if (!alive.current || active.signal.aborted) return { ok: false, conflict: false };
      const agent = next.agents.find(item => item.id === change.agentId);
      const confirmed = change.kind === 'file' ? agent?.files?.some(file => file.name === change.name && file.hash === savedHash)
        : change.kind === 'tools' ? agent?.tools?.choice === change.choice
          : sameList(agent?.skills, change.skills);
      accept(next);
      if (!confirmed) {
        setNeedsRefresh(true);
        setError('Ändringen kunde inte bekräftas hos AI-agenterna. Ditt utkast finns kvar. Läs in igen och kontrollera innan du försöker igen.');
        return { ok: false, conflict: false };
      }
      setNotice(`Sparat och kontrollerat hos AI-agenterna.${restart ? ' Omstart av agenttjänsten är planerad.' : ''}`);
      return { ok: true };
    } catch (cause) {
      const status = (cause as Failure).status;
      if (alive.current && !active.signal.aborted) {
        // Ett avvisat val (400, 422) lämnar läget som det var; allt annat kräver en ny läsning.
        if (received || ![400, 422].includes(status ?? 0)) setNeedsRefresh(true);
        setError(received ? 'AI-agenterna tog emot ändringen, men återläsningen misslyckades. Ditt utkast finns kvar. Läs in igen för att bekräfta resultatet.'
          : (cause as Error).message);
      }
      return { ok: false, conflict: status === 409 };
    } finally {
      if (controller.current === active) {
        controller.current = null;
        if (alive.current) setBusy(null);
      }
    }
  }

  async function openDashboard() {
    if (!url || controller.current) return;
    const active = new AbortController(); controller.current=active;
    const startedAt = performance.now();
    setBusy('dashboard'); setError(''); setNotice('');
    try {
      const result = await request('POST',active.signal,{version:1,action:'dashboard.open'});
      // The server validates absolute expiry; browser wall-clock skew must not
      // reject a fresh link. Subtract the whole request duration conservatively.
      if (!record(result) || typeof result.browserUrl !== 'string' || !Number.isSafeInteger(result.expiresAtMs)
        || typeof result.remainingLifetimeMs !== 'number' || !Number.isSafeInteger(result.remainingLifetimeMs)
        || result.remainingLifetimeMs <= performance.now()-startedAt || result.remainingLifetimeMs > 600000) throw failure();
      const target = new URL(result.browserUrl), fragment=new URLSearchParams(target.hash.slice(1));
      if (target.origin+target.pathname !== url || target.username || target.password || target.search
        || fragment.size !== 3 || fragment.get('bootstrapProfile') !== 'owner'
        || fragment.get('gatewayUrl') !== url.replace('https:','wss:').replace(/\/$/,'')
        || !/^[a-zA-Z0-9_-]{32,256}$/.test(fragment.get('bootstrapToken') || '')) throw failure();
      if (alive.current && !active.signal.aborted) {
        // The verified handoff may leave a clean page; unsaved model drafts still warn.
        controller.current=null;setBusy(null);window.location.assign(target.href);
      }
    } catch(cause) { if(alive.current && !active.signal.aborted) setError((cause as Error).message); }
    finally { if(controller.current===active) { controller.current=null; if(alive.current)setBusy(null); } }
  }

  function undoAll() {
    setDrafts({});
    setNotice('');
  }
  if (view) return view({ data, drafts, busy, error, notice, needsRefresh, runtime, dirty, dashboard: Boolean(url), load: () => void load(), save: agent => void save(agent), openDashboard: () => void openDashboard(),
    saveRole, setRoleDirty: next => setRoleDirty(previous => previous === next ? previous : next),
    setDraft: (agentId, next) => { setDrafts(previous => ({ ...previous, [agentId]: next })); setNotice(''); },
    dropDraft: agentId => { setDrafts(previous => { const next = { ...previous }; delete next[agentId]; return next; }); setNotice(''); } });
  const Shell = embedded ? 'section' : 'main';
  const intro = 'Välj modell och spara en agent i taget. Du använder din Admin-inloggning.';
  // Embedded, this is a section under System's page template (R6): no second heading and no own primary;
  // reading the current choices again is a secondary action (R1).
  return <Shell id="main-content" className={styles.shell} aria-label={embedded ? 'AI-agenternas modeller' : undefined}>
    {embedded ? <div className={styles.lead}>{intro}</div> : <PageTemplate eyebrow="System" title="Systeminställningar" intro={intro} />}
    <div className={styles.headerActions}><button className="sg-btn sg-btn-secondary" type="button" data-action="reload" disabled={!!busy} onClick={() => void load()}>Hämta aktuella val</button></div>
    <div className={styles.feedback} aria-live="polite">
      {busy === 'load' && <p role="status">Hämtar AI-agenternas inställningar…</p>}
      {busy === 'dashboard' && <p role="status">Öppnar AI-agenternas egen dashboard…</p>}
      {busy && !['load','dashboard'].includes(busy) && <p role="status">Sparar och kontrollerar modellvalet…</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
    {data && <section className={styles.panel} aria-labelledby="agent-models">
      <div className={styles.panelHeading}><h2 id="agent-models">Registrerade agentroller</h2><span>{dirty ? 'Osparade ändringar' : 'Senast hämtade val'}</span></div>
      <p className={styles.runtimeState} data-runtime-state={needsRefresh ? 'stale' : String(data.gateway.applied)} data-claim={runtime === 'active' ? 'active' : undefined}>{OPENCLAW_RUNTIME_TEXT[runtime]}</p>
      <p>Rollerna har olika uppgifter och kan dela modell. Listan visar konfiguration, inte att alla körs just nu. Tal kan välja en annan modell för ett enskilt anrop.</p>
      {data.agents.length === 0 && <p className={styles.empty}>Inga AI-agenter kunde läsas.</p>}
      {data.agents.map(agent => {
        const primary = drafts[agent.id] ?? agent.model.primary;
        const changed = primary !== agent.model.primary;
        const inCatalog = data.models.some(item => item.id === primary);
        return <article key={agent.id} className={styles.agent} aria-labelledby={`agent-${agent.id}`}>
          <div className={styles.identity}><h3 className={styles.modelName} id={`agent-${agent.id}`}>{agent.id}</h3><p>{({
              'croupier-director':'Presentationsråd vid spelhändelser när rådgivning är aktiverad.',
              'croupier-chat':'Äldre frågechatt om det sparade projektet.',
              'croupier-operator':'Administrationsagent i AI-agenternas egen dashboard.',
              'croupier-speech':'Produktens taltext; modell kan väljas separat per anrop.',
            } as Record<string,string>)[agent.id] ?? 'Registrerad agentroll.'}</p><p>Aktuell: <code>{agent.model.primary}</code></p>
            {agent.model.fallbacks.length > 0 && <details className={styles.details}><summary>Reservmodeller · {agent.model.fallbacks.length}</summary><p>Behålls när du sparar.</p><ol>{agent.model.fallbacks.map((fallback, index) => <li key={`${index}-${fallback}`}><code>{fallback}</code></li>)}</ol></details>}
          </div>
          <label className={styles.field}>Modell för {agent.id}
            <select value={primary} disabled={!!busy || !data.gateway.connected} onChange={event => {
              const next = event.target.value;
              setDrafts(previous => ({ ...previous, [agent.id]: next })); setNotice('');
            }}>
              {!inCatalog && <option value={primary} disabled>{primary} (nuvarande, saknas i modellistan)</option>}
              {data.models.map(item => <option key={item.id} value={item.id} disabled={agent.model.fallbacks.includes(item.id)}>{item.id} · {item.provider}{agent.model.fallbacks.includes(item.id) ? ' (reservmodell)' : ''}</option>)}
            </select>
            {changed && <span className={styles.draft}>Nytt val: <code>{primary}</code></span>}
          </label>
          <div className={styles.actions}>
            <button className="sg-btn sg-btn-secondary" type="button" data-action="save" aria-label={`Spara modell för ${agent.id}`} disabled={!changed || !inCatalog || agent.model.fallbacks.includes(primary) || !!busy || needsRefresh || !data.gateway.connected} onClick={() => void save(agent)}>{busy === agent.id ? 'Sparar…' : 'Spara'}</button>
            {changed && <button className={styles.secondary} type="button" data-action="reset" disabled={!!busy} aria-label={`Återställ modell för ${agent.id}`} onClick={() => {
              setDrafts(previous => { const next = { ...previous }; delete next[agent.id]; return next; }); setNotice('');
            }}>Återställ</button>}
          </div>
        </article>;
      })}
      {Object.entries(drafts).filter(([id]) => !data.agents.some(agent => agent.id === id)).map(([id, primary]) => <div className={styles.orphan} key={id} data-orphan={id}>
        <p role="alert">{id} finns inte längre i de hämtade inställningarna. Ditt osparade val är <code>{primary}</code>.</p>
        <button className={styles.secondary} data-action="discard" disabled={!!busy} type="button" onClick={() => setDrafts(previous => { const next = { ...previous }; delete next[id]; return next; })}>Ta bort utkast för {id}</button>
      </div>)}
    </section>}
    <section className={styles.advanced} aria-labelledby="openclaw-advanced">
      <div><h2 id="openclaw-advanced">Fler inställningar</h2><p>Agentchatt, sessioner och avancerade inställningar finns i AI-agenternas egen dashboard.</p></div>
      {url ? <button type="button" className={styles.secondary} data-action="open-dashboard" disabled={!!busy || dirty} onClick={() => void openDashboard()}>Öppna AI-agenternas egen dashboard ↗</button>
        : <p role="alert">Dashboardadressen är ogiltig.</p>}
      <p className={styles.advancedNote}>Din nivå 1-inloggning öppnar dashboarden utan lösenord eller terminalkommando. Dashboarden skapar en egen webbläsarsession som finns kvar när du loggar ut från sajten. Ändra dealerns klipp och regler under <a href={navigation?.studio??labUrl('/admin/dealers')}>Dealers</a>.</p>
    </section>
    {changedAgents.length > 0 && <div className="sg-unsaved" role="status">
      <p>Osparade modellval: {changedAgents.length}. Spara varje agent på dess rad.</p>
      <div className="sg-unsaved-actions"><button className="sg-btn sg-btn-ghost" type="button" data-action="undo-all" disabled={!!busy} onClick={undoAll}>Ångra alla</button></div>
    </div>}
  </Shell>;
}
