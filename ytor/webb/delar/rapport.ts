// Ren kod: valet ur adressen, och rapporten ur planbokens rader. Node kör inte .tsx, så allt som går att räkna ut ligger här.
import type { Bolagsrad, Ekonomirad, Oren, Scoutdel } from '@scout/grund-planbok/rapport';
import { antal, belopp } from '@scout/visning-utseende/belopp';
import { rapportord } from '../texter/rapport.ts';
import { type Dagar, DYGN, lagg, perioder, perValuta } from './veckan.ts';

/** valuta är null när adressen inte säger någon, eller något som inte är en valuta. */
export type Rapportval = { dagar: Dagar; valuta: string | null };

/** Allt i en enda valuta. fore är null utan rundor före. scout är null på bolagets sida. */
export type Rapport = {
  dagar: Dagar;
  valuta: string;
  valutor: readonly string[];
  summa: Ekonomirad;
  fore: Ekonomirad | null;
  scout: Scoutdel | null;
  /** Varje dag i perioden, äldst först. En dag utan rundor är 0. */
  perDag: readonly { dag: string; rundor: number; insats: Oren; netto: Oren }[];
  /** Störst insats först. */
  spelen: readonly (Ekonomirad & { spelId: string; namn: string })[];
};

/** Något annat än 30 dagar är 7. Valutan prövas mot raderna i valjValuta. */
export function lasVal(sok: URLSearchParams): Rapportval {
  const valuta = sok.get('valuta');
  return { dagar: sok.get('dagar') === '30' ? 30 : 7, valuta: valuta !== null && /^[A-Z]{3}$/.test(valuta) ? valuta : null };
}

/** Den önskade om den finns i perioden, annars den med störst insats, annars bolagets. */
export function valjValuta(
  rader: readonly Ekonomirad[],
  onskad: string | null,
  hemvaluta: string,
): { valuta: string; valutor: readonly string[] } {
  const valutor = storstForst(perValuta(rader)).map(({ valuta }) => valuta);
  return { valuta: valutor.find((en) => en === onskad) ?? valutor[0] ?? hemvaluta, valutor };
}

/** Raden för en valuta, 0 utan rundor. Anropas bara när läsningen lyckades. */
export function summaI(rader: readonly Ekonomirad[], valuta: string): Ekonomirad {
  return perValuta(rader).find((en) => en.valuta === valuta) ?? { valuta, rundor: 0, insats: 0, ater: 0, netto: 0 };
}

/** Scouts egna spelares del av raderna i en valuta. */
export function scoutsDel(rader: readonly (Ekonomirad & { varavScout: Scoutdel })[], valuta: string): Scoutdel {
  const delar = rader.filter((rad) => rad.valuta === valuta).map(({ varavScout }) => varavScout);
  return { rundor: lagg(delar, 'rundor'), insats: lagg(delar, 'insats'), ater: lagg(delar, 'ater') };
}

/** Störst insats först, och lika i en fast ordning. */
export function storstForst<Rad extends Ekonomirad>(rader: readonly Rad[], nyckel: (rad: Rad) => string = ({ valuta }) => valuta): readonly Rad[] {
  return rader.toSorted((a, b) => b.insats - a.insats || (nyckel(a) < nyckel(b) ? -1 : 1));
}

export function byggRapport({ rader, fore, namn, val, hemvaluta, nu, medScout }: {
  rader: readonly Bolagsrad[];
  fore: readonly Bolagsrad[];
  namn: ReadonlyMap<string, string>;
  val: Rapportval;
  hemvaluta: string;
  nu: Date;
  medScout: boolean;
}): Rapport {
  const { valuta, valutor } = valjValuta(rader, val.valuta, hemvaluta);
  const egna = rader.filter((rad) => rad.valuta === valuta);
  const fran = perioder(nu, val.dagar).nu.fran.getTime();
  return {
    dagar: val.dagar,
    valuta,
    valutor,
    summa: summaI(egna, valuta),
    // Utan rundor före finns inget att jämföra med. Då är det null och aldrig 0.
    fore: perValuta(fore).find((en) => en.valuta === valuta) ?? null,
    scout: medScout ? scoutsDel(egna, valuta) : null,
    perDag: Array.from({ length: val.dagar }, (_, nr) => {
      const dag = new Date(fran + nr * DYGN).toISOString().slice(0, 10);
      const { rundor, insats, netto } = summaI(egna.filter((rad) => rad.dag === dag), valuta);
      return { dag, rundor, insats, netto };
    }),
    spelen: storstForst(
      [...Map.groupBy(egna, ({ spelId }) => spelId)].map(([spelId, spelets]) => ({
        ...summaI(spelets, valuta),
        spelId,
        namn: namn.get(spelId) ?? rapportord.borttaget,
      })),
      ({ spelId }) => spelId,
    ),
  };
}

export type Riktning = 'upp' | 'ner' | 'lika';

/** Pilen och meningen. null utan en period att jämföra med, eller när ett tal inte går att läsa. valuta null är ett antal. */
export function forandringen(nu: number, fore: number | null, valuta: string | null): { riktning: Riktning; text: string } | null {
  if (fore === null || !Number.isSafeInteger(nu) || !Number.isSafeInteger(fore)) return null;
  const riktning = nu > fore ? 'upp' : nu < fore ? 'ner' : 'lika';
  return { riktning, text: rapportord.forandring[riktning](valuta === null ? antal(fore) : belopp(fore, valuta)) };
}

export type Stapel = { dag: string; /** 0 till 100, av den högsta. */ hojd: number; text: string };

const DAG = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Dagarna så som de ritas. text är hela raden, för den som pekar och i listan under. hogst är meningen för skärmläsaren. */
export function staplar({ perDag, valuta }: Pick<Rapport, 'perDag' | 'valuta'>): { staplar: readonly Stapel[]; hogst: string } {
  const topp = perDag.reduce((hogst, dag) => (dag.insats > hogst.insats ? dag : hogst));
  const { tal, perDag: ord } = rapportord;
  return {
    staplar: perDag.map(({ dag, rundor, insats, netto }) => ({
      dag: DAG.format(new Date(dag)),
      hojd: topp.insats > 0 ? (insats / topp.insats) * 100 : 0,
      text: rundor === 0
        ? ord.tom
        : `${tal.insats} ${belopp(insats, valuta)} · ${tal.resultat} ${belopp(netto, valuta)} · ${tal.rundor} ${antal(rundor)}`,
    })),
    hogst: ord.hogst(belopp(topp.insats, valuta), DAG.format(new Date(topp.dag))),
  };
}

/** Länken till ett annat val. valuta är null när det bara finns en. vag får sluta med #plats, för en rapport längre ner på sidan. */
export function valvag(vag: string, dagar: Dagar, valuta: string | null): string {
  const [stig = '', plats] = vag.split('#');
  const fraga = new URLSearchParams({ dagar: String(dagar), ...(valuta === null ? {} : { valuta }) });
  return `${stig}?${fraga}${plats === undefined ? '' : `#${plats}`}`;
}
