// Logga in, logga ut och begära nytt lösenord. Rutten är oppen(), som prövar ursprung och kropp innan något når hit.
import { type Databaspool, type Tx, transaktion } from '@scout/grund-databas';
import { inre } from './app.ts';
import { KontoFel } from './fel.ts';
import { kontonatnyckel, kontonyckel, lamnaTillbaka, nollstall, raknaForsok } from './forsok.ts';
import { taBortKaka } from './kaka.ts';
import { hittaInloggning, kontotsEpost, lasKontoEnsamt } from './konto.ts';
import { skapaLank } from './lank.ts';
import { provaLosenord } from './losenord.ts';
import { natnyckel } from './nat.ts';
import { normaliseraNamn } from './regler.ts';
import { vyerFor, type Yta, ytaFor } from './roller.ts';
import { lasAktor, stangSessioner, utfardaSession } from './session.ts';
import { svar } from './svar.ts';
import type { App, Brev, Mejl, Svar } from './typer.ts';

/** Gränserna i LOSENORD gäller bara den som väljer ett lösenord. Det första Scoutkontot kan ha 256 tecken. */
const LANGSTA_LOSENORD = 256;

function kravNamn(varde: string): string {
  const namn = normaliseraNamn(varde);
  if (namn === '') throw new KontoFel('ogiltigt');
  return namn;
}

/** Svaret bär yta och vyer. Varje slags nej ger samma ej_inloggad, efter lika mycket räknande. */
export async function loggaIn(
  app: App,
  u: { namn: string; losenord: string; ytor: readonly Yta[]; begaran: Request },
): Promise<Svar> {
  const inne = inre(app);
  const namn = kravNamn(u.namn);
  if (u.losenord === '' || u.losenord.length > LANGSTA_LOSENORD) throw new KontoFel('ogiltigt');
  const [db, nu] = [await inne.pool(), inne.nu()];
  const konto = await hittaInloggning(db, namn);
  const nat = natnyckel(inne.klientadress(u.begaran));
  const nyckel = kontonyckel(konto ?? { namn });
  const natet = await raknaForsok(db, { tak: 'inloggning.nat', ...nat, nu });
  // Före kontots eget tak: det som nekas här räknas inte där, så ett enda nät kan aldrig låsa ut ägaren.
  const harifran = await raknaForsok(db, { tak: 'inloggning.kontonat', nyckel: kontonatnyckel(nyckel, nat.nyckel), nu });
  const kontot = await raknaForsok(db, { tak: 'inloggning.konto', nyckel, nu });

  // Lösenordet räknas alltid ut, också för ett konto som saknas eller aldrig kan logga in här.
  const stammer = await provaLosenord(u.losenord, konto?.sparat ?? null);
  const yta = ytaFor(konto?.roll);
  if (!stammer || !konto?.sparat || konto.status !== 'active' || yta === null || !u.ytor.includes(yta)) {
    throw new KontoFel('ej_inloggad');
  }
  const { id: kontoId, sparat } = konto;
  const { kaka } = await transaktion(db, (tx) => utfardaSession(tx, { kontoId, yta, nu, sparat }));
  await nollstall(db, harifran);
  // De andra nätens gissningar står kvar. Annars gav varje riktig inloggning den som gissar ett nytt varv.
  await lamnaTillbaka(db, kontot);
  await lamnaTillbaka(db, natet);
  return svar(200, { yta, vyer: vyerFor(konto.roll) }, { kakor: [kaka] });
}

/** Scout och bolag loggar ut överallt, en spelare bara här. Rensar bara den ytans kaka. */
export async function loggaUt(app: App, u: { yta: Yta; begaran: Request }): Promise<Svar> {
  const inne = inre(app);
  const db = await inne.pool();
  const session = await egenSession(db, u.begaran.headers, u.yta, inne.nu());
  if (session) {
    await transaktion(db, async (tx) => {
      if (u.yta === 'player') return stangSessioner(tx, { session: session.session });
      await lasKontoEnsamt(tx, session.kontoId);
      return stangSessioner(tx, { kontoId: session.kontoId });
    });
  }
  return svar(200, { ok: true }, { kakor: [taBortKaka(u.yta)] });
}

/** null: ingen giltig session, och då finns inget att stänga. Ett databasfel går vidare. */
async function egenSession(db: Databaspool, huvuden: Headers, yta: Yta, nu: Date): Promise<{ session: string; kontoId: string } | null> {
  try {
    return await (yta === 'scout' ? lasAktor(db, huvuden, { yta, vy: 'valfri', nu }) : lasAktor(db, huvuden, { yta, nu }));
  } catch (fel) {
    if (fel instanceof KontoFel && fel.kod === 'ej_inloggad') return null;
    throw fel;
  }
}

/** Svarar alltid ja, vem som än frågar. Bara ett klart konto med e-post får ett brev. */
export async function begarNyttLosenord(app: App, u: { namn: string; begaran: Request }): Promise<Svar> {
  const inne = inre(app);
  // Samma nej för alla, innan namnet slås upp.
  if (!inne.mejl) throw new KontoFel('lagring');
  const namn = kravNamn(u.namn);
  const [db, nu] = [await inne.pool(), inne.nu()];
  const konto = await hittaInloggning(db, namn);
  await raknaForsok(db, { tak: 'lank.nat', ...natnyckel(inne.klientadress(u.begaran)), nu });
  await raknaForsok(db, { tak: 'lank.begaran', nyckel: kontonyckel(konto ?? { namn }), nu });

  const brev = konto && (await transaktion(db, (tx) => skrivBrev(tx, konto.id, nu)));
  if (brev && !(await gickIvag(inne.mejl, brev))) inne.logg(JSON.stringify({ handelse: 'mejl_ej_skickat', slag: brev.slag }));
  return svar(200, { ok: true });
}

async function skrivBrev(tx: Tx, kontoId: string, nu: Date): Promise<Brev | null> {
  const konto = await lasKontoEnsamt(tx, kontoId);
  const mottagare = ytaFor(konto?.roll);
  if (!konto?.sparat || konto.status !== 'active' || mottagare === null || mottagare === 'player') return null;
  const till = await kontotsEpost(tx, kontoId);
  if (till === null) return null;
  return { till, slag: 'reset', mottagare, lank: await skapaLank(tx, { kontoId, slag: 'reset', skapadAv: kontoId, nu }) };
}

async function gickIvag(mejl: Mejl, brev: Brev): Promise<boolean> {
  try {
    return (await mejl.skicka(brev)).skickat;
  } catch {
    return false;
  }
}
