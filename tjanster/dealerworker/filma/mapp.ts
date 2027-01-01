// Filmmappen: tagningen, klippen ur den och uppgifterna om dem. Den skrivs hel eller inte alls, och prövas när den läses.
//
//   tagning.mp4    hela tagningen
//   tagning.json   en Filmpost
//   <namn>.mp4     ett klipp, och <namn>.json bredvid med dess Uppgiftsfil
//
// Meningarna nämner aldrig en sökväg eller ett filnamn.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { arPost } from '@scout/innehall-bord/kontroll';
import type { Uppgiftsfil } from '@scout/innehall-filmklipp/format';
import { provaUppgiftsfil } from '@scout/innehall-filmklipp/kontroll';
import { provaSnitt, provaTagning, type Snitt, type Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { avtryck } from '../jobb/startinnehall/lagret.ts';
import { Stopp } from '../jobb/startinnehall/rad.ts';

export type Filmpost = {
  readonly form: 1;
  readonly uppgift: Tagningsuppgift;
  readonly snitt: Snitt;
  /** SHA-256 för tagning.mp4. */
  readonly avtryck: string;
  /** Klippen i snittens ordning. `<namn>.mp4` har avtrycket, och `<namn>.json` är en Uppgiftsfil. */
  readonly klipp: readonly { readonly namn: string; readonly avtryck: string }[];
};
export type Filmklippsfil = { readonly namn: string; readonly uppgift: Uppgiftsfil; readonly film: Uint8Array };
type Filmmapp = { readonly post: Filmpost; readonly klipp: readonly Filmklippsfil[] };

export const TAGNING = 'tagning';
const POSTFIL = `${TAGNING}.json`;
/** Ett led i ett filnamn, och aldrig mer: namnen kommer ur en fil. */
const NAMN = /^[a-z0-9][a-z0-9-]{0,79}$/;
const AVTRYCK = /^[0-9a-f]{64}$/;

const harKod = (fel: unknown, ...koder: readonly string[]): boolean => koder.includes((fel as NodeJS.ErrnoException | null)?.code ?? '');
export const somJson = (v: unknown): string => `${JSON.stringify(v)}\n`;

// Läsningen --------------------------------------------------------------------------------------------------------------

function somPost(text: string): Filmpost | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!arPost(v) || Object.keys(v).toSorted().join() !== 'avtryck,form,klipp,snitt,uppgift' || v.form !== 1) return null;
  const arFil = (ett: unknown): boolean =>
    arPost(ett) && typeof ett.namn === 'string' && NAMN.test(ett.namn) && ett.namn !== TAGNING && typeof ett.avtryck === 'string' && AVTRYCK.test(ett.avtryck);
  if (typeof v.avtryck !== 'string' || !AVTRYCK.test(v.avtryck) || !Array.isArray(v.klipp) || !v.klipp.every(arFil)) return null;
  if (provaTagning(v.uppgift).length > 0 || provaSnitt(v.snitt, { rutor: (v.uppgift as Tagningsuppgift).rutor }).length > 0) return null;
  const post = v as unknown as Filmpost;
  const namnen = new Set(post.klipp.map(({ namn }) => namn));
  return namnen.size === post.klipp.length && post.klipp.length === post.snitt.led.length ? post : null;
}

const filernaI = ({ klipp }: Pick<Filmpost, 'klipp'>): readonly string[] => [TAGNING, ...klipp.map(({ namn }) => namn)].flatMap((namn) => [`${namn}.mp4`, `${namn}.json`]);

/** Klippet är ledet i snitten, kapat ur tagningen. */
function horIhop({ klipp, spar }: Uppgiftsfil, { uppgift, snitt }: Filmpost, nr: number): boolean {
  const led = snitt.led[nr]!;
  return klipp.tagning?.forsta === led.forsta && klipp.tagning.sista === led.sista && klipp.rutor === led.sista - led.forsta + 1
    && klipp.handling === led.handling && klipp.metod === uppgift.metod && klipp.kvalitet === uppgift.kvalitet
    && klipp.bilderPerSekund === uppgift.bilderPerSekund && spar !== null;
}

