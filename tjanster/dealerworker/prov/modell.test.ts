// Modelltjänstens klient mot den påhittade tjänsten. Det den delar med filmtjänstens klient prövas i film.test.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import type { Koder } from '@scout/grund-jobb';
import { sparraNat } from '@scout/prov-fixtur';
import { skapaFilmtjanst } from '../leverantor/film.ts';
import type { Klienttider } from '../leverantor/klient.ts';
import { lasModellpayload, type Modellsteg, skapaModelltjanst } from '../leverantor/modell.ts';
import type { Underlagsfil } from '../leverantor/typer.ts';
import { Jobbstopp } from '../typer.ts';
import { pahittadFilmtjanst } from './pahittad-filmtjanst.ts';
import { pahittadModelltjanst } from './pahittad-modelltjanst.ts';

const TIDER: Klienttider = { bestallMs: 20, letaForsok: 2, vilaMs: 1 };
/** Står i svaren från tjänsten och får aldrig synas i ett fel. */
const HEMLIGT = 'tjanstens-egen-text';
const BYGGE = randomUUID();
const ANTAL: Readonly<Record<Modellsteg, number>> = { front: 5, vyer: 3, yta: 3 };
const STEGEN = Object.keys(ANTAL) as Modellsteg[];

const fil = (typ = 'image/png'): Underlagsfil => ({ id: randomUUID(), typ, innehall: new Uint8Array([1, 2, 3]) });
const BILDER = Array.from({ length: 6 }, () => fil());
const ID = BILDER.map(({ id }) => id);
const payload = (steg: Modellsteg, mer: Koder = {}): Koder => ({ bygge: BYGGE, steg, filer: ID.slice(0, ANTAL[steg]), ...mer });

function varld(t: TestContext, mer: readonly Underlagsfil[] = []) {
  sparraNat(t);
  const tjanst = pahittadModelltjanst();
  const underlag = new Map([...BILDER, ...mer].map((en) => [en.id, en]));
  return { tjanst, underlag, klient: skapaModelltjanst({ ledning: tjanst.ledning, underlag, tider: TIDER }), signal: new AbortController().signal };
}

/** Felet är ett Jobbstopp med koden, och varken det eller dess orsak bär något ur svaret. */
const stopp = (kod: string, omtag = false) => (fel: unknown): true => {
  assert.ok(fel instanceof Jobbstopp, String(fel));
  assert.deepEqual([fel.kod, fel.omtag, fel.message, fel.cause], [kod, omtag, kod, undefined]);
  return true;
};
const NEKAR = stopp('leverantor');
const INGET_SVAR = stopp('leverantor', true);

test('receptet är samma fasta text och tal varje gång, och bär inget ur payloaden', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  const kvalitet = { standard: { geometri: 'standard', texturstorlek: '4k' }, hog: { geometri: '4k', texturstorlek: '8k' } };
  const ytan = { steg: 'yta', format: 'glb', trianglar: 300_000, polygoner: 'triangle', forenkla: true, textur: true, pbr: true, bildforbattring: false };
  const fall: [Koder, Koder][] = [
    [payload('front'), { steg: 'front', format: '3:4', bakgrund: 'opaque' }],
    [payload('vyer'), { steg: 'vyer', flervy: true, bakgrund: 'transparent' }],
    [payload('yta'), { ...ytan, ...kvalitet.standard }],
    [payload('yta', { detalj: false }), { ...ytan, ...kvalitet.standard }],
    [payload('yta', { detalj: true }), { ...ytan, ...kvalitet.hog }],
  ];
  for (const [nr, [skickad, vantat]] of fall.entries()) {
    assert.deepEqual(klient.filer(skickad), skickad.filer);
    assert.deepEqual(await klient.skicka(skickad, signal, randomUUID()), { svar: 'mottagen', uppgift: `uppgift-${nr + 1}` });
    // Ett annat bygge med andra bilder i en annan ordning ger samma recept.
    const annan = { ...skickad, bygge: randomUUID(), filer: ID.toReversed().slice(0, (skickad.filer as string[]).length) };
    const egen = pahittadModelltjanst();
    await skapaModelltjanst({ ledning: egen.ledning, underlag: new Map(BILDER.map((en) => [en.id, en])), tider: TIDER }).skicka(annan, signal, randomUUID());
    const { recept, filer } = tjanst.bestallningar()[nr]!;
    assert.deepEqual(egen.bestallningar()[0]?.recept, recept);
    const { text, ...resten } = recept;
    assert.deepEqual([resten, filer], [vantat, skickad.filer]);
    assert.equal(typeof text, skickad.steg === 'yta' ? 'undefined' : 'string');
  }
});

