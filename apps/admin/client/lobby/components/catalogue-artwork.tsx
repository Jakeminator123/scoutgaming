import { useState } from 'react';
import { FadeImage } from '@/components/fade-image';
import type { RoomIllustration } from '@/lib/catalog.mjs';
import { cn } from '@/lib/utils';

type ArtworkProps = {
  image?: string; fullImage?: string; illustration?: RoomIllustration;
  game?: 'blackjack' | 'roulette'; className?: string; selected?: boolean; fadeDelay?: number;
};

// A dim felt tone under the picture while it loads, so a card is never black (and the same tone if nothing loads).
const placeholder = 'radial-gradient(120% 90% at 50% 30%, hsl(152 24% 17%), hsl(150 18% 8%))';

/** Public room imagery (a dealer without a portrait gets DealerPlaceholder in dealer-portrait.tsx).
 * `image` is the miljöbild or the published background, as the engine's small copy when `fullImage` is given;
 * a failed small copy shows `fullImage`, and without either a room shows the design illustration (catalog.mjs, roomIllustration). */
export function CatalogueArtwork({ image, fullImage, illustration, game = 'blackjack', className, selected = false, fadeDelay = 0 }: ArtworkProps) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const actualImage = [image, fullImage].find(source => source && !failed.includes(source));
  const picture = actualImage ? { image: actualImage, alt: '' } : illustration;
  return <div className={cn('relative overflow-hidden bg-secondary text-brass', className)} style={{ backgroundImage: placeholder }}>
    {picture && <div className={cn('absolute inset-0 transition-[opacity,transform] duration-700 motion-reduce:transition-none',
      selected ? 'opacity-100 scale-105' : 'opacity-60 group-hover:opacity-100 group-focus-visible:opacity-100 group-hover:scale-105')}>
      <FadeImage key={picture.image} src={picture.image} alt={picture.alt} fill sizes="(min-width: 768px) 50vw, 100vw" fadeDelay={fadeDelay}
        loading="lazy" decoding="async"
        onError={() => { if (actualImage) setFailed(current => current.includes(actualImage) ? current : [...current, actualImage]); }} className="object-cover" />
    </div>}
    {game === 'roulette' && !actualImage && <div aria-hidden className="absolute inset-0 flex items-center justify-center bg-ink/50"><svg viewBox="0 0 160 160" className="h-40 w-40 text-brass/80"><circle cx="80" cy="80" r="68" fill="#141713" stroke="currentColor" strokeWidth="8" /><circle cx="80" cy="80" r="49" fill="none" stroke="currentColor" strokeWidth="20" strokeDasharray="8 5" /><circle cx="80" cy="80" r="24" fill="none" stroke="currentColor" strokeWidth="3" /><path d="M80 55v50M55 80h50" stroke="currentColor" strokeWidth="5" /></svg></div>}
    <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-ink/90 via-transparent to-ink/15" />
    {!actualImage && <span className="absolute inset-x-3 bottom-3 text-center font-mono text-[9px] uppercase tracking-[0.16em] text-off/75">Designillustration</span>}
  </div>;
}
