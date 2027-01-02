'use client';

import { SLUTORD } from '@scout/innehall-rorelsescheman/lasbar-rad';
import { STAMNINGAR } from '@scout/spel-blackjack/kontrakt/onskan';
import { Falt, Knapp } from '@scout/visning-utseende';
import { PilNer } from '@scout/visning-utseende/ikoner';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { klippnyckeln, kortnyckeln, TEXTGRANS } from '../../../delar/klippforsok.ts';
import { Efterat, useKlippforsok } from '../../../delar/klippval.tsx';
import type { Klipprad, Kortdirektiv } from '../../../klippvalsrutter.ts';
import { direktiv as ord } from '../../../texter/direktiv.ts';
import { kartan } from '../../../texter/kartan.ts';
import { stamningsord } from '../../../texter/stamningar.ts';

/** Räknaren syns när så här många tecken är kvar, och läses upp vid varje steg. */
const NARA = [0, 10, 50] as const;
const HUR_OFTA = ['sallan', 'ibland', 'ofta'] as const;
/** Som FALTKLASS i visning/utseende, men högre. Texten är 17 px på telefon, annars zoomar iPhone in. */
const TEXTRUTAN =
  'block min-h-28 w-full min-w-0 resize-y rounded-md border border-faltkant bg-dampad px-3 py-2.5 text-lg text-skrift sm:text-md ' +
  'transition-[border-color] duration-150 hover:border-svag focus:border-accent';
const DELEN = 'flex min-w-0 flex-col gap-4';

/**
 * Det ägaren skriver på kortet, och under det sådant som är skrivet på rutans andra kort. Nyckeln ska bära dealern och rutan. Ingen
 * Spara-knapp: en text sparas när fältet lämnas eller försvinner, och ett val direkt. Texten som inte är sparad ligger i försöket, på
 * sitt eget kort, och aldrig här.
 */
export function Direktivet({ kortets, rutans }: { kortets: Kortdirektiv | null; rutans: readonly Kortdirektiv[] }): ReactNode {
  const nyckeln = ({ kort }: Kortdirektiv): string => kortnyckeln(kort);
  // Ett kort som töms står kvar tills man byter ruta, för annars hade Ångra försvunnit med det.
  const [sedda, setSedda] = useState(rutans);
  const nya = rutans.filter((en) => !sedda.some((sedd) => nyckeln(sedd) === nyckeln(en)));
  if (nya.length > 0) setSedda([...sedda, ...nya]);
  const andra = [...sedda, ...nya].filter((en) => !kortets || nyckeln(en) !== nyckeln(kortets))
    .map((sedd) => rutans.find((en) => nyckeln(en) === nyckeln(sedd)) ?? sedd);
  return (
    <section aria-label={ord.rubrik} data-direktiv className="flex min-w-0 flex-col gap-5">
      <div>
        <h3 className="text-lg">{ord.rubrik}</h3>
        <p className="mt-1 text-base text-pretty text-svag">{ord.galler}</p>
      </div>
      {kortets ? <Kortfalten key={nyckeln(kortets)} kort={kortets} /> : null}
      {andra.map((en) => (
        <section key={nyckeln(en)} aria-label={ord.rutans} className="flex min-w-0 flex-col gap-3 border-t border-linje pt-4">
          <div>
            <h4 className="text-md font-medium">{ord.rutans}</h4>
            <p className="mt-1 text-base text-pretty text-svag">{ord.rutansRad}</p>
          </div>
          <Kortfalten kort={en} />
        </section>
      ))}
    </section>
  );
}

