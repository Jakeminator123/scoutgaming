// Webbläsarproven av scenen En hand, med provdockan och provbordet: node --test prov/klick/startat/bordet/handen.test.ts
// Provdockan har film för kort 1 till plats 4. Handen spelas i sin riktiga takt, så proven tar omkring 80 sekunder.
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, before, test, type TestContext } from 'node:test';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { provmapp } from '../../dockmappen.ts';
import type { Handsida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { bakadAdress } from '../../sida/mall.ts';
import { oppnaSida, type OppenSida } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Handsida> } };
type Farg = readonly [number, number, number];

const HANDEN = 'vinst';
const FORSTA_KORTET: KortId = 'P4H1C1';
/** De öppna korten i första given, i serverns ordning. Dealerns andra kort har baksidan upp. */
const OPPNA: readonly KortId[] = [FORSTA_KORTET, 'DC1', 'P4H1C2'];
/** Så länge får ett steg ta, i ms. En dator utan grafikkort kan visa rörelsen flera gånger långsammare än den är. */
const LANGSTA_STEGET = 120_000;
/** Tätare än så läses inte punkterna, i ms. Varje läsning ritar bilden en gång till och saktar ner sidan. */
const MELLAN_LASNINGAR = 200;

const { klipp } = await provmapp();
const nummer = (handling: string): number => klipp.find((ett) => ett.handling === handling)!.nr;
const server = await startaProvsida();
after(() => server.stang());

let enkel: OppenSida;
before(async () => {
  // En liten yta: processorn ritar, och varje ruta ritas.
  enkel = await oppnaSida(`${server.adress}/?scen=handen&lage=enkel`, { bredd: 480, hojd: 640 });
  await enkel.sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
});
after(() => enkel?.stang());

const momenten = (): Promise<string[]> => enkel.sida.locator('#momenten li').allInnerTexts();
const ligger = (): Promise<string[]> => enkel.sida.evaluate(async () => (await (globalThis as unknown as Sidan).provsida.klar).ligger().map(({ id, motiv }) => `${id}${motiv ? '' : '?'}`));

/** Punkter på kortet som inget annat av de öppna korten täcker. */
function punkterna(id: KortId): Punkt[] {
  const [a, b, , d] = kortHorn(kortplats(id)) as [Punkt, Punkt, Punkt, Punkt];
  const pa = (u: number, v: number): Punkt => [0, 1, 2].map((axel) => a[axel]! + (b[axel]! - a[axel]!) * u + (d[axel]! - a[axel]!) * v) as unknown as Punkt;
  const under = (punkt: Punkt, annat: KortId): boolean => {
    const horn = kortHorn(kortplats(annat));
    const sidor = horn.map((en, i) => {
      const nasta = horn[(i + 1) % 4]!;
      return Math.sign((nasta[0]! - en[0]!) * (punkt[2] - en[2]!) - (nasta[2]! - en[2]!) * (punkt[0] - en[0]!));
    });
    return new Set(sidor).size === 1;
  };
  const tal = [0.08, 0.3, 0.5, 0.7, 0.92];
  return tal.flatMap((u) => tal.map((v) => pa(u, v))).filter((punkt) => !OPPNA.some((annat) => annat !== id && under(punkt, annat)));
}
const arPapper = ([r, g, b]: Farg): boolean => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 40;

type Avlast = { readonly bilder: Farg[][]; readonly ligger: string[] };

/**
 * Läser av punkternas färg tills sidan skriver `Steg <till>`. Den sista bilden och korten som ligger läses i samma stund, innan
 * det nya steget har hunnit röra något. Nekas när handen stannar. Med `tryck` börjar handen här.
 */
