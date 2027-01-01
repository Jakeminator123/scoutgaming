// Kortet i Dina scener: ett läge i taget, vad som saknas, en scen utan utkast, länken till steg 4, och Lägg undan utan React.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Scenpost } from '@scout/innehall-scener/format';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { SKOR, SLASKAR } from '@scout/visning-scen3d/tillbehorslista';
import { lasPekaren } from '../../../../../scenadress.ts';
import { scener as ord } from '../../../../../texter/scener.ts';
import type { Utbud } from '../../../../../utbud.ts';
import { lasValen } from '../../../../../valen.ts';
import { bytLage } from '../lagesbyte.ts';
import { nyScenlank, scenkort } from '../scenkort.ts';

const SCEN = '00000000-0000-4000-8000-000000000001';
const DEALER = '00000000-0000-4000-8000-0000000000d1';
/** Ett rum utan bild går inte att välja. Bara servern får läsa den riktiga listan, så provet har en egen. */
const medRum = (bild: boolean): Utbud => ({
  dealers: [{ id: 'docka' }, { id: 'film' }],
  filmdealrar: [{ id: DEALER, namn: 'Provdealer A' }],
  bakgrunder: [
    { id: 'gron', namn: 'Grön', visning: { slag: 'farg', farg: '#00b140' }, huvud: true },
    { id: 'venedig', namn: 'Venedig', visning: bild ? { slag: 'farg', farg: '#123456' } : null, huvud: true },
  ],
  bord: BORDEN,
  skor: SKOR,
  slaskar: SLASKAR,
});
const utbud = medRum(true);
const utanRum = medRum(false);
const UTKAST = { dealer: 'docka', bakgrund: 'venedig', bord: 'vinrod', sko: 'klar', slask: 'klar' };
const LAST = { slag: 'docka', dealer: null, bord: BORDEN[1]!.namn, bakgrund: 'Venedig', bild: null } as const;
const POST: Scenpost = {
  id: SCEN, namn: 'Provscen', utkast: UTKAST, revision: 3, lage: 'utkast', undanlagd: false, sparad: new Date('2027-01-01T12:00:00Z'), last: null,
};
const LAGRET = 'https://lager.example.test';
const kort = (andrat: Partial<Scenpost>, ur = utbud, lagret: string | null = LAGRET) => scenkort({ ...POST, ...andrat }, ur, lagret);

test('ett helt utkast har postens läge, och bara en scen som ett bolag har frågar före Lägg undan', () => {
  for (const [lage, utlagd] of [['utkast', false], ['utlagd', true], ['andrad', true]] as const) {
    const { brister, ...resten } = kort({ lage });
    assert.deepEqual([resten.lage, resten.utlagd, brister], [lage, utlagd, []], lage);
  }
  for (const hel of [{ ...UTKAST, dealer: DEALER }, { ...UTKAST, bakgrund: 'farg-1a7f4b' }]) assert.equal(kort({ utkast: hel }).lage, 'utkast');
});

test('Ofullständig går före varje annat läge, och kortet säger vad som saknas', () => {
  const fall = [
    [{ dealer: 'film' }, ['filmdealer']],
    [{ dealer: SCEN }, ['dealer']],
    [{ bakgrund: 'finns-inte' }, ['bakgrund']],
    [{ dealer: 'film', bord: 'finns-inte', sko: 'x', slask: '' }, ['filmdealer', 'bord', 'sko', 'slask']],
  ] as const;
  for (const [andrat, brister] of fall) {
    for (const lage of ['utkast', 'utlagd', 'andrad'] as const) {
      const ett = kort({ lage, utkast: { ...UTKAST, ...andrat } });
      assert.deepEqual([ett.lage, ett.brister, ett.utlagd], ['ofullstandig', brister, lage !== 'utkast']);
      // Valen byts aldrig ut i det tysta: steg 4 får det som är sparat, och säger själv till.
      assert.deepEqual(ett.utkast, { ...UTKAST, ...andrat });
    }
    for (const brist of brister) assert.ok(ord.brister[brist].length > 0);
  }
  // Ett rum som finns men vars bild inte går att nå.
  assert.deepEqual(kort({}, utanRum).brister, ['bakgrund']);
});