test('fel antal filer, ett annat steg, samma fil två gånger, en film och ett okänt fält skickar inget', async (t) => {
  const film = fil('video/mp4');
  const { tjanst, klient, signal } = varld(t, [film]);
  const felform: unknown[] = [
    ...STEGEN.flatMap((steg) => [ANTAL[steg] - 1, ANTAL[steg] + 1, 0].map((antal) => payload(steg, { filer: ID.slice(0, antal) }))),
    ...STEGEN.map((steg) => payload(steg, { filer: [...ID.slice(0, ANTAL[steg] - 1), ID[0]!] })),
    ...['form', 'constructor', 7].map((steg) => ({ ...payload('yta'), steg })), { bygge: BYGGE, filer: ID.slice(0, 3) },
    ...[null, 'inget-id', 7].map((bygge) => ({ ...payload('vyer'), bygge })), { steg: 'vyer', filer: ID.slice(0, 3) },
    { ...payload('vyer'), filer: null }, { ...payload('vyer'), filer: { length: 3 } }, { ...payload('vyer'), filer: [ID[0], ID[1], 'inget-id'] },
    payload('front', { detalj: true }), payload('vyer', { detalj: false }), { ...payload('yta'), detalj: 1 }, payload('yta', { kamera: 'A' }), {},
  ];
  for (const en of felform) assert.equal(lasModellpayload(en as Koder), null, JSON.stringify(en));
  // Rätt form, men en fil som inte är läst eller som inte är en bild.
  const felfil = [randomUUID(), film.id].map((id) => payload('yta', { filer: [ID[0]!, ID[1]!, id] }));
  for (const en of felfil) assert.deepEqual(lasModellpayload(en), en);
  for (const en of [...felform, ...felfil] as Koder[]) {
    assert.throws(() => klient.filer(en), stopp('underlag'), JSON.stringify(en));
    await assert.rejects(klient.skicka(en, signal, randomUUID()), stopp('underlag'), JSON.stringify(en));
  }
  assert.equal(tjanst.fragor('bestall'), 0);
});

test('hamta läser modelltjänstens ord och ett helt belopp, och ett oläsligt belopp är null på ett misslyckat köp och annars ett fel', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  await klient.skicka(payload('front'), signal, randomUUID());
  const id = 'uppgift-1';
  for (const status of ['PENDING', 'IN_PROGRESS']) {
    tjanst.slutfor(id, { status, krediter: undefined });
    assert.deepEqual(await klient.hamta(id, signal), { lage: 'pagar' }, status);
  }
  for (const [status, lage] of [['SUCCEEDED', 'klart'], ['FAILED', 'misslyckat'], ['CANCELED', 'misslyckat']] as const) {
    for (const krediter of [0, 12]) {
      tjanst.slutfor(id, { status, krediter });
      assert.deepEqual(await klient.hamta(id, signal), { lage, krediter }, status);
    }
    for (const krediter of [undefined, null, '', '12', 12.5, -1, 2_147_483_648, Number.NaN, true]) {
      tjanst.slutfor(id, { status, krediter });
      const vad = `${status} ${String(krediter)}`;
      if (lage === 'klart') await assert.rejects(klient.hamta(id, signal), NEKAR, vad);
      // Samma svar när frågan ställs igen.
      else for (let gang = 0; gang < 2; gang += 1) assert.deepEqual(await klient.hamta(id, signal), { lage, krediter: null }, vad);
    }
  }
  // Ett misslyckat gäller bara i ett riktigt svar om just den beställningen.
  for (const status of [408, 425, 429, 500, 503]) {
    tjanst.styr('hamta', { satt: 'svara', status, kropp: { id, status: 'FAILED' } });
    await assert.rejects(klient.hamta(id, signal), INGET_SVAR, String(status));
  }
  tjanst.styr('hamta', { satt: 'svara', status: 200, kropp: { id: 'uppgift-2', status: 'FAILED' } });
  await assert.rejects(klient.hamta(id, signal), NEKAR);
  // Filmtjänstens ord och fält gäller inte här.
  for (const status of ['RUNNING', 'THROTTLED', 'CANCELLED', 'EXPIRED', 'succeeded', '']) {
    tjanst.slutfor(id, { status, krediter: 12 });
    await assert.rejects(klient.hamta(id, signal), NEKAR, status);
  }
  tjanst.styr('hamta', { satt: 'svara', status: 200, kropp: { id, status: 'SUCCEEDED', cost: { credits: 12 } } });
  await assert.rejects(klient.hamta(id, signal), NEKAR);
});

