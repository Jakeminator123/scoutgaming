// Skickandet: det enda stället där ett köp går iväg. Köpet sparas som skickat före anropet, och anropet görs en enda gång.
// Går det inte att veta om köpet gick fram blir det oklart, aldrig ett nytt.
import { type Databaspool, Lagringsfel, pagar, STUDIOGRANSER, type Tidsgranser, transaktion, type Tx } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { MITT, mitt, VARMITT } from './ko.ts';
import { kravTak } from './kop.ts';
import { lasKop } from './las.ts';
import { kravPersonbevis, type Personbevis } from './personbevis.ts';
import type { Hamtat, Kop, Koplage, Leverantorssvar } from './typer.ts';

// Koden har 20 s på sig efter ett stopp. Anropet, tre försök att spara numret och ett att skriva oklart tar högst 19,8 s.
// Väntan på låsen räknas inte in: stoppet prövas efter den, och då skickas inget. Kvar är bara COMMIT.
/** Så länge får leverantören svara. */
const SVAR_MS = 15_000;
const SPARFORSOK = 3;
const VILA_MS = 200;
/** Så länge väntar ett försök att spara svaret: databasens gränser, och hela försöket. */
export type Spartid = { readonly granser: Tidsgranser; readonly forsokMs: number };
const KORT: Spartid = { granser: { satsMs: 1_000, lasMs: 1_000, vilaMs: 1_000 }, forsokMs: 1_100 };
/** Har det gått längre sedan köpet sparades har datorn sovit, och då skickas inget. */
const LANGST_FORE_MS = 30_000;

/** Samma tecken som i databasens andra id:n. Numret är inte vårt, så ett med något annat sparas aldrig. */
export const UPPGIFT = /^[A-Za-z0-9._:-]{1,200}$/;

export type Skickat = { readonly lage: 'skickat'; readonly uppgift: string } | { readonly lage: 'nekat' | 'oklart' };

/** Svaret, eller ett fel när tiden är ute. Signalen bryts då, och ingen väntar längre på arbetet. */
async function inom<T>(arbete: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const avbrott = new AbortController();
  const ute = Promise.withResolvers<never>();
  const klocka = setTimeout(() => {
    avbrott.abort();
    ute.reject(new Error('tiden är ute'));
  }, ms);
  try {
    return await Promise.race([arbete(avbrott.signal), ute.promise]);
  } finally {
    clearTimeout(klocka);
  }
}

/** Prövar personens ja, jobbet och taket, och sparar köpet som skickat. Ett nej eller ett stopp sparar inget. */
async function markeraSkickat(
  db: Databaspool, hamtat: Hamtat, { prova, avbryt, nu }: Pick<Skickval, 'prova' | 'avbryt' | 'nu'>,
): Promise<{ kopId: string; sparat: Date }> {
  return transaktion(db, async (tx) => {
    const [kop] = await lasKop(tx, { jobbId: hamtat.id });
    if (!kop) throw new JobbFel('saknas');
    // Personens och dealerns lås tas före jobbets. Dealern kan ha fått en annan person sedan köpet godkändes.
    if (kravPersonbevis(tx, await prova(tx, kop), 'leverantor') !== kop.personId) throw new JobbFel('fel_person');
    const { rows } = await tx.query(`SELECT FROM studio.jobs j WHERE ${MITT} FOR UPDATE`, mitt(hamtat));
    if (rows.length === 0) throw new JobbFel('forlorat');
    // En egen fråga efter låset, så att den ser avbrottet eller köpet som sparades medan låset väntade.
    const { rows: [nytt] } = await tx.query<{ avbryt: boolean; lage: Koplage }>(
      `SELECT j.cancel_requested_at IS NOT NULL AS avbryt, p.state AS lage
       FROM studio.purchases p JOIN studio.jobs j ON j.id = p.job_id WHERE p.id = $1`,
      [kop.id],
    );
    if (nytt!.lage !== 'approved') throw new JobbFel('redan_skickat');
    if (nytt!.avbryt) throw new JobbFel('avbrutet');
    const sparat = nu();
    await kravTak(tx, kop, sparat);
    await tx.query("UPDATE studio.purchases SET state = 'submitted' WHERE id = $1", [kop.id]);
    // Sist, när all väntan på lås är över. Kastar den rullas allt tillbaka, och köpet är orört.
    avbryt.throwIfAborted();
    return { kopId: kop.id, sparat };
  }, { granser: STUDIOGRANSER });
}

/** null när svaret uteblev, kom för sent eller inte går att lita på. */
async function anropa(skicka: (signal: AbortSignal) => Promise<Leverantorssvar>): Promise<Leverantorssvar | null> {
  try {
    const svar = await inom(skicka, SVAR_MS);
    // Utan beskedet att inget är kvar hade raderingen av personen räknat köpet som aldrig skickat.
    if (svar.svar === 'nekad') return svar.ingetKvar === true ? svar : null;
    return svar.svar === 'mottagen' && typeof svar.uppgift === 'string' && UPPGIFT.test(svar.uppgift) ? svar : null;
  } catch {
    return null;
  }
}

