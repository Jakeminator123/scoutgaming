// Vad som krävs för att öppna ett spelbord, och för att hämta dess scen. Sidan och rutten api/spelare/scen prövar spelaren på
// samma sätt. Källorna skickas in, så att varje nej går att pröva utan databas.
import { lasBolag, provaSpelartilltrade, type Tilltrade } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { egetBevis, type SpelarAktor } from '@scout/grund-konton';
import { spelarkonto } from '@scout/grund-planbok/rapport';
import {
  lasAktuellVersion, lasSpelstart, lasSpelversion, PubliceringsFel, slaUppAdress, type Spelversion, type Speltyp,
} from '@scout/grund-publicering';
import { lasBord, lasBordForSpel } from '@scout/grund-spelbord/uppslag';
import type { Scenbyte } from '@scout/innehall-scener/format';
import { VAGHUVUD } from '../../../../texter/sprak.ts';

/** Scenen i en version av spelet, med spelets bolag och bolagets val. `version` är scenens. Stannar på servern. */
export type Scenval = { bolagId: string; spelversion: number; sceneId: string; version: number; val: Scenbyte };

/** Bara oppen bär bordets id. */
export type Bordsstart =
  | { lage: 'oppen'; bordId: string; spelareId: string; spel: Speltyp; sprak: 'sv' | 'en'; scen: Scenval }
  | { lage: 'finns_inte' }
  | { lage: 'nekad'; skal: 'konto' | 'spelare_stangd' };

const RIKTIG = {
  slaUppAdress,
  lasSpelstart,
  lasAktuellVersion,
  lasBolag,
  lasKonto: (tx: Tx, aktor: SpelarAktor) => spelarkonto(tx, egetBevis(tx, aktor)),
  lasBordForSpel,
  lasBord,
  lasSpelversion,
};
export type Bordskalla = typeof RIKTIG;

const FINNS_INTE: Bordsstart = { lage: 'finns_inte' };
const FEL_KONTO: Bordsstart = { lage: 'nekad', skal: 'konto' };
type Nejkod = Extract<Tilltrade, { ok: false }>['kod'];
/** En ny kod i grund/bolag utan rad här är ett typfel. */
const NEJ: Readonly<Record<Nejkod, Bordsstart>> = {
  fel_bolag: FEL_KONTO,
  bolag_stangt: FEL_KONTO,
  fel_valuta: FEL_KONTO,
  spel_stangt: FINNS_INTE,
  spelare_stangd: { lage: 'nekad', skal: 'spelare_stangd' },
};

/** Sidans sökväg ordagrant, som proxyn såg den. En fråga i adressen räknas inte. */
export function bordsvag(huvuden: Headers): string {
  return huvuden.get(VAGHUVUD)?.split('?')[0] ?? '';
}

/** Steg 1, före kontot: finns bordet, eller har det bytt namn? Utloggad och inloggad får samma svar. */
export async function provaAdressen(
  vag: string,
  slaUpp: (vag: string) => ReturnType<typeof slaUppAdress>,
): Promise<'finns' | 'finns_inte' | { flyttad: string }> {
  const svar = await ellerSaknas(() => slaUpp(vag));
  if (svar === null) return 'finns_inte';
  return svar.traff === 'spel' ? 'finns' : { flyttad: svar.adress };
}

/** Steg 3 till 5, i sidans egen läsning. Spelet kan ha stängts sedan steg 1, så adressen slås upp igen. */
export async function lasBordsstart(tx: Tx, aktor: SpelarAktor, vag: string, kalla: Bordskalla = RIKTIG): Promise<Bordsstart> {
  const start = await ellerSaknas(async () => {
    const svar = await kalla.slaUppAdress(tx, vag);
    // Bytte bordet namn alldeles nyss gäller den nya adressen nästa gång sidan laddas.
    return svar.traff === 'spel' ? kalla.lasSpelstart(tx, svar.gameId) : null;
  });
  const nu = start && (await kalla.lasAktuellVersion(tx, start.gameId));
  if (!start || !nu) return FINNS_INTE;

  const spelaren = await provaSpelaren(tx, aktor, { ...start, lage: nu.lage }, kalla);
  if (!spelaren.ok) return NEJ[spelaren.kod];

  const bord = await kalla.lasBordForSpel(tx, start.gameId);
  if (!bord) return FINNS_INTE;
  const { spel, sprak } = start;
  return { lage: 'oppen', bordId: bord.bordId, spelareId: spelaren.id, spel, sprak, scen: scenvalet(start) };
}

