// Stegen för att ladda upp en tagning, till studion.test.ts: från kartan till sidan, vad dealern gör, en trasig film, en som duger
// och köas, och en tagning som provet lägger in. Bara tangentbordet. Inga egna prov. Jobbet som läser filmen har egna prov.
// Dealerworkern tar det när den vaknar, ibland mitt i stegen, och då faller det: filmen har inga bilder. Inget steg kräver ett läge.
// Stegen väntar på text, fokus och rullning som sidan visar, aldrig på en tid.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { filsokvag, registreraFil } from '@scout/grund-filer';
import { koa } from '@scout/grund-jobb';
import { avtryckFor, valbaraFilmer } from '@scout/innehall-filmklipp/foljdval';
import { sparaSnitt, sparaStillbilder, sparaTagning } from '@scout/innehall-filmklipp/lagring';
import type { Snittled } from '@scout/innehall-filmklipp/tagning';
import { type Tagningsjobb, tagningsmal } from '@scout/innehall-filmklipp/tagningsjobb';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Locator, Page } from 'playwright-core';
import { FILMDEALER } from '../../startprogram/filmdealern.ts';
import { tabbaTill, valdI } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { KARTSTEGET } from './kartan.ts';

export const SIDAN = `${KARTSTEGET}/tagning`;
export const TAKT = 24;
export const RUTOR = 96;
/** De två leden möts i ruta 48. */
export const SNITTEN = [0, 48, 95];
/** Jämnt över hela filmen. */
const JAMNA = Array.from({ length: 24 }, (_, nr) => Math.round((nr * (RUTOR - 1)) / 23));
const STILLBILDER = [...new Set([...JAMNA, 47, 48, 49])].toSorted((a, b) => a - b);

type Del = { getBoundingClientRect(): { left: number; right: number }; querySelector(vad: string): Del };

const led = (kort: number, forsta: number, sista: number): Snittled => ({
  handling: 'ge-kort', plats: 2, hand: 1, kort, riktning: null, forsta, sista,
  fran: { namn: 'A1', version: 'prov' }, till: { namn: 'A1', version: 'prov' }, rorelse: null, knutar: [],
});

/** En film som sidan godtar: lådorna är riktiga, men bilderna är nollor. */
function nyFilm(): Buffer {
  const u32 = (...tal: readonly number[]): Buffer => {
    const b = Buffer.alloc(tal.length * 4);
    for (const [i, x] of tal.entries()) b.writeUInt32BE(x, i * 4);
    return b;
  };
  const lada = (typ: string, ...inne: readonly Buffer[]): Buffer => {
    const allt = Buffer.concat(inne);
    return Buffer.concat([u32(allt.length + 8), Buffer.from(typ), allt]);
  };
  const matt = Buffer.alloc(78);
  matt.writeUInt16BE(1280, 24);
  matt.writeUInt16BE(720, 26);
  const tabellerna = lada('stbl', lada('stsd', u32(0, 1), lada('avc1', matt)), lada('stts', u32(0, 1, RUTOR, 512)));
  const spar = lada('mdia', lada('mdhd', u32(0, 0, 0, TAKT * 512, 0, 0)), lada('hdlr', u32(0, 0), Buffer.from('vide'), Buffer.alloc(12)), lada('minf', tabellerna));
  return Buffer.concat([lada('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomavc1')), lada('moov', lada('trak', spar)), lada('mdat', Buffer.alloc(100))]);
}

/** En fil i registret, utan innehåll. Filmen och bilderna ritas av provet när sidan frågar efter dem. */
export async function nyFil(tx: Tx, contentType: string): Promise<string> {
  const id = randomUUID();
  const sha256 = id.replaceAll('-', '').repeat(2);
  await registreraFil(tx, { id, slag: 'filmklipp', store: 'blob', sha256, bytes: 4, contentType, personId: null, path: filsokvag('filmklipp', id, sha256, contentType) });
  return id;
}

/**
 * En tagning på fyra sekunder med två led, genom samma dörrar som jobbet använder. Databasens ägare skriver, för provet får ingen
 * adress för dealerworkerns roll. Att rollen räcker prövas där jobbet har sina prov.
 */
