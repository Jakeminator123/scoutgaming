// Raderingen av en person, utan React: vad rutan säger, frågorna till servern och vad förloppet väntar på.
//
// Namnet som någon skriver går till servern och ingen annanstans: inte i ett fel, en adress eller en logg.
import type { Framsteg } from '@scout/grund-jobb/typer';
import { PERSONLAGEN, type Personlage } from '@scout/innehall-personer/format';
import { renatNamn } from '@scout/innehall-personer/kontroll';
import type { Jobbuppgift } from '../../../delar/jobblage.ts';
import { arObjekt, hamta as hamtaSvar, posta, type Postsvar } from '../../../delar/posta.ts';
import type { Foljdsvar, Raderingsfraga } from '../../../personrutter.ts';
import { personer } from '../../../texter/personer.ts';
import { ettITaget } from './personforsok.ts';
import { beteckning } from './personlage.ts';

const ord = personer.radera;

/** Så öppnades rutan. Följden är densamma: att ta tillbaka samtycket är en radering. */
export type Raderingsvag = 'radera' | 'samtycket';

/**
 * andrad: något har kommit till eller försvunnit sedan rutan lästes. olast: följden gick inte att läsa. oklart: svaret tappades.
 * okand: svaret tappades, och servern svarade sedan något som inte säger om raderingen började.
 */
export type Raderingsfel = 'namnet' | 'andrad' | 'utloggad' | 'nekad' | 'borta' | 'olast' | 'oklart' | 'okand' | 'gick_inte';
/** Raderingen kan ha börjat. Då får kortet inte visa personen som orörd. */
export const kanHaBorjat = (fel: Raderingsfel): boolean => fel === 'oklart' || fel === 'okand';

/** raderad är klart, också när någon annan hann före. */
export type Foljdutfall = { lage: 'last'; svar: Foljdsvar } | { lage: 'raderad' } | { lage: 'fel'; fel: Raderingsfel };
export type Raderingsutfall = { lage: 'borjad'; jobb: Jobbuppgift } | { lage: 'raderad' } | { lage: 'fel'; fel: Raderingsfel };

// Rutan ------------------------------------------------------------------------------------------------------------------

const allaSpel = ({ bolag }: Foljdsvar['spel']): number => bolag.reduce((summa, { spel }) => summa + spel.length, 0);

/**
 * Raderna före spelens namn, i ordning. Vem det gäller står alltid, också när följden inte gick att läsa och svar är null. Också
 * noll sägs, så att ingen undrar. Arbeten nämns bara när det finns några.
 */
export function foljdrader(svar: Foljdsvar | null, vag: Raderingsvag, personId: string): string[] {
  const vem = ord.vem(beteckning(personId));
  if (svar === null) return [vem];
  const { foljd, spel } = svar;
  return [
    ...(vag === 'samtycket' ? [ord.samtycketRad] : []),
    vem,
    ord.filer(foljd.filer),
    ord.dealrar(foljd.dealrar),
    ...(foljd.jobb > 0 ? [ord.arbeten(foljd.jobb)] : []),
    ord.pausas(spel.pausas),
    ord.byter(allaSpel(spel)),
  ];
}

/** Samma jämförelse som servern gör. Extra blanksteg spelar ingen roll. */
export function arRattNamn(skrivet: string, namn: string | null): boolean {
  const rent = renatNamn(skrivet);
  return rent !== null && rent === renatNamn(namn);
}

// Förloppet --------------------------------------------------------------------------------------------------------------

const KVAR = ['filer', 'tillstand', 'kop', 'jobb', 'mappar'] as const satisfies readonly (keyof typeof ord.kvar)[];

/** Det som raderingen väntar in, en rad var. */
export function forloppsrader(framsteg: Framsteg): string[] {
  const rader = KVAR.flatMap((vad) => {
    const antal = framsteg.tal[vad] ?? 0;
    return antal > 0 ? [ord.kvar[vad](antal)] : [];
  });
  return rader.length > 0 ? rader : [ord.snart];
}

// Frågorna ---------------------------------------------------------------------------------------------------------------

const TID_MS = 20_000;
/** Tappas svaret ställs samma fråga en gång till efter så här lång tid. Servern ger då samma jobb. */
const OMFRAGA_MS = 1_000;

const FEL_FOR_KOD: Readonly<Record<string, Raderingsfel>> = {
  ej_inloggad: 'utloggad',
  nekad: 'nekad',
  saknas: 'borta',
  fel_namn: 'namnet',
  andrad_plan: 'andrad',
};

