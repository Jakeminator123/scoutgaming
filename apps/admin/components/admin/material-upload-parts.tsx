'use client';

// Delar av uppladdningsrutan på Material. Skapa med AI läses bara i webbläsaren: dialogen och dess förhandsvisning
// är gamla Admins klientkod. Spelvalet för bord är samma par av kitets knappar som i gamla Admins bibliotek.
import dynamic from 'next/dynamic';
import { chipVariants, cn } from '../../client/admin/components/ui/kit';

export type TableGame = 'blackjack' | 'roulette';

export const MaterialAiLoader = dynamic(() => import('./material-ai-tool').then(mod => mod.MaterialAiTool), { ssr: false });

export function TableGameChoice({ game, disabled, onChange }: { game: TableGame; disabled: boolean; onChange: (game: TableGame) => void }) {
  return <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Spel för bordet">{(['blackjack', 'roulette'] as const).map(value =>
    <button key={value} type="button" aria-pressed={game === value} disabled={disabled} onClick={() => onChange(value)}
      className={cn(chipVariants({ selected: game === value }), 'cursor-pointer disabled:cursor-not-allowed disabled:opacity-50')}>{value === 'blackjack' ? 'Blackjack' : 'Roulette'}</button>)}</div>;
}
