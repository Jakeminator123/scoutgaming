// Pengarna på chefens översikt, i en valuta åt gången. Webben räknar inget eget: allt är planbokens rader.
import { type Bolag, kravBehorighet, lasBolag, lasBolagen, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { aktivaSpelare, type Chefsrad, chefsrapport, type Ekonomirad, type Oren, type Scoutdel, type Valuta } from '@scout/grund-planbok/rapport';
import { type Rapport, type Rapportval, scoutsDel, storstForst, summaI, valjValuta, valvag } from '../../delar/rapport.ts';
import { perioder, perValuta } from '../../delar/veckan.ts';
import { rapportord } from '../../texter/rapport.ts';

/** Ett borttaget bolag har kvar namnet och pengarna, men slug är null: dess sida finns inte. namn är null när bolaget inte gick att läsa. */
export type Bolagstal = Ekonomirad & { bolagId: string; aktiva: number; namn: string | null; slug: string | null };
export type Oversikt = Omit<Rapport, 'perDag' | 'spelen' | 'scout'> & {
  scout: Scoutdel;
  /** Spelare med minst en runda hos något bolag. Aldrig summan av bolagens: en spelare kan ha spelat hos två. */
  aktiva: number;
  /** null utan rundor före. */
  aktivaFore: number | null;
  /** Störst insats först. Ett bolag utan rundor i valutan står inte med. */
  bolagen: readonly Bolagstal[];
};

/** Hela översikten i samma läsning. Går en del inte att läsa finns ingen alls, och sidan säger det. */
export async function lasOversikten(tx: Tx, aktor: ScoutAktor, { val, nu }: { val: Rapportval; nu: Date }): Promise<Oversikt> {
  const bevis = await kravBehorighet(tx, aktor, null, 'rapport.lasa_alla');
  const period = perioder(nu, val.dagar);
  const rader = await chefsrapport(tx, bevis, { period: period.nu });
  return byggOversikt({
    val,
    // lasBolagen ger inte de borttagna, så bolagen bakom raderna läses för sig. Samma bolag två gånger gör inget.
    bolagen: [...(await lasBolagen(tx, aktor)), ...(await lasBolag(tx, rader.map(({ bolagId }) => bolagId))).values()],
    rader,
    fore: await chefsrapport(tx, bevis, { period: period.fore }),
    aktiva: await aktivaSpelare(tx, bevis, { period: period.nu }),
    aktivaFore: await aktivaSpelare(tx, bevis, { period: period.fore }),
  });
}

type Aktiva = readonly { valuta: Valuta; aktiva: number }[];

export function byggOversikt({ val, bolagen, rader, fore, aktiva, aktivaFore }: {
  val: Rapportval;
  /** Alla som inte är borttagna, och varje bolag som har en rad. */
  bolagen: readonly Bolag[];
  rader: readonly Chefsrad[];
  fore: readonly Chefsrad[];
  aktiva: Aktiva;
  aktivaFore: Aktiva;
}): Oversikt {
  const scout = bolagen.find(({ hus }) => hus);
  if (!scout) throw new Error('Scouts eget bolag saknas.');
  const { valuta, valutor } = valjValuta(rader, val.valuta, scout.valuta);
  const iValutan = (antalen: Aktiva) => antalen.find((en) => en.valuta === valuta)?.aktiva;
  const perId = new Map(bolagen.map((bolag) => [bolag.id, bolag]));
  return {
    dagar: val.dagar,
    valuta,
    valutor,
    summa: summaI(rader, valuta),
    fore: perValuta(fore).find((en) => en.valuta === valuta) ?? null,
    scout: scoutsDel(rader, valuta),
    aktiva: iValutan(aktiva) ?? 0,
    aktivaFore: iValutan(aktivaFore) ?? null,
    // Högst en rad per bolag och valuta. Bara fälten som sidan visar följer med.
    bolagen: storstForst(rader.filter((rad) => rad.valuta === valuta), ({ bolagId }) => bolagId).map(({ bolagId, aktiva: spelare, ...rad }) => {
      const bolag = perId.get(bolagId);
      return { ...summaI([rad], valuta), bolagId, aktiva: spelare, namn: bolag?.namn ?? null, slug: bolag && bolag.lage !== 'removed' ? bolag.slug : null };
    }),
  };
}

/** Ett tal på sidan. valuta är null för ett antal. */
export type Tal = { ord: string; nu: Oren; fore: Oren | null; valuta: Valuta | null };

/** Resultatet är det stora talet. Resten står under det, i ordning. */
export function talen({ summa, fore, valuta }: Pick<Oversikt, 'summa' | 'fore' | 'valuta'>): { stort: Tal; resten: readonly Tal[] } {
  const { insats, utbetalning, resultat, rundor } = rapportord.tal;
  return {
    stort: { ord: resultat, nu: summa.netto, fore: fore?.netto ?? null, valuta },
    resten: [
      { ord: insats, nu: summa.insats, fore: fore?.insats ?? null, valuta },
      { ord: utbetalning, nu: summa.ater, fore: fore?.ater ?? null, valuta },
      { ord: rundor, nu: summa.rundor, fore: fore?.rundor ?? null, valuta: null },
    ],
  };
}

/** Bolagets sida med samma dagar och valuta, så att talen där är de som man tryckte på. Förvalet ger en adress utan frågor. */
export function bolagslank(slug: string, { dagar, valuta, valutor }: Pick<Oversikt, 'dagar' | 'valuta' | 'valutor'>): string {
  const vag = `/chef/bolag/${slug}`;
  const flera = valutor.length > 1;
  return dagar === 7 && !flera ? vag : valvag(vag, dagar, flera ? valuta : null);
}