/** Nejen som servern ger först när den har läst personen. De gäller också en fråga vars svar tappades. Inloggningen prövas före. */
const AVGOR: readonly (string | null)[] = ['raderad', 'fel_namn', 'andrad_plan', 'saknas'];

/** Behåll svaret mellan ritningarna: ett tryck till medan raderingen skickas gör ingenting, och ett tappat svar glöms inte. */
export function skapaRadering(personId: string, { hamta = fetch, vanta = vantaMs }: { hamta?: typeof fetch; vanta?(ms: number): Promise<void> } = {}) {
  const vag = `/api/personer/${encodeURIComponent(personId)}` as const;
  /** Ett svar har tappats, och servern har inte sagt hur det gick. */
  let tappad = false;
  return {
    las: async (): Promise<Foljdutfall> => {
      const svar = await hamtaSvar(`${vag}/foljd`, lasFoljdsvar, { tid: TID_MS, hamta });
      if (!svar.ok) return svar.tappat ? { lage: 'fel', fel: 'olast' } : nejet(svar.kod, 'olast');
      if (svar.data.foljd.lage === 'active') tappad = false;
      return svar.data.foljd.lage === 'erased' ? { lage: 'raderad' } : { lage: 'last', svar: svar.data };
    },
    /** kvitto är det som följde med svaret från las, oläst. */
    radera: ettITaget(async (namn: string, kvitto: string): Promise<Raderingsutfall> => {
      const fraga: Raderingsfraga = { namn, kvitto };
      const skicka = (): Promise<Postsvar<string>> => posta(`${vag}/radera`, fraga, lasJobbId, { tid: TID_MS, hamta });
      let svar = await skicka();
      if (!svar.ok && svar.tappat) {
        tappad = true;
        await vanta(OMFRAGA_MS);
        svar = await skicka();
      }
      if (!svar.ok && svar.tappat) return { lage: 'fel', fel: 'oklart' };
      if (!svar.ok && tappad && !AVGOR.includes(svar.kod)) return { lage: 'fel', fel: 'okand' };
      tappad = false;
      return svar.ok ? { lage: 'borjad', jobb: nyss(svar.data) } : nejet(svar.kod, 'gick_inte');
    }),
  };
}

function nejet(kod: string | null, annars: Raderingsfel): { lage: 'raderad' } | { lage: 'fel'; fel: Raderingsfel } {
  if (kod === 'raderad') return { lage: 'raderad' };
  return { lage: 'fel', fel: kod !== null && Object.hasOwn(FEL_FOR_KOD, kod) ? FEL_FOR_KOD[kod]! : annars };
}

const vantaMs = (ms: number): Promise<void> => new Promise((klar) => setTimeout(klar, ms));

/** Jobbet som det ser ut tills servern har svarat på den första frågan om det. */
const nyss = (id: string): Jobbuppgift => ({
  id, typ: 'radera-person', lage: 'queued', framsteg: null, fel: null, avbryts: false, skapad: new Date().toISOString(), slut: null,
});

const lasJobbId = (ra: unknown): string | null => (arObjekt(ra) && arObjekt(ra.jobb) && typeof ra.jobb.id === 'string' ? ra.jobb.id : null);

const arAntal = (varde: unknown): varde is number => Number.isSafeInteger(varde) && Number(varde) >= 0;
const arText = (varde: unknown): varde is string => typeof varde === 'string';
const arLista = (varde: unknown, ar: (en: unknown) => boolean): boolean => Array.isArray(varde) && varde.every(ar);
const arSpel = (ra: unknown): boolean => arObjekt(ra) && arText(ra.id) && arText(ra.namn) && typeof ra.visas === 'boolean';
const arBolag = (ra: unknown): boolean => arObjekt(ra) && arText(ra.id) && arText(ra.namn) && typeof ra.eget === 'boolean' && arLista(ra.spel, arSpel);

/** Saknas ett tal eller ett spel visas inget alls. Annars hade rutan lovat mindre än raderingen gör. */
function lasFoljdsvar(ra: unknown): Foljdsvar | null {
  if (!arObjekt(ra) || !arObjekt(ra.foljd) || !arObjekt(ra.spel)) return null;
  const { foljd, spel } = ra;
  const hel = PERSONLAGEN.includes(foljd.lage as Personlage) && arAntal(foljd.filer) && arAntal(foljd.dealrar) && arAntal(foljd.jobb) &&
    arText(foljd.kvitto) && arAntal(spel.pausas) && arLista(spel.bolag, arBolag);
  return hel ? (ra as Foljdsvar) : null;
}
