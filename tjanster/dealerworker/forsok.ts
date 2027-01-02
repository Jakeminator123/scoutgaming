// Ett försök: raden öppnas, mappen skapas, koden körs, resultatet sparas, mappen töms och raden får sitt svar.
// Vad kön får när något går fel står i efterAvbrott, efterFel och efterNej.
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, STUDIOGRANSER, transaktion } from '@scout/grund-databas';
import { FilFel, type PrivatLager } from '@scout/grund-filer';
import { type Felkod, type Framsteg, type Hamtat, JobbFel, type Jobblage, type Jobbtyp, klart, livstecken, oppnaMapp, svaraTom, vanta as lamna } from '@scout/grund-jobb';
import { felkodFor, loggkodFor } from './felkod.ts';
import { type Allalager, type Jobbkod, type Jobblager, Jobbstopp, type Klipplager, type Logg, type Mappar, type Offentligt, type Raderingslager, type Resultat } from './typer.ts';

export type Tider = {
  /** Mellan två livstecken. */
  readonly livsteckenMs: number;
  /** Så länge får svaret på ett livstecken dröja. Sedan räknas det som missat. */
  readonly svarMs: number;
  /** Så länge har jobbkoden på sig att sluta när den ombeds. */
  readonly slappMs: number;
  /** Så länge får resultatet ta att spara, och allt som är kvar att göra efter ett stopp. */
  readonly avslutMs: number;
  /** Den första och den längsta vilan när kön är tom. */
  readonly vilaMs: number;
  readonly langstaVilaMs: number;
  /** Den längsta väntan efter fel i rad. */
  readonly langstaFelMs: number;
};
export const TIDER: Tider = {
  livsteckenMs: 30_000, svarMs: 20_000, slappMs: 20_000, avslutMs: 40_000, vilaMs: 2_000, langstaVilaMs: 15_000, langstaFelMs: 300_000,
};
/** Så många livstecken i rad utan svar. Sedan kan kön ha gett jobbet till någon annan. */
const FLEST_MISSAR = 3;

export type Omvarld = {
  /** Poolen ur markDatabasen. */
  readonly db: Databaspool;
  readonly mappar: Mappar;
  /** Ger ett försök dess fillager, som lägger det hämtade i mappen. */
  readonly privat: (cacheMapp: string) => PrivatLager;
  /** Det publika lagret. Jobbet radera-person får ta bort där, och kapa-tagning spara filmklipp. Inget annat jobb når det. */
  readonly offentligt: Offentligt;
  readonly logg: Logg;
  readonly nu: () => Date;
  readonly tider: Tider;
};

/** Koden skriver kanske fortfarande i mappen. Processen ska avslutas utan att tömma eller svara. Nästa start gör det. */
export class Hanger extends Error {
  override readonly name = 'Hanger';
}

/** Svaret, eller Hanger när tiden är ute. Med fran börjar tiden först när den signalen bryts. */
export async function inom<T>(arbete: Promise<T>, ms: number, fran?: AbortSignal): Promise<T> {
  const ute = Promise.withResolvers<never>();
  let klocka: NodeJS.Timeout | undefined;
  const starta = (): void => {
    klocka = setTimeout(() => ute.reject(new Hanger('tiden är ute')), ms);
  };
  if (!fran || fran.aborted) starta();
  else fran.addEventListener('abort', starta, { once: true });
  try {
    return await Promise.race([arbete, ute.promise]);
  } finally {
    clearTimeout(klocka);
    fran?.removeEventListener('abort', starta);
  }
}

/** Sant när hela tiden har gått, falskt när signalen bröts. */
export const vila = (ms: number, avbryt: AbortSignal): Promise<boolean> =>
  vanta(ms, undefined, { signal: avbryt }).then(() => true, () => false);

type Slut =
  | Resultat
  | { readonly lage: 'stopp' }
  | { readonly lage: 'avbrutet' }
  | { readonly lage: 'forlorat' }
  | { readonly lage: 'misslyckat'; readonly kod: Felkod; readonly omtag: boolean };

const arJobbFel = (fel: unknown, kod: JobbFel['kod']): boolean => fel instanceof JobbFel && fel.kod === kod;

/** Skälet bakom avbryt är alltid ett Jobbstopp: ur stoppa(), ur ett livstecken eller ur tidsgränsen. */
function efterAvbrott({ kod, omtag }: Jobbstopp): Slut {
  if (kod === 'stoppad') return { lage: 'stopp' };
  if (kod === 'avbruten') return { lage: 'avbrutet' };
  if (kod === 'forlorad') return { lage: 'forlorat' };
  return { lage: 'misslyckat', kod, omtag };
}

const efterFel = (fel: unknown): Slut => (arJobbFel(fel, 'forlorat') ? { lage: 'forlorat' } : { lage: 'misslyckat', ...felkodFor(fel) });

/** Kön tog inte emot slutet. Vad den får i stället, i en ny transaktion. */
function efterNej(slut: Slut, fel: unknown): Slut {
  if (slut.lage === 'klart' && arJobbFel(fel, 'avbrutet')) return { lage: 'avbrutet' };
  // Ett betalt jobb går inte att lämna tillbaka.
  if (slut.lage === 'stopp' && arJobbFel(fel, 'felformad')) return { lage: 'misslyckat', kod: 'stoppad', omtag: false };
  return efterFel(fel);
}

