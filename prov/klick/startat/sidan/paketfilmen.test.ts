// Webbläsarproven av scenen Paketfilmen, med ritade filmer: node verktyg/prov.ts prov/klick
// Alla prov går på samma sida, eftersom varje start tar tid: först spelar rundan, sedan stannar den, och sist tas filmen bort.
// Koden i evaluate körs i sidan och får inte nå något utanför sig själv, mer än det som skickas in.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Filmsida } from '../../kontrakt.ts';
import { startaProvsida } from '../../provsida.ts';
import { formen } from '../../sida/ritad-film.ts';
import { planera } from '../../sida/rundan.ts';
import { oppnaSida } from '../../webblasare.ts';

type Sidan = { provsida: { klar: Promise<Filmsida> } };
type Farg = readonly [number, number, number];
type Par = readonly [x: number, y: number];

const server = await startaProvsida();
after(() => server.stang());
const { sida, fel, stang } = await oppnaSida(`${server.adress}/?scen=paketfilmen`);
after(stang);
await sida.waitForSelector('body[data-lage="klar"], body[data-lage="fel"]');
assert.equal(await sida.getAttribute('body', 'data-lage'), 'klar', await sida.innerText('#fel'));

const { plan, ringar, yta } = await sida.evaluate(async () => {
  const scen = await (globalThis as unknown as Sidan).provsida.klar;
  const { document } = globalThis as unknown as { document: { getElementById(id: string): { clientWidth: number; clientHeight: number } } };
  const { clientWidth, clientHeight } = document.getElementById('yta');
  let platser: Parameters<Parameters<Filmsida['vidPlatser']>[0]>[0] = [];
  scen.vidPlatser((nu) => void (platser = nu))();
  return { plan: scen.plan, ringar: platser, yta: [clientWidth, clientHeight] as const };
});

/** Punkter i kamerans bild, som andelar av ytan. Ring 1 och 7 säger hur kamerans bild ligger på ytan. */
const paYtan = (punkter: readonly { x: number; y: number }[]): Par[] => {
  const [ett, sju] = [ringar.find(({ plats }) => plats === 1)!, ringar.find(({ plats }) => plats === 7)!];
  const [forsta, sista] = [MATT.ringar.mitt[0]!, MATT.ringar.mitt[6]!].map((ring) => tillBild(ring, MATT.kamera)!);
  const skala = (ett.x - sju.x) / (forsta!.x - sista!.x);
  return punkter.map(({ x, y }) => [(ett.x + (x - forsta!.x) * skala) / yta[0], (ett.y + (y - forsta!.y) * skala) / yta[1]]);
};
/** Ett hörn på kortet där framsidan bara är papper: nära till vänster, och för andra kortet i en hand det som sticker ut. */
const papperet = (id: KortId): Par => {
  const [nv, nh, , bv] = kortHorn(kortplats(id)) as [Punkt, Punkt, Punkt, Punkt];
  const hornet = id === 'P2H1C2' ? 0.85 : 0.15;
  const punkt = [0, 1, 2].map((axel) => nv[axel]! + (nh[axel]! - nv[axel]! + bv[axel]! - nv[axel]!) * hornet);
  return paYtan([tillBild(punkt as unknown as Punkt, MATT.kamera)!])[0]!;
};
const arPapper = ([r, g, b]: Farg): boolean => Math.min(r, g, b) > 170 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
const lika = (a: Farg, b: Farg, hogst: number): boolean => a.every((del, i) => Math.abs(del - b[i]!) <= hogst);

/** Färgerna i punkterna: där rundan är nu, eller stilla på rutan. */
const farger = (punkter: readonly Par[], ruta?: number): Promise<Farg[]> =>
  sida.evaluate(
    async ({ alla, stilla }) => {
      const scen = await (globalThis as unknown as Sidan).provsida.klar;
      if (stilla !== undefined) await scen.stall(stilla);
      return alla.map(([x, y]) => scen.farg(x, y));
    },
    { alla: punkter, stilla: ruta },
  );
const landar = (id: KortId): number[] => plan.landar.filter((ett) => ett.id === id).map(({ ruta }) => ruta);

test('rundan går av sig själv genom en skarv, tills det första kortet ligger på bordet', async () => {
  const { id, ruta } = plan.landar[0]!;
  assert.ok(plan.led[1]!.start < ruta, 'kortet landar efter den första skarven');
  const punkt = papperet(id);
  const senast = Date.now() + 30_000;
  let nu: Farg;
  do [nu] = (await farger([punkt])) as [Farg];
  while (!arPapper(nu) && Date.now() < senast);
  assert.ok(arPapper(nu), `Papperet är ${nu}`);
  const [borjan] = await farger([punkt], 0);
  assert.ok(!arPapper(borjan!), `Bordet är ${borjan} i rundans första ruta`);
});