test('filerna: rätt antal och storlek ger dem i ordning, annars null, och ett uteblivet svar går att fråga om', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  await klient.skicka(payload('vyer'), signal, randomUUID());
  const [id, val] = ['uppgift-1', { antal: 3, storst: 4 }];
  const leverans = [1, 2, 3].map((nr) => new Uint8Array(nr + 1).fill(nr));
  const klar = (mer: Partial<Parameters<typeof tjanst.slutfor>[1]> = {}): void =>
    tjanst.slutfor(id, { status: 'SUCCEEDED', krediter: 12, leverans, ...mer });
  const hamta = () => klient.hamtaFiler(id, val, signal);

  // Bara en klar beställning har filer.
  for (const status of ['IN_PROGRESS', 'FAILED']) {
    klar({ status });
    await assert.rejects(hamta(), NEKAR, status);
  }
  klar();
  assert.deepEqual(await hamta(), leverans);
  const fore = tjanst.fragor('fil');
  for (const [vad, mer] of [['för få', { leverans: leverans.slice(1) }], ['för många', { leverans: [...leverans, leverans[0]!] }], ['inga', { leverans: [] }]] as const) {
    klar(mer);
    assert.equal(await hamta(), null, vad);
  }
  for (const antal of [null, '3', 2.5]) {
    klar({ antal });
    await assert.rejects(hamta(), NEKAR, `antalet ${String(antal)} går inte att läsa`);
  }
  assert.equal(tjanst.fragor('fil'), fore, 'antalet prövas innan en fil hämtas');
  for (const [vad, tredje] of [['tom', 0], ['för stor', 5]] as const) {
    klar({ leverans: [...leverans.slice(0, 2), new Uint8Array(tredje)] });
    assert.equal(await hamta(), null, vad);
  }

  klar();
  for (const vad of ['hamta', 'fil'] as const) {
    tjanst.styr(vad, { satt: 'tappa' });
    await assert.rejects(hamta(), INGET_SVAR, vad);
  }
  for (const [status, kropp] of [[200, HEMLIGT], [200, null], [404, { error: HEMLIGT }], [403, leverans[0]]] as const) {
    tjanst.styr('fil', { satt: 'svara', status, kropp });
    await assert.rejects(hamta(), NEKAR, String(status));
  }
  for (const vad of ['hamta', 'fil'] as const) for (const status of [429, 503]) {
    tjanst.styr(vad, { satt: 'svara', status, kropp: leverans[0] });
    await assert.rejects(hamta(), INGET_SVAR, `${vad} ${status}`);
  }
  assert.deepEqual(await hamta(), leverans);
  await assert.rejects(klient.hamtaFiler('inget nummer', val, signal), NEKAR);
  assert.deepEqual([tjanst.fragor('bestall'), tjanst.bestallningar().length], [1, 1]);
});

test('en referens går iväg en enda gång, också när den andra klienten är filmtjänstens', async (t) => {
  const { tjanst, underlag, klient, signal } = varld(t);
  const filmtjanst = pahittadFilmtjanst();
  const film = skapaFilmtjanst({ ledning: filmtjanst.ledning, underlag, tider: TIDER });
  const [modellens, filmens] = [randomUUID(), randomUUID()];
  await klient.skicka(payload('yta'), signal, modellens);
  await assert.rejects(film.skicka({ filer: [] }, signal, modellens), NEKAR);
  await film.skicka({ filer: [] }, signal, filmens);
  for (const referens of [modellens, filmens]) await assert.rejects(klient.skicka(payload('yta'), signal, referens), NEKAR);
  assert.deepEqual([tjanst.fragor('bestall'), filmtjanst.fragor('bestall')], [1, 1]);
});

test('radera ger beviset när tjänsten säger att beställningen är borta, och då går filerna inte att hämta', async (t) => {
  const { tjanst, klient, signal } = varld(t);
  await klient.skicka(payload('yta'), signal, randomUUID());
  tjanst.slutfor('uppgift-1', { status: 'SUCCEEDED', krediter: 30, leverans: [new Uint8Array([1])] });
  // Tjänsten säger ja men har den kvar.
  tjanst.styr('radera', { satt: 'svara', status: 204 });
  await assert.rejects(klient.radera('uppgift-1', signal), NEKAR);
  assert.deepEqual(await klient.radera('uppgift-1', signal), { raderaStatus: 204, hamtaStatus: 404 });
  await assert.rejects(klient.hamtaFiler('uppgift-1', { antal: 1, storst: 10 }, signal), NEKAR);
});
