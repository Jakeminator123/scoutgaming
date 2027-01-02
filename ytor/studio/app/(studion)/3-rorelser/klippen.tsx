import { Lankknapp, Marke } from '@scout/visning-utseende';
import type { ReactNode } from 'react';
import { arOfardigt, farValjas, klipplaget, klippnyckeln } from '../../../delar/klippforsok.ts';
import { Klipplaget, Klippraden, Ofardigt, useKlippforsok, Valknapparna } from '../../../delar/klippval.tsx';
import type { Klipprad } from '../../../klippvalsrutter.ts';
import { studioadress } from '../../../steg.ts';
import { kartan as ord } from '../../../texter/kartan.ts';
import { klippval } from '../../../texter/klippval.ts';
import { Utfallt } from '../4-gra-studio/utfallt.tsx';
import { Ogjort } from './bestall.tsx';
import { KlippetsEfterat, Variantfalten } from './direktiv.tsx';
import { Draghandtag } from './dra.tsx';
import { Spelfilm, useFilmkartan } from './filmruta.tsx';
import { GranskaKlipp } from './granska-klipp.tsx';
import type { Knapp, Ordning } from './hogerruta.ts';
import { arEgetOgjort, arOgjort, harFil, type Klipp, raden, type Ruta, type Vag } from './karta.ts';

/** Nivån för klipp som är undanlagda. */
const PARKERAD = 4;
const RADEN = 'flex min-w-0 flex-col gap-2 py-3 first:pt-0 last:pb-0';

/** Hos en dealer heter klippet detsamma hur valen än ändras. Annars Förval, Variant 1 eller Bortvald, där varianterna räknas inom sin väg. */
export function klippnamn({ klipp }: Vag, { id, val, rad }: Klipp): string {
  if (rad) return rad.namn;
  if (val === 'forval') return ord.forval;
  if (val === 'bortvald') return ord.bortvald;
  return ord.variant(klipp.filter((ett) => ett.val === 'variant').findIndex((ett) => ett.id === id) + 1);
}

const namnen = new Intl.Collator('sv', { numeric: true });
/** Klippen hos en dealer står i namnens ordning, så att raden ligger still när valet ändras. Annars förvalet först. */
const iOrdning = (klippen: readonly Klipp[]): readonly Klipp[] =>
  (klippen.some(({ rad }) => rad) ? klippen.toSorted((a, b) => namnen.compare(a.rad?.namn ?? '', b.rad?.namn ?? '')) : klippen);

type Val = {
  ruta: Ruta; vag: Vag;
  /** Det som regeln i hogerruta.ts ger plats åt. */
  ordning: Ordning;
  /** Null när ingen dealer är inlagd. Då visas klippen utan något att välja. */
  dealerId: string | null;
  /** Handtaget på ett klipp trycktes: öppna listan Flytta till … för klippet med den nyckeln. */
  onFlyttlista: (klipp: string) => void;
  /** Öppnar rutan Beställ ett klipp för ett klipp som inte är färdigt. Utan den visas bara läget. */
  onGorKlar?: (rad: Klipprad) => void;
};

