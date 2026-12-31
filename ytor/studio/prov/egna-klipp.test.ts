// Vad de egna filmklippen är, gränserna, och att en fil släpps. Filmens fakta och bild svarar provet på i stället för webbläsaren.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { type Filmfakta, Filmfel } from '@scout/innehall-filmklipp/filmfil';
import type { Filmklipp, Genomskinlighet } from '@scout/innehall-filmklipp/format';
import type { Paketklipp } from '@scout/innehall-filmklipp/paketet';
import { type Egetklipp, GRANSER, kortINamnet, type Lasare, skapaEgnaKlipp } from '../egna-klipp.ts';
import { film as ord } from '../texter/film.ts';

const FAKTA: Filmfakta = { bredd: 1152, hojd: 1920, rutor: 48, bilderPerSekund: 24, jamnTakt: true };
const HELA = { ...FAKTA, bredd: 1728, hojd: 972 };
const KLIPP: Filmklipp = {
  id: 'klipp-1', dealer: 'dealer-1', handling: 'ge-kort', plats: 4, hand: 1, kort: 1, riktning: null,
  fran: { namn: 'A2.3', version: 'v1' }, till: { namn: 'A2.3', version: 'v1' }, tagning: null, rorelse: null, handbyte: null, slappruta: 30,
  metod: 'docka-filmad', kvalitet: null, gjordUr: null, rutor: 48, bilderPerSekund: 24, bild: { bredd: 1152, hojd: 960 },
  utsnitt: { x: 288, y: 6, bredd: 1152, hojd: 960 }, genomskinlighet: 'mask', generation: 'prov-1', kamera: 'kamera-1', bordsform: MATT.form,
  rattighet: 'unclear', granskning: 'pending',
};
const uppgift = (nytt: object = {}): string => JSON.stringify({ klipp: { ...KLIPP, ...nytt }, spar: null });

/** `innehall` är filens text, eller hur stor den säger att den är. */
function filen(namn: string, innehall: string | number = namn): File {
  if (typeof innehall === 'string') return new File([innehall], namn);
  return Object.defineProperty(new File(['x'], namn), 'size', { value: innehall });
}
const laser = (nytt: Partial<{ fakta: Filmfakta; bakgrund: Genomskinlighet | null; lista: Lasare['lista'] }> = {}): Lasare => ({
  fakta: async () => nytt.fakta ?? FAKTA,
  genomskinlighet: async () => (nytt.bakgrund === undefined ? 'mask' : nytt.bakgrund),
  lista: nytt.lista ?? (async () => null),
});
type Egna = ReturnType<typeof skapaEgnaKlipp>;
/** Klippen som gick att läsa, eller felet på raden. */
const utfall = (egna: Egna): readonly (Egetklipp | string)[] => egna.lage().rader.map((rad) => (rad.lage === 'klar' ? rad.klipp : rad.lage === 'fel' ? rad.fel : rad.lage));
async function ett(lasare: Lasare, ...filer: File[]): Promise<Egetklipp> {
  const egna = skapaEgnaKlipp(lasare);
  await egna.lagg(filer);
  const [klipp] = utfall(egna);
  assert.ok(typeof klipp === 'object', String(klipp));
  return klipp;
}

