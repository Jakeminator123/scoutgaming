// Webbläsarproven av scenen Dealern, med provdockan och provbordet: node verktyg/prov.ts prov/klick
// Två sidor delas av fallen, eftersom starten är det som tar tid: Enkel med hela filer, och Dator med trasiga. De körs i ordning.
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Bakning, lasBakning, packaBakning, stallningVid } from '@scout/innehall-rigg/bakfil';
import { provmapp } from '../../dockmappen.ts';
import type { Dealersida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { bakadAdress } from '../../sida/mall.ts';
import { oppnaSida, type OppenSida, utanSidbytet } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Dealersida>; starta(): Promise<Dealersida> } };
type Farg = readonly [number, number, number];

const mappen = await provmapp();
const { rader, vilor } = mappen;
/** Raden med flest led: dra, ge och hem. */
const RADEN = rader.reduce((basta, { led }, i) => (led.length > rader[basta]!.led.length ? i : basta), 0);
const LEDEN = rader[RADEN]!.led;
const KORTET: KortId = LEDEN.find(({ lagger }) => lagger)!.lagger!;
const [, GIV, HEM] = (await Promise.all(LEDEN.map(async ({ nr }) => lasBakning((await mappen.bakad(nr))!)))) as [Bakning, Bakning, Bakning];

const server = await startaProvsida();
after(() => server.stang());
/** En liten yta: processorn ritar, och varje ruta ritas. */
const YTAN = { bredd: 480, hojd: 640 };

/** Det proven gör på en öppen sida. */
function pa({ sida }: OppenSida) {
  /** Färgen där punkterna på bordet syns på ytan. Scenen säger var ring 1 och 7 är, och de ger hur kamerans bild ligger på ytan. */
  const farger = (punkter: readonly Punkt[]): Promise<Farg[]> =>
    sida.evaluate(
      async ([a, b, ...bilder]) => {
        const scen = await (globalThis as unknown as Sidan).provsida.klar;
        const { document } = globalThis as unknown as { document: { getElementById(id: string): { clientWidth: number; clientHeight: number } } };
        const { clientWidth, clientHeight } = document.getElementById('yta');
        let platser: Parameters<Parameters<Dealersida['vidPlatser']>[0]>[0] = [];
        scen.vidPlatser((nu) => void (platser = nu))();
        const forsta = platser.find(({ plats }) => plats === 1)!;
        const skala = (forsta.x - platser.find(({ plats }) => plats === 7)!.x) / (a!.x - b!.x);
        return bilder.map((c) => scen.farg((forsta.x + (c!.x - a!.x) * skala) / clientWidth, (forsta.y + (c!.y - a!.y) * skala) / clientHeight));
      },
      [MATT.ringar.mitt[0]!, MATT.ringar.mitt[6]!, ...punkter].map((en) => tillBild(en, MATT.kamera)!),
    );
  return {
    sida,
    farger,
    laget: () =>
      sida.evaluate(async () => {
        const scen = await (globalThis as unknown as Sidan).provsida.klar;
        return { ruta: scen.ruta(), rutor: scen.rutor, hojd: scen.handhojd(), huvud: scen.punkt('eye.L'), hand: scen.punkt('RightHand') };
      }),
    ritning: () => sida.evaluate(async () => (await (globalThis as unknown as Sidan).provsida.klar).ritning()),
    spela: (rad = RADEN) => sida.evaluate(async (nr) => (await (globalThis as unknown as Sidan).provsida.klar).spela(nr), rad),
    stall: (ruta: number) => sida.evaluate(async (nr) => (await (globalThis as unknown as Sidan).provsida.klar).stall(nr), ruta),
    beskedet: () => sida.innerText('#besked'),
    async kortetLigger() {
      const [nv, nh, , bv] = kortHorn(kortplats(KORTET)) as [Punkt, Punkt, Punkt, Punkt];
      // Nära till vänster. Det hörnet har ingen valör, och där är framsidan bara papper.
      const [farg] = await farger([[0, 1, 2].map((axel) => nv[axel]! * 0.7 + nh[axel]! * 0.15 + bv[axel]! * 0.15) as unknown as Punkt]);
      return arPapper(farg!);
    },
  };
}
const arPapper = ([r, g, b]: Farg): boolean => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
/** Provdockans händer är limegröna: mycket rött och grönt, och lite blått. */
const arHanden = ([r, g, b]: Farg): boolean => Math.min(r, g) > 100 && Math.min(r, g) - b > 40;
/** Så många av förloppets rutor en rörelse tar. */
const langd = ({ huvud: { tider, bilderPerSekund } }: Bakning): number => ((tider.at(-1)! - tider[0]!) * 30) / bilderPerSekund;
const klart = async ({ sida }: OppenSida): Promise<void> => void (await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]'));

