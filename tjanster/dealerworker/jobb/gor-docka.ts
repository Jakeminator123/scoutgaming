// Gör dockmappen som startinnehållet lägger in: den lätta dockan, en bakad fil för varje av dockans första rader och docka.json.
//
//   node tjanster/dealerworker/jobb/gor-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <dockmapp> --namnlista <fil utanför Git>
//
// Körs för hand på den egna datorn. Den godkänner inget och rör ingen databas. Orden, slutkoderna och det som nekas är desamma
// som i innehall/dockor/prova-docka.ts. En rörelse nämns med handling, mål och ankare, aldrig med något ur paketet.
import { delUr, franSkon, type Kalla, lasOrd, medNyckel, Nekat, type Prov, provaDocka, type Svar } from '@scout/innehall-dockor/prova-docka';
import type { Ankare, Rorelse } from '@scout/innehall-rorelser/format';
import type { Lista } from '@scout/innehall-rorelser/paket/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasSpar, type Paketspar } from '@scout/innehall-rorelser/paket/spar';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';

function radnamn({ handling, mal: { plats, hand, kort, riktning }, fran, till }: Schemarad): string {
  const mal = [plats && `plats ${plats}`, hand && `hand ${hand}`, kort && `kort ${kort}`, riktning].filter(Boolean);
  return `${[handling, ...mal].join(', ')}, från ${fran.namn} till ${till.namn}`;
}

/** Startinnehållet parar varje bakad fil med sin rad på just det här. Hellre ett nej nu än efter bakningen. */
function arRadens({ handling, plats, hand, kort, riktning, fran, till, spar }: Rorelse, rad: Schemarad): boolean {
  const samma = (a: Ankare, b: Ankare): boolean => a.namn === b.namn && a.version === b.version;
  const { mal } = rad;
  return handling === rad.handling && plats === (mal.plats ?? null) && hand === (mal.hand ?? null) && kort === (mal.kort ?? null)
    && riktning === (mal.riktning ?? null) && samma(fran, rad.fran) && samma(till, rad.till) && spar.frames.length === rad.rutor;
}

/** En rörelse per rad, i radernas ordning. Ett kort är hela given från skon till skon, och allt annat är en enda film. */
export function provenUr(rader: readonly Schemarad[], lista: Lista, paket: Paketspar): Prov[] {
  const filmer = new Map(lista.rader.map((film) => [film.avtryck, film]));
  const provet = (rad: Schemarad, vad: string): Prov => {
    // En film som är kapad i en skarv står två gånger i kedjan.
    const kedjan = [...new Set(rad.kedja.map(({ avtryck }) => avtryck))];
    const film = kedjan.map((avtryck) => filmer.get(avtryck)).find((en) => en?.handling === rad.handling);
    if (!film) throw new Nekat('filmen finns inte i listan.');
    const prov = rad.handling === 'ge-kort'
      ? { vad, avtryck: film.avtryck, rorelse: franSkon(paket.helGiv(kedjan, { id: 'giv', version: 1, namn: vad })) }
      : delUr(lista, paket.klipp(film.avtryck), film, vad);
    if (!arRadens(prov.rorelse, rad)) throw new Nekat('rörelsen är inte den som raden beskriver.');
    return prov;
  };
  return rader.map((rad) => {
    const vad = radnamn(rad);
    let prov: Prov;
    try {
      prov = provet(rad, vad);
    } catch (fel) {
      // Felen ur paketet och ur given säger inte vilken rad det är.
      if (fel instanceof Error) fel.message = `${vad}: ${fel.message}`;
      throw fel;
    }
    return medNyckel(prov);
  });
}

export const FORSTA: Kalla = {
  basdocka: KVITTO.basdocka,
  lasProv: async (paket) => provenUr(FORSTA_RADERNA, LISTA, await lasSpar(paket, LISTA, KVITTO)),
};

if (import.meta.main) {
  const val = lasOrd(process.argv.slice(2));
  const { rader, kod }: Svar = val
    ? await provaDocka(val, FORSTA)
    : { rader: ['Skriv: node tjanster/dealerworker/jobb/gor-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <dockmapp> --namnlista <fil utanför Git>'], kod: 2 };
  (kod === 2 ? console.error : console.log)(rader.join('\n'));
  process.exitCode = kod;
}
