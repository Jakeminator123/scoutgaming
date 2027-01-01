// Steget i Lägg ut som rör bolagen och spelen: bolagens lås, tilldelningen, spelen som följer scenen och Scouts eget spel.
import { type Bolag, lasBolag, lasBolagen, lasBolagEnsam } from '@scout/grund-bolag';
import { innehallshash, type Tx } from '@scout/grund-databas';
import { KontoFel, type ScoutAktor } from '@scout/grund-konton';
import {
  foljScenen, lasSpelMedScen, lasTilldelade, publiceraVersion, type Scenprov, skapaSpel, type Spel, type SpelMedScen, tilldelaScen,
} from '@scout/grund-publicering';
import { lasBordsformer } from '@scout/innehall-scener/lagring';
import { provaRegler } from '@scout/spel-blackjack/spelbord/spelversion';
import type { Bolagsrad, Laggutfraga, Spelrad } from '../scenrutter.ts';

const LANGSTA_SPELNAMN = 100;

/**
 * Låsen för de valda bolagen och för alla med ett spel, i id-ordning och till transaktionens slut. Ger de valda. Ett okänt, ett
 * borttaget och ett avstängt bolag bland de valda ger samma nej. Ett avstängt bolags spel följer ändå med.
 */
export async function lasDeValda(tx: Tx, valda: readonly string[], medSpel: readonly string[]): Promise<readonly Bolag[]> {
  const lasta = new Map<string, Bolag | null>();
  for (const id of [...new Set([...valda, ...medSpel])].toSorted()) lasta.set(id, await lasBolagEnsam(tx, id));
  return valda.map((id) => {
    const bolag = lasta.get(id);
    if (bolag?.lage !== 'active') throw new KontoFel('ogiltigt');
    return bolag;
  });
}

/** Om bolaget har scenen nu, och annars när den togs bort. Null är ett bolag som aldrig har haft den. */
async function lasTilldelningen(tx: Tx, aktor: ScoutAktor, bolagId: string, sceneId: string): Promise<{ har: boolean; aterkallad: string | null }> {
  const raden = (await lasTilldelade(tx, aktor, bolagId)).find((en) => en.sceneId === sceneId);
  return { har: raden?.aterkallad === null, aterkallad: raden?.aterkallad?.toISOString() ?? null };
}

/** Bolagen som rutor i steg 5, för en läsande transaktion. Scout går att välja tills Scout har ett spel med scenen. */
export async function lasBolagsraderna(tx: Tx, aktor: ScoutAktor, sceneId: string, spelen: readonly SpelMedScen[]): Promise<Bolagsrad[]> {
  const rader: Bolagsrad[] = [];
  for (const { id, namn, hus: scout, lage } of await lasBolagen(tx, aktor)) {
    const tilldelad = await lasTilldelningen(tx, aktor, id, sceneId);
    const har = scout ? spelen.some(({ bolag }) => bolag.id === id) : tilldelad.har;
    rader.push({ id, namn, scout, lage: har ? 'har' : lage === 'active' ? 'valbart' : 'avstangt', aterkallad: tilldelad.aterkallad });
  }
  return rader;
}

const bordet = ({ ownTableDesignId, tableDesignId }: SpelMedScen): string | null => ownTableDesignId ?? tableDesignId;
const lasFormerna = (tx: Tx, spelen: readonly SpelMedScen[]) => lasBordsformer(tx, spelen.flatMap((ett) => bordet(ett) ?? []));

/**
 * Spelen som byter när scenen läggs ut. `scenprov` är null när scenen har brister: då är alla med, utan ett ord om bordet.
 * Bordet byts av samma skäl som i foljScenen: en film är gjord för bord i en viss form.
 */
export async function lasFoljder(tx: Tx, spelen: readonly SpelMedScen[], scenprov: Scenprov | null): Promise<Spelrad[]> {
  const former = scenprov?.dealer === 'film' ? await lasFormerna(tx, spelen) : {};
  return spelen.filter(({ sceneVersion }) => scenprov === null || sceneVersion < scenprov.sceneVersion).map((ett) => {
    const form = former[bordet(ett) ?? ''];
    return { bolag: ett.bolag.namn, namn: ett.spel.namn, bordetByts: form !== undefined && form !== scenprov?.bordsform };
  });
}

