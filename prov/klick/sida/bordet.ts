// Scenen Bordet: det tomma bordet med vald filt och bakgrund, ritat av samma scen som spelaren får.
// Korten, Paketfilmen och Dealern startar härifrån, på samma bord.
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { type Niva, type Rityta, skapaUppspelare, type Uppspelarval } from '@scout/visning-scen3d';
import type { Bordsstart } from '../kontrakt.ts';
import { ADRESSER } from './mall.ts';
import { fonster, type Ritkontext } from './webbtyper.ts';

/** Är ytan smalare än så här ritas bordet som på en telefon. */
const SMAL_YTA = 600;

const NIVAER: readonly Niva[] = ['dator', 'telefon', 'enkel'];

function scenen(val: Readonly<Record<string, string>>): Uppspelarval['scen'] {
  const bord = BORDEN.find(({ id }) => id === val.filt) ?? BORDEN[0];
  const { form } = bord;
  return {
    sceneId: 'provsidan',
    version: 1,
    dealer: { slag: 'stillbild' },
    bord,
    mattversion: MATT.version,
    platsversion: PLATSVERSION,
    // Servern har redan prövat valet, så det som inte finns i listan är en egen färg.
    bakgrund: FASTA.find(({ id }) => id === val.bakgrund)?.visning ?? { slag: 'farg', farg: val.bakgrund ?? '' },
    sko: { id: 'sko', namn: 'Sko', slag: 'sko', form },
    slask: { id: 'slask', namn: 'Slask', slag: 'slask', form },
    stol: null,
    stillbild: null,
  };
}

export async function startaBordet(yta: unknown, val: Readonly<Record<string, string>>): Promise<Bordsstart> {
  const ritytan = yta as Rityta & { getContext(slag: 'webgl2'): Ritkontext };
  const uppspelare = skapaUppspelare({
    yta: ritytan,
    scen: scenen(val),
    filer: { bord: ADRESSER.bordsfil },
    // Bara scenen Dealern har valet Läge.
    niva: NIVAER.find((niva) => niva === val.lage) ?? (ritytan.clientWidth < SMAL_YTA ? 'telefon' : 'dator'),
    // Sidan visar varje fel som når fönstret.
    fel: (orsak) => fonster.reportError(new Error(orsak)),
  });
  try {
    await uppspelare.klar;
  } catch (fel) {
    uppspelare.stang();
    throw fel;
  }

  const { bytBord, bytBakgrund, lagg, film, docka, ritning, vidPlatser, minne, stang, visaPose, punkt: skarmpunkt } = uppspelare;
  return {
    bytBord,
    bytBakgrund,
    lagg,
    film,
    docka,
    ritning,
    vidPlatser,
    minne,
    stang,
    visaPose,
    skarmpunkt,
    rutor: 1,
    stall(ruta) {
      if (ruta !== 0) throw new RangeError(`Rutan ${ruta} finns inte. Bordet står still och har bara ruta 0.`);
      uppspelare.rita();
    },
    punkt(led) {
      throw new Error(`Bordet har inga leder, så ${led} finns inte.`);
    },
    /** Bilden ritas om först, eftersom webbläsaren tömmer ytan när den har visats. */
    farg(x, y) {
      uppspelare.rita();
      const gl = ritytan.getContext('webgl2');
      const inom = (andel: number, antal: number): number => Math.min(antal - 1, Math.max(0, Math.floor(andel * antal)));
      const punkt = new Uint8Array(4);
      const rad = gl.drawingBufferHeight - 1 - inom(y, gl.drawingBufferHeight);
      gl.readPixels(inom(x, gl.drawingBufferWidth), rad, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punkt);
      const [rod = 0, gron = 0, bla = 0] = punkt;
      return [rod, gron, bla];
    },
  };
}