let enkel: OppenSida;
let dator: OppenSida;
before(async () => {
  enkel = await oppnaSida(`${server.adress}/?scen=dealern&lage=enkel`, YTAN);
  dator = await oppnaSida('about:blank', YTAN);
  // Ingen rörelse som slutar i vilan går att läsa.
  for (const nr of vilor) await dator.sida.route(`**${bakadAdress(nr)}`, (vag) => vag.fulfill({ body: 'trasig' }));
  await dator.sida.goto(`${server.adress}/?scen=dealern&lage=dator`);
  await Promise.all([enkel, dator].map(klart));
});
after(() => Promise.all([enkel, dator].map((en) => en?.stang())));

/** Dealern i vila, innan någon rörelse har spelats. */
let vilan: { hojd: number; huvud: Punkt; hand: Punkt };

test('dealern står i vila vid ett tomt bord, med handen över filten', async () => {
  const { sida, laget, beskedet, kortetLigger } = pa(enkel);
  assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));
  assert.equal(await beskedet(), '');
  const { ruta, rutor, ...resten } = await laget();
  vilan = resten;
  assert.deepEqual([ruta, rutor], [0, 1]);
  assert.ok(vilan.hojd > 0, `Handen är ${vilan.hojd} m över filten.`);
  assert.ok(vilan.huvud[1] > 0.2 && vilan.huvud[2] < 0, `Huvudet är vid ${vilan.huvud}.`);
  assert.ok(!(await kortetLigger()));
  // Gammalt och nytt har också en Spela, som är bred. Den stilen får inte nå hit.
  const bredder = await Promise.all((await sida.locator('.knappar button').all()).map(async (knapp) => Math.round((await knapp.boundingBox())!.width)));
  assert.deepEqual([bredder.length, new Set(bredder).size], [4, 1], `Knapparna är ${bredder} punkter breda.`);
});

test('en vald rörelse går klart av sig själv, kortet ligger på sin plats och dealern är åter i vila', async () => {
  const { sida, laget, beskedet, kortetLigger } = pa(enkel);
  await sida.selectOption('#rorelse', String(RADEN));
  await sida.click('#spela');
  const rutan = (text: RegExp) => sida.locator('#rutan', { hasText: text }).waitFor();
  await rutan(/^Spelar$/);
  await rutan(/^Ruta/);
  assert.equal(await beskedet(), '');
  assert.ok(await kortetLigger());
  const { ruta, rutor, huvud, hand } = await laget();
  assert.deepEqual([ruta, await sida.innerText('#rutan')], [rutor - 1, `Ruta ${rutor} av ${rutor}`]);
  // Två filer i samma ankare skiljer sig bara på avrundningen.
  const isar = Math.max(...[...huvud, ...hand].map((x, i) => Math.abs(x - [...vilan.huvud, ...vilan.hand][i]!)));
  assert.ok(isar < 0.0005, `Dealern slutar ${isar} m från vilan.`);
});

