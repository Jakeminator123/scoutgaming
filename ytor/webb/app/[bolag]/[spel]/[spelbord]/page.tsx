import { slaUppAdress } from '@scout/grund-publicering';
import { Lankknapp } from '@scout/visning-utseende';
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
import { type Bordsstart, bordsvag, lasBordsstart, provaAdressen } from './bordsstart.ts';
import { lasScenpaket, plattPaket } from './scenpaket.ts';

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
        <Beskedsida sprak={sprak} rubrik={ord[data.skal].rubrik} ingress={ord[data.skal].ingress}>
          <Lankknapp href={lobby} slag="primar" storlek="stor">
            {ord.lobby}
          </Lankknapp>
        </Beskedsida>
      );
    }
    // Efter sidans egen läsning, så att en scen som inte går att läsa aldrig fäller bordet.
    const paket = (await lasScenpaket(data.scen, { utanLista: true })) ?? plattPaket(data.scen);
    const loggaIn = `/logga-in?${new URLSearchParams({ till: bordsvag(await headers()) })}`;
    return (
      <div lang={data.sprak} className="flex flex-1 flex-col">
        {/* Bordet fyller skärmen, och klienten räknar med att raden under den bara är en låg rad. */}
        <main className="flex w-full flex-1 flex-col">
          <h1 className="sr-only">{bordet[data.sprak].titel}</h1>
          <Bordet
            spel={data.spel}
            bordId={data.bordId}
            spelareId={data.spelareId}
            sprak={data.sprak}
            paket={paket}
            vagar={{ loggaIn, lobby, historik: '/historik' }}
          />
        </main>
        <footer className="px-4 py-1.5 text-center text-2xs text-svag">{bordet[data.sprak].upplysning}</footer>
      </div>
    );
  },
  async (tx, aktor) => lasBordsstart(tx, aktor, bordsvag(await headers())),
  provaBordet,
);
