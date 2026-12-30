// Webbläsarproven av scenen Korten, med provbordet: node verktyg/prov.ts prov/klick
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { HANDER, kortplats } from '@scout/innehall-bord/platser';
import type { Bordskort } from '@scout/visning-scen3d';
import type { Page } from 'playwright-core';
import type { Kortsida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { oppnaSida } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Kortsida> } };
type Farg = readonly [number, number, number];
/** En punkt på ytan, 0 till 1 från övre vänstra hörnet. */
type Ytpunkt = readonly [x: number, y: number];

const server = await startaProvsida();
after(() => server.stang());

/** Ett eget fönster som stängs efter provet. */
async function oppna(t: TestContext): Promise<{ sida: Page; fel: readonly string[] }> {
  const { sida, fel, stang } = await oppnaSida('about:blank');
  t.after(stang);
  return { sida, fel };
}

/** Går till Korten med valen i adressen och väntar tills de ligger på bordet. */
async function visa(sida: Page, val: Record<string, string>): Promise<void> {
  await sida.goto(`${server.adress}/?${new URLSearchParams({ scen: 'korten', ...val })}`);
  await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
  assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));
}

/** Var på ytan punkterna på bordet syns. Scenen säger var ring 1 och 7 är, och de ger hur kamerans bild ligger på ytan. */
async function paYtan(sida: Page, punkter: readonly Punkt[]): Promise<Ytpunkt[]> {
  const { ett, sju, matt } = await sida.evaluate(async () => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    const { document } = globalThis as unknown as { document: { getElementById(id: string): { clientWidth: number; clientHeight: number } } };
    const { clientWidth, clientHeight } = document.getElementById('yta');
    let platser: Parameters<Parameters<Kortsida['vidPlatser']>[0]>[0] = [];
    scen.vidPlatser((nu) => void (platser = nu))();
    return { ett: platser.find(({ plats }) => plats === 1)!, sju: platser.find(({ plats }) => plats === 7)!, matt: [clientWidth, clientHeight] as const };
  });
  const [forsta, sista] = [MATT.ringar.mitt[0]!, MATT.ringar.mitt[6]!].map((ring) => tillBild(ring, MATT.kamera)!);
  const skala = (ett.x - sju.x) / (forsta!.x - sista!.x);
  return punkter.map((punkt) => {
    const { x, y } = tillBild(punkt, MATT.kamera)!;
    return [(ett.x + (x - forsta!.x) * skala) / matt[0], (ett.y + (y - forsta!.y) * skala) / matt[1]];
  });
}

/** Ett ställe på kortet. `u` går åt höger och `v` bortåt, 0 till 1, sett på framsidan. */
function paKortet(id: KortId, u: number, v: number): Punkt {
  const [nv, nh, , bv] = kortHorn(kortplats(id)) as [Punkt, Punkt, Punkt, Punkt];
  return [0, 1, 2].map((axel) => nv[axel]! + (nh[axel]! - nv[axel]!) * u + (bv[axel]! - nv[axel]!) * v) as unknown as Punkt;
}
/** Nära till vänster. Det hörnet har ingen valör, och där är framsidan bara papper. */
const papperet = (id: KortId): Punkt => paKortet(id, 0.15, 0.15);
const mitten = (id: KortId): Punkt => paKortet(id, 0.5, 0.5);

const arPapper = ([r, g, b]: Farg): boolean => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
const arRott = ([r, g, b]: Farg): boolean => r > 120 && r - Math.max(g, b) > 50;

/** Stannar på rutan och läser färgen i punkterna. */
const iRutan = (sida: Page, ruta: number, punkter: readonly Ytpunkt[]): Promise<Farg[]> =>
  sida.evaluate(
    async ({ ruta: vald, punkter: alla }) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      scen.stall(vald < 0 ? scen.rutor + vald : vald);
      return alla.map(([x, y]) => scen.farg(x, y));
    },
    { ruta, punkter },
  );

