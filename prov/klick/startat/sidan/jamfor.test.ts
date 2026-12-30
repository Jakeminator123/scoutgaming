// Webbläsarproven av scenen Gammalt och nytt, med givarna som byggs i kod: node verktyg/prov.ts prov/klick
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { Jamforsida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { samkor } from '../../sida/avstand.ts';
import { ritadGiv } from '../../sida/ritad-giv.ts';
import { oppnaSida } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Jamforsida> } };
type Visar = ReturnType<Jamforsida['visar']>;

const server = await startaProvsida();
after(() => server.stang());
const { sida, fel, stang } = await oppnaSida(`${server.adress}/?scen=jamfor`);
after(stang);
await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));

const { rutor, plats } = samkor(ritadGiv());
const ratt = Array.from({ length: rutor }, (_, ruta): Visar => ({ gammal: plats(ruta).gammal.iGiven, ny: plats(ruta).ny.iGiven }));
const visar = (): Promise<Visar> => sida.evaluate(async () => (await (globalThis as unknown as Sidan).provsida.klar).visar());
const talen = async () => ({
  ruta: await sida.innerText('#tal-ruta'),
  gammal: await sida.innerText('#tal-gammal'),
  ny: await sida.innerText('#tal-ny'),
  skiljer: await sida.innerText('#tal-skiljer'),
});

test('en ruta framåt och bakåt flyttar båda sidor, och talen på sidan är rutans', async () => {
  const matt = await sida.evaluate(async () => (await (globalThis as unknown as Sidan).provsida.klar).matt);
  assert.equal(matt.length, rutor);
  const tal = (varde: number): string => `${varde.toFixed(1).replace('.', ',')} mm`;
  const prova = async (ruta: number): Promise<void> => {
    assert.deepEqual(await visar(), ratt[ruta]);
    const nu = await talen();
    const { gammal, ny, skiljer } = matt[ruta]!;
    assert.ok(nu.ruta.startsWith(`${ruta} av ${rutor - 1}`), nu.ruta);
    assert.deepEqual([nu.gammal, nu.ny, nu.skiljer], [`${tal(gammal.mm)}, högra handen`, `${tal(ny.mm)}, högra handen`, tal(skiljer)]);
  };
  await prova(0);
  for (const ruta of [1, 2, 3]) {
    await sida.click('#framat');
    await prova(ruta);
  }
  await sida.click('#bakat');
  await prova(2);
  assert.ok(Math.abs(matt[2]!.gammal.mm - 12) < 0.01 && Math.abs(matt[2]!.ny.mm - 5) < 0.01, 'handen är 12 och 5 mm från kortet');
  // Före den första rutan och efter den sista finns inget att gå till.
  await sida.evaluate(async (sista) => (await (globalThis as unknown as Sidan).provsida.klar).stall(sista), rutor - 1);
  await sida.click('#framat');
  await prova(rutor - 1);
  assert.match((await talen()).ruta, /kortet är lagt/);
});

/**
 * Går den ena filmen ojämnt ska den andra vänta. De ritade filmerna läser klockan var för sig, så den får hoppa ibland.
 * Den går en fast tid framåt för varje uppritning, så att samma rutor syns också på en långsam dator.
 */
const spelaOjamnt = (): Promise<{ sedda: Visar[]; vackta: number }> =>
  sida.evaluate(async () => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    type Ritar = { drawImage(bild: unknown, ...resten: number[]): void };
    const webb = globalThis as unknown as {
      requestAnimationFrame(svara: (nu: number) => void): number;
      CanvasRenderingContext2D: { prototype: Ritar };
    };
    const { requestAnimationFrame: nasta } = webb;
    const { now } = performance;
    const { prototype: penna } = webb.CanvasRenderingContext2D;
    const { drawImage } = penna;
    let tid = performance.now();
    let nr = 0;
    const ritade = new Set<unknown>();
    performance.now = () => tid + (nr++ % 17 === 0 ? 70 : 0);
    webb.requestAnimationFrame = (svara) => nasta(() => svara(tid));
    penna.drawImage = function (this: Ritar, ...allt) {
      ritade.add(allt[0]);
      drawImage.apply(this, allt);
    };
    try {
      await scen.stall(0);
      const sedda = [scen.visar()];
      ritade.clear();
      let vackta = 0;
      scen.spela();
      let omstart = false;
      for (let bild = 0; !omstart && bild < 2000; bild++) {
        await new Promise<void>((klart) => nasta(() => klart()));
        tid += 12;
        const nu = scen.visar();
        const forra = sedda.at(-1)!;
        if (nu.gammal !== forra.gammal || nu.ny !== forra.ny) sedda.push(nu);
        if (sedda.length === 1) vackta = ritade.size;
        omstart = nu.ny < forra.ny;
      }
      scen.pausa();
      return { sedda, vackta };
    } finally {
      performance.now = now;
      webb.requestAnimationFrame = nasta;
      penna.drawImage = drawImage;
    }
  });

test('medan det spelas visar båda sidor alltid samma ruta, genom skarven och om från början', async () => {
  const { sedda, vackta } = await spelaOjamnt();
  // Annars står en riktig film still en kvarts sekund efter starten. Mätt med filmerna, som inte finns här.
  assert.equal(vackta, 2, 'båda filmerna ritas innan den första nya rutan syns');
  const tillatna = new Set(ratt.map((par) => JSON.stringify(par)));
  assert.deepEqual(sedda.filter((par) => !tillatna.has(JSON.stringify(par))), []);
  const nya = sedda.map(({ ny }) => ny);
  const skarven = ritadGiv().ny.led[0]!.rutor;
  assert.ok(nya.some((ruta) => ruta > 2 && ruta < skarven - 2) && nya.some((ruta) => ruta > skarven), `Rutorna som syntes: ${nya}`);
  assert.ok(nya.some((ruta, i) => i > 0 && ruta < nya[i - 1]!), 'given börjar om');
});

test('paus ställer båda sidor på samma ruta, och där står de kvar', async () => {
  if ((await sida.innerText('#spela')) === 'Spela') await sida.click('#spela');
  assert.equal(await sida.innerText('#spela'), 'Pausa');
  await sida.waitForTimeout(300);
  await sida.click('#spela');
  assert.equal(await sida.innerText('#spela'), 'Spela');
  const stannade = await visar();
  const ruta = Number.parseInt((await talen()).ruta, 10);
  assert.deepEqual(stannade, ratt[ruta]);
  await sida.waitForTimeout(300);
  assert.deepEqual(await visar(), stannade);
  await sida.click('#framat');
  assert.deepEqual(await visar(), ratt[Math.min(rutor - 1, ruta + 1)]);
  assert.deepEqual(fel, []);
});
