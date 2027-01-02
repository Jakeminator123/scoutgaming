// En påhittad filmdealer med fyra direktiv, så att studions tagningsplan har något att visa på den egna datorn. Den har ingen person
// och ingen bild. Med laggInProvtagningen får den också en grön film att göra klipp av, ritad av FFmpeg på datorn.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { koa } from '@scout/grund-jobb';
import { GRONT } from '@scout/innehall-bakgrunder/fasta';
import { tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { idFor } from '@scout/innehall-filmklipp/foljdval';
import { type Tagningsjobb, tagningsmal } from '@scout/innehall-filmklipp/tagningsjobb';
import type { Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Stamning } from '@scout/spel-blackjack/kontrakt/onskan';
import { PROVETS_RADER } from '@scout/tjanster-dealerworker/jobb/dockan';
import { medPool } from './konton.ts';
import type { Igang } from './spelen.ts';

/** Id:t är fast, så att en körning till hittar samma dealer. */
export const FILMDEALER = { id: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f911', slug: 'provdealer-film', namn: 'Provdealer på film' } as const;

const VILAN = 'A1';
/** Där handen byter grepp om kortet, mitt i varje giv. */
const BYTET = 'A2M';
/**
 * Ett direktiv per kort. Korten finns i dagens lista: byts ett ankare syns direktivet inte, och klickprovet faller. Stämningarna är
 * spelets, annars nekar rutten för klippval direktivet när det sparas igen som det är.
 */
export const DIREKTIVEN = [
  {
    handling: 'vila', plats: null, hand: null, kort: null, fran: VILAN, till: VILAN,
    beskrivning: 'Står rakt med händerna på bordet och andas lugnt.', stamning: 'lugn', lugn: true,
  },
  {
    handling: 'ge-kort', plats: 1, hand: 1, kort: 1, fran: SKON, till: SKON,
    beskrivning: 'Lägger kortet mjukt och tittar upp mot spelaren.', stamning: 'glad', lugn: false,
  },
  {
    handling: 'vand-kort', plats: null, hand: null, kort: null, fran: VILAN, till: VILAN,
    beskrivning: 'Väntar ett ögonblick och vänder kortet i en enda rörelse.', stamning: 'allvarlig', lugn: false,
  },
  {
    // Ligger inne i varje giv och filmas aldrig för sig.
    handling: 'dra-kort', plats: null, hand: null, kort: null, fran: SKON, till: BYTET,
    beskrivning: 'Drar kortet rakt ut ur skon utan att lyfta handen.', stamning: null, lugn: false,
  },
] as const satisfies readonly ({ readonly stamning: Stamning | null } & Readonly<Record<string, unknown>>)[];

/** Går att köra om. Det som redan står på ett kort skrivs aldrig över. */
export async function laggInFilmdealern({ databas }: Pick<Igang, 'databas'>): Promise<void> {
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, async (tx) => {
    await tx.query(
      "INSERT INTO studio.dealers (id, slug, label, kind, status) VALUES ($1, $2, $3, 'film', 'draft') ON CONFLICT (id) DO NOTHING",
      [FILMDEALER.id, FILMDEALER.slug, FILMDEALER.namn],
    );
    for (const { handling, plats, hand, kort, fran, till, beskrivning, stamning, lugn } of DIREKTIVEN) {
      await tx.query(
        `INSERT INTO studio.clip_cards (dealer_id, action, seat, hand, card, start_anchor, end_anchor, description, mood, calm)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT ON CONSTRAINT clip_cards_one_per_card DO NOTHING`,
        [FILMDEALER.id, handling, plats, hand, kort, fran, till, beskrivning, stamning, lugn],
      );
    }
  }));
}

// Tagningen ------------------------------------------------------------------------------------------------------------------

