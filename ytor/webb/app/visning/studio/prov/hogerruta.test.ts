import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { hittaForbjudnaOrd } from '@scout/visning-utseende/ordlista';
import { type Direktiv, foljder, kanAngra, kanValja, type Karthandelse, type Kartlage, type Klipp, type Klipplage, type Kort, knappar, passar, raknaOm, stegaKarta, valt } from '../hogerruta.ts';
import { summera } from '../karta.ts';
import { exempelkort, kartstart, nyDealerkarta } from '../pahittat.ts';

const DIREKTIV: Direktiv = { text: 'Le.', stamning: null, ofta: 'ibland', lugn: false, styras: false, slutord: '' };
const klipp = (id: string, andring: Partial<Klipp> = {}): Klipp => ({ id, namn: id, rad: null, lage: 'godkant', val: 'variant', vag: 'ladda-upp', andel: 1, sekunder: 2, spel: [], fore: null, ...andring });
const kort = (id: string, klippen: readonly Klipp[], andring: Partial<Kort> = {}): Kort =>
  raknaOm({ id, stadium: 'VILA', namn: id, fran: 'A1', till: 'A1', plats: null, kort: null, finns: false, varianter: 0, vagar: ['ladda-upp'], klipp: klippen, direktiv: DIREKTIV, ...andring });
const lage = (alla: readonly Kort[], visat: string | null): Kartlage => ({ kort: alla, valt: 'a', klipp: visat, ruta: 'kortet', nej: null, utkast: null, innan: null });
const steg = (fran: Kartlage, ...handelser: Karthandelse[]) => handelser.reduce(stegaKarta, fran);
const valen = (ett: Kort | undefined) => ett?.klipp.map(({ id, val }) => `${id} ${val}`);
const kortet = (nu: Kartlage, id: string) => nu.kort.find((ett) => ett.id === id);

test('varje läge har sin fyllda knapp, och den står aldrig också bredvid eller under Mer', () => {
  const vantat: Record<Klipplage, string | null> = { gors: null, stannade: 'forsok-igen', nytt: 'godkann', godkant: null, 'passar-inte': 'flytta-over', vantar: null };
  for (const [ett, fylld] of Object.entries(vantat) as [Klipplage, string | null][]) {
    const det = klipp('k', { lage: ett });
    const svar = knappar(kort('a', [det]), det);
    assert.equal(svar.fylld, fylld, ett);
    const alla = [svar.fylld, svar.bredvid, ...svar.mer].filter((knapp) => knapp !== null);
    assert.equal(new Set(alla).size, alla.length, ett);
  }
  assert.equal(knappar(kort('a', [], { vagar: ['gor-klar', 'ladda-upp'] }), null).fylld, 'gor-klar');
  assert.equal(knappar(kort('a', []), null).fylld, 'bestall');
  assert.equal(knappar(kort('a', [], { vagar: [] }), null).fylld, null, 'utan väg finns inget att beställa');
  const anvant = klipp('k', { spel: ['Salongen'] });
  assert.ok(knappar(kort('a', [anvant]), anvant).mer.includes('dra-tillbaka'));
  assert.ok(!knappar(kort('a', [anvant]), anvant).mer.includes('radera'));
});

test('exemplet når alla sex lägen och alla tre slagen av hål, från början eller efter en beställning', () => {
  const finns = new Set(exempelkort.flatMap((ett) => ett.klipp.map((det) => det.lage)));
  const hal = exempelkort.filter((ett) => ett.klipp.length === 0);
  assert.deepEqual(new Set(hal.map((ett) => knappar(ett, null).fylld)), new Set(['gor-klar', 'bestall', null]));
  for (const ett of hal) {
    const [vag] = ett.vagar;
    if (!vag) continue;
    const nu = steg(kartstart, { gor: 'valj-kort', kort: ett.id }, { gor: 'bestall', vag });
    assert.equal(valt(nu).klipp?.lage, 'gors', ett.namn);
    finns.add('gors');
  }
  assert.deepEqual([...finns].toSorted(), ['godkant', 'gors', 'nytt', 'passar-inte', 'stannade', 'vantar']);
  const id = exempelkort.flatMap((ett) => ett.klipp.map((det) => det.id));
  assert.equal(new Set(id).size, id.length, 'två klipp har samma id');
  // Kartan öppnas på ett kort där valet går att byta och ett klipp går att radera.
  assert.ok(valt(kartstart).kort.varianter > 0);
});

