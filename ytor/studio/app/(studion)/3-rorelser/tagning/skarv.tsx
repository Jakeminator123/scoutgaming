'use client';

import { Knapp, Marke } from '@scout/visning-utseende';
import { useEffect, useRef, useState } from 'react';
import { tagning } from '../../../../texter/tagning.ts';
import { type Film, filmhuvud, type Filmhuvud, type Par } from './rutorna.ts';

const ord = tagning.skarven;
/** flyttat: bilden är från innan strecket flyttades. */
type Lage = 'tom' | 'hamtar' | 'fore' | 'efter' | 'klar' | 'flyttat' | 'gickInte';

/**
 * Spelar en sekund före strecket och en efter, där det står nu. Två filmer ligger på varandra: den ena spelar fram till rutan före,
 * och den andra står redan på rutan efter och tar över. Därför syns hoppet så som det blir, utan väntan emellan.
 */
export function Skarv({ par: { fore, efter }, film }: { par: Par; film: Film }) {
  const [lage, setLage] = useState<Lage>('tom');
  const ramen = useRef<HTMLDivElement>(null);
  const huvuden = useRef<readonly [Filmhuvud, Filmhuvud]>(null);
  /** Byts vid varje tryck, så att det förra slutar där det är. */
  const omgang = useRef(0);

  const stanna = () => {
    omgang.current++;
    for (const huvud of huvuden.current ?? []) huvud.stanna();
  };
  // Flyttas strecket, eller väljs ett annat, visar bilden inte längre det som står på remsan.
  useEffect(() => () => {
    stanna();
    setLage((nu) => (nu === 'tom' ? nu : 'flyttat'));
  }, [fore, efter]);
  // Lämnas sidan släpps filmerna.
  useEffect(() => () => {
    for (const huvud of huvuden.current ?? []) huvud.stang();
    huvuden.current = null;
  }, []);

  const spela = async () => {
    stanna();
    const min = omgang.current;
    const visa = (nytt: Lage): boolean => {
      if (min !== omgang.current) return false;
      setLage(nytt);
      return true;
    };
    visa('hamtar');
    const [under, over] = ramen.current!.querySelectorAll('video');
    const [forst, sedan] = (huvuden.current ??= [filmhuvud(under!, film), filmhuvud(over!, film)]);
    const framme = await Promise.all([
      fore === null || forst.stall(Math.max(0, fore - film.takt + 1)),
      efter === null || sedan.stall(efter),
    ]);
    if (!framme.every(Boolean)) return visa('gickInte');
    if (fore !== null && !(visa('fore') && (await forst.spelaTill(fore)))) return visa('gickInte');
    if (efter !== null && !(visa('efter') && (await sedan.spelaTill(Math.min(film.rutor - 1, efter + film.takt - 1))))) return visa('gickInte');
    return visa('klar');
  };

  const { bredd, hojd } = film.bild;
  // Efter bytet står den andra filmen kvar överst, också när allt är klart.
  const overst = efter === null || lage === 'hamtar' || lage === 'fore' ? 0 : 1;
  const besked = lage === 'tom' ? null : ord[lage];
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <Knapp onClick={() => void spela()}>{ord.spela}</Knapp>
      <div hidden={lage === 'tom'} className="w-full">
        <div
          ref={ramen}
          data-skarv={lage}
          className="relative overflow-hidden rounded-lg border border-linje bg-dampad"
          style={{ aspectRatio: `${bredd} / ${hojd}`, width: `min(100%, calc(50svh * ${bredd / hojd}))` }}
        >
          {([0, 1] as const).map((plats) => (
            <video
              key={plats} muted playsInline aria-label={ord.filmen} aria-hidden={plats !== overst}
              className="absolute inset-0 size-full object-contain" style={{ zIndex: plats === overst ? 1 : 0 }}
            />
          ))}
          {lage === 'fore' || lage === 'efter' ? <Marke ton="accent" className="absolute top-2 left-2 z-10 bg-bakgrund/90 text-sm">{ord[lage]}</Marke> : null}
        </div>
      </div>
      <output className="block text-base text-pretty text-svag empty:hidden">{lage === 'fore' || lage === 'efter' ? null : besked}</output>
    </div>
  );
}
