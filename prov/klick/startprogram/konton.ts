// Provkontona. De finns bara i den egna databasen och försvinner med den. Bara Scouts första konto skapas som migrator.
// Allt annat går som webben, genom samma dörrar som sidorna använder.
import { randomBytes } from 'node:crypto';
import { bjudIn, hittaBolag, skapaBolag, valjLosenord } from '@scout/grund-bolag';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { type App, type Brev, loggaIn, type Mejl, oppen, type Rutt, skapaApp, skyddad, svar } from '@scout/grund-konton';
import { kravEgenDator } from './databasen.ts';
import { laggInRiggen } from './riggen.ts';
import type { Adresser, Provkonto } from './typer.ts';

/** Bolaget som startprogrammet lägger till. */
export const PROVBOLAG = { slug: 'provbolaget', namn: 'Provbolaget', valuta: 'SEK' } as const;

/** Rutterna här nås bara inne i processen. Portar och riktiga adresser spelar ingen roll. */
const URSPRUNG = 'http://localhost';
const LANKVAG = '/logga-in/valj-losenord';

const nyttKonto = (namn: string, vad: string): Provkonto => ({ namn, losenord: randomBytes(18).toString('base64url'), vad });

/**
 * Ett konto för Scout, och en administratör som är medlem i både Scouts eget bolag och provbolaget. Nya lösenord varje gång. Riggens
 * rad läggs in i samma steg, så att studion kan ta emot en docka också utan --med-spel.
 */
export async function skapaProvkonton(db: Adresser): Promise<readonly Provkonto[]> {
  const scout = nyttKonto('scout-prov', 'Scout, chef och utvecklare');
  const bolagets = nyttKonto('bolag-prov@provbolaget.test', `Spelbolag, administratör i Scout och ${PROVBOLAG.namn}`);
  await medPool(db.migrator, db.ca, async (pool) => {
    const { skapat } = await skapaForstaScoutkonto(pool, {
      anvandarnamn: scout.namn,
      visningsnamn: 'Scout prov',
      losenord: scout.losenord,
    });
    if (!skapat) throw new Error('Databasen hade redan ett konto för Scout.');
  });
  await medPool(db.webb, db.ca, (pool) => skapaBolagskontot(pool, scout, bolagets));
  await medPool(db.studio, db.ca, laggInRiggen);
  return [scout, bolagets];
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Nekar en adress som inte är den egna datorns. */
export async function medPool(adress: string, ca: string, arbete: (pool: Databaspool) => Promise<void>): Promise<void> {
  const pool = skapaPool({ adress: kravEgenDator(adress), ca, max: 2, namn: 'startprogram' });
  try {
    await arbete(pool);
  } finally {
    await pool.end();
  }
}

/** Scouts konto lägger till bolaget och bjuder in. Sedan väljer den inbjudna sitt lösenord med länken ur brevet. */
async function skapaBolagskontot(pool: Databaspool, scout: Provkonto, bolagets: Provkonto): Promise<void> {
  // Breven stannar i minnet. Länken i dem skrivs aldrig ut.
  const breven: Brev[] = [];
  const mejl: Mejl = {
    async skicka(brev) {
      breven.push(brev);
      return { skickat: true };
    },
  };
  const app = skapaApp({
    ursprung: URSPRUNG,
    pool: async () => pool,
    mejl,
    lankvag: LANKVAG,
    sidor: [{ vag: LANKVAG, sok: ['t'] }],
    klientadress: () => null,
  });

  const inne = await anropa('Scouts inloggning', oppen(app, { slag: 'skriv' }, ({ begaran }) =>
    loggaIn(app, { namn: scout.namn, losenord: scout.losenord, ytor: ['scout'], begaran })));
  const cookie = inne.headers.getSetCookie().map((kaka) => kaka.split(';')[0]).join('; ');

  await anropa(PROVBOLAG.namn, skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'bolag.skapa' },
    async ({ tx, aktor, begaran }) => {
      await skapaBolag(tx, aktor, { ...PROVBOLAG, requestId: begaran });
      return svar(200, { ok: true });
    }), cookie);
  // En inbjudan till i ett annat bolag ersätter länken. Den sista gäller för båda.
  for (const bolag of [{ hus: true }, { slug: PROVBOLAG.slug }] as const) {
    await anropa('inbjudan', bjudrutt(app, mejl, bolag, bolagets.namn), cookie);
  }

  const lank = breven.at(-1)?.lank;
  if (lank === undefined) throw new Error('Inbjudan till bolagets provkonto gav inget brev.');
  await anropa('valet av lösenord', oppen(app, { slag: 'skriv' }, ({ begaran }) =>
    valjLosenord(app, { nyckel: lank, losenord: bolagets.losenord, begaran })));
}

/** Brevet går efter commit, som i ytornas rutter. */
const bjudrutt = (app: App, mejl: Mejl, sok: { hus: true } | { slug: string }, epost: string): Rutt =>
  skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'chef', ratt: 'team.administrator', tak: 'inbjudan' }, async ({ tx, aktor, begaran }) => {
    const bolag = await hittaBolag(tx, sok);
    if (!bolag) throw new Error('Bolaget som provkontot ska bjudas in till finns inte.');
    const brev = await bjudIn(tx, aktor, { operatorId: bolag.id, epost, roll: 'admin', requestId: begaran });
    return async () => {
      if (brev) await mejl.skicka(brev);
      return svar(200, { ok: true });
    };
  });

/** Kör rutten i processen, från det egna ursprunget. Allt utom 200 stoppar starten. */
async function anropa(steg: string, rutt: Rutt, cookie = ''): Promise<Response> {
  const svaret = await rutt(
    new Request(`${URSPRUNG}/prov`, { method: 'POST', headers: { origin: URSPRUNG, ...(cookie && { cookie }) } }),
    { params: Promise.resolve({}) },
  );
  if (svaret.status !== 200) throw new Error(`Provkontona gick inte att skapa: ${steg} gav ${svaret.status}.`);
  return svaret;
}