/** Nyckeln som foljScenen ger spelets version. Med samma nyckel på Scouts nya spel hittar den också det när trycket görs om. */
const versionsnyckel = (requestId: string, gameId: string): string =>
  innehallshash({ requestId, gameId }).slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');

/** `nytt` är falskt när bolagen redan hade allt. `upprepad` är sant när samma tryck redan har lagt ut till ett spel. */
export type Utlagt = { readonly spel: Spelrad[]; readonly scoutspel: string | null; readonly nytt: boolean; readonly upprepad: boolean };

/**
 * Låter varje spel som visar scenen följa med, ger de valda bolagen den, och öppnar ett spel hos Scout när Scout är valt och
 * saknar ett. Har ett bolag fått ett spel med scenen sedan låsen togs nekar foljScenen med inaktuell.
 *
 * Anropas efter dealerns lås, för här låses kontot. Samma nyckel en gång till ger samma svar och skriver inget, också när scenen
 * har återkallats eller Scouts spel tagits bort sedan dess. Nyckeln står bara på spelens versioner. Gav trycket bara bolag scenen
 * avgör `aterkallade`, det som sidan visade: har scenen tagits bort från ett valt bolag sedan dess blir svaret ogiltigt.
 */
export async function laggPaSpelen(tx: Tx, aktor: ScoutAktor, val: {
  scenprov: Scenprov; namn: string; valda: readonly Bolag[]; aterkallade: Laggutfraga['aterkallade']; nyckel: string;
}): Promise<Utlagt> {
  const { scenprov, namn, valda, aterkallade, nyckel: requestId } = val;
  const { sceneId } = scenprov;
  const spelen = await lasSpelMedScen(tx, aktor, sceneId);
  // Först, för här syns det om trycket redan har gått igenom. Då är tilldelningen och Scouts spel också gjorda.
  const { foljda, upprepad } = await foljScenen(tx, aktor, { sceneId, scenprov, bordsformer: await lasFormerna(tx, spelen), requestId });
  const attGora = upprepad ? [] : valda;

  const operatorIds: string[] = [];
  for (const { id } of attGora) {
    const { har, aterkallad } = await lasTilldelningen(tx, aktor, id, sceneId);
    if (har) continue;
    // Togs bort efter att sidan lästes, kanske efter att samma tryck redan hade gett den.
    if (aterkallad !== (aterkallade[id] ?? null)) throw new KontoFel('ogiltigt');
    operatorIds.push(id);
  }
  if (operatorIds.length > 0) await tilldelaScen(tx, aktor, { operatorIds, sceneId, requestId });

  const scout = attGora.find(({ hus }) => hus);
  const nyttSpel = scout && !spelen.some(({ bolag }) => bolag.id === scout.id) ? await oppnaScoutspelet(tx, aktor, { scout, namn, scenprov, requestId }) : null;

  const bolagen = await lasBolag(tx, foljda.map(({ spel }) => spel.operatorId));
  return {
    // Bara ett nytt spel har version 1. Det är Scouts, från förra gången som samma tryck gjordes.
    spel: foljda.filter(({ version }) => version > 1)
      .map(({ spel, bordBytt }) => ({ bolag: bolagen.get(spel.operatorId)!.namn, namn: spel.namn, bordetByts: bordBytt })),
    scoutspel: (nyttSpel ?? foljda.find(({ version }) => version === 1)?.spel)?.namn ?? null,
    nytt: operatorIds.length > 0 || nyttSpel !== null || (!upprepad && foljda.length > 0),
    upprepad,
  };
}

/** Spelet får scenens namn, svenska och den lägsta gränsen, och scenens egen bakgrund och eget bord. */
async function oppnaScoutspelet(
  tx: Tx, aktor: ScoutAktor, { scout, namn, scenprov, requestId }: { scout: Bolag; namn: string; scenprov: Scenprov; requestId: string },
): Promise<Spel> {
  const kortat = [...namn].slice(0, LANGSTA_SPELNAMN).join('').trim();
  const { spel: utkast } = await skapaSpel(tx, aktor, { operatorId: scout.id, spel: 'blackjack', namn: kortat, adress: null, requestId });
  const { spel } = await publiceraVersion(tx, aktor, {
    operatorId: scout.id, gameId: utkast.id, expectedRevision: utkast.revision, regelprov: provaRegler({ sprak: 'sv', forval: 'casual' }), scenprov,
    backgroundId: null, tableDesignId: null, oppna: true, requestId: versionsnyckel(requestId, utkast.id),
  });
  return spel;
}