/** Filens id är fast, som dealerns. */
const FILMENS_ID = '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f931';
const [BREDD, HOJD] = [640, 360];
/** Filtens bakre kant i filmen. Kroppen slutar där: längre ned hade den stått framför bordet och dolt korten. */
const BAKKANTEN = Math.floor((tillBild([0, 0, MATT.filt.bakkant], MATT.kamera)!.y * HOJD) / MATT.kamera.bild.hojd / 2) * 2;
type Del = { readonly farg: string; readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
/** Figuren i filmens punkter. Handen står mitt i sin rörelse, och går `SVANGEN` åt varje håll. */
export const FIGUREN = {
  kropp: { farg: '0x3B4252', x: 246, y: BAKKANTEN - 110, bredd: 148, hojd: 110 },
  huvud: { farg: '0xC8A27E', x: 288, y: BAKKANTEN - 180, bredd: 64, hojd: 76 },
  hand: { farg: '0xC8A27E', x: 262, y: BAKKANTEN + 2, bredd: 116, hojd: 24 },
} as const satisfies Readonly<Record<string, Del>>;
export const SVANGEN = { x: 110, y: 12 } as const;
/** Så länge får FFmpeg hålla på. Det tar normalt mindre än en sekund. */
const LANGSTA_RITNING = 20_000;

const laggerKort = ({ kort = [] }: Rad): boolean => kort.some(({ lagger }) => lagger !== undefined);

/**
 * Det som dealern gör i filmen, som avtryck ur listan: given ur rörelseprovet, och sedan samma giv till ett annat kort. Provets spår
 * ligger redan i fillagret, men det andra kortets saknas, så den delen blir inget klipp. Filmen är så lång som rörelserna är.
 */
export function provfoljden(): { foljd: readonly string[]; rutor: number } {
  const filmer = new Map(LISTA.rader.map((rad) => [rad.avtryck, rad]));
  const kedjorna = PROVETS_RADER.map(({ kedja }) => [...new Set(kedja.map(({ avtryck }) => avtryck))].map((avtryck) => filmer.get(avtryck)!));
  const given = kedjorna.find((kedja) => kedja.some(laggerKort)) ?? [];
  const nr = given.findIndex(laggerKort);
  const medSpar = new Set(kedjorna.flat());
  const utanSpar = LISTA.rader.find((rad) => !medSpar.has(rad) && laggerKort(rad) && rad.fran === given[nr]?.fran && rad.handling === given[nr].handling
    && idFor([rad.avtryck]) !== null);
  if (given.length < 2 || !utanSpar) throw new Error('Listan har inga rörelser som räcker till en provtagning.');
  const alla = [...given, ...given.slice(0, nr), utanSpar];
  // Två rörelser i följd delar en ruta.
  return { foljd: alla.map(({ avtryck }) => avtryck), rutor: alla.reduce((summa, { rutor }) => summa + rutor - 1, 1) };
}

/** En enkel figur mot grönt, bakom bordet: kropp, huvud och en hand som går fram och tillbaka. Ingen människa och inget kort. */
async function ritaFilmen(rutor: number): Promise<Buffer> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-provtagning-'));
  try {
    const takt = LISTA.bilderPerSekund;
    const falt = ({ farg, bredd, hojd }: Omit<Del, 'x' | 'y'>): string[] => ['-f', 'lavfi', '-i', `color=${farg}:s=${bredd}x${hojd}:r=${takt}`];
    const { kropp, huvud, hand } = FIGUREN;
    const vinkeln = `4*PI*n/${rutor}`;
    await promisify(execFile)('ffmpeg', [
      '-v', 'error', '-nostdin', '-y', ...falt({ farg: `0x${GRONT.slice(1)}`, bredd: BREDD, hojd: HOJD }), ...[kropp, huvud, hand].flatMap(falt),
      '-filter_complex',
      `[0][1]overlay=${kropp.x}:${kropp.y}[a];[a][2]overlay=${huvud.x}:${huvud.y}[b];`
        + `[b][3]overlay=x='${hand.x}+${SVANGEN.x}*sin(${vinkeln})':y='${hand.y}+${SVANGEN.y}*cos(${vinkeln})'`,
      '-frames:v', String(rutor), '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', 'film.mp4',
    ], { cwd: mapp, timeout: LANGSTA_RITNING, windowsHide: true });
    return await readFile(join(mapp, 'film.mp4'));
  } finally {
    await rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

/**
 * Lägger filmen i studions fillager som en uppladdad, privat film och köar läsningen, så att dealerworkern gör tagningen i
 * bakgrunden. Kräver laggInFilmdealern. Falskt när FFmpeg saknas på datorn: då är inget ändrat.
 */
export async function laggInProvtagningen({ databas }: Pick<Igang, 'databas'>, { filmapp }: { filmapp: string }): Promise<boolean> {
  const { foljd, rutor } = provfoljden();
  const innehall = await ritaFilmen(rutor).catch((fel: NodeJS.ErrnoException) => {
    if (fel.code === 'ENOENT') return null;
    throw fel;
  });
  if (innehall === null) return false;
  const [sha256, contentType] = [createHash('sha256').update(innehall).digest('hex'), 'video/mp4'];
  const fil: Fil = {
    id: FILMENS_ID, slag: 'filmklipp', store: 'blob', path: filsokvag('filmklipp', FILMENS_ID, sha256, contentType), sha256, bytes: innehall.length, contentType, personId: null,
  };
  const uppgift: Tagningsjobb = { dealer: FILMDEALER.id, fil: fil.id, kort: false, genererad: false, foljd };
  const klient = skapaLokalKlient(filmapp);
  // Den lokala klienten har ingen nyckel, men gränssnittet frågar efter en.
  const val = { nyckel: 'lokal', abortSignal: AbortSignal.timeout(LANGSTA_RITNING) };
  await medPool(databas.studio, databas.ca, async (pool) => {
    await transaktion(pool, (tx) => registreraFil(tx, fil));
    if (!(await klient.head(fil.path, val))) await klient.put(fil.path, innehall, { ...val, access: 'private', contentType });
    await transaktion(pool, async (tx) => {
      const { rows: [konto] } = await tx.query<{ id: string }>("SELECT id FROM identity.accounts WHERE display_name = 'Scout prov'");
      if (!konto) throw new Error('Scouts provkonto saknas, så ingen kan köa provtagningen.');
      await koa(tx, {
        typ: 'las-tagning', payload: uppgift, bestallning: null, mal: tagningsmal(uppgift), person: null, efter: null, skapadAv: konto.id, nu: new Date(),
      });
    });
  });
  return true;
}
