import { kanoniskJson, SakertFel, type Tx } from '@scout/grund-databas';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasFilmdealrar } from '@scout/innehall-dockor/lagring';
import { forstaSnittet } from '@scout/innehall-filmklipp/foljdval';
import { lasSnitt, lasTagning, sparaSnitt } from '@scout/innehall-filmklipp/lagring';
import { medStrecken } from '@scout/innehall-filmklipp/strecken';
import type { Snitt } from '@scout/innehall-filmklipp/tagning';
import { dealerbevis } from '@scout/innehall-personer/lagring';
import { ruttapp } from '../../../../../miljo.ts';
import type { Snittfraga, Snittsvar } from '../../../../../tagningsrutter.ts';
import { kravGrind } from '../../../filregler.ts';
import { kravTagningsId, lasSnittfraga } from '../../indata.ts';

// Sparar strecken som en ny version av snittet. Filmen och de äldre versionerna ändras aldrig. Dubbla tryck och ett tappat svar ger
// samma version, och den som bygger på en äldre version än den senaste får inaktuell.
// Ingen rad i journalen: versionen bär kontot.
export const PUT = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasSnittfraga },
  async ({ tx, aktor, delar, indata, nu }) => {
    const { dealer } = indata;
    const tagningId = kravTagningsId(delar);
    if (!(await lasFilmdealrar(tx)).some(({ id }) => id === dealer)) throw new KontoFel('saknas');
    // Som i POST /api/tagningar: låset på personen och dealern först, sedan grinden.
    const bevis = await dealerbevis(tx, { dealerId: dealer, andamal: 'bygga', nu });
    kravGrind(bevis === null ? null : dealer);
    // En okänd, en borttagen och en annan dealers ger samma saknas. Låset håller tagningen kvar till transaktionens slut.
    const tagning = await lasTagning(tx, { id: tagningId, dealerId: dealer });
    if (tagning === null || tagning.borttagen !== null) throw new KontoFel('saknas');

    const snitt = await nyttSnitt(tx, tagningId, indata, tagning.rutor);
    const version = indata.sedd + 1;
    try {
      await sparaSnitt(tx, { tagningId, version, snitt, av: aktor.kontoId });
    } catch (fel) {
      // Inget är skrivet, och transaktionen håller. Är det sparade samma snitt är frågan redan besvarad.
      if (!(fel instanceof SakertFel && fel.kod === 'inaktuell')) throw fel;
      const sparat = await lasSnitt(tx, { tagningId, version });
      if (sparat === null || kanoniskJson(sparat.snitt) !== kanoniskJson(snitt)) throw fel;
    }
    await lasOmAktor(tx, aktor);
    return svar(200, { version } satisfies Snittsvar);
  },
);

/** Snittet som frågan gäller, räknat ur versionen på skärmen. Webbläsaren skickar aldrig något annat än strecken eller följden. */
async function nyttSnitt(tx: Tx, tagningId: string, fraga: Snittfraga, rutor: number): Promise<Snitt> {
  if ('foljd' in fraga) {
    const snitt = forstaSnittet(fraga.foljd, rutor);
    // En hel fråga, men filmen är för kort för allt i följden.
    if (snitt === null) throw new SakertFel('ogiltig_data', 422);
    return snitt;
  }
  const sett = await lasSnitt(tx, { tagningId, version: fraga.sedd });
  if (sett === null) throw new KontoFel('inaktuell');
  const snitt = medStrecken(sett.snitt, fraga.strecken, rutor);
  if (snitt === null) throw new KontoFel('ogiltigt');
  return snitt;
}