test('handen är aldrig under filten i någon ruta, och Pausa och stegen stannar på rutan', async (t) => {
  const { sida, laget, spela } = pa(enkel);
  await spela();
  const { lagst, vid } = await sida.evaluate(async () => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    let svar = { lagst: Number.POSITIVE_INFINITY, vid: 0 };
    for (let ruta = 0; ruta < scen.rutor; ruta++) {
      scen.stall(ruta);
      const hojd = scen.handhojd();
      if (hojd < svar.lagst) svar = { lagst: hojd, vid: ruta };
    }
    scen.stall(0);
    return svar;
  });
  assert.ok(lagst >= 0, `Handen är ${lagst} m från filten i ruta ${vid}.`);
  t.diagnostic(`Handen är som lägst ${(lagst * 1000).toFixed(2)} mm över filten, i ruta ${vid}.`);

  await sida.click('#fram');
  await sida.click('#fram');
  assert.equal((await laget()).ruta, 2);
  await sida.click('#bak');
  assert.equal((await laget()).ruta, 1);

  await sida.click('#spela');
  await sida.waitForFunction(async () => (await (globalThis as unknown as Sidan).provsida.klar).ruta() > 1);
  await sida.click('#pausa');
  const stilla = await laget();
  assert.ok(stilla.ruta < stilla.rutor - 1, 'Rörelsen hann ta slut före Pausa.');
  await sida.waitForTimeout(300);
  assert.deepEqual(await laget(), stilla);
});

test('Enkel ritar högst trettio bilder i sekunden', async () => {
  const { sida, stall } = pa(enkel);
  await stall(0);
  // Provet är skärmen: 120 bilder i sekunden i en tiondels sekund, hur fort datorn än ritar.
  const ritade = await sida.evaluate(async () => {
    type Svara = (nu: number) => void;
    const fonstret = globalThis as unknown as {
      requestAnimationFrame(svara: Svara): number;
      document: { getElementById(id: string): { click(): void; getContext(slag: 'webgl2'): Record<'drawElements' | 'drawArrays', (...tal: number[]) => void> } };
    };
    const { document, requestAnimationFrame: riktig } = fonstret;
    // Efter Pausa har slingan en bild kvar i kön. På en dator där processorn ritar kan den dröja längre än provet, och så länge
    // går slingan inte in i provets egen kö. Därför trycks Pausa här, och en riktig bild får gå före på varje dator.
    document.getElementById('spela').click();
    document.getElementById('pausa').click();
    await new Promise((klar) => riktig(klar));
    const gl = document.getElementById('yta').getContext('webgl2');
    const { drawElements } = gl;
    let ko: Svara[] = [];
    let anrop = 0;
    fonstret.requestAnimationFrame = (svara) => ko.push(svara);
    gl.drawElements = (...tal) => {
      anrop++;
      drawElements.apply(gl, tal);
    };
    document.getElementById('spela').click();
    let bilder = 0;
    const start = performance.now() + 1000;
    for (let i = 0; i <= 12; i++) {
      const [nu, fore] = [ko, anrop];
      ko = [];
      for (const svara of nu) svara(start + (i * 1000) / 120);
      if (anrop > fore) bilder++;
    }
    document.getElementById('pausa').click();
    fonstret.requestAnimationFrame = riktig;
    gl.drawElements = drawElements;
    return bilder;
  });
  // Felen först: har Chrome tappat 3D-bilden ritas inget, och då ska provet säga det.
  assert.deepEqual(enkel.fel, []);
  assert.equal(ritade, 4);
});

test('utan en vila som går att läsa syns bordet, sidan säger varför, och dealern kommer med rörelsen', async () => {
  const { sida, ritning, spela, beskedet, laget } = pa(dator);
  assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));
  assert.match(await beskedet(), /vila gick inte att läsa/);
  const utan = await ritning();
  await spela();
  assert.match(await beskedet(), /gick inte att läsa/);
  const med = await ritning();
  assert.ok(med.ritanrop > utan.ritanrop && med.trianglar > utan.trianglar, 'Dealern syntes innan hon hade ställts vid bordet.');
  assert.ok((await laget()).hojd > 0);
});

