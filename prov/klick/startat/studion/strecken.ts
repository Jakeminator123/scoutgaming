// Stegen för att flytta ett streck och radera en tagning, till studion.test.ts: ett rött hopp, flytten till grönt, skarven, frågan när
// sidan lämnas, sparat och omladdat, nejet med klippets namn, och raderingen. Bara tangentbordet. Inga egna prov. Filmen görs i
// Chrome och läggs aldrig i Git.
// Stegen väntar på text, fokus och det som sidan har mätt, aldrig på en tid.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { lasSnitt, lasStillbilder, lasTagning } from '@scout/innehall-filmklipp/lagring';
import type { Locator, Page } from 'playwright-core';
import { FILMDEALER } from '../../startprogram/filmdealern.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { laggInTagningen, nyFil, provaBredderna, RUTOR, SIDAN, SNITTEN, TAKT, valtSyns } from './tagningen.ts';

// Filmen ----------------------------------------------------------------------------------------------------------------

/** Bilden byter färg efter den här rutan. Strecket på ruta 48 visar 47 och 49, och det gör också 49 (48 och 50). Först på 50 är hoppet borta. */
const SISTA_FORE = 48;
const [BREDD, HOJD] = [320, 180];
const FARGER = ['rgb(60,60,90)', 'rgb(90,60,60)'] as const;
/** Rutans nummer står som sju små fält i bilden, så att provet kan läsa vilken ruta som visas. */
const ritaFilmen = `(async () => {
  const duk = Object.assign(document.createElement('canvas'), { width: ${BREDD}, height: ${HOJD} });
  const pensel = duk.getContext('2d');
  const bilder = [];
  for (let ruta = 0; ruta < ${RUTOR}; ruta++) {
    pensel.fillStyle = ruta <= ${SISTA_FORE} ? '${FARGER[0]}' : '${FARGER[1]}';
    pensel.fillRect(0, 0, ${BREDD}, ${HOJD});
    for (let nr = 0; nr < 7; nr++) {
      pensel.fillStyle = (ruta >> nr) & 1 ? 'white' : 'black';
      pensel.fillRect(8 + nr * 16, 8, 8, 8);
    }
    const bild = await new Promise((klar) => duk.toBlob(klar, 'image/webp', 0.8));
    bilder.push(btoa(String.fromCharCode(...new Uint8Array(await bild.arrayBuffer()))));
  }
  return bilder;
})()`;

type Yta = { width: number; height: number; getContext(vad: '2d', val: object): { drawImage(...allt: unknown[]): void; getImageData(...matt: number[]): { data: ArrayLike<number> } } };
/** Rutan som en bild eller film på sidan visar just nu. */
const visadRuta = (en: Locator): Promise<number> => en.evaluate((visad, [bredd, hojd]) => {
  const duk = Object.assign((globalThis as unknown as { document: { createElement(vad: 'canvas'): Yta } }).document.createElement('canvas'), { width: bredd, height: hojd });
  const pensel = duk.getContext('2d', { willReadFrequently: true });
  pensel.drawImage(visad, 0, 0, bredd, hojd);
  // Mitt i varje fält.
  return Array.from({ length: 7 }, (_, nr) => (pensel.getImageData(12 + nr * 16, 12, 1, 1).data[0]! > 128 ? 2 ** nr : 0)).reduce((summa, varde) => summa + varde, 0);
}, [BREDD, HOJD] as const);

const tal = (varde: number, byte: number): Buffer => {
  const ut = Buffer.alloc(byte);
  ut.writeUIntBE(varde, 0, byte);
  return ut;
};
/** En del av en WebM: id:t, längden i åtta byte och innehållet. */
const del = (id: string, ...inne: readonly Buffer[]): Buffer => {
  const allt = Buffer.concat(inne);
  return Buffer.concat([Buffer.from(id, 'hex'), tal(1, 1), tal(0, 1), tal(allt.length, 6), allt]);
};
/** Bilderna som en film där varje ruta är en egen bild, så att den går att söka i. Blocket VP8 i en WebP är en hel ruta. */
function somWebm(bilder: readonly Buffer[]): Buffer {
  const rutorna = bilder.map((webp, nr) => {
    const block = webp.indexOf('VP8 ', 12, 'latin1');
    assert.ok(block > 0, 'Chrome gav ingen bild i VP8.');
    const vp8 = webp.subarray(block + 8, block + 8 + webp.readUInt32LE(block + 4));
    return del('a3', tal(0x81, 1), tal(Math.round((nr * 1000) / TAKT), 2), tal(0x80, 1), vp8);
  });
  const langd = Buffer.alloc(8);
  langd.writeDoubleBE((bilder.length * 1000) / TAKT);
  return Buffer.concat([
    del('1a45dfa3', del('4286', tal(1, 1)), del('42f7', tal(1, 1)), del('42f2', tal(4, 1)), del('42f3', tal(8, 1)), del('4282', Buffer.from('webm')), del('4287', tal(2, 1)), del('4285', tal(2, 1))),
    del(
      '18538067',
      del('1549a966', del('2ad7b1', tal(1_000_000, 3)), del('4489', langd), del('4d80', Buffer.from('prov')), del('5741', Buffer.from('prov'))),
      del('1654ae6b', del('ae', del('d7', tal(1, 1)), del('73c5', tal(1, 1)), del('83', tal(1, 1)), del('86', Buffer.from('V_VP8')), del('e0', del('b0', tal(BREDD, 2)), del('ba', tal(HOJD, 2))))),
      del('1f43b675', del('e7', tal(0, 1)), ...rutorna),
    ),
  ]);
}

