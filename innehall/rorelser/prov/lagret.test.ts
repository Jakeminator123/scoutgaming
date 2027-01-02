// Provar läsningen ur det privata lagret: samma svar och samma nej som ur mappen, som rollen dealerworker, och det som nekas.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { inspect } from 'node:util';
import { transaktion } from '@scout/grund-databas';
import { begarRadering, type Fil, FilFel, type FilFelKod, filsokvag, registreraFil } from '@scout/grund-filer';
import type { Kvitto } from '../paket/format.ts';
import { sparkallaUr } from '../paket/kalla.ts';
import { skrivKlippfil } from '../paket/klippfil.ts';
import { lasSparUrLagret, originalfil, sparfil, type Sparlagring } from '../paket/lagret.ts';
import { Paketfel, SPARGRANSER } from '../paket/las.ts';
import { lasSpar } from '../paket/spar.ts';
import { laggInFil, laggInSpar, oppnaLagring, oppnaPaket } from './lagret-hjalp.ts';
import { FILMER, type Kalla } from './minipaket.ts';

const NY = { id: 'prov-kort', version: 1, namn: 'Provkortet' };
const DEALERKORT = 'L2/prov/film-12.mp4';

/** Dealerns kort: läggs från handbytet, går förbi skon och slutar i vilan. Given kapas vid skon. */
function medDealerkort({ filmer }: Kalla): void {
  const bilder = (namn: keyof typeof FILMER): number[] => filmer.find(({ fil }) => fil === FILMER[namn])!.bilder;
  filmer.push({ fil: DEALERKORT, kategori: 'klipp', id: 'DC3', fran: 'A2M', till: 'A1', bilder: [...bilder('tillSkon'), ...bilder('vantan').slice(0, -1).reverse()] });
}

async function oppna(t: TestContext) {
  const [provpaket, lagring] = [await oppnaPaket(t, { kalla: medDealerkort }), await oppnaLagring(t)];
  const alla = provpaket.lista.rader.map(({ avtryck }) => avtryck);
  const rader = await laggInSpar(lagring, provpaket);
  const lagret: Sparlagring = { db: lagring.som('dealerworker'), lager: lagring.nyttLager() };
  return { ...provpaket, lagring, alla, rader, lagret };
}

/** Vad ett anrop kastar. Inget fel får bära en sökväg, ett id eller en adress. */
async function felet(gor: () => unknown, rader: Iterable<Fil>): Promise<Error> {
  const fel = await (async () => gor())().then(() => assert.fail('anropet gick igenom'), (ett: unknown) => ett);
  assert.ok(fel instanceof Error);
  const text = inspect(fel, { depth: 9, showHidden: true });
  for (const { id, path } of rader) assert.ok(!text.includes(id) && !text.includes(path), 'felet pekar ut en fil');
  assert.doesNotMatch(text, /https?:|blob\.vercel|scout-(?:filer|cache)-|minipaket-/);
  return fel;
}
const kod = (fel: Error): FilFelKod | null => (fel instanceof FilFel ? fel.kod : null);

test('dealerworkern får samma klipp och samma giv ur lagret som ur mappen, och samma nej', async (t) => {
  const { mapp, paket, lista, kvitto, avtryck, alla, rader, lagret } = await oppna(t);
  const ur = { mappen: await lasSpar(mapp, lista, kvitto), lagret: await lasSparUrLagret(lagret, lista, kvitto, { klipp: alla }) };
  assert.ok(alla.length > 10);
  for (const film of alla) assert.deepEqual(ur.lagret.klipp(film), ur.mappen.klipp(film));

  const dealerns = paket.filmer.find(({ fil }) => fil === DEALERKORT)!.sha256;
  const [drag, giv, hem, tillSkon] = (['drag', 'giv', 'hem', 'tillSkon'] as const).map(avtryck) as [string, string, string, string];
  for (const kedja of [[drag, giv, hem], [drag, tillSkon], [drag, dealerns]]) {
    // Som den som bakar: en giv i taget, och bara dess klipp.
    const egen = await lasSparUrLagret(lagret, lista, kvitto, { klipp: kedja });
    const svar = egen.helGiv(kedja, NY);
    assert.deepEqual(svar, ur.mappen.helGiv(kedja, NY));
    for (const { id, path } of rader.values()) assert.ok(!JSON.stringify(svar).includes(id) && !JSON.stringify(svar).includes(path));
  }
  const kapad = ur.lagret.helGiv([drag, dealerns], NY);
  assert.deepEqual([kapad.till.namn, kapad.kort], ['A2.3', 3]);
  assert.ok(kapad.spar.frames.length < ur.lagret.klipp(drag).frames.length + ur.lagret.klipp(dealerns).frames.length - 1);

  for (const kedja of [[drag, hem], [drag, avtryck('kort')], [], [avtryck('serie')], [dealerns], [avtryck('parkerad')], [drag, avtryck('kort'), tillSkon], [drag, 'finns-inte']]) {
    const [vantat, blev] = [await felet(() => ur.mappen.helGiv(kedja, NY), rader.values()), await felet(() => ur.lagret.helGiv(kedja, NY), rader.values())] as [Paketfel, Paketfel];
    assert.deepEqual([blev.name, blev.message, blev.film], [vantat.name, vantat.message, vantat.film]);
  }
});