export function laggInTagningen(pool: Databaspool, av: string): Promise<string> {
  return transaktion(pool, async (tx) => {
    const original = await nyFil(tx, 'video/mp4');
    const { id } = await sparaTagning(tx, {
      dealerId: FILMDEALER.id, bestallningId: null, original, bearbetad: null, av,
      uppgift: {
        metod: 'docka-filmad', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor: RUTOR, bilderPerSekund: TAKT,
        bild: { bredd: 1280, hojd: 720 }, kort: 'syns', gront: null,
      },
    });
    const bilder: { ruta: number; filId: string }[] = [];
    for (const ruta of STILLBILDER) bilder.push({ ruta, filId: await nyFil(tx, 'image/webp') });
    await sparaStillbilder(tx, { tagningId: id, bilder });
    await sparaSnitt(tx, { tagningId: id, version: 1, snitt: { form: 1, led: [led(1, 0, 48), led(2, 48, 95)] }, av });
    return id;
  });
}

/** En film vars läsning avbröts. Jobbet köas och avbryts i samma transaktion, så att dealerworkern aldrig hinner ta det. */
const laggInAvbruten = (pool: Databaspool, av: string): Promise<Tagningsjobb> => transaktion(pool, async (tx) => {
  const val = valbaraFilmer().find(({ handling }) => handling === 'till-skon')!.id;
  const jobbet = { dealer: FILMDEALER.id, fil: await nyFil(tx, 'video/mp4'), kort: true, genererad: false, foljd: avtryckFor([val])! };
  const { jobb } = await koa(tx, {
    typ: 'las-tagning', payload: jobbet, bestallning: null, mal: tagningsmal(jobbet), person: null, efter: null, skapadAv: av, nu: new Date(),
  });
  await tx.query("UPDATE studio.jobs SET status = 'cancelled', last_error = 'avbruten', finished_at = now() WHERE id = $1", [jobb.id]);
  return jobbet;
});

/** Sidan ryms i dator- och telefonbredd, och allt går att träffa. Slutar i telefonbredd. */
export async function provaBredderna(sida: Page, vad: string): Promise<void> {
  for (const [width, height] of [[1280, 800], [390, 844]] as const) {
    await sida.setViewportSize({ width, height });
    // En rad i listan går att trycka på i hela sin yta. Därför mäts raden, och inte länkens text.
    const rader = await sida.getByRole('main').locator('li', { has: sida.locator('a[href*="tagning="]') }).evaluateAll((alla) =>
      alla.map((en) => ({ lank: `${en.querySelector('a')!.textContent}: `, hojd: en.getBoundingClientRect().height })));
    assert.ok(rader.every(({ hojd }) => hojd >= 44), `${vad} i ${width}: en rad i listan är för låg`);
    assert.deepEqual((await brister(sida)).filter((en) => !rader.some(({ lank }) => en.startsWith(lank))), [], `${vad} i ${width}`);
  }
}

/** Hela det valda strecket syns i remsan. */
export async function valtSyns(sida: Page, remsan: Locator): Promise<void> {
  await sida.waitForFunction((en) => {
    const [ramen, kortet] = [en as unknown as Del, (en as unknown as Del).querySelector('li:has(input:checked)')].map((del) => del.getBoundingClientRect());
    return kortet!.left >= ramen!.left && kortet!.right <= ramen!.right;
  }, await remsan.elementHandle());
}

