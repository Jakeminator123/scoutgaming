// Prövar rätten till ett bolag och lämnar läsbeviset. Allt som gäller ett bolag går genom provaBolag.
//
//   1. Bolagets lås är redan taget när transaktionen skriver. Annars är det ett fel i koden.
//   2. Aktörens konto och session läses om.
//   3. Bolaget läses, och medlemsraden för en bolagsaktör. Ingenting tas ur aktören, som kan vara gammal.
//   4. Svaret avgörs, och beviset gäller exakt det bolaget, den rätten och den transaktionen.
import type { Lasbevis, Tx } from '@scout/grund-databas';
import { utfardaLasbevis } from '@scout/grund-databas/utfarda';
import { type Aktor, lasOmAktor, type Ratt } from '@scout/grund-konton';
import { scoutHarRatt } from '@scout/grund-konton/regler';
import { bolagsrollHarRatt } from './behorighet.ts';
import { hittaBolag, kravBolagslas, kravScout, lasBolagEnsam, tolkaId } from './bolag.ts';
import { BolagsFel } from './fel.ts';
import { lasMedlem } from './medlemmar.ts';
import type { Bolag, Medlemsrad, Vem } from './typer.ts';

/** Det enda utom läsningar som Scout får göra med ett avstängt bolag: rätta det, öppna det och ta bort. */
const SCOUT_I_AVSTANGT: ReadonlySet<Ratt> = new Set<Ratt>(['bolag.andra', 'bolag.lage', 'bolag.tabort', 'spel.tabort']);

/**
 * Läser om aktören, medlemskapet och bolagets läge. I en skrivning ska bolagets lås redan vara taget.
 * operatorId null betyder alla bolag och går bara för Scout.
 */
export async function kravBehorighet(tx: Tx, aktor: Aktor, operatorId: string | null, ratt: Ratt): Promise<Lasbevis> {
  if (operatorId !== null) return (await provaBolag(tx, aktor, operatorId, ratt)).bevis;
  await lasOmAktor(tx, aktor);
  kravScout(tx, aktor, ratt);
  return utfardaLasbevis(tx, { slag: 'alla' }, ratt);
}

/**
 * Bolaget bakom adressen i en rutt eller en sida. I en skrivande transaktion tar den bolagets lås ensamt, före kontots:
 * rutten har bara adressen och kan inte ta det själv.
 */
export async function bolagBakom(tx: Tx, aktor: Aktor, slug: string, ratt: Ratt): Promise<{ bolag: Bolag; bevis: Lasbevis }> {
  const hittat = await hittaBolag(tx, { slug });
  if (!hittat) throw new BolagsFel(aktor.slag === 'player' ? 'nekad' : 'saknas');
  if (tx.lage === 'skriv') await lasBolagEnsam(tx, hittat.id);
  const { bolag, bevis } = await provaBolag(tx, aktor, hittat.id, ratt);
  return { bolag, bevis };
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Den enda prövningen: kravBehorighet, bolagBakom, teamet och journalens läsning går alla genom den. */
export async function provaBolag(
  tx: Tx,
  aktor: Aktor,
  operatorId: string,
  ratt: Ratt,
): Promise<{ bolag: Bolag; vem: Vem; bevis: Lasbevis }> {
  const id = tolkaId(operatorId);
  if (id === null) throw new BolagsFel('saknas');
  if (tx.lage === 'skriv') kravBolagslas(tx, id);
  await lasOmAktor(tx, aktor);
  const bolag = await hittaBolag(tx, { id });
  // Bara bolagets folk har en medlemsrad, och rollen studio får inte läsa dem.
  const medlem = aktor.slag === 'operator' ? await lasMedlem(tx, id, aktor.kontoId) : null;
  const provat = avgor(aktor, bolag, medlem, ratt);
  return { ...provat, bevis: utfardaLasbevis(tx, { slag: 'bolag', bolagId: provat.bolag.id }, ratt) };
}

/**
 * En bolagsaktör får samma saknas för ett bolag som inte finns, är stängt eller är någon annans. Annars syns det vilka
 * bolag som finns. nekad får bara den som är aktiv medlem men saknar rätten.
 */
function avgor(aktor: Aktor, bolag: Bolag | null, medlem: Medlemsrad | null, ratt: Ratt): { bolag: Bolag; vem: Vem } {
  if (aktor.slag === 'scout') {
    if (!bolag || bolag.lage === 'removed') throw new BolagsFel('saknas');
    if (!scoutHarRatt(aktor.roll, aktor.vy, ratt)) throw new BolagsFel('nekad');
    if (bolag.lage !== 'active' && !ratt.endsWith('.lasa') && !SCOUT_I_AVSTANGT.has(ratt)) throw new BolagsFel('nekad');
    return { bolag, vem: 'scout' };
  }
  if (aktor.slag !== 'operator') throw new BolagsFel('nekad');
  if (bolag?.lage !== 'active' || medlem?.lage !== 'active') throw new BolagsFel('saknas');
  if (!bolagsrollHarRatt(medlem.roll, ratt)) throw new BolagsFel('nekad');
  return { bolag, vem: { roll: medlem.roll } };
}
