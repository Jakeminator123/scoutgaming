// Köpet av vyer och yta till ett dockbygge: pröva underlaget, köp en gång, vänta in tjänsten, hämta hem filerna och avsluta köpet.
//
// Inget köps någonsin om. Stoppas jobbet, tar tiden slut eller går något sönder efter köpet står det kvar som skickat med sitt nummer,
// och då hämtar hamtaKopet det senare utan att köpa. Filerna kan visa ett ansikte. Därför skrivs deras rader i registret före filerna,
// med personens märke, som i las-tagning. Resten skrivs i las. Inget härifrån bär ett namn, ett filnamn eller tjänstens text.
import { createHash } from 'node:crypto';
import { STUDIOGRANSER, transaktion, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, registreraFil } from '@scout/grund-filer';
import { avslutaKop, type Kop, lasKop, livstecken } from '@scout/grund-jobb';
import { type Bygge, BYGGFILER } from '@scout/innehall-dockor/byggformat';
import { lasBygge, sparaByggfil } from '@scout/innehall-dockor/lagring';
import { PersonFel } from '@scout/innehall-personer/fel';
import { dealerbevis, taDealerlas } from '@scout/innehall-personer/lagring';
import { vila } from '../forsok.ts';
import type { Klienttider } from '../leverantor/klient.ts';
import { lasModellpayload, type Modelledning, type Modellpayload, type Modelltjanst, MODELLTJANSTEN, skapaModelltjanst } from '../leverantor/modell.ts';
import { type Bevisprov, skickaTillLeverantor } from '../leverantor/skicka.ts';
import { lasUnderlag } from '../leverantor/underlag.ts';
import { type Modellatkomst, modellatkomst, personfilerOppna } from '../miljo.ts';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { idUr } from './startinnehall/id.ts';

/** Vägen till den riktiga tjänsten. Ingen finns: bara proven ger en. */
export type Koppling = (atkomst: Modellatkomst) => Modelledning;
/** Utan koppling och arBevis går inget att köpa. Den som kopplar in tjänsten måste alltså också kunna känna igen beviset för en persons ja. */
export type Kopval = { readonly koppling?: Koppling; readonly arBevis?: Bevisprov; readonly tider?: Klienttider; readonly fragaMs?: number };

/** Det som skiljer vyer och yta: filerna som går, vad som kommer tillbaka och hur en fil prövas. Ett steg som inte är regelns ger Jobbstopp underlag. */
export type Stegregel = {
  /** Byggets valda vyer i ordning. Payloaden ska ha exakt dem. */
  filer(payload: Modellpayload, bygge: Bygge): readonly string[];
  leverans(payload: Modellpayload): readonly { readonly slag: 'vy' | 'yta'; readonly vy: string | null }[];
  /** Den största filen som tas emot, i byte. */
  readonly storst: number;
  /** Filtypen ur innehållet, eller null när filen inte duger. */
  prova(innehall: Uint8Array): Promise<string | null>;
};

type Val = Parameters<Jobbkod>[0];
type Hamtning = { readonly kop: Kop; readonly payload: Modellpayload; readonly tjanst: Modelltjanst; readonly fragaMs?: number };
type Kopt = { readonly slag: 'vy' | 'yta'; readonly vy: string | null; readonly fil: Fil & { readonly store: 'blob' }; readonly innehall: Uint8Array };
/**
 * Varför ett avslutat köp inte gav någon fil. Står i framsteget, och skärmen gör meningen. Gav det en fil men drog för mycket står det
 * over-priset. Misslyckades köpet utan ett känt belopp står det misslyckades-okant-belopp.
 */
type Besked = 'misslyckades' | 'duger-inte' | 'sparas-inte';
/** Så slutade köpet. Bara ett misslyckat får sakna belopp, och det har aldrig några filer. */
type Slut =
  | { readonly krediter: number; readonly kopta: readonly Kopt[]; readonly besked: Besked | null }
  | { readonly krediter: null; readonly kopta: readonly []; readonly besked: 'misslyckades' };

const FRAGA_MS = 5_000;
/** Så länge får ett svar om läget dröja, och alla filerna tillsammans. Sedan frågas det igen: en tyst anslutning får inte ta hela jobbets tid. */
const LAGET_MS = 30_000;
const FILERNA_MS = 600_000;
/** Så många oläsliga svar i rad. Ett uteblivet svar räknas inte, och inte en tjänst som är upptagen: då frågas det så länge jobbet har tid. */
const FLEST_FEL = 5;

/** Ställer en fråga som inte köper något tills den får ett svar. */
async function envist<T>(fraga: (signal: AbortSignal) => Promise<T>, { langst, fragaMs, avbryt }: { langst: number; fragaMs: number; avbryt: AbortSignal }): Promise<T> {
  for (let fel = 0; ;) {
    try {
      return await fraga(AbortSignal.any([avbryt, AbortSignal.timeout(langst)]));
    } catch (orsak) {
      avbryt.throwIfAborted();
      if (!(orsak instanceof Jobbstopp)) throw orsak;
      if (!orsak.omtag) fel += 1;
      if (fel === FLEST_FEL) throw orsak;
    }
    await vila(fragaMs, avbryt);
  }
}