test('den mjuka öppningen följer med ruta för ruta genom paketet och lagret, och provfack gör det aldrig', async (t) => {
  const drag = ({ filmer }: Kalla): number[] => filmer.find(({ fil }) => fil === FILMER.drag)!.bilder;
  let antal = 0;
  const [provpaket, lagring] = [await oppnaPaket(t, {
    kalla: (kalla) => {
      antal = drag(kalla).length;
      for (const [n, bild] of drag(kalla).entries()) if (n > 1) Object.assign(kalla.poster.find(({ id }) => id === bild)!.f, { mjukOppning: n > 2, provfack: n });
    },
  }), await oppnaLagring(t)];
  await laggInSpar(lagring, provpaket);
  const { paket, lista, kvitto, avtryck } = provpaket;
  assert.deepEqual([paket.falt.medMottagare['mjukOppning'], paket.falt.utanMottagare['provfack']], [antal - 2, antal - 2]);
  const spar = await lasSparUrLagret({ db: lagring.som('dealerworker'), lager: lagring.nyttLager() }, lista, kvitto, { klipp: [avtryck('drag')] });
  const { frames } = spar.klipp(avtryck('drag'));
  assert.deepEqual(frames.map(({ mjukOppning }) => mjukOppning), Array.from({ length: antal }, (_, n) => (n > 1 ? n > 2 : undefined)));
  assert.ok(antal > 4 && frames.every((ruta) => !Object.hasOwn(ruta, 'provfack')));
});

test('bara de begärda klippen läses, vart och ett en gång, och ett annat klipp säger att det inte begärdes', async (t) => {
  const { lista, kvitto, avtryck, rader, lagret, lagring } = await oppna(t);
  const lasta: string[] = [];
  const lager: Sparlagring['lager'] = { medProvadFil: (post, gor, avbryt) => (lasta.push(post.path), lagret.lager.medProvadFil(post, gor, avbryt)) };
  const [drag, giv] = [avtryck('drag'), avtryck('giv')];
  const spar = await lasSparUrLagret({ ...lagret, lager }, lista, kvitto, { klipp: [drag, giv, drag] });
  assert.deepEqual(lasta, [rader.get(drag)!.path, rader.get(giv)!.path]);
  const inte = await felet(() => spar.klipp(avtryck('hem')), rader.values());
  assert.ok(inte instanceof Paketfel && inte.film?.sha256 === avtryck('hem'));
  assert.match(inte.message, /klippet begärdes inte/);

  const okant = await felet(() => lasSparUrLagret({ ...lagret, lager }, lista, kvitto, { klipp: ['finns-inte'] }), rader.values());
  assert.ok(okant instanceof Paketfel && /finns inte i paketet/.test(okant.message));
  const avbrutet = await felet(() => lasSparUrLagret({ db: lagret.db, lager: lagring.nyttLager() }, lista, kvitto, { klipp: [drag], avbryt: AbortSignal.abort() }), rader.values());
  assert.equal(kod(avbrutet), 'avbruten');
});

