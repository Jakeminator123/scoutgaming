// Utbetalning och avräkningsrad i ett steg, så att det ena aldrig finns utan det andra.
// Funktionen är intern. Dörren till den är Planbok.avrakna, som först prövar nyckeln, spelarens lås och bordets lås.
import type { Tx } from '@scout/grund-databas';
import { kravBeloppEllerNoll } from './belopp.ts';
import { PlanbokFel } from './fel.ts';
import { fingeravtryck } from './nyckel.ts';
import { bokfor, kravId, kravLage, lasKonto, tidigareRorelse } from './spelare.ts';
import type { Avrakning, Avraknat, Oren, Valuta } from './typer.ts';

type Rad = Pick<Avrakning, 'bordId' | 'spelId' | 'spelbolagId' | 'insats' | 'ater'> & { valuta: Valuta; ledgerId: string | null };

/** Svaret från förra gången, eller null när rundan inte är avräknad för spelaren. Tiden jämförs inte. */
async function tidigareAvrakning(tx: Tx, spelarId: string, i: Avrakning): Promise<Avraknat | null> {
  const { rows } = await tx.query<Rad>(
    `SELECT s.table_id AS "bordId", s.game_id AS "spelId", s.game_operator_id AS "spelbolagId", s.staked_minor AS insats,
       s.returned_minor AS ater, s.currency AS valuta,
       (SELECT l.id::text FROM play.ledger l WHERE l.source_key = $3 AND l.player_id = s.player_id
          AND l.round_id = s.round_id AND l.kind = 'payout') AS "ledgerId"
     FROM play.settlements s WHERE s.round_id = $1 AND s.player_id = $2`,
    [i.rundaId, spelarId, i.key],
  );
  const [rad] = rows;
  if (!rad) return null;
  const samma =
    rad.insats === i.insats &&
    rad.ater === i.ater &&
    rad.bordId === i.bordId &&
    rad.spelId === i.spelId &&
    rad.spelbolagId === i.spelbolagId &&
    // Nyckeln finns bara i ledgern, och bara när något betalades ut.
    (i.ater === 0 || rad.ledgerId !== null);
  if (!samma) throw new PlanbokFel('AVRAKNING_KROCKAR', 'Rundan är redan avräknad på ett annat sätt.');
  return { ledgerId: rad.ledgerId, valuta: rad.valuta };
}

export async function avrakna(tx: Tx, spelarId: string, i: Avrakning): Promise<Avraknat> {
  const insats: Oren = kravBeloppEllerNoll(i.insats);
  const ater: Oren = kravBeloppEllerNoll(i.ater);
  kravId(i.rundaId, 'rundan');
  kravId(i.spelId, 'spelet');
  kravId(i.spelbolagId, 'spelets bolag');
  if (!(i.vid instanceof Date) || Number.isNaN(i.vid.getTime())) throw new TypeError('Avräkningens tid är ogiltig.');

  const fore = await tidigareAvrakning(tx, spelarId, i);
  if (fore) return fore;

  const konto = await lasKonto(tx, spelarId);
  kravLage(konto, { lovat: true });
  let ledgerId: string | null = null;
  if (ater > 0) {
    const avtryck = fingeravtryck(['credit', spelarId, 'payout', ater, i.rundaId]);
    const gjord = await tidigareRorelse(tx, i.key, avtryck);
    ledgerId =
      gjord?.ledgerId ??
      (await bokfor(tx, konto, { slag: 'payout', andring: ater, bordId: i.bordId, rundaId: i.rundaId, key: i.key, avtryck }));
  }
  // Spelarens bolag och valuta kommer ur spelarens rad. Spelets bolag prövas av databasen mot spelet.
  await tx.query(
    `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency,
       staked_minor, returned_minor, settled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [i.rundaId, spelarId, i.spelbolagId, konto.bolagId, i.spelId, i.bordId, konto.valuta, insats, ater, i.vid.toISOString()],
  );
  return { ledgerId, valuta: konto.valuta };
}