const lasTillSteget = (till: number, punkter: readonly Punkt[], tryck = false): Promise<Avlast> =>
  enkel.sida.evaluate(async ({ nasta, tryck, langst, mellan, syns: [a, b, ...bilder] }) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    type Gl = Record<'drawingBufferWidth' | 'drawingBufferHeight' | 'RGBA' | 'UNSIGNED_BYTE', number> & { readPixels(...allt: unknown[]): void };
    type Del = { textContent: string; clientWidth: number; clientHeight: number; click(): void; getContext(slag: 'webgl2'): Gl };
    type Vakt = { observe(del: Del, val: object): void; disconnect(): void };
    const { document, MutationObserver } = globalThis as unknown as {
      document: { getElementById(id: string): Del };
      MutationObserver: new (svara: () => void) => Vakt;
    };
    const yta = document.getElementById('yta');
    const gl = yta.getContext('webgl2');
    let platser: Parameters<Parameters<Handsida['vidPlatser']>[0]>[0] = [];
    scen.vidPlatser((nu) => void (platser = nu))();
    const forsta = platser.find(({ plats }) => plats === 1)!;
    const skala = (forsta.x - platser.find(({ plats }) => plats === 7)!.x) / (a!.x - b!.x);
    const vid = bilder.map((c) => [(forsta.x + (c!.x - a!.x) * skala) / yta.clientWidth, (forsta.y + (c!.y - a!.y) * skala) / yta.clientHeight] as const);
    const lasta: (readonly [number, number, number])[][] = [];
    const las = (): void => {
      // farg ritar bilden. Sedan läses alla punkter ur samma bild.
      scen.farg(0.5, 0.5);
      const punkten = new Uint8Array(4);
      lasta.push(vid.map(([x, y]) => {
        gl.readPixels(Math.floor(x * gl.drawingBufferWidth), Math.floor((1 - y) * gl.drawingBufferHeight), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, punkten);
        return [punkten[0]!, punkten[1]!, punkten[2]!] as const;
      }));
    };
    const [steget, besked] = [document.getElementById('steget'), document.getElementById('besked')];
    let sist: string[] | null = null;
    const vakt = new MutationObserver(() => {
      if (sist || !steget.textContent.startsWith(nasta)) return;
      sist = scen.ligger().map(({ id, motiv }) => `${id}${motiv ? '' : '?'}`);
      las();
    });
    vakt.observe(steget, { childList: true });
    try {
      if (tryck) document.getElementById('spela').click();
      const start = performance.now();
      while (!sist) {
        // evaluate har ingen egen gräns. Utan den här hade provet hängt i stället för att falla.
        const orsak = besked.textContent || (performance.now() - start > langst ? 'Det tog för lång tid.' : '');
        if (orsak) throw new Error(`${steget.textContent} blev aldrig klart. ${orsak}`);
        await new Promise((klar) => setTimeout(klar, mellan));
        if (!sist) las();
      }
      return { bilder: lasta, ligger: sist };
    } finally {
      vakt.disconnect();
    }
  }, { nasta: `Steg ${till} `, tryck, langst: LANGSTA_STEGET, mellan: MELLAN_LASNINGAR, syns: [MATT.ringar.mitt[0]!, MATT.ringar.mitt[6]!, ...punkter].map((en) => tillBild(en, MATT.kamera)!) });

/** Spelar första given och kräver att varje öppet kort syns på sin plats när den är slut, och att de lades i serverns ordning. */
async function kravForstaGiven(t: TestContext): Promise<void> {
  const punkter = OPPNA.map(punkterna);
  const { bilder, ligger: lagda } = await lasTillSteget(2, punkter.flat(), true);
  const sista = bilder.at(-1)!;
  let fran = 0;
  /** Bilden där kortet ligger kvar, för varje kort. Punkten som är klar först gäller: ett senare kort kan glida över de andra. */
  const landade = punkter.map((pa, i) => {
    const nr = pa.map((_, j) => fran + j).filter((punkt) => arPapper(sista[punkt]!));
    fran += pa.length;
    assert.ok(nr.length >= 3, `${OPPNA[i]} syns bara i ${nr.length} av ${pa.length} punkter.`);
    return Math.min(...nr.map((punkt) => bilder.findLastIndex((bild) => !arPapper(bild[punkt]!)) + 1));
  });
  t.diagnostic(`Korten låg i bild ${landade.join(', ')} av ${bilder.length}.`);
  assert.ok(landade[0]! > 0 && landade[0]! < landade[1]! && landade[1]! < landade[2]!, `Korten låg i bild ${landade}.`);
  // Dealerns dolda kort kommer efter det sista öppna. Läggs det öppna först i den sista bilden har handen hoppat över rörelsen.
  assert.ok(landade[2]! < bilder.length - 1, 'Handen gick vidare innan dealern hade lagt korten.');
  assert.deepEqual(lagda, ['P4H1C1', 'DC1', 'P4H1C2', 'DC2?']);
}

