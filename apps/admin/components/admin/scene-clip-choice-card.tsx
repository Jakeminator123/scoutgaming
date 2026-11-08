'use client';

// Klippval på scenens sida: fyra lägen för hur spelet väljer dealerns klipp, och Mer med varje fas för sig.
// Logiken ligger i scene-clip-choice.mjs; valet ändrar bara sidans utkast och sparas med scenens Spara.
import { useState } from 'react';
import type { StudioLane } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { Badge, Btn, Card } from '../portal/ui';
import { Pick } from './new-table-button';
import { CLIP_CHOICES, CLIP_PHASES, MIXED, PHASE_LABELS, clipChoiceLabel, clipChoiceOf, phaseModeOf, phaseOptions, phaseSummary, withClipChoice, withPhaseMode, type ClipPhase } from './scene-clip-choice.mjs';

export function SceneClipChoice({ lane, tables, disabled, onChange }: { lane: StudioLane; tables: number; disabled: boolean; onChange: (lane: StudioLane) => void }) {
  const [more, setMore] = useState(false);
  const choice = clipChoiceOf(lane), about = CLIP_CHOICES.find(row => row.id === choice)?.about;
  const who = tables ? `Gäller alla ${tables === 1 ? 'spelbord' : `${tables} spelbord`} som använder scenen. Spara överst; spelborden får ändringen när de publiceras.`
    : 'Gäller alla spelbord som använder scenen. Inget spelbord använder den nu.';
  return <Card title="Klippval" aside={<Badge tone={choice === MIXED ? 'warn' : ''}>{clipChoiceLabel(choice)}</Badge>}>
    <div className="stack">
      <p className="small muted">Hur spelet väljer dealerns klipp i vila, giv, visa kort och tal.</p>
      <div className="seg" role="group" aria-label="Klippval">{CLIP_CHOICES.map(row => <button key={row.id} type="button" aria-pressed={choice === row.id} disabled={disabled}
        title={row.about} onClick={() => onChange(withClipChoice(lane, row.id))}>{row.label}</button>)}</div>
      <p className="small" role="status">{choice === MIXED ? `Blandat: faserna har olika lägen (${phaseSummary(lane)}). Välj ett läge ovan för att sätta alla fyra, eller ändra en fas under Mer.`
        : choice === 'off' ? 'Av: grundklippet används alltid. Välj ett läge ovan, eller ändra en fas under Mer.' : about}</p>
      <p className="small muted">{who}</p>
      <div><Btn small tone="ghost" aria-expanded={more ? 'true' : 'false'} onClick={() => setMore(value => !value)}>{more ? 'Färre val' : 'Mer'}</Btn></div>
      {more ? <fieldset className="stack" disabled={disabled} aria-label="Klippval per fas">
        <p className="small muted">Varje fas för sig. Av betyder att grundklippet alltid används. Bildgranskning ingår inte i valet ovan.</p>
        <div className="grid c2">{CLIP_PHASES.map(phase => <Pick key={phase} id={`clip-choice-${phase}`} label={PHASE_LABELS[phase]} value={phaseModeOf(lane, phase as ClipPhase)} disabled={disabled}
          options={phaseOptions(phase as ClipPhase, phaseModeOf(lane, phase as ClipPhase), lane)} onChange={value => onChange(withPhaseMode(lane, phase, value))} />)}</div>
      </fieldset> : null}
    </div>
  </Card>;
}
