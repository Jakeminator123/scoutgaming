'use client';

import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { HANDPROFILER, type Handprofil } from '@scout/innehall-dockor/format';
import type { Uppspelare } from '@scout/visning-scen3d';
import { Fel, Knapp, Segment, Tomt, Vantar } from '@scout/visning-utseende';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Storyta } from '../../../delar/arbetssida.tsx';
import { Dockbeskedet } from '../../../delar/dockbeskedet.tsx';
import { Felmening } from '../../../delar/felmening.tsx';
import { arSlut, type Jobbuppgift } from '../../../delar/jobblage.ts';
import { Jobbrad } from '../../../delar/jobbrad.tsx';
import type { Dockfraga } from '../../../dockrutter.ts';
import { studioadress } from '../../../steg.ts';
import { dockan as ord, taEmotDocka } from '../../../texter/docka.ts';
import { dockbesked, handstorlekar, namnBort } from '../../../texter/dockbesked.ts';
import { granska } from '../../../texter/granska.ts';
import { type Dockfel, fragaOmDocka } from '../1-input/dockforsok.ts';
import { ettITaget } from '../1-input/personforsok.ts';
import { docksvaret } from './docksvaret.ts';
import { Granska, type Granskad } from './granska.tsx';
import { stillaStallning } from './stilla.ts';

/** Det som står på bordet medan hon visas. bordsfil är null när bordets 3D-fil inte finns här. */
export type Bordet = { bordsfil: string | null; bord: Bord; sko: Tillbehor; slask: Tillbehor };

export type Dockval = {
  id: string;
  namn: string;
  /** Den lätta filen ur dockans version, och null innan den finns. */
  telefon: string | null;
  /** Den senaste versionen: provet, bockarna och beslutet. null innan den finns. */
  granskning: Granskad | null;
  /** Ögonen eller munnen rör sig inte hos den versionen, så hon har inget prov och går aldrig att godkänna. */
  stel: boolean;
  /** Bilderna av personen som lämnades in med henne. kvar är en som inte är klar, med sin fil. */
  bilder: { olasliga: number; kvar: (Jobbuppgift & { fil: string }) | null };
  /** Kontrollen som länken gäller, eller den senaste när dockan är klar utan prov. null när länken bara säger vilken docka det är. */
  kontroll: Jobbuppgift | null;
  /** Samma fråga som lämnade in henne, till ett omförsök av kontrollen eller en bild. null när ingen inlämnad fil är känd. */
  fraga: Omit<Dockfraga, 'handprofil'> | null;
};

const STORLEKAR = HANDPROFILER.map((varde) => ({ varde, namn: handstorlekar[varde] }));

/** Varför en docka med en version saknar sitt prov. En brist i dockan går före en ny fil som kontrolleras: den gäller ändå. */
function utanProv({ stel, kontroll }: Dockval): string {
  if (stel) return dockbesked['ogon-mun'];
  return kontroll !== null && !arSlut(kontroll.lage) ? granska.provetSen : granska.provetSaknas;
}

/**
 * Dockan som är vald, stor: rörelseprovet, eller hon stilla bakom bordet innan det finns. Bredvid står beslutet, hur det gick med
 * kontrollen, och det som sidan lägger till: rörelserna och de andra dockorna.
 */