/** Filerna med sina rader, eller null när någon inte duger eller två är lika. Samma köp och innehåll ger samma id, så en hämtning till ger samma filer. */
async function provaFilerna(regel: Stegregel, { kop, payload }: Hamtning, filer: readonly Uint8Array[], avbryt: AbortSignal): Promise<readonly Kopt[] | null> {
  const kopta: Kopt[] = [];
  for (const [nr, { slag, vy }] of regel.leverans(payload).entries()) {
    const innehall = filer[nr]!;
    const contentType = await regel.prova(innehall);
    avbryt.throwIfAborted();
    const sha256 = createHash('sha256').update(innehall).digest('hex');
    if (contentType === null || kopta.some(({ fil }) => fil.sha256 === sha256)) return null;
    const id = idUr(`scout/modellkop/${kop.id}/${sha256}`);
    const { filslag } = BYGGFILER[slag];
    const path = filsokvag(filslag, id, sha256, contentType);
    kopta.push({ slag, vy, innehall, fil: { id, slag: filslag, store: 'blob', path, sha256, bytes: innehall.byteLength, contentType, personId: kop.personId } });
  }
  return kopta;
}

/**
 * Låsen på personen och dealern till transaktionens slut, och skälet till att inget får sparas om personen, eller null. Ja:et till att
 * bygga räcker: det som redan är köpt får hämtas hem också när ja:et till leverantören är taget tillbaka.
 */
async function taLasen(tx: Tx, dealerId: string): Promise<'raderas' | 'samtycke' | null> {
  try {
    await dealerbevis(tx, { dealerId, andamal: 'bygga', nu: new Date() });
    return null;
  } catch (fel) {
    if (!(fel instanceof PersonFel)) throw fel;
    // Personens lås är taget före nej:et, men inte dealerns.
    await taDealerlas(tx, dealerId, 'delat');
    return fel.kod === 'person_raderas' || fel.kod === 'raderad' ? 'raderas' : 'samtycke';
  }
}
/** En fil om en verklig person läses, hämtas och sparas bara när grinden är öppen. */
function kravGrinden({ personId }: Kop): void {
  if (personId !== null && !personfilerOppna()) throw new Jobbstopp('leverantor');
}
/** Sant när filerna får hämtas och sparas, och falskt när personen raderas. Vid ett annat nej, och när grinden är stängd, står köpet kvar och kan hämtas senare. */
async function farSparas(tx: Tx, kop: Kop): Promise<boolean> {
  const skal = await taLasen(tx, kop.dealerId);
  if (skal === 'raderas') return false;
  if (skal === 'samtycke') throw new Jobbstopp('samtycke');
  kravGrinden(kop);
  return true;
}

/** Raderna först, sedan filerna. En fil som redan är uppe läses om, för lagret skriver aldrig över. Falskt när personen raderas: då sparas inget. */
async function laggUpp({ db, privat, avbryt }: Val, kop: Kop, kopta: readonly Kopt[]): Promise<boolean> {
  const sparas = await transaktion(db, async (tx) => {
    if (!(await farSparas(tx, kop))) return false;
    for (const { fil } of kopta) await registreraFil(tx, fil);
    return true;
  }, { granser: STUDIOGRANSER });
  if (!sparas) return false;
  for (const { fil, innehall } of kopta) {
    const lage = await privat.provaMetadata(fil, avbryt);
    if (lage === 404) await privat.spara(fil, innehall, avbryt);
    else if (lage === 200) await privat.provaInnehall(fil, avbryt);
    else throw new FilFel('lagring');
  }
  return true;
}

/**
 * Filerna i bygget, köpets slut och beskedet, allt i en transaktion. Det står i las och inte i spara, för ett red-ut-kop måste avsluta
 * köpet före klart. Köpet har lyckats bara när filerna är sparade, men beloppet är draget hur det än gick. over är det som drogs utöver
 * det högsta priset som en människa godkände. Köpet är gjort och går inte att neka, men det sägs.
 *
 * Är beloppet okänt avslutas köpet som misslyckat med null, och framsteget har ett eget steg utan tal: inget får se ut som 0.
 */
