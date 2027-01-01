// Enda vägen i webben till ett nytt spel, ett nytt namn och en ny version. Bara på servern, i rutten som redan har bolagets lås:
// faller ett steg är allt som förut.
import { SakertFel } from '@scout/grund-databas';
import {
  bytNamn, lasBolagetsSpel, lasSpelversion, publiceraVersion, PubliceringsFel, sattLage, skapaSpel, type Spel,
} from '@scout/grund-publicering';
import { lasBolagsval } from '@scout/innehall-scener/lagring';
import type { Gransniva, Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { provaRegler } from '@scout/spel-blackjack/spelbord';
import { lageradress } from '../../delar/lager.ts';
import type { Bolagslage } from '../../delar/med-bolag.ts';
import type { Bolagetsspel } from '../../delar/spellage.ts';
import { scenprovet } from './[bolag]/nytt/nytt.ts';

/** grans är nivåns nyckel, aldrig ett belopp. bakgrund och bord är bolagets val, och null är scenens egna. */
export type Spelinnehall = {
  sprak: Sprak; grans: Gransniva; scen: string; version: number; bakgrund: string | null; bord: string | null;
};
export type NyttSpel = Spelinnehall & { nyckel: string; namn: string };
/** revision är spelets, så som sidan visade det. */
export type Spelandring = Spelinnehall & { revision: number; namn: string };
/** Det som spelet visar nu. */
export type Publicerat = NonNullable<Bolagetsspel['publicerat']>;

/** Samma nyckel och samma val en gång till ger spelet som redan finns. Andra val ger nyckel_anvand. Adressen bildas ur namnet. */
export async function publiceraNytt(p: Bolagslage, { namn, ...u }: NyttSpel): Promise<{ adress: string }> {
  const { tx, aktor, bolag } = p;
  const { spel, upprepad } = await skapaSpel(tx, aktor, {
    operatorId: bolag.id, spel: 'blackjack', namn, adress: null, requestId: u.nyckel,
  });
  if (!upprepad) return { adress: (await laggUt(p, spel, u, null)).adress };
  const forsta = await lasSpelversion(tx, spel.id, 1);
  if (!harSammaVal(forsta, u) || forsta.sceneVersion !== u.version) throw new PubliceringsFel('nyckel_anvand');
  return { adress: spel.adress };
}

/**
 * Nytt namn, och en ny version när något annat än namnet är ändrat. Den förra versionen står orörd, och bordet byter vid nästa
 * runda. Adressen och läget är desamma: ett pausat spel förblir pausat. Samma val igen skriver inget.
 *
 * Är dealern borttagen kan samma scen ha fått en ny i en senare version. Då är versionen också ett val.
 */
export async function andraSpel(p: Bolagslage, { revision, namn, begaran, ...u }: Spelandring & { begaran: string }): Promise<{ adress: string }> {
  const { publicerat, ...spel } = await hittaSpelet(p);
  if (!publicerat) throw new PubliceringsFel('opublicerat');
  const efter = await bytNamn(p.tx, p.aktor, {
    operatorId: p.bolag.id, gameId: spel.id, namn, expectedRevision: revision, requestId: begaran,
  });
  const nyVersion = spel.pausadAv === 'erasure' && publicerat.sceneVersion !== u.version;
  if (nyVersion || !harSammaVal(publicerat, u)) await laggUt(p, efter, { ...u, nyckel: begaran }, publicerat);
  return { adress: spel.adress };
}

/** Pausar eller öppnar. grund/publicering avgör vem som får häva en paus: bolaget häver aldrig Scouts. */
export async function bytLage(p: Bolagslage, { revision, lage, begaran }: { revision: number; lage: 'live' | 'paused'; begaran: string }): Promise<void> {
  const { id } = await hittaSpelet(p);
  await sattLage(p.tx, p.aktor, { operatorId: p.bolag.id, gameId: id, lage, expectedRevision: revision, requestId: begaran });
}

/**
 * En ny version av spelet. nu är det som spelet visar, och det får vara kvar också när det inte går att välja på nytt. null är
 * ett nytt spel, och bara det öppnas. Det bolaget inte får välja ger samma svar oavsett varför.
 *
 * Prövningen av scenen tar dealerns lås. publiceraVersion prövar tilldelningen, dealern och det som är kvar en gång till efter det.
 */
export async function laggUt(
  { tx, aktor, bolag }: Bolagslage, spel: Spel, u: Spelinnehall & { nyckel: string }, nu: Publicerat | null,
): Promise<Spel> {
  const { scen, version, bakgrund: backgroundId, bord: tableDesignId } = u;
  const valen = await lasBolagsval(tx, bolag.id, lageradress);
  const gar = (scen === nu?.sceneId || valen.dealers.some(({ scener }) => scener.includes(scen)))
    && ([null, nu?.backgroundId].includes(backgroundId) || valen.bakgrunder.some(({ id }) => id === backgroundId))
    && ([null, nu?.tableDesignId].includes(tableDesignId) || valen.bord.some(({ bord }) => bord.id === tableDesignId));
  if (!gar) throw new PubliceringsFel('scen_ej_tilldelad');

  const scenprov = await scenprovet(tx, scen, version, tableDesignId).catch((fel: unknown) => {
    throw fel instanceof SakertFel && fel.kod === 'saknas' ? new PubliceringsFel('scen_ej_tilldelad') : fel;
  });
  const { spel: efter } = await publiceraVersion(tx, aktor, {
    operatorId: bolag.id, gameId: spel.id, expectedRevision: spel.revision, regelprov: provaRegler({ sprak: u.sprak, forval: u.grans }),
    scenprov, backgroundId, tableDesignId, oppna: nu === null, requestId: u.nyckel,
  });
  return efter;
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Spelet i adressen. Ett okänt, ett borttaget och ett annat bolags ger samma saknas. Kroppen är redan prövad. */
async function hittaSpelet({ tx, aktor, bolag, delar }: Bolagslage): Promise<Bolagetsspel> {
  const spel = (await lasBolagetsSpel(tx, aktor, bolag.id)).find(({ adress }) => adress === delar.spel);
  if (!spel) throw new PubliceringsFel('saknas');
  return spel;
}

/** Bara det som bolaget väljer. Scenens version följer med scenen, så den räknas inte här: annars hade ett nytt namn bytt den. */
const harSammaVal = (
  v: Pick<Publicerat, 'sprak' | 'granser' | 'sceneId' | 'backgroundId' | 'tableDesignId'>, u: Spelinnehall,
): boolean =>
  v.sprak === u.sprak && v.granser.forval === u.grans && v.sceneId === u.scen
  && v.backgroundId === u.bakgrund && v.tableDesignId === u.bord;
