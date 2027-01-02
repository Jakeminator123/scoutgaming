'use client';

import type { Klippkort, Kortrad } from '@scout/innehall-rorelsescheman/format';
import { Knapp, Kort } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { useRouter } from 'next/navigation';
import { type ReactNode, type Ref, useEffect, useRef, useState } from 'react';
import { farUnderkannas, farValjas, klippforsokFor, kortnyckeln } from '../../../delar/klippforsok.ts';
import { Klippforsoket, useKlippforsok } from '../../../delar/klippval.tsx';
import type { Kartdocka } from '../../../klippvalsrutter.ts';
import { bestall as bestallord } from '../../../texter/bestall.ts';
import { direktiv } from '../../../texter/direktiv.ts';
import { kartan as ord, rutnamn } from '../../../texter/kartan.ts';
import { type Bestallkort, Bestallruta } from './bestall.tsx';
import { direktivetNu, sparaDirektivet } from './bestallning.ts';
import { Direktivet } from './direktiv.tsx';
import { direktivkorten } from './direktivkort.ts';
import type { Spelunderlag } from './dockscen.ts';
import { UnderkannIgen } from './granska-klipp.tsx';
import { Halet } from './halet.tsx';
import { hogerruta, type Knapp as Knappnamn, vagenAttVisa } from './hogerruta.ts';
import { Justera, Justerknapp } from './justera.tsx';
import { farJusteras } from './justering.ts';
import { dealernsVagar, halskal, kortnyckel, type Ruta, type Urval } from './karta.ts';
import { Klippen } from './klippen.tsx';
import { klippfil } from './leden.ts';
import { Namnet } from './namnet.tsx';
import { Spelruta } from './spelruta.tsx';
import { Tagningen } from './tagningen.tsx';
import { Vagarna } from './vagarna.tsx';

type Val = {
  ruta: Ruta | null; rutor: readonly Ruta[]; urval: Urval; spelas: Spelunderlag | null; onTillKartan: () => void; ref?: Ref<HTMLDivElement>;
  /** Filnamnen på klippen som har ett spår, och därför går att justera. */
  medSpar: readonly string[];
  /** Dealern som valen sparas hos. Null när ingen är inlagd: då finns inget att välja. */
  dealerId: string | null;
  /** Det som är skrivet hos dealern, på alla rutor. */
  skrivna: readonly Kortrad[];
  /** Någon ändrar något i rutan, så kartan får inte dölja den. */
  onRor: () => void;
  /** Dealern som en docka att beställa klipp för, och namnet som rutan visar. Null för en filmdealer och utan dealer. */
  docka?: (Kartdocka & { readonly namn: string }) | null;
};

/**
 * Klippkortet för rutan som är vald. Filen äger den valda vägen och läget, och ritar delarna i den ordning som regeln i hogerruta.ts
 * säger. Varje del har en egen fil. ref är hela kortet: på en smal skärm ligger det under kartan, och då flyttar kartan fokus hit.
 */
export function Hogerruta({ ruta, onTillKartan, ref, ...resten }: Val): ReactNode {
  return (
    <section ref={ref} aria-label={ord.klippkortet} tabIndex={-1} data-vald={ruta?.id ?? ''} className="min-w-0 self-start rounded-lg">
      <Kort>
        {ruta ? <Delarna ruta={ruta} {...resten} /> : <p className="text-md text-pretty text-svag">{ord.valjRuta}</p>}
        {ruta ? (
          <Knapp className="mt-5 lg:hidden" onClick={onTillKartan}>
            {ord.tillKartan}
          </Knapp>
        ) : null}
      </Kort>
    </section>
  );
}

const kortlika = (a: Klippkort, b: Klippkort): boolean => kortnyckel(a) === kortnyckel(b);

/** Delarna som regelns knappar står i. Knapparna på ett klipp hör till klippens rader, så de ger en enda del. */
const DELEN: Partial<Record<Knappnamn, 'klippen' | 'spela'>> = { godkann: 'klippen', underkann: 'klippen', valen: 'klippen', spela: 'spela' };

