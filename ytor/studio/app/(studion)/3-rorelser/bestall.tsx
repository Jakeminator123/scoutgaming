'use client';

import type { Klippkort } from '@scout/innehall-rorelsescheman/format';
import { Dialog, Knapp, Marke, Vantar } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useId, useState } from 'react';
import type { Bestallsatt } from '../../../bestallningsrutter.ts';
import { arSlut } from '../../../delar/jobblage.ts';
import { Jobbrad } from '../../../delar/jobbrad.tsx';
import type { Kartdocka, Klipprad } from '../../../klippvalsrutter.ts';
import { bestall as ord } from '../../../texter/bestall.ts';
import { hamtaPlan, type Planutfall, skapaBestallning, type Valt } from './bestallning.ts';
import { avbrytJobbet } from './tagning/inlasning.ts';

/** Det som rutan är ifylld med. Direktivet visas bara: servern läser det själv ur kortet. */
export type Bestalls = { readonly kort: Klippkort; readonly rutnamn: string; readonly direktiv: string | null };
/** Kortet som rutan är öppen för. Direktivet slås upp vid varje ritning, så att det som just skrevs står där. */
export type Bestallkort = Omit<Bestalls, 'direktiv'>;

type Val = Bestalls & {
  dealerId: string; dealernamn: string; docka: Kartdocka;
  onStang: () => void;
  /** Servern har tagit emot beställningen, eller så var klippet redan färdigt. */
  onBestalld: () => void;
  /** Före beställningen: sparar klart det som är skrivet på kortet. Falskt när det inte gick, och då skickas inget. */
  fore?: () => Promise<boolean>;
  /** Till provet. */
  hamta?: typeof fetch;
};

/** Det som går att beställa just nu: sättet som är valt, och null när inget går. */
export function valbart(plan: Planutfall | null, onskat: Bestallsatt | null): (Valt & { readonly satt: Bestallsatt }) | null {
  if (plan?.lage !== 'klar' || plan.plan.gors || plan.plan.version === null) return null;
  const { vagar, version } = plan.plan;
  const vald = vagar.find(({ satt }) => satt === onskat) ?? vagar[0];
  return vald ? { satt: vald.satt, version, ur: vald.ur } : null;
}
/** Knappens ord: Gör klar när rörelsen redan finns, annars Beställ. */
export const knappord = (satt: Bestallsatt): string => (satt === 'gor-klar' ? ord.gorKlar : ord.knapp);

type Innehall = Pick<Val, 'dealernamn' | 'rutnamn' | 'direktiv'> & {
  id: string; egen: boolean; plan: Planutfall | null; vald: Bestallsatt | null; fel: string | null;
  onValj: (satt: Bestallsatt) => void; onSkicka: (handelse: FormEvent) => void;
};

/**
 * Det som står i rutan. Dealern, kortet och direktivet är ifyllda. Sätten är de som servern säger ger något just nu, och de andra
 * står med sitt skäl. Köpt film står som Kommer senare, utan pris och utan knapp. Dockan som följer med Scout får bara skälet i ord.
 */