export function Dockan({ docka, bordet, children }: { docka: Dockval; bordet: Bordet; children: ReactNode }) {
  const { id, namn, telefon, granskning, stel, bilder, kontroll, fraga } = docka;
  const svar = kontroll?.lage === 'succeeded' ? docksvaret(kontroll.framsteg) : null;
  // Filen som laddades upp går att se direkt. En nekad visas inte.
  const fil = telefon ?? (kontroll === null || svar?.nekad ? null : (fraga?.fil ?? null));
  // Kontrollen av samma version har bara samma mening att säga. Den står då en gång, i granskningen.
  const sagt = stel && granskning?.lage === 'vantar' && kontroll?.framsteg?.tal.version === granskning.version;
  const namnet = <h2 className="mb-5 text-2xl wrap-anywhere">{namn}</h2>;
  // Provet ersätter den stilla bilden, så att sidan aldrig har två 3D-scener.
  const stilla = fil === null ? (
    <div className="grid min-h-80 place-items-center rounded-lg bg-dampad">
      {svar?.nekad ? <Tomt rubrik={ord.nekadFil} /> : <Tomt rubrik={ord.ingenFil}>{ord.ingenFilRad}</Tomt>}
    </div>
  ) : (
    <Stilla fil={fil} namn={namn} bordet={bordet} />
  );
  const under = (
    <>
      {kontroll === null && bilder.kvar === null ? null : <Jobben kontroll={kontroll} fraga={fraga} svar={svar} sagt={sagt} bild={bilder.kvar} />}
      {bilder.olasliga === 0 ? null : <p className="text-base text-svag">{ord.olasligaBilder(bilder.olasliga)}</p>}
      {children}
    </>
  );
  if (telefon !== null && granskning !== null) {
    return <Granska id={id} docka={telefon} granskning={granskning} utanProv={utanProv(docka)} bordet={bordet} over={namnet} stilla={stilla} under={under} />;
  }
  return (
    <Storyta yta={<>{namnet}{stilla}</>}>
      {kontroll === null || svar?.nekad ? null : <p className="text-md text-pretty text-svag">{granska.provetSen}</p>}
      {under}
    </Storyta>
  );
}

/** sagt: det som kontrollen säger om dockan står redan i granskningen. */
type Jobbval = Pick<Dockval, 'kontroll' | 'fraga'> & { svar: ReturnType<typeof docksvaret>; sagt: boolean; bild: Dockval['bilder']['kvar'] };

/** Kontrollen, och bilden som inte är klar. Bilderna görs efter dockan, så en bild står här också när länken inte har någon kontroll. */
function Jobben({ kontroll, fraga, svar, sagt, bild }: Jobbval) {
  const router = useRouter();
  const [fel, setFel] = useState<Dockfel | null>(null);
  const [skickar, setSkickar] = useState(false);
  const [skicka] = useState(() => ettITaget(fragaOmDocka));

  /** Samma fråga igen, med eller utan storlek och bild. Servern svarar med samma jobb eller ett nytt, och sidan läser det. */
  const fragaIgen = async (handprofil: Handprofil | null, bilder: readonly string[] = []) => {
    if (fraga === null) return;
    setFel(null);
    setSkickar(true);
    const utfall = await skicka({ ...fraga, bilder, handprofil });
    if (utfall.lage === 'pagar') return;
    setSkickar(false);
    if (utfall.lage === 'fel') return setFel(utfall.fel);
    router.refresh();
  };

  return (
    <div
      data-kontroll={kontroll === null ? undefined : arSlut(kontroll.lage) ? 'slut' : 'pagar'}
      className="flex min-w-0 flex-col gap-4 border-t border-linje pt-6"
    >
      {kontroll === null ? null : (
        <Jobbrad jobb={kontroll} rubrik={ord.kontrollen} rader={() => [ord.kontrolleras]} igen={() => void fragaIgen(null)} onKlar={() => router.refresh()} />
      )}
      {kontroll?.lage === 'succeeded' && svar === null ? (
        // Jobbet är klart, men svaret kom aldrig fram. Utan det går det inte att säga om dockan duger.
        <div className="flex min-w-0 flex-col items-start gap-3">
          <Felmening>{ord.ingetSvar}</Felmening>
          <Knapp laddar={skickar} onClick={() => void fragaIgen(null)}>{ord.igen}</Knapp>
        </div>
      ) : null}
      {svar === null || (sagt && !svar.namnBort) ? null : (
        <div className="flex min-w-0 flex-col gap-3">
          {sagt ? null : <Dockbeskedet nekad={svar.nekad} gron={ord.klar} meningar={svar.meningar} />}
          {svar.namnBort ? <p className="text-base text-svag">{namnBort}</p> : null}
        </div>
      )}
      {svar === null || svar.narmast === null ? null : (
        // Ett nytt svar är ett nytt val, med sin egen närmaste storlek.
        <Storleken key={kontroll?.id} narmast={svar.narmast} skickar={skickar} onValj={(storlek) => void fragaIgen(storlek)} />
      )}
      {bild === null ? null : (
        <Jobbrad
          jobb={bild}
          rubrik={ord.bilderna}
          rader={() => []}
          igen={fraga === null ? undefined : () => void fragaIgen(null, [bild.fil])}
          onKlar={() => router.refresh()}
        />
      )}
      {fel === null ? null : <Felmening>{taEmotDocka.fel[fel]}</Felmening>}
    </div>
  );
}