function Delarna({ ruta, rutor, urval, spelas, medSpar, dealerId, skrivna, onRor, docka = null }: Omit<Val, 'ruta' | 'onTillKartan' | 'ref'> & { ruta: Ruta }) {
  const router = useRouter();
  const kortet_ = useRef<HTMLDivElement>(null);
  /** Rutan Beställ ett klipp är öppen för det här kortet. */
  const [bestaller, setBestaller] = useState<(Bestallkort & { ruta: string }) | null>(null);
  const [val, setVal] = useState<{ ruta: string; vag: string | null; justera?: 'oppen' | 'stangd' }>({ ruta: ruta.id, vag: null });
  // En ny ruta börjar alltid på sin första väg, också när man kommer tillbaka till den.
  if (val.ruta !== ruta.id) setVal({ ruta: ruta.id, vag: null });
  const vag = ruta.vagar.find(({ id }) => id === val.vag) ?? vagenAttVisa(ruta, urval);
  // Justera gäller kortets första klipp, med dess egen fil och eget spår.
  const justeras = vag && { ruta, vag, fil: klippfil({ ruta, vag }, vag.klipp[0]) };
  const harSpar = spelas !== null && justeras !== null && medSpar.includes(justeras.fil);
  const korten = direktivkorten({ ruta, vag, skrivna });
  const harDirektiv = dealerId !== null && (korten.kortets !== null || korten.rutans.length > 0);
  const kanBestalla = dealerId !== null && docka !== null && korten.kortets !== null;
  const ordning = hogerruta({ ruta, vag, justerar: val.justera === 'oppen', harSpar, harDirektiv, bestall: kanBestalla });
  const oppna = (kort: Klippkort): void => setBestaller({ ruta: ruta.id, kort, rutnamn: rutnamn(ruta) });
  // Rutan lämnar tillbaka fokus till knappen som öppnade den. Efter en beställning läses sidan om, och då kan knappen vara borta:
  // då får kortet fokus, så att tangentbordet står kvar här.
  const tillKortet = useRef(false);
  useEffect(() => {
    if (!tillKortet.current || (document.activeElement !== null && document.activeElement !== document.body)) return;
    tillKortet.current = false;
    kortet_.current?.focus({ preventScroll: true });
  });
  const tillJustera = (justera: 'oppen' | 'stangd') => () => setVal({ ruta: ruta.id, vag: vag?.id ?? null, justera });
  // Ett läge i stället för resten av kortet, så att bara en scen finns.
  if (ordning.lage === 'justera' && justeras && spelas) {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <Namnet ruta={ruta} vag={vag} />
        <Justera vald={justeras} rutor={rutor} urval={urval} spelas={spelas} onKlar={tillJustera('stangd')} />
      </div>
    );
  }

  const { fylld, bredvid, mer, spelas: klippet } = ordning;
  // Vägen som visas säger sitt eget skäl: utan förval spelas den aldrig, fast rutan finns. Annars gäller hela rutans, för en väg som
  // dealern inte har fyller inget hål.
  const skal = (vag && halskal({ ...ruta, vagar: [vag] }, urval)) ?? halskal(ruta, urval);
  const inlagda = dealerId === null ? [] : (vag?.klipp.flatMap(({ rad }) => rad ?? []) ?? []);
  const ror = (): void => {
    // Vägen står kvar, också när valet gör en annan väg till rutans första.
    setVal({ ...val, ruta: ruta.id, vag: vag?.id ?? null });
    onRor();
  };
  const hennes = dealernsVagar(ruta.vagar);
  const bytVag = (id: string): void => setVal({ ruta: ruta.id, vag: id });
  const delar: Readonly<Record<'klippen' | 'spela', ReactNode>> = {
    klippen: vag && <Klippen key="klippen" ruta={ruta} vag={vag} ordning={ordning} dealerId={dealerId} {...(kanBestalla && { onGorKlar: (rad) => oppna(rad.kort) })} />,
    // Nyckeln är alltid densamma, så att scenen är kvar när man byter ruta.
    spela: (
      <Spelruta
        key="spela" vald={klippet && vag ? { ruta, vag, fil: klippfil({ ruta, vag }, klippet) } : null} rutor={rutor} urval={urval} spelas={spelas} fylld={fylld === 'spela'}
        // Med ett enda klipp på kortet är det klart vilket som spelas.
        namn={inlagda.length > 1 ? klippet?.rad?.namn ?? null : null}
      />
    ),
  };
  // Regelns ordning, och sist det som den inte ger en knapp: klippen går alltid att läsa, och scenen är kvar. Direktivet är
  // alltid sist i regeln, och står därför under dem.
  const foljd = new Set([...[...(fylld ? [fylld] : []), ...bredvid].flatMap((knapp) => DELEN[knapp] ?? []), 'klippen' as const, 'spela' as const]);
  const underMer: Partial<Record<Knappnamn, ReactNode>> = {
    justera: vag && <Justerknapp key={`justera ${vag.id}`} far={farJusteras(vag.klipp[0]!)} harSpar={harSpar} fokus={val.justera === 'stangd'} onOppna={tillJustera('oppen')} />,
    tagningen: vag && <Tagningen key="tagningen" vag={{ ...vag, klipp: vag.klipp.filter(({ tagning }) => tagning.length > 0) }} />,
    'underkann-igen': dealerId === null ? null : <UnderkannIgen key="underkann-igen" rader={inlagda.filter(farUnderkannas)} pa={inlagda} />,
    'andra-vagar': vag && (
      <Vagarna key="andra-vagar" ruta={ruta} vagar={ruta.vagar.filter((en) => !hennes.includes(en))} rubrik={ord.andraVagar} rad={ord.andraVagarRad} vald={vag.id} onByt={bytVag} />
    ),
  };
  const kortet = (
    <div ref={kortet_} tabIndex={-1} className="flex min-w-0 flex-col gap-5 rounded-md">
      <Namnet ruta={ruta} vag={vag} />
      {skal ? <Halet skal={skal} kanValjas={inlagda.length > 0} skaGodkannas={inlagda.some((rad) => !farValjas(rad))} kravs={ruta.kravs} /> : null}
      {fylld === 'bestall' && korten.kortets ? (
        <Knapp slag="primar" className="self-start" data-bestall-knapp onClick={() => oppna(korten.kortets!.kort)}>{bestallord.knapp}</Knapp>
      ) : null}
      {bestaller?.ruta === ruta.id && dealerId !== null && docka !== null ? (
        <Bestallningen
          dealerId={dealerId} docka={docka} kort={bestaller.kort} rutnamn={bestaller.rutnamn} skrivna={skrivna}
          onStang={() => setBestaller(null)}
          onBestalld={() => {
            tillKortet.current = true;
            setBestaller(null);
            onRor();
            router.refresh();
          }}
        />
      ) : null}
      {/* Har hon en enda väg finns inget att välja, utom när en av listans andra visas: då går det att komma tillbaka. */}
      {vag && (hennes.length > 1 || !hennes.includes(vag)) ? (
        <Vagarna key={ruta.id} ruta={ruta} vagar={hennes} rubrik={ord.vagar(hennes.length)} rad={ord.vagarRad} vald={vag.id} onByt={bytVag} />
      ) : null}
      {[...foljd].map((del) => delar[del])}
      {bredvid.includes('direktiv') ? <Direktivet key={`direktiv ${dealerId} ${ruta.id}`} {...korten} /> : null}
      {dealerId !== null && !harDirektiv ? <p data-utan-direktiv className="text-base text-pretty text-svag">{direktiv.gickInteHar}</p> : null}
      {mer.length > 0 ? (
        // Ny för varje ruta, men inte för varje väg: vägarna där inne byter väg, och då ska den stå öppen. Den är också öppen när
        // Justera just har stängts, för då står fokus på knappen där inne.
        <Mer key={`mer ${ruta.id}`} oppen={val.justera === 'stangd'}>
          {mer.map((knapp) => underMer[knapp])}
        </Mer>
      ) : null}
    </div>
  );
  // Runt hela kortet, för också Mer har en knapp som ändrar ett klipp.
  return dealerId === null ? kortet : (
    <Klippforsoket dealerId={dealerId} onRor={ror}>
      {kortet}
    </Klippforsoket>
  );
}

