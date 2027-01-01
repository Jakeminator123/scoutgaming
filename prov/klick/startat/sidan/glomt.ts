// Stegen för den som har glömt sitt lösenord, till ett fall i start.test.ts. Filen har inga egna prov. Efteråt har bolagets
// provkonto ett annat lösenord, och kontot har inga fler begäranden den kvarten: fallet ska ligga sist av dem som loggar in.
// Länkar och lösenord finns bara i minnet. Inget fel får visa dem, så antal och ja eller nej jämförs, aldrig texten.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as vila } from 'node:timers/promises';
import type { Page, Request } from 'playwright-core';
import type { OppenSida } from '../../webblasare.ts';
import { fyllHemligt, fyllOchSkicka, kaknamn, riktiga, type startaProvet } from './allt.ts';
import { tabbaTill } from './gra-studio.ts';
import { brister } from './lobbyn.ts';

type Provet = Pick<
  Awaited<ReturnType<typeof startaProvet>>, 'igang' | 'scout' | 'bolagets' | 'skicka' | 'loggaInMed' | 'kakaFor' | 'oppna' | 'framme'
>;

const [GLOMT, VALJ] = ['/logga-in/glomt', '/logga-in/valj-losenord'];
/** Inloggningen som den ser ut för den som kom från Provbolagets lobby. Fallet börjar här. */
const TILL = new URLSearchParams({ till: '/provbolaget' }).toString();
export const FRAN_LOBBYN = `/logga-in?${TILL}`;
const OKANT_NAMN = 'finns-inte@provbolaget.test';
const nyHemlighet = (): string => randomBytes(32).toString('base64url');

/** Telefon och dator. Den sista är den som stegen fortsätter i. */
async function felfri(sida: Page, vad: string): Promise<void> {
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual(await brister(sida), [], `${vad} i ${width}`);
  }
}

/** Koden ur brev nummer så många. Brevet går först efter svaret. */
async function kodenUr({ breven }: Provet['igang'], nummer: number): Promise<string> {
  const sist = Date.now() + 30_000;
  while (breven.length < nummer && Date.now() < sist) await vila(20);
  assert.equal(breven.length, nummer, 'antalet brev');
  return new URL(breven.at(-1)!.adress).searchParams.get('t')!;
}

/** Räknar var koden följer med, i varje begäran som sidan gör tills svaret hämtas. */
function foljKoden(sida: Page, kod: string): () => Promise<{ adress: number; huvud: number; kropp: number }> {
  const alla: Request[] = [];
  const spara = (begaran: Request): void => void alla.push(begaran);
  sida.on('request', spara);
  return async () => {
    sida.off('request', spara);
    const har = (delar: readonly (string | null)[]): boolean => delar.some((del) => del?.includes(kod));
    const huvuden = await Promise.all(alla.map((en) => en.allHeaders().catch(() => en.headers())));
    return {
      adress: alla.filter((en) => har([en.url()])).length,
      huvud: huvuden.filter((ett) => har(Object.values(ett))).length,
      kropp: alla.filter((en) => har([en.postData()])).length,
    };
  };
}

/** Playwrights eget fel skriver ut hela adressen. */
async function oppnaLanken(sida: Page, adress: string, kod: string): Promise<void> {
  const gick = await sida.goto(`${adress}${VALJ}?t=${kod}`).then(() => true, () => false);
  assert.ok(gick, 'Sidan med länken gick inte att öppna.');
}

/** Scouts konto inne i samma fönster, utan en inloggning till. Ett värde som inte går in får aldrig synas i felet. */
async function laggInKakan(sida: Page, kaka: string): Promise<void> {
  const [namn, varde] = kaka.split('=') as [string, string];
  // Kakan kräver https, och Chrome räknar localhost dit. Porten hör inte till en kaka.
  const gick = await sida.context().addCookies([{ name: namn, value: varde, url: 'https://localhost/', httpOnly: true, secure: true }]).then(() => true, () => false);
  assert.ok(gick, 'Kakan gick inte att lägga in.');
}

/** Båda fälten och Enter, två gånger i följd: det andra trycket får inte göra något. */
async function valjIFormularet(sida: Page, losenord: string): Promise<void> {
  const innehall = sida.getByRole('main');
  for (const etikett of ['Nytt lösenord', 'Upprepa lösenordet']) {
    const falt = innehall.getByLabel(etikett, { exact: true });
    await tabbaTill(sida, falt, etikett);
    await fyllHemligt(falt, losenord);
  }
  await sida.keyboard.press('Enter');
  await sida.keyboard.press('Enter');
}