// Stegen ----------------------------------------------------------------------------------------------------------------

/** Ett klipp ur tagningens första del. Det finns ingen dörr som sparar klipp än. */
async function laggInKlippet(pool: Databaspool, tagningId: string, original: string): Promise<string> {
  const id = randomUUID();
  await transaktion(pool, async (tx) => tx.query(
    `INSERT INTO studio.film_clips (id, dealer_id, action, seat, hand, card, start_anchor, start_anchor_version, end_anchor, end_anchor_version, original_asset_id,
       first_frame, last_frame, method, frames, fps, camera, table_shape, crop, transparency, generation, film_asset_id, take_id, cut_version, cut_position)
     VALUES ($1, $2, 'ge-kort', 2, 1, 1, 'A1', 'prov', 'A1', 'prov', $3, 0, 48, 'docka-filmad', 49, ${TAKT}, 'kamera-1', 'halvcirkel', '{}', 'mask', 'prov-1', $4, $5, 1, 1)`,
    [id, FILMDEALER.id, original, await nyFil(tx, 'video/mp4'), tagningId],
  ));
  return id;
}

/** Servern nekar raderingen medan klippet finns, och då skriver Chrome en rad i konsolen. Allt annat i den är ett fel. */
export const utanNekadRadering = (rader: readonly string[]): string[] => rader.filter((rad) => !/\/studio\/api\/tagningar\/[0-9a-f-]{36}\/radera: .*409/.test(rad));

