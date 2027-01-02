'use client';

import { Sidbyte } from '@scout/visning-uppslag';
import { Bekrafta, Bildval, Falt, Knapp, Segment } from '@scout/visning-utseende';
import { Varningsikon } from '@scout/visning-utseende/ikoner';
import { klassnamn } from '@scout/visning-utseende/klassnamn';
import { addTransitionType, type ComponentProps, type ReactNode, startTransition, type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Arbetssida, type Tillbakaval } from '../../delar/arbetssida.tsx';
import { dukatMed } from '../../delar/dukning.ts';
import { useFragaForeUtloggning, useOsparat } from '../../delar/osparat.ts';
import { Overbild } from '../../delar/overbild.tsx';
import { lobby } from '../../texter/spelare/lobby.ts';
import { andra as andraord } from '../../texter/spelbolag/andra.ts';
import { nytt as ord } from '../../texter/spelbolag/nytt.ts';
import { STEGRUTA } from '../lobby/last-steg.tsx';
import { bordsfakta } from '../lobby/spelbordslista.tsx';
import type { Forval, Kvarval, Valen } from './[bolag]/nytt/nytt.ts';
import { skapaForsoksminne } from './forsoksminne.ts';
import {
  andrat, andringsfel, borden, bytDealer, dealernsBord, egetBordSparat, type Forsokslage, forvalt, harNamnbrist, kortbild, kvarvalen, lobbyraden, NIVAER, nyttfel, REDO,
  skapaAndringsforsok, skapaSpelforsok, type Spelforsok, type Spelval, type Steg, STEGEN, stegetAttRatta,
} from './spelval.ts';
import { Valbild } from './valbild.tsx';

/** Servern ritar sidan som inte levande, och webbläsaren ritar om den när skripten är igång. */
const ingenAndring = () => () => {};
/** Länken Välj bord på spelets kort slutar med #bord. */
const tillBordet = () => window.location.hash === '#bord';
/** Kameran går till det som steget handlar om. */
const VYN: Readonly<Record<Steg, ComponentProps<typeof Arbetssida>['vy']>> = { dealer: 'portratt', bord: 'hem', namn: 'sida', grans: 'plats' };
const { spraknamn } = lobby.sv.kort;
const SPRAK = (['sv', 'en'] as const).map((varde) => ({ varde, namn: spraknamn[varde] }));

/** Det som skiljer Nytt spel från Ändra spel i orden. */
type Egnaord = {
  dealerrad: string; namnhjalp?: string; knapp: string; last: string; utanSkript: string;
  lamna: { rubrik: string; foljd: string; knapp: string; stanna: string }; felord: typeof nyttfel;
};
const NYTT: Egnaord = {
  dealerrad: ord.dealer.rad, knapp: ord.publicera, last: ord.igen, utanSkript: ord.utanSkript, lamna: ord.lamna, felord: nyttfel,
};
const ANDRA: Egnaord = {
  dealerrad: andraord.dealer, namnhjalp: andraord.adressen, knapp: andraord.spara, last: andraord.lasIn,
  utanSkript: andraord.utanSkript, lamna: andraord.lamna, felord: andringsfel,
};

/** Det som står över formuläret. Sidan är ett enda uppslag, så att rummet till höger visar det som är valt. */
type Ram = { rubrik: string; ingress: string; tillbaka: Tillbakaval };
type Gemensamt = { ram: Ram; bolag: string; valuta: string; valen: Valen };

/** Nytt spel. Allt är ifyllt från början. konto är den som är inloggad. */
export function Spelformular({ forval, konto, ...p }: Gemensamt & { forval: Forval; konto: string }) {
  const [forst] = useState(() => forvalt(p.valen, forval));
  return (
    <Formular
      {...p}
      forst={forst}
      orden={NYTT}
      skapa={(forsoket) => skapaSpelforsok({ ...forsoket, minne: skapaForsoksminne({ konto, bolag: p.bolag }) })}
    />
  );
}

/** Ändra spel, ifyllt med det som spelet har nu. Adressen byts aldrig, så bilden på kortet är densamma vad spelet än heter. */
export function Andringsformular({ spel, nu, ...p }: Gemensamt & { spel: { adress: string; revision: number }; nu: Spelval }) {
  return (
    <Formular
      {...p}
      forst={nu}
      adress={spel.adress}
      orden={ANDRA}
      skapa={(forsoket) => skapaAndringsforsok({ ...forsoket, spel: spel.adress, revision: spel.revision })}
    />
  );
}

