// Dörren @scout/grund-planbok/konto: webben skapar och spärrar spelare genom databasens två funktioner.
// Webben får inte skriva i play. Reglerna står därför i databasen, i 010-skapa-spelare.sql och 011-spelarens-status.sql.
import { type Rad, SakertFel, saktDatabasfel, type Tx } from '@scout/grund-databas';
import type { NySpelare, SkapadSpelare, SpelarkontoKod, Spelarstatus, Statusbyte, Valuta } from './typer.ts';

export type { NySpelare, SkapadSpelare, SpelarkontoKod, Spelarstatus, Statusbyte, Valuta } from './typer.ts';

const STATUS: Readonly<Record<SpelarkontoKod, number>> = {
  upptaget: 409,
  finns: 409,
  saknas: 404,
  stangt: 409,
  pagaende_spel: 409,
  nekad: 403,
};

export class SpelarkontoFel extends SakertFel {
  override readonly name = 'SpelarkontoFel';
  declare readonly kod: SpelarkontoKod;

  constructor(kod: SpelarkontoKod, orsak?: unknown) {
    super(kod, STATUS[kod], { orsak });
  }
}

/** Regelns namn i databasen och svaret den ger. En regel som saknas här är ett programfel eller ett driftfel. */
const KODER: ReadonlyMap<string | undefined, SpelarkontoKod> = new Map([
  ['account_logins_pkey', 'upptaget'],
  ['player_id_taken', 'finns'],
  ['player_operator_unavailable', 'saknas'],
  ['player_missing', 'saknas'],
  ['account_closed_is_final', 'stangt'],
  ['wallet_account_guard', 'pagaende_spel'],
  ['player_actor_denied', 'nekad'],
]);

/** Funktionerna ger alltid en rad. Efter ett fel är transaktionen förgiftad och rullas tillbaka. */
async function anropa<R extends Rad>(tx: Tx, sql: string, varden: readonly unknown[]): Promise<R> {
  try {
    return (await tx.query<R>(sql, varden)).rows[0]!;
  } catch (fel) {
    const kod = KODER.get(saktDatabasfel(fel).regel);
    throw kod ? new SpelarkontoFel(kod, fel) : fel;
  }
}

/**
 * Startkrediten är alltid 100 000 ören och valutan är bolagets. Därför finns inget argument för dem.
 * skapad är false när samma spelare redan fanns. Då skrivs ingenting, och ytan får inte logga in någon på svaret.
 * Med aktorId anropar ytan lasOmAktor(tx, aktor) före, av samma skäl som för sattSpelarstatus.
 */
export async function skapaSpelare(tx: Tx, ny: NySpelare): Promise<SkapadSpelare> {
  const { currency, created } = await anropa<{ currency: Valuta; created: boolean }>(
    tx,
    'SELECT currency, created FROM play.create_player($1, $2, $3, $4, $5, $6, $7, $8, $9)',
    [ny.spelarId, ny.bolagId, ny.namnnyckel, ny.epost, ny.visningsnamn, ny.sprak, ny.losenord.salt, ny.losenord.hash, ny.aktorId],
  );
  return { spelarId: ny.spelarId, valuta: currency, skapad: created };
}

/**
 * Läser inte om aktörens session: ytan anropar lasOmAktor(tx, aktor) före. Efteråt hade en utloggning från samma konto
 * och spärren kunnat låsa varandra. Samma läge en gång till ändrar inget.
 */
export async function sattSpelarstatus(tx: Tx, i: Statusbyte): Promise<{ status: Spelarstatus; andrad: boolean }> {
  const { status, changed } = await anropa<{ status: Spelarstatus; changed: boolean }>(
    tx,
    'SELECT status, changed FROM play.set_player_status($1, $2, $3, $4)',
    [i.spelarId, i.status, i.aktorId, i.skal],
  );
  return { status, andrad: changed };
}