test('uppgiftsfilen går före listan, listan före namnet, och utan någon av dem är klippet okänt', async () => {
  const ur = <T extends object>(nytt: T): Paketklipp => ({ ...KLIPP, kortfoljder: [{ rutor: [0, 9], lagger: 'DC1' }], ...nytt });
  const avtryck = createHash('sha256').update('filmen').digest('hex');
  const lista: Lasare['lista'] = async (fragat) => (fragat === avtryck ? ur({ plats: null, hand: null, kort: 1 }) : null);
  const namn = 'P7H2C3.mp4';

  const medUppgift = await ett(laser({ lista }), filen(namn, 'filmen'), filen('p7h2c3.JSON', uppgift()));
  assert.deepEqual([medUppgift.kalla, ord.vad(medUppgift), medUppgift.gissadPlats], ['uppgift', 'Kort 1 till plats 4', false]);
  assert.deepEqual(medUppgift.kortfoljder, [{ rutor: [0, 30], lagger: 'P4H1C1' }]);
  assert.deepEqual(medUppgift.film.utsnitt, KLIPP.utsnitt);
  const urListan = await ett(laser({ lista }), filen(namn, 'filmen'));
  assert.deepEqual([urListan.kalla, ord.vad(urListan), urListan.kortfoljder[0]!.rutor], ['lista', 'Dealerns kort 1', [0, 9]]);
  const urNamnet = await ett(laser({ lista }), filen(namn, 'en annan film'));
  assert.deepEqual([urNamnet.kalla, ord.vad(urNamnet), urNamnet.mote], ['namn', 'Kort 3 till plats 7, hand 2', null]);
  const okant = await ett(laser({ lista: () => Promise.reject(new Error('nätet')) }), filen('semester.mp4'));
  assert.deepEqual([okant.kalla, ord.vad(okant), okant.kortfoljder], [null, 'Okänt klipp', []]);

  for (const [text, vantat] of [['dealer_P4C1-v2.mp4', [4, 1, 1]], ['dc2.mp4', [null, null, 2]], ['P4C1 P4H1C1.mp4', [4, 1, 1]], ['P8C1.mp4', null], ['A3P4C1.mp4', null], ['P4C1 DC2.mp4', null], ['P4C13.mp4', null]] as const) {
    const kort = kortINamnet(text);
    assert.deepEqual(kort && [kort.plats, kort.hand, kort.kort], vantat, text);
  }
});

test('platsen i bilden: hela när proportionerna är kamerans, annars gissad i mitten, och masken räknas inte till bilden', async () => {
  const hel = await ett(laser({ fakta: HELA, bakgrund: 'gron' }), filen('a.mp4'));
  assert.deepEqual([hel.film.utsnitt, hel.gissadPlats, hel.overTaket], [{ x: 0, y: 0, ...MATT.kamera.bild }, false, false]);
  const { film, gissadPlats } = await ett(laser(), filen('b.mp4'));
  assert.deepEqual([film.bild, film.genomskinlighet, gissadPlats], [{ bredd: 1152, hojd: 960 }, 'mask', true]);
  const { x, y, bredd, hojd } = film.utsnitt;
  assert.ok(y === 0 && hojd === MATT.kamera.bild.hojd && Math.abs(bredd / hojd - 1.2) < 1e-9 && Math.abs(2 * x + bredd - MATT.kamera.bild.bredd) < 1e-9);
  assert.equal((await ett(laser({ fakta: { ...HELA, hojd: 1944 } }), filen('c.mp4'))).overTaket, true);
});

test('en film som inte går att använda säger varför, och en uppgiftsfil måste vara hel och höra till filmen', async () => {
  const fall: readonly (readonly [string, Lasare, string?])[] = [
    ['ingen-film', { ...laser(), fakta: () => Promise.reject(new Filmfel('Filen är inte en film.')) }],
    ['gar-inte', { ...laser(), genomskinlighet: () => Promise.reject(new Error('avkodning')) }],
    ['ingen-bakgrund', laser({ bakgrund: null })],
    ['ojamn', laser({ fakta: { ...FAKTA, jamnTakt: false } })],
    ['trasig-uppgift', laser(), '{'],
    ['trasig-uppgift', laser(), uppgift({ valor: 'K' })],
    ['trasig-uppgift', laser(), uppgift({ kort: 500 })],
    ['fel-uppgift', laser(), uppgift({ rutor: 47 })],
    ['fel-uppgift', laser({ bakgrund: 'gron' }), uppgift()],
    ['annat-bord', laser(), uppgift({ bordsform: 'rakt' })],
  ];
  for (const [fel, lasare, json] of fall) {
    const egna = skapaEgnaKlipp(lasare);
    await egna.lagg([filen('a.mp4'), ...(json === undefined ? [] : [filen('a.json', json)])]);
    assert.deepEqual(utfall(egna), [fel]);
    await assert.rejects(egna.hamta(egna.lage().rader[0]!.id), 'filen är kvar i minnet');
  }
  // En film i 29,97 hör till uppgifter som säger 30.
  const takt = await ett(laser({ fakta: { ...FAKTA, bilderPerSekund: 30000 / 1001 } }), filen('a.mp4'), filen('a.json', uppgift({ bilderPerSekund: 30 })));
  assert.ok(takt.film.bilderPerSekund < 30);
});

