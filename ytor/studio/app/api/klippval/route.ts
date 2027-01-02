import type { Tx } from '@scout/grund-databas';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasBakade, lasDockor } from '@scout/innehall-dockor/lagring';
import { lasFilmuppgift } from '@scout/innehall-filmklipp/lagring';
import { lasEgna } from '@scout/innehall-rorelser/lagring';
import { aterstallKlippval, sparaDirektiv, sparaKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import type { Klippvalsbegaran, Klippvalssvar, Passarinte } from '../../../klippvalsrutter.ts';
import { ruttapp } from '../../../miljo.ts';
import { lasKlippvalsbegaran } from './indata.ts';

/**
 * En egen dockas egen rörelse går bara att välja som förval eller variant när den är färdig för dockans senaste version. Annars hade
 * ett klipp som görs, eller som inte gick att göra, kunnat låsas i en scen. Att välja bort går alltid. Listans rörelser och filmklipp
 * prövas inte här, och inte heller Scouts docka: hon får aldrig en beställd rörelse, och hennes filer ligger bredvid appen. Läses
 * efter sparningen, som har tagit dealerns lås.
 */
async function kravFardiga(tx: Tx, begaran: Klippvalsbegaran): Promise<void> {
  if (begaran.slag === 'direktiv') return;
  const valda = (begaran.slag === 'aterstall' ? begaran.rader : [begaran])
    .flatMap(({ klipp, val }) => (klipp.slag === 'rorelse' && (val === 'forval' || val === 'variant') ? [klipp] : []));
  if (valda.length === 0) return;
  const { dealerId } = begaran;
  const dockans = await lasDockansLista(tx);
  if (!dockans || dockans.dealerId === dealerId) return;
  const egna = await lasEgna(tx, { dealerId, ids: valda.map(({ id }) => id) });
  if (egna.length === 0) return;
  const version = (await lasDockor(tx)).find(({ id }) => id === dealerId)?.version ?? null;
  const fardiga = version === null ? [] : (await lasBakade(tx, { dealerId, version })).rader;
  const arFardig = (klipp: { id: string; version: number }): boolean => fardiga.some((rad) => rad.id === klipp.id && rad.version === klipp.version);
  if (valda.some((klipp) => egna.some(({ id }) => id === klipp.id) && !arFardig(klipp))) throw new KontoFel('inaktuell');
}

// Ägarens val, flytt, återställning eller direktiv hos en dealer. Ingen rad i journalen: valen är utkast tills de läggs ut.
export const PUT = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasKlippvalsbegaran },
  async ({ tx, aktor, indata, begaran }) => {
    // Lagringen låser personen och dealern. Kontots lås kommer efter dem, som i de andra rutterna.
    const utfall = indata.slag === 'direktiv' ? await sparaDirektiv(tx, indata)
      : indata.slag === 'aterstall' ? await aterstallKlippval(tx, indata, lasFilmuppgift)
      : await sparaKlippval(tx, indata, lasFilmuppgift);
    if (utfall.utfall !== 'passar_inte') await kravFardiga(tx, indata);
    await lasOmAktor(tx, aktor);
    // Ett svar från 400 och uppåt rullar tillbaka.
    if (utfall.utfall === 'passar_inte') return svar(422, { kod: utfall.utfall, besked: utfall.besked, begaran } satisfies Passarinte);
    return svar(200, utfall satisfies Klippvalssvar);
  },
);