test('en scen som låstes utanför studion ritas ur sin låsta version, och är aldrig Ofullständig', () => {
  const utan = (last: Scenpost['last'], ur = utbud) => kort({ utkast: null, lage: 'utlagd', last }, ur);
  const forval = lasValen(new URLSearchParams(), utbud).val;
  assert.deepEqual(utan(LAST).utkast, { ...forval, bakgrund: 'venedig', bord: BORDEN[1]!.id });
  assert.equal(utan({ ...LAST, slag: 'film', dealer: DEALER }).utkast.dealer, DEALER);
  const udda = [null, { ...LAST, bord: 'Okänt bord', bakgrund: 'Okänt rum' }, { ...LAST, slag: 'film', dealer: SCEN }, { ...LAST, slag: 'stillbild' }] as const;
  for (const last of udda) {
    const { lage, brister, utkast } = utan(last);
    assert.deepEqual([lage, brister], ['utlagd', []]);
    // Allt i länken går att välja i steg 4.
    assert.equal(lasValen(new URLSearchParams(utkast), utbud).okant, false);
  }
  assert.deepEqual(utan(null).utkast, forval);
  assert.deepEqual(utan(LAST, utanRum).utkast, { ...forval, bord: BORDEN[1]!.id });
});

test('bilden visas bara när scenen är som den lades ut, och annars gäller ritningen av det som är sparat nu', () => {
  const bild = `scener/${SCEN}/${'a'.repeat(64)}.jpg`;
  const med = (lage: Scenpost['lage'], last: Scenpost['last'], lagret?: string | null) => kort({ lage, last }, utbud, lagret).bild;
  assert.equal(med('utlagd', { ...LAST, bild }), `${LAGRET}/${bild}`);
  assert.equal(med('utlagd', { ...LAST, bild }, '/lokala-filer/publikt'), `/lokala-filer/publikt/${bild}`);
  // Ändrad sedan dess, utan bolag, utan bild, aldrig utlagd, utan lager och med en trasig sökväg.
  for (const utan of [med('andrad', { ...LAST, bild }), med('utkast', { ...LAST, bild }), med('utlagd', LAST), med('utkast', null), med('utlagd', { ...LAST, bild }, null), med('utlagd', { ...LAST, bild: '/ond.example.test/a.jpg' })]) {
    assert.equal(utan, null);
  }
  // En scen som låstes utanför studion har inget utkast, och kan ha en bild.
  assert.equal(kort({ utkast: null, lage: 'utlagd', last: { ...LAST, bild } }).bild, `${LAGRET}/${bild}`);
});

test('länken bär valen och sparningen de bygger på, aldrig namnet, och Ny scen pekar inte på någon scen', () => {
  const { lank } = kort({});
  assert.equal(lank, `/studio/4-gra-studio?dealer=docka&bakgrund=venedig&bord=vinrod&sko=klar&slask=klar&scen=${SCEN}.3`);
  const ny = new URL(nyScenlank(utbud), 'https://studion.example');
  assert.equal(lasPekaren(ny.searchParams), null);
  // Utan val i adressen hade fliken öppnat den senaste scenen.
  assert.deepEqual(Object.fromEntries(ny.searchParams), lasValen(new URLSearchParams(), utbud).val);
});

test('Lägg undan: bara serverns eget läge är ett ja, och varje nej har sin mening', async () => {
  const skickat: unknown[] = [];
  const med = (status: number, kropp: unknown) => bytLage(SCEN, true, async (vag, val) => {
    skickat.push([vag, val?.method, val?.body]);
    return Response.json(kropp, { status });
  });
  assert.equal(await med(200, { undanlagd: true }), null);
  assert.deepEqual(skickat, [[`/studio/api/scener/${SCEN}/lage`, 'POST', '{"undanlagd":true}']]);
  const nej = [[200, { undanlagd: false }, 'oklart'], [401, { kod: 'ej_inloggad' }, 'utloggad'], [403, { kod: 'nekad' }, 'nekad'], [404, { kod: 'saknas' }, 'borta'],
    [422, { kod: 'ogiltigt' }, 'gick_inte'], [400, { kod: 'toString' }, 'gick_inte'], [500, {}, 'oklart']] as const;
  for (const [status, kropp, fel] of nej) {
    assert.equal(await med(status, kropp), fel, String(status));
    assert.match(ord.fel[fel], /\.$/);
  }
});