test('korten läggs på bordet i serverns ordning, och handen går klart med filmen som finns', async (t) => {
  const { sida } = enkel;
  assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));
  await sida.selectOption('#hand', HANDEN);
  await kravForstaGiven(t);

  await sida.locator('#steget', { hasText: /^Steg 4 / }).waitFor({ timeout: LANGSTA_STEGET });
  assert.deepEqual(await ligger(), ['P4H1C1', 'P4H1C2', 'P4H1C3', 'DC1', 'DC2'], 'Det vända kortet ska synas en stund före insamlingen.');
  await sida.locator('#steget', { hasText: /^Handen är klar$/ }).waitFor({ timeout: LANGSTA_STEGET });
  const rader = await momenten();
  const korten = rader.filter((rad) => /^(Ger|Vänder)/.test(rad));
  assert.deepEqual(korten, [
    'Ger kort 1 till plats 4: klipp', 'Ger dealerns kort 1: kast', 'Ger kort 2 till plats 4: kast', 'Ger dealerns kort 2: kast', 'Ger kort 3 till plats 4: kast', 'Vänder det dolda kortet: direkt',
  ]);
  assert.match(rader.at(-1)!, /^Samlar in korten/);
  assert.deepEqual([await ligger(), await sida.innerText('#besked'), enkel.fel], [[], '', []]);
});

/** Så många millisekunder går det minst mellan sidans bilder. En dator som redan är så långsam saktas inte ner mer. Null är inga bilder alls, som i en flik som ingen ser. */
const glesaBilder = (ms: number | null): Promise<void> =>
  enkel.sida.evaluate((mellan) => {
    const sidan = globalThis as unknown as { requestAnimationFrame(svara: (nu: number) => void): unknown };
    let forra = performance.now();
    const bild = (svara: (nu: number) => void): void => {
      forra = performance.now();
      svara(forra);
    };
    sidan.requestAnimationFrame = (svara) => (mellan === null ? 0 : setTimeout(bild, forra + mellan - performance.now(), svara));
  }, ms);

test('trasiga och hängande filer, få bilder och inga bilder alls ändrar inte vad som ligger på bordet', async (t) => {
  // Sidan har läst filerna i det förra provet, så den laddas om. Den hängande hämtningen avbryts och syns bland felen.
  const { sida } = enkel;
  await sida.route(`**${bakadAdress(nummer('dra-kort'))}`, () => {});
  await sida.route(`**${bakadAdress(nummer('ge-kort'))}`, (vag) => vag.fulfill({ body: 'trasig' }));
  await sida.reload();
  await sida.waitForSelector('body[data-lage="klar"]');
  await sida.selectOption('#hand', HANDEN);
  // En bild räknas som högst 250 ms, så rörelsen tar dubbelt så lång tid och går förbi vaktens första fråga.
  await glesaBilder(500);
  await kravForstaGiven(t);
  const rader = await momenten();
  assert.ok(rader.includes('Ger kort 1 till plats 4: kast, för rörelsen kom inte fram'), rader.join('\n'));
  assert.ok(rader.includes('Drar ett kort ur skon: direkt, för rörelsen kom inte fram'), rader.join('\n'));

  await glesaBilder(null);
  const { bilder, ligger: lagda } = await lasTillSteget(3, punkterna('P4H1C3'));
  const papper = (bild: Farg[]): number => bild.filter(arPapper).length;
  assert.ok(papper(bilder[0]!) < 3 && papper(bilder.at(-1)!) >= 3, `P4H1C3 syns i ${papper(bilder[0]!)} punkter före och ${papper(bilder.at(-1)!)} efter.`);
  assert.deepEqual([lagda, await sida.innerText('#besked')], [['P4H1C1', 'P4H1C2', 'DC1', 'DC2?', 'P4H1C3'], '']);
});

test('svarar inte servern säger sidan att handen stannade, och provet ovan faller i stället för att hänga', async () => {
  const { sida } = enkel;
  await sida.route('**/hand/**', (vag) => vag.abort());
  await sida.reload();
  await sida.waitForSelector('body[data-lage="klar"]');
  await sida.selectOption('#hand', HANDEN);
  await assert.rejects(lasTillSteget(2, [], true), /Steg 1 av \d+ blev aldrig klart\. .*Handen stannade\./);
  assert.deepEqual(await ligger(), []);
});