/** Status, kroppen utan begärans id och vilka huvuden som följer med. Aldrig deras värden: en kaka är en hemlighet. */
async function lasSvar(svaret: Response): Promise<{ status: number; kropp: object; huvuden: string[] }> {
  const { begaran: _, ...kropp } = (await svaret.json()) as { begaran?: unknown };
  return { status: svaret.status, kropp, huvuden: [...new Set(svaret.headers.keys())].sort() };
}

/** Från inloggningen till ett nytt lösenord med bara tangentbordet, och samma dörrar över nätet. Fönstret står på FRAN_LOBBYN, och ingen är inne. */
export async function provaGlomt(oppen: OppenSida, prov: Provet): Promise<void> {
  const { igang, scout, bolagets, kakaFor, loggaInMed, oppna } = prov;
  const [scoutsKaka, aldreKaka] = await Promise.all([kakaFor(scout.namn, scout.losenord), kakaFor(bolagets.namn, bolagets.losenord)]);
  const forsta = await valjMedLanken(oppen, prov, scoutsKaka);
  // Det nya lösenordet loggar ut kontot överallt.
  assert.equal((await oppna('/spelbolag', aldreKaka)).utfall, '307 /logga-in?till=%2Fspelbolag');

  const [, [ersatt, sista]] = await Promise.all([loggaInOchIgen(oppen, prov, forsta), begarTillsTaket(prov)]);
  const { vald, forlorade } = await valjSamtidigt(prov, sista, [forsta.kod, ersatt]);
  const forsok = [bolagets.losenord, forsta.losenord, forlorade, vald].map(async (losenord) => (await loggaInMed(bolagets.namn, losenord)).status);
  assert.deepEqual(await Promise.all(forsok), [401, 401, 401, 200], 'det gamla, det förra, det som förlorade och det valda');
  // Inget annat konto är rört, och inget brev har gått till någon annan.
  assert.equal((await oppna('/chef', scoutsKaka)).utfall, '200');
  assert.equal(igang.breven.length, 3, 'antalet brev');
  assert.ok(igang.breven.every(({ till }) => till === bolagets.namn), 'ett brev gick till någon annan');
}

// I Chrome -------------------------------------------------------------------------------------------------------

type Anvand = { kod: string; losenord: string };
const delarna = (sida: Page) => {
  const innehall = sida.getByRole('main');
  const den = (roll: 'button' | 'link' | 'heading', namn: string) => innehall.getByRole(roll, { name: namn, exact: true });
  return {
    innehall,
    oppen: (namn: string): Promise<void> => den('button', namn).and(sida.locator(':enabled')).waitFor(),
    /** Formuläret är borta, så den som använder skärmläsare hör bara det som får fokus. */
    iFokus: (rubrik: string): Promise<void> => den('heading', rubrik).and(sida.locator(':focus')).waitFor(),
    async folj(namn: string): Promise<void> {
      await tabbaTill(sida, den('link', namn), namn);
      await sida.keyboard.press('Enter');
    },
  };
};

/** Begäran, brevet och valet. */
async function valjMedLanken({ sida, fel }: OppenSida, { igang, bolagets, framme }: Provet, scoutsKaka: string): Promise<Anvand> {
  const { innehall, oppen, iFokus, folj } = delarna(sida);
  await folj('Glömt lösenordet?');
  // Den som ångrar sig har kvar sin lobby.
  await framme(sida, `${GLOMT}?${TILL}`);
  assert.equal(await innehall.getByRole('link', { name: 'Till inloggningen' }).getAttribute('href'), `/logga-in?byt=ja&${TILL}`);
  await oppen('Skicka länk');
  await felfri(sida, 'begäran');
  await tabbaTill(sida, innehall.getByLabel('Användarnamn eller e-post'), 'namnet');
  await sida.keyboard.type(bolagets.namn);
  await sida.keyboard.press('Enter');
  await iFokus('Titta i din e-post');
  await innehall.getByText('Har kontot en e-postadress skickar vi en länk dit.').waitFor();
  await felfri(sida, 'beskedet');
  const kod = await kodenUr(igang, 1);

  await laggInKakan(sida, scoutsKaka);
  const raknat = foljKoden(sida, kod);
  await oppnaLanken(sida, igang.adress, kod);
  await framme(sida, VALJ);
  await oppen('Välj lösenord');
  await felfri(sida, 'valet');
  assert.ok(!(await innehall.innerHTML()).includes(kod), 'koden står på sidan');
  await valjIFormularet(sida, 'kort');
  await innehall.getByText('Lösenordet ska ha 8 till 128 tecken.').waitFor();
  const losenord = nyHemlighet();
  await valjIFormularet(sida, losenord);
  await iFokus('Lösenordet är valt');
  await felfri(sida, 'det valda');
  // Sidan själv, och ett enda val fast Enter trycktes två gånger. Det för korta skickades aldrig.
  assert.deepEqual(await raknat(), { adress: 1, huvud: 0, kropp: 1 });
  assert.deepEqual(riktiga(fel), []);
  return { kod, losenord };
}

