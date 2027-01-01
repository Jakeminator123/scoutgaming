import type { Tx } from '@scout/grund-databas';
import { KontoFel, lasOmAktor, skyddad, svar } from '@scout/grund-konton';
import { lasFilmuppgift } from '@scout/innehall-filmklipp/lagring';
import type { Andrad, Valrad } from '@scout/innehall-rorelsescheman/format';
import { sparaDirektiv, sparaKlippval } from '@scout/innehall-rorelsescheman/lagring';
import type { Klippvalssvar, Passarinte } from '../../../klippvalsrutter.ts';
import { ruttapp } from '../../../miljo.ts';
import { lasKlippvalsbegaran } from './indata.ts';

// Ägarens val, flytt eller direktiv hos en dealer. Ingen rad i journalen: valen är utkast tills de läggs ut.
export const PUT = skyddad(
  ruttapp(),
  { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.skriva', indata: lasKlippvalsbegaran },
  async ({ tx, aktor, indata, begaran }) => {
    // Lagringen låser personen och dealern. Kontots lås kommer efter dem, som i de andra rutterna.
    const utfall = indata.slag === 'direktiv' ? await sparaDirektiv(tx, indata) : await sparaKlippval(tx, indata, lasFilmuppgift);
    await lasOmAktor(tx, aktor);
    // Felet rullar tillbaka valet. Låset på dealern gör att ingen hinner emellan.
    if (indata.slag === 'val' && indata.baraLedigt && 'andrade' in utfall && (await togPlatsen(tx, indata.dealerId, utfall.andrade))) throw new KontoFel('inaktuell');
    // Ett svar från 400 och uppåt rullar tillbaka.
    if (utfall.utfall === 'passar_inte') return svar(422, { kod: utfall.utfall, besked: utfall.besked, begaran } satisfies Passarinte);
    return svar(200, utfall satisfies Klippvalssvar);
  },
);

/** Tog valet platsen från ett förval som spelas? Det gamla förvalet är den andra raden. Ett underkänt klipp spelas aldrig. */
async function togPlatsen(tx: Tx, dealerId: string, [, gammalt]: readonly Andrad<Valrad>[]): Promise<boolean> {
  if (!gammalt || gammalt.efter.vilande || gammalt.efter.lage !== 'kvar') return false;
  const { klipp } = gammalt.efter;
  return klipp.slag === 'rorelse' || (await lasFilmuppgift(tx, { id: klipp.id, dealerId }))?.underkant !== true;
}
