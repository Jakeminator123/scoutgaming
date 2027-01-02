import type { Metadata } from 'next';
import { perBegaran } from '../../delar/per-begaran.ts';
import { lasVem } from '../../delar/spelare.ts';
import { oppenSida } from '../../sida.ts';
import { lobby } from '../../texter/spelare/lobby.ts';
import { Bolagslista } from './bolagslista.tsx';
import { DittVal } from './ditt-val.tsx';
import { lasScoutlobby } from './katalog.ts';
import { Lobbybesked, Lobbyskal } from './lobbyskal.tsx';
import { lobbyvag } from './lobbyval.ts';
import { bolagsmotiv, bordsmotiv } from './motiv.ts';
import { Spelbordslista } from './spelbordslista.tsx';
import { Steg } from './steg.tsx';

type Fraga = string | string[] | undefined;

/** En dubbel sökfråga räknas som inget val, precis som i sida.ts. */
const ett = (varde: Fraga): string | null => (typeof varde === 'string' ? varde : null);

/** Flikens namn och sidan delar en läsning. */
const las = perBegaran((_, bolag: string | null, bord: string | null) =>
  lasScoutlobby(new URLSearchParams(Object.entries({ bolag, bord }).flatMap(([namn, varde]) => (varde === null ? [] : [[namn, varde]])))));

/** Fliken säger samma sak som rubriken. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<Record<string, Fraga>> }): Promise<Metadata> {
  const [{ bolag, bord }, { sprak }] = await Promise.all([searchParams, lasVem()]);
  const ord = lobby[sprak];
  const svar = await las(ett(bolag), ett(bord));
  if (svar.lage !== 'klar') return { title: ord[svar.lage].rubrik };
  if (svar.bolagen.length === 0 || svar.val?.spelen.length === 0) return { title: ord.tomt.rubrik };
  return { title: (svar.val ? ord.valjBord : ord.valjBolag).rubrik.join(' ') };
}

// Scouts lobby i två steg: spelbolag, sedan spelbord. Valet ligger i adressen, så varje val är en vanlig länk.
export default oppenSida('/lobby', async ({ sok }) => {
  const begart = { bolag: sok.get('bolag'), bord: sok.get('bord') };
  const [svar, { spelare, sprak }] = await Promise.all([las(begart.bolag, begart.bord), lasVem()]);
  const ord = lobby[sprak];
  if (svar.lage !== 'klar') {
    const tillbaka = lobbyvag({ bolag: begart.bolag ?? undefined, bord: begart.bord ?? undefined });
    return <Lobbybesked slag={svar.lage} sprak={sprak} spelare={spelare} tillbaka={tillbaka} />;
  }

  const { bolagen, val, trasig } = svar;
  if (bolagen.length === 0) return <Lobbybesked slag="tomt" sprak={sprak} spelare={spelare} tillbaka={lobbyvag()} />;
  if (val === null) {
    return (
      <Lobbyskal
        {...ord.valjBolag}
        sprak={sprak}
        spelare={spelare}
        tillbaka={lobbyvag()}
        trasig={trasig}
        steg={<Steg sprak={sprak} />}
        vy="sida"
        rader={bolagsmotiv(bolagen)}
      >
        <Bolagslista namn={ord.steg.bolag} bolagen={bolagen} />
      </Lobbyskal>
    );
  }

  const { bolag, spelen, spel } = val;
  const vag = (bord?: string): string => lobbyvag({ bolag: bolag.slug, bord });
  // Ett enda bolag är förvalt. Då finns inget att byta till.
  const byt = bolagen.length > 1 ? lobbyvag() : undefined;
  if (spelen.length === 0) return <Lobbybesked slag="tomt" sprak={sprak} spelare={spelare} tillbaka={vag()} byt={byt} />;
  return (
    <Lobbyskal
      {...ord.valjBord}
      sprak={sprak}
      spelare={spelare}
      tillbaka={vag(spel?.adress)}
      trasig={trasig}
      steg={<Steg sprak={sprak} valt={bolag.namn} byt={byt} />}
      vy={spel ? 'sitt' : 'plats'}
      rader={bordsmotiv(spelen)}
      valt={spel?.adress}
      under={spel ? <DittVal val={val} sprak={sprak} medBolag borjaOm={byt ?? (spelen.length > 1 ? lobbyvag() : undefined)} /> : undefined}
    >
      <Spelbordslista namn={ord.steg.bord} spelen={spelen} valt={spel} sprak={sprak} vag={vag} />
    </Lobbyskal>
  );
});
