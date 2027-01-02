import type { Tx } from '@scout/grund-databas';
import { lasJobb } from '@scout/grund-jobb';
import type { Jobb } from '@scout/grund-jobb/typer';
import type { Granskning, Mottagen } from '@scout/innehall-dockor/format';
import { lasBildjobb, lasDockor, lasGranskning, lasInlamnade, lasRorelselage } from '@scout/innehall-dockor/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { Lankknapp } from '@scout/visning-utseende';
import { PilHoger } from '@scout/visning-utseende/ikoner';
import type { Metadata } from 'next';
import { Arbetssida, Exempel, Storyta } from '../../../delar/arbetssida.tsx';
import { Dockbild } from '../../../delar/dockbild.tsx';
import { jobbuppgift } from '../../../delar/jobblage.ts';
import { RADPIL } from '../../../delar/rad.tsx';
import { Skal } from '../../../delar/skal.tsx';
import { Stegnav } from '../../../delar/stegnav.tsx';
import { lasFiler } from '../../../filer.ts';
import { lasListan } from '../../../gor-klara.ts';
import { skyddadSida } from '../../../sida.ts';
import { studioadress } from '../../../steg.ts';
import { dockan as ord } from '../../../texter/docka.ts';
import { studio } from '../../../texter/studio.ts';
import { Dockan, type Dockval } from './dockan.tsx';
import { bildlaget } from './docksvaret.ts';
import type { Granskad } from './granska.tsx';
import { Lagesmarke } from './lagesmarke.tsx';
import type { Rorelselaget } from './rorelselaget.ts';
import { Rorelserna } from './rorelserna.tsx';

const text = studio.steg['2-docka'];

export const metadata: Metadata = { title: text.namn };

type Uppgifter = { dockor: readonly Mottagen[]; vald: Dockval | 'saknas' | null };
/** rorelser är null utan en vald docka, och innan hon har en version. */
type Siddata = Uppgifter & { rorelser: Rorelselaget | null };

/** Bildernas jobb. De görs efter dockans, så de kan vara kvar när hon är klar. */
async function lasBilderna(tx: Tx, dealerId: string): Promise<Dockval['bilder']> {
  const alla = [];
  for (const { fil, jobb: id } of await lasBildjobb(tx, dealerId)) alla.push(...(await lasJobb(tx, { id })).map((jobb) => ({ fil, ...jobbuppgift(jobb) })));
  return bildlaget(alla);
}

type Inlamnad = Jobb & { fil: string };
/** Frågan som lämnade in filen. Bilderna skickades med den första gången och har sina egna jobb. */
const fragan = ({ id, namn }: Mottagen, { fil, personId }: Inlamnad): Dockval['fraga'] => ({ id, namn, fil, person: personId, bilder: [] });

/** Kontrollerna av filerna som är inlämnade till dockan, den äldsta först. */
async function lasKontrollerna(tx: Tx, dealerId: string): Promise<readonly Inlamnad[]> {
  const alla = [];
  for (const { fil, jobb } of await lasInlamnade(tx, dealerId)) alla.push(...(await lasJobb(tx, { id: jobb })).map((ett) => ({ fil, ...ett })));
  return alla.sort((a, b) => a.skapad.getTime() - b.skapad.getTime());
}

/** Säger kontrollen att ögonen eller munnen inte rör sig hos versionen? Då visas provet aldrig, inte ens när rörelserna är gjorda. */
const arStel = (kontroller: readonly Inlamnad[], version: number): boolean =>
  kontroller.findLast(({ lage, framsteg }) => lage === 'succeeded' && framsteg?.steg === 'klar' && framsteg.tal.version === version)?.framsteg?.tal.ogonMun === 1;

/** Till webbläsaren: kontona stannar här. */
const utanKonton = ({ version, lage, granskad, rorelser, bockar }: Granskning): Granskad => ({
  version, lage, nar: granskad?.nar.toISOString() ?? null, rorelser, bockar: bockar.map(({ del }) => del),
});

/** Dockan i adressen, och kontrollen av filen när adressen har den. Ett id som inte finns, eller inte hör ihop, är samma saknas. */
async function las(tx: Tx, sok: URLSearchParams): Promise<Uppgifter> {
  const dockor = await lasDockor(tx);
  const [dealer, fil] = [sok.get('dealer'), sok.get('fil')];
  if (dealer === null && fil === null) return { dockor, vald: null };
  const docka = dockor.find(({ id }) => id === dealer);
  if (!docka) return { dockor, vald: 'saknas' };
  const { id, namn, telefon } = docka;
  const granskning = await lasGranskning(tx, id);
  const bilder = await lasBilderna(tx, id);
  // Saknar hon sitt prov säger kontrollerna varför.
  const utanProv = granskning !== null && granskning.rorelser === null;
  const inlamnade = utanProv || (fil === null && bilder.kvar) ? await lasKontrollerna(tx, id) : [];
  const stel = utanProv && arStel(inlamnade, granskning.version);
  const gemensamt = { id, namn, telefon, granskning: granskning && utanKonton(granskning), stel, bilder };
  if (fil === null) {
    // Så ser länken i listan ut när dockan är klar.
    const senaste = inlamnade.at(-1);
    if (utanProv && senaste) return { dockor, vald: { ...gemensamt, kontroll: jobbuppgift(senaste), fraga: fragan(docka, senaste) } };
    // Utan frågan går en bild inte att skicka om. Helst den senaste filen vars kontroll har svarat: då gör servern bara om bilden.
    const svarat = inlamnade.findLast(({ lage, framsteg }) => lage === 'succeeded' && framsteg !== null) ?? senaste;
    return { dockor, vald: { ...gemensamt, kontroll: null, fraga: svarat ? fragan(docka, svarat) : null } };
  }
  const jobb = (await lasJobb(tx, { typ: 'ta-emot-docka', mal: `dealer/${id}/fil/${fil}` })).at(-1);
  if (!jobb) return { dockor, vald: 'saknas' };
  return { dockor, vald: { ...gemensamt, kontroll: jobbuppgift(jobb), fraga: fragan(docka, { fil, ...jobb }) } };
}