test('ett kort syns från rutan där det landar och ligger kvar till insamlingen', async () => {
  const sist = plan.landar.at(-1)!.ruta;
  const { start, forsta, sista } = plan.led.findLast((led) => led.start < sist)!;
  const fore = start + sista - forsta;
  const korten: readonly KortId[] = ['P2H1C1', 'P2H1C2', 'DC1', 'DC3'];
  for (const id of korten) {
    const [ruta] = landar(id);
    const punkt = papperet(id);
    const [innan] = await farger([punkt], ruta! - 1);
    const [efter] = await farger([punkt], ruta!);
    assert.ok(!arPapper(innan!) && arPapper(efter!), `${id} går från ${innan} till ${efter}`);
  }
  // Det dolda kortet visar papper först när det har vänts.
  const [dolt, vant] = landar('DC2');
  const [forst] = await farger([papperet('DC2')], dolt!);
  const [sedan] = await farger([papperet('DC2')], vant!);
  assert.ok(!arPapper(forst!) && arPapper(sedan!), `DC2 går från ${forst} till ${sedan}`);
  const alla = korten.map(papperet);
  // Ett annat kort kan ligga ovanpå, så här räcker det att det inte är filten.
  const [ligger, borta] = [await farger(alla, fore), await farger(alla, plan.rutor - 1)];
  for (const [i, id] of korten.entries()) {
    assert.ok(!lika(ligger[i]!, borta[i]!, 60) && !arPapper(borta[i]!), `${id} går från ${ligger[i]} till ${borta[i]}`);
  }
});

test('bakgrunden syns där filmen är grön och formen täcker, i två filmer med olika grönt', async () => {
  const { bredd, hojd } = MATT.kamera.bild;
  const iBilden = (x: number, y: number) => ({ x: x * bredd, y: y * hojd });
  const gront = paYtan([iBilden(0.05, 0.1), iBilden(0.9, 0.1), iBilden(0.5, 0.75)]);
  // En ritad film får sitt gröna ur avtrycket, så listan avgör vilka filmer som skiljer sig. Därför mäts varje film i rundan, och
  // den minst gröna jämförs med den mest gröna, var i rundan de än spelas.
  const runda = planera(LISTA);
  assert.deepEqual(plan, runda.plan, 'sidan och provet räknar samma runda');
  const tecknen = [...new Set(plan.led.map(({ avtryck }) => avtryck.slice(0, 12)))];
  const matta = await sida.evaluate(async (alla) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    return Promise.all(alla.map((tecken) => scen.gront(tecken)));
  }, tecknen);
  const efterGront = tecknen.map((tecken, nr) => ({ tecken, niva: matta[nr]?.niva })).toSorted((a, b) => (a.niva ?? 0) - (b.niva ?? 0));
  assert.ok(efterGront.every(({ niva }) => niva !== undefined), 'varje film i rundan är grön');
  const [minst, mest] = [efterGront[0]!, efterGront.at(-1)!];
  assert.ok(mest.niva! - minst.niva! > 0.02, 'filmerna har olika grönt');
  const filmer = [minst, mest].map(({ tecken }) => {
    const nr = plan.led.findIndex(({ avtryck }) => avtryck.startsWith(tecken));
    const { forsta, start } = plan.led[nr]!;
    const { x, y, bredd: b, hojd: h } = formen(forsta + 1);
    // Korten som ligger på bordet i den rutan. Utan film ska bordet se likadant ut.
    return { ruta: start + 1, mitt: paYtan([iBilden(x + b / 2, y + h / 2)])[0]!, bord: runda.kort(nr, forsta + 1) };
  });

  const med: Farg[][] = [];
  for (const { ruta, mitt } of filmer) med.push(await farger([...gront, mitt], ruta));
  // lagg stänger filmen, så allt med film är mätt före.
  const utan = await sida.evaluate(async (alla) => {
    const scen = await (globalThis as unknown as Sidan).provsida.klar;
    return alla.map(({ punkter, bord }) => {
      scen.lagg(bord);
      return punkter.map(([x, y]) => scen.farg(x, y));
    });
  }, filmer.map(({ mitt, bord }) => ({ punkter: [...gront, mitt], bord })));
  for (const [nr, sedda] of med.entries()) {
    for (const i of gront.keys()) assert.ok(lika(sedda[i]!, utan[nr]![i]!, 2), `film ${nr}, punkt ${i}: ${sedda[i]} i stället för ${utan[nr]![i]}`);
    assert.ok(lika(sedda.at(-1)!, [205, 190, 200], 12), `film ${nr}: formen är ${sedda.at(-1)}`);
    assert.ok(!lika(utan[nr]!.at(-1)!, [205, 190, 200], 12), 'formen syns bara med film');
  }
  assert.deepEqual(fel, []);
});