/**
 * Lagret bundet till försöket. När avbryt är brutet nekas varje nytt anrop innan det rör disken. Ett anrop som redan pågår kan
 * skapa mappen på nytt, så det står i pagar tills det har slutat.
 *
 * Bara jobbet radera-person får taBort, och bara kapa-tagning sparaFilmklipp. För en annan typ finns de inte alls, och Jobbkoder
 * nekar redan en sådan kod.
 */
function bind(lager: PrivatLager, offentligt: Offentligt, typ: Jobbtyp, avbryt: AbortSignal, pagar: Set<Promise<unknown>>): Allalager {
  const kor = <T>(egen: AbortSignal | undefined, anrop: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const svar = anrop(egen ? AbortSignal.any([avbryt, egen]) : avbryt);
    const slutat = (): void => void pagar.delete(svar);
    pagar.add(svar);
    svar.then(slutat, slutat);
    return svar;
  };
  const alla: Jobblager = {
    spara: (post, innehall, egen) => kor(egen, (signal) => lager.spara(post, innehall, signal)),
    provaMetadata: (post, egen) => kor(egen, (signal) => lager.provaMetadata(post, signal)),
    provaInnehall: (post, egen) => kor(egen, (signal) => lager.provaInnehall(post, signal)),
    medProvadFil: (post, gor, egen) => kor(egen, (signal) => lager.medProvadFil(post, gor, signal)),
  };
  const adressenNekar: Allalager['adressenNekar'] = (sokvag, egen) => kor(egen, (signal) => offentligt.adressenNekar(sokvag, signal));
  const radering: Raderingslager = {
    ...alla,
    taBort: (fil, egen) => kor(egen, (signal) => lager.taBort(fil, signal)),
    publikt: { taBort: (fil, egen) => kor(egen, (signal) => offentligt.publikt.taBort(fil, signal)) },
    adressenNekar,
  };
  const klippning: Klipplager = {
    ...alla,
    sparaFilmklipp: (fil, innehall, egen) => kor(egen, async (signal) => {
      // Det publika lagret tar ingen signal, så ett försök som är slut nekas här.
      if (signal.aborted) throw new FilFel('avbruten');
      if (fil.slag !== 'filmklipp' || fil.store !== 'public' || fil.personId !== null) throw new FilFel('nekad');
      // Utan val: en kopia ute på nätet ska vara borta inom en timme när personen raderas.
      await offentligt.publikt.spara(fil, innehall);
    }),
    adressenNekar,
  };
  const lagret: Jobblager = typ === 'radera-person' ? radering : typ === 'kapa-tagning' ? klippning : alla;
  return lagret as Allalager;
}

/** Kör koden med livstecken och tidsgräns. Kastar bara Hanger. Efteråt är avbryt alltid brutet, och pagar har det som inte har slutat än. */
async function korKoden(
  { db, mappar, privat, offentligt, logg, nu, tider }: Omvarld, hamtat: Hamtat, kod: Jobbkod<Allalager>, stopp: AbortSignal, pagar: Set<Promise<unknown>>,
): Promise<Slut> {
  const eget = new AbortController();
  const avbryt = AbortSignal.any([stopp, eget.signal]);
  const avsluta = (felkod: Felkod, omtag = false): void => eget.abort(new Jobbstopp(felkod, { omtag }));

  let osant: Framsteg | null = null;
  let missar = 0;
  const horAv = async (): Promise<void> => {
    const framsteg = osant;
    try {
      const svar = await inom(livstecken(db, hamtat, { framsteg, nu: nu() }), tider.svarMs);
      missar = 0;
      if (osant === framsteg) osant = null;
      if (svar === 'avbryt') avsluta('avbruten');
      if (svar === 'forlorat') avsluta('forlorad');
    } catch (fel) {
      // Framsteget har fel form. Det är ett fel i jobbkoden, och nästa livstecken hade fallit på samma sätt.
      if (fel instanceof JobbFel) return avsluta('okant');
      missar += 1;
      logg('ko_fel', { jobb: hamtat.id, kod: loggkodFor(fel), antal: missar });
      if (missar >= FLEST_MISSAR) avsluta('databas', true);
    }
  };
  const klar = new AbortController();
  const puls = (async () => {
    while (await vila(tider.livsteckenMs, klar.signal)) await horAv();
  })();
  const slutaHoraAv = (): Promise<void> => {
    klar.abort();
    return puls;
  };
  const grans = setTimeout(() => avsluta('tidsgrans', true), hamtat.tidsgransS * 1000);

  try {
    await oppnaMapp(db, hamtat, nu());
    const { plats, hamtat: cacheMapp } = await mappar.oppna(hamtat.id);
    logg('mapp_oppnad', { jobb: hamtat.id });
    avbryt.throwIfAborted();
    const framsteg = (nytt: Framsteg): void => {
      osant = nytt;
    };
    const mapp = {
      async plats(namn: string): Promise<string> {
        // Hämtas jobbet igen har mappen samma namn. Det som är kvar av det här försöket får inte skriva i den.
        avbryt.throwIfAborted();
        return plats(namn);
      },
    };
    const lager = bind(privat(cacheMapp), offentligt, hamtat.typ, avbryt, pagar);
    const resultat = await inom(kod({ hamtat, db, privat: lager, mapp, avbryt, framsteg }), tider.slappMs, avbryt);
    // Varken klart eller vanta tar emot något framsteg, så det sista skickas före.
    await slutaHoraAv();
    if (osant !== null) await horAv();
    avbryt.throwIfAborted();
    return resultat;
  } catch (fel) {
    if (fel instanceof Hanger) throw fel;
    return avbryt.aborted ? efterAvbrott(avbryt.reason as Jobbstopp) : efterFel(fel);
  } finally {
    clearTimeout(grans);
    // Slutet är redan bestämt. Det här når bara det som koden startade och inte väntade på.
    avsluta('stoppad');
    await slutaHoraAv();
  }
}

