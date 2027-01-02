import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { perBegaran } from '../../delar/per-begaran.ts';
import { lasVem } from '../../delar/spelare.ts';
import { oppenSida } from '../../sida.ts';
import { lobby } from '../../texter/spelare/lobby.ts';
import { saknad } from '../../texter/spelare/saknad.ts';
import { DittVal } from '../lobby/ditt-val.tsx';
import { lasEgenlobby } from '../lobby/katalog.ts';
import { Lobbybesked, Lobbyskal } from '../lobby/lobbyskal.tsx';
import { egenvag } from '../lobby/lobbyval.ts';
import { bordsmotiv } from '../lobby/motiv.ts';
import { Spelbordslista } from '../lobby/spelbordslista.tsx';

/** Flikens namn och sidan delar en läsning. */
const las = perBegaran((_, slug: string, bord: string | null) => lasEgenlobby(slug, new URLSearchParams(bord === null ? [] : [['bord', bord]])));

type Sidval = { params: Promise<{ bolag: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** Fliken har bolagets namn. */
export async function generateMetadata({ params, searchParams }: Sidval): Promise<Metadata> {
  const [{ bolag }, { bord }, { sprak }] = await Promise.all([params, searchParams, lasVem()]);
  const svar = await las(bolag, typeof bord === 'string' ? bord : null);
  if (svar.lage === 'klar') return { title: svar.val.bolag.namn };
  return { title: svar.lage === 'saknas' ? saknad[sprak].rubrik : lobby[sprak][svar.lage].rubrik };
}

// Bolagets egen lobby. Bolaget tas ur adressen, och inget annat bolag läses eller nämns.
export default oppenSida('/[bolag]', async ({ delar: { bolag: slug = '' }, sok }) => {
  const bord = sok.get('bord');
  const [svar, { spelare, sprak }] = await Promise.all([las(slug, bord), lasVem()]);
  if (svar.lage === 'saknas') notFound();
  if (svar.lage !== 'klar') {
    // Bolaget gick inte att läsa. Ledet ur adressen håller spelaren kvar hos sitt bolag, också efter Logga ut.
    return <Lobbybesked slag={svar.lage} sprak={sprak} spelare={spelare} tillbaka={egenvag(slug, bord ?? undefined)} egen={slug} />;
  }

  const ord = lobby[sprak];
  const { val, trasig } = svar;
  const { bolag, spelen, spel } = val;
  if (spelen.length === 0) return <Lobbybesked slag="tomt" sprak={sprak} spelare={spelare} tillbaka={egenvag(slug)} bolag={bolag} />;
  return (
    <Lobbyskal
      rubrik={ord.bolagetsBord(bolag.namn)}
      ingress={ord.valjBord.ingress}
      sprak={sprak}
      spelare={spelare}
      tillbaka={egenvag(slug, spel?.adress)}
      bolag={bolag}
      trasig={trasig}
      vy={spel ? 'sitt' : 'plats'}
      rader={bordsmotiv(spelen)}
      valt={spel?.adress}
      under={spel ? <DittVal val={val} sprak={sprak} borjaOm={spelen.length > 1 ? egenvag(slug) : undefined} /> : undefined}
    >
      <Spelbordslista namn={ord.steg.bord} spelen={spelen} valt={spel} sprak={sprak} vag={(adress) => egenvag(slug, adress)} />
    </Lobbyskal>
  );
});