function Storleken({ narmast, skickar, onValj }: { narmast: Handprofil; skickar: boolean; onValj(storlek: Handprofil): void }) {
  const [valt, setValt] = useState(narmast);
  return (
    <div className="flex min-w-0 flex-col items-start gap-3">
      <div className="w-full min-w-0">
        <Segment etikett={ord.storlek} val={STORLEKAR} valt={valt} onByt={setValt} />
        <p className="mt-2 text-sm text-svag">{ord.storlekRad}</p>
      </div>
      <Knapp slag="primar" laddar={skickar} onClick={() => onValj(valt)}>
        {ord.spara}
      </Knapp>
    </div>
  );
}

type Lage = { slag: 'laddar' } | { slag: 'klar' } | { slag: 'fel'; mening: string };
type Scenens = { fil: string; namn: string; bordet: Omit<Bordet, 'bordsfil'> & { bordsfil: string } };

/** Scenens egna fel går att visa som de är. */
const meningen = (fel: unknown): string => (fel instanceof Error && fel.message ? fel.message : ord.ingenVisning);

/** Ritytan, bordet och dockan. En annan fil eller ett nytt försök är en ny komponent, med en ny yta. */
function Ritad({ fil, namn, bordet, igen }: Scenens & { igen: () => void }) {
  const duk = useRef<HTMLCanvasElement>(null);
  const [lage, setLage] = useState<Lage>({ slag: 'laddar' });
  const [bordets] = useState(bordet);

  useEffect(() => {
    let kvar = true;
    let egen: Uppspelare | null = null;
    const slut = (mening: string): void => {
      if (kvar) setLage({ slag: 'fel', mening });
    };
    const starta = async (): Promise<void> => {
      // 3D-koden är stor och hämtas först här. Webbläsarens eget fel är på engelska och visas inte.
      const dorr = await import('@scout/visning-scen3d').catch(() => null);
      if (!kvar || !duk.current) return;
      if (!dorr) return slut(ord.ingenVisning);
      try {
        const { bordsfil, bord, sko, slask } = bordets;
        egen = dorr.skapaUppspelare({
          yta: duk.current,
          scen: {
            sceneId: 'studion', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
            bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
          },
          filer: { bord: bordsfil },
          niva: 'enkel',
          fel: slut,
        });
        await egen.klar;
        const docka = await egen.docka({ fil: studioadress(`/api/fil/${fil}`), vila: null });
        const stallning = stillaStallning(docka.punkt);
        if (stallning === null) return slut(ord.ingenVisning);
        egen.visaPose({ stallning });
        if (kvar) setLage((nu) => (nu.slag === 'fel' ? nu : { slag: 'klar' }));
      } catch (fel) {
        slut(meningen(fel));
      }
    };
    void starta();
    return () => {
      kvar = false;
      egen?.stang();
    };
  }, [bordets, fil]);

  return (
    <figure aria-label={ord.bilden(namn)} className="relative h-[45svh] w-full overflow-hidden rounded-lg bg-yta lg:aspect-video lg:h-auto">
      <canvas ref={duk} data-docka={lage.slag} className="absolute inset-0 block size-full" />
      {lage.slag === 'klar' ? null : (
        <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-yta">
          {lage.slag === 'laddar' ? <Vantar namn={ord.hamtar} /> : <Fel rubrik={lage.mening} atgard={<Knapp onClick={igen}>{ord.igen}</Knapp>} />}
        </div>
      )}
    </figure>
  );
}

function Stilla({ bordet: { bordsfil, ...resten }, ...val }: { fil: string; namn: string; bordet: Bordet }) {
  const [forsok, setForsok] = useState(0);
  if (bordsfil === null) {
    return (
      <div className="grid min-h-80 place-items-center rounded-lg bg-dampad">
        <Tomt rubrik={ord.ingetBord}>{ord.ingetBordRad}</Tomt>
      </div>
    );
  }
  return <Ritad key={`${val.fil} ${forsok}`} {...val} bordet={{ ...resten, bordsfil }} igen={() => setForsok(forsok + 1)} />;
}