test('en annan fil i vilan används när den första är trasig, och en trasig fil eller ett par som inte möts lämnar bordet helt', async () => {
  const { sida, laget, stall, spela, beskedet, kortetLigger } = pa(dator);
  const [mitten, hem] = [LEDEN[1]!, LEDEN[2]!];
  assert.ok(vilor.includes(hem.nr) && vilor[0] !== hem.nr);
  const alla = `**${bakadAdress(mitten.nr)}`;
  const annan = await packaBakning({ ...GIV, huvud: { ...GIV.huvud, fran: { ...GIV.huvud.fran, version: 'en-annan' } } });
  await sida.unroute(`**${bakadAdress(hem.nr)}`);
  await sida.route(alla, (vag) => vag.fulfill({ body: Buffer.from(annan) }));
  // Sidan har redan läst filerna, så scenen startas om.
  await sida.evaluate(async () => {
    const { provsida } = globalThis as unknown as Sidan;
    (await provsida.klar).stang();
    provsida.klar = provsida.starta();
    await provsida.klar;
  });
  const vila = await laget();
  assert.deepEqual([await beskedet(), vila.rutor], ['', 1]);
  assert.ok(Math.hypot(...vila.hand.map((x, i) => x - vilan.hand[i]!)) < 0.0005, 'Dealern står inte i vilan.');

  await spela();
  assert.match(await beskedet(), /inte att spela efter varandra/);
  assert.deepEqual(await laget(), vila, 'Dealern flyttade sig.');
  assert.ok(!(await kortetLigger()), 'Kortet lades fast rörelsen nekades.');

  await sida.unroute(alla);
  await sida.route(alla, (vag) => vag.fulfill({ body: 'trasig' }));
  await spela();
  assert.match(await beskedet(), /gick inte att läsa/);
  await stall((await laget()).rutor - 1);
  assert.ok(await kortetLigger(), 'Kortet lades inte.');
  assert.ok((await laget()).hojd > 0);
  await sida.unroute(alla);
});

test('kortet syns i handen på vägen, skuggan följer med, och Dator har skugga men inte Enkel', async () => {
  const { spela, laget, stall, farger, ritning, beskedet } = pa(dator);
  await spela();
  assert.equal(await beskedet(), '');
  await stall(0);
  const { tider, landning } = GIV.huvud;
  const tid = (tider[0]! + landning!) / 2;
  await stall((await laget()).rutor - 1 - langd(HEM) - langd(GIV) + tid - tider[0]!);

  const { c, l, n } = stallningVid(GIV, tid).kort!;
  assert.ok(c[1]! > 0.01, 'Kortet är inte i luften, så provet visar inget.');
  const tvars = [l[1]! * n[2]! - l[2]! * n[1]!, l[2]! * n[0]! - l[0]! * n[2]!, l[0]! * n[1]! - l[1]! * n[0]!];
  const rutnat = [-0.4, -0.2, 0, 0.2, 0.4].flatMap((a) => [-0.4, -0.2, 0, 0.2, 0.4].map((b) => [a, b] as const));
  const paKortet = rutnat.map(([a, b]) => c.map((x, i) => x + a * MATT.kort.bredd * tvars[i]! + b * MATT.kort.hojd * l[i]!) as unknown as Punkt);
  const papper = (await farger(paKortet)).filter(arPapper).length;
  assert.ok(papper >= 5, `Papper syns i ${papper} av ${paKortet.length} punkter på kortet.`);

  // Filten runt handen. ritning() räknar om skuggan, så är den redan rätt ändras inget.
  const filten = rutnat.map(([a, b]): Punkt => [c[0]! + a * 0.8, 0, c[2]! + b * 0.6]);
  const fore = await farger(filten);
  const iDator = await ritning();
  const efter = await farger(filten);
  assert.deepEqual(fore, efter, 'Skuggan ligger kvar från en tidigare ruta.');
  const iEnkel = await pa(enkel).ritning();
  assert.ok(iEnkel.ritanrop < iDator.ritanrop, `Enkel har ${iEnkel.ritanrop} ritanrop, och Dator ${iDator.ritanrop}.`);
  assert.deepEqual(dator.fel, []);
});

