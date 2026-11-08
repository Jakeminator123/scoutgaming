'use client';

// Körregeln för den valda tagningen i vilofacket: Av, Ibland, Vid spelhändelse, OpenClaw och, för en dealer med
// vilosekvens, I vilosekvensen. Ett val sparas direkt (OpenClaw när texten sparas); spelborden får det när någon
// trycker Spara och publicera. Logiken ligger i dealer-clip-rule.mjs.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createStudioClient, type ClipSlot, type VideoInventory } from '../../client/admin/lib/connected-studio.mjs';
import type { StudioProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import type { IdleVariantUse } from '../../../../packages/presentation/runtime/idle-policy.mjs';
import { Btn, Note } from '../portal/ui';
import { CHAT_PHRASE_MAX, CLIP_EVENTS, CLIP_RATES, IDLE_DESCRIPTION_MAX, clipRuleState, everyText, saveClipRule, type ClipRuleChange } from './dealer-clip-rule.mjs';
import { saveErrorText } from './dealer-slot.mjs';
import './dealer-clip-rule.css';

const client = createStudioClient();

type Props = { project: StudioProject; inventory: VideoInventory; dealerId: string; slot: ClipSlot; videoId: string;
  /** Rutan tar inga ändringar just nu (en annan sparning eller en publicering pågår). */
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onProject: (project: StudioProject) => void };

export function DealerClipRule({ project, inventory, dealerId, slot, videoId, disabled, onBusyChange, onProject }: Props) {
  const state = useMemo(() => clipRuleState(project, inventory, dealerId, slot, videoId), [project, inventory, dealerId, slot, videoId]);
  const saved = state.kind === 'variant' || state.kind === 'outside' ? state : null;
  const [pick, setPick] = useState<IdleVariantUse | ''>(''), [working, setWorking] = useState(false), [notice, setNotice] = useState(''), [error, setError] = useState('');
  const [text, setText] = useState(saved?.description ?? ''), [phrase, setPhrase] = useState(saved?.phrase ?? '');
  const abort = useRef<AbortController | null>(null), busyRef = useRef(onBusyChange); busyRef.current = onBusyChange;
  useEffect(() => () => { if (abort.current) { abort.current.abort(); busyRef.current(false); } }, []);
  if (!saved) return state.text ? <p className="small muted clip-rule-note">{state.text}</p> : null;

  const off = disabled || working;
  const selected = pick || saved.use;
  const hint = saved.choices.find(row => row.id === selected && !row.blocked)?.hint ?? '';
  const name = `klipp-regel-${videoId}`;
  async function save(change: ClipRuleChange) {
    if (off) return;
    const controller = new AbortController(); abort.current = controller;
    setPick(change.use); setWorking(true); setError(''); setNotice(''); busyRef.current(true);
    try {
      const next = await saveClipRule({ client, project, inventory, dealerId, slot, videoId, change, signal: controller.signal });
      if (controller.signal.aborted) return;
      onProject(next); setNotice('Körregeln är sparad. Spara och publicera när spelborden ska få den.');
    } catch (cause) { if (!controller.signal.aborted) setError(saveErrorText(cause)); }
    finally { if (abort.current === controller) { abort.current = null; setPick(''); setWorking(false); busyRef.current(false); } }
  }
  // OpenClaw sparas först med texten; övriga val sparas direkt.
  const choose = (use: IdleVariantUse) => { setError(''); setNotice(''); if (use === 'openclaw' && saved.use !== 'openclaw') setPick('openclaw'); else if (use !== saved.use) void save({ use }); else setPick(''); };
  const textChanged = text.trim() !== saved.description.trim() || phrase.trim() !== saved.phrase;

  return <section className="clip-rule" aria-label="Körregel">
    <h4>Körregel</h4>
    {saved.text ? <p className="small muted">{saved.text}</p> : null}
    <fieldset className="clip-rule-choices" disabled={off}>
      <legend className="sr-only">Hur klippet spelas</legend>
      {saved.choices.map(choice => <label key={choice.id} className="clip-rule-choice">
        <input type="radio" name={name} value={choice.id} checked={selected === choice.id} disabled={Boolean(choice.blocked)} onChange={() => choose(choice.id)} />
        <span><strong>{choice.label}</strong>{choice.blocked ? <span className="small muted"> · {choice.blocked}</span> : null}</span>
      </label>)}
    </fieldset>
    {hint ? <p className="small muted">{hint}</p> : null}
    {selected === 'automatic' && saved.use === 'automatic' ? <fieldset className="clip-rule-choices is-row" disabled={off}>
      <legend className="small">Hur ofta</legend>
      {CLIP_RATES.map(rate => <label key={rate.id} className="clip-rule-choice">
        <input type="radio" name={`${name}-ofta`} value={rate.id} checked={saved.rate === rate.id} onChange={() => void save({ use: 'automatic', rate: rate.id })} />
        <span><strong>{rate.label}</strong><span className="small muted"> · {everyText(rate.everyMs)}</span></span>
      </label>)}
      {!saved.rate && saved.everyMs ? <p className="small muted">Nu ungefär {everyText(saved.everyMs)}.</p> : null}
    </fieldset> : null}
    {selected === 'rules' && saved.use === 'rules' ? <div className="field"><label htmlFor={`${name}-handelse`}>Spelhändelse</label>
      <select id={`${name}-handelse`} className="input" value={saved.event} disabled={off} onChange={event => void save({ use: 'rules', event: event.target.value })}>
        {!saved.event ? <option value="">Egna villkor</option> : null}
        {CLIP_EVENTS.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
      </select></div> : null}
    {selected === 'openclaw' ? <div className="clip-rule-openclaw">
      <div className="field"><label htmlFor={`${name}-visar`}>Vad klippet visar</label>
        <input id={`${name}-visar`} className="input" value={text} maxLength={IDLE_DESCRIPTION_MAX} disabled={off} placeholder="Ler och nickar vid en vänlig hälsning. Inte vid förlust."
          onChange={event => setText(event.target.value)} />
        <span className="hint">Vad klippet visar och när det passar, högst {IDLE_DESCRIPTION_MAX} tecken. Utan texten väljer OpenClaw inte klippet.</span></div>
      <div className="field"><label htmlFor={`${name}-sager`}>Spelaren säger <span className="muted">(frivilligt)</span></label>
        <input id={`${name}-sager`} className="input" value={phrase} maxLength={CHAT_PHRASE_MAX} disabled={off || Boolean(saved.phraseBlocked)} placeholder="Snyggt spelat"
          onChange={event => setPhrase(event.target.value)} />
        <span className="hint">{saved.phraseBlocked || 'Skriver spelaren de orden i chatten spelas klippet direkt.'}</span></div>
      <div className="actions">
        <Btn small tone="primary" disabled={off || !text.trim() || (saved.use === 'openclaw' && !textChanged)}
          onClick={() => void save({ use: 'openclaw', description: text, ...(saved.phraseBlocked ? {} : { phrase }) })}>{saved.use === 'openclaw' ? 'Spara texten' : 'Spara OpenClaw'}</Btn>
      </div>
    </div> : null}
    {working ? <p className="small muted" role="status">Sparar körregeln…</p> : null}
    {notice ? <p className="small" role="status">{notice}</p> : null}
    {error ? <Note tone="danger" role="alert">{error}</Note> : null}
  </section>;
}
