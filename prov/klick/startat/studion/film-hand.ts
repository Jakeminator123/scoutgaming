// Stegen på en hel hand med en filmdealer i den grå studion, till dealern.test.ts. Handen är densamma som i hel-hand.ts. Dealern lånas av
// fallet om Dina dealrar i gra-studion.test.ts.
// Filmen går inte att spela, så ingen FFmpeg behövs, och handen ska ändå gå klart. Filen har inga egna prov.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import { skapaDealer } from '@scout/innehall-dockor/lagring';
import type { Filmklipp, Kortspar } from '@scout/innehall-filmklipp/format';
import { godkannFilmdealerversion, granskaFilmklipp, sparaFilmdealerversion } from '@scout/innehall-filmklipp/lagring';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import type { Page } from 'playwright-core';
import { laggTillPublika, PUBLIKT } from '../../startprogram/filerna.ts';
import { medPool } from '../../startprogram/konton.ts';
import type { Startat } from '../../startprogram/typer.ts';
import { oppnaRaden } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { HANDEN, valjHanden } from './hel-hand.ts';
import { oppnaEnkel } from './klicka-kort.ts';

export const FILMDEALERN = 'Provdealer med klipp';
const RUTOR = 31;

/** En dealer med ett enda klipp, kort 1 till plats 2, som är godkänt och förval. Svaret är adresserna till klippets två filer. */
export async function laggInDealern({ databas, filer }: Pick<Startat, 'databas' | 'filer'>): Promise<readonly string[]> {
  const horn = [[0, 0.9, 0], [0.06, 0.9, 0], [0.06, 0.9, 0.09], [0, 0.9, 0.09]] as const;
  const spar: Kortspar = { form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: Array.from({ length: RUTOR }, () => horn) }] };
  const fil = (innehall: Buffer, contentType: string): { fil: Fil; innehall: Buffer } => {
    const [id, sha256] = [randomUUID(), createHash('sha256').update(innehall).digest('hex')];
    const path = filsokvag('filmklipp', id, sha256, contentType);
    return { innehall, fil: { id, slag: 'filmklipp', store: 'public', path, sha256, bytes: innehall.length, contentType, personId: null } };
  };
  const [film, sparet] = [fil(Buffer.from('ingen film'), 'video/mp4'), fil(Buffer.from(JSON.stringify(spar)), 'application/json')];
  const [dealerId, schema] = [randomUUID(), { id: randomUUID(), version: 1 }];
  const skon = { namn: SKON, version: '1' };
  const klipp: Filmklipp = {
    id: randomUUID(), dealer: dealerId, handling: 'ge-kort', plats: HANDEN.plats, hand: 1, kort: 1, riktning: null, fran: skon, till: skon,
    tagning: null, rorelse: null, handbyte: null, slappruta: 20, metod: 'genererad-dockfilm', kvalitet: 'prov', gjordUr: null, rutor: RUTOR, bilderPerSekund: 30,
    bild: { bredd: 1280, hojd: 720 }, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild }, genomskinlighet: 'mask', generation: 'prov-1', kamera: 'kamera-1',
    bordsform: MATT.form, rattighet: 'cleared', granskning: 'pending',
  };
  await medPool(databas.migrator, databas.ca, (pool) => transaktion(pool, async (tx) => {
    await tx.query("INSERT INTO studio.motion_schedules (id, version, game_kind, label, table_shape) VALUES ($1, $2, 'blackjack', 'Filmprovet', $3)", [schema.id, schema.version, MATT.form]);
    await skapaDealer(tx, { id: dealerId, namn: FILMDEALERN, slag: 'film', person: null, agare: 'scout' });
    for (const ett of [film, sparet]) await registreraFil(tx, ett.fil);
    await sparaFilmdealerversion(tx, { dealerId, version: 1, schema, klipp: [{ klipp, film: film.fil.id, spar: sparet.fil.id }] });
    const { rows: [konto] } = await tx.query<{ id: string }>("SELECT id FROM identity.accounts WHERE role = 'admin' LIMIT 1");
    await godkannFilmdealerversion(tx, { dealerId, version: 1, av: konto!.id });
    await granskaFilmklipp(tx, { dealerId, klippId: klipp.id, sag: 'ny', svar: 'godkand', av: konto!.id });
  }));
  const publika = [film, sparet].map(({ fil: { path }, innehall }) => [path, innehall] as const);
  laggTillPublika({ svar: filer.svar }, publika);
  return publika.map(([path]) => `${PUBLIKT}/${path}`);
}

/**
 * Stegen i filmdealerns klocka är högst en halv sekund, och går fyra gånger fortare, som bilderna redan gör. Gränserna för en
 * hämtning och för en film som hänger är längre och går som vanligt, så en långsam dator ger samma svar.
 */
const snabbaSteg = (sida: Page): Promise<void> =>
  sida.evaluate(() => {
    type Vanta = (gor: () => void, ms?: number, ...resten: unknown[]) => unknown;
    const fonstret = globalThis as unknown as { setTimeout: Vanta };
    const vanlig = fonstret.setTimeout.bind(globalThis);
    fonstret.setTimeout = (gor, ms = 0, ...resten) => vanlig(gor, ms <= 500 ? ms / 4 : ms, ...resten);
  });