/** Vägens klipp. Hos en dealer står det som gäller i ord, och under det valen eller Godkänn och Underkänn. Då ligger allt i Klippforsoket. */
export function Klippen({ ruta, vag, ordning: { fylld, bredvid, mer }, dealerId, onFlyttlista, onGorKlar }: Val) {
  const klippen = iOrdning(vag.klipp);
  const arFilm = dealerId !== null && klippen.some(({ metod }) => metod === 'film');
  const iGraStudio = useFilmkartan()?.iGraStudio ?? false;
  // Förvalet först, sedan kortets ordning, som Spela för dockan.
  const forstaFilmen = vag.klipp.find(({ rad }) => rad?.film);
  const rader = klippen.flatMap(({ rad }) => rad ?? []);
  const forstaNya = rader.find(({ granskning }) => granskning === 'ny');
  const finns = (knapp: Knapp): boolean => fylld === knapp || bredvid.includes(knapp);
  const forstaOgjorda = klippen.find(arOgjort);
  const gorKlar = (rad: Klipprad): (() => void) | null => (finns('gor-klar') && onGorKlar ? () => onGorKlar(rad) : null);
  const knapparna = (rad: Klipprad): ReactNode => {
    // Ett eget klipp som inte är färdigt finns inget att granska eller välja än.
    if (rad.ofardig && rad.listans === null) return null;
    if (farValjas(rad)) return finns('valen') ? <Valknapparna rad={rad} pa={rader} /> : null;
    return finns('godkann') ? <GranskaKlipp rad={rad} pa={rader} fylld={fylld === 'godkann' && rad === forstaNya} dealerId={dealerId} /> : null;
  };
  return (
    <section className="min-w-0">
      <h3 className="text-lg">{ord.klippen}</h3>
      {arFilm && !iGraStudio ? <p className="mt-1 text-base text-pretty text-svag">{ord.filmenSpelasInte}</p>
        : finns('valen') ? <p className="mt-1 text-base text-pretty text-svag">{klippval.forklaring}</p> : null}
      <ul className="mt-3 flex flex-col divide-y divide-linje">
        {klippen.map((klipp) =>
          klipp.rad ? (
            <Klippraden key={klippnyckeln(klipp.rad)} rad={klipp.rad} className={RADEN}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-md font-medium">{klipp.rad.namn}</p>
                  <Marken klipp={klipp} />
                  {mer.includes('flytta') && farValjas(klipp.rad) ? <Draghandtag rad={klipp.rad} onOppna={() => onFlyttlista(klippnyckeln(klipp.rad!))} /> : null}
                </div>
                {arEgetOgjort(klipp) ? null : arFilm && !iGraStudio ? <Filmlaget rad={klipp.rad} /> : <Klipplaget rad={klipp.rad} />}
                <p className="text-base text-svag">{ord.sortOchLangd(klipp.metod, klipp.ms)}</p>
              </div>
              <Radtext ruta={ruta} vag={vag} klipp={klipp} />
              <Ofardigt rad={klipp.rad} />
              {arOgjort(klipp) ? <Ogjort rad={klipp.rad} fylld={fylld === 'gor-klar' && klipp === forstaOgjorda} onGorKlar={gorKlar(klipp.rad)} /> : null}
              {harFil(klipp) || arOfardigt(klipp.rad) || arOgjort(klipp) ? null : (
                <p className="text-base text-pretty text-svag">{klipp.metod === 'film' ? ord.filmenSaknas : ord.spelasInteHar}</p>
              )}
              {klipp.rad.film && finns('spela-film') ? (
                <Spelfilm vald={{ ruta, vag }} film={klipp.rad.film} namn={rader.length > 1 ? klipp.rad.namn : null} fylld={fylld === 'spela-film' && klipp === forstaFilmen} />
              ) : null}
              {knapparna(klipp.rad)}
              {finns('valen') && farValjas(klipp.rad) && !arEgetOgjort(klipp) ? <Variantfalten rad={klipp.rad} /> : null}
              <KlippetsEfterat rad={klipp.rad} />
            </Klippraden>
          ) : (
            <li key={klipp.id} className={RADEN}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-md font-medium">{klippnamn(vag, klipp)}</p>
                <Marken klipp={klipp} />
              </div>
              <Radtext ruta={ruta} vag={vag} klipp={klipp} />
              <dl className="flex flex-col gap-1 text-base">
                <div className="flex flex-wrap gap-x-4">
                  <dt className="basis-20 text-svag">{ord.langd}</dt>
                  <dd className="font-tal whitespace-nowrap">{ord.sekunder(klipp.ms)}</dd>
                </div>
                <div className="flex flex-wrap gap-x-4">
                  <dt className="basis-20 text-svag">{ord.metod}</dt>
                  <dd>{ord.metoder[klipp.metod]}</dd>
                </div>
              </dl>
              {dealerId === null ? null : <p className="text-base text-pretty text-svag">{ord.inteInlagt}</p>}
            </li>
          ),
        )}
      </ul>
      {/* Ett godkänt filmklipp säger det under Mer, vid sin egen knapp. */}
      {finns('gor-om') ? <p className="mt-4 text-base text-pretty text-svag">{klippval.gorOmRad}</p> : null}
      {arFilm && iGraStudio ? (
        <div className="mt-4 flex flex-col items-start gap-3">
          <p className="text-base text-pretty text-svag">{ord.filmenSpelas}</p>
          <Lankknapp href={`${studioadress('/4-gra-studio')}?${new URLSearchParams({ dealer: dealerId })}`}>{ord.tillGraStudio}</Lankknapp>
        </div>
      ) : null}
    </section>
  );
}

/** Som Klipplaget, men utan att säga att ett valt klipp spelas: det gör det inte än. */
function Filmlaget({ rad }: { rad: Klipprad }) {
  const { sparar } = useKlippforsok();
  const lage = klipplaget(rad);
  const text = sparar(rad) ? klippval.sparar : lage === 'forval' || lage === 'variant' ? klippval.val[lage] : klippval.lagen[lage];
  return <p className="text-base text-pretty text-svag">{text}</p>;
}

function Marken({ klipp: { hurOfta, niva, rad } }: { klipp: Klipp }) {
  return (
    <>
      {/* En variant hos en dealer har Hur ofta som knappar på raden. */}
      {hurOfta && !rad?.variant ? <Marke>{ord.hurOfta[hurOfta]}</Marke> : null}
      {/* Ett eget klipp har ingen nivå. Den hör till listan. */}
      {rad && rad.listans === null ? null : <Marke>{niva === PARKERAD ? ord.parkerad : ord.nivan(niva)}</Marke>}
    </>
  );
}

/** Det första klippets rad står redan under rutans namn, så bara den som är en annan skrivs ut. */
function Radtext({ ruta, vag, klipp }: { ruta: Ruta; vag: Vag; klipp: Klipp }) {
  const text = raden(ruta, vag, klipp.slutord);
  return text === raden(ruta, vag, vag.klipp[0]!.slutord) ? null : <p className="font-tal text-base wrap-break-word text-svag">{text}</p>;
}

/** Under Mer, hopfällt: filmens mått, för den som undrar varför ett klipp ser konstigt ut. */
export function OmFilen({ rader }: { rader: readonly Klipprad[] }) {
  const filmerna = rader.flatMap(({ namn, film }) => (film ? [{ namn, film }] : []));
  return (
    <Utfallt namn={ord.omFilen}>
      {filmerna.map(({ namn, film: { film, bild, rutor, bilderPerSekund, slappruta, kort } }) => (
        <div key={film} className="min-w-0">
          {filmerna.length > 1 ? <p className="mb-1 text-md font-medium">{namn}</p> : null}
          <dl className="flex flex-col gap-1 text-base">
            {[
              [ord.storlek, ord.punkter(bild)],
              [ord.langd, ord.langdIBilder((rutor * 1000) / bilderPerSekund, rutor)],
              [ord.takt, String(bilderPerSekund)],
              ...(kort === null ? [] : [[ord.landar, slappruta === null ? ord.landarSist : ord.landarVid((slappruta * 1000) / bilderPerSekund)]]),
            ].map(([vad, varde]) => (
              <div key={vad} className="flex flex-wrap gap-x-4">
                <dt className="basis-32 text-svag">{vad}</dt>
                <dd className="font-tal">{varde}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </Utfallt>
  );
}