/** Felet släpps alltid ut ur transaktionen, så att resultatets rader rullas tillbaka. */
async function skicka({ db, nu, tider }: Omvarld, hamtat: Hamtat, slut: Exclude<Slut, { lage: 'forlorat' }>): Promise<Jobblage> {
  if (slut.lage === 'stopp' || slut.lage === 'vanta') {
    await lamna(db, hamtat, slut.lage === 'vanta' ? slut.till : nu());
    return 'queued';
  }
  const val = { granser: STUDIOGRANSER };
  if (slut.lage !== 'klart') return transaktion(db, (tx) => klart(tx, hamtat, slut, nu()), val);
  const sparat = transaktion(db, async (tx) => {
    await slut.las?.(tx);
    const lage = await klart(tx, hamtat, { lage: 'klart' }, nu());
    await slut.spara?.(tx);
    return lage;
  }, val);
  return inom(sparat, tider.avslutMs);
}

/** Ger kön slutet. Svarar den inte alls lämnas jobbet till sin lease, och nästa städning tar hand om det. */
async function svaraKon(omvarld: Omvarld, hamtat: Hamtat, forst: Slut): Promise<void> {
  const { logg } = omvarld;
  const { id: jobb, typ, forsok } = hamtat;
  for (let slut = forst; ;) {
    if (slut.lage === 'forlorat') return logg('jobb_forlorat', { jobb, typ, forsok });
    try {
      const lage = await skicka(omvarld, hamtat, slut);
      if (lage === 'succeeded') return logg('jobb_klart', { jobb, typ, forsok, lage });
      if (lage === 'cancelled') return logg('jobb_avbrutet', { jobb, typ, forsok, lage });
      if (slut.lage === 'misslyckat') return logg('jobb_misslyckat', { jobb, typ, forsok, lage, kod: slut.kod });
      return logg('jobb_lamnat', { jobb, typ, forsok, lage });
    } catch (fel) {
      if (fel instanceof Hanger) throw fel;
      const nasta = efterNej(slut, fel);
      if (slut.lage === 'misslyckat' && nasta.lage !== 'forlorat') return logg('ko_fel', { jobb, kod: loggkodFor(fel), antal: 1 });
      slut = nasta;
    }
  }
}

/** Tömmer jobbets mapp och svarar för raden. Sant när båda är gjorda. Får aldrig anropas medan jobbets kod kör. */
export async function tomOchSvara({ db, mappar, logg, nu }: Omvarld, jobb: string): Promise<boolean> {
  if (!(await mappar.tom(jobb))) {
    logg('mapp_kvar', { jobb });
    return false;
  }
  try {
    await svaraTom(db, { jobbId: jobb, arbetare: mappar.arbetare, nu: nu() });
  } catch (fel) {
    logg('ko_fel', { jobb, kod: loggkodFor(fel), antal: 1 });
    return false;
  }
  logg('mapp_tom', { jobb });
  return true;
}

/** Koden är den som Jobbkoder har för jobbets typ. Sant när mappen är tom och svarad för. Kastar Hanger när koden, dess filer eller sparandet inte slutar: då är inget tömt. */
export async function korForsok(omvarld: Omvarld, hamtat: Hamtat, kod: Jobbkod<Allalager>, stopp: AbortSignal): Promise<boolean> {
  omvarld.logg('jobb_hamtat', { jobb: hamtat.id, typ: hamtat.typ, forsok: hamtat.forsok });
  const pagar = new Set<Promise<unknown>>();
  await svaraKon(omvarld, hamtat, await korKoden(omvarld, hamtat, kod, stopp, pagar));
  await inom(Promise.allSettled(pagar), omvarld.tider.slappMs);
  return tomOchSvara(omvarld, hamtat.id);
}

/** Stoppet kom medan jobbet hämtades. Det har ingen mapp än, så bara kön får ett svar. */
export const lamnaOkord = (omvarld: Omvarld, hamtat: Hamtat): Promise<void> => svaraKon(omvarld, hamtat, { lage: 'stopp' });
