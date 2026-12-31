// Tillträdet till ett bord. provaBindning är den enda prövningen, och den gäller vid kommando, anslutning, omläsning och
// under lås. Regeln för bolagen står i grund/bolag. Här hämtas underlaget, och ett nej blir skälet som spelaren får se.
import { lasBolag, provaSpelartilltrade, type Tilltrade } from '@scout/grund-bolag';
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { arBordsId } from '@scout/grund-ingress';
import { type Aktor, gallerAnnu, provaUnderLas } from '@scout/grund-konton/kanal';
import { hamtaSpelare } from '@scout/grund-planbok';
import { lasAktuellVersion } from '@scout/grund-publicering';
import { type Behorig, type Behorighetsfraga, lasBord } from '@scout/grund-spelbord';
import type { Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bindning } from '../typer.ts';

/** Ett nej: status är alltid 403, och kod är skälet. Ett databasfel blir aldrig det här felet. */
export class TilltradeFel extends SakertFel {
  override readonly name = 'TilltradeFel';
  readonly skal: Stangningsskal;

  constructor(skal: Stangningsskal) {
    super(skal, 403);
    this.skal = skal;
  }
}

/** Fel bolag och fel valuta får samma skäl som ett bord som inte finns. */
const SKAL: Readonly<Record<Extract<Tilltrade, { ok: false }>['kod'], Stangningsskal>> = {
  fel_bolag: 'nekad',
  bolag_stangt: 'spelet_stangt',
  fel_valuta: 'nekad',
  spel_stangt: 'spelet_stangt',
  spelare_stangd: 'spelaren_stangd',
};

/** slag är speltypen. Ett bord som inte finns och ett bord hos ett annat bolag ger samma nej. Kastar TilltradeFel. */
export async function provaBindning(db: Las, aktor: Aktor, bordId: string, slag: string): Promise<Bindning> {
  // Ett id med fel form är inget bord, och når aldrig databasen.
  if (aktor.slag !== 'player' || !arBordsId(bordId)) throw new TilltradeFel('nekad');
  // Före bordet: skälet säger då inget om att bordet finns.
  const spelare = await hamtaSpelare(db, aktor.kontoId);
  if (!spelare) throw new TilltradeFel('spelaren_stangd');

  const bord = await lasBord(db, bordId);
  const spel = bord && (await lasAktuellVersion(db, bord.spelId));
  // Ett utkast finns inte för en spelare, inte heller för en som får spela hos bolaget.
  if (!spel || spel.lage === 'draft' || spel.version.spel !== slag) throw new TilltradeFel('nekad');

  const { gameId: spelId, operatorId: bolagId, valuta } = spel.version;
  const bolag = await lasBolag(db, [bolagId, spelare.bolagId]);
  const [spelbolag, spelarbolag] = [bolag.get(bolagId), bolag.get(spelare.bolagId)];
  if (!spelbolag || !spelarbolag) throw new TilltradeFel('nekad');
  const svar = provaSpelartilltrade({ spel: { bolagId, lage: spel.lage, valuta }, spelare, spelbolag, spelarbolag });
  if (!svar.ok) throw new TilltradeFel(SKAL[svar.kod]);
  return Object.freeze({ aktor, bolagId, bordId, spelId });
}

/** provaBindning en gång till, och att bordet är samma spel hos samma bolag som i bindningen. */
async function provaIgen(db: Las, bindning: Bindning, slag: string): Promise<void> {
  const nu = await provaBindning(db, bindning.aktor, bindning.bordId, slag);
  if (nu.bolagId !== bindning.bolagId || nu.spelId !== bindning.spelId) throw new TilltradeFel('nekad');
}

/** För en kanal som står öppen: sessionen, sedan provaBindning. Kastar TilltradeFel. */
export async function gallerFortfarande(db: Las, bindning: Bindning, slag: string): Promise<void> {
  if (!(await gallerAnnu(db, bindning.aktor))) throw new TilltradeFel('utloggad');
  await provaIgen(db, bindning, slag);
}

// Under lås ------------------------------------------------------------------------------------------------------

/** Det som ett kommando skickar som authority. behorig skriver lasta och nekad, och det sista anropet gäller. */
export type Kommandobevis = {
  readonly bindning: Bindning;
  readonly slag: string;
  readonly avbryt: AbortSignal;
  /** Spelarna som kommandot låste. */
  lasta: readonly string[];
  nekad: TilltradeFel | null;
};

async function provaKommandot(tx: Tx, { bindning, slag, avbryt }: Kommandobevis, fraga: Behorighetsfraga): Promise<void> {
  avbryt.throwIfAborted();
  const { aktor } = bindning;
  if (
    aktor.slag !== 'player'
    // En giltig session får inte spela med någon annans pengar.
    || aktor.kontoId !== fraga.spelareId
    // Bindningen gäller ett enda bord. Ett annat kan stå hos ett annat bolag.
    || bindning.bordId !== fraga.bordId
    // Utan lås kan saldot ändras av någon annan medan kommandot räknar.
    || !fraga.lockedPlayers.includes(fraga.spelareId)
  ) throw new TilltradeFel('nekad');
  await provaIgen(tx, bindning, slag);
  // Sist, för den tar de sista låsen: kontots och sessionens.
  if (!(await provaUnderLas(tx, aktor, { avbryt }))) throw new TilltradeFel('utloggad');
}

/** authority är ett Kommandobevis. Läser bara genom tx, aldrig genom poolen. Ett databasfel kastas vidare. */
export const behorig: Behorig = async (tx, fraga) => {
  const bevis = fraga.authority as Kommandobevis;
  bevis.lasta = fraga.lockedPlayers;
  bevis.nekad = null;
  try {
    await provaKommandot(tx, bevis, fraga);
    return true;
  } catch (fel) {
    if (!(fel instanceof TilltradeFel)) throw fel;
    bevis.nekad = fel;
    return false;
  }
};
