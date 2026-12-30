// Webbläsarproven av scenen Bordet, med provbordet: node verktyg/prov.ts prov/klick
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Punkt } from '@scout/innehall-bord/format';
import { tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import type { Page } from 'playwright-core';
import type { Bordssida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { oppnaSida } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Bordssida> } };
type Farg = readonly [number, number, number];

const server = await startaProvsida();
after(() => server.stang());

/** Ett eget fönster som stängs efter provet. */
async function oppna(t: TestContext): Promise<{ sida: Page; fel: readonly string[] }> {
  const { sida, fel, stang } = await oppnaSida('about:blank');
  t.after(stang);
  return { sida, fel };
}

/** Går till Bordet med valen i adressen och väntar tills bordet syns. */
async function visa(sida: Page, val: Record<string, string>): Promise<void> {
  await sida.goto(`${server.adress}/?${new URLSearchParams({ scen: 'bordet', ...val })}`);
  await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
  assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));
}

/**
 * Färgen på ytan där punkterna på bordet syns. Lägena räknas ur måtten: scenen säger var ring 1 och 7 syns, och de två
 * ger hur kamerans bild ligger på ytan.
 */
async function fargerna(sida: Page, punkter: readonly Punkt[]): Promise<Farg[]> {
  const [ett, sju, ...bilden] = [MATT.ringar.mitt[0]!, MATT.ringar.mitt[6]!, ...punkter].map((punkt) => tillBild(punkt, MATT.kamera)!);
  return sida.evaluate(
    async ({ ett, sju, bilden }) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      const { document } = globalThis as unknown as { document: { getElementById(id: string): { clientWidth: number; clientHeight: number } } };
      const { clientWidth, clientHeight } = document.getElementById('yta');
      let platser: Parameters<Parameters<Bordssida['vidPlatser']>[0]>[0] = [];
      scen.vidPlatser((nu) => void (platser = nu))();
      const forsta = platser.find(({ plats }) => plats === 1)!;
      const sista = platser.find(({ plats }) => plats === 7)!;
      const skala = (forsta.x - sista.x) / (ett!.x - sju!.x);
      return bilden.map(({ x, y }) =>
        scen.farg((forsta.x + (x - ett!.x) * skala) / clientWidth, (forsta.y + (y - ett!.y) * skala) / clientHeight),
      );
    },
    { ett, sju, bilden },
  );
}

const skillnad = (a: Farg, b: Farg): number => Math.max(...a.map((varde, i) => Math.abs(varde - b[i]!)));
const somTal = (farg: string): Farg => [1, 3, 5].map((fran) => Number.parseInt(farg.slice(fran, fran + 2), 16)) as unknown as Farg;
const horn = (sida: Page, x: number, y: number): Promise<Farg> =>
  sida.evaluate(async ([fran, ned]) => (await (globalThis as unknown as Sidan).provsida.klar).farg(fran!, ned!), [x, y]);

/** Tom filt mitt emellan dealerns kant och ringarna. */
const TOM_FILT: Punkt = [0, 0, (MATT.filt.bakkant + MATT.forsakring.platser[3]![2]) / 2];
/** Golvet rakt bakom bordet, mitt i bilden. */
const GOLVET: Punkt = [0, -MATT.golv.underFilten, -5];

test('varje filt i adressen ger filten sin egen färg', async (t) => {
  const { sida, fel } = await oppna(t);
  const farger = new Map<string, Farg>();
  for (const { id, filt } of BORDEN) {
    await visa(sida, { filt: id });
    const [farg] = await fargerna(sida, [TOM_FILT]);
    farger.set(id, farg!);
    // Ljuset gör filten lite ljusare, men den ska gå att känna igen. Med för mycket ljus blir Vinröd rosa.
    assert.ok(skillnad(farg!, somTal(filt)) <= 35, `${id}: filten är ${somTal(filt)} men syns som ${farg}`);
  }
  const lista = [...farger];
  for (const [i, [ena, a]] of lista.entries()) {
    for (const [andra, b] of lista.slice(i + 1)) assert.ok(skillnad(a, b) > 20, `${ena} är ${a} och ${andra} är ${b}`);
  }
  assert.deepEqual(fel, []);
});

test('alla ringar syns hela också på en smal yta', async (t) => {
  const { sida } = await oppna(t);
  await sida.setViewportSize({ width: 320, height: 640 });
  await visa(sida, { filt: BORDEN[0]!.id });
  // Tolv punkter mitt på linjen i varje ring. Radien står i RING i visning/scen3d/tryck.ts.
  const runt = MATT.ringar.mitt.map(([x, y, z]) =>
    Array.from({ length: 12 }, (_, i): Punkt => [x + 0.0313 * Math.cos((i * Math.PI) / 6), y, z + 0.0313 * Math.sin((i * Math.PI) / 6)]));
  const [filten, ...farger] = await fargerna(sida, [TOM_FILT, ...runt.flat()]);
  const syns = runt.map((_, plats) => farger.slice(plats * 12, plats * 12 + 12).filter((farg) => skillnad(farg, filten!) > 15).length);
  assert.ok(syns.every((antal) => antal >= 10), `Så många av tolv punkter syns i varje ring: ${syns}`);
});