type Laget = { readonly hand: string; readonly steg: number; readonly kort: number };

/** Väntar på nästa läge efter `fore`, och ger det. Det som hämtas räknas inte. */
async function nastaLaget(sida: Page, fore: Laget): Promise<Laget> {
  const klart = await sida.waitForFunction((forra) => {
    const { document } = globalThis as unknown as { document: { querySelector(vad: string): { dataset: Record<string, string> } | null } };
    const { hand = '', steg, kort } = document.querySelector('[data-hand]')?.dataset ?? {};
    const nu = { hand, steg: Number(steg), kort: Number(kort) };
    return hand === 'hamtar' || (hand === forra.hand && nu.steg === forra.steg) ? null : nu;
  }, fore);
  return (await klart.jsonValue())!;
}

/** Kräver en inloggad utvecklare. Lämnar en filmdealer efter sig, med sitt enda klipp som variant. */
export async function provaFilmhanden(sida: Page, igang: Pick<Startat, 'adress' | 'databas' | 'filer'>): Promise<void> {
  const filerna = await laggInDealern(igang);
  const hamtade: string[] = [];
  sida.on('request', (fraga) => hamtade.push(new URL(fraga.url()).pathname));
  await oppnaEnkel(sida, igang.adress);
  await snabbaSteg(sida);
  await oppnaRaden(sida, 'Dealer');
  await sida.getByRole('radio', { name: 'Film', exact: true }).check();
  const listan = sida.getByRole('combobox', { name: 'Filmdealer' });
  const valjDealern = async (namn: string): Promise<void> => {
    await listan.click();
    await sida.getByRole('option', { name: namn, exact: true }).click();
  };
  await valjDealern(FILMDEALERN);
  await sida.getByText('Dealern har film till det här: Kort 1 till plats 2. Andra kort läggs utan film. Du ser flest av dem med handen Fullt bord, under Visa mer.').waitFor();
  assert.equal(await sida.getByRole('heading', { name: 'Prova egna filmklipp' }).count(), 0, 'två som spelar film på samma scen');
  await sida.getByRole('button', { name: 'Visa mer', exact: true }).click();
  await valjHanden(sida);

  const stora = sida.getByRole('button', { name: 'Spela en hel hand', exact: true });
  await stora.click();
  const nasta = sida.getByRole('button', { name: 'Nästa steg', exact: true });
  const sedda: Laget[] = [await nastaLaget(sida, { hand: 'tom', steg: 0, kort: 0 })];
  while (!['klar', 'stannade'].includes(sedda.at(-1)!.hand)) {
    assert.ok(sedda.length <= 2 * HANDEN.steg, JSON.stringify(sedda));
    // Filmens steg får gå klart av sig själv: det är där den som inte går att spela hade kunnat hålla kvar handen.
    if (sedda.length > 1) await nasta.press('Enter');
    sedda.push(await nastaLaget(sida, sedda.at(-1)!));
  }
  assert.deepEqual(sedda.at(-1), { hand: 'klar', steg: HANDEN.steg, kort: 0 }, JSON.stringify(sedda));
  assert.deepEqual(sedda.find(({ steg }) => steg === 1), { hand: 'vantar', steg: 1, kort: HANDEN.kort }, JSON.stringify(sedda));
  await sida.getByText(HANDEN.utfall, { exact: true }).waitFor();
  await sida.getByText('Bara en del av korten har film. De andra läggs ändå.').waitFor();
  assert.deepEqual(hamtade.filter((vag) => vag.startsWith(PUBLIKT)).toSorted(), filerna.toSorted(), 'klippet valdes inte, eller så hämtades det flera gånger');
  assert.deepEqual(await brister(sida), []);

  // Hennes lista kommer ur samma läsning som valen, så en ny lista hade tömt bordet. Ett val under Rundan sparas, och handen ligger kvar.
  const raden = sida.getByRole('listitem').getByRole('button', { name: /^Kort 1 till plats 2/ });
  const laget = (val: string) => sida.locator(`[data-klipp="Klipp 1"][data-klipplage="${val}"]`);
  await sida.getByRole('button', { name: /^Visa alla \d+ rader$/ }).click();
  await raden.click();
  await laget('forval').getByRole('button', { name: 'Variant', exact: true }).click();
  await laget('variant').waitFor();
  await sida.getByText('Handen här ändras inte av dem än.').waitFor();
  assert.equal(await sida.locator('[data-hand]').getAttribute('data-hand'), 'klar', 'valet började om handen');
  assert.equal(await raden.getAttribute('aria-expanded'), 'true', 'valet stängde raden');

  // En annan dealer mitt i handen stoppar den, och bordet är tomt.
  await stora.click();
  await nastaLaget(sida, sedda.at(-1)!);
  await valjDealern('Ingen, bara egna klipp');
  await sida.locator('[data-hand="tom"][data-steg="0"][data-kort="0"]').waitFor();
  await sida.getByText('Välj en filmdealer för att spela en hand.').waitFor();
  assert.ok(await stora.isDisabled());
}
