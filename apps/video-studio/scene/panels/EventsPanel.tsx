'use client';
// Händelsekatalogen (Palmas 25 händelser): prova en händelse, välj vilka automatiken blandar och i vilket
// tempo. OpenClaw-valen är lokala och märkta EJ INKOPPLAT (README §8).
import { useState } from 'react';
import type { BackgroundDoc } from '../../lib/coordinates/types.mjs';
import { LOUNGE_EVENTS } from '../events.mjs';

export type EventSettings = { auto: boolean; pace: 'calm' | 'normal' | 'demo'; ids: string[] };
export function EventsPanel({ background, settings, onSettings, onPlay, current }: { background: BackgroundDoc | null; settings: EventSettings; onSettings: (value: EventSettings) => void; onPlay: (id: string) => void; current: string | null }) {
  const [openClaw, setOpenClaw] = useState<string[]>([]);
  const supported = new Set(background?.events ?? []);
  const label = (id: string, fallback: string) => background?.eventLabels?.[id] ?? fallback;
  const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
  return <details className="vs-panel vs-events">
    <summary>Händelser · {settings.ids.length} i automatiken{current ? ` · spelar ${label(current, current)}` : ''}</summary>
    {!supported.size && <p className="vs-empty">Bakgrunden har inga ankare för händelser.</p>}
    {supported.size > 0 && <>
      <div className="vs-actions">
        <label className="vs-check"><input type="checkbox" checked={settings.auto} onChange={event => onSettings({ ...settings, auto: event.target.checked })} /> Automatik</label>
        <label className="vs-field"><span>Tempo</span><select value={settings.pace} onChange={event => onSettings({ ...settings, pace: event.target.value as EventSettings['pace'] })}>
          <option value="calm">Lugnt · 35–70 s paus</option><option value="normal">Normalt · 20–45 s paus</option><option value="demo">Demo · 2 s paus</option>
        </select></label>
        <button type="button" className="vs-button" onClick={() => onSettings({ ...settings, ids: LOUNGE_EVENTS.filter(e => supported.has(e.id)).map(e => e.id) })}>Alla</button>
        <button type="button" className="vs-button" onClick={() => onSettings({ ...settings, ids: [] })}>Inga</button>
      </div>
      <p className="vs-note"><strong>OpenClaw · EJ INKOPPLAT.</strong> Markeringarna är ett lokalt förslag och startar ingen anslutning.</p>
      <table className="vs-table vs-events-table">
        <thead><tr><th scope="col">Händelse</th><th scope="col">Prova</th><th scope="col">Automatik</th><th scope="col">OpenClaw</th></tr></thead>
        <tbody>{LOUNGE_EVENTS.filter(e => supported.has(e.id)).map(e => <tr key={e.id}>
          <th scope="row">{label(e.id, e.label)}</th>
          <td><button type="button" className="vs-button vs-small" onClick={() => onPlay(e.id)} aria-label={`Spela ${label(e.id, e.label)}`}>Spela</button></td>
          <td><input type="checkbox" aria-label={`${label(e.id, e.label)} i automatiken`} checked={settings.ids.includes(e.id)} onChange={() => onSettings({ ...settings, ids: toggle(settings.ids, e.id) })} /></td>
          <td><input type="checkbox" aria-label={`${label(e.id, e.label)} för OpenClaw, ej inkopplat`} checked={openClaw.includes(e.id)} onChange={() => setOpenClaw(ids => toggle(ids, e.id))} /></td>
        </tr>)}</tbody>
      </table>
    </>}
  </details>;
}