function Kortfalten({ kort }: { kort: Kortdirektiv }) {
  const { lage: { utkast, angras, sist }, kortetNu, andraKort } = useKlippforsok();
  const nyckel = kortnyckeln(kort.kort);
  const { beskrivning, stamning, lugn } = kortetNu(kort);
  return (
    <div data-klippnyckel={nyckel} tabIndex={-1} className={DELEN}>
      <Textfaltet mal={kort} nyckel={nyckel} sparad={beskrivning} etikett={ord.text} hjalp={ord.exempel} />
      <Stamningen nyckel={nyckel} sparad={stamning} tomt={ord.ingen} onValj={(ny) => andraKort(kort, { stamning: ny })} />
      <FlerVal>
        <Kryss nyckel={nyckel} namn={ord.lugn} rad={ord.lugnRad} sparat={lugn} onByt={(ny) => andraKort(kort, { lugn: ny })} />
      </FlerVal>
      {/* Utan Spara-knapp säger inget annat att det gick. */}
      <output className="text-base text-svag empty:absolute">{angras === nyckel && sist?.klipp !== nyckel && !utkast.has(nyckel) ? ord.sparat : null}</output>
      <Efterat nyckel={nyckel} hande={ord.hande(utkast.has(nyckel))} />
    </div>
  );
}

/** En variants egna fält. Tom text och stämning är kortets. Ritar inget när klippet inte är variant. */
export function Variantfalten({ rad }: { rad: Klipprad }): ReactNode {
  const { lage: { utkast }, variantenNu, andraVariant } = useKlippforsok();
  const nu = variantenNu(rad);
  if (!nu) return null;
  const nyckel = klippnyckeln(rad);
  const forKlippet = <span className="sr-only">{ord.forKlippet(rad.namn)}</span>;
  return (
    <div data-variantfalt className={DELEN}>
      {/* Utan ett eget värde räknar spelaren Ibland. */}
      <Hurofta nyckel={nyckel} sparat={nu.hurOfta ?? 'ibland'} tillagg={forKlippet} onValj={(hurOfta) => andraVariant(rad, { hurOfta })} />
      {/* En text som inte är sparad ska synas, också när man kommer tillbaka till rutan. */}
      <FlerVal tillagg={forKlippet} oppen={utkast.has(nyckel)}>
        <Textfaltet mal={rad} nyckel={nyckel} sparad={nu.beskrivning} etikett={<>{ord.egenText}{forKlippet}</>} hjalp={ord.textSomKortet} />
        <Stamningen nyckel={nyckel} sparad={nu.stamning} tomt={ord.somKortet} tillagg={forKlippet} onValj={(stamning) => andraVariant(rad, { stamning })} />
        <Kryss nyckel={nyckel} namn={ord.styrs} tillagg={forKlippet} rad={ord.styrsRad} sparat={nu.styrs} onByt={(styrs) => andraVariant(rad, { styrs })} />
        <Slutordet namn={ord.slutord + ord.forKlippet(rad.namn)} sparat={nu.slutord} onSpara={(slutord) => andraVariant(rad, { slutord })} />
      </FlerVal>
    </div>
  );
}

/** Beskedet på klippets rad. Ligger en text kvar osparad handlar det om den, annars om valet. */
export function KlippetsEfterat({ rad }: { rad: Klipprad }): ReactNode {
  const nyckel = klippnyckeln(rad);
  const { lage: { utkast } } = useKlippforsok();
  return utkast.has(nyckel) ? <Efterat nyckel={nyckel} hande={ord.hande(true)} /> : <Efterat nyckel={nyckel} />;
}

/** Kör det sista `gor` när delen försvinner, till exempel när man väljer en annan ruta. */
function useNarDenForsvinner(gor: () => void): void {
  const senaste = useRef(gor);
  useEffect(() => {
    senaste.current = gor;
  });
  useEffect(() => () => senaste.current(), []);
}

