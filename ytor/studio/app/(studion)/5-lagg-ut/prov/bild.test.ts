// Bilden av scenen i steg 5, med påhittad 3D-scen och server. Att ett tryck har en nyckel prövas i laggforsok.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nasta } from 'node:timers/promises';
import { bakningUr, packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Scenutkast } from '@scout/innehall-scener/format';
import type { Docka, Uppspelare, Uppspelarval } from '@scout/visning-scen3d';
import { STILLBILD } from '../../../../scenrutter.ts';
import { byggUtbud } from '../../../../utbud.ts';
import { BILDTID, garAttVisa, oppnaScenen, type Scenlage, skapaTrycket, type TaBild } from '../bild.ts';

const UTBUD = byggUtbud('/filer/rum/');
const RUMMET: Scenutkast = { dealer: 'docka', bakgrund: 'venedig', bord: UTBUD.bord[1]!.id, sko: UTBUD.skor[0]!.id, slask: UTBUD.slaskar[0]!.id };
const SCEN = { id: 'scen', revision: 3 };
const SETT = { scen: SCEN, bolag: [] };
const BILDEN = new Blob([Uint8Array.from({ length: 70_000 }, (_, i) => i % 251)], { type: 'image/jpeg' });

const VILA = await (() => {
  const stallning = { leder: { hand: { lage: [0, 0.1, 0] } }, kort: null, former: {} };
  const ankare = { namn: 'A1', version: '1' };
  return packaBakning(bakningUr({
    nyckel: 'prov', handling: 'prov', plats: null, hand: null, kort: null, riktning: null, fran: ankare, till: ankare,
    bilderPerSekund: 30, landning: null, handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  }, [stallning, stallning]));
})();

// Scenen -----------------------------------------------------------------------------------------------------------

type Del = 'bordet' | 'rummet' | 'dockan';
/** `vanta` är det som varje del väntar på, och `nekas` en del som inte går att hämta. Resten är klart på en gång. */
function rigga({ vanta = {}, nekas, vila = true }: { vanta?: Partial<Record<Del, Promise<void>>>; nekas?: Del; vila?: boolean } = {}) {
  const del = async (namn: Del): Promise<void> => {
    await vanta[namn];
    if (nekas === namn) throw new Error(`${namn} gick inte att hämta`);
  };
  const lagen: Scenlage[] = [];
  const hant: string[] = [];
  let fel = (_orsak: string): void => {};
  const skapaUppspelare = (val: Uppspelarval): Uppspelare => {
    fel = val.fel;
    return {
      klar: del('bordet'),
      bytTillbehor() {},
      async bytBakgrund(_, bild) {
        hant.push(`rummet ${bild}`);
        await del('rummet');
      },
      async docka({ fil }) {
        hant.push(`dockan ${fil}`);
        await del('dockan');
        return {} as Docka;
      },
      async stillbild(matt) {
        hant.push(`bilden ${matt.bredd} ${matt.hojd}`);
        return BILDEN;
      },
      stang: () => void hant.push('stängd'),
    } as Partial<Uppspelare> as Uppspelare;
  };
  const stang = oppnaScenen({} as HTMLCanvasElement, { utkast: RUMMET, utbud: UTBUD, filer: { bord: '/filer/bord.glb', docka: '/filer/docka/' } }, (lage) => void lagen.push(lage), {
    ladda: async () => ({ skapaUppspelare }),
    hamta: async () => (vila ? new Response(VILA as Uint8Array<ArrayBuffer>) : new Response(null, { status: 404 })),
  });
  const ta = (): Promise<Blob | null> => (lagen[0] as Extract<Scenlage, { ta: TaBild }>).ta();
  return { lagen, hant, stang, ta, tappa: () => fel('Grafiken tappades.'), slag: () => lagen.map(({ slag }) => slag) };
}

test('bilden väntar tills bordet, rummet och dockan syns, och tas i måttet som servern kräver', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const r = rigga({ vanta: { dockan: promise } });
  const vantar = r.ta();
  while (r.hant.length < 2) await nasta();
  await nasta();
  assert.deepEqual([r.slag(), r.hant], [['hamtar'], ['rummet /filer/rum/venedig', 'dockan /filer/docka/docka.glb']]);
  resolve();
  assert.equal(await vantar, BILDEN);
  assert.deepEqual([r.slag(), r.hant.at(-1)], [['hamtar', 'klar'], `bilden ${STILLBILD.bredd} ${STILLBILD.hojd}`]);
});

test('kommer bordet, rummet, dockan eller hennes vila inte fram tas ingen bild, och scenen stängs', async () => {
  for (const val of [{ nekas: 'bordet' }, { nekas: 'rummet' }, { nekas: 'dockan' }, { vila: false }] as const) {
    const r = rigga(val);
    assert.equal(await r.ta(), null);
    assert.deepEqual(r.slag(), ['hamtar', 'ingen']);
    assert.equal(r.hant.filter((vad) => vad === 'stängd').length, 'vila' in val ? 0 : 1);
    assert.ok(!r.hant.some((vad) => vad.startsWith('bilden')));
  }
});

