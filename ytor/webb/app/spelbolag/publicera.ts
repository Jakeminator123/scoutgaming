// Enda vägen i webben till ett nytt spel och en ny version. Bara på servern, i rutten som redan har bolagets lås: faller ett
// steg finns varken spelet, adressen eller versionen.
import { SakertFel } from '@scout/grund-databas';
import { lasSpelversion, publiceraVersion, PubliceringsFel, skapaSpel, type Spel, type Spelversion } from '@scout/grund-publicering';
import { lasBolagsval } from '@scout/innehall-scener/lagring';
import type { Gransniva, Sprak } from '@scout/spel-blackjack/kontrakt/granser';
import { provaRegler } from '@scout/spel-blackjack/spelbord';
import { lageradress } from '../../delar/lager.ts';
import type { Bolagslage } from '../../delar/med-bolag.ts';
import { scenprovet } from './[bolag]/nytt/nytt.ts';

/** grans är nivåns nyckel, aldrig ett belopp. bakgrund och bord är bolagets val, och null är scenens egna. */
export type Spelinnehall = {
  sprak: Sprak; grans: Gransniva; scen: string; version: number; bakgrund: string | null; bord: string | null;
};
export type NyttSpel = Spelinnehall & { nyckel: string; namn: string };

/** Samma nyckel och samma val en gång till ger spelet som redan finns. Andra val ger nyckel_anvand. Adressen bildas ur namnet. */
export async function publiceraNytt(p: Bolagslage, { namn, ...u }: NyttSpel): Promise<{ adress: string }> {
  const { tx, aktor, bolag } = p;
  const { spel, upprepad } = await skapaSpel(tx, aktor, {
    operatorId: bolag.id, spel: 'blackjack', namn, adress: null, requestId: u.nyckel,
  });
  if (!upprepad) return { adress: (await laggUt(p, spel, u)).adress };
  if (!harSammaVal(await lasSpelversion(tx, spel.id, 1), u)) throw new PubliceringsFel('nyckel_anvand');
  return { adress: spel.adress };
}

/**
 * En ny version av spelet, som öppnas om det är ett utkast. Det bolaget inte får välja ger samma svar oavsett varför.
 * Prövningen av scenen tar dealerns lås, och publiceraVersion prövar tilldelningen och dealern en gång till efter det.
 */
export async function laggUt({ tx, aktor, bolag }: Bolagslage, spel: Spel, u: Spelinnehall & { nyckel: string }): Promise<Spel> {
  const { scen, version, bakgrund: backgroundId, bord: tableDesignId } = u;
  const valen = await lasBolagsval(tx, bolag.id, lageradress);
  const gar = valen.dealers.some(({ scener }) => scener.includes(scen))
    && (backgroundId === null || valen.bakgrunder.some(({ id }) => id === backgroundId))
    && (tableDesignId === null || valen.bord.some(({ bord }) => bord.id === tableDesignId));
  if (!gar) throw new PubliceringsFel('scen_ej_tilldelad');

  const scenprov = await scenprovet(tx, scen, version, tableDesignId).catch((fel: unknown) => {
    throw fel instanceof SakertFel && fel.kod === 'saknas' ? new PubliceringsFel('scen_ej_tilldelad') : fel;
  });
  const { spel: efter } = await publiceraVersion(tx, aktor, {
    operatorId: bolag.id, gameId: spel.id, expectedRevision: spel.revision, regelprov: provaRegler({ sprak: u.sprak, forval: u.grans }),
    scenprov, backgroundId, tableDesignId, oppna: true, requestId: u.nyckel,
  });
  return efter;
}

const harSammaVal = (v: Spelversion, u: Spelinnehall): boolean =>
  v.sprak === u.sprak && v.granser.forval === u.grans && v.sceneId === u.scen && v.sceneVersion === u.version
  && v.backgroundId === u.bakgrund && v.tableDesignId === u.bord;
