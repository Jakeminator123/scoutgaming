// Stegen för klippen ur en tagning, till dealern.test.ts: Gör klippen på tagningens sida, det nya klippet på kartan, filmen som spelas
// eller säger varför den inte går, och Gör om som leder tillbaka. Bara tangentbordet. Inga egna prov. Ingen FFmpeg: provet lägger själv
// in tagningen och ett färdigt klipp, vars film inte går att spela. Att klippen verkligen görs prövas i ../film/kapa-tagning.test.ts.
// Dealerworkern tar jobbet när den vaknar, ibland mitt i stegen, och då faller det: filmen finns inte i lagret. Inget steg kräver ett
// läge, och inget väntar på en tid.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import { kapgeneration } from '@scout/innehall-filmklipp/generation';
import { sparaSnitt, sparaTagning, sparaTagningensKlipp } from '@scout/innehall-filmklipp/lagring';
import type { Snittled } from '@scout/innehall-filmklipp/tagning';
import type { Locator, Page } from 'playwright-core';
import { laggTillPublika } from '../../startprogram/filerna.ts';
import { FILMDEALER } from '../../startprogram/filmdealern.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { KARTSTEGET } from './kartan.ts';
import { nyFil, provaBredderna, RUTOR, SIDAN, TAKT } from './tagningen.ts';

/** Kortet i den första rutan på kartan, och ett till. Bara det första har ett klipp. */
const led = (kort: number, forsta: number, sista: number): Snittled => ({
  handling: 'ge-kort', plats: 1, hand: 1, kort, riktning: null, forsta, sista,
  fran: { namn: 'A1', version: 'prov' }, till: { namn: 'A1', version: 'prov' }, rorelse: null, knutar: [],
});
const DELEN = led(1, 0, 48);
const RUTAN = `${DELEN.handling}.p${DELEN.plats}.h${DELEN.hand}.k${DELEN.kort}`;

/** En fil i det publika lagret, så som dealerworkern lägger den. */
function publikFil(innehall: Buffer, contentType: string): { fil: Fil; innehall: Buffer } {
  const [id, sha256] = [randomUUID(), createHash('sha256').update(innehall).digest('hex')];
  const path = filsokvag('filmklipp', id, sha256, contentType);
  return { innehall, fil: { id, slag: 'filmklipp', store: 'public', path, sha256, bytes: Math.max(innehall.length, 1), contentType, personId: null } };
}

/**
 * En grön tagning med två delar, och klippet ur den första. Dess film är tom: då säger kartan varför den inte går innan bordet är byggt,
 * och stegen slipper vänta på det. Ger tagningens id.
 */
async function laggInKlippet(pool: Databaspool, filer: Startat['filer'], av: string): Promise<string> {
  const rutor = DELEN.sista - DELEN.forsta + 1;
  const horn = [[0, 0.9, 0], [0.06, 0.9, 0], [0.06, 0.9, 0.09], [0, 0.9, 0.09]] as const;
  const spar: Kortspar = { form: 1, bilderPerSekund: TAKT, drag: [{ nr: 1, rutor: Array.from({ length: rutor }, () => horn) }] };
  const [film, sparet] = [publikFil(Buffer.alloc(0), 'video/mp4'), publikFil(Buffer.from(JSON.stringify(spar)), 'application/json')];
  laggTillPublika(filer, [film, sparet].map(({ fil, innehall }) => [fil.path, innehall]));
  return transaktion(pool, async (tx) => {
    const { id } = await sparaTagning(tx, {
      dealerId: FILMDEALER.id, bestallningId: null, original: await nyFil(tx, 'video/mp4'), bearbetad: null, av,
      uppgift: {
        metod: 'docka-filmad', kvalitet: null, kamera: 'kamera-1', bordsform: MATT.form, rutor: RUTOR, bilderPerSekund: TAKT,
        bild: { bredd: 1280, hojd: 720 }, kort: 'syns-inte', gront: { form: 1, kolumner: 1, rader: 1, farger: [0, 177, 64] },
      },
    });
    await sparaSnitt(tx, { tagningId: id, version: 1, snitt: { form: 1, led: [DELEN, led(2, 48, 95)] }, av });
    for (const { fil } of [film, sparet]) await registreraFil(tx, fil);
    await sparaTagningensKlipp(tx, {
      tagningId: id, dealerId: FILMDEALER.id, version: 1, generation: kapgeneration(id),
      klipp: [{
        led: 1, rorelse: null, handbyte: null, slappruta: 30, bild: { bredd: 1280, hojd: 720 }, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild },
        genomskinlighet: 'mask', film: film.fil.id, spar: sparet.fil.id,
      }],
    });
    return id;
  });
}