test('ett nytt förval gör det förra till variant, och kortet står aldrig utan förval när en variant finns', () => {
  const start = lage([kort('a', [klipp('ett', { val: 'forval' }), klipp('tva'), klipp('tre', { val: 'bort' })])], 'tva');
  assert.deepEqual(valen(steg(start, { gor: 'val', val: 'forval' }).kort[0]), ['ett variant', 'tva forval', 'tre bort']);
  const avstatt = steg(start, { gor: 'valj-klipp', klipp: 'ett' }, { gor: 'val', val: 'variant' });
  assert.deepEqual(valen(avstatt.kort[0]), ['ett variant', 'tva forval', 'tre bort']);
  // Ett ensamt förval kan inte bli variant. Väljs det bort är rutan tom.
  const ensam = lage([kort('a', [klipp('ett')])], 'ett');
  assert.equal(steg(ensam, { gor: 'val', val: 'variant' }), ensam);
  assert.equal(steg(ensam, { gor: 'val', val: 'bort' }).kort[0]?.finns, false);
});

test('ett bortvalt klipp går att välja tillbaka när det är ensamt kvar', () => {
  const start = lage([kort('a', [klipp('ett', { val: 'forval' }), klipp('tva', { val: 'bort' })])], 'ett');
  const nu = steg(start, { gor: 'radera' }, { gor: 'valj-klipp', klipp: 'tva' });
  assert.equal(nu.kort[0]?.finns, false);
  assert.equal(kanValja(valt(nu).kort, valt(nu).klipp), true);
  const tillbaka = steg(nu, { gor: 'val', val: 'forval' });
  assert.deepEqual([tillbaka.kort[0]?.finns, valen(tillbaka.kort[0])], [true, ['tva forval']]);
  // Ett ensamt klipp som spelas har inget att välja, och ett som inte är godkänt väljs aldrig.
  assert.equal(kanValja(valt(tillbaka).kort, valt(tillbaka).klipp), false);
  const nytt = klipp('ett', { lage: 'nytt' });
  assert.equal(kanValja(kort('a', [nytt, klipp('tva')]), nytt), false);
});

test('raderas förvalet tar den första godkända varianten över, annars blir rutan ett hål, och följderna sägs före', () => {
  const alla = kort('a', [klipp('ett', { val: 'forval' }), klipp('nytt', { lage: 'nytt' }), klipp('bort', { val: 'bort' }), klipp('tva'), klipp('tre')]);
  const [ett] = alla.klipp;
  assert.ok(ett);
  assert.deepEqual(foljder(alla, ett), { spel: [], nyttForval: 'tva', blirHal: false });
  const efter = steg(lage([alla], 'ett'), { gor: 'radera' });
  assert.deepEqual(valen(efter.kort[0]), ['nytt variant', 'bort bort', 'tva forval', 'tre variant']);
  assert.equal(efter.klipp, 'tva');

  const ensam = kort('a', [ett]);
  assert.deepEqual(foljder(ensam, ett), { spel: [], nyttForval: null, blirHal: true });
  const tomt = steg(lage([ensam], 'ett'), { gor: 'radera' });
  assert.deepEqual([tomt.kort[0]?.finns, tomt.kort[0]?.klipp, tomt.klipp], [false, [], null]);
});

test('ett klipp som ett spel använder dras tillbaka och ligger kvar, men spelas inte längre', () => {
  const start = lage([kort('a', [klipp('ett', { val: 'forval', spel: ['Salongen'] }), klipp('tva')])], 'ett');
  const nu = steg(start, { gor: 'radera' });
  assert.deepEqual(nu.kort[0]?.klipp.map(({ id, lage: ett, val }) => [id, ett, val]), [['ett', 'vantar', 'bort'], ['tva', 'godkant', 'forval']]);
  assert.deepEqual([nu.kort[0]?.finns, nu.kort[0]?.varianter, nu.klipp], [true, 0, 'ett']);
});

