import type { Tx } from '@scout/grund-databas';
import { lasJobb } from '@scout/grund-jobb';
import type { Mottagen } from '@scout/innehall-dockor/format';
import { lasBildjobb, lasDockor, lasInlamnade } from '@scout/innehall-dockor/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { Lankknapp, Marke, Sektion, Sida, Tomt } from '@scout/visning-utseende';
import type { Metadata } from 'next';
import { Dockbild } from '../../../delar/dockbild.tsx';
import { jobbuppgift } from '../../../delar/jobblage.ts';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler } from '../../../filer.ts';
import { skyddadSida } from '../../../sida.ts';
import { studioadress } from '../../../steg.ts';
import { dockan as ord } from '../../../texter/docka.ts';
import { studio } from '../../../texter/studio.ts';
import { Dockan, type Dockval } from './dockan.tsx';
import { bildlaget } from './docksvaret.ts';

const text = studio.steg['2-docka'];

export const metadata: Metadata = { title: text.namn };

type Uppgifter = { dockor: readonly Mottagen[]; vald: (Dockval & { id: string }) | 'saknas' | null };

/** Bildernas jobb. De görs efter dockans, så de kan vara kvar när hon är klar. */
async function lasBilderna(tx: Tx, dealerId: string): Promise<Dockval['bilder']> {
  const alla = [];
  for (const { fil, jobb: id } of await lasBildjobb(tx, dealerId)) alla.push(...(await lasJobb(tx, { id })).map((jobb) => ({ fil, ...jobbuppgift(jobb) })));
  return bildlaget(alla);
}

/**
 * Frågan som lämnade in dockan, när adressen inte säger vilken fil det var. Utan den går en bild inte att skicka om. Helst den senaste
 * filen vars kontroll har svarat: då gör servern bara om bilden.
 */
async function lasFragan(tx: Tx, { id, namn }: Mottagen): Promise<Dockval['fraga']> {
  const alla = [];
  for (const { fil, jobb } of await lasInlamnade(tx, id)) alla.push(...(await lasJobb(tx, { id: jobb })).map((ett) => ({ fil, ...ett })));
  alla.sort((a, b) => a.skapad.getTime() - b.skapad.getTime());
  const vald = alla.findLast(({ lage, framsteg }) => lage === 'succeeded' && framsteg !== null) ?? alla.at(-1);
  return vald ? { id, namn, fil: vald.fil, person: vald.personId, bilder: [] } : null;
}

/** Dockan i adressen, och kontrollen av filen när adressen har den. Ett id som inte finns, eller inte hör ihop, är samma saknas. */
async function las(tx: Tx, sok: URLSearchParams): Promise<Uppgifter> {
  const dockor = await lasDockor(tx);
  const [dealer, fil] = [sok.get('dealer'), sok.get('fil')];
  if (dealer === null && fil === null) return { dockor, vald: null };
  const docka = dockor.find(({ id }) => id === dealer);
  if (!docka) return { dockor, vald: 'saknas' };
  const { id, namn, telefon } = docka;
  const bilder = await lasBilderna(tx, id);
  // Så ser länken i listan ut när dockan är klar. Hennes bilder kan vara kvar ändå.
  if (fil === null) return { dockor, vald: { id, namn, telefon, bilder, kontroll: null, fraga: bilder.kvar && (await lasFragan(tx, docka)) } };
  const jobb = (await lasJobb(tx, { typ: 'ta-emot-docka', mal: `dealer/${id}/fil/${fil}` })).at(-1);
  if (!jobb) return { dockor, vald: 'saknas' };
  // Bilderna skickades med den första frågan och har sina egna jobb.
  const fraga = { id, namn, fil, person: jobb.personId, bilder: [] };
  return { dockor, vald: { id, namn, telefon, bilder, kontroll: jobbuppgift(jobb), fraga } };
}

export default skyddadSida<Uppgifter>('/2-docka', ({ aktor, data: { dockor, vald } }) => (
  <Skal aktor={aktor} aktuellt={2}>
    <Sida rubrik={text.namn} ingress={text.ingress} className="gap-8 py-6 sm:py-10">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
        <div className="min-w-0">
          {vald === null || vald === 'saknas' ? (
            <figure>
              <div className="overflow-hidden rounded-xl border border-linje [&>svg]:block [&>svg]:h-auto [&>svg]:w-full">
                <Dockbild namn={studio.bilder.docka} />
              </div>
              <figcaption className="mt-2 text-sm text-svag">{studio.bildtext}</figcaption>
            </figure>
          ) : (
            <Dockan key={vald.id} docka={vald} bordet={{ bordsfil: lasFiler().bord, bord: BORDEN[0], sko: SKOR[0]!, slask: SLASKAR[0]! }} />
          )}
        </div>
        <Sektion rubrik={ord.lista} rad={vald === 'saknas' ? ord.okand : vald === null && dockor.length > 0 ? ord.valj : undefined}>
          {dockor.length === 0 ? (
            <Tomt rubrik={ord.tomt} atgard={<Lankknapp href={studioadress('/1-input')}>{ord.tillSteg1}</Lankknapp>}>
              {ord.tomtRad}
            </Tomt>
          ) : (
            <ul aria-label={ord.lista} className="flex flex-col gap-2">
              {dockor.map((docka) => (
                <li key={docka.id}>
                  <Lanken docka={docka} visas={vald !== null && vald !== 'saknas' && vald.id === docka.id} />
                </li>
              ))}
            </ul>
          )}
        </Sektion>
      </div>
      <p className="text-base text-svag">{text.byggs}</p>
      <Stegnav id="2-docka" />
    </Sida>
  </Skal>
), (tx, _aktor, sok) => las(tx, sok));

/** Hela rutan är länken. Bara id:n står i adressen: dockans, och filens så länge kontrollen inte har gett någon version. */
const Lanken = ({ docka: { id, namn, version, medPerson, fil }, visas }: { docka: Mottagen; visas: boolean }) => (
  <a
    href={studioadress(`/2-docka?${new URLSearchParams(fil === null ? { dealer: id } : { dealer: id, fil })}`)}
    aria-current={visas ? 'page' : undefined}
    className={
      'flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-linje bg-yta p-4 transition-colors duration-150 ' +
      'hover:border-faltkant hover:bg-upphojd aria-[current=page]:border-accent'
    }
  >
    <span className="min-w-0 wrap-anywhere">
      <span className="block text-md font-medium">{namn}</span>
      <span className="mt-0.5 block text-sm text-svag">
        {[version === null ? ord.ejKlar : ord.nummer(version), ...(medPerson ? [ord.person] : [])].join(' · ')}
      </span>
    </span>
    {visas ? <Marke ton="accent">{ord.visas}</Marke> : null}
  </a>
);
