'use client';

// Delar av uppladdningsrutan på Material. Skapa med AI läses bara i webbläsaren: dialogen och dess förhandsvisning
// är gamla Admins klientkod. Spelvalet för bord är ett par filterval (components/portal/form.tsx).
import dynamic from 'next/dynamic';
import { chipClass } from '../portal/form';

export type TableGame = 'blackjack' | 'roulette';

export const MaterialAiLoader = dynamic(() => import('./material-ai-tool').then(mod => mod.MaterialAiTool), { ssr: false });

export function TableGameChoice({ game, disabled, onChange }: { game: TableGame; disabled: boolean; onChange: (game: TableGame) => void }) {
  return <div className="fm-choices" role="group" aria-label="Spel för bordet">{(['blackjack', 'roulette'] as const).map(value =>
    <button key={value} type="button" aria-pressed={game === value} disabled={disabled} onClick={() => onChange(value)}
      className={chipClass({ selected: game === value })}>{value === 'blackjack' ? 'Blackjack' : 'Roulette'}</button>)}</div>;
}
