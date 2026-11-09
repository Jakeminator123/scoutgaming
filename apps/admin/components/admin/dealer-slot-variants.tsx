'use client';

// Varianter och grundloopar i facket till höger på dealerns sida Klipp. Varianter: alternativa tagningar som spelet kan
// välja i stället för standardklippet, och hur de väljs (Slump, Regler, OpenClaw). Grundloopar: vilans loopklipp med
// andel och huvudklipp. Varje ändring sparas direkt; spelborden får den med Spara och publicera. Logiken ligger i
// dealer-slot-variants.mjs.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createStudioClient, type ClipSlot, type VideoInventory } from './lib/admin-client.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { CHAT_PHRASE_MAX } from './lib/clip-policy.mjs';
import { Badge, Btn, Note } from '../portal/ui';
import { saveErrorText, type SlotBank } from './dealer-slot.mjs';
import { PRIORITY_LIMITS, VARIANT_WAYS, baseLoopBlocker, baseLoops, takeVariantState, variantConditions, variantErrorText, variantPhrase, variantWayText,
  withBaseLoop, withBaseWeight, withMainLoop, withSlotVariant, withVariantPhrase, withVariantPolicy, withoutBaseLoop, withoutSlotVariant } from './dealer-slot-variants.mjs';
import './dealer-clip-rule.css';

const client = createStudioClient();

type Shared = { project: StudioProject; inventory: VideoInventory; dealerId: string; slot: ClipSlot;
  /** Rutan tar inga ändringar just nu (en annan sparning eller en publicering pågår). */
  disabled: boolean;
  /** Håller facket och sidan upptagna tills frigöraren anropas. */
  hold: () => () => void;
  /** Får det sparade projektet, också om rutan hunnit stängas. */
  onProject: (project: StudioProject) => void;
  /** Tagningarnas namn i facket (videoId → namn), som listan visar dem. */
  names: Map<string, string> };

const errorText = (cause: unknown) => (cause as { statusCode?: number })?.statusCode ? saveErrorText(cause) : variantErrorText(cause);

/** En sparning i taget: räknar fram projektet, sparar det och lämnar det till sidan. Avbryts inte när rutan stängs. */
function useSave({ hold, onProject }: Pick<Shared, 'hold' | 'onProject'>) {
  const [working, setWorking] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
  const latest = useRef({ hold, onProject }), running = useRef(false); latest.current = { hold, onProject };
  async function save(change: () => StudioProject | Promise<StudioProject>, done: string) {
    if (running.current) return false;
    running.current = true; setWorking(true); setError(''); setNotice('');
    const release = latest.current.hold();
    try {
      const next = await change();
      latest.current.onProject(await client.save(next));
      setNotice(`${done} Spara och publicera när spelborden ska få det.`);
      return true;
    } catch (cause) { setError(errorText(cause)); return false; }
    finally { release(); running.current = false; setWorking(false); }
  }
  return { save, working, notice, error, clear: () => { setNotice(''); setError(''); } };
}

/** Ett heltal som sparas när fältet lämnas eller med Enter, inte för varje tangent. Sparas det inte visar fältet det sparade igen. */
function NumberField({ id, label, value, min, max, disabled, onCommit }: { id: string; label: string; value: number; min: number; max: number; disabled: boolean; onCommit: (value: number) => Promise<boolean> }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => {
    const next = Number(text);
    if (!Number.isInteger(next) || next === value) { setText(String(value)); return; }
    void onCommit(next).then(saved => { if (!saved) setText(String(value)); });
  };
  return <label className="small clip-variant-number" htmlFor={id}>{label}{' '}
    <input id={id} className="input" type="number" inputMode="numeric" min={min} max={max} step={1} value={text} disabled={disabled}
      onChange={event => setText(event.target.value)} onBlur={commit} onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') commit(); }} /></label>;
}