test('en färdig pose syns, och där punkt säger att handen är syns handens färg', async () => {
  const { sida, stall } = pa(enkel);
  await stall(0);
  const { huvud: { tider, landning } } = GIV;
  // Mitt på vägen, med vänster hand i luften.
  const { leder, former } = stallningVid(GIV, (tider[0]! + landning!) / 2);
  const svar = await sida.evaluate(async (stallning) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    type Gl = Record<'drawingBufferWidth' | 'drawingBufferHeight' | 'RGBA' | 'UNSIGNED_BYTE', number> & { readPixels(...allt: unknown[]): void };
    type Yta = { clientWidth: number; clientHeight: number; getContext(slag: 'webgl2'): Gl };
    const yta = (globalThis as unknown as { document: { getElementById(id: string): Yta } }).document.getElementById('yta');
    const { clientWidth, clientHeight } = yta;
    const gl = yta.getContext('webgl2');
    const forut = scen.skarmpunkt('hand', 'L')!;
    scen.stall(0);
    scen.visaPose({ stallning });
    const nu = scen.skarmpunkt('hand', 'L')!;
    /** Ett par cm ut på handryggen. I själva leden möts handen och ärmen. */
    const [x, y] = [nu.x / clientWidth, (nu.y + 0.02 / nu.meter) / clientHeight];
    // Läses direkt ur ytan, eftersom scen.farg ritar om först. Då syns det om visaPose själv ritade.
    const punkten = new Uint8Array(4);
    gl.readPixels(Math.floor(x * gl.drawingBufferWidth), Math.floor((1 - y) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punkten);
    const iPosen = [punkten[0]!, punkten[1]!, punkten[2]!] as const;
    scen.stall(0);
    return { iPosen, utan: scen.farg(x, y), flytt: Math.hypot(nu.x - forut.x, nu.y - forut.y) };
  }, { leder, kort: null, former });
  assert.ok(svar.flytt > 10, `Handen flyttades bara ${svar.flytt} punkter, så provet visar inget.`);
  assert.ok(arHanden(svar.iPosen), `Där handen ska vara är färgen ${svar.iPosen}.`);
  assert.ok(!arHanden(svar.utan), `Utan posen är färgen ${svar.utan}, så provet visar inget.`);
});

// De tre sista proven håller inne hämtningar på sidan Enkel. En avbruten hämtning syns bland felen, så de går sist.

/** Given i mitten av RADEN. Sidan får den aldrig hel här, så den hämtas om varje gång. */
const GIVEN = `**${bakadAdress(LEDEN[1]!.nr)}`;

/** Sidans tidsgränser går ut när provet säger det, så att inget prov väntar på en riktig klocka. */
const styrTiden = (): Promise<void> =>
  enkel.sida.evaluate(() => {
    const vantar: AbortController[] = [];
    AbortSignal.timeout = () => {
      const en = new AbortController();
      vantar.push(en);
      return en.signal;
    };
    Object.assign(globalThis, { tidenArUte: () => vantar.splice(0).map((en) => en.abort()).length });
  });
const tidenArUte = async (): Promise<void> => {
  const antal = await enkel.sida.evaluate(() => (globalThis as unknown as { tidenArUte(): number }).tidenArUte());
  assert.ok(antal > 0, 'Hämtningen har ingen tidsgräns.');
};

