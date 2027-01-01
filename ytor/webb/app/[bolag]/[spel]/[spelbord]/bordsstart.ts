// Vad som krävs för att öppna ett spelbord. Källorna skickas in, så att varje nej går att pröva utan databas.
import { lasBolag, provaSpelartilltrade, type Tilltrade } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { egetBevis, type SpelarAktor } from '@scout/grund-konton';
import { spelarkonto } from '@scout/grund-planbok/rapport';
import { lasAktuellVersion, lasSpelstart, PubliceringsFel, slaUppAdress, type Speltyp } from '@scout/grund-publicering';
import { lasBordForSpel } from '@scout/grund-spelbord/uppslag';
import type { Scenbyte } from '@scout/innehall-scener/format';
import { VAGHUVUD } from '../../../../texter/sprak.ts';

/** Bara oppen bär bordets id. `scen` pekar ut scenen med spelets bolag och bolagets val, och stannar på servern. */
export type Bordsstart =
  | {
    lage: 'oppen'; bordId: string; spelareId: string; spel: Speltyp; sprak: 'sv' | 'en';
    scen: { bolagId: string; sceneId: string; version: number; val: Scenbyte };
  }
  | { lage: 'finns_inte' }
  | { lage: 'nekad'; skal: 'konto' | 'spelare_stangd' };

const RIKTIG = {
  slaUppAdress,
  lasSpelstart,
  lasAktuellVersion,
  lasBolag,
  lasKonto: (tx: Tx, aktor: SpelarAktor) => spelarkonto(tx, egetBevis(tx, aktor)),
  lasBordForSpel,
};
export type Bordskalla = typeof RIKTIG;

const FINNS_INTE: Bordsstart = { lage: 'finns_inte' };
const FEL_KONTO: Bordsstart = { lage: 'nekad', skal: 'konto' };
/** En ny kod i grund/bolag utan rad här är ett typfel. */
const NEJ: Readonly<Record<Extract<Tilltrade, { ok: false }>['kod'], Bordsstart>> = {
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

  const konto = await kalla.lasKonto(tx, aktor);
  if (!konto) return FEL_KONTO;
  const bolagen = await kalla.lasBolag(tx, [start.operatorId, konto.bolagId]);
  const spelbolag = bolagen.get(start.operatorId);
  const spelarbolag = bolagen.get(konto.bolagId);
  if (!spelbolag || !spelarbolag) return FEL_KONTO;
  const tilltrade = provaSpelartilltrade({
    spel: { bolagId: start.operatorId, lage: nu.lage, valuta: start.valuta },
    spelare: konto,
    spelbolag,
    spelarbolag,
  });
  if (!tilltrade.ok) return NEJ[tilltrade.kod];

  const bord = await kalla.lasBordForSpel(tx, start.gameId);
  if (!bord) return FINNS_INTE;
  const { spel, sprak, sceneId, sceneVersion, backgroundId, tableDesignId } = start;
  return {
    lage: 'oppen', bordId: bord.bordId, spelareId: konto.id, spel, sprak,
    scen: { bolagId: start.operatorId, sceneId, version: sceneVersion, val: { bakgrund: backgroundId, bord: tableDesignId } },
  };
}

// Inre -----------------------------------------------------------------------------------------------------------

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
