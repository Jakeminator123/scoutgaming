import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Sparadscen } from '@scout/innehall-scener/format';
import type { Bolagsrad, Forkontrollsvar, Kvittosvar, Laggutfraga, Spelrad } from '../../../../scenrutter.ts';
import { laggUt as ord } from '../../../../texter/lagg-ut.ts';
import { forvalda, hindret, kolla, type Laggfel, perBolag, skapaLaggforsok } from '../laggforsok.ts';

const SCEN: Sparadscen = { id: 'scen', namn: 'Provscen A', utkast: { dealer: 'docka', bakgrund: 'studio', bord: 'gron', sko: 'klar', slask: 'klar' }, revision: 3 };
const SCOUT: Bolagsrad = { id: 'scout', namn: 'Scout', scout: true, lage: 'valbart', aterkallad: null };
const PROV: Bolagsrad = { id: 'prov', namn: 'Provbolaget', scout: false, lage: 'valbart', aterkallad: null };
const KOLLEN: Forkontrollsvar = { scen: SCEN, brister: [], anmarkningar: [], andrad: true, nyttNamn: false, bolag: [SCOUT, PROV], spel: [] };
const spel = (bolag: string, namn: string, bordetByts = false): Spelrad => ({ bolag, namn, bordetByts });

/** borta: frågan kom aldrig fram. osett: servern lade ut, men svaret kom aldrig fram. */
type Svar = 'borta' | 'osett' | (() => Response | Promise<Response>);
const nej = (status: number, kod: string, mer: object = {}) => () => Response.json({ kod, begaran: 'b', ...mer }, { status });

/** En påhittad server med ruttens regel: samma nyckel ger samma kvitto. Varje fråga tar nästa svar i listan, och svaras sedan som vanligt. */
function riggad(...svaren: Svar[]) {
  const utlagt = new Map<string, Kvittosvar>();
  const anrop: { vag: string; kropp: Laggutfraga }[] = [];
  let nr = 0;
  const laggPa = ({ nyckel, bolag }: Laggutfraga): Kvittosvar => {
    const kvitto = utlagt.get(nyckel) ?? { namn: SCEN.namn, utlaggning: utlagt.size + 1, ny: true, bolag, spel: [], scoutspel: SCEN.namn };
    utlagt.set(nyckel, kvitto);
    return kvitto;
  };
  const hamta: typeof fetch = async (vag, val) => {
    const kropp = JSON.parse(String(val?.body)) as Laggutfraga;
    anrop.push({ vag: String(vag), kropp });
    const svar = svaren.shift();
    if (typeof svar === 'function') return svar();
    if (svar !== 'borta') laggPa(kropp);
    if (svar !== undefined) throw new TypeError(`nätet bröts för ${SCEN.namn}`);
    return Response.json(laggPa(kropp));
  };
  return { laggUt: skapaLaggforsok({ hamta, nyNyckel: () => `nyckel-${++nr}` }), hamta, utlagt, anrop, nycklar: () => anrop.map(({ kropp }) => kropp.nyckel) };
}
const OKLART = { lage: 'fel', fel: 'oklart' } as const;

test('två tryck ger en fråga och en utläggning, och nästa tryck får en egen nyckel', async () => {
  const { laggUt, utlagt, anrop, nycklar } = riggad();
  const [forst, andra] = await Promise.all([laggUt(KOLLEN, ['scout', 'prov']), laggUt(KOLLEN, ['scout', 'prov'])]);
  assert.deepEqual(forst, { lage: 'klar', kvitto: utlagt.get('nyckel-1') });
  assert.deepEqual(andra, { lage: 'pagar' });
  assert.deepEqual(anrop, [{ vag: '/studio/api/scener/scen/lagg-ut', kropp: { nyckel: 'nyckel-1', revision: 3, bolag: ['prov', 'scout'], aterkallade: {} } }]);
  await laggUt(KOLLEN, ['scout', 'prov']);
  assert.deepEqual(nycklar(), ['nyckel-1', 'nyckel-2']);
});

test('trycket bär när scenen togs bort från de valda bolagen, så som sidan visade det', async () => {
  const [forr, nu] = ['2027-01-01T10:00:00.000Z', '2027-01-01T11:00:00.000Z'];
  const sett = (tid: string) => ({ scen: SCEN, bolag: [{ ...SCOUT, aterkallad: forr }, { ...PROV, aterkallad: tid }] });
  const { laggUt, anrop } = riggad('osett', 'osett');
  for (const [tid, valda] of [[forr, ['prov']], [forr, ['prov']], [nu, ['prov']]] as const) await laggUt(sett(tid), valda);
  // Har sidan läst om sedan det tappade svaret är det ett nytt tryck.
  assert.deepEqual(anrop.map(({ kropp }) => [kropp.nyckel, kropp.aterkallade]), [['nyckel-1', { prov: forr }], ['nyckel-1', { prov: forr }], ['nyckel-2', { prov: nu }]]);
});