/** Den valda tagningen som variant i ett fack (giv, vända kort, tal): lägga till, hur den väljs, villkor och fras. */
export function SlotVariant({ project, inventory, dealerId, slot, takeId, bank, disabled, hold, onProject, names }: Shared & { takeId: string; bank: SlotBank }) {
  const state = takeVariantState(project, inventory, dealerId, slot, takeId, bank);
  const { save, working, notice, error } = useSave({ hold, onProject });
  const key = state.kind === 'variant' ? state.row.key : '';
  const savedPhrase = key && state.variants.kind === 'line' ? variantPhrase(project, inventory, dealerId, slot, key) : '';
  const [phrase, setPhrase] = useState(savedPhrase);
  useEffect(() => { setPhrase(savedPhrase); }, [savedPhrase]);
  if (state.kind === 'none' || state.kind === 'bank') return state.text ? <p className="small muted clip-rule-note">{state.text}</p> : null;
  const off = disabled || working, count = state.variants.rows.length;
  const others = state.variants.rows.map(row => `${names.get(row.videoId) ?? 'Tagning'} (${variantWayText(row.selection)})`).join(', ');
  const status = <>{working ? <p className="small muted" role="status">Sparar…</p> : null}
    {notice ? <p className="small" role="status">{notice}</p> : null}
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}</>;

  if (state.kind === 'standard') return <section className="clip-rule" aria-label="Varianter">
    <h4>Varianter <span className="muted">{count}</span></h4>
    <p className="small muted">{count ? `Spelet kan välja ${count === 1 ? 'en variant' : 'varianterna'} i stället för standardklippet: ${others}.`
      : 'Facket har bara standardklippet. Välj en annan tagning och lägg till den som variant, så kan spelet växla mellan dem.'}</p>
  </section>;

  if (state.kind === 'candidate') return <section className="clip-rule" aria-label="Varianter">
    <h4>Varianter <span className="muted">{count}</span></h4>
    <p className="small muted">Lägg till tagningen som variant, så kan spelet välja den i stället för standardklippet. Den spelas på Slump tills du väljer annat.</p>
    <div className="actions"><Btn small disabled={off} onClick={() => void save(() => withSlotVariant(project, inventory, dealerId, slot, takeId, bank), 'Tagningen är en variant.')}>Lägg till som variant</Btn></div>
    {status}
  </section>;

  if (state.kind !== 'variant') return null;
  const row = state.row, name = `variant-${row.key}`, line = state.variants.kind === 'line';
  const edit = (patch: Parameters<typeof withVariantPolicy>[5], done: string) => save(() => withVariantPolicy(project, inventory, dealerId, slot, row.key, patch), done);
  const conditions = variantConditions(project, row);
  return <section className="clip-rule" aria-label="Variant">
    <h4>Variant <Badge tone={Object.values(row.selection).some(Boolean) ? 'ok' : ''}>{variantWayText(row.selection)}</Badge></h4>
    <fieldset className="clip-rule-choices" disabled={off}>
      <legend className="small">Hur väljs varianten?</legend>
      {VARIANT_WAYS.map(way => <label key={way.id} className="clip-rule-choice">
        <input type="checkbox" name={name} checked={row.selection[way.id as keyof typeof row.selection]}
          onChange={event => void edit({ selection: { ...row.selection, [way.id]: event.target.checked } }, `${way.label} är ${event.target.checked ? 'på' : 'av'}.`)} />
        <span><strong>{way.label}</strong><span className="small muted"> · {way.hint}</span></span>
      </label>)}
    </fieldset>
    {!Object.values(row.selection).some(Boolean) ? <p className="small muted">Inget valt: varianten spelas bara när du provar den. Standardklippet spelas annars.</p> : null}
    <details className="clip-variant-more"><summary className="small">Prioritet och villkor</summary>
      <p className="small muted">Stämmer flera varianter väljs den med högst prioritet. Med Regler måste alla ikryssade villkor stämma.</p>
      <NumberField id={`${name}-prio`} label="Prioritet" value={row.priority} min={PRIORITY_LIMITS.min} max={PRIORITY_LIMITS.max} disabled={off}
        onCommit={priority => edit({ priority }, 'Prioriteten är sparad.')} />
      {conditions.length ? <fieldset className="clip-rule-choices" disabled={off}><legend className="small">Villkor</legend>
        {conditions.map(item => <label key={item.id} className="clip-rule-choice">
          <input type="checkbox" checked={item.checked} disabled={item.locked}
            onChange={event => void edit({ triggerIds: event.target.checked ? [...row.triggerIds, item.id] : row.triggerIds.filter((id: string) => id !== item.id) }, 'Villkoren är sparade.')} />
          <span>{item.label}{item.locked ? <span className="small muted"> · håller varianten i det här facket</span> : null}</span>
        </label>)}</fieldset> : <p className="small muted">Inga villkor finns att välja.</p>}
    </details>
    {line ? <div className="field"><label htmlFor={`${name}-sager`}>Spelaren säger <span className="muted">(frivilligt)</span></label>
      <input id={`${name}-sager`} className="input" value={phrase} maxLength={CHAT_PHRASE_MAX} disabled={off} placeholder="Snyggt spelat" onChange={event => setPhrase(event.target.value)} />
      <span className="hint">Skriver spelaren de orden i chatten kan OpenClaw välja varianten direkt.</span>
      {phrase.trim() !== savedPhrase ? <div className="actions"><Btn small disabled={off} onClick={() => void save(() => withVariantPhrase(project, inventory, dealerId, slot, row.key, phrase), phrase.trim() ? 'Frasen är sparad.' : 'Frasen är borttagen.')}>{phrase.trim() ? 'Spara frasen' : 'Ta bort frasen'}</Btn></div> : null}
    </div> : null}
    {line ? <div className="actions"><Btn small tone="ghost" disabled={off} onClick={() => void save(() => withoutSlotVariant(project, inventory, dealerId, slot, row.key), 'Tagningen är inte längre en variant.')}>Ta bort som variant</Btn></div>
      : <p className="small muted">Fackets varianter är fasta; bara hur de väljs går att ändra.</p>}
    {status}
  </section>;
}