test('Grön och en egen färg syns exakt som de är skrivna, och Studio har ett golv', async (t) => {
  const { sida } = await oppna(t);
  const gron = FASTA[0].visning;
  assert.ok(gron.slag === 'farg');
  for (const [val, farg] of [['gron', gron.farg], ['#c86432', '#c86432']] as const) {
    await visa(sida, { bakgrund: val });
    const [vantad, bakom] = [somTal(farg), (await fargerna(sida, [GOLVET]))[0]!];
    for (const syns of [await horn(sida, 0.01, 0.01), await horn(sida, 0.99, 0.01), bakom]) {
      assert.ok(skillnad(syns, vantad) <= 2, `${val} ska vara ${vantad} men syns som ${syns}`);
    }
  }
  await visa(sida, { bakgrund: 'studio' });
  const fonden = await horn(sida, 0.01, 0.01);
  const [golvet] = await fargerna(sida, [GOLVET]);
  assert.ok(Math.max(...fonden) < 80, `Fonden ska vara mörk men är ${fonden}`);
  assert.ok(skillnad(golvet!, fonden) > 8, `Golvet är ${golvet} och fonden ${fonden}`);
});

test('byte av bord och bakgrund och tillbaka ger samma bild och samma minne', async (t) => {
  const { sida, fel } = await oppna(t);
  // Studion har mest i grafikminnet. Från Grön hade första bytet lagt till golvet, och det är ingen läcka.
  await visa(sida, { bakgrund: 'studio' });
  const lagen = [...FASTA.map(({ visning }) => visning), { slag: 'farg', farg: '#c86432' } as const];
  const { fore, mellan, efter } = await sida.evaluate(
    async ({ borden, bakgrunder }) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      const { document } = globalThis as unknown as { document: { getElementById(id: string): { toDataURL(): string } } };
      const laget = () => {
        scen.stall(0);
        // Läses direkt efter ritningen, innan webbläsaren tömmer ytan.
        return { bild: document.getElementById('yta').toDataURL(), minne: scen.minne() };
      };
      const start = laget();
      const bilder: string[] = [];
      for (const bord of borden) {
        for (const bakgrund of bakgrunder) {
          scen.bytBord(bord);
          scen.bytBakgrund(bakgrund);
          bilder.push(laget().bild);
        }
      }
      scen.bytBord(borden[0]!);
      scen.bytBakgrund({ slag: 'studio' });
      return { fore: start, mellan: bilder, efter: laget() };
    },
    { borden: BORDEN, bakgrunder: lagen },
  );
  assert.equal(new Set(mellan).size, BORDEN.length * lagen.length, 'Två val ger samma bild.');
  assert.ok(mellan.includes(fore.bild));
  assert.ok(efter.bild === fore.bild, 'Bilden är en annan efter bytena.');
  assert.ok(fore.minne > 0);
  assert.equal(efter.minne, fore.minne);
  assert.deepEqual(fel, []);
});

test('ytans storlek sätts när fönstret ändras, men inte när bilden ritas om', async (t) => {
  const { sida } = await oppna(t);
  await visa(sida, {});
  type Yta = { width: number; height: number; clientWidth: number; clientHeight: number };
  type Raknat = { satt: number; document: { getElementById(id: string): Yta }; HTMLCanvasElement: { prototype: object } };
  const efterRitningar = await sida.evaluate(async () => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    const sidan = globalThis as unknown as Raknat;
    sidan.satt = 0;
    for (const matt of ['width', 'height'] as const) {
      const { get, set } = Object.getOwnPropertyDescriptor(sidan.HTMLCanvasElement.prototype, matt)!;
      Object.defineProperty(sidan.document.getElementById('yta'), matt, {
        get,
        set(varde: number) {
          sidan.satt += 1;
          set!.call(this, varde);
        },
      });
    }
    for (let i = 0; i < 5; i++) scen.stall(0);
    return sidan.satt;
  });
  assert.equal(efterRitningar, 0);

  await sida.setViewportSize({ width: 1000, height: 700 });
  await sida.waitForFunction(() => (globalThis as unknown as Raknat).satt > 0);
  const { satt, yta } = await sida.evaluate(() => {
    const { satt: antal, document } = globalThis as unknown as Raknat;
    const { width, height, clientWidth, clientHeight } = document.getElementById('yta');
    return { satt: antal, yta: { width, height, clientWidth, clientHeight } };
  });
  assert.ok(satt >= 2, `Bredden och höjden sattes ${satt} gånger.`);
  assert.deepEqual([yta.width, yta.height], [yta.clientWidth, yta.clientHeight]);
});