/** Kastar Stopp med en mening när mappen inte är hel. Säger aldrig vad mappen heter. */
export async function lasFilmmapp(mapp: string): Promise<Filmmapp> {
  const las = (fil: string): Promise<Buffer> =>
    readFile(join(mapp, fil)).catch((fel: unknown) => {
      throw new Stopp(harKod(fel, 'ENOENT', 'ENOTDIR') ? 'En fil saknas i mappen med filmen. Filma dockan igen.' : 'En fil i mappen med filmen går inte att läsa.');
    });
  await readdir(mapp).catch(() => {
    throw new Stopp('Mappen med filmen finns inte eller går inte att läsa.');
  });
  const post = somPost((await las(POSTFIL)).toString('utf8'));
  if (!post) throw new Stopp('Uppgifterna om filmen har fel form. Filma dockan igen.');
  const ratt = async (namn: string, vantat: string): Promise<Buffer> => {
    const film = await las(`${namn}.mp4`);
    if (avtryck(film) !== vantat) throw new Stopp('En film i mappen är en annan än den som uppgifterna gäller. Filma dockan igen.');
    return film;
  };
  await ratt(TAGNING, post.avtryck);
  const klipp: Filmklippsfil[] = [];
  for (const [nr, { namn, avtryck: vantat }] of post.klipp.entries()) {
    const film = await ratt(namn, vantat);
    let uppgift: unknown;
    try {
      uppgift = JSON.parse((await las(`${namn}.json`)).toString('utf8'));
    } catch (fel) {
      if (fel instanceof Stopp) throw fel;
    }
    if (provaUppgiftsfil(uppgift).length > 0 || !horIhop(uppgift as Uppgiftsfil, post, nr)) {
      throw new Stopp('Uppgifterna om ett klipp i mappen stämmer inte. Filma dockan igen.');
    }
    klipp.push({ namn, uppgift: uppgift as Uppgiftsfil, film });
  }
  return { post, klipp };
}

// Skrivningen ------------------------------------------------------------------------------------------------------------

/** Windows håller en fil en stund efter att ett program har slutat med den. */
async function medOmtag(gor: () => Promise<void>): Promise<void> {
  for (const paus of [100, 300, 900, 0]) {
    try {
      return await gor();
    } catch (fel) {
      if (paus === 0 || !harKod(fel, 'EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY')) throw fel;
      await setTimeout(paus);
    }
  }
}
const byt = (fran: string, till: string): Promise<void> => medOmtag(() => rename(fran, till));
const radera = (mapp: string): Promise<void> => medOmtag(() => rm(mapp, { recursive: true, force: true }));

/** Vad som ligger på platsen: inget, en tom mapp, eller en filmmapp. Allt annat är ett stopp, så att inget annat skrivs över. */
async function platsen(ut: string): Promise<'ledig' | 'tom' | 'film'> {
  let namnen: readonly string[];
  try {
    namnen = await readdir(ut);
  } catch (fel) {
    if (harKod(fel, 'ENOENT')) return 'ledig';
    throw new Stopp('Platsen för filmen är ingen mapp, eller går inte att läsa. Välj en ny mapp.');
  }
  if (namnen.length === 0) return 'tom';
  const post = namnen.includes(POSTFIL) ? somPost(await readFile(join(ut, POSTFIL), 'utf8').catch(() => '')) : null;
  const vara = post && new Set(filernaI(post));
  if (!vara || namnen.some((namn) => !vara.has(namn))) throw new Stopp('Mappen har något annat än en film av dockan. Inget är ändrat. Välj en ny mapp.');
  return 'film';
}

/**
 * Resterna efter en körning som dog: en halv mapp raderas, och en film som var på väg att bytas ut får tillbaka sin plats. Kör två
 * på samma plats samtidigt tar den senare bort den förras halva mapp, och den förra slutar då med ett fel.
 */
async function taBortRester(ut: string): Promise<void> {
  const [ovanfor, namnet] = [dirname(ut), basename(ut)];
  const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
  const rester = (await readdir(ovanfor)).flatMap((namn) => {
    const slag = namn.startsWith(`${namnet}.`) ? new RegExp(`^(halv|gammal)-${uuid}$`).exec(namn.slice(namnet.length + 1))?.[1] : undefined;
    return slag ? [{ slag, mapp: join(ovanfor, namn) }] : [];
  });
  for (const { slag, mapp } of rester.toSorted((a, b) => a.slag.localeCompare(b.slag))) {
    if (slag === 'gammal' && (await platsen(ut)) === 'ledig') await byt(mapp, ut);
    else await radera(mapp);
  }
}

/**
 * `fyll` skriver allt i en tillfällig mapp bredvid och ger posten. Mappen får sitt namn sist. Faller något är den borta, och den
 * film som låg på platsen förut är orörd.
 */
export async function skrivFilmmapp(onskad: string, fyll: (mapp: string) => Promise<Filmpost>): Promise<Filmpost> {
  const ut = resolve(onskad);
  await platsen(ut);
  await mkdir(dirname(ut), { recursive: true });
  await taBortRester(ut);
  const nr = randomUUID();
  const [halv, gammal] = [`${ut}.halv-${nr}`, `${ut}.gammal-${nr}`];
  await mkdir(halv);
  try {
    const post = await fyll(halv);
    await writeFile(join(halv, POSTFIL), somJson(post), { flush: true });
    // Samma prov som den som läser mappen gör, så att en mapp som inte duger aldrig får sitt namn.
    await lasFilmmapp(halv);
    const forut = await platsen(ut);
    if (forut === 'tom') await rmdir(ut);
    if (forut === 'film') await byt(ut, gammal);
    try {
      await byt(halv, ut);
    } catch (fel) {
      if (forut === 'film') await byt(gammal, ut);
      throw fel;
    }
    if (forut === 'film') await radera(gammal).catch(() => {});
    return post;
  } finally {
    await radera(halv).catch(() => {});
  }
}