test('ett klipp flyttas bara till en ruta där det passar, och annars sägs rätt skäl', () => {
  const fran = kort('a', [klipp('ett', { val: 'forval' }), klipp('tva')]);
  const till = kort('b', [klipp('fyra', { val: 'forval' })]);
  const fel = { borjar: kort('c', [], { fran: 'S1' }), slutar: kort('d', [], { till: 'A2.3' }), slag: kort('e', [], { plats: 3 }) };
  const start = steg(lage([fran, till, ...Object.values(fel)], 'ett'), { gor: 'oppna', ruta: 'flytta' });
  for (const [nej, ruta] of Object.entries(fel)) {
    assert.equal(passar(fran, ruta), nej);
    const nu = steg(start, { gor: 'flytta', till: ruta.id });
    assert.equal(nu.nej, nej);
    assert.deepEqual([nu.kort, nu.valt, nu.ruta], [start.kort, 'a', 'flytta']);
  }
  const nu = steg(start, { gor: 'flytta', till: 'b' });
  // Den nya rutan behåller sitt förval, och den gamla får ett nytt.
  assert.deepEqual([valen(kortet(nu, 'a')), valen(kortet(nu, 'b'))], [['tva forval'], ['fyra forval', 'ett variant']]);
  assert.deepEqual([nu.valt, nu.klipp, nu.ruta, nu.nej], ['b', 'ett', 'kortet', null]);
});

test('Ångra ger tillbaka valet, direktivet och flytten, men aldrig ett raderat klipp', () => {
  const start = lage([kort('a', [klipp('ett', { val: 'forval' }), klipp('tva'), klipp('gors', { lage: 'gors', andel: 0 })]), kort('b', [])], 'tva');
  const nytt: Direktiv = { ...DIREKTIV, text: 'Nicka.', slutord: ' Åt Vänster! ' };
  assert.equal(steg(start, { gor: 'direktiv', direktiv: nytt }).kort[0]?.direktiv.slutord, 'at-vanster');
  for (const handelse of [{ gor: 'val', val: 'forval' }, { gor: 'val', val: 'bort' }, { gor: 'direktiv', direktiv: nytt }, { gor: 'flytta', till: 'b' }] satisfies Karthandelse[]) {
    const andrat = steg(start, handelse);
    assert.notDeepEqual(andrat.kort, start.kort, handelse.gor);
    const angrat = steg(andrat, { gor: 'angra' });
    assert.deepEqual([angrat.kort, angrat.valt, angrat.klipp, angrat.innan], [start.kort, 'a', 'tva', null], handelse.gor);
  }
  // Ångra finns bara på kortet där ändringen gjordes, och är kvar när man kommer tillbaka dit.
  const borta = steg(start, { gor: 'val', val: 'forval' }, { gor: 'valj-kort', kort: 'b' });
  assert.deepEqual([kanAngra(borta), steg(borta, { gor: 'angra' }) === borta, kanAngra(steg(borta, { gor: 'valj-kort', kort: 'a' }))], [false, true, true]);
  // Ett klipp som görs under tiden börjar inte om.
  const underTiden = steg(start, { gor: 'val', val: 'forval' }, { gor: 'tick' }, { gor: 'angra' });
  assert.ok((underTiden.kort[0]?.klipp[2]?.andel ?? 0) > 0);
  assert.deepEqual(valen(underTiden.kort[0]), valen(start.kort[0]));

  const raderat = steg(start, { gor: 'val', val: 'forval' }, { gor: 'radera' });
  assert.equal(steg(raderat, { gor: 'angra' }), raderat);
});