/**
 * Scenen i den version av spelet som bordet ber om, i ruttens läsande transaktion. Spelaren prövas som på sidan, mot spelet som
 * det är nu. `bord` och `version` kommer ur webbläsaren.
 *
 * null är varje nej, utan skäl: ett okänt bord, fel bolag, ett spel som är pausat eller borttaget, ett stängt konto och en version
 * som inte finns eller är högre än den aktuella. Ett lagringsfel kastas.
 */
export async function lasScenval(
  tx: Tx, aktor: SpelarAktor, { bord: bordId, version: text }: { bord: string | null; version: string | null }, kalla: Bordskalla = RIKTIG,
): Promise<Scenval | null> {
  const version = /^[1-9]\d{0,9}$/.test(text ?? '') ? Number(text) : null;
  if (bordId === null || version === null) return null;
  const bord = await kalla.lasBord(tx, bordId);
  const nu = bord && (await kalla.lasAktuellVersion(tx, bord.spelId));
  if (!bord || !nu) return null;
  const spelaren = await provaSpelaren(tx, aktor, { ...nu.version, lage: nu.lage }, kalla);
  if (!spelaren.ok || version > nu.version.version) return null;
  const spelversion = await ellerSaknas(() => kalla.lasSpelversion(tx, bord.spelId, version));
  return spelversion && scenvalet(spelversion);
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Spelarens eget konto mot spelets bolag. Ett konto eller ett bolag som saknas är samma nej som fel bolag. */
async function provaSpelaren(
  tx: Tx,
  aktor: SpelarAktor,
  { operatorId, valuta, lage }: Pick<Spelversion, 'operatorId' | 'valuta'> & { lage: 'draft' | 'live' | 'paused' | 'removed' },
  kalla: Pick<Bordskalla, 'lasKonto' | 'lasBolag'>,
): Promise<{ ok: true; id: string } | { ok: false; kod: Nejkod }> {
  const konto = await kalla.lasKonto(tx, aktor);
  if (!konto) return { ok: false, kod: 'fel_bolag' };
  const bolagen = await kalla.lasBolag(tx, [operatorId, konto.bolagId]);
  const spelbolag = bolagen.get(operatorId);
  const spelarbolag = bolagen.get(konto.bolagId);
  if (!spelbolag || !spelarbolag) return { ok: false, kod: 'fel_bolag' };
  const tilltrade = provaSpelartilltrade({ spel: { bolagId: operatorId, lage, valuta }, spelare: konto, spelbolag, spelarbolag });
  return tilltrade.ok ? { ok: true, id: konto.id } : tilltrade;
}

const scenvalet = ({ operatorId, version, sceneId, sceneVersion, backgroundId, tableDesignId }: Spelversion): Scenval => ({
  bolagId: operatorId, spelversion: version, sceneId, version: sceneVersion, val: { bakgrund: backgroundId, bord: tableDesignId },
});

/**
 * null bara när publiceringen säger att spelet saknas. slaUppAdress säger saknas också när databasen inte svarar,
 * med lagringsfelet som orsak. Det kastas vidare: ett bord som finns får aldrig se borttaget ut.
 */
async function ellerSaknas<T>(las: () => Promise<T>): Promise<T | null> {
  try {
    return await las();
  } catch (fel) {
    if (!(fel instanceof PubliceringsFel) || fel.kod !== 'saknas') throw fel;
    if (fel.cause !== undefined) throw fel.cause;
    return null;
  }
}
