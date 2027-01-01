// Räknar ut rörelserna för en dockas version: alla i listan, eller de valda. En vald rörelse kan också vara dealerns egen. En i
// taget. En som saknades sparas när den är klar. De som görs om byts i ett enda steg sist, så att den gamla går att spela tills den
// nya finns. Ett avbrott lämnar det som är klart läsbart, och nästa försök gör resten.
//
// Det som är kvar att göra läses varje gång ur databasen, så jobbet har inget eget minne. Bakningen är förutsägbar: samma docka och
// rörelse ger samma fil och samma rad.
import { setImmediate as andas } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { SakertFel } from '@scout/grund-databas';
import { FilFel } from '@scout/grund-filer';
import { type Baksteg, lasBakjobb } from '@scout/innehall-dockor/bakjobb';
import { provaDockfil } from '@scout/innehall-dockor/kontroll';
import { type Bakad, laggTillBakad, lasBakade, lasDockkalla, type Listrorelse } from '@scout/innehall-dockor/lagring';
import { skapaDockbakare } from '@scout/innehall-dockor/ta-emot';
import { kravPerson } from '@scout/innehall-personer/lagring';
import { type Bakare, baknyckel } from '@scout/innehall-rigg/baka';
import { type Bakning, packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import { type Egenrad, lasEgenfil, lasEgna, STORSTA_EGENFIL } from '@scout/innehall-rorelser/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasListansRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { fastId } from '@scout/innehall-scener/rader';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { kravDealer } from './dockversion.ts';
import { arFilensFel, lasInnehall, lasPost, medStopp, skriv, sparaFil, type Val } from './filer.ts';
import { provenUr } from './gor-docka.ts';
import { arPaketfel, oppnaSparkalla, type Sparkalla } from './sparkalla.ts';

/** Listan som varje docka får. Lägg ut lägger dealerns egna val över samma lista. En rörelse som bara dealern har görs när den är vald. */
const LISTAN = fastId('schema', 'standard-1');

/** Lagringens nej: dealern är tagen ur bruk, versionen är underkänd, eller så är något borta. Databasens egna fel har andra koder. */
const NEJ: ReadonlySet<string> = new Set(['ogiltigt', 'saknas', 'inaktuell']);

/** Ett nej från lagringen eller paketet blir underlag. Allt annat går ut som i de andra jobben, också fel i databasen. */
const medUnderlag = <T>(arbete: () => Promise<T>): Promise<T> => medStopp(async () => {
  try {
    return await arbete();
  } catch (fel) {
    throw arPaketfel(fel) || (fel instanceof SakertFel && NEJ.has(fel.kod)) ? new Jobbstopp('underlag') : fel;
  }
});

/**
 * Null när just den här rörelsen inte går att göra: ett av dess klipp eller dess egen fil är borta eller fel, eller så går handen
 * under filten. Svarar inte lagret eller databasen går felet ut, för då gäller det alla.
 */
async function gorBakning<Last>(bakare: Bakare, las: () => Promise<Last>, rorelsenUr: (last: Last) => Rorelse): Promise<Bakning | null> {
  let last: Last;
  try {
    last = await las();
  } catch (fel) {
    if (arPaketfel(fel) || arFilensFel(fel)) return null;
    throw fel;
  }
  try {
    return (await bakare.bakad(rorelsenUr(last))).bakning;
  } catch {
    return null;
  }
}

/** En av dealerns egna rörelser, med filens avtryck. */
async function lasEgen(val: Val, rad: Egenrad): Promise<{ avtryck: string; rorelse: Rorelse }> {
  const post = await lasPost(val, rad.filId, 'rorelser');
  // Prövas på raden, så att en för stor fil aldrig hämtas.
  if (post.bytes > STORSTA_EGENFIL) throw new FilFel('for_stor');
  return { avtryck: post.sha256, rorelse: lasEgenfil(await lasInnehall(val, post), rad) };
}

/** Bakarens nyckel ur den egna filens avtryck: två kort ur samma film har samma handling och ankare, men aldrig samma fil. */
const medFilensNyckel = ({ avtryck, rorelse }: Awaited<ReturnType<typeof lasEgen>>): Rorelse => ({ ...rorelse, id: baknyckel(avtryck, rorelse) });

/** Raderna sist, så att en rad aldrig pekar på en fil som inte är uppe. */
const sparaRader = ({ hamtat: { personId }, db }: Val, docka: { dealerId: string; version: number }, rorelser: readonly Bakad[]): Promise<void> =>
  skriv(db, async (tx) => {
    // Inte dealerbevis: det tar dealerns lås delat, och laggTillBakad tar det ensamt. Två jobb som byter upp sig låser fast varandra.
    if (personId !== null) await kravPerson(tx, { personId, andamal: 'bygga', nu: new Date() });
    await laggTillBakad(tx, { ...docka, rorelser });
  });

/** `oppna` ger spåren. Utan argument är det mappen på den egna datorn eller det privata lagret, och proven skickar in egna. */
export const skapaBakaRorelser = (oppna: (val: Val) => Promise<Sparkalla> = oppnaSparkalla): Jobbkod => (val) => medUnderlag(async (): Promise<Resultat> => {
  const { hamtat, db, avbryt, framsteg } = val;
  const uppgift = lasBakjobb(hamtat.payload);
  if (uppgift === null) throw new Jobbstopp('okant');
  const docka = { dealerId: uppgift.dealer, version: uppgift.version };
  await kravDealer(val, docka.dealerId);

  const kallan = await lasDockkalla(db, docka);
  const listan = await lasListansRorelser(db, LISTAN);
  if (kallan === null || listan.length === 0) throw new Jobbstopp('underlag');
  const valda = new Set(uppgift.rorelser);
  const urListan = valda.size === 0 ? listan : listan.filter(({ id }) => valda.has(id));
  const utanfor = uppgift.rorelser.filter((id) => !listan.some((en) => en.id === id));
  // Frågan har dealern som villkor. En annan dealers rörelse, en som inte finns och en vars fil är begärd bort får samma svar.
  const egna = utanfor.length === 0 ? [] : await lasEgna(db, { dealerId: docka.dealerId, ids: utanfor });
  if (egna.length < utanfor.length) throw new Jobbstopp('okant');
  const alla = [...urListan.map((en) => ({ ...en, egen: null })), ...egna.map((egen) => ({ id: egen.id, version: egen.version, rad: null, egen }))];

  const { hand_profile: namn, hand_profile_version: version } = kallan.rad;
  const innehall = await lasInnehall(val, await lasPost(val, kallan.kalla, 'dockor'));
  // Som i mottagningen: rör sig inte ögonen eller munnen går dockan bara att titta på, och den får inga rörelser.
  const prov = provaDockfil(innehall);
  if (prov.lage === 'mottagen' && prov.brister.includes('ogon-mun')) throw new Jobbstopp('underlag');
  const bakare = await skapaDockbakare(innehall, { namn, version });
  const { rader } = await lasBakade(db, docka);
  /** En rad med andra mått, eller från en äldre kod, görs om. */
  const arKlar = (en: Listrorelse): boolean =>
    rader.some((rad) => rad.id === en.id && rad.version === en.version && isDeepStrictEqual({ ...rad.rad }, { ...bakare.rad }));
  const attGora = alla.filter((en) => !arKlar(en));
  const kvar = new Set(attGora);
  const visa = (steg: Baksteg, mer: Readonly<Record<string, number>> = {}): void =>
    framsteg({ steg, tal: { klara: alla.length - kvar.size, alla: alla.length, ...mer } });

  visa('bakar');
  // Paketets spår behövs bara för listans rörelser.
  const spar = attGora.every(({ egen }) => egen) ? null : await oppna(val);
  /** De som görs om. Den gamla raden står kvar tills alla nya är räknade, och den som inte gick att göra om behåller sin. */
  const omgjorda: Bakad[] = [];
  try {
    for (const en of attGora) {
      // Räkningen släpper aldrig fram något annat. Utan en paus kommer varken livstecknet eller ett avbrott fram.
      await andas();
      avbryt.throwIfAborted();
      const { id, version: rorelsens, rad, egen } = en;
      const bakning = egen ? await gorBakning(bakare, () => lasEgen(val, egen), medFilensNyckel)
        // Utan rad har dagens paket inte rörelsen.
        : rad && await gorBakning(bakare, () => spar!(rad, avbryt), (sparen) => provenUr([rad], LISTA, sparen)[0]!.rorelse);
      // Direkt efter räkningen, som kan ta flera sekunder: när jobbet avbryts har koden 20 s på sig att sluta.
      avbryt.throwIfAborted();
      if (bakning === null) continue;
      const filId = await sparaFil(val, { innehall: await packaBakning(bakning), slag: 'rorelser', contentType: 'application/gzip', av: docka.dealerId });
      const bakad: Bakad = { id, version: rorelsens, filId, rad: bakare.rad };
      if (rader.some((gammal) => gammal.id === id && gammal.version === rorelsens)) omgjorda.push(bakad);
      else await sparaRader(val, docka, [bakad]);
      kvar.delete(en);
      visa('bakar');
    }
  } finally {
    // Också efter ett avbrott och ett fel: det som hann bli klart sparas.
    if (omgjorda.length > 0) await sparaRader(val, docka, omgjorda);
  }
  if (attGora.length > 0 && kvar.size === attGora.length) throw new Jobbstopp('underlag');
  visa('klar', { gickInte: kvar.size });
  return { lage: 'klart' };
});
