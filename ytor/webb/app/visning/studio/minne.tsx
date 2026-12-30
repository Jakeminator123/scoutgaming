'use client';

import { usePathname, useRouter } from 'next/navigation';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { lamnarSidan } from '../../../delar/osparat.ts';
import { arbetar as kartanArbetar, type Karthandelse, type Kartlage, stegaKarta } from './hogerruta.ts';
import { dealrar, forstaDealern, kartstart, nyDealerkarta } from './pahittat.ts';
import { arbetar as skapaArbetar, lageI, nyDealer, type Skapahandelse, type Skapalage, stegaSkapa, stegFor, valdDealer } from './skapa.ts';
import { stegadress } from './steg.ts';

const TICK_MS = 200;
const STUDION = '/visning/studio';
// Det här gäller arbetet i sig, inte skärmen man ser.
const UTAN_SKARM: readonly Skapahandelse['gor'][] = ['tick', 'ur-listan', 'ta-tillbaka', 'radera', 'valj-dealer'];
const skapastart: Skapalage = { ...nyDealer('kamera', dealrar), skarm: 'dealrar' };

/** En karta per dealer. En dealer som inte har öppnats än har ingen egen. */
type Kartor = Readonly<Record<string, Kartlage>>;
const kartanFor = (kartor: Kartor, dealer: string): Kartlage => kartor[dealer] ?? (dealer === forstaDealern.id ? kartstart : nyDealerkarta);

type Minnet = {
  karta: readonly [Kartlage, (handelse: Karthandelse) => void];
  skapa: readonly [Skapalage, (handelse: Skapahandelse) => void];
};
const Minnesplats = createContext<Minnet | null>(null);

function useMinne(): Minnet {
  const minnet = useContext(Minnesplats);
  if (!minnet) throw new Error('Minne saknas runt sidan');
  return minnet;
}
export const useKarta = () => useMinne().karta;
export const useSkapa = () => useMinne().skapa;

/** Håller läget medan man går mellan stegen. Allt försvinner när sidan laddas om. När Skapa dealer går över till det andra steget byts sidan här. */
export function Minne({ children }: { children: ReactNode }) {
  const router = useRouter();
  const steg = usePathname().endsWith('/2-docka') ? '2-docka' : '1-input';
  const [kartor, bytKartor] = useState<Kartor>({});
  const [skapa, bytSkapa] = useState(skapastart);
  const dealer = valdDealer(skapa).id;
  const karta = kartanFor(kartor, dealer);
  // Medan sidan byts står den förra skärmen kvar, och inget händer i arbetet. Annars hinner steget man lämnar rita och räkna på fel läge.
  const [byter, bytSida] = useTransition();
  const [lamnad, lamna] = useState(skapastart);
  // Två händelser i samma tryck ska bygga på varandra, så det senaste läget läses härifrån.
  const senaste = useRef(skapa);

  const stegaKartan = useCallback((handelse: Karthandelse) => bytKartor((alla) => ({ ...alla, [dealer]: stegaKarta(kartanFor(alla, dealer), handelse) })), [dealer]);
  const stegaSkapandet = useCallback(
    (handelse: Skapahandelse) => {
      if (byter) return;
      // Steg 1 visar dealrarna medan ett bygge pågår. Bygget går vidare, och listan går att ändra utan att det försvinner.
      const fran = steg === '1-input' && UTAN_SKARM.includes(handelse.gor) ? senaste.current : lageI(steg, senaste.current);
      const till = stegaSkapa(fran, handelse);
      senaste.current = till;
      bytSkapa(till);
      // Nästa nya dealer kan få samma nummer, och ska inte ärva kartan.
      if (handelse.gor === 'radera') bytKartor((alla) => Object.fromEntries(Object.entries(alla).filter(([id]) => id !== handelse.dealer)));
      if (UTAN_SKARM.includes(handelse.gor) || stegFor(till.skarm) === steg) return;
      lamna(fran);
      bytSida(() => router.push(stegadress(stegFor(till.skarm)) + location.search));
    },
    [byter, router, steg],
  );

  const visad = byter ? lamnad : lageI(steg, skapa);
  // Ett klipp görs klart också när man tittar på en annan dealer.
  const kartanGar = Object.values(kartor).some(kartanArbetar);
  const skapandetGar = !byter && skapaArbetar(steg === '1-input' ? skapa : visad);
  useEffect(() => {
    if (!kartanGar && !skapandetGar) return;
    const klocka = setInterval(() => {
      if (kartanGar) bytKartor((alla) => Object.fromEntries(Object.entries(alla).map(([id, lage]) => [id, stegaKarta(lage, { gor: 'tick' })])));
      if (skapandetGar) stegaSkapandet({ gor: 'tick' });
    }, TICK_MS);
    return () => clearInterval(klocka);
  }, [kartanGar, skapandetGar, stegaSkapandet]);

  useEffect(() => {
    // Menyns länkar laddar om sidan, och då försvinner läget. Studions egna länkar byts därför här.
    const klick = (handelse: MouseEvent) => {
      const lank = handelse.target instanceof Element ? handelse.target.closest('a[href]') : null;
      if (!(lank instanceof HTMLAnchorElement)) return;
      const till = new URL(lank.href);
      if (till.origin !== location.origin || (till.pathname !== STUDION && !till.pathname.startsWith(`${STUDION}/`))) return;
      if (!lamnarSidan(handelse, { href: lank.href, target: lank.target, laddarNer: lank.hasAttribute('download') }, location.href)) return;
      handelse.preventDefault();
      router.push(till.pathname + till.search);
    };
    document.addEventListener('click', klick);
    return () => document.removeEventListener('click', klick);
  }, [router]);

  const minnet = useMemo<Minnet>(() => ({ karta: [karta, stegaKartan], skapa: [visad, stegaSkapandet] }), [karta, stegaKartan, visad, stegaSkapandet]);
  return <Minnesplats value={minnet}>{children}</Minnesplats>;
}
