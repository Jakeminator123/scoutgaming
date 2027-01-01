// Hjälp till provet av varje adress mot varje slags konto. Bara proven i startat/sidan/ och startat/studion/ läser filen.
// Vad som väntas räknas ur sidlistan och rollerna, så att en ny rad i sidor.ts, i webben eller i studion,
// prövas av sig själv.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Databaspool } from '@scout/grund-databas';
import { type Ratt, type Roll, scoutHarRatt, type Vy, vyerFor, type Yta, ytaFor } from '@scout/grund-konton/regler';
import { PROVBOLAG } from './konton.ts';
import { PROVSPEL } from './spelen.ts';

type Skydd = 'oppen' | { yta: 'scout'; vy: Vy | 'valfri'; ratt: Ratt } | { yta: Exclude<Yta, 'scout'> };
export type Sidrad = { vag: string; skydd: Skydd; kommer?: true };
export type Ruttrad = { vag: string; metod: string; skydd: Skydd };
/** roll null är den som inte är inloggad. medlem gäller bara bolagets konton. */
export type Slag = { slag: string; roll: Roll | null; medlem?: boolean };

const YTOR = join(import.meta.dirname, '../../../ytor');
/** Ett tredje bolag, som inget av kontona är med i. */
export const ANNAT_BOLAG = 'annat-bolag';
const ROLLVALET = '/logga-in/roll';
const REGISTRERINGEN = '/logga-in/registrera';
/** I matrisen har bolaget inget spel, så spelets sidor finns inte ens för den som släpps in, varken hos bolaget eller hos chefen. */
const arSpelets = (vag: string): boolean => /\/spel\/\[spel\](?:\/|$)/.test(vag);
export const STUDION = '/studio';
const VYNS_SIDA: Readonly<Record<Vy, string>> = { chef: '/chef', utvecklare: STUDION };
/** Kontot spelare-prov, med ett fast id så att hennes sida hos chefen går att öppna. */
export const SPELAREN = '00000000-0000-4000-8000-0000000002fe';
/** Ett riktigt värde för varje platshållare i en adress. */
const EXEMPEL: Readonly<Record<string, string>> = {
  '[bolag]': PROVBOLAG.slug, '[steg]': '1-input', '[spel]': 'blackjack', '[spelbord]': PROVSPEL[0].adress,
  '[spelare]': SPELAREN,
};

// Listorna -------------------------------------------------------------------------------------------------------

/** Webben och studion är inga paket som andra läser. Provet läser därför filerna, som startprogrammet läser deras Next. */
const lasSidor = async (yta: 'webb' | 'studio'): Promise<readonly Sidrad[]> =>
  ((await import(pathToFileURL(join(YTOR, yta, 'sidor.ts')).href)) as { SIDOR: readonly Sidrad[] }).SIDOR;

/** Varje rad i de två listorna som har en sida. Studions lista säger vägen utan /studio. */
export async function byggdaSidor(): Promise<readonly Sidrad[]> {
  const [webbens, studions] = await Promise.all([lasSidor('webb'), lasSidor('studio')]);
  const under = studions.map((rad): Sidrad => ({ ...rad, vag: rad.vag === '/' ? STUDION : `${STUDION}${rad.vag}` }));
  return [...webbens, ...under].filter(({ kommer }) => !kommer);
}

/** Raden i rutt.ts bredvid varje route.ts. Saknas filen går provet inte att köra. */
export async function rutterna(): Promise<readonly Ruttrad[]> {
  const mappar = readdirSync(join(YTOR, 'webb/app'), { recursive: true, withFileTypes: true })
    .filter((del) => del.isFile() && del.name === 'route.ts')
    .map(({ parentPath }) => parentPath);
  return Promise.all(mappar.map(async (mapp) => (await import(pathToFileURL(join(mapp, 'rutt.ts')).href) as { RUTT: Ruttrad }).RUTT));
}

export const adressFor = (vag: string): string =>
  vag.replace(/\[[^\]]+\]/g, (plats) => {
    const varde = EXEMPEL[plats];
    if (varde === undefined) throw new Error(`${vag}: skriv ett exempel för ${plats} i EXEMPEL i startprogram/matris.ts.`);
    return varde;
  });

// Det väntade ---------------------------------------------------------------------------------------------------

/** Som provet skriver ett svar: 200, 403, 404, eller 307 och vart. */
export function vantadSida({ vag, skydd }: Sidrad, { roll, medlem }: Slag, sidor: readonly Sidrad[]): string {
  const yta = ytaFor(roll);
  const forsta = roll && startFor(roll, sidor);
  // Startsidan har ingen utloggning, så den som bara har den får formuläret.
  if (vag === '/logga-in') return forsta === null || forsta === '/' ? '200' : `307 ${forsta}`;
  // En spelare har redan ett konto. Bolagets och Scouts konton får formuläret: där blir man spelare också.
  if (vag === REGISTRERINGEN && yta === 'player' && forsta !== '/') return `307 ${forsta}`;
  if (skydd === 'oppen') return '200';
  if (yta !== skydd.yta) return `307 /logga-in?${new URLSearchParams({ till: adressFor(vag) })}`;
  if (skydd.yta === 'operator') return !medlem ? '403' : arSpelets(vag) ? '404' : '200';
  if (skydd.yta === 'scout' && !harRatt(roll, skydd)) return '403';
  if (arSpelets(vag)) return '404';
  // Den som bara har en byggd del har inget att välja.
  return vag === ROLLVALET && forsta !== ROLLVALET ? `307 ${forsta}` : '200';
}