test('korten är ljust papper på alla filtar, och dealerns andra kort har baksidan upp', async (t) => {
  const { sida, fel } = await oppna(t);
  await visa(sida, {});
  const framsidor: readonly KortId[] = ['P1H1C2', 'P4H1C2', 'P7H1C2', 'DC1'];
  const punkter = await paYtan(sida, [...framsidor.map(papperet), mitten('DC2')]);
  const farger = await sida.evaluate(
    async ({ borden, alla }) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      return borden.map((bord) => {
        scen.bytBord(bord);
        return alla.map(([x, y]) => scen.farg(x, y));
      });
    },
    { borden: BORDEN, alla: punkter },
  );
  for (const [i, { namn }] of BORDEN.entries()) {
    const baksidan = farger[i]!.pop()!;
    for (const [nr, id] of framsidor.entries()) assert.ok(arPapper(farger[i]![nr]!), `${namn}, ${id}: papperet är ${farger[i]![nr]}`);
    assert.ok(arRott(baksidan), `${namn}: baksidan är ${baksidan}`);
    t.diagnostic(`${namn}: papperet är ${farger[i]!.join(' | ')}, baksidan ${baksidan}`);
  }
  assert.deepEqual(fel, []);
});

test('Delat till fyra visar alla 28 händer på dator och telefon, och Många kort sju i handen och tolv hos dealern', async (t) => {
  const { sida } = await oppna(t);
  const [dator, telefon] = [{ width: 1280, height: 800 }, { width: 390, height: 844 }];
  const manga = [1, 2, 3, 4, 5, 6, 7].map((plats) => `P${plats}H1C7` as KortId);
  const delat = Object.keys(HANDER).map((hand) => `${hand}C2` as KortId);
  for (const [val, korten, fonstret] of [
    ['delat', delat, dator],
    ['delat', delat, telefon],
    ['manga', [...manga, 'DC12'], dator],
  ] as const) {
    await sida.setViewportSize(fonstret);
    await visa(sida, { kort: val });
    const horn = korten.flatMap((id) => kortHorn(kortplats(id)).map((punkt) => ({ id, punkt })));
    for (const [i, [x, y]] of (await paYtan(sida, horn.map(({ punkt }) => punkt))).entries()) {
      assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1, `${val}, ${fonstret.width} punkter: ${horn[i]!.id} går utanför ytan`);
    }
    const punkter = await paYtan(sida, korten.map(papperet));
    const med = await iRutan(sida, 0, punkter);
    const utan = await sida.evaluate(async (alla) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      scen.lagg({ kort: [] });
      return alla.map(([x, y]) => scen.farg(x, y));
    }, punkter);
    for (const [i, id] of korten.entries()) {
      assert.ok(arPapper(med[i]!), `${val}, ${fonstret.width} punkter: ${id} syns som ${med[i]}`);
      assert.ok(!arPapper(utan[i]!), `${val}, ${fonstret.width} punkter: filten under ${id} syns som ${utan[i]}`);
    }
  }
});

test('Vänds går från baksida till papper, och Samlas in slutar med ett tomt bord', async (t) => {
  const { sida } = await oppna(t);
  await visa(sida, { visa: 'vands' });
  const [punkt] = await paYtan(sida, [papperet('DC2')]);
  const [forst] = await iRutan(sida, 0, [punkt!]);
  const [sist] = await iRutan(sida, -1, [punkt!]);
  assert.ok(arRott(forst!) && arPapper(sist!), `Kortet går från ${forst} till ${sist}`);

  await visa(sida, { visa: 'samlas' });
  const { start, slut, tomt, igen } = await sida.evaluate(async () => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    const { document } = globalThis as unknown as { document: { getElementById(id: string): { toDataURL(): string } } };
    // Läses direkt efter ritningen, innan webbläsaren tömmer ytan.
    const bilden = (): string => document.getElementById('yta').toDataURL();
    const rutan = (ruta: number): string => {
      scen.stall(ruta);
      return bilden();
    };
    const svar = { start: rutan(0), slut: rutan(scen.rutor - 1), igen: rutan(0) };
    scen.lagg({ kort: [] });
    return { ...svar, tomt: bilden() };
  });
  assert.ok(slut === tomt, 'Något ligger kvar på bordet.');
  assert.ok(start !== tomt, 'Inga kort ligger på bordet från början.');
  assert.ok(igen === start, 'Samma ruta ger två olika bilder.');
});