/**
 * Rutan Beställ ett klipp, med det som står på kortet just nu. Det som skrivs i fältet går före det sparade, också innan sidan är
 * omläst, och sparas klart innan beställningen skickas. Ligger alltid inne i Klippforsoket.
 */
function Bestallningen({ dealerId, docka, kort, rutnamn, skrivna, onStang, onBestalld }: Bestallkort & {
  dealerId: string; docka: NonNullable<Val['docka']>; skrivna: readonly Kortrad[]; onStang: () => void; onBestalld: () => void;
}) {
  const { lage: { utkast }, kortetNu } = useKlippforsok();
  const sparat = skrivna.find((rad) => kortlika(rad.kort, kort)) ?? { kort, beskrivning: null, stamning: null, lugn: false, revision: null };
  return (
    <Bestallruta
      dealerId={dealerId} dealernamn={docka.namn} docka={docka} kort={kort} rutnamn={rutnamn}
      direktiv={direktivetNu(utkast.get(kortnyckeln(kort))?.text, kortetNu(sparat).beskrivning)}
      fore={() => sparaDirektivet(klippforsokFor(dealerId), kort)} onStang={onStang} onBestalld={onBestalld}
    />
  );
}

/** Det som man sällan behöver. Ett details-element, så att det öppnas med Enter och läses som hopfällt. */
function Mer({ oppen, children }: { oppen: boolean; children: ReactNode }) {
  const [visas, setVisas] = useState(oppen);
  return (
    <details open={visas} onToggle={(handelse) => setVisas(handelse.currentTarget.open)} className="group border-t border-linje pt-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-md font-medium hover:text-accent [&::-webkit-details-marker]:hidden">
        {ord.mer}
        <PilNer aria-hidden className="size-4 shrink-0 text-svag transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <div className="mt-3 flex flex-col gap-5">{children}</div>
    </details>
  );
}