/** Rörelserna som den valda dockan har och saknar, och det senaste jobbet som gör dem. Utan listan finns inget mer att läsa. */
async function lasRorelserna(tx: Tx, { dockor, vald }: Uppgifter): Promise<Rorelselaget | null> {
  const docka = vald === null || vald === 'saknas' ? undefined : dockor.find(({ id }) => id === vald.id);
  if (!docka || docka.version === null) return null;
  const lista = await lasListan(tx);
  if (lista.length === 0) return { dealer: docka.id, klara: 0, alla: 0, kanGoras: false, jobb: null };
  const laget = await lasRorelselage(tx, { dealerId: docka.id, version: docka.version, lista });
  if (laget === null) return null;
  const jobb = laget.jobb && (await lasJobb(tx, { id: laget.jobb.id })).at(0);
  return { dealer: docka.id, klara: laget.klara.length, alla: lista.length, kanGoras: laget.kanGoras, jobb: jobb ? jobbuppgift(jobb) : null };
}

export default skyddadSida<Siddata>('/2-docka', ({ aktor, data: { dockor, vald, rorelser } }) => {
  const visas = vald === null || vald === 'saknas' ? null : vald;
  const listan = (
    <section className="min-w-0 border-t border-linje pt-6">
      <h2 className={visas ? 'text-xl' : 'text-2xl'}>{ord.lista}</h2>
      {vald === 'saknas' || (vald === null && dockor.length > 0) ? (
        <p className="mt-2 text-md text-pretty text-svag">{vald === 'saknas' ? ord.okand : ord.valj}</p>
      ) : null}
      {dockor.length === 0 ? (
        <div className="mt-4 flex flex-col items-start gap-4">
          <div>
            <p className="text-md font-medium">{ord.tomt}</p>
            <p className="mt-1 text-md text-pretty text-svag">{ord.tomtRad}</p>
          </div>
          <Lankknapp href={studioadress('/1-input')}>{ord.tillSteg1}</Lankknapp>
        </div>
      ) : (
        <ul aria-label={ord.lista} className="mt-3">
          {dockor.map((docka) => (
            <li key={docka.id}>
              <Lanken docka={docka} visas={visas?.id === docka.id} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <Skal aktor={aktor} aktuellt={2}>
      <Arbetssida steg={2} rubrik={text.namn} ingress={text.ingress}>
        {visas === null ? (
          <Storyta yta={<Exempel bildtext={studio.bildtext}><Dockbild namn={studio.bilder.docka} /></Exempel>}>{listan}</Storyta>
        ) : (
          <Dockan key={visas.id} docka={visas} bordet={{ bordsfil: lasFiler().bord, bord: BORDEN[0], sko: SKOR[0]!, slask: SLASKAR[0]! }}>
            {rorelser === null ? null : <Rorelserna key={`${rorelser.dealer} rorelser`} laget={rorelser} />}
            {listan}
          </Dockan>
        )}
        <p className="text-base text-svag">{text.byggs}</p>
        <Stegnav id="2-docka" />
      </Arbetssida>
    </Skal>
  );
}, async (tx, _aktor, sok) => {
  const uppgifter = await las(tx, sok);
  return { ...uppgifter, rorelser: await lasRorelserna(tx, uppgifter) };
});

/** Hela rutan är länken. Bara id:n står i adressen: dockans, och filens så länge kontrollen inte har gett någon version. */
const Lanken = ({ docka: { id, namn, version, lage, medPerson, fil }, visas }: { docka: Mottagen; visas: boolean }) => (
  <a
    href={studioadress(`/2-docka?${new URLSearchParams(fil === null ? { dealer: id } : { dealer: id, fil })}`)}
    aria-current={visas ? 'page' : undefined}
    className="group flex min-h-16 items-center justify-between gap-4 border-b border-linje py-3"
  >
    <span className="min-w-0 wrap-anywhere">
      <span className="block text-md font-medium transition-colors duration-200 group-hover:text-accent group-aria-[current=page]:text-accent">{namn}</span>
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-svag">
        {lage === null ? null : <Lagesmarke lage={lage} />}
        {[version === null ? ord.ejKlar : ord.nummer(version), ...(medPerson ? [ord.person] : [])].join(' · ')}
      </span>
    </span>
    {visas ? <span className="shrink-0 text-md text-accent">{ord.visas}</span> : <PilHoger aria-hidden className={RADPIL} />}
  </a>
);
