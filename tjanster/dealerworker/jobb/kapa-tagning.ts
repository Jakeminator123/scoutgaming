// Gör klippen ur en tagning: ett frilagt klipp per led i snittet, med kortspår, i det publika lagret.
//
// Klippen sparas ett i taget. Först skrivs filernas och klippets rader, i en transaktion som prövar personens ja, och sedan läggs
// filerna upp. Dör jobbet däremellan hittar raderingen av personen filerna genom klippet: en publik fil bär aldrig personens märke.
// Nästa försök gör bara det som saknas. Inget härifrån bär ett namn, ett filnamn eller en sökväg.
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { SakertFel } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, lasFil, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import type { Filmklipp } from '@scout/innehall-filmklipp/format';
import { kapgeneration, KAPSATT } from '@scout/innehall-filmklipp/generation';
import { lasKapjobb } from '@scout/innehall-filmklipp/kapjobb';
import { kaphinder, type Kapskal, tillTal } from '@scout/innehall-filmklipp/kapskal';
import { klippId } from '@scout/innehall-filmklipp/klippid';
import { provaKlipp } from '@scout/innehall-filmklipp/kontroll';
import { lasGjordaKlipp, lasSnitt, lasTagning, sparaTagningensKlipp, type Tagning } from '@scout/innehall-filmklipp/lagring';
import { rorelseForLed } from '@scout/innehall-filmklipp/ledrorelse';
import type { Snittled } from '@scout/innehall-filmklipp/tagning';
import { lasListansRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { kapaFilmen, kapstorlek } from '../film/kapa.ts';
import { type Jobbkod, Jobbstopp, type Klipplager } from '../typer.ts';
import { skriv } from './filer.ts';
import { hamtaFilmen, kravDealern, kravFilm } from './las-tagning.ts';
import { raknaKort, sparlasare } from './rakna-kort.ts';
import { oppnaSparkalla } from './sparkalla.ts';
import { fastId, idUr } from './startinnehall/id.ts';

type Val = Parameters<Jobbkod<Klipplager>>[0];
type Nyfil = { readonly fil: Fil; readonly innehall: Uint8Array };
type Rad = Awaited<ReturnType<typeof lasGjordaKlipp>>[number];
/** Ett led som ska bli ett klipp. `rad` finns när klippet redan är sparat men filmen saknas i lagret. */
type Kvar = { readonly klipp: Filmklipp; readonly spar: Nyfil | null; readonly rad: Rad | null; readonly saknas: readonly string[] };
/** Det som är lika för alla klipp i jobbet. */
type Underlag = { readonly tagning: Tagning; readonly version: number; readonly generation: string; readonly original: Fil };

const LISTAN = fastId('schema', 'standard-1');

/** Samma klipp och innehåll ger samma id, så ett försök till använder raderna och filerna som redan finns. */
function tillFil(klippet: string, innehall: Uint8Array, contentType: 'video/mp4' | 'application/json'): Nyfil {
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const id = idUr(`scout/klipp/${klippet}/${sha256}`);
  const path = filsokvag('filmklipp', id, sha256, contentType);
  return { innehall, fil: { id, slag: 'filmklipp', store: 'public', path, sha256, bytes: innehall.byteLength, contentType, personId: null } };
}

const arSaknad = (fel: unknown): boolean => fel instanceof FilFel && fel.kod === 'saknas';
/** Filen, eller null när den är begärd bort. Då ska den aldrig läggas upp igen. */
const filenKvar = (db: Parameters<typeof lasFil>[0], id: string): Promise<Fil | null> => lasFil(db, id).catch((fel: unknown) => {
  if (arSaknad(fel)) return null;
  throw fel;
});

/** De av radens filer som inte ligger i lagret. Tom när klippet är gjort, och när en av dem är begärd bort. */
async function saknadeFiler({ db, privat, avbryt }: Val, { film, spar }: Rad): Promise<readonly string[]> {
  const saknas: string[] = [];
  for (const id of spar === null ? [film] : [film, spar]) {
    const fil = await filenKvar(db, id);
    if (!fil) return [];
    if (await privat.adressenNekar(fil.path, avbryt)) saknas.push(id);
  }
  return saknas;
}

/**
 * Lägger filerna i det publika lagret. Före varje fil prövas personens ja igen, och att filen inte är begärd bort. Lagret skriver aldrig
 * över: finns filen redan har någon hunnit före, eller så kom bara svaret bort, och då är den gjord.
 */
async function laggUpp({ db, privat, avbryt }: Val, { tagning, original }: Underlag, filer: readonly Nyfil[]): Promise<void> {
  for (const { fil, innehall } of filer) {
    avbryt.throwIfAborted();
    const kvar = await skriv(db, async (tx) => {
      await kravDealern(tx, tagning.dealerId, original);
      return filenKvar(tx, fil.id);
    });
    if (!kvar) return;
    try {
      await privat.sparaFilmklipp(fil, innehall, avbryt);
    } catch (fel) {
      if (avbryt.aborted || (await privat.adressenNekar(fil.path, avbryt))) throw fel;
    }
  }
}

/** Filernas och klippets rader, allt eller inget. Svaret är null när de är sparade, också av någon annan. */
async function sparaRaderna(val: Val, { tagning, version, generation, original }: Underlag, led: number, { klipp, spar }: Kvar, film: Nyfil): Promise<Kapskal | null> {
  const { db } = val;
  const sokt = { tagningId: tagning.id, dealerId: tagning.dealerId, version, generation };
  const filer = { film: film.fil.id, spar: spar?.fil.id ?? null };
  const { rorelse, handbyte, slappruta, bild, utsnitt, genomskinlighet } = klipp;
  try {
    await skriv(db, async (tx) => {
      await kravDealern(tx, tagning.dealerId, original);
      for (const ny of spar ? [film, spar] : [film]) await registreraFil(tx, ny.fil);
      await sparaTagningensKlipp(tx, { ...sokt, klipp: [{ led, rorelse, handbyte, slappruta, bild, utsnitt, genomskinlighet, ...filer }] });
    });
    return null;
  } catch (fel) {
    const kod = fel instanceof SakertFel ? fel.kod : null;
    // Tagningen eller originalet togs bort medan filmen lästes.
    if (kod === 'saknas') throw new Jobbstopp('underlag');
    if (kod === 'ogiltigt' || kod === 'ogiltig_data') return 'nekat';
    const sparat = kod === 'inaktuell' ? (await lasGjordaKlipp(db, sokt)).find((ett) => ett.led === led) : undefined;
    if (!sparat) throw fel;
    if (sparat.film === filer.film && sparat.spar === filer.spar) return null;
    // Den andra kan ha skrivit raden och sedan dött. Då finns inget klipp att visa.
    return (await saknadeFiler(val, sparat)).length > 0 ? 'saknar-fil' : 'annan-fil';
  }
}

/** Klippet som det kommer att sparas, prövat innan något kodas. Rättigheten och granskningen är databasens förval. */
const tillKlipp = (
  { tagning, version, generation }: Underlag, nr: number, led: Snittled & { readonly handling: string }, val: Pick<Filmklipp, 'rorelse' | 'slappruta' | 'bild'>,
): Filmklipp => {
  const { handling, plats, hand, franHand, kort, riktning, fran, till, forsta, sista } = led;
  const { metod, kvalitet, kamera, bordsform, bilderPerSekund } = tagning;
  return {
    id: klippId({ tagning: tagning.id, version, led: nr, generation }), dealer: tagning.dealerId, handling, plats, hand, ...(franHand && { franHand }), kort,
    riktning, fran, till, tagning: { forsta, sista }, rutor: sista - forsta + 1, ...val, handbyte: null, metod, kvalitet, gjordUr: null, bilderPerSekund,
    // Tagningen är filmad genom bordets kamera, och klippet är hela dess bild.
    utsnitt: { x: 0, y: 0, ...MATT.kamera.bild }, genomskinlighet: 'mask', generation, kamera, bordsform, rattighet: 'unclear', granskning: 'pending',
  };
};

/** Jobbkoden. Filmläsningen och spåren kommer som argument, så att proven av databasen klarar sig utan FFmpeg och utan paketet. */
export const skapaKapaTagning = (
  { kapa = kapaFilmen, oppna = oppnaSparkalla }: { readonly kapa?: typeof kapaFilmen; readonly oppna?: typeof oppnaSparkalla } = {},
): Jobbkod<Klipplager> => async (val) => {
  const { hamtat, db, avbryt, framsteg } = val;
  const jobb = lasKapjobb(hamtat.payload);
  if (!jobb) throw new Jobbstopp('underlag');
  const { dealer: dealerId, tagning: tagningId, version } = jobb;
  const tagning = await lasTagning(db, { id: tagningId, dealerId });
  const snittet = tagning && !tagning.borttagen ? await lasSnitt(db, { tagningId, version }).catch((fel: unknown) => {
    throw fel instanceof SakertFel && fel.kod === 'ogiltigt' ? new Jobbstopp('underlag') : fel;
  }) : null;
  if (!tagning || !snittet || !tagning.gront || kaphinder(tagning, true) !== null) throw new Jobbstopp('underlag');

  const original = await kravFilm(val, tagning.original);
  await skriv(db, (tx) => kravDealern(tx, dealerId, original));

  const { led: leden } = snittet.snitt;
  const generation = kapgeneration(tagningId);
  const underlag: Underlag = { tagning, version, generation, original };
  const bild = kapstorlek(tagning.bild);
  let klara = 0;
  const skal: Record<number, Kapskal> = {};
  /** Skälen står kvar i det sista framsteget, för sidan läser dem där. */
  const visa = (steg: 'hamtar' | 'klipper'): void => framsteg({ steg, tal: tillTal({ satt: KAPSATT, klara, alla: leden.length, skal }) });
  const raknaIn = (nr: number, utfall: Kapskal | null): void => {
    if (utfall === null) klara += 1;
    else skal[nr] = utfall;
  };

  const gjorda = new Map((await lasGjordaKlipp(db, { tagningId, dealerId, version, generation })).map((rad) => [rad.led, rad]));
  const listan = await lasListansRorelser(db, LISTAN);
  const lasSpar = sparlasare(val, oppna);
  const kvar = new Map<number, Kvar>();
  for (const [i, led] of leden.entries()) {
    avbryt.throwIfAborted();
    const nr = i + 1;
    const rad = gjorda.get(nr) ?? null;
    const saknas = rad ? await saknadeFiler(val, rad) : [];
    if (rad && saknas.length === 0) {
      raknaIn(nr, null);
      continue;
    }
    const { handling } = led;
    if (handling === null) {
      raknaIn(nr, 'utan-handling');
      continue;
    }
    const raknat = raknaKort(led, led.kort !== null && led.rorelse ? await lasSpar(led.rorelse.avtryck) : null, tagning.bilderPerSekund);
    if (!raknat) {
      raknaIn(nr, 'utan-spar');
      continue;
    }
    const klipp = tillKlipp(underlag, nr, { ...led, handling }, { rorelse: rorelseForLed(led.rorelse, listan), slappruta: raknat.slappruta, bild });
    if (provaKlipp(klipp).length > 0) {
      raknaIn(nr, 'nekat');
      continue;
    }
    const spar = raknat.spar && tillFil(klipp.id, Buffer.from(JSON.stringify(raknat.spar)), 'application/json');
    kvar.set(nr, { klipp, spar, rad, saknas });
  }

  /** Lägger upp det som saknas för en rad som redan finns. Är byten inte radens rörs inget. Filmen är null när bara spåret saknas. */
  const fyllPa = async ({ spar, saknas }: Kvar, film: Nyfil | null): Promise<Kapskal | null> => {
    // Spåret först: en film i lagret har då alltid sitt spår.
    const filer = [spar, film].filter((ny) => ny !== null).filter(({ fil }) => saknas.includes(fil.id));
    if (filer.length < saknas.length) return 'saknar-fil';
    await laggUpp(val, underlag, filer);
    return null;
  };

  // Ett klipp som bara saknar sitt spår behöver inte filmen.
  for (const [nr, ett] of kvar) {
    if (!ett.rad || ett.saknas.includes(ett.rad.film)) continue;
    raknaIn(nr, await fyllPa(ett, null));
    kvar.delete(nr);
  }
  if (kvar.size === 0) {
    visa('klipper');
    return { lage: 'klart' };
  }

  visa('hamtar');
  const plats = await hamtaFilmen(val, original);
  visa('klipper');
  const kapled = [...kvar].map(([nr, { klipp }]) => ({ nr, ...klipp.tagning! }));
  const korning = { mapp: dirname(plats), tid: hamtat.tidsgransS * 1000, avbryt };
  await kapa(plats, { gront: tagning.gront, bild, bilderPerSekund: tagning.bilderPerSekund, led: kapled }, korning, async (nr, innehall) => {
    avbryt.throwIfAborted();
    const ett = kvar.get(nr)!;
    if (innehall === null) raknaIn(nr, 'hal');
    else {
      const film = tillFil(ett.klipp.id, innehall, 'video/mp4');
      if (ett.rad) raknaIn(nr, await fyllPa(ett, film));
      else {
        const nej = await sparaRaderna(val, underlag, nr, ett, film);
        if (nej === null) await laggUpp(val, underlag, ett.spar ? [ett.spar, film] : [film]);
        raknaIn(nr, nej);
      }
    }
    visa('klipper');
  });
  return { lage: 'klart' };
};
