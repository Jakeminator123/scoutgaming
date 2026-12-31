// Ta bort ett spel eller ett bolag: kontrollera, visa följden, bekräfta med namnet. Ren kod, och samma steg för båda.
import { skapaAndring } from '../../delar/andring.ts';
import { type Felkod, skicka } from '../../delar/skicka.ts';
import { lasJa } from '../../delar/utloggning.ts';
import type { Bolagshinder, Kvar } from './bolag/hinder.ts';

/**
 * Svaret från prova. oppet: spelarna når det nu. spelen är namnen som följer med ett bolag, och för ett spel är listan tom.
 * kvar är spelarna som hindrar, och null vid allt annat.
 */
export type Provsvar = {
  namn: string; oppet: boolean; spelen: readonly string[]; hinder: Bolagshinder | null; kvar: Kvar | null; kvitto: string;
};
export type Steg = { slag: 'provar' } | { slag: 'fraga'; svar: Provsvar } | { slag: 'fel'; kod: Felkod };

/** Ett nytt hinder utan rad här är ett typfel. */
const HINDER: Readonly<Record<Bolagshinder, true>> = { bolaget_oppet: true, har_spelare: true };
const arText = (varde: unknown): varde is string => typeof varde === 'string' && varde !== '';
const harFalten = (ra: unknown, falt: string): ra is object => typeof ra === 'object' && ra !== null && Object.keys(ra).sort().join() === falt;

function arKvar(ra: unknown): ra is Kvar {
  if (!harFalten(ra, 'antal,fler,spelare')) return false;
  const { antal, fler, spelare } = ra as Record<keyof Kvar, unknown>;
  if (!Number.isSafeInteger(antal) || Number(antal) < 0 || typeof fler !== 'boolean' || !Array.isArray(spelare)) return false;
  return spelare.every((en: unknown) => harFalten(en, 'id,namn') && 'id' in en && arText(en.id) && 'namn' in en && (en.namn === null || arText(en.namn)));
}

/** Exakt fälten i Provsvar, annars null. Då är svaret oklart. */
export function lasProvsvar(ra: unknown): Provsvar | null {
  if (!harFalten(ra, 'hinder,kvar,kvitto,namn,oppet,spelen')) return null;
  const { namn, oppet, spelen, hinder, kvar, kvitto } = ra as Record<keyof Provsvar, unknown>;
  if (!arText(namn) || !arText(kvitto) || typeof oppet !== 'boolean') return null;
  if (!Array.isArray(spelen) || !spelen.every(arText)) return null;
  if (hinder !== null && !(typeof hinder === 'string' && Object.hasOwn(HINDER, hinder))) return null;
  // Kommer det ena utan det andra säger svaret emot sig självt.
  if ((hinder === 'har_spelare') !== (kvar !== null) || (kvar !== null && !arKvar(kvar))) return null;
  return { namn, oppet, spelen, hinder: hinder as Bolagshinder | null, kvar, kvitto };
}

/** En telefon lägger ett blanksteg sist, och två blanksteg i rad syns som ett på sidan. Stora och små bokstäver räknas. */
const jamnat = (namn: string): string => namn.normalize('NFC').replace(/\s+/gu, ' ').trim();

/** Bara när kontrollen är gjord, inget hindrar och namnet är det som står i frågan. */
export function farTaBort(steg: Steg, skrivet: string): boolean {
  return steg.slag === 'fraga' && steg.svar.hinder === null && jamnat(skrivet) === jamnat(steg.svar.namn);
}

/** inaktuell: något har ändrats sedan kontrollen, och följden ska visas igen. Allt annat visas, och inget försöks igen. */
export function efterNej(kod: Felkod): 'prova-om' | 'visa' {
  return kod === 'inaktuell' ? 'prova-om' : 'visa';
}

/**
 * arbetar: borttagningen är skickad, och rutan går inte att stänga. last: det är oklart om den gick fram.
 * igen: något ändrades efter kontrollen, så följden är läst en gång till.
 */
export type Borttagningslage = { steg: Steg; arbetar: boolean; last: boolean; igen: boolean };
export const PROVAR: Borttagningslage = { steg: { slag: 'provar' }, arbetar: false, last: false, igen: false };

/**
 * vag är rutternas gemensamma början, och mal det som skiljer ett spel från bolagets andra. klar körs efter ett säkert ja,
 * och då fortsätter arbetar tills den nya sidan är framme. Behåll svaret mellan ritningarna, som skapaAndring.
 */
export function skapaBorttagning({ vag, mal, visa, klar, hamta }: {
  vag: `/api/${string}`;
  mal: { spel?: string };
  visa(lage: Borttagningslage): void;
  klar(): void;
  hamta?: typeof fetch;
}): { prova(): Promise<void>; taBort(skrivet: string): Promise<void> } {
  let nu = PROVAR;
  let omgang = 0;
  let omprovning = Promise.resolve();
  const satt = (nytt: Partial<Borttagningslage>): void => visa((nu = { ...nu, ...nytt }));

  async function kontrollera(igen: boolean): Promise<void> {
    omgang += 1;
    const min = omgang;
    // Efter ett tryck på Ta bort fortsätter knappen att arbeta tills den nya följden är läst.
    satt({ ...PROVAR, igen, arbetar: igen });
    const utfall = await skicka(`${vag}/prova`, mal, lasProvsvar, { hamta });
    // Rutan är öppnad en gång till, och den kontrollen gäller.
    if (min !== omgang) return;
    satt({ steg: utfall.ok ? { slag: 'fraga', svar: utfall.data } : { slag: 'fel', kod: utfall.kod }, arbetar: false });
  }

  const andring = skapaAndring<true>({
    visa({ laddar, last, fel }) {
      if (laddar) satt({ arbetar: true, igen: false });
      else if (last) satt({ arbetar: false, last });
      else if (fel && efterNej(fel.kod) === 'prova-om') omprovning = kontrollera(true);
      else if (fel) satt({ steg: { slag: 'fel', kod: fel.kod }, arbetar: false });
    },
    klar,
    las: lasJa,
    hamta,
  });

  return {
    prova: async () => {
      // Medan borttagningen är skickad, eller när det är oklart om den gick fram, säger en ny kontroll inget säkert.
      if (!nu.arbetar && !nu.last) await kontrollera(false);
    },
    taBort: async (skrivet) => {
      const { steg } = nu;
      if (nu.arbetar || steg.slag !== 'fraga' || !farTaBort(steg, skrivet)) return;
      // Namnet så som det står. Servern jämför varje tecken.
      await andring.gor(`${vag}/ta-bort`, { ...mal, namn: steg.svar.namn, kvitto: steg.svar.kvitto });
      await omprovning;
    },
  };
}