/**
 * Ett steg i taget, och till sist raden som spelaren får se. Alla steg är ett enda formulär som skickas på en gång, från vilket steg som
 * helst. adress är spelets, när det redan har en.
 */
function Formular({ ram, bolag, valuta, valen, forst, adress, orden, skapa }: Gemensamt & {
  forst: Spelval; adress?: string; orden: Egnaord; skapa(p: { visa(lage: Forsokslage): void; ga(vag: string): void }): Spelforsok;
}) {
  const levande = useSyncExternalStore(ingenAndring, () => true, () => false);
  const [val, setVal] = useState(forst);
  const [lage, setLage] = useState(REDO);
  const { laddar, last, brist, fel } = lage;
  const namn = useRef<HTMLInputElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);
  const raden = useRef<HTMLElement>(null);
  const ytan = useRef<HTMLElement>(null);

  const borjaMedBordet = useSyncExternalStore(ingenAndring, tillBordet, () => false);
  const [valtSteg, setSteg] = useState<Steg | null>(null);
  const steg = valtSteg ?? (borjaMedBordet ? 'bord' : 'dealer');
  const nasta = STEGEN[STEGEN.indexOf(steg) + 1];
  const visat = useRef(steg);

  // Efter ett oklart svar kan allt redan vara sparat, och då är frågan om att lämna utan att spara fel.
  const { fragar, lamna, stanna, provaLamna, slapp, aterstall } = useOsparat(andrat(val, forst) && !last);
  const [forsok] = useState(() => skapa({
    visa: (nytt) => {
      setLage(nytt);
      const ratta = stegetAttRatta(nytt);
      if (ratta) setSteg(ratta);
    },
    ga: (vag) => {
      slapp();
      // Bakåtknappen leder sedan inte tillbaka till formuläret.
      window.location.replace(vag);
    },
  }));
  useFragaForeUtloggning(provaLamna);

  // Ett nytt steg börjar överst, också för den som läser med tangentbord eller skärmläsare. Körs före fokus nedan, som går före.
  useEffect(() => {
    if (visat.current === steg) return;
    visat.current = steg;
    ytan.current?.focus({ preventScroll: true });
    const { top } = raden.current!.getBoundingClientRect();
    if (top < 0 || top > window.innerHeight / 2) raden.current!.scrollIntoView();
  }, [steg]);

  // Fokus går till det som ska göras härnäst. Hela läget följs, så att samma fel två gånger flyttar fokus två gånger.
  useEffect(() => {
    if (lage.brist) namn.current?.focus();
    else if (lage.fel) knapp.current?.focus();
  }, [lage]);

  function andra(nya: Partial<Spelval>) {
    // Det som står här ska vara det som skickades, tills svaret har kommit.
    if (laddar || last) return;
    setVal({ ...val, ...nya });
    setLage(REDO);
    // Den som svarade Lämna men blev kvar, för att utloggningen misslyckades, får frågan igen.
    aterstall();
  }

  function oppna(till: Steg) {
    if (till === steg) return;
    startTransition(() => {
      addTransitionType(STEGEN.indexOf(till) > STEGEN.indexOf(steg) ? 'framat' : 'bakat');
      setSteg(till);
    });
  }

  /** Enter i ett fält går vidare, som Nästa. Bara knappen längst ned skickar. */
  function skicka(handelse: SyntheticEvent<HTMLFormElement, SubmitEvent>) {
    handelse.preventDefault();
    if (!nasta || handelse.nativeEvent.submitter === knapp.current) return void forsok.publicera({ bolag, val, valen });
    if (steg === 'namn' && harNamnbrist(val.namn)) return setLage({ ...REDO, brist: true });
    oppna(nasta);
  }

  // I Ändra spel skickar ett andra försök aldrig samma sak. Sidan läses om i stället, och visar det som är sparat.
  const lasIn = last && adress !== undefined;
  const kvar = kvarvalen(val, valen);
  const kortet = kortbild(val, valen);
  const visningen = (id: string) => valen.bakgrunder.find((en) => en.id === id)?.visning;
  const bordet = (id: string) => valen.bord.find((ett) => ett.bord.id === id)?.bord;
  const valtBord = bordet(val.bord) ?? dealernsBord(val, valen)?.bord;
  const spelaren = lobbyraden(val, valuta);
  const dealern = valen.dealers.find((en) => en.scen === val.scen);
  const kvarBord = kvar.bord.find(({ id }) => id === val.bord);
  const ifyllt: Readonly<Record<Steg, string | undefined>> = {
    dealer: dealern?.kvar ? andraord.kvar.nu : dealern?.namn,
    bord: kvarBord ? andraord.kvar[kvarBord.slag] : valtBord?.namn,
    namn: spelaren.namn,
    grans: NIVAER.find(({ varde }) => varde === val.grans)?.namn,
  };

  return (
    <Arbetssida {...ram} vy={VYN[steg]} bredd="mellan" rader={{ val: { ...dukatMed(valtBord?.id ?? ''), bild: null } }} valt="val">
      <form noValidate onSubmit={skicka} className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-8">
        <nav ref={raden} aria-label={ord.steg.rad} className="scroll-mt-24">
          <ol className="grid grid-cols-4 gap-1.5">
            {STEGEN.map((ett, nr) => (
              <li key={ett} className="streck flex" style={{ '--andel': nr <= STEGEN.indexOf(steg) ? 1 : 0 } as never}>
                <button
                  type="button"
                  aria-current={ett === steg ? 'step' : undefined}
                  onClick={() => oppna(ett)}
                  className={klassnamn(STEGRUTA, 'cursor-pointer rounded-sm transition-colors duration-200 hover:text-skrift', ett === steg ? 'font-medium' : 'text-skrift/75')}
                >
                  <span>{ord.steg[ett]}</span> <span className="max-w-full truncate text-sm font-normal text-svag">{ifyllt[ett]}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <Sidbyte key={steg}>
          <section ref={ytan} tabIndex={-1} aria-label={ord.steg[steg]} className="grid min-w-0 content-start gap-10 outline-none">
            <fieldset disabled={last} className="grid min-w-0 content-start gap-10 disabled:opacity-60">
              {steg === 'dealer' ? (
                <Valrad rubrik={ord.dealer.rubrik} rad={orden.dealerrad} under={valen.ejKlara.length > 0 ? ord.ejKlara(valen.ejKlara.join(', ')) : undefined}>
                  {valen.dealers.map((en) => (
                    <Bildval
                      key={en.scen}
                      grupp="dealer"
                      bild={<Valbild bild={en.bild} visning={visningen(en.bakgrund)} bord={bordet(en.bord)} />}
                      rubrik={en.kvar ? andraord.kvar.nu : en.namn}
                      rad={en.kvar ? andraord.kvar[en.kvar] : en.slag === 'stillbild' ? ord.dealer.utan : undefined}
                      vald={en.scen === val.scen}
                      onVal={() => andra(bytDealer(val, en, valen))}
                    />
                  ))}
                </Valrad>
              ) : null}
              {steg === 'bord' ? (
                <>
                  <Valrad rubrik={ord.bord} rad={egetBordSparat(val, valen) ? andraord.bordBytt : undefined}>
                    <Kvarrad rader={kvar.bord} grupp="bord" vald={val.bord} eget={dealernsBord(val, valen)} onVal={(bord) => andra({ bord })} />
                    {borden(val, valen).map(({ bild, bord }) => (
                      <Bildval
                        key={bord.id}
                        grupp="bord"
                        bild={<Valbild bild={bild} bord={bord} />}
                        rubrik={bord.namn}
                        vald={bord.id === val.bord}
                        onVal={() => andra({ bord: bord.id })}
                      />
                    ))}
                  </Valrad>
                  <Valrad rubrik={ord.bakgrund}>
                    <Kvarrad rader={kvar.bakgrunder} grupp="bakgrund" vald={val.bakgrund} onVal={(bakgrund) => andra({ bakgrund })} />
                    {valen.bakgrunder.map(({ id, namn: rubrik, bild, visning }) => (
                      <Bildval
                        key={id}
                        grupp="bakgrund"
                        bild={<Valbild bild={bild} visning={visning} />}
                        rubrik={rubrik}
                        vald={id === val.bakgrund}
                        onVal={() => andra({ bakgrund: id })}
                      />
                    ))}
                  </Valrad>
                </>
              ) : null}
              {steg === 'namn' ? (
                <div className="grid min-w-0 gap-6">
                  <h2 className="text-2xl">{ord.uppgifter}</h2>
                  <Falt
                    ref={namn}
                    etikett={ord.namn.etikett}
                    hjalp={orden.namnhjalp}
                    fel={brist ? ord.namn.brist : undefined}
                    value={val.namn}
                    onChange={({ target }) => andra({ namn: target.value })}
                    readOnly={laddar}
                    autoComplete="off"
                    required
                  />
                  <Segment etikett={ord.sprak} val={SPRAK} valt={val.sprak} onByt={(sprak) => andra({ sprak })} />
                </div>
              ) : null}
              {steg === 'grans' ? (
                <Segment etikett={ord.grans.etikett(valuta)} val={NIVAER} valt={val.grans} onByt={(grans) => andra({ grans })} />
              ) : null}
            </fieldset>
            {steg === 'grans' ? (
              <aside className="grid min-w-0 content-start gap-5">
                <div>
                  <h2 className="text-2xl">{ord.lobbyn.rubrik}</h2>
                  <p className="mt-1 max-w-[52ch] text-md text-pretty text-skrift/75">{kortet.rad}</p>
                </div>
                <article className="flex min-h-19 min-w-0 items-center gap-4 border-y border-linje py-3.5">
                  {kortet.bild ? (
                    <span aria-hidden className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-sm bg-upphojd sm:w-28">
                      <Overbild bild={kortet.bild} />
                    </span>
                  ) : null}
                  <div className="min-w-0">
                    <h3 className="text-2xl leading-tight font-medium wrap-anywhere">{spelaren.namn}</h3>
                    <p className="mt-1 text-md text-skrift/75">{bordsfakta(spelaren, 'sv')}</p>
                  </div>
                </article>
              </aside>
            ) : null}
          </section>
        </Sidbyte>
        <div className="grid min-w-0 content-start gap-5">
          {fel ? (
            <div role="alert" className="flex items-start gap-2.5 rounded-md border border-fel/40 bg-fel/10 p-3 text-base text-fel">
              <Varningsikon aria-hidden className="mt-0.5 size-4 shrink-0" />
              <p className="min-w-0">{orden.felord(fel)}</p>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            {nasta && !last ? (
              <Knapp key="nasta" type="submit" slag="primar" storlek="stor" disabled={!levande || laddar}>
                {ord.steg.nasta(ord.steg[nasta])}
              </Knapp>
            ) : null}
            <Knapp
              key="skicka"
              ref={knapp}
              type={lasIn ? 'button' : 'submit'}
              onClick={lasIn ? () => window.location.reload() : undefined}
              slag={nasta && !last ? 'sekundar' : 'primar'}
              storlek="stor"
              disabled={!levande}
              laddar={laddar}
            >
              {last ? orden.last : orden.knapp}
            </Knapp>
          </div>
          <noscript>
            <p className="text-base text-svag">{orden.utanSkript}</p>
          </noscript>
        </div>
      </form>
      <Bekrafta
        oppen={fragar}
        slag="fara"
        rubrik={orden.lamna.rubrik}
        foljder={[orden.lamna.foljd]}
        knapp={orden.lamna.knapp}
        avbryt={orden.lamna.stanna}
        onJa={lamna}
        onAvbryt={stanna}
      />
    </Arbetssida>
  );
}

/** Det som bara spelet har kvar. Orden säger vad det är, för bilden och namnet är okända för sidan. eget är dealerns bord när det är känt. */
function Kvarrad({ rader, grupp, vald, eget, onVal }: {
  rader: readonly Kvarval[]; grupp: string; vald: string; eget?: Valen['bord'][number]; onVal(id: string): void;
}) {
  return rader.map(({ id, slag }) => (
    <Bildval
      key={id}
      grupp={grupp}
      bild={slag === 'eget' && eget ? <Valbild bild={eget.bild} bord={eget.bord} /> : <Valbild bild={null} />}
      rubrik={andraord.kvar[slag]}
      rad={slag === 'nu' ? andraord.kvar.gar : eget?.bord.namn}
      vald={id === vald}
      onVal={() => onVal(id)}
    />
  ));
}

/** En rad att välja ur, med rubrik och högst en rad text på varje sida om bilderna. */
function Valrad({ rubrik, rad, under, children }: { rubrik: string; rad?: string; under?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="font-rubrik text-2xl font-medium">{rubrik}</legend>
      {rad ? <p className="mt-1 max-w-[52ch] text-md text-pretty text-skrift/75">{rad}</p> : null}
      <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-3 sm:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] sm:gap-4">
        {children}
      </div>
      {under ? <p className="mt-3 text-base text-svag">{under}</p> : null}
    </fieldset>
  );
}