function Textfaltet({ mal, nyckel, sparad, etikett, hjalp }: {
  mal: Kortdirektiv | Klipprad; nyckel: string; sparad: string | null; etikett: ReactNode; hjalp: string;
}) {
  const { lage: { utkast, sist }, skriv, lamna, losKrock } = useKlippforsok();
  const id = useId();
  const det = utkast.get(nyckel);
  const text = det?.text ?? sparad ?? '';
  const kvar = Math.max(0, TEXTGRANS - text.length);
  const steget = NARA.find((steg) => kvar <= steg);
  const gickInte = sist?.klipp === nyckel && sist.hande.slag === 'fel' && ['oklart', 'utan_svar', 'gick_inte'].includes(sist.hande.fel);
  useNarDenForsvinner(() => lamna(nyckel));
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium">
        {etikett}
      </label>
      <textarea
        id={id} value={text} maxLength={TEXTGRANS} rows={3} aria-describedby={`${id}-hjalp`} className={TEXTRUTAN}
        onChange={(handelse) => skriv(mal, handelse.target.value)} onBlur={() => lamna(nyckel)}
      />
      <div className="flex min-w-0 flex-wrap justify-between gap-x-4 text-sm text-svag">
        <p id={`${id}-hjalp`}>{hjalp}</p>
        {steget === undefined ? null : <p aria-hidden className="font-tal">{ord.kvar(kvar)}</p>}
      </div>
      <output className="sr-only">{steget === undefined ? null : ord.kvarUpplast(steget)}</output>
      {det?.lage === 'krock' ? (
        <section aria-label={ord.krocken} data-krock className="mt-2 flex min-w-0 flex-col gap-3 rounded-lg border border-faltkant p-3">
          <div className="min-w-0">
            <p className="text-base font-medium">{ord.sparadNu}</p>
            <p className="mt-1 text-base wrap-break-word whitespace-pre-wrap text-svag">{sparad ?? ord.ingenText}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Knapp onClick={() => losKrock(mal, 'min')}>{ord.behallMin}</Knapp>
            <Knapp onClick={() => losKrock(mal, 'sparad')}>{ord.taSparade}</Knapp>
          </div>
        </section>
      ) : null}
      {det && det.lage !== 'krock' && gickInte ? (
        <Knapp className="mt-1 self-start" onClick={() => lamna(nyckel)}>
          {ord.sparaIgen}
        </Knapp>
      ) : null}
    </div>
  );
}

/**
 * Det valda medan servern svarar. Det visas dämpat, och går det inte att spara visar knappen det som gäller igen. `nyckel` är kortets
 * eller klippets, som felet står på.
 */
function useValet<T>(nyckel: string, sparat: T, onValj: (val: T) => void) {
  const { lage: { sist } } = useKlippforsok();
  const [onskat, setOnskat] = useState<{ readonly val: T } | null>(null);
  if (onskat && (onskat.val === sparat || sist?.klipp === nyckel)) setOnskat(null);
  const valt = onskat ? onskat.val : sparat;
  const valj = (val: T): void => {
    if (val === valt) return;
    setOnskat({ val });
    onValj(val);
  };
  return { valt, valj, 'aria-busy': onskat !== null || undefined };
}

/** Knappar, inte radioknappar: med piltangenter hade varje steg sparats. En sparad stämning som spelet inte har står kvar som den är. */
function Stamningen({ nyckel, sparad, tomt, tillagg, onValj }: {
  nyckel: string; sparad: string | null; tomt: string; tillagg?: ReactNode; onValj: (stamning: string | null) => void;
}) {
  const { valt, valj, ...sparar } = useValet(nyckel, sparad, onValj);
  const okand = sparad !== null && !STAMNINGAR.some((en) => en === sparad);
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-base font-medium">{ord.stamning}{tillagg}</legend>
      <div className="flex flex-wrap gap-2">
        {[null, ...STAMNINGAR, ...(okand ? [sparad] : [])].map((en) => (
          <Knapp key={en ?? ''} {...sparar} aria-pressed={en === valt} className="px-3 wrap-anywhere" onClick={() => valj(en)}>
            {en === null ? tomt : stamningsord(en)}
          </Knapp>
        ))}
      </div>
      {okand ? <p className="mt-2 text-sm text-pretty text-svag">{ord.okandStamning}</p> : null}
    </fieldset>
  );
}

