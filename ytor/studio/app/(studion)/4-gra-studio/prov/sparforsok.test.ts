import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Sparadscen } from '@scout/innehall-scener/format';
import { spara as ord } from '../../../../texter/spara.ts';
import type { Scenval } from '../../../../valen.ts';
import { type Grund, hamtaSparad, skapaSparforsok, type Sparfel } from '../sparforsok.ts';
import { jamka, type Utkast } from '../utkast.ts';

const VAL: Scenval = { dealer: 'docka', bakgrund: 'studio', bord: 'gron', sko: 'klar', slask: 'klar' };
const NAMN = 'Provscen A';
const BAS: Utkast = { namn: NAMN, val: VAL };
const med = (namn: string, val: Partial<Scenval> = {}): Utkast => ({ namn, val: { ...VAL, ...val } });
const VINROTT = med(NAMN, { bord: 'vinrod' });

type Kropp = { id?: string; namn: string; utkast: Scenval; revision?: number };
/** borta: frågan kom aldrig fram. osett: servern gjorde det, men svaret kom aldrig fram. */
type Svar = 'borta' | 'osett' | (() => Response);
const nej = (status: number, kod: string, mer: object = {}) => () => Response.json({ kod, begaran: 'b', ...mer }, { status });

/** En påhittad server med samma regler som rutterna. Varje sparning tar nästa svar i listan, och svarar sedan som vanligt. */
function riggad(...svaren: Svar[]) {
  const scener = new Map<string, Sparadscen>();
  const anrop: { metod: string; vag: string; kropp: Kropp }[] = [];
  /** Körs innan en sparning prövas, som när en annan flik hinner före. */
  const fore: (() => void)[] = [];
  let nr = 0;
  const skriv = (id: string, { namn, val }: Utkast): Sparadscen => {
    const scen = { id, namn, utkast: val, revision: (scener.get(id)?.revision ?? 0) + 1 };
    scener.set(id, scen);
    return scen;
  };
  const prova = (id: string, { namn, utkast, revision = 0 }: Kropp): Response => {
    const finns = scener.get(id);
    if (!finns && revision > 0) return nej(404, 'saknas')();
    if (finns && JSON.stringify([finns.namn, finns.utkast]) === JSON.stringify([namn, utkast])) return Response.json({ scen: finns });
    if (finns && finns.revision !== revision) return nej(409, 'krock', { scen: finns })();
    return Response.json({ scen: skriv(id, { namn, val: utkast }) });
  };
  const hamta: typeof fetch = async (vag, val) => {
    const kropp = JSON.parse(String(val?.body)) as Kropp;
    anrop.push({ metod: String(val?.method), vag: String(vag), kropp });
    fore.shift()?.();
    const svar = svaren.shift();
    if (typeof svar === 'function') return svar();
    if (svar === 'borta') throw new TypeError(`nätet bröts för ${kropp.namn}`);
    const svaret = prova(kropp.id ?? String(vag).split('/').at(-1)!, kropp);
    if (svar === 'osett') throw new TypeError(`nätet bröts för ${kropp.namn}`);
    return svaret;
  };
  const spara = skapaSparforsok({ hamta, nyttId: () => `id-${++nr}` });
  /** En scen som redan är sparad, så som fliken ser den när den öppnas. */
  const sparad = (utkast: Utkast): Grund => ({ id: 'scen', revision: skriv('scen', utkast).revision, bas: utkast });
  return { spara, sparad, skriv, scener, anrop, fore };
}

test('bara 409 med kod krock för samma scen är en krock, och då är inget sparat', async () => {
  const annans = (id: string) => ({ scen: { id, namn: NAMN, utkast: med(NAMN, { bord: 'bla' }).val, revision: 7 } });
  const krock = riggad(nej(409, 'krock', annans('scen')));
  const grund = krock.sparad(BAS);
  const utfall = await krock.spara(grund, VINROTT);
  assert.deepEqual(utfall, { lage: 'krock', ...annans('scen'), grund: { id: 'scen', revision: 7, bas: BAS } });
  assert.equal(krock.anrop.length, 1);
  assert.deepEqual(krock.scener.get('scen')?.utkast, VAL);

  const inte = [nej(409, 'krock', annans('en-annan')), nej(409, 'krock'), nej(409, 'inaktuell', annans('scen')), nej(422, 'krock', annans('scen'))];
  for (const svar of inte) assert.deepEqual(await riggad(svar).spara(grund, VINROTT), { lage: 'fel', fel: 'gick_inte' });
});

test('ett tappat svar ger samma id igen och en enda scen, två tryck ger en fråga, och nästa nya scen får ett eget id', async () => {
  for (const tappat of ['borta', 'osett'] as const) {
    const { spara, scener, anrop } = riggad(tappat);
    assert.deepEqual(await spara(null, BAS), { lage: 'fel', fel: 'oklart' });
    const [forst, andra] = await Promise.all([spara(null, med(`  ${NAMN} `)), spara(null, BAS)]);
    assert.deepEqual(forst, { lage: 'klar', scen: { id: 'id-1', namn: NAMN, utkast: VAL, revision: 1 }, jamkat: false });
    assert.deepEqual(andra, { lage: 'pagar' });
    assert.deepEqual([...scener.keys()], ['id-1']);
    assert.deepEqual(anrop[1], { metod: 'POST', vag: '/studio/api/scener', kropp: { id: 'id-1', namn: NAMN, utkast: VAL } });
    await spara(null, BAS);
    assert.deepEqual([...scener.keys()], ['id-1', 'id-2']);
  }
});