/** Så många kort som kan ligga ute: elva i varje hand och tolv hos dealern. */
const FULLT: readonly Bordskort[] = [
  ...Object.keys(HANDER).flatMap((hand) => Array.from({ length: 11 }, (_, i) => `${hand}C${i + 1}` as KortId)),
  ...Array.from({ length: 12 }, (_, i) => `DC${i + 1}` as KortId),
].map((id) => ({ id, motiv: { r: 'K', s: '♥' } }));

test('nya kort 50 gånger tar inget mer minne och sätter aldrig ytans storlek', async (t) => {
  const { sida, fel } = await oppna(t);
  await visa(sida, {});
  assert.equal(FULLT.length, 320);
  const { fore, efter, satt, tider } = await sida.evaluate(async (fullt) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    const { document, HTMLCanvasElement: Yta } = globalThis as unknown as {
      document: { getElementById(id: string): object };
      HTMLCanvasElement: { prototype: object };
    };
    let antal = 0;
    for (const matt of ['width', 'height'] as const) {
      const { get, set } = Object.getOwnPropertyDescriptor(Yta.prototype, matt)!;
      Object.defineProperty(document.getElementById('yta'), matt, {
        get,
        set(varde: number) {
          antal += 1;
          set!.call(this, varde);
        },
      });
    }
    const minne = scen.minne();
    const alla: number[] = [];
    for (let i = 0; i < 50; i++) {
      const start = performance.now();
      scen.lagg({ kort: fullt.slice(0, i % 2 === 0 ? 320 : i) });
      if (i % 2 === 0) alla.push(performance.now() - start);
    }
    return { fore: minne, efter: scen.minne(), satt: antal, tider: alla.toSorted((a, b) => a - b) };
  }, FULLT);
  assert.ok(fore > 0);
  assert.equal(efter, fore);
  assert.equal(satt, 0);
  assert.deepEqual(fel, []);
  t.diagnostic(`320 kort tar ${tider[Math.floor(tider.length / 2)]!.toFixed(1)} ms att lägga, räknat och skickat till ritning.`);
});

test('vändningen spelas av sig själv, men står still för den som har valt mindre rörelse', async (t) => {
  const { sida } = await oppna(t);
  /** Hur många olika färger som syns på dealerns andra kort. Slutar titta vid två. */
  const farger = async (millisekunder: number): Promise<string[]> => {
    await visa(sida, { visa: 'vands' });
    const [punkt] = await paYtan(sida, [papperet('DC2')]);
    return sida.evaluate(
      async ({ punkt: [x, y], tid }) => {
        const scen = await (globalThis as unknown as Sidan).provsida.klar;
        const slut = performance.now() + tid;
        const sedda = new Set<string>();
        while (sedda.size < 2 && performance.now() < slut) {
          sedda.add(scen.farg(x, y).join());
          await new Promise((klar) => setTimeout(klar, 50));
        }
        return [...sedda];
      },
      { punkt: punkt!, tid: millisekunder },
    );
  };
  assert.equal((await farger(20_000)).length, 2, 'Kortet står still.');
  assert.equal(await sida.isVisible('.stilla'), false);

  await sida.emulateMedia({ reducedMotion: 'reduce' });
  // Längre än ett helt varv.
  const stilla = await farger(4000);
  assert.equal(stilla.length, 1, `Kortet rör sig: ${stilla.join(' | ')}`);
  assert.ok(arRott(stilla[0]!.split(',').map(Number) as unknown as Farg), `Första rutan har baksidan upp, men syns som ${stilla[0]}`);
  assert.ok(await sida.isVisible('.stilla'), 'Sidan säger inte varför bilden står still.');
});