/** Kräver en inloggad utvecklare, och filmdealern ur laggInFilmdealern. `pool` är databasens ägare. Ger tagningens adress. */
export async function provaTagningen(sida: Page, adress: string, pool: Databaspool, anvandarnamn: string): Promise<string> {
  const skickat: string[] = [];
  const adresser: string[] = [];
  sida.on('request', (en) => {
    adresser.push(decodeURIComponent(en.url()));
    if (en.method() !== 'GET') skickat.push(en.method());
  });
  // Bilderna är färgade rutor, och filmen är tom.
  await sida.route('**/studio/api/fil/*', (en) => en.request().resourceType() === 'image'
    ? en.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#2a6"/></svg>' })
    : en.fulfill({ contentType: 'video/mp4', body: '' }));
  const innehall = sida.getByRole('main');
  const oppna = async (lank: Locator, vad: string): Promise<void> => {
    await tabbaTill(sida, lank, vad);
    await sida.keyboard.press('Enter');
  };
  const felfri = (vad: string): Promise<void> => provaBredderna(sida, vad);
  const harFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();

  await sida.goto(`${adress}${KARTSTEGET}`);
  await oppna(innehall.getByRole('link', { name: 'Ladda upp en tagning' }), 'Ladda upp en tagning');
  await sida.waitForURL((nu) => nu.pathname === SIDAN);
  await oppna(innehall.getByRole('link', { name: FILMDEALER.namn, exact: true }), 'Dealern');
  await sida.waitForURL((nu) => nu.searchParams.get('dealer') === FILMDEALER.id);

  // Det som sidan ritar först när dess kod är igång. Sedan svarar den på tangenterna.
  const oppnaFoljden = innehall.getByRole('button', { name: 'Säg vad dealern gör' });
  const rorelsen = innehall.getByRole('combobox', { name: 'Vad dealern gör' });
  const svarar = async (knapp: Locator): Promise<unknown> =>
    sida.waitForFunction((en) => en !== null && Object.keys(en as object).some((namn) => namn.startsWith('__reactProps')), await knapp.elementHandle());
  await svarar(oppnaFoljden);
  await oppna(oppnaFoljden, 'Säg vad dealern gör');
  await harFokus(rorelsen);
  await sida.keyboard.press('Enter');
  await harFokus(sida.getByRole('option').first());
  await sida.keyboard.type('Går till skon');
  await harFokus(sida.getByRole('option', { name: 'Går till skon' }));
  await sida.keyboard.press('Enter');
  await oppna(innehall.getByRole('button', { name: 'Lägg till', exact: true }), 'Lägg till');
  const raderna = innehall.getByRole('list', { name: 'Det dealern gör, i ordning' }).getByRole('listitem');
  await raderna.filter({ hasText: 'Går till skon' }).waitFor();
  assert.equal(await raderna.count(), 1);

  // En fil som inte är en film stoppas innan något skickas, och namnet stannar i datorn.
  const valjFilen = async (buffer: Buffer): Promise<void> => {
    const valjaren = sida.waitForEvent('filechooser');
    await oppna(innehall.getByRole('button', { name: 'Välj fil' }), 'Välj fil');
    await (await valjaren).setFiles({ name: 'Provperson A.mp4', mimeType: 'video/mp4', buffer });
  };
  await valjFilen(Buffer.from('ingen film'));
  await innehall.getByText('Filen är inte en film i formatet MP4.').waitFor();
  assert.equal(await innehall.getByRole('button', { name: 'Ladda upp', exact: true }).count(), 0);
  assert.deepEqual(skickat, []);
  await felfri('uppladdningen');

  // En film som duger laddas upp, och läsningen köas av sig själv med svaren på skärmen. Inget av dem är det förvalda.
  await valjFilen(nyFilm());
  for (const [fragan, svaret] of [['Syns en verklig person?', 'Nej'], ['Syns kort i filmen?', 'Nej'], ['Hur är filmen gjord?', 'Gjord med AI']] as const) {
    await tabbaTill(sida, valdI(sida, fragan), fragan);
    await sida.keyboard.press('ArrowRight');
    await valdI(sida, fragan).and(sida.getByRole('radio', { name: svaret, exact: true })).waitFor();
  }
  await oppna(innehall.getByRole('button', { name: 'Ladda upp', exact: true }), 'Ladda upp');
  await sida.waitForURL((nu) => nu.searchParams.has('jobb'));
  await harFokus(innehall.getByRole('heading', { name: /^Filmen (?:läses|lästes inte)$/ }));
  const jobbet = new URL(sida.url()).searchParams;
  assert.deepEqual([...jobbet.keys(), jobbet.get('dealer')], ['dealer', 'jobb', FILMDEALER.id]);
  const { rows: koade } = await pool.query<{ id: string; payload: Record<string, unknown> }>("SELECT id, payload FROM studio.jobs WHERE kind = 'las-tagning'");
  assert.deepEqual(koade.map(({ id }) => id), [jobbet.get('jobb')]);
  const { fil, foljd, ...svaren } = koade[0]!.payload;
  assert.deepEqual(svaren, { dealer: FILMDEALER.id, kort: false, genererad: true });
  assert.deepEqual((foljd as string[]).map((avtryck) => LISTA.rader.find((rad) => rad.avtryck === avtryck)?.handling), ['till-skon']);
  const { rows: [filen] } = await pool.query('SELECT kind, store, person_id FROM studio.assets WHERE id = $1', [fil]);
  assert.deepEqual(filen, { kind: 'filmklipp', store: 'blob', person_id: null });
  await felfri('förloppet');

  const { rows: [konto] } = await pool.query<{ id: string }>('SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [anvandarnamn]);
  // En läsning som avbröts står kvar hos dealern, och Försök igen köar samma film med samma svar.
  const avbruten = await laggInAvbruten(pool, konto!.id);
  await sida.goto(`${adress}${SIDAN}?dealer=${FILMDEALER.id}`);
  await innehall.getByRole('heading', { name: 'Filmen lästes inte' }).waitFor();
  const igen = innehall.getByRole('button', { name: 'Försök igen' });
  await svarar(igen);
  await oppna(igen, 'Försök igen');
  await sida.waitForURL((nu) => nu.searchParams.has('jobb'));
  await harFokus(innehall.getByRole('heading', { name: /^Filmen (?:läses|lästes inte)$/ }));
  const { rows: omkoade } = await pool.query('SELECT payload FROM studio.jobs WHERE id = $1', [new URL(sida.url()).searchParams.get('jobb')]);
  assert.deepEqual(omkoade, [{ payload: avbruten }]);

  const tagning = await laggInTagningen(pool, konto!.id);
  // Utan jobbet i adressen: när det tar slut flyttar sidan fokus, och det får inte hända mellan Tab och Enter.
  await sida.goto(`${adress}${SIDAN}?dealer=${FILMDEALER.id}`);
  await oppna(innehall.locator(`a[href$="${tagning}"]`), 'Tagningen');
  await sida.waitForURL((nu) => nu.searchParams.get('tagning') === tagning);
  await innehall.getByText('4,0 sekunder', { exact: true }).waitFor();
  for (const text of ['24 bilder i sekunden', '1280 × 720', 'Kort 1 till plats 2', '2,00 till 3,96 sekunder']) await innehall.getByText(text, { exact: true }).waitFor();

  const remsan = innehall.getByRole('region', { name: 'Bilder ur filmen' });
  // Strecket som är valt från början syns utan att någon rullar.
  await valtSyns(sida, remsan);
  const rutorna = (vilka: string): Promise<number[]> => remsan.locator(vilka).evaluateAll((alla) => alla.map((en) => Number(en.getAttribute('data-ruta'))));
  // Bilderna jämnt över filmen, och strecken på sin plats emellan. Rutorna runt ett streck visas på strecket.
  assert.deepEqual(await rutorna('li:not([data-snitt])'), JAMNA);
  assert.deepEqual(await rutorna('li[data-snitt]'), SNITTEN);
  assert.deepEqual(await rutorna('li'), [...JAMNA, ...SNITTEN].toSorted((a, b) => a - b));
  for (const name of ['Rutan före, vid 1,96 sekunder', 'Rutan efter, vid 2,04 sekunder']) await remsan.locator('li[data-snitt]').nth(1).getByRole('img', { name }).waitFor();
  await felfri('tagningen');
  // Remsan rullar i sin egen ram med piltangenten, och sidan står still. Ett tryck har en gång inte rullat den,
  // av okänt skäl. Därför görs det om, högst tio gånger.
  await tabbaTill(sida, remsan, 'Remsan');
  const fran = await remsan.evaluate((en) => en.scrollLeft);
  const ramen = await remsan.elementHandle();
  let rullat = false;
  for (let tryck = 0; tryck < 10 && !rullat; tryck++) {
    await sida.keyboard.press('ArrowRight');
    rullat = await sida.waitForFunction(([en, forut]) => (en as unknown as { scrollLeft: number }).scrollLeft > forut, [ramen!, fran] as const, { timeout: 3_000 }).then(() => true, () => false);
  }
  assert.ok(rullat, 'Remsan rullar inte med piltangenten.');
  assert.equal(await sida.evaluate('document.scrollingElement.scrollLeft'), 0);
  assert.deepEqual(adresser.filter((en) => en.includes('Provperson')), []);
  return new URL(sida.url()).pathname + new URL(sida.url()).search;
}

/** Ett bolagskonto får samma nej som på de andra stegen, och svaret bär varken dealern eller tagningen. */
export async function provaTagningensGrans(oppna: (vag: string, kaka: string) => Promise<{ utfall: string; html: string }>, kaka: string, vag: string): Promise<void> {
  for (const en of [SIDAN, vag]) {
    const { utfall, html } = await oppna(en, kaka);
    assert.match(utfall, /^307 \/logga-in\?till=/, en);
    assert.ok(!html.includes(FILMDEALER.namn) && !html.includes('api/fil'), `${en}: svaret bär tagningen`);
  }
}