export function Bestallinnehall({ id, egen, dealernamn, rutnamn, direktiv, plan, vald, fel, onValj, onSkicka }: Innehall): ReactNode {
  const klar = plan?.lage === 'klar' ? plan.plan : null;
  return (
    <form id={id} data-bestall={plan?.lage ?? (egen ? 'laser' : 'standard')} onSubmit={onSkicka} className="flex min-w-0 flex-col gap-4">
      <section aria-label={ord.ifyllt} className="min-w-0 rounded-md border border-linje px-3 py-2">
        <h3 className="text-sm font-medium text-svag">{ord.ifyllt}</h3>
        <dl className="mt-1 flex flex-col gap-1 text-base">
          {[[ord.dealer, dealernamn], [ord.kort, rutnamn], [ord.direktiv, direktiv ?? ord.utanDirektiv]].map(([namn, varde]) => (
            <div key={namn} className="flex min-w-0 flex-wrap gap-x-3">
              <dt className="shrink-0 basis-28 text-svag">{namn}</dt>
              <dd className="min-w-0 flex-1 basis-40 wrap-break-word">{varde}</dd>
            </div>
          ))}
        </dl>
      </section>
      {!egen ? <p data-skal="standard" className="text-md text-pretty">{ord.standard}</p> : null}
      {egen && plan === null ? <Vantar namn={ord.laser} /> : null}
      {plan?.lage === 'fel' ? <p role="alert" className="text-md text-pretty text-fel">{ord.fel[plan.fel]}</p> : null}
      {klar ? (
        <>
          {klar.vagar.length > 0 ? (
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 text-md font-medium">{ord.hur}</legend>
              {klar.vagar.map(({ satt }) => (
                <label key={satt} className="relative flex min-h-11 min-w-0 cursor-pointer flex-col justify-center px-3 py-2">
                  {/* Som i Vagarna: radioknappen ligger osynlig över raden och bär fokus, ramen och tryckytan. */}
                  <input
                    type="radio" name="satt" value={satt} checked={(vald ?? klar.vagar[0]!.satt) === satt} onChange={() => onValj(satt)}
                    className="peer absolute inset-0 size-full cursor-pointer appearance-none rounded-md border border-linje transition-colors duration-150 not-checked:hover:bg-upphojd checked:border-accent checked:bg-accent/10"
                  />
                  <span className="pointer-events-none relative block text-md font-medium peer-checked:text-accent">{ord.satt[satt].namn}</span>
                  <span className="pointer-events-none relative block text-base text-pretty text-svag">{ord.satt[satt].rad}</span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p data-skal={klar.stangda.length > 0 ? 'saknas' : 'fardigt'} className="text-md text-pretty">{klar.stangda.length > 0 ? ord.saknas : ord.fardigt}</p>
          )}
          {klar.gors ? <p data-skal="gors" className="text-md text-pretty text-varning">{ord.gors}</p> : null}
          <section aria-labelledby={`${id}-inte`} className="min-w-0">
            <h3 id={`${id}-inte`} className="mb-2 text-sm font-medium text-svag">{ord.gerInget}</h3>
            <ul className="flex min-w-0 flex-col gap-2">
              {klar.stangda.map(({ vag, skal }) => (
                <li key={vag} data-stangd={vag} className="min-w-0 rounded-md border border-dashed border-linje px-3 py-2">
                  <p className="text-md font-medium text-svag">{ord.vagar[vag]}</p>
                  <p className="text-base text-pretty text-svag">{ord.skal[skal]}</p>
                </li>
              ))}
              {/* Köpen är avstängda: ingen knapp och inget pris. */}
              <li data-stangd="kopt" className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-linje px-3 py-2">
                <div className="min-w-0">
                  <p className="text-md font-medium text-svag">{ord.kopt.namn}</p>
                  <p className="text-base text-pretty text-svag">{ord.kopt.rad}</p>
                </div>
                <Marke>{ord.kopt.nar}</Marke>
              </li>
            </ul>
          </section>
        </>
      ) : null}
      {fel ? <p role="alert" className="text-md text-pretty text-fel">{fel}</p> : null}
    </form>
  );
}

/**
 * Rutan Beställ ett klipp, öppnad från ett kort på kartan. Den frågar servern vad som går, och beställer med en nyckel som är
 * densamma tills servern har svarat. Rutan går att öppna, fylla i och stänga med bara tangentbordet.
 */
export function Bestallruta({ dealerId, dealernamn, docka, kort, rutnamn, direktiv, onStang, onBestalld, fore, hamta }: Val): ReactNode {
  const id = useId();
  const [plan, setPlan] = useState<Planutfall | null>(null);
  const [onskat, setOnskat] = useState<Bestallsatt | null>(null);
  const [utfall, setUtfall] = useState<{ arbetar: boolean; fel: string | null }>({ arbetar: false, fel: null });
  // En per ruta: den håller nyckeln medan rutan är öppen.
  const [bestall] = useState(() => skapaBestallning(hamta ? { hamta } : {}));
  const egen = docka.slag === 'egen';

  useEffect(() => {
    if (!egen) return undefined;
    const styr = new AbortController();
    void hamtaPlan({ dealerId, kort }, { avbrott: styr.signal, ...(hamta && { hamta }) }).then((svar) => {
      if (!styr.signal.aborted) setPlan(svar);
    });
    return () => styr.abort();
  }, [egen, dealerId, kort, hamta]);

  const valt = valbart(plan, onskat);
  const skicka = async (handelse: FormEvent): Promise<void> => {
    handelse.preventDefault();
    if (!valt) return;
    setUtfall({ arbetar: true, fel: null });
    // Servern läser direktivet ur kortet, så det som rutan visar ska vara sparat först.
    if (fore && !(await fore())) return setUtfall({ arbetar: false, fel: ord.osparat });
    const svar = await bestall({ dealerId, kort }, valt);
    // Ett tryck till medan svaret väntas: det första trycket svarar.
    if (svar.lage === 'pagar') return;
    if (svar.lage === 'fel') return setUtfall({ arbetar: false, fel: ord.fel[svar.fel] });
    onBestalld();
  };

  return (
    <Dialog
      oppen rubrik={ord.rubrik} onStang={onStang} arbetar={utfall.arbetar}
      knappar={
        <>
          <Knapp onClick={onStang}>{ord.stang}</Knapp>
          {valt ? <Knapp type="submit" form={id} slag="primar" laddar={utfall.arbetar}>{knappord(valt.satt)}</Knapp> : null}
        </>
      }
    >
      <Bestallinnehall
        id={id} egen={egen} dealernamn={dealernamn} rutnamn={rutnamn} direktiv={direktiv} plan={plan} vald={valt?.satt ?? null} fel={utfall.fel}
        onValj={setOnskat} onSkicka={(handelse) => void skicka(handelse)}
      />
    </Dialog>
  );
}

/**
 * Ett klipp som inte är färdigt för dockan: det görs, det gick inte, eller så har ingen bett om det. Förloppet, Avbryt och Försök
 * igen är Jobbradens. `onGorKlar` öppnar rutan.
 */
export function Ogjort({ rad, onGorKlar, fylld = false }: { rad: Klipprad; onGorKlar: (() => void) | null; fylld?: boolean }): ReactNode {
  const router = useRouter();
  const jobb = rad.ofardig?.jobb ?? null;
  if (!rad.ofardig) return null;
  const gors = jobb !== null && !arSlut(jobb.lage);
  const eget = rad.listans === null;
  return (
    <div data-ofardig={gors ? 'gors' : jobb ? 'gick-inte' : 'inte'} className="flex min-w-0 flex-col items-start gap-2">
      {jobb ? (
        <div className="w-full min-w-0">
          <Jobbrad
            jobb={jobb} rubrik={gors ? ord.klippetGors : ord.gickInte} rader={() => []} avbryt={() => avbrytJobbet(jobb.id)}
            {...(onGorKlar && { igen: onGorKlar })} onSlut={() => router.refresh()}
          />
        </div>
      ) : <Marke ton="varning">{ord.lagen.inte}</Marke>}
      <p className="text-base text-pretty text-svag">{eget ? ord.egetInteFardigt : ord.inteFardigt}</p>
      {/* Ett klart jobb utan färdig rörelse: den gick inte att göra. Då finns ingen Försök igen i raden. */}
      {onGorKlar && (jobb === null || jobb.lage === 'succeeded') ? <Knapp data-gor-klar {...(fylld && { slag: 'primar' as const })} onClick={onGorKlar}>{ord.gorKlar}</Knapp> : null}
    </div>
  );
}