test('ett direktiv som inte är sparat sparas när man trycker på en annan ruta, och går att ångra', () => {
  const start = steg(lage([kort('a', [klipp('ett')]), kort('b', [klipp('tva')])], 'ett'), { gor: 'oppna', ruta: 'direktiv' });
  const skrivet = steg(start, { gor: 'utkast', direktiv: { ...DIREKTIV, text: 'Nicka. ' } });
  assert.equal(skrivet.kort, start.kort, 'inget ändras medan man skriver');
  for (const handelse of [{ gor: 'valj-kort', kort: 'b' }, { gor: 'valj-klipp', klipp: 'tva' }] satisfies Karthandelse[]) {
    const nu = steg(skrivet, handelse);
    assert.deepEqual([nu.valt, nu.klipp, nu.utkast, nu.kort[0]?.direktiv.text], ['b', 'tva', null, 'Nicka.'], handelse.gor);
    const angrat = steg(nu, { gor: 'valj-kort', kort: 'a' }, { gor: 'angra' });
    assert.equal(angrat.kort[0]?.direktiv.text, DIREKTIV.text, handelse.gor);
  }
  // Avbryt kastar det man skrev, och ett oändrat direktiv ger inget att ångra.
  assert.equal(steg(skrivet, { gor: 'oppna', ruta: 'kortet' }, { gor: 'valj-kort', kort: 'b' }).kort[0]?.direktiv.text, DIREKTIV.text);
  const oandrat = steg(skrivet, { gor: 'utkast', direktiv: { ...DIREKTIV } });
  assert.deepEqual([oandrat.utkast, steg(oandrat, { gor: 'valj-kort', kort: 'b' }).innan], [null, null]);
});

test('en beställning blir ett nytt klipp som ska granskas, aldrig ett godkänt', () => {
  let nu = steg(lage([kort('a', [])], null), { gor: 'bestall', vag: 'ladda-upp' });
  const sedda = new Set<Klipplage | undefined>();
  let antal = 0;
  for (; valt(nu).klipp?.lage === 'gors' && antal < 100; antal += 1) {
    nu = steg(nu, { gor: 'tick' });
    sedda.add(valt(nu).klipp?.lage);
  }
  assert.deepEqual([...sedda], ['gors', 'nytt']);
  assert.equal(antal, 20, 'tjugo tick à 200 ms är fyra sekunder');
  assert.equal(nu.kort[0]?.finns, false, 'ett klipp som inte är granskat fyller inte rutan');
  nu = steg(nu, { gor: 'godkann' });
  assert.deepEqual([nu.kort[0]?.finns, valt(nu).klipp?.val], [true, 'forval']);

  // En variant tar inte över förvalet. Den får nästa lediga namn, och det som ska skilja blir en rad under det.
  nu = steg(nu, { gor: 'bestall', vag: 'ladda-upp', skilja: 'Ler mer' }, ...Array.from({ length: 20 }, () => ({ gor: 'tick' }) as const), { gor: 'godkann' });
  assert.deepEqual([valt(nu).klipp?.namn, valt(nu).klipp?.rad, valt(nu).klipp?.val, nu.kort[0]?.varianter], ['Klipp 2', 'Ler mer', 'variant', 1]);
  assert.equal(valt(steg(nu, { gor: 'bestall', vag: 'ladda-upp', skilja: DIREKTIV.text })).klipp?.rad, null, 'ett oändrat direktiv skiljer inget');
  assert.equal(steg(nu, { gor: 'bestall', vag: 'rakna-fram' }), nu, 'en väg som inte ger något går inte att beställa');
});