/**
 * Skriver svaret på köpet. Sant när det är sparat. Jobbet behöver inte pågå längre, för det som leverantören svarade gäller ändå.
 * Försvann svaret från databasen kan raden redan vara skriven, så varje sats går att göra om.
 */
async function spara(
  db: Databaspool, hamtat: Hamtat, { granser, forsokMs }: Spartid, skriv: (tx: Tx) => Promise<unknown>, forsok = SPARFORSOK,
): Promise<boolean> {
  for (let kvar = forsok; ; ) {
    try {
      await inom(() => transaktion(db, async (tx) => {
        const { rows } = await tx.query(`SELECT FROM studio.jobs j WHERE ${VARMITT} FOR UPDATE`, mitt(hamtat));
        if (rows.length === 0) throw new JobbFel('forlorat');
        await skriv(tx);
      }, { granser }), forsokMs);
      return true;
    } catch {
      kvar -= 1;
      if (kvar === 0) return false;
      await new Promise((klar) => setTimeout(klar, VILA_MS));
    }
  }
}

/** Ett köp som redan har skrivits som oklart eller aldrig skickat blir skickat igen: numret bevisar att det gick fram. */
async function skrivUppgift(tx: Tx, kopId: string, uppgift: string): Promise<void> {
  await tx.query(
    `UPDATE studio.purchases SET state = 'submitted', provider_task_id = $2, credits_charged = NULL, finished_at = NULL
     WHERE id = $1 AND provider_task_id IS NULL`,
    [kopId, uppgift],
  );
  const { rows } = await tx.query('SELECT FROM studio.purchases WHERE id = $1 AND provider_task_id = $2', [kopId, uppgift]);
  if (rows.length === 0) throw new JobbFel('redan_skickat');
}
const skrivNekat = (tx: Tx, kopId: string, nu: Date): Promise<unknown> =>
  tx.query(
    `UPDATE studio.purchases SET state = 'failed', credits_charged = 0, finished_at = $2
     WHERE id = $1 AND state IN ('submitted', 'unknown') AND provider_task_id IS NULL`,
    [kopId, nu],
  );
const skrivOklart = (tx: Tx, kopId: string): Promise<unknown> =>
  tx.query("UPDATE studio.purchases SET state = 'unknown' WHERE id = $1 AND state = 'submitted' AND provider_task_id IS NULL", [kopId]);

type Skickval = {
  readonly prova: (tx: Tx, kop: Kop) => Promise<Personbevis | null>;
  readonly skicka: (signal: AbortSignal) => Promise<Leverantorssvar>;
  /** Jobbets signal. Gäller bara tills köpet är sparat. */
  readonly avbryt: AbortSignal;
  readonly nu: () => Date;
};

/**
 * Skickar jobbets köp till leverantören, högst en gång någonsin.
 *
 * prova kör i transaktionen som sparar köpet, och ger beviset för personens ja till leverantören, eller null när dealern inte
 * har någon person. Dess egna fel går ut som de är. skicka anropas en gång, utanför varje transaktion och först när köpet är
 * sparat. Dess signal är inte jobbets: ett stopp bryter inte ett köp som kanske redan är betalt.
 *
 * Kastar bara när inget är skickat. Köpet är då orört, utom när svaret på COMMIT försvann: då kan det stå som skickat, och
 * städningen gör det oklart. nekat är leverantörens säkra nej. oklart ska redas ut av en människa.
 */
export const skickaKop = (db: Databaspool, hamtat: Hamtat, val: Skickval): Promise<Skickat> => skickaInom(KORT, db, hamtat, val);

/** skickaKop med en egen spartid. Bara för proven: dörren släpper inte ut den. */
export async function skickaInom(spartid: Spartid, db: Databaspool, hamtat: Hamtat, val: Skickval): Promise<Skickat> {
  // I en öppen transaktion hade köpet inte varit sparat före anropet.
  if (pagar(db)) throw new Lagringsfel('ogiltig_transaktion');
  const { skicka, nu } = val;
  const { kopId, sparat } = await markeraSkickat(db, hamtat, val);

  const svar = nu().getTime() - sparat.getTime() > LANGST_FORE_MS ? null : await anropa(skicka);
  if (svar?.svar === 'nekad' && (await spara(db, hamtat, spartid, (tx) => skrivNekat(tx, kopId, nu())))) return { lage: 'nekat' };
  if (svar?.svar === 'mottagen') {
    const { uppgift } = svar;
    if (await spara(db, hamtat, spartid, (tx) => skrivUppgift(tx, kopId, uppgift))) return { lage: 'skickat', uppgift };
  }
  // Går inte det här heller gör städningen samma sak när jobbet är slut.
  await spara(db, hamtat, spartid, (tx) => skrivOklart(tx, kopId), svar === null ? SPARFORSOK : 1);
  return { lage: 'oklart' };
}
