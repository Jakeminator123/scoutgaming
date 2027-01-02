// Gör dockmappen som startinnehållet lägger in: den lätta dockan, en bakad fil för varje av dockans första rader och docka.json.
//
//   node tjanster/dealerworker/jobb/gor-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <dockmapp> --namnlista <fil utanför Git>
//
// Körs för hand på den egna datorn. Den godkänner inget och rör ingen databas. Orden, slutkoderna och det som nekas är desamma
// som i innehall/dockor/prova-docka.ts. En rörelse nämns med handling, mål och ankare, aldrig med något ur paketet.
import { type Kalla, lasOrd, medNyckel, type Prov, provaDocka, type Svar } from '@scout/innehall-dockor/prova-docka';
import type { Lista } from '@scout/innehall-rorelser/paket/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasSpar, type Paketspar } from '@scout/innehall-rorelser/paket/spar';
import { rorelsenUr } from '@scout/innehall-rorelser/rakna-fram';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';

function radnamn({ handling, mal: { plats, hand, franHand, kort, riktning }, fran, till }: Schemarad): string {
  const mal = [plats && `plats ${plats}`, hand && `hand ${hand}`, franHand && `från hand ${franHand}`, kort && `kort ${kort}`, riktning].filter(Boolean);
  return `${[handling, ...mal].join(', ')}, från ${fran.namn} till ${till.namn}`;
}

/** En rörelse per rad, i radernas ordning. Regeln för hur en rad blir en rörelse står i innehall/rorelser/rakna-fram.ts. */
export function provenUr(rader: readonly Schemarad[], lista: Lista, paket: Paketspar): Prov[] {
  return rader.map((rad) => {
    const vad = radnamn(rad);
    let prov: Prov;
    try {
      prov = { vad, ...rorelsenUr(rad, lista, paket, vad) };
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
