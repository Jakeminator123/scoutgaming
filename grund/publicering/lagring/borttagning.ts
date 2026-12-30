// Ta bort ett spel, eller ett bolag med alla dess spel. Förkontrollen visar följden och ger kvittot.
//
// Ordningen är alltid: bolagets lås och rätten, borttaget, kvittot, namnet och sist raden. Adresserna och versionerna står
// kvar, så ett borttaget spels namn är upptaget för alltid.
import { type Aktor, type Bolag, BORTTAGNING_BEHALLER, type ScoutAktor } from '@scout/grund-bolag';
import { taBortBolag } from '@scout/grund-bolag/borttagning';
import { innehallshash, type Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import type { Forkontroll, Spel } from '../typer.ts';
import { kravNyckel, kravSpel, oppnaBolag, sparaSpel, SPELKALLA, SPELKOLUMNER, type Spelval } from './gemensamt.ts';
import { jamforNamn } from './namnordning.ts';
import { SPELBART } from './spelbart.ts';

/** oppet är sant när spelet är spelbart nu, samma prövning som i lobbyn. */
type Valt = Spel & { oppet: boolean };

/**
 * Går i en skrivande transaktion, eftersom kvittot ska läsas under låset. Skriver inget. paverkar är ['oppet'] när
 * spelet är öppet för spelare, annars tom.
 */
export async function provaBorttagning(
  tx: Tx,
  aktor: Aktor,
  spel: { operatorId: string; gameId: string },
): Promise<Forkontroll> {
  const last = await oppnaSpel(tx, aktor, spel);
  return {
    namn: last.namn, tillaten: true, kraver: [], paverkar: last.oppet ? ['oppet'] : [], tarBort: ['spel'],
    behaller: BORTTAGNING_BEHALLER, kvitto: spelkvitto(last),
  };
}

export async function taBortSpel(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorId: string; gameId: string; namn: string; kvitto: string; requestId: string },
): Promise<void> {
  const requestId = kravNyckel(begaran.requestId);
  const spel = await oppnaSpel(tx, aktor, begaran);
  kravBekraftat(begaran, spelkvitto(spel), spel.namn);
  await taBort(tx, aktor, spel, requestId);
}

/** Kvittot gäller bolagets och varje spels revision. Ytan öppnar transaktionen. */
export async function provaBolagsborttagning(tx: Tx, aktor: ScoutAktor, operatorId: string): Promise<Forkontroll> {
  const { bolag, spel } = await oppnaMedSpel(tx, aktor, operatorId);
  return {
    namn: bolag.namn, tillaten: !bolag.hus, kraver: bolag.hus ? ['eget-bolag'] : [],
    paverkar: spel.map(({ namn }) => namn).sort(jamforNamn),
    tarBort: ['bolag', 'spel'], behaller: BORTTAGNING_BEHALLER, kvitto: bolagskvitto(bolag, spel),
  };
}

/** Bolaget och alla dess spel, under samma bolagslås. */
export async function taBortBolagMedSpel(
  tx: Tx,
  aktor: ScoutAktor,
  begaran: { operatorId: string; namn: string; kvitto: string; requestId: string },
): Promise<void> {
  const requestId = kravNyckel(begaran.requestId);
  const { bolag, spel } = await oppnaMedSpel(tx, aktor, begaran.operatorId);
  if (bolag.hus) throw new PubliceringsFel('nekad');
  kravBekraftat(begaran, bolagskvitto(bolag, spel), bolag.namn);
  for (const ett of spel) await taBort(tx, aktor, ett, requestId);
  await taBortBolag(tx, aktor, { operatorId: bolag.id, namn: begaran.namn, expectedRevision: bolag.revision, requestId });
}

// Läsningen under låset ------------------------------------------------------------------------------------------

/** En läsande transaktion tar inget lås, och ett kvitto därifrån kan vara gammalt redan när det visas. */
function kravSkrivande(tx: Tx): void {
  if (tx.lage !== 'skriv') throw new PubliceringsFel('lagring');
}

async function oppnaSpel(tx: Tx, aktor: Aktor, val: Spelval): Promise<Valt> {
  kravSkrivande(tx);
  await oppnaBolag(tx, aktor, val.operatorId, 'spel.tabort');
  const spel = await kravSpel(tx, val);
  const { rows } = await tx.query<{ oppet: boolean }>(
    `SELECT (${SPELBART}) AS oppet FROM publish.games g JOIN identity.operators o ON o.id = g.operator_id WHERE g.id = $1`,
    [spel.id],
  );
  return { ...spel, oppet: rows[0]?.oppet === true };
}

/** Bolaget och varje spel som inte redan är borttaget, i id-ordning. */
async function oppnaMedSpel(tx: Tx, aktor: ScoutAktor, operatorId: string): Promise<{ bolag: Bolag; spel: readonly Spel[] }> {
  kravSkrivande(tx);
  const bolag = await oppnaBolag(tx, aktor, operatorId, 'bolag.tabort');
  const { rows } = await tx.query<Spel>(
    `SELECT ${SPELKOLUMNER} ${SPELKALLA} WHERE g.operator_id = $1 AND g.status <> 'removed' ORDER BY g.id`,
    [bolag.id],
  );
  return { bolag, spel: rows };
}

// Kvittot --------------------------------------------------------------------------------------------------------

/** oppet står med, för ett bolag som stängs eller öppnas ändrar följden men inte spelets revision. */
const spelkvitto = ({ id, namn, revision, oppet }: Valt): string => innehallshash({ id, namn, revision, oppet });

/** Ett nytt, ändrat eller borttaget spel ger ett annat kvitto. */
const bolagskvitto = ({ id, namn, revision }: Bolag, spel: readonly Spel[]): string =>
  innehallshash({ id, namn, revision, spel: spel.map((ett) => ({ id: ett.id, revision: ett.revision })) });

/** Kvittot före namnet: har något ändrats ska den som tar bort se följden igen, inte leta efter ett skrivfel. */
function kravBekraftat(begaran: { kvitto: string; namn: string }, kvitto: string, namn: string): void {
  if (begaran.kvitto !== kvitto) throw new PubliceringsFel('inaktuell');
  if (begaran.namn !== namn) throw new PubliceringsFel('fel_namn');
}

const taBort = (tx: Tx, aktor: Aktor, spel: Spel, requestId: string): Promise<Spel> =>
  sparaSpel(tx, aktor, spel, { lage: 'removed' }, {
    handling: 'game.removed', detalj: { namn: spel.namn, adress: spel.adress }, requestId,
  });
