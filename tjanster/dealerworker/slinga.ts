// Slingan: hämta ett jobb, kör det, städa och vila när kön är tom, och vänta längre efter varje fel. Ett jobb åt gången.
import { hamta, type Jobbtyp, lasOppnaMappar } from '@scout/grund-jobb';
import { loggkodFor, markDatabasen } from './felkod.ts';
import { Hanger, inom, korForsok, lamnaOkord, type Omvarld, TIDER, type Tider, tomOchSvara, vila } from './forsok.ts';
import { skapaStadning } from './stadning.ts';
import { type Jobbkoder, Jobbstopp, type Stadlager } from './typer.ts';

export type Slinga = {
  /**
   * Kör tills stoppa anropas. Tömmer först det som blev kvar efter en tidigare process. Kastar Hanger när något inte
   * slutade i tid: avsluta då processen med slutkod 1, utan att röra mapparna.
   */
  kor(): Promise<void>;
  /** Avbryter vilan och jobbet som pågår. Klar när slingan har slutat. Hur det gick säger kor. */
  stoppa(skal: 'stopp' | 'krasch'): Promise<void>;
};

type Val = Omit<Omvarld, 'nu' | 'tider'> & {
  readonly jobbkoder: Jobbkoder;
  /** Lagren som städningen tar filer ur. null stänger av den. */
  readonly stada: Stadlager | null;
  readonly nu?: () => Date;
  readonly tider?: Partial<Tider>;
};

export function skapaSlinga({ db, jobbkoder, mappar, privat, offentligt, stada, logg, nu = () => new Date(), tider: andrade }: Val): Slinga {
  const tider = { ...TIDER, ...andrade };
  const omvarld: Omvarld = { db: markDatabasen(db), mappar, privat, offentligt, logg, nu, tider };
  const stadning = stada && skapaStadning({ db: omvarld.db, mappar, lager: stada, logg, nu });
  const typer = (Object.keys(jobbkoder) as Jobbtyp[]).filter((typ) => jobbkoder[typ]);
  const avbrott = new AbortController();
  const stopp = avbrott.signal;
  let pagar: string | undefined;
  let gang: Promise<void> | undefined;

  /** Falskt när varje mapp är tom och varje rad svarad. Då frågas databasen inte om dem igen. */
  let kvar = true;
  async function tomKvar(): Promise<void> {
    if (!kvar) return;
    const jobben = new Set([...(await mappar.kvar()), ...(await lasOppnaMappar(omvarld.db, mappar.arbetare))]);
    let alla = true;
    for (const jobb of jobben) {
      if (stopp.aborted) return;
      if (!(await tomOchSvara(omvarld, jobb))) alla = false;
    }
    kvar = !alla;
  }

  /** Sant när ett jobb kördes, falskt när det inte fanns något. */
  async function ettVarv(): Promise<boolean> {
    if (typer.length === 0) return false;
    const hamtat = await hamta(omvarld.db, { typer, arbetare: mappar.arbetare, nu: nu() });
    if (!hamtat) return false;
    pagar = hamtat.id;
    if (stopp.aborted) await lamnaOkord(omvarld, hamtat);
    else if (!(await korForsok(omvarld, hamtat, jobbkoder[hamtat.typ]!, stopp))) kvar = true;
    pagar = undefined;
    return true;
  }

  async function kor(): Promise<void> {
    let paus = tider.vilaMs;
    let felIRad = 0;
    while (!stopp.aborted) {
      try {
        await tomKvar();
        if (stopp.aborted) return;
        let merAttGora = await ettVarv();
        // En fil per varv, så att ett jobb som just köades aldrig väntar på mer än en.
        if (!merAttGora && stadning && !stopp.aborted) merAttGora = await stadning.steg(stopp);
        felIRad = 0;
        if (merAttGora) {
          paus = tider.vilaMs;
          continue;
        }
        await vila(paus, stopp);
        paus = Math.min(tider.langstaVilaMs, paus * 2);
      } catch (fel) {
        if (fel instanceof Hanger) throw fel;
        felIRad += 1;
        logg('ko_fel', { kod: loggkodFor(fel), antal: felIRad });
        await vila(Math.min(tider.langstaFelMs, tider.vilaMs * 2 ** (felIRad - 1)), stopp);
      }
    }
  }

  return {
    kor() {
      gang ??= inom(kor(), tider.avslutMs, stopp).catch((fel: unknown) => {
        logg('jobb_hanger', pagar === undefined ? {} : { jobb: pagar });
        throw fel;
      });
      return gang;
    },
    async stoppa(skal) {
      avbrott.abort(skal === 'stopp' ? new Jobbstopp('stoppad') : new Jobbstopp('okant', { omtag: true }));
      await gang?.catch(() => {});
    },
  };
}