/** Kräver en inloggad utvecklare, och filmdealern ur laggInFilmdealern. `pool` är databasens ägare. */
export async function provaStrecken(sida: Page, adress: string, pool: Databaspool, anvandarnamn: string, konsolen: () => readonly string[]): Promise<void> {
  const { rows: [konto] } = await pool.query<{ id: string }>('SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [anvandarnamn]);
  const id = await laggInTagningen(pool, konto!.id);
  const { original } = (await lasTagning(pool, { id, dealerId: FILMDEALER.id }))!;
  const stillbilder = new Map((await lasStillbilder(pool, id)).map(({ ruta, filId }) => [filId, ruta]));
  const film = somWebm((await sida.evaluate<string[]>(ritaFilmen)).map((bild) => Buffer.from(bild, 'base64')));

  await sida.route('**/studio/api/fil/*', async (en) => {
    const fil = new URL(en.request().url()).pathname.split('/').at(-1)!;
    if (fil !== original) {
      const farg = FARGER[(stillbilder.get(fil) ?? 0) <= SISTA_FORE ? 0 : 1];
      return en.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${BREDD}" height="${HOJD}"><rect width="${BREDD}" height="${HOJD}" fill="${farg}"/></svg>` });
    }
    const [, forsta = '0', sista = ''] = /^bytes=(\d+)-(\d*)$/.exec((await en.request().headerValue('range')) ?? '') ?? [];
    const till = sista === '' ? film.length - 1 : Number(sista);
    return en.fulfill({
      status: 206, contentType: 'video/webm', body: film.subarray(Number(forsta), till + 1),
      headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${forsta}-${till}/${film.length}` },
    });
  });
  const raderingar: string[] = [];
  sida.on('request', (en) => {
    if (en.url().endsWith('/radera')) raderingar.push(new URL(en.url()).pathname);
  });

  // Stannar alltid på sidan. Frågar den en gång för mycket laddas den alltså inte om, och stegen efter faller.
  const fragor: string[] = [];
  sida.on('dialog', (en) => {
    fragor.push(en.type());
    void en.dismiss();
  });

  const innehall = sida.getByRole('main');
  const remsan = innehall.getByRole('region', { name: 'Bilder ur filmen' });
  const strecken = remsan.locator('li[data-snitt]');
  const knappen = (name: string): Locator => innehall.getByRole('button', { name, exact: true });
  const harFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();
  const tryck = async (en: Locator, vad: string): Promise<void> => {
    await tabbaTill(sida, en, vad);
    await sida.keyboard.press('Enter');
  };
  const igang = async (): Promise<void> => {
    await sida.waitForFunction((knapp) => knapp !== null && Object.keys(knapp as object).some((namn) => namn.startsWith('__reactProps')), await knappen('Spela skarven').elementHandle());
  };
  const felfri = (vad: string): Promise<void> => provaBredderna(sida, vad);
  /** Strecket i mitten, när sidan har mätt det på nytt. */
  const mitten = async (ruta: number, farg: 'rott' | 'gront', ord: RegExp): Promise<void> => {
    await remsan.locator(`li[data-snitt][data-ruta="${ruta}"][data-hopp="${farg}"]`).filter({ hasText: ord }).waitFor();
  };

  // Ett rött hopp, ur stillbilderna. Vid filmens kanter finns inget hopp.
  const tagningen = `${adress}${SIDAN}?dealer=${FILMDEALER.id}&tagning=${id}`;
  await sida.goto(tagningen);
  await mitten(48, 'rott', /Stort hopp \d+,\d\d/);
  assert.deepEqual(await strecken.evaluateAll((alla) => alla.map((en) => Number(en.getAttribute('data-ruta')))), SNITTEN);
  await strecken.nth(0).getByText('Filmen börjar här').waitFor();
  await strecken.nth(2).getByText('Filmen slutar här').waitFor();
  await igang();

  // Piltangenten väljer streck. Ett steg räcker inte, och två gör hoppet grönt. Nu kommer bilderna ur filmen, och rätt rutor.
  await tabbaTill(sida, strecken.nth(1).getByRole('radio'), 'Strecket');
  await sida.keyboard.press('ArrowRight');
  await innehall.getByRole('heading', { name: 'Streck 3 av 3, vid 3,96 sekunder' }).waitFor();
  await sida.keyboard.press('ArrowLeft');
  await innehall.getByRole('heading', { name: 'Streck 2 av 3, vid 2,00 sekunder' }).waitFor();
  await tryck(knappen('En ruta framåt'), 'En ruta framåt');
  await mitten(49, 'rott', /Stort hopp/);
  await sida.keyboard.press('Enter');
  await mitten(50, 'gront', /Litet hopp/);
  await harFokus(knappen('En ruta framåt'));
  // En sekund bakåt och en framåt är samma ruta igen, och remsan följer med.
  await tryck(knappen('En sekund bakåt'), 'En sekund bakåt');
  await innehall.getByRole('heading', { name: 'Streck 2 av 3, vid 1,08 sekunder' }).waitFor();
  await valtSyns(sida, remsan);
  await tryck(knappen('En sekund framåt'), 'En sekund framåt');
  await mitten(50, 'gront', /Litet hopp/);
  const bilderna = strecken.nth(1).getByRole('img');
  assert.deepEqual([await visadRuta(bilderna.nth(0)), await visadRuta(bilderna.nth(1))], [49, 51]);
  await innehall.getByText('1 streck är flyttat. Det är inte sparat än.').waitFor();

  // Skarven spelas där strecket står, också osparat: en sekund före och en efter.
  await tabbaTill(sida, knappen('Spela skarven'), 'Spela skarven');
  await sida.evaluate(`{
    const ramen = document.querySelector('[data-skarv]');
    globalThis.skarven = [];
    new MutationObserver(() => globalThis.skarven.push(ramen.dataset.skarv)).observe(ramen, { attributeFilter: ['data-skarv'] });
  }`);
  await sida.keyboard.press('Enter');
  await innehall.locator('[data-skarv="klar"]').waitFor();
  assert.deepEqual(await sida.evaluate('globalThis.skarven'), ['hamtar', 'fore', 'efter', 'klar']);
  // En långsam dator kan hoppa över någon ruta. Den sista är ändå omkring en sekund efter strecket.
  const sist = await visadRuta(innehall.locator('[data-skarv] video:not([aria-hidden="true"])'));
  assert.ok(sist >= 51 + TAKT - 1 && sist <= 51 + TAKT + 6, `skarven slutade på ruta ${sist}`);
  await felfri('strecken');
  // Nu är fönstret smalare än när sidan öppnades. Strecket har följt med.
  await valtSyns(sida, remsan);

  // Lämnas sidan med ett flyttat streck frågar webbläsaren först, och ett nej låter strecket stå kvar.
  const fragan = sida.waitForEvent('dialog');
  await tryck(innehall.getByRole('link', { name: 'Ladda upp en till' }), 'Ladda upp en till');
  await fragan;
  await innehall.getByText('1 streck är flyttat. Det är inte sparat än.').waitFor();

  // Sparat är en ny version. Den gamla finns kvar, och fokus och det valda strecket likaså.
  await tryck(knappen('Spara strecken'), 'Spara strecken');
  await innehall.getByText('Strecken är sparade.').waitFor();
  await harFokus(knappen('Spara strecken'));
  const leden = async (version?: number): Promise<unknown> => (await lasSnitt(pool, { tagningId: id, ...(version !== undefined && { version }) }))?.snitt.led.map(({ forsta, sista }) => [forsta, sista]);
  assert.deepEqual([await leden(1), await leden()], [[[0, 48], [48, 95]], [[0, 50], [50, 95]]]);
  await sida.reload();
  await mitten(50, 'gront', /Litet hopp/);
  await innehall.getByText('2,08 till 3,96 sekunder', { exact: true }).waitFor();
  assert.deepEqual(fragor, ['beforeunload']);

  // Ett klipp som kom till efter att sidan ritades nekar raderingen på servern, och rutan säger vilket.
  const klipp = await laggInKlippet(pool, id, original);
  await igang();
  const [rutan, nejet] = [sida.getByRole('alertdialog'), sida.getByRole('dialog', { name: 'Tagningen går inte att radera' })];
  const raderaknappen = knappen('Radera tagningen');
  await tryck(innehall.getByText('Mer', { exact: true }), 'Mer');
  await tryck(raderaknappen, 'Radera tagningen');
  await rutan.getByText('Filmen försvinner, och dockans film om den finns.').waitFor();
  await harFokus(rutan.getByRole('button', { name: 'Avbryt' }));
  assert.deepEqual(konsolen(), []);
  await tryck(rutan.getByRole('button', { name: 'Radera', exact: true }), 'Radera');
  await nejet.getByText('Kort 1 till plats 2', { exact: true }).waitFor();
  assert.equal(await rutan.count(), 0);
  await felfri('nejet');
  await sida.keyboard.press('Escape');
  await harFokus(raderaknappen);
  // Nu vet sidan om klippet, och då finns inget ja att trycka på.
  await sida.reload();
  await igang();
  await tryck(innehall.getByText('Mer', { exact: true }), 'Mer');
  await tryck(raderaknappen, 'Radera tagningen');
  await nejet.getByText('Del 1 i filmen').waitFor();
  assert.equal(await rutan.count() + await nejet.getByRole('button', { name: 'Radera' }).count(), 0);
  assert.equal(raderingar.length, 1);

  // Utan klippet går den, och två tryck är en fråga. Filmen och bilderna är begärda bort, och tagningen är borta ur listan.
  await pool.query(
    "INSERT INTO studio.clip_choices (dealer_id, clip_id, sha256, choice, removed_at, removed_by) SELECT dealer_id, id, repeat('ab', 32), 'bortvald', now(), $2 FROM studio.film_clips WHERE id = $1",
    [klipp, konto!.id]);
  await sida.reload();
  await igang();
  await tryck(innehall.getByText('Mer', { exact: true }), 'Mer');
  await tryck(raderaknappen, 'Radera tagningen');
  await tryck(rutan.getByRole('button', { name: 'Radera', exact: true }), 'Radera');
  await sida.keyboard.press('Enter');
  await harFokus(innehall.getByText('Tagningen är raderad.'));
  await sida.waitForURL((nu) => nu.searchParams.get('dealer') === FILMDEALER.id && !nu.searchParams.has('tagning'));
  assert.equal(raderingar.length, 2);
  assert.equal(await innehall.locator(`a[href*="${id}"]`).count(), 0);
  await felfri('efter raderingen');
  const { rows: [kvar] } = await pool.query('SELECT count(*)::int AS antal FROM studio.assets WHERE id = ANY($1::uuid[]) AND delete_requested_at IS NULL', [[original, ...stillbilder.keys()]]);
  assert.deepEqual(kvar, { antal: 0 });
  await sida.goto(tagningen);
  await innehall.getByText('Tagningen finns inte', { exact: true }).waitFor();
}