test('ett sent svar räknas inte: trycket blir oklart efter en minut, och nästa försök ger samma utläggning', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { hamta: svara, utlagt, nycklar } = riggad();
  let forst = true;
  const hamta: typeof fetch = async (vag, val) => {
    const svaret = await svara(vag, val);
    if (!forst) return svaret;
    forst = false;
    // Servern är klar, men svaret är kvar på vägen tills klockan går ut.
    return new Promise((_, avvisa) => val!.signal!.addEventListener('abort', () => avvisa(new DOMException('avbruten', 'AbortError'))));
  };
  let nr = 0;
  const laggUt = skapaLaggforsok({ hamta, nyNyckel: () => `nyckel-${++nr}` });
  const vantar = laggUt(KOLLEN, ['scout']);
  await new Promise(setImmediate);
  t.mock.timers.tick(59_999);
  assert.deepEqual(await laggUt(KOLLEN, ['scout']), { lage: 'pagar' });
  t.mock.timers.tick(1);
  assert.deepEqual(await vantar, OKLART);
  assert.deepEqual(await laggUt(KOLLEN, ['scout']), { lage: 'klar', kvitto: utlagt.get('nyckel-1') });
  assert.deepEqual([utlagt.size, nycklar()], [1, ['nyckel-1', 'nyckel-1']]);
});

test('ett svar som inte går att läsa är aldrig klart, och samma nyckel gäller tills svaret är avgjort', async () => {
  const { utlaggning: _, ...utanNummer } = { namn: SCEN.namn, utlaggning: 1, ny: true, bolag: [], spel: [], scoutspel: null };
  const tappade: Svar[] = ['borta', 'osett', nej(503, 'okant'), () => new Response('<html>', { status: 200 }), () => Response.json(utanNummer)];
  const { laggUt, utlagt, nycklar } = riggad(...tappade);
  for (const _svar of tappade) assert.deepEqual(await laggUt(KOLLEN, ['scout']), OKLART);
  assert.equal((await laggUt(KOLLEN, ['scout'])).lage, 'klar');
  assert.deepEqual([utlagt.size, new Set(nycklar()).size], [1, 1]);

  // Ett nej är ett svar. Nästa tryck är då ett nytt.
  const nekad = riggad(nej(422, 'ogiltigt'));
  await nekad.laggUt(KOLLEN, ['scout']);
  await nekad.laggUt(KOLLEN, ['scout']);
  assert.deepEqual(nekad.nycklar(), ['nyckel-1', 'nyckel-2']);
});

test('ändras valen eller scenen efter ett tappat svar är det ett nytt tryck, men ordningen på bolagen spelar ingen roll', async () => {
  const { laggUt, nycklar } = riggad('osett', 'osett', 'osett', 'osett');
  await laggUt(KOLLEN, ['scout', 'prov']);
  await laggUt(KOLLEN, ['prov', 'scout', 'prov']);
  await laggUt(KOLLEN, ['scout']);
  await laggUt({ ...KOLLEN, scen: { ...SCEN, revision: 4 } }, ['scout']);
  assert.deepEqual(nycklar(), ['nyckel-1', 'nyckel-1', 'nyckel-2', 'nyckel-3']);
});

test('ändrades ett bolag samtidigt försöker den en gång till med samma nyckel, och aldrig fler', async () => {
  const enGang = riggad(nej(409, 'inaktuell'));
  assert.equal((await enGang.laggUt(KOLLEN, ['scout'])).lage, 'klar');
  assert.deepEqual(enGang.nycklar(), ['nyckel-1', 'nyckel-1']);

  const tvaGanger = riggad(nej(409, 'inaktuell'), nej(409, 'inaktuell'));
  assert.deepEqual(await tvaGanger.laggUt(KOLLEN, ['scout']), { lage: 'fel', fel: 'samtidigt' });
  assert.deepEqual([tvaGanger.anrop.length, tvaGanger.utlagt.size], [2, 0]);

  const kollen = riggad(nej(409, 'inaktuell'), () => Response.json(KOLLEN));
  assert.deepEqual(await kolla(SCEN, { hamta: kollen.hamta }), { lage: 'klar', svar: KOLLEN });
  const fragan = { vag: '/studio/api/scener/scen/forkontroll', kropp: { revision: 3 } };
  assert.deepEqual(kollen.anrop, [fragan, fragan]);
});

