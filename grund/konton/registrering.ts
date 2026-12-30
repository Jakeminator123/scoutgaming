// Ny spelare: konto, spelare och session i en transaktion. Spelaren skapas av plånbokens funktion, som ytan skickar in.
import { randomUUID } from 'node:crypto';
import { hashaLosenord, transaktion } from '@scout/grund-databas';
import { inre } from './app.ts';
import { KontoFel } from './fel.ts';
import { lamnaTillbaka, raknaForsok } from './forsok.ts';
import { namnkrock } from './konto.ts';
import { natnyckel } from './nat.ts';
import { kontobrist, normaliseraNamn } from './regler.ts';
import type { Sprak } from './roller.ts';
import { utfardaSession } from './session.ts';
import { svar } from './svar.ts';
import type { App, SkapaSpelare, Svar } from './typer.ts';

/** Samma svar som loggaIn. Ett upptaget namn är upptaget, också när någon annan tar det i samma stund. */
export async function registreraSpelare(
  app: App,
  u: { namn: string; losenord: string; sprak: Sprak; bolagId: string; begaran: Request },
  skapa: SkapaSpelare,
): Promise<Svar> {
  const inne = inre(app);
  const namn = normaliseraNamn(u.namn);
  if (kontobrist(namn, u.losenord)) throw new KontoFel('ogiltigt');
  const [db, nu] = [await inne.pool(), inne.nu()];
  const nat = { ...natnyckel(inne.klientadress(u.begaran)), nu };
  // Varje försök räknas, så att ingen prövar sig fram bland namnen. Kontot räknas för sig och lämnas tillbaka vid ett nej.
  await raknaForsok(db, { tak: 'registrering.forsok', ...nat });
  const skapade = await raknaForsok(db, { tak: 'registrering.skapade', ...nat });
  try {
    const losenord = await hashaLosenord(u.losenord);
    const spelarId = randomUUID();
    const { kaka } = await transaktion(db, async (tx) => {
      const ny = await skapa(tx, {
        spelarId, bolagId: u.bolagId, namnnyckel: namn, epost: null, visningsnamn: namn, sprak: u.sprak, losenord, aktorId: null,
      });
      // Fanns spelaren redan är det någon annans konto, och då loggas ingen in.
      if (!ny.skapad || ny.spelarId !== spelarId) throw new KontoFel('upptaget');
      return utfardaSession(tx, { kontoId: spelarId, yta: 'player', nu, sparat: losenord });
    });
    return svar(200, { yta: 'player', vyer: [] }, { kakor: [kaka] });
  } catch (fel) {
    // Går det inte att lämna tillbaka är räkningen ett för hög, och det är det första felet som ska synas.
    await lamnaTillbaka(db, skapade).catch(() => {});
    throw namnkrock(fel);
  }
}