test('gränserna: 24 klipp, 60 MB per film och 300 MB tillsammans', async () => {
  const egna = skapaEgnaKlipp(laser());
  await egna.lagg([filen('stor.mp4', GRANSER.perFilm + 1), ...['a', 'b', 'c', 'd', 'e', 'f'].map((namn) => filen(`${namn}.mp4`, GRANSER.perFilm))]);
  assert.deepEqual(utfall(egna).map((ett) => (typeof ett === 'string' ? ett : 'klar')), ['for-stor', 'klar', 'klar', 'klar', 'klar', 'klar', 'for-mycket']);
  // När en är borta får nästa plats, och ett utbyte räknar inte den gamla filen.
  egna.taBort(egna.lage().rader[1]!.id);
  await egna.lagg([filen('f.mp4', GRANSER.perFilm)]);
  await egna.lagg([filen('b.mp4', GRANSER.perFilm)]);
  assert.ok(utfall(egna).slice(1).every((ett) => typeof ett === 'object'));

  const manga = skapaEgnaKlipp(laser());
  await manga.lagg(Array.from({ length: 26 }, (_, nr) => filen(`film ${nr}.mp4`)));
  assert.deepEqual([manga.lage().rader.length, manga.lage().overtaliga], [24, 2]);
  await manga.lagg([filen('film 3.mp4'), filen('ensam.json', uppgift())]);
  assert.deepEqual([manga.lage().rader.length, manga.lage().overtaliga, manga.lage().ensamma], [24, 0, 1]);
});

test('ett utbyte, Ta bort och en stängd ruta släpper filmen, också medan den läses', async () => {
  const vantar: (() => void)[] = [];
  const egna = skapaEgnaKlipp({ ...laser(), fakta: (fil) => new Promise((klar) => void vantar.push(() => klar({ ...FAKTA, rutor: fil.size }))) });
  const slapp = async (): Promise<void> => {
    while (vantar.length === 0) await new Promise(setImmediate);
    vantar.shift()!();
  };
  const [gammal, ny] = [filen('Film.mp4', 'gammal'), filen('film.MP4', 'ny')];
  const forsta = egna.lagg([gammal]);
  const { id } = egna.lage().rader[0]!;
  assert.equal(await egna.hamta(id), gammal);
  const andra = egna.lagg([ny]);
  await assert.rejects(egna.hamta(id));
  await slapp();
  await slapp();
  await Promise.all([forsta, andra]);
  // Den gamla svarar för sent och ändrar inget.
  const [klipp, ...fler] = utfall(egna) as [Egetklipp];
  assert.deepEqual([klipp.rutor, fler.length], [2, 0]);
  assert.equal(await egna.hamta(klipp.film.adress), ny);

  egna.taBort(klipp.film.adress);
  await assert.rejects(egna.hamta(klipp.film.adress));
  const tredje = egna.lagg([gammal]);
  const sist = egna.lage().rader[0]!.id;
  egna.tom();
  await slapp();
  await tredje;
  assert.deepEqual(egna.lage(), { rader: [], overtaliga: 0, ensamma: 0 });
  await assert.rejects(egna.hamta(sist));
});

test('filnamnet står bara i raden: aldrig i adressen, i en mening eller i ett fel', async () => {
  const HEMLIGT = 'hemligt namn';
  const nekar = (): Promise<never> => Promise.reject(new Error(`Kan inte öppna ${HEMLIGT}`));
  for (const lasare of [laser(), { ...laser(), fakta: nekar }, { ...laser(), genomskinlighet: nekar }, { ...laser(), lista: nekar }]) {
    const egna = skapaEgnaKlipp(lasare);
    await egna.lagg([filen(`${HEMLIGT}.mp4`)]);
    const [rad] = egna.lage().rader;
    const { filnamn, ...resten } = rad!;
    assert.equal(filnamn, `${HEMLIGT}.mp4`);
    assert.doesNotMatch(JSON.stringify(resten), /hemligt/i);
    egna.taBort(rad!.id);
    await assert.rejects(egna.hamta(rad!.id), (fel) => !/hemligt/i.test(String(fel)));
  }
});