test('en krock visar det sparade, och bristerna kommer i ord. Bara för den här scenen, och bara med rätt svar', async () => {
  const annans = { ...SCEN, namn: 'Provscen B', revision: 4 };
  const brister = ['Rummet är inte inlagt än.', 'Dockan har inga rörelser.'];
  assert.deepEqual(await riggad(nej(409, 'krock', { scen: annans })).laggUt(KOLLEN, ['scout']), { lage: 'krock', scen: annans });
  assert.deepEqual(await kolla(SCEN, { hamta: riggad(nej(409, 'krock', { scen: annans })).hamta }), { lage: 'krock', scen: annans });
  assert.deepEqual(await riggad(nej(422, 'ofullstandig', { brister })).laggUt(KOLLEN, ['scout']), { lage: 'brister', brister });

  const inte = [
    nej(409, 'krock', { scen: { ...annans, id: 'en-annan' } }), nej(409, 'krock'), nej(422, 'krock', { scen: annans }),
    nej(422, 'ofullstandig', { brister: [] }), nej(422, 'ofullstandig', { brister: [7] }), nej(409, 'ofullstandig', { brister }),
  ];
  for (const svar of inte) assert.deepEqual(await riggad(svar).laggUt(KOLLEN, ['scout']), { lage: 'fel', fel: 'gick_inte' });
});

test('varje nej har sin mening, och scenens namn står varken i ett fel, i en adress eller i loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const fallen: [Svar, Laggfel][] = [
    [nej(404, 'saknas'), 'saknas'], [nej(409, 'personens_namn'), 'personens_namn'], [nej(422, 'ogiltigt'), 'andrat'],
    [nej(401, 'ej_inloggad'), 'utloggad'], [nej(403, 'nekad'), 'nekad'], [nej(400, 'constructor'), 'gick_inte'], [nej(500, 'okant'), 'oklart'], ['borta', 'oklart'],
  ];
  for (const [svar, fel] of fallen) {
    const { laggUt, anrop } = riggad(svar);
    const utfall = await laggUt(KOLLEN, ['scout']);
    assert.deepEqual(utfall, { lage: 'fel', fel });
    assert.doesNotMatch(JSON.stringify([utfall, anrop]), /Provscen/);
  }
  // Före trycket är inget gjort, så där är ett tappat svar inte oklart. Och ett svar om en annan scen är inget svar.
  for (const svar of ['borta', nej(503, 'okant'), () => Response.json({ ...KOLLEN, scen: { ...SCEN, id: 'en-annan' } })] as const) {
    assert.deepEqual(await kolla(SCEN, { hamta: riggad(svar).hamta }), { lage: 'fel', fel: 'olast' });
  }
  const meningar = [...Object.values(ord.fel), ...Object.values(ord.hinder)];
  assert.equal(new Set(meningar).size, meningar.length);
  for (const mening of meningar) assert.match(mening, /^\p{Lu}.+\.$/u);
  for (const { mock } of loggar) assert.equal(mock.callCount(), 0);
});

test('Scout är förvalt när det går att välja, och knappen är låst när något saknas eller när trycket inte hade gjort något', () => {
  const har = (rad: Bolagsrad): Bolagsrad => ({ ...rad, lage: 'har' });
  assert.deepEqual([forvalda([PROV, SCOUT]), forvalda([har(SCOUT), PROV]), forvalda([{ ...SCOUT, lage: 'avstangt' }])], [['scout'], [], []]);

  const klar: Forkontrollsvar = { ...KOLLEN, andrad: false, bolag: [har(SCOUT), PROV] };
  assert.equal(hindret({ ...KOLLEN, brister: ['Scenen är tom.'] }, ['scout']), 'brister');
  assert.equal(hindret(KOLLEN, []), 'valj');
  assert.equal(hindret(klar, []), 'oforandrat');
  // Ett bolag till, en ändrad scen, ett nytt namn och ett spel som släpar efter ger alla trycket något att göra.
  const nagot: [Forkontrollsvar, string[]][] = [[klar, ['prov']], [{ ...klar, andrad: true }, []], [{ ...klar, nyttNamn: true }, []], [{ ...klar, spel: [spel('Scout', 'A')] }, []]];
  for (const [svar, valda] of nagot) assert.equal(hindret(svar, valda), null);

  assert.deepEqual(perBolag([spel('Scout', 'A'), spel('Provbolaget', 'B', true), spel('Scout', 'C')]), [
    { bolag: 'Scout', spel: ['A', 'C'], nyttBord: [] }, { bolag: 'Provbolaget', spel: ['B'], nyttBord: ['B'] },
  ]);
});