/** Vilans grundloopar: andel, huvudklipp, ta bort, och den valda tagningen som ny grundloop. */
export function BaseLoops({ project, inventory, dealerId, slot, takeId, disabled, hold, onProject, names }: Shared & { takeId: string }) {
  const loops = baseLoops(project, inventory, dealerId, slot);
  const { save, working, notice, error } = useSave({ hold, onProject });
  if (!loops.available) return null;
  const off = disabled || working, several = loops.rows.length > 1, name = (id: string) => names.get(id) ?? 'Grundloop';
  const inLoops = loops.rows.some(row => row.videoId === takeId), blocker = takeId && !inLoops ? baseLoopBlocker(project, inventory, dealerId, slot, takeId) : '';
  return <section className="clip-rule" aria-label="Grundloopar">
    <h4>Grundloopar <span className="muted">{loops.rows.length}</span></h4>
    <p className="small muted">{several ? 'Looparna turas om efter sin andel när inget annat spelas. Huvudklippet är det lobbybilden och standarden utgår från.'
      : 'Loopar hela tiden när inget annat spelas. Lägg till fler så turas de om.'}</p>
    <ul className="clip-variant-loops">{loops.rows.map(row => <li key={row.videoId}>
      <span className="clip-take-name">{name(row.videoId)}</span>
      {row.main ? <Badge tone="ok">Huvudklipp</Badge> : <Btn small tone="ghost" disabled={off} onClick={() => void save(() => withMainLoop(project, inventory, dealerId, slot, row.videoId), `${name(row.videoId)} är huvudklipp.`)}>Gör till huvudklipp</Btn>}
      {several ? <NumberField id={`loop-${row.videoId}`} label="Andel %" value={row.weight} min={1} max={100 - loops.rows.length + 1} disabled={off}
        onCommit={weight => save(() => withBaseWeight(project, inventory, dealerId, slot, row.videoId, weight), 'Andelarna är sparade.')} /> : <span className="small muted">100 %</span>}
      {several ? <Btn small tone="ghost" disabled={off} onClick={() => void save(() => withoutBaseLoop(project, inventory, dealerId, slot, row.videoId), `${name(row.videoId)} är borttagen ur grundlooparna.`)}>Ta bort</Btn> : null}
    </li>)}</ul>
    {takeId && !inLoops ? <div className="actions"><Btn small disabled={off || Boolean(blocker)}
      onClick={() => void save(() => withBaseLoop({ project, inventory, dealerId, slot, videoId: takeId }), 'Tagningen är en grundloop.')}>Lägg till som grundloop</Btn></div> : null}
    {blocker ? <p className="small muted">{blocker}</p> : null}
    {working ? <p className="small muted" role="status">Sparar…</p> : null}
    {notice ? <p className="small" role="status">{notice}</p> : null}
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
  </section>;
}
