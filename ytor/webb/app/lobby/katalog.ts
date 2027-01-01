// Läser lobbyn: Scouts på /lobby och bolagets egen på /<bolag>. Den visar det som publiceringen svarar och har inga egna regler.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import { SakertFel } from '@scout/grund-databas';
import {
  type Bolagslobby,
  lasBolagslista,
  lasBolagslobby,
  type LobbySpel,
  provaBolagslista,
  provaBolagslobby,
  PubliceringsFel,
} from '@scout/grund-publicering';
import { speladress } from '@scout/grund-publicering/adress';
import { bolagslagret } from '../../bolagslager.ts';
import { pool, saknadeMedLogg } from '../../miljo.ts';
import { valj } from './lobbyval.ts';

export type Bolag = Bolagslobby['bolag'];
/** Svaren prövas här, så källan behöver inte lova någon form. */
export type Lobbykalla = {
  bolagslista(): Promise<unknown>;
  /** null, eller felet saknas: inget öppet bolag har adressen. */
  bolagslobby(slug: string): Promise<unknown>;
};
/** Något gick inte att läsa, eller hade fel form. */
export type Nej = { lage: 'fel' };
export type Bordsval = { bolag: Bolag; spelen: readonly LobbySpel[]; spel: LobbySpel | null };
/** stangd: inställningen saknas. trasig: adressen pekar på något som inte finns längre. */
export type Scoutlobby = Nej | { lage: 'stangd' } | { lage: 'klar'; bolagen: readonly Bolag[]; val: Bordsval | null; trasig: boolean };
export type Egenlobby = Nej | { lage: 'saknas' } | { lage: 'klar'; val: Bordsval; trasig: boolean };

/** Alla bolag med öppna spelbord, och det valda bolagets bord. Kastar aldrig. */
export async function lasScoutlobby(sok: URLSearchParams, kalla: Lobbykalla | null = webbens()): Promise<Scoutlobby> {
  if (kalla === null) return { lage: 'stangd' };
  try {
    const bolagen = provaBolagslista(await kalla.bolagslista());
    const begart = sok.get('bolag');
    const bord = sok.get('bord');
    const { valt, trasig } = valj(bolagen, begart, ({ slug }) => slug);
    if (valt === null) return { lage: 'klar', bolagen, val: null, trasig: trasig || bord !== null };

    const lobby = await lasBolaget(kalla, valt.slug);
    // Bolaget stängdes mellan de två läsningarna.
    if (lobby === null) {
      return { lage: 'klar', bolagen: bolagen.filter((ett) => ett !== valt), val: null, trasig: begart !== null || bord !== null };
    }
    return { lage: 'klar', bolagen, ...medBord(lobby, bord) };
  } catch (fel) {
    return nej(fel);
  }
}

/**
 * Ett enda bolags lobby. Bolaget tas ur adressen, och fel form frågar aldrig databasen. Kastar aldrig.
 * Utan inställningen kan inget bolag ha en lobby. Då finns sidan inte, så att en felskriven adress inte ser riktig ut.
 */
export async function lasEgenlobby(slug: string, sok: URLSearchParams, kalla: Lobbykalla | null = utanOmlasning(webbens())): Promise<Egenlobby> {
  if (kalla === null || !arBolagsslug(slug)) return { lage: 'saknas' };
  try {
    const lobby = await lasBolaget(kalla, slug);
    return lobby === null ? { lage: 'saknas' } : { lage: 'klar', ...medBord(lobby, sok.get('bord')) };
  } catch (fel) {
    return nej(fel);
  }
}

/**
 * Lobbyns läge för hälsan: listan över bolag, och spelborden hos ett av dem. Listan läser inte borden, så ett fel som
 * gäller dem hos alla bolag syns bara om ett bolags lobby också läses. Ett bolag som just stängdes är inget fel.
 */
export async function lasLobbylage(kalla: Lobbykalla | null = webbens()): Promise<Scoutlobby['lage']> {
  const lobby = await lasScoutlobby(new URLSearchParams(), kalla);
  // Ett ensamt bolag är förvalt, och då är dess bord redan lästa.
  if (lobby.lage !== 'klar' || lobby.val !== null) return lobby.lage;
  const [forsta] = lobby.bolagen;
  if (!forsta) return 'klar';
  return (await lasEgenlobby(forsta.slug, new URLSearchParams(), kalla)).lage === 'fel' ? 'fel' : 'klar';
}

/** Adressen till spelbordet, eller null när spelet inte är öppet hos bolaget. */
export function spellank({ bolag, spelen }: Pick<Bordsval, 'bolag' | 'spelen'>, spelId: string): string | null {
  const spel = spelen.find(({ id }) => id === spelId);
  return spel ? speladress({ bolag: bolag.slug, spel: spel.spel, bord: spel.adress }) : null;
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Webbens egen databas, eller null när en inställning saknas. Då står dess namn i loggen. */
function webbens(): Lobbykalla | null {
  if (saknadeMedLogg().length > 0) return null;
  return {
    bolagslista: async () => lasBolagslista(await pool()),
    bolagslobby: async (slug) => lasBolagslobby(await pool(), slug),
  };
}

/**
 * En adress som nyss saknade ett öppet bolag läses inte igen, se bolagslager.ts. Ett öppet bolag läses varje gång, i en enda fråga.
 * Bara på bolagets egen adress: i Scouts lobby och i hälsan kommer bolaget ur listan, som är läst i samma förfrågan.
 */
function utanOmlasning(kalla: Lobbykalla | null): Lobbykalla | null {
  return kalla && { ...kalla, bolagslobby: (slug) => bolagslagret.las(slug, () => saknasSomNull(kalla.bolagslobby(slug))) };
}

async function saknasSomNull(lasning: Promise<unknown>): Promise<unknown> {
  try {
    return await lasning;
  } catch (fel) {
    if (fel instanceof PubliceringsFel && fel.kod === 'saknas') return null;
    throw fel;
  }
}

/** null: bolaget finns inte. Allt annat som går fel kastas, också ett svar för ett annat bolag. */
async function lasBolaget(kalla: Lobbykalla, slug: string): Promise<Bolagslobby | null> {
  const svar = await saknasSomNull(kalla.bolagslobby(slug));
  if (svar === null) return null;
  const lobby = provaBolagslobby(svar);
  if (lobby.bolag.slug !== slug) throw new Error('Svaret gäller ett annat bolag');
  return lobby;
}

function medBord({ bolag, spel: spelen }: Bolagslobby, bord: string | null): { val: Bordsval; trasig: boolean } {
  const { valt, trasig } = valj(spelen, bord, ({ adress }) => adress);
  return { val: { bolag, spelen, spel: valt }, trasig };
}

/** Loggen får bara felets kod, aldrig dess text. */
function nej(fel: unknown): Nej {
  console.error(`Lobbyn kunde inte läsas: ${fel instanceof SakertFel ? fel.kod : 'okant'}`);
  return { lage: 'fel' };
}