/** In med det nya lösenordet, fast Scouts konto redan är inne i fönstret, och sedan samma länk en gång till. */
async function loggaInOchIgen({ sida, fel }: OppenSida, { igang, bolagets, framme }: Provet, { kod, losenord }: Anvand): Promise<void> {
  const { oppen, iFokus, folj } = delarna(sida);
  const raknat = foljKoden(sida, kod);
  await folj('Logga in');
  await framme(sida, '/logga-in?byt=ja');
  await fyllOchSkicka(sida, bolagets.namn, losenord);
  await framme(sida, '/spelbolag');
  assert.deepEqual(await kaknamn(sida), ['__Host-bolag', '__Host-scout']);
  assert.deepEqual(riktiga(fel), []);

  await oppnaLanken(sida, igang.adress, kod);
  await framme(sida, VALJ);
  await oppen('Välj lösenord');
  await valjIFormularet(sida, nyHemlighet());
  await iFokus('Länken gäller inte längre');
  await felfri(sida, 'den använda länken');
  assert.deepEqual(await raknat(), { adress: 1, huvud: 0, kropp: 1 });
  // Chrome skriver två rader om varje nej.
  const nekade = riktiga(fel);
  assert.ok(nekade.length === 2 && nekade.every((rad) => /\b404\b/.test(rad)), nekade.join('\n'));
}

// Över nätet -----------------------------------------------------------------------------------------------------

type Last = Awaited<ReturnType<typeof lasSvar>>;
/** Alla svaren är lika, och de är det väntade. */
function lika([forsta, ...resten]: readonly Last[], status: number, kropp: object): void {
  assert.deepEqual([forsta?.status, forsta?.kropp], [status, kropp]);
  for (const ett of resten) assert.deepEqual(ett, forsta);
}

/** Ett känt och ett okänt namn får samma svar hela vägen till taket, som är tre på en kvart. Kontot har redan frågat en gång. Ger koderna ur brev två och tre. */
async function begarTillsTaket({ igang, bolagets, skicka }: Provet): Promise<[string, string]> {
  const begar = (...namnen: string[]): Promise<Last[]> =>
    Promise.all(namnen.map(async (namn) => lasSvar(await skicka('/api/konto/nytt-losenord', { namn }))));
  lika(await begar(bolagets.namn, OKANT_NAMN), 200, { ok: true });
  const andra = await kodenUr(igang, 2);
  // De sista på en gång: båda namnen får ja tre gånger sammanlagt, och sedan samma nej.
  const sist = await begar(bolagets.namn, bolagets.namn, OKANT_NAMN, OKANT_NAMN, OKANT_NAMN);
  const [ja, nej] = [sist.filter(({ status }) => status === 200), sist.filter(({ status }) => status !== 200)];
  assert.deepEqual([sist.slice(0, 2), sist.slice(2)].map((svaren) => svaren.filter((ett) => nej.includes(ett)).length), [1, 1]);
  lika(ja, 200, { ok: true });
  lika(nej, 429, { kod: 'for_manga' });
  return [andra, await kodenUr(igang, 3)];
}

/** Två val samtidigt med den sista länken. Att den gäller visar också att den nekade begäran inte gjorde en länk till. */
async function valjSamtidigt({ skicka }: Provet, sista: string, slut: readonly string[]): Promise<{ vald: string; forlorade: string }> {
  const valj = async (nyckel: string, losenord: string): Promise<Last> => lasSvar(await skicka('/api/konto/valj-losenord', { nyckel, losenord }));
  const [a, b] = [nyHemlighet(), nyHemlighet()];
  const svaren = await Promise.all([valj(sista, a), valj(sista, b)]);
  assert.deepEqual(svaren.map(({ status }) => status).sort(), [200, 404], 'två samtidiga val med samma länk');
  // Använd, ersatt och påhittad: svaret säger aldrig vilket.
  const nej = await Promise.all([sista, ...slut, nyHemlighet()].map((nyckel) => valj(nyckel, nyHemlighet())));
  lika([...svaren.filter(({ status }) => status === 404), ...nej], 404, { kod: 'saknas' });
  return svaren[0].status === 200 ? { vald: a, forlorade: b } : { vald: b, forlorade: a };
}