test('ett annat paket, en rad utan fil, en borttagen fil och en ändrad fil nekas', async (t) => {
  const { paket, lista, kvitto, avtryck, rader, lagring } = await oppna(t);
  const las = (film: string, annat: Kvitto = kvitto) =>
    felet(() => lasSparUrLagret({ db: lagring.som('dealerworker'), lager: lagring.nyttLager() }, lista, annat, { klipp: [film] }), rader.values());
  const plats = (film: string): string => join(lagring.filer, 'private', rader.get(film)!.path);

  assert.equal(kod(await las(avtryck('drag'), { ...kvitto, paket: 'f'.repeat(64) })), 'saknas');
  assert.equal(kod(await las(avtryck('drag'), { ...kvitto, underlag: { ...kvitto.underlag, 'delar.json': 'f'.repeat(64) } })), 'saknas');

  rmSync(plats(avtryck('giv')));
  assert.equal(kod(await las(avtryck('giv'))), 'saknas');

  await transaktion(lagring.som('studio'), (tx) => begarRadering(tx, { ids: [rader.get(avtryck('hem'))!.id] }));
  assert.equal(kod(await las(avtryck('hem'))), 'saknas');

  // Lika lång, så att bara avtrycket skiljer.
  const ny = readFileSync(plats(avtryck('kort')), 'utf8').replace('"synlig":true', '"synlig":null');
  writeFileSync(plats(avtryck('kort')), ny);
  assert.equal(kod(await las(avtryck('kort'))), 'inaktuell');

  // Id:t följer av paketets och underlagets avtryck, filmen och formatet. Ändras räkningen hittas inget som redan ligger i lagret.
  const fast = { paket: 'a'.repeat(64), underlag: { 'b.json': 'b'.repeat(64), 'a.json': 'c'.repeat(64) } } as unknown as Kvitto;
  const omkastat = { ...fast, underlag: Object.fromEntries(Object.entries(fast.underlag).reverse()) };
  const idAv = (ett: Kvitto): string => sparfil(ett, 'd'.repeat(64), Buffer.from('{}')).id;
  assert.deepEqual([idAv(fast), idAv(omkastat)], ['c81d4bde-94ca-8db5-81b3-da07493cd294', 'c81d4bde-94ca-8db5-81b3-da07493cd294']);
  assert.deepEqual(originalfil('d'.repeat(64), 5), {
    id: '6c3d405b-bc6c-893d-950b-f5c52f86394f', slag: 'rorelser', store: 'blob', path: `rorelser/6c3d405b-bc6c-893d-950b-f5c52f86394f/${'d'.repeat(64)}.mp4`,
    sha256: 'd'.repeat(64), bytes: 5, contentType: 'video/mp4', personId: null,
  });
  assert.equal(new Set([...rader.values()].map(({ id }) => id)).size, paket.filmer.length);
});

test('en fil med fel innehåll, fel slag eller fel storlek är inte klippets spår', async (t) => {
  const [provpaket, lagring] = [await oppnaPaket(t), await oppnaLagring(t)];
  const { paket, lista, kvitto, avtryck } = provpaket;
  const kalla = sparkallaUr(paket);
  const [drag, giv, hem, kort, serie] = (['drag', 'giv', 'hem', 'kort', 'serie'] as const).map(avtryck) as [string, string, string, string, string];
  const inlagda: Fil[] = [];
  const lagg = async (film: string, innehall: Uint8Array) => inlagda.push(await laggInFil(lagring, sparfil(kvitto, film, innehall), innehall));
  await lagg(drag, skrivKlippfil(drag, kalla));
  await lagg(giv, skrivKlippfil(hem, kalla));
  await lagg(hem, skrivKlippfil(hem, { ...kalla, hoft: kalla.hoft.map((x) => x + 1e-9) }));
  const oppnade: string[] = [];
  const lager: Sparlagring['lager'] = { medProvadFil: (post, gor, avbryt) => (oppnade.push(post.path), lagring.lager.medProvadFil(post, gor, avbryt)) };
  const nekas = async (klipp: readonly string[], mening: RegExp): Promise<void> => {
    const fel = await felet(() => lasSparUrLagret({ db: lagring.som('dealerworker'), lager }, lista, kvitto, { klipp }), inlagda);
    assert.ok(fel instanceof Paketfel, String(fel));
    assert.match(fel.message, mening);
  };
  await nekas([giv], /hör till en annan film/);
  await nekas([drag, hem], /hör inte ihop/);

  // Rader på klippets id som inte är ett spår. Lagret tillfrågas aldrig.
  oppnade.length = 0;
  const { id, sha256 } = sparfil(kvitto, kort, skrivKlippfil(kort, kalla));
  const bakgrund: Fil = { id, slag: 'bakgrunder', store: 'blob', path: filsokvag('bakgrunder', id, sha256, 'application/json'), sha256, bytes: 9, contentType: 'application/json', personId: null };
  const stor: Fil = { ...sparfil(kvitto, serie, skrivKlippfil(serie, kalla)), bytes: SPARGRANSER.uppackat + 1 };
  for (const rad of [bakgrund, stor]) inlagda.push(await transaktion(lagring.som('studio'), (tx) => registreraFil(tx, rad)));
  await nekas([kort], /är inte klippets spår/);
  await nekas([serie], /större än/);
  assert.deepEqual(oppnade, []);
});

test('bara studion och dealerworkern når spåren: de andra rollerna nekas av databasen', async (t) => {
  const { lista, kvitto, avtryck, rader, lagring, lagret } = await oppna(t);
  const las = (roll: string) => lasSparUrLagret({ db: lagring.som(roll), lager: lagret.lager }, lista, kvitto, { klipp: [avtryck('drag')] });
  for (const roll of ['webb', 'spelserver', 'lasning']) {
    // Databasens eget fel. I processen bär det frågans värden, så bara koden och meningen prövas.
    await assert.rejects(las(roll), (fel: Error & { code?: string }) => fel.code === '42501' && !fel.message.includes(rader.get(avtryck('drag'))!.id), roll);
  }
  for (const roll of ['studio', 'dealerworker']) assert.ok((await las(roll)).klipp(avtryck('drag')).frames.length > 0);
});