test('ens egen sparning utan svar är ingen krock, och tar inte med sig den andra flikens ändring bort', async () => {
  // Det vinröda bordet sparades fast svaret försvann. Sedan byter man till det blå.
  const ensam = riggad('osett');
  const grund = ensam.sparad(BAS);
  assert.deepEqual(await ensam.spara(grund, VINROTT), { lage: 'fel', fel: 'oklart' });
  const blatt = med(NAMN, { bord: 'bla' });
  assert.deepEqual(await ensam.spara(grund, blatt), { lage: 'klar', scen: { id: 'scen', namn: NAMN, utkast: blatt.val, revision: 3 }, jamkat: false });

  // En annan flik bytte namn. Våra ändringar lades ihop och sparades, men också det svaret försvann.
  const tva = riggad(nej(409, 'krock', { scen: { id: 'scen', namn: 'Annat namn', utkast: VAL, revision: 2 } }), 'osett');
  const min = tva.sparad(BAS);
  tva.skriv('scen', med('Annat namn'));
  assert.deepEqual(await tva.spara(min, VINROTT), { lage: 'fel', fel: 'oklart' });
  const utfall = await tva.spara(min, VINROTT);
  assert.ok(utfall.lage === 'klar' && utfall.jamkat);
  assert.deepEqual([utfall.scen.namn, utfall.scen.utkast?.bord], ['Annat namn', 'vinrod']);
});

test('har flikarna ändrat var sin del sparas båda med en fråga till, men aldrig fler, och en okänd bas ger alltid krocken', async () => {
  const { spara, sparad, skriv, scener, anrop, fore } = riggad();
  const grund = sparad(BAS);
  skriv('scen', med('Annat namn'));
  const utfall = await spara(grund, VINROTT);
  assert.deepEqual(utfall, { lage: 'klar', scen: { id: 'scen', namn: 'Annat namn', utkast: VINROTT.val, revision: 3 }, jamkat: true });
  assert.deepEqual(anrop.map(({ metod, vag, kropp }) => [metod, vag, kropp.revision]), [['PUT', '/studio/api/scener/scen', 1], ['PUT', '/studio/api/scener/scen', 2]]);
  // Det man hann byta medan svaret väntades ligger kvar, och resten är det sparade.
  const nu = med(NAMN, { bord: 'bla' });
  assert.deepEqual(jamka(VINROTT, nu, { namn: 'Annat namn', val: VINROTT.val }).utkast, med('Annat namn', { bord: 'bla' }));

  // Den andra fliken hinner före en gång till.
  anrop.length = 0;
  fore.push(() => {}, () => void skriv('scen', med('Ett tredje namn', { bord: 'vinrod' })));
  const gammal: Grund = { id: 'scen', revision: 2, bas: med('Annat namn', { bord: 'vinrod' }) };
  skriv('scen', med('Ett nytt namn', { bord: 'vinrod' }));
  assert.deepEqual(await spara(gammal, med('Annat namn', { bord: 'bla' })), { lage: 'fel', fel: 'andrades' });
  assert.equal(anrop.length, 2);
  assert.equal(scener.get('scen')?.namn, 'Ett tredje namn');

  const okand = await spara({ ...gammal, bas: null }, med('Ett tredje namn', { bord: 'bla' }));
  assert.ok(okand.lage === 'krock' && okand.grund.bas === null);
  assert.equal(scener.get('scen')?.utkast?.bord, 'vinrod');
});

test('varje nej har sin mening, ett namn som inte duger skickas aldrig, och namnet står varken i ett fel eller i loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const fallen: [Svar, Sparfel][] = [
    [nej(409, 'personens_namn'), 'personens_namn'], [nej(404, 'saknas'), 'saknas'], [nej(422, 'ogiltigt'), 'ogiltigt'], [nej(401, 'ej_inloggad'), 'utloggad'],
    [nej(403, 'nekad'), 'nekad'], [nej(400, 'constructor'), 'gick_inte'], [nej(503, 'okant'), 'oklart'], [() => Response.json({ scen: {} }), 'oklart'], ['borta', 'oklart'],
  ];
  for (const [svar, fel] of fallen) {
    const utfall = await riggad(svar).spara(null, BAS);
    assert.deepEqual(utfall, { lage: 'fel', fel });
    assert.doesNotMatch(JSON.stringify(utfall), /Provscen/);
  }
  const meningar = Object.values(ord.fel);
  assert.equal(new Set(meningar).size, meningar.length);
  for (const mening of meningar) assert.match(mening, /^\p{Lu}.+\.$/u);

  const { spara, anrop } = riggad();
  for (const namn of ['', '   ', 'a'.repeat(121)]) assert.deepEqual(await spara(null, med(namn)), { lage: 'fel', fel: 'namnet' });
  assert.equal(anrop.length, 0);

  // Scenen som ska öppnas: en som låstes utanför studion har inga val, och ett svar om en annan scen är inget svar.
  const scen: Sparadscen = { id: 'scen', namn: NAMN, utkast: null, revision: 1 };
  const las = (svar: () => Response) => hamtaSparad('scen', { hamta: (vag) => (assert.equal(vag, '/studio/api/scener/scen/sparad'), Promise.resolve(svar())) });
  assert.deepEqual(await las(() => Response.json({ scen })), { scen });
  for (const fel of [{ ...scen, id: 'en-annan' }, { ...scen, utkast: { bord: 'gron' } }]) assert.deepEqual(await las(() => Response.json({ scen: fel })), { fel: 'olast' });
  assert.deepEqual([await las(nej(404, 'saknas')), await las(nej(503, 'okant')), await las(nej(422, 'ogiltigt'))], [{ fel: 'saknas' }, { fel: 'olast' }, { fel: 'olast' }]);
  assert.deepEqual(loggar.map((logg) => logg.mock.callCount()), [0, 0, 0, 0, 0]);
});