test('hänger filerna när sidan laddar används en annan vila, och sidan blir klar', async () => {
  const { sida, laget, beskedet } = pa(enkel);
  const vilans = `**${bakadAdress(vilor[0]!)}`;
  await styrTiden();
  for (const adress of [vilans, GIVEN]) await sida.route(adress, () => {});
  let fraga = sida.waitForRequest(vilans);
  await sida.evaluate(async () => {
    const { provsida } = globalThis as unknown as Sidan;
    (await provsida.klar).stang();
    provsida.klar = provsida.starta();
  });
  await fraga;
  // Den första radens filer hämtas i förväg, när dealern står på plats.
  fraga = sida.waitForRequest(GIVEN);
  await tidenArUte();
  await fraga;
  await tidenArUte();
  const { rutor, hand } = await laget();
  assert.deepEqual([await beskedet(), rutor], ['', 1]);
  assert.ok(Math.hypot(...hand.map((x, i) => x - vilan.hand[i]!)) < 0.0005, 'Dealern står inte i vilan.');
  for (const adress of [vilans, GIVEN]) await sida.unroute(adress);
});

test('det senaste trycket gäller, fast rörelsen som valdes före det hämtas klart efteråt', async () => {
  const { sida, laget, stall, spela } = pa(enkel);
  const rutan = sida.locator('#rutan');
  const visar = async () => [(await laget()).rutor, await rutan.innerText()];
  const HEMMET = rader.findIndex(({ led }) => led.length === 1 && led[0]!.nr === LEDEN[2]!.nr);
  /** Hämtningarna av given svarar en och en, när provet säger det. */
  const svar = Array.from({ length: 5 }, () => Promise.withResolvers<void>());
  let nr = 0;
  await sida.route(GIVEN, async (vag) => {
    await svar[nr++]!.promise;
    await vag.fulfill({ body: 'trasig' });
  });
  /** Väljer RADEN, trycker medan den hämtas och låter sedan hämtningen svara. */
  const tryckUnder = async (hamtning: number, knapp: string): Promise<void> => {
    const fraga = sida.waitForRequest(GIVEN);
    const forra = spela();
    await fraga;
    await sida.click(knapp);
    svar[hamtning]!.resolve();
    await forra;
  };

  // Innan någon rörelse har spelats.
  await tryckUnder(0, '#pausa');
  assert.deepEqual(await visar(), [1, 'Ruta 1 av 1']);

  // Ett steg i en annan rad, som står stilla.
  await sida.selectOption('#rorelse', String(HEMMET));
  await spela(HEMMET);
  await stall(5);
  const [hemmets] = await visar();
  await tryckUnder(1, '#fram');
  assert.deepEqual(await visar(), [hemmets, `Ruta 7 av ${hemmets}`]);

  // Den raden får gå vidare.
  await tryckUnder(2, '#spela');
  await rutan.filter({ hasText: /^Ruta/ }).waitFor();
  assert.deepEqual(await visar(), [hemmets, `Ruta ${hemmets} av ${hemmets}`]);

  // Ett steg i en ny rad och sedan Spela, där stegets hämtning svarar sist.
  await sida.selectOption('#rorelse', String(RADEN));
  for (const knapp of ['#fram', '#spela']) {
    const fraga = sida.waitForRequest(GIVEN);
    await sida.click(knapp);
    await fraga;
  }
  svar[4]!.resolve();
  await rutan.filter({ hasText: /^Spelar$/ }).waitFor();
  svar[3]!.resolve();
  await rutan.filter({ hasText: /^Ruta/ }).waitFor();
  const [radens, texten] = await visar();
  assert.equal(texten, `Ruta ${radens} av ${radens}`);
  await sida.unroute(GIVEN);
});

test('hänger en av radens filer ger sidan upp, säger det och lägger kortet ändå', async () => {
  const { sida, laget, stall, spela, beskedet, kortetLigger } = pa(enkel);
  await sida.route(GIVEN, () => {});
  const fraga = sida.waitForRequest(GIVEN);
  const spelar = spela();
  await fraga;
  assert.equal(await sida.innerText('#rutan'), 'Gör sig redo');
  await tidenArUte();
  await spelar;
  assert.match(await beskedet(), /gick inte att läsa/);
  await stall(0);
  assert.ok(!(await kortetLigger()));
  await stall((await laget()).rutor - 1);
  assert.ok(await kortetLigger(), 'Kortet lades inte.');
  await sida.unroute(GIVEN);
  assert.deepEqual(utanSidbytet(enkel.fel), []);
});