test('tappas grafiken efteråt tas ingen bild, och en stängd scen säger inget mer', async () => {
  const tappad = rigga();
  await tappad.ta();
  tappad.tappa();
  assert.equal(await tappad.ta(), null);
  assert.deepEqual(tappad.slag(), ['hamtar', 'klar', 'ingen']);

  const { promise, reject } = Promise.withResolvers<void>();
  const stangd = rigga({ vanta: { dockan: promise } });
  while (stangd.hant.length < 2) await nasta();
  stangd.stang();
  reject(new Error('Scenen stängdes.'));
  assert.equal(await stangd.ta(), null);
  assert.deepEqual([stangd.slag(), stangd.hant.at(-1)], [['hamtar'], 'stängd']);
});

test('bara en scen där allt som är valt går att visa öppnas i 3D', () => {
  assert.ok(garAttVisa(RUMMET, UTBUD));
  assert.ok(garAttVisa({ ...RUMMET, bakgrund: 'farg-1a7f4b' }, UTBUD));
  assert.ok(!garAttVisa(RUMMET, byggUtbud(null)), 'rummets bild går inte att nå');
  for (const fel of [{ dealer: 'film' }, { bakgrund: 'borta' }, { bord: 'borta' }, { sko: 'borta' }, { slask: 'borta' }]) assert.ok(!garAttVisa({ ...RUMMET, ...fel }, UTBUD), JSON.stringify(fel));
});

// Trycket ----------------------------------------------------------------------------------------------------------

/** En server som svarar med `stillbild` på bilden, och alltid lägger ut. */
function server(stillbild: () => Response | Promise<Response>) {
  const fragor: { vad: string; kropp: Record<string, unknown> }[] = [];
  const hamta: typeof fetch = async (vag, val) => {
    const vad = String(vag).split('/').at(-1)!;
    fragor.push({ vad, kropp: JSON.parse(String(val?.body)) as Record<string, unknown> });
    if (vad === 'stillbild') return stillbild();
    return Response.json({ namn: 'Provscen A', utlaggning: 1, ny: true, bolag: [], spel: [], scoutspel: null });
  };
  return { trycket: skapaTrycket({ hamta }), fragor, vad: () => fragor.map((en) => en.vad) };
}
const sparad = (): Response => Response.json({ sparad: true });
const hanger = (): Promise<never> => new Promise(() => {});

test('bilden skickas före utläggningen, hel och med sparningen den visar, och två tryck ger en av varje', async () => {
  const { trycket, fragor, vad } = server(sparad);
  const ta = async (): Promise<Blob> => BILDEN;
  const [forst, andra] = await Promise.all([trycket(SETT, ['scout'], ta), trycket(SETT, ['scout'], ta)]);
  assert.deepEqual([forst.lage, andra.lage, vad()], ['klar', 'pagar', ['stillbild', 'lagg-ut']]);
  const { bild, ...resten } = fragor[0]!.kropp;
  assert.deepEqual(resten, { revision: 3 });
  assert.deepEqual(Buffer.from(String(bild), 'base64'), Buffer.from(await BILDEN.arrayBuffer()));
});

test('ett tryck lägger ut en gång när bilden saknas, är tom, är för stor, går sönder eller nekas', async () => {
  const forStor = new Blob([new Uint8Array(STILLBILD.storst + 1)]);
  const nej = (status: number) => () => Response.json({ kod: 'lagring', begaran: 'b' }, { status });
  const fallen: [string, TaBild | null, () => Response, number][] = [
    ['saknas', null, sparad, 0], ['tom', async () => null, sparad, 0], ['för stor', async () => forStor, sparad, 0],
    ['går sönder', () => Promise.reject(new Error('trasig')), sparad, 0],
    ['nekas', async () => BILDEN, nej(403), 1], ['inget lager', async () => BILDEN, nej(503), 1], ['obegripligt svar', async () => BILDEN, () => new Response('<html>'), 1],
  ];
  for (const [namn, ta, svar, bilder] of fallen) {
    const { trycket, vad } = server(svar);
    assert.equal((await trycket(SETT, ['scout'], ta)).lage, 'klar', namn);
    assert.deepEqual(vad(), [...Array<string>(bilder).fill('stillbild'), 'lagg-ut'], namn);
  }
});

test('bilden och utläggningen går fram i en äldre webbläsare, som saknar Promise.withResolvers', async (t) => {
  const { withResolvers } = Promise;
  t.after(() => Object.assign(Promise, { withResolvers }));
  Reflect.deleteProperty(Promise, 'withResolvers');
  const { trycket, vad } = server(sparad);
  assert.equal((await trycket(SETT, ['scout'], async () => BILDEN)).lage, 'klar');
  assert.deepEqual(vad(), ['stillbild', 'lagg-ut']);
});

test('hänger bilden eller svaret läggs scenen ut efter åtta sekunder, en gång, och ett tryck under tiden gör inget', { timeout: 20_000 }, async (t) => {
  for (const [ta, bilder] of [[hanger, 0], [async () => BILDEN, 1]] as const) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { trycket, vad } = server(hanger);
    const vantar = trycket(SETT, ['scout'], ta);
    while (vad().length < bilder) await nasta();
    t.mock.timers.tick(BILDTID - 1);
    await nasta();
    assert.deepEqual([(await trycket(SETT, ['scout'], ta)).lage, vad().length], ['pagar', bilder]);
    t.mock.timers.tick(1);
    assert.equal((await vantar).lage, 'klar');
    assert.equal(vad().filter((en) => en === 'lagg-ut').length, 1);
    t.mock.timers.reset();
  }
  assert.equal(BILDTID, 8_000);
});
