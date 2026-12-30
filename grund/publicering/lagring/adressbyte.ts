// Byt spelets adress och spelets namn.
import type { Aktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { arSpeladress } from '../adress.ts';
import { PubliceringsFel } from '../fel.ts';
import { MAX_GAMLA_NAMN } from '../tak.ts';
import type { Spel } from '../typer.ts';
import { kravNyckel, kravRevision, kravSpel, oppnaBolag, sparaSpel, stadatNamn } from './gemensamt.ts';

/** Den gamla adressen förblir spelets och leder till den nya. */
export async function bytAdress(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorId: string; gameId: string; adress: string; expectedRevision: number; requestId: string },
): Promise<Spel> {
  const { adress } = begaran;
  if (!arSpeladress(adress)) throw new PubliceringsFel('ogiltigt');
  const requestId = kravNyckel(begaran.requestId);
  const spel = await oppnaSpel(tx, aktor, begaran);
  if (spel.adress === adress) return spel;

  await flyttaAdress(tx, spel, adress);
  // sparaSpel läser om spelet, så den nya adressen följer med ut.
  return sparaSpel(tx, aktor, spel, {}, {
    handling: 'game.address', detalj: { adress: { fran: spel.adress, till: adress } }, requestId,
  });
}

/** Adressen ändras inte. */
export async function bytNamn(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorId: string; gameId: string; namn: string; expectedRevision: number; requestId: string },
): Promise<Spel> {
  const namn = stadatNamn(begaran.namn);
  const requestId = kravNyckel(begaran.requestId);
  const spel = await oppnaSpel(tx, aktor, begaran);
  if (spel.namn === namn) return spel;
  return sparaSpel(tx, aktor, spel, { namn }, {
    handling: 'game.renamed', detalj: { namn: { fran: spel.namn, till: namn } }, requestId,
  });
}

/** Bolagets lås, rätten, spelet och revisionen, i den ordningen. */
async function oppnaSpel(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorId: string; gameId: string; expectedRevision: number },
): Promise<Spel> {
  await oppnaBolag(tx, aktor, begaran.operatorId, 'spel.adress');
  const spel = await kravSpel(tx, begaran);
  kravRevision(spel, begaran.expectedRevision);
  return spel;
}

/**
 * Bolagets lås hålls redan, så ingen annan hinner ta namnet mellan läsningen och skrivningen. Ett index tillåter bara
 * en nuvarande adress per spel, och därför blir den gamla previous först.
 */
async function flyttaAdress(tx: Tx, spel: Spel, adress: string): Promise<void> {
  const { rows } = await tx.query<{ address: string; eget: boolean; gammalt: boolean }>(
    `SELECT a.address, a.game_id = $2 AS eget, a.state = 'previous' AS gammalt FROM publish.game_addresses a
     WHERE a.operator_id = $1 AND (a.game_id = $2 OR a.address = $3)`,
    [spel.operatorId, spel.id, adress],
  );
  const traff = rows.find((rad) => rad.address === adress);
  if (traff && !traff.eget) throw new PubliceringsFel('adress_upptagen');
  // Det egna gamla namnet byter bara plats med det nuvarande. Ett nytt namn lägger till ett gammalt.
  if (!traff && rows.filter(({ gammalt }) => gammalt).length >= MAX_GAMLA_NAMN) throw new PubliceringsFel('for_manga_namn');

  await tx.query(
    "UPDATE publish.game_addresses SET state = 'previous' WHERE operator_id = $1 AND game_id = $2 AND state = 'current'",
    [spel.operatorId, spel.id],
  );
  await tx.query(
    traff
      ? "UPDATE publish.game_addresses SET state = 'current' WHERE operator_id = $1 AND game_id = $2 AND address = $3"
      : "INSERT INTO publish.game_addresses (operator_id, game_id, address, state) VALUES ($1, $2, $3, 'current')",
    [spel.operatorId, spel.id, adress],
  );
}