/** nej: 401 utan inloggning och 403 eller 404 utan rätt. En öppen rutt svarar lika för alla. */
export function vantadRutt({ skydd }: Ruttrad, { roll, medlem }: Slag): 'ja' | 'nej' {
  if (skydd === 'oppen') return 'ja';
  if (ytaFor(roll) !== skydd.yta) return 'nej';
  if (skydd.yta === 'scout') return harRatt(roll, skydd) ? 'ja' : 'nej';
  return skydd.yta === 'operator' && !medlem ? 'nej' : 'ja';
}

function harRatt(roll: Roll | null, { vy, ratt }: { vy: Vy | 'valfri'; ratt: Ratt }): boolean {
  const vyer = vyerFor(roll);
  return scoutHarRatt(roll, vy === 'valfri' ? vyer[0] : vy, ratt);
}

/** Kontots första sida, skriven en gång till här: hade provet lånat webbens egen hade ett fel i den aldrig synts. */
function startFor(roll: Roll, sidor: readonly Sidrad[]): string {
  const byggd = (vag: string): boolean => sidor.some((rad) => rad.vag === vag);
  const yta = ytaFor(roll);
  if (yta === 'operator') return '/spelbolag';
  if (yta === 'player') return byggd('/lobby') ? '/lobby' : '/';
  const [vy, fler] = vyerFor(roll);
  return vy !== undefined && fler === undefined && byggd(VYNS_SIDA[vy]) ? VYNS_SIDA[vy] : ROLLVALET;
}

// Kontona -------------------------------------------------------------------------------------------------------

/** Läggs in som migrator, bara i provets egen databas. Namnen är också inloggningsnamn. */
export const EXTRAKONTON = [
  { slag: 'spelare', roll: 'player', namn: 'spelare-prov' },
  { slag: 'bolag utan medlemskap', roll: 'operator', namn: 'utan-bolag-prov' },
  { slag: 'chief', roll: 'chief', namn: 'chef-prov' },
  { slag: 'developer', roll: 'developer', namn: 'utvecklare-prov' },
] as const satisfies readonly (Slag & { namn: string })[];

/**
 * Kontona som startprogrammet inte har, och ett tredje bolag. chief och developer går inte att bjuda in än, så de läggs
 * in direkt. Alla får samma avtryck av lösenordet som kontot mall: då finns inget nytt lösenord att hålla reda på.
 */
export async function laggInExtra(pool: Databaspool, mall: string): Promise<void> {
  await pool.query("INSERT INTO identity.operators (slug, name, default_currency) VALUES ($1, 'Annat bolag', 'SEK')", [ANNAT_BOLAG]);
  for (const { roll, namn } of EXTRAKONTON) {
    const { rowCount } = roll === 'player'
      ? await pool.query(
        `SELECT play.create_player($4, o.id, $2, NULL, 'Spelare prov', 'sv', a.password_salt, a.password_hash, NULL)
         FROM identity.operators o, identity.accounts a JOIN identity.account_logins l ON l.account_id = a.id
         WHERE l.name_key = $1 AND o.slug = $3`,
        [mall, namn, PROVBOLAG.slug, SPELAREN],
      )
      : await pool.query(
        `WITH ny AS (
           INSERT INTO identity.accounts (role, display_name, password_salt, password_hash)
           SELECT $3, 'Extra prov', a.password_salt, a.password_hash
           FROM identity.accounts a JOIN identity.account_logins l ON l.account_id = a.id WHERE l.name_key = $1
           RETURNING id
         ) INSERT INTO identity.account_logins (name_key, account_id, kind) SELECT $2, id, 'name' FROM ny`,
        [mall, namn, roll],
      );
    if (rowCount !== 1) throw new Error(`Provkontot ${namn} gick inte att lägga in.`);
  }
}

/** null tar bort medlemskapet i provbolaget. */
export async function sattMedlemskap(pool: Databaspool, namn: string, lage: 'active' | 'suspended' | null): Promise<void> {
  const vem = `o.slug = $1 AND l.name_key = $2`;
  if (lage === null) {
    await pool.query(
      `DELETE FROM identity.operator_memberships m USING identity.operators o, identity.account_logins l
       WHERE m.operator_id = o.id AND m.account_id = l.account_id AND ${vem}`,
      [PROVBOLAG.slug, namn],
    );
    return;
  }
  await pool.query(
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status)
     SELECT o.id, l.account_id, 'member', $3 FROM identity.operators o, identity.account_logins l WHERE ${vem}
     ON CONFLICT (operator_id, account_id) DO UPDATE SET status = excluded.status`,
    [PROVBOLAG.slug, namn, lage],
  );
}
