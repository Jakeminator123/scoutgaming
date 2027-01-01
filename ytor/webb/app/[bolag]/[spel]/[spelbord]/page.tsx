import { slaUppAdress } from '@scout/grund-publicering';
import { Lankknapp, Sidfot } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound, permanentRedirect } from 'next/navigation';
import { Beskedsida } from '../../../../delar/beskedsida.tsx';
import { pool, saknade } from '../../../../miljo.ts';
import { skyddadSida } from '../../../../sida.ts';
import { lobbyadress } from '../../../../sidor.ts';
import { bordet } from '../../../../texter/spelare/bordet.ts';
import { valjSprak } from '../../../../texter/sprak.ts';
import { Bordet } from './bordet.tsx';
import { lasBordsscen } from './bordsscen.ts';
import { type Bordsstart, bordsvag, lasBordsstart, provaAdressen } from './bordsstart.ts';
import { lasBordsval } from './bordsval.ts';

export async function generateMetadata(): Promise<Metadata> {
  return { title: bordet[valjSprak(await headers())].titel };
}

/** Före kontot: ett okänt bord ger 404 och ett gammalt namn 308, också för den som är utloggad. */
async function provaBordet(): Promise<void> {
  if (saknade().length > 0) notFound();
  const svar = await provaAdressen(bordsvag(await headers()), async (vag) => slaUppAdress(await pool(), vag));
  if (svar === 'finns_inte') notFound();
  if (svar !== 'finns') permanentRedirect(svar.flyttad);
}

// Webbläsaren skickar aldrig bolag, spel eller version: allt läses ur adressen på servern. Bordets språk är spelets, beskedens är besökarens.
export default skyddadSida<'/[bolag]/[spel]/[spelbord]', Bordsstart>(
  '/[bolag]/[spel]/[spelbord]',
  async ({ delar, sprak, data }) => {
    if (data.lage === 'finns_inte') notFound();
    const lobby = lobbyadress(delar.bolag ?? '');
    if (data.lage === 'nekad') {
      const ord = bordet[sprak];
      return (
        <Beskedsida sprak={sprak} rubrik={ord[data.skal].rubrik} ingress={ord[data.skal].ingress} langtOrd>
          <Lankknapp href={lobby} slag="primar" storlek="stor" rund>
            {ord.lobby}
          </Lankknapp>
        </Beskedsida>
      );
    }
    // Efter sidans egen läsning, så att en scen som inte går att läsa aldrig fäller bordet.
    const scen = await lasBordsscen(data.scen);
    const utseende = await lasBordsval(data.scen.bolagId, scen);
    const loggaIn = `/logga-in?${new URLSearchParams({ till: bordsvag(await headers()) })}`;
    return (
      <div lang={data.sprak} className="flex flex-1 flex-col">
        {/* På dator är bordet högst så brett att det också ryms på höjden. Luften runt bordet ger klienten själv. */}
        <main className="mx-auto flex w-full flex-1 flex-col min-[861px]:max-w-[max(54rem,calc((100svh-13rem)*2))]">
          <h1 className="sr-only">{bordet[data.sprak].titel}</h1>
          <Bordet
            spel={data.spel}
            bordId={data.bordId}
            spelareId={data.spelareId}
            sprak={data.sprak}
            scen={scen}
            utseende={utseende}
            vagar={{ loggaIn, lobby, historik: '/historik' }}
          />
        </main>
        <Sidfot bred>{bordet[data.sprak].upplysning}</Sidfot>
      </div>
    );
  },
  async (tx, aktor) => lasBordsstart(tx, aktor, bordsvag(await headers())),
  provaBordet,
);
