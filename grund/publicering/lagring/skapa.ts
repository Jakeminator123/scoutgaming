// Skapa ett spel. Samma nyckel ger samma spel.
import { type Aktor, skrivJournal } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { arSpeladress, type Speltyp, SPELTYPER } from '../adress.ts';
import { PubliceringsFel } from '../fel.ts';
import { LANGSTA_ADRESS, MAX_SPEL } from '../tak.ts';
import type { Spel } from '../typer.ts';
import { kravNyckel, kravSpel, oppnaBolag, SPELKALLA, SPELKOLUMNER, stadatNamn } from './gemensamt.ts';

/** När namnet inte ger någon adress, till exempel för ett namn av bara emoji. */
const UTAN_NAMN = 'spel';

/** Valutan är bolagets, läst under låset. adress null: en ledig adress bildas ur namnet under samma lås. */
export async function skapaSpel(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorId: string; spel: Speltyp; namn: string; adress: string | null; requestId: string },
): Promise<{ spel: Spel; upprepad: boolean }> {
  const { spel: speltyp, adress: begard } = begaran;
  const nyckel = kravNyckel(begaran.requestId);
  const namn = stadatNamn(begaran.namn);
  if (!SPELTYPER.includes(speltyp) || (begard !== null && !arSpeladress(begard))) throw new PubliceringsFel('ogiltigt');

  const bolag = await oppnaBolag(tx, aktor, begaran.operatorId, 'spel.skapa');
  const tidigare = await hittaMedNyckel(tx, nyckel, begard);
  if (tidigare) {
    const { harAdressen, ...spel } = tidigare;
    if (spel.operatorId !== bolag.id || spel.spel !== speltyp || spel.namn !== namn || !harAdressen) {
      throw new PubliceringsFel('nyckel_anvand');
    }
    if (spel.lage === 'removed') throw new PubliceringsFel('borttaget');
    return { spel, upprepad: true };
  }

  const { antal, upptagna } = await lasBolagetsNamn(tx, bolag.id);
  if (antal >= MAX_SPEL) throw new PubliceringsFel('ogiltigt');
  if (begard !== null && upptagna.has(begard)) throw new PubliceringsFel('adress_upptagen');
  const adress = begard ?? ledigAdress(namn, upptagna);

  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT ON CONSTRAINT games_create_request DO NOTHING RETURNING id`,
    [bolag.id, speltyp, namn, bolag.valuta, nyckel],
  );
  const [ny] = rows;
  // Ett annat bolag använde nyckeln i samma stund. I det egna bolaget stoppar låset det.
  if (!ny) throw new PubliceringsFel('nyckel_anvand');
  // Adressen är ledig enligt läsningen under låset. Är den ändå tagen fäller databasens fel hela transaktionen, så att
  // spelet aldrig står kvar utan adress.
  await tx.query("INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, $2, $3, 'current')", [
    bolag.id, adress, ny.id,
  ]);

  const spel = await kravSpel(tx, { operatorId: bolag.id, gameId: ny.id });
  await skrivJournal(tx, {
    operatorId: bolag.id, aktor, handling: 'game.created', slag: 'game', id: spel.id, fore: null, efter: spel.revision,
    detalj: { spel: speltyp, namn, adress, valuta: spel.valuta }, requestId: nyckel,
  });
  return { spel, upprepad: false };
}

/** Söker i alla bolag. harAdressen: adressen är någon av spelets, nu eller förut, eller så begärdes ingen. */
async function hittaMedNyckel(tx: Tx, nyckel: string, adress: string | null): Promise<(Spel & { harAdressen: boolean }) | null> {
  const { rows } = await tx.query<Spel & { harAdressen: boolean }>(
    `SELECT ${SPELKOLUMNER}, ($2::text IS NULL OR EXISTS (
         SELECT FROM publish.game_addresses b WHERE b.operator_id = g.operator_id AND b.game_id = g.id AND b.address = $2
       )) AS "harAdressen"
     ${SPELKALLA} WHERE g.create_request_id = $1`,
    [nyckel, adress],
  );
  return rows[0] ?? null;
}

/** Antalet spel som inte är borttagna, och varje upptagen adress. Gamla namn och borttagna spels namn är också upptagna. */
async function lasBolagetsNamn(tx: Tx, operatorId: string): Promise<{ antal: number; upptagna: ReadonlySet<string> }> {
  const { rows } = await tx.query<{ antal: number; adresser: string[] }>(
    `SELECT (SELECT count(*)::int FROM publish.games g WHERE g.operator_id = $1 AND g.status <> 'removed') AS antal,
       ARRAY(SELECT a.address FROM publish.game_addresses a WHERE a.operator_id = $1) AS adresser`,
    [operatorId],
  );
  const { antal, adresser } = rows[0]!;
  return { antal, upptagna: new Set(adresser) };
}

/** Den första lediga av bas, bas-2, bas-3 och så vidare. Å och ä blir a, ö blir o, och allt annat blir bindestreck. */
function ledigAdress(namn: string, upptagna: ReadonlySet<string>): string {
  const ur = namn.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-/, '');
  const kapad = (text: string, plats: number): string => text.slice(0, plats).replace(/-$/, '');
  const bas = arSpeladress(kapad(ur, LANGSTA_ADRESS)) ? kapad(ur, LANGSTA_ADRESS) : UTAN_NAMN;
  for (let nr = 1; ; nr += 1) {
    const siffra = nr === 1 ? '' : `-${nr}`;
    const adress = kapad(bas, LANGSTA_ADRESS - siffra.length) + siffra;
    if (!upptagna.has(adress)) return adress;
  }
}