test('Avbryt ger hålet tillbaka, och ett stannat klipp går att försöka igen', () => {
  const start = lage([kort('a', [])], null);
  const avbrutet = steg(start, { gor: 'bestall', vag: 'ladda-upp' }, { gor: 'tick' }, { gor: 'avbryt' });
  assert.deepEqual([avbrutet.kort, avbrutet.klipp], [start.kort, null]);
  const stannat = lage([kort('a', [klipp('ett', { lage: 'stannade', andel: 0.4 })])], 'ett');
  const igen = valt(steg(stannat, { gor: 'forsok-igen' })).klipp;
  assert.deepEqual([igen?.lage, igen?.andel], ['gors', 0]);
  assert.deepEqual(steg(stannat, { gor: 'ta-bort' }).kort[0]?.klipp, []);

  // Avbryts Gör om eller Försök igen finns klippet kvar, precis som det var.
  const nytt = lage([kort('a', [klipp('ett', { lage: 'nytt', rad: 'Ler mer' })])], 'ett');
  for (const [fran, gor] of [[nytt, 'gor-om'], [stannat, 'forsok-igen']] as const) {
    assert.deepEqual(steg(fran, { gor }, { gor: 'tick' }, { gor: 'avbryt' }).kort, fran.kort, gor);
  }
});

test('Flytta över valen ger ett klipp att granska, valet följer med när det godkänns, och summan på kartan följer varje ändring', () => {
  const start = lage([kort('a', [klipp('tva', { val: 'forval' }), klipp('ett', { lage: 'passar-inte', val: 'forval' })]), kort('b', [])], 'ett');
  const flyttat = steg(start, { gor: 'flytta-over' });
  assert.deepEqual([valt(flyttat).klipp?.lage, knappar(valt(flyttat).kort, valt(flyttat).klipp).fylld], ['nytt', 'godkann']);
  assert.deepEqual(valen(steg(flyttat, { gor: 'godkann' }).kort[0]), ['tva variant', 'ett forval']);

  const finns = (nu: Kartlage) => summera(nu.kort).reduce((summa, rad) => summa + rad.finns, 0);
  const vilande = exempelkort.find((ett) => ett.klipp.some((det) => det.lage === 'passar-inte'));
  const nytt = exempelkort.find((ett) => !ett.finns && ett.klipp.some((det) => det.lage === 'nytt'));
  assert.ok(vilande && nytt);
  const flyttad = steg(kartstart, { gor: 'valj-kort', kort: vilande.id }, { gor: 'flytta-over' });
  assert.equal(finns(flyttad), finns(kartstart), 'ett klipp som ingen har tittat på fyller inte rutan');
  const fler = steg(flyttad, { gor: 'godkann' }, { gor: 'valj-kort', kort: nytt.id }, { gor: 'godkann' });
  assert.equal(finns(fler), finns(kartstart) + 2);
  assert.equal(finns(steg(fler, { gor: 'radera' })), finns(kartstart) + 1);
});

test('en ny dealers karta har samma rutor, men inget spel använder den', () => {
  assert.deepEqual(nyDealerkarta.kort.map(({ id }) => id), exempelkort.map(({ id }) => id));
  const klippen = nyDealerkarta.kort.flatMap((ett) => ett.klipp);
  assert.ok(klippen.length > 0 && klippen.every(({ spel, lage: ett }) => spel.length === 0 && (ett === 'godkant' || ett === 'nytt')));
});

/** Koden utan fältet stadium och typen Stadium. Texter och kommentarer läses hela, så där fälls ordet som alla andra. */
const utanFaltet = (kod: string): string =>
  kod.replace(/\/\/.*|\/\*[^]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\b[Ss]tadium\b/g, (del) => (/^stadium$/i.test(del) ? '' : del));

test('de påhittade uppgifterna har inga tekniska ord', () => {
  const orden = (kod: string) => hittaForbjudnaOrd(utanFaltet(kod));
  const kod = readFileSync(join(import.meta.dirname, '../pahittat.ts'), 'utf8');
  assert.deepEqual(orden(kod), []);
  // Fältet och typen går bra, men aldrig ordet i en text som visas, i ett annat namn eller i en kommentar.
  assert.deepEqual(orden("type A = { stadium: Stadium }; const a = ({ stadium, namn }: A) => ({ stadium, namn });"), []);
  for (const text of ["'Välj stadium: vila'", '"Stadium, och sedan kort"', '`Ett stadium för ${namn}`', 'stadiumnamn', '// Ett stadium, och ett till']) {
    assert.equal(orden(`${kod}\nconst text = ${text}`).length, 1, text);
  }
});
