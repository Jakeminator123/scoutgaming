// Mäter det gröna i paketets filmer: node prov/klick/mat-gront.ts --paket <mapp med uppackat paket> [--port <nr>]
// En film ur varje mapp och kategori, i en riktig Chrome. Utfallet skrivs per mapp och kategori, aldrig per film.
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { TOLERANS } from '@scout/visning-scen3d';
import type { Filmsida } from './kontrakt.ts';
import { lasFlaggor, startaProvsida } from './provsida.ts';
import { oppnaSida } from './webblasare.ts';

const procent = (andel: number): string => `${(andel * 100).toFixed(1).replace('.', ',')} %`;

async function mat(paket: string, port: number | undefined): Promise<void> {
  const grupper = new Map<string, string>();
  for (const { mapp, kategori, avtryck } of LISTA.rader) {
    const grupp = `${mapp} ${kategori}`;
    if (!grupper.has(grupp)) grupper.set(grupp, avtryck.slice(0, 12));
  }

  const server = await startaProvsida({ paket, port });
  try {
    const { sida, stang } = await oppnaSida(`${server.adress}/?scen=paketfilmen`);
    try {
      let forsta: number | undefined;
      let utanfor = 0;
      for (const [grupp, tecken] of [...grupper].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const matt = await sida.evaluate(async (film) => {
          const scen = await (globalThis as unknown as { provsida: { klar: Promise<Filmsida> } }).provsida.klar;
          return scen.gront(film);
        }, tecken);
        if (!matt) {
          utanfor++;
          console.log(`${grupp}: inget grönt`);
          continue;
        }
        forsta ??= matt.niva;
        // Det längsta avståndet till en grön punkt, om nyckeln hade varit inställd efter den första filmen.
        const avvikelse = matt.niva / forsta - 1;
        const langst = Math.abs(avvikelse) + (matt.spridning * matt.niva) / forsta;
        if (langst > TOLERANS) utanfor++;
        console.log(
          `${grupp}: nivå ${procent(matt.niva)}, avvikelse ${procent(avvikelse)}, spridning ${procent(matt.spridning)}, ${langst > TOLERANS ? 'utanför' : 'inom'} toleransen`,
        );
      }
      console.log(utanfor ? `${utanfor} av ${grupper.size} är utanför toleransen ${procent(TOLERANS)}.` : `Alla ${grupper.size} ryms i toleransen ${procent(TOLERANS)}.`);
      if (utanfor) process.exitCode = 1;
    } finally {
      await stang();
    }
  } finally {
    await server.stang();
  }
}

try {
  const { paket, port } = lasFlaggor(process.argv.slice(2));
  if (paket === undefined) throw new Error('Skriv: node prov/klick/mat-gront.ts --paket <mapp med uppackat paket>');
  await mat(paket, port);
} catch (fel) {
  console.error(fel instanceof Error ? fel.message : fel);
  process.exitCode = 1;
}