const avslutat = ({ hamtat }: Val, { kop, payload }: Hamtning, { krediter, kopta, besked }: Slut): Resultat => ({
  lage: 'klart',
  async las(tx) {
    if (krediter === null) {
      await taLasen(tx, kop.dealerId);
      const nu = new Date();
      await avslutaKop(tx, hamtat, { kopId: kop.id, utfall: { lage: 'misslyckat', krediter }, nu });
      await livstecken(tx, hamtat, { framsteg: { steg: 'misslyckades-okant-belopp', tal: {} }, nu });
      return;
    }
    // Personen kan ha börjat raderas efter att filerna lades upp. De har hennes märke, så raderingen tar dem.
    const sparas = kopta.length > 0 ? await farSparas(tx, kop) : (await taLasen(tx, kop.dealerId), false);
    if (sparas) {
      for (const { slag, vy, fil } of kopta) await sparaByggfil(tx, { byggId: payload.bygge, slag, vy, filId: fil.id, jobbId: kop.jobbId });
    }
    const nu = new Date();
    await avslutaKop(tx, hamtat, { kopId: kop.id, utfall: { lage: sparas ? 'lyckat' : 'misslyckat', krediter }, nu });
    const over = krediter - kop.hogst;
    const steg = sparas ? 'over-priset' : (besked ?? 'sparas-inte');
    if (!sparas || over > 0) await livstecken(tx, hamtat, { framsteg: { steg, tal: { krediter, ...(over > 0 && { over }) } }, nu });
  },
});

/** Hämtar hem ett skickat köp och avslutar det. Köper aldrig, så den får göras om. Går i köpets eget jobb och i ett red-ut-kop. payload är köpets egen. */
export async function hamtaKopet(val: Val, regel: Stegregel, hamtning: Hamtning): Promise<Resultat> {
  const { db, avbryt, framsteg } = val;
  const { kop, payload, tjanst, fragaMs = FRAGA_MS } = hamtning;
  const { uppgift } = kop;
  if (uppgift === null) throw new Jobbstopp('leverantor');
  const leverans = regel.leverans(payload);

  framsteg({ steg: 'vantar', tal: {} });
  const laget = (): ReturnType<Modelltjanst['hamta']> => envist((signal) => tjanst.hamta(uppgift, signal), { langst: LAGET_MS, fragaMs, avbryt });
  let svar = await laget();
  while (svar.lage === 'pagar') {
    await vila(fragaMs, avbryt);
    svar = await laget();
  }
  if (svar.lage === 'misslyckat') return avslutat(val, hamtning, { krediter: svar.krediter, kopta: [], besked: 'misslyckades' });
  const { krediter } = svar;

  // Prövas före hämtningen, så att inget om personen laddas ned i onödan, och igen när filerna sparas.
  if (!(await transaktion(db, (tx) => farSparas(tx, kop), { granser: STUDIOGRANSER }))) return avslutat(val, hamtning, { krediter, kopta: [], besked: null });
  framsteg({ steg: 'hamtar', tal: {} });
  const vantat = { antal: leverans.length, storst: regel.storst };
  const filer = await envist((signal) => tjanst.hamtaFiler(uppgift, vantat, signal), { langst: FILERNA_MS, fragaMs, avbryt });
  const kopta = filer && (await provaFilerna(regel, hamtning, filer, avbryt));
  if (!kopta) return avslutat(val, hamtning, { krediter, kopta: [], besked: 'duger-inte' });

  framsteg({ steg: 'sparar', tal: {} });
  const sparas = await laggUpp(val, kop, kopta);
  return avslutat(val, hamtning, { krediter, kopta: sparas ? kopta : [], besked: null });
}

/** Köpets payload, prövad mot bygget som det är nu. Är ett val ändrat sedan köpet godkändes blir det underlag, och inget skickas. */
async function kravPayload({ db, hamtat }: Val, regel: Stegregel, kop: Kop): Promise<Modellpayload> {
  const payload = lasModellpayload(hamtat.payload);
  const bygge = payload && (await lasBygge(db, payload.bygge));
  if (!bygge || bygge.stangt !== null || bygge.dealerId !== kop.dealerId || bygge.personId !== kop.personId) throw new Jobbstopp('underlag');
  const valda = regel.filer(payload, bygge);
  if (valda.length !== payload.filer.length || valda.some((id, nr) => id !== payload.filer[nr])) throw new Jobbstopp('underlag');
  return payload;
}

/** Jobbkoden för ett köp. Utan koppling, arBevis, adress och nyckel tar den slut direkt, innan något läses. */
export const skapaModellkop = (regel: Stegregel, { koppling, arBevis, tider, fragaMs }: Kopval = {}): Jobbkod => async (val) => {
  const atkomst = modellatkomst();
  if (!koppling || !arBevis || !atkomst) throw new Jobbstopp('leverantor');
  const [kop] = await lasKop(val.db, { jobbId: val.hamtat.id });
  if (!kop) throw new Jobbstopp('leverantor');
  kravGrinden(kop);
  const payload = await kravPayload(val, regel, kop);
  const underlag = await lasUnderlag(val, payload.filer);
  const tjanst = skapaModelltjanst({ ledning: koppling(atkomst), underlag, ...(tider && { tider }) });
  const uppgift = await skickaTillLeverantor(val, { [MODELLTJANSTEN]: tjanst }, { arBevis });
  return hamtaKopet(val, regel, { kop: { ...kop, uppgift }, payload, tjanst, ...(fragaMs !== undefined && { fragaMs }) });
};
