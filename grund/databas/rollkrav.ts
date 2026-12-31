// Tjänstens frågor vid start utöver kravSchema: är jag inloggad som rätt roll, vad är klockan i databasen, och vilken är den?
import { Lagringsfel } from './fel.ts';
import type { Fragare, Roll } from './typer.ts';

/**
 * Nekar med koden fel_roll om anslutningen inte är inloggad som rollen. Båda namnen prövas: current_user är rättigheterna
 * just nu, och session_user är inloggningen, som en SET ROLE kan gå tillbaka till. Felet säger rollen som krävs, aldrig den
 * som användes.
 */
export async function kravRoll(fragare: Fragare, roll: Roll): Promise<void> {
  const { rows: [rad] } = await fragare.query<{ ratt: boolean }>('SELECT current_user = $1 AND session_user = $1 AS ratt', [roll]);
  if (rad?.ratt === true) return;
  const fel = new Lagringsfel('fel_roll');
  fel.message = `Tjänsten ska vara inloggad som rollen ${roll}.`;
  throw fel;
}

/** Databasens klocka just nu, också inne i en transaktion. För en tjänst som jämför med sin egen. */
export async function databasensTid(fragare: Fragare): Promise<Date> {
  const { rows } = await fragare.query<{ nu: Date }>('SELECT clock_timestamp() AS nu');
  return rows[0]!.nu;
}

/** Databasens eget svar på vad den heter. För ett kommando som prövar att adressen ledde till den databas som någon angav. */
export async function databasensNamn(fragare: Fragare): Promise<string> {
  const { rows } = await fragare.query<{ namn: string }>('SELECT current_database()::text AS namn');
  return rows[0]!.namn;
}