/** Kräver en inloggad utvecklare, och filmdealern ur laggInFilmdealern. `pool` är databasens ägare. Lämnar ett nytt klipp efter sig. */
export async function provaKlippen(sida: Page, { adress, filer }: Pick<Startat, 'adress' | 'filer'>, pool: Databaspool, anvandarnamn: string): Promise<void> {
  const { rows: [konto] } = await pool.query<{ id: string }>('SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [anvandarnamn]);
  const id = await laggInKlippet(pool, filer, konto!.id);
  // Tagningens egen film är tom. Sidan frågar inte efter den förrän någon spelar en skarv.
  await sida.route('**/studio/api/fil/*', (en) => en.fulfill({ contentType: 'video/mp4', body: '' }));
  const innehall = sida.getByRole('main');
  const tryck = async (en: Locator, vad: string): Promise<void> => {
    await tabbaTill(sida, en, vad);
    await sida.keyboard.press('Enter');
  };

  await sida.goto(`${adress}${SIDAN}?dealer=${FILMDEALER.id}&tagning=${id}`, { waitUntil: 'domcontentloaded' });
  const gor = innehall.getByRole('button', { name: 'Gör klippen', exact: true });
  await sida.waitForFunction((knapp) => knapp !== null && Object.keys(knapp as object).some((namn) => namn.startsWith('__reactProps')), await gor.elementHandle());
  await tryck(gor, 'Gör klippen');
  await innehall.getByText(/^Klippen (?:görs|blev inte klara)$/).waitFor();
  const { rows: koade } = await pool.query<{ payload: object }>("SELECT payload FROM studio.jobs WHERE kind = 'kapa-tagning'");
  assert.deepEqual(koade, [{ payload: { dealer: FILMDEALER.id, tagning: id, version: 1 } }]);
  await provaBredderna(sida, 'klippen');

  // Klippet som är gjort syns på kartan som nytt, i telefonbredd.
  await tryck(innehall.getByRole('link', { name: 'Visa på kartan' }), 'Visa på kartan');
  await sida.waitForURL((nu) => nu.pathname === KARTSTEGET && nu.searchParams.get('dealer') === FILMDEALER.id);
  const rutan = innehall.locator(`table [data-ruta="${RUTAN}"]`);
  await tabbaTill(sida, rutan, 'Kortets ruta');
  // Servern ritar kartan, så trycket upprepas tills sidans kod är igång.
  for (let forsok = 0; (await innehall.locator('[data-vald]').getAttribute('data-vald')) !== RUTAN; forsok++) {
    assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
    await sida.keyboard.press('Enter');
    await sida.waitForTimeout(50);
  }
  await innehall.locator('[data-klipp="Klipp 1"][data-klipplage="nytt"]').waitFor();

  // Filmen spelas, eller så står det varför den inte går. Den här går inte, och då får rutan aldrig säga att den är klar.
  await tryck(innehall.getByRole('button', { name: 'Spela', exact: true }), 'Spela');
  await innehall.locator('canvas[data-scen="fel"][data-filmfel="trasig"]').waitFor({ state: 'attached' });
  await innehall.getByText('Filmen går inte att visa.').waitFor();
  assert.equal(await innehall.getByText(/^Klart:/).count(), 0);
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual(await brister(sida), [], `kartan i ${width}`);
  }

  // Den står på samma rad, efter Spela och Godkänn, och leder till strecken: det är de som ska flyttas.
  await tryck(innehall.getByRole('link', { name: 'Gör om', exact: true }), 'Gör om');
  await sida.waitForURL((nu) => nu.pathname === SIDAN && nu.searchParams.get('tagning') === id && nu.hash === '#strecken');
  await innehall.locator('#strecken').getByText('Filmen delas vid varje streck.', { exact: false }).waitFor();
}