type HurOfta = (typeof HUR_OFTA)[number];
function Hurofta({ nyckel, sparat, tillagg, onValj }: { nyckel: string; sparat: HurOfta; tillagg: ReactNode; onValj: (hurOfta: HurOfta) => void }) {
  const { valt, valj, ...sparar } = useValet(nyckel, sparat, onValj);
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-base font-medium">{ord.hurOfta}{tillagg}</legend>
      <div className="grid grid-cols-3 gap-2">
        {HUR_OFTA.map((en) => (
          <Knapp key={en} {...sparar} aria-pressed={en === valt} className="min-w-0 px-2" onClick={() => valj(en)}>
            {kartan.hurOfta[en]}
          </Knapp>
        ))}
      </div>
    </fieldset>
  );
}

function Kryss({ nyckel, namn, tillagg, rad, sparat, onByt }: {
  nyckel: string; namn: string; tillagg?: ReactNode; rad: string; sparat: boolean; onByt: (vald: boolean) => void;
}) {
  const id = useId();
  const { valt, valj, ...sparar } = useValet(nyckel, sparat, onByt);
  return (
    <div className="min-w-0">
      <label className="flex min-h-14 cursor-pointer items-center gap-4 rounded-lg border border-faltkant bg-dampad px-4 py-3 transition-colors duration-150 hover:bg-upphojd has-checked:border-accent has-aria-busy:opacity-60">
        <input type="checkbox" {...sparar} checked={valt} aria-describedby={id} onChange={(handelse) => valj(handelse.target.checked)} className="size-6 shrink-0 accent-accent" />
        <span className="min-w-0 text-md font-medium">{namn}{tillagg}</span>
      </label>
      <p id={id} className="mt-1.5 text-sm text-pretty text-svag">{rad}</p>
    </div>
  );
}

/** Sparas när fältet lämnas eller försvinner. Ett ord med fel tecken skickas aldrig, och felet står vid fältet. */
function Slutordet({ namn, sparat, onSpara }: { namn: string; sparat: string | null; onSpara: (slutord: string | null) => void }) {
  const [skrivet, setSkrivet] = useState<string | null>(null);
  const [lamnat, setLamnat] = useState(false);
  const { foreStangning } = useKlippforsok();
  const ordet = skrivet?.trim() ?? sparat ?? '';
  // Sparat: då visar fältet det som gäller, så att Ångra syns här.
  if (skrivet !== null && ordet === (sparat ?? '')) setSkrivet(null);
  const fel = ordet !== '' && !SLUTORD.test(ordet);
  const spara = (): void => {
    if (!fel && ordet !== (sparat ?? '')) onSpara(ordet || null);
  };
  useNarDenForsvinner(spara);
  // Ordet ligger bara i fältet, så försöket måste få det innan hela sidan stängs.
  useEffect(() => foreStangning(spara));
  return (
    <Falt
      etikett={ord.slutord} aria-label={namn} hjalp={ord.slutordRad} fel={fel && lamnat ? ord.slutordFel : null} value={skrivet ?? sparat ?? ''} autoCapitalize="none" autoComplete="off" spellCheck={false}
      onChange={(handelse) => {
        setSkrivet(handelse.target.value.toLowerCase());
        setLamnat(false);
      }}
      onBlur={() => {
        setLamnat(true);
        spara();
      }}
    />
  );
}

/** Det man sällan behöver. Öppnas med Enter och läses som hopfällt. */
function FlerVal({ tillagg, oppen = false, children }: { tillagg?: ReactNode; oppen?: boolean; children: ReactNode }) {
  const [visas, setVisas] = useState(oppen);
  return (
    <details open={visas} onToggle={(handelse) => setVisas(handelse.currentTarget.open)} className="min-w-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-md font-medium hover:text-accent [&::-webkit-details-marker]:hidden">
        <span>{ord.flerVal}{tillagg}</span>
        <PilNer aria-hidden className={`size-4 shrink-0 text-svag transition-transform duration-150 ${visas ? 'rotate-180' : ''}`} />
      </summary>
      <div className="mt-2 flex flex-col gap-4">{children}</div>
    </details>
  );
}
