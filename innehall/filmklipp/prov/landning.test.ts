// Rutan där kortet landar flyttas, utan databas. Snitten är gjorda ur de två påhittade listorna, och några är skrivna för hand. Allt
// som skickas in är fryst, så en räkning som ändrar i det gamla snittet kastar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kortHorn } from '@scout/innehall-bord/geometri';
import { helGiv, kallkort } from '@scout/innehall-rorelser/prov/provspar';
import { kortIRuta, kortsparUrKnutar } from '../kortspar.ts';
import { flyttat, landningen, medLandningen } from '../strecken.ts';
import { foreslaSnitt, provaSnitt, type Snitt, type Snittled } from '../tagning.ts';
import { avtryck, HELA, KAPADE } from './smalistor.ts';

function frys<T>(v: T): T {
  if (typeof v === 'object' && v !== null) Object.values(Object.freeze(v)).forEach(frys);
  return v;
}

function forslag(lista: typeof HELA, foljd: readonly number[], forsta: number, sista: number): Snitt {
  const { snitt } = foreslaSnitt(lista, foljd.map(avtryck), { forsta, sista });
  assert.ok(snitt);
  return frys(snitt);
}

/** Landningarna enligt listan, i led som har ett kort: ledets nummer och rutan i rörelsen. */
const landningar = (lista: typeof HELA, { led }: Snitt): readonly (readonly [nr: number, landning: number])[] =>
  led.flatMap(({ kort, rorelse }, i) => {
    const rad = lista.rader.find((en) => en.avtryck === rorelse?.avtryck);
    return kort === null ? [] : (rad?.kort ?? []).filter(({ lagger }) => lagger).map(({ rutor }) => [i + 1, rutor[1]] as const);
  });

const RUTOR = 200;
const GIVAR = forslag(HELA, [1, 2, 3, 4, 5], 3, 70);
const SERIEN = forslag(KAPADE, [24], 5, 104);
const DEALERN = forslag(KAPADE, [23], 5, 60);
const SNITTEN = [
  { snitt: GIVAR, landar: landningar(HELA, GIVAR) },
  { snitt: SERIEN, landar: landningar(KAPADE, SERIEN) },
  { snitt: DEALERN, landar: landningar(KAPADE, DEALERN) },
] as const;

/** Ett led för hand. Varje par är filmens ruta och rörelsens. */
function ledet(par: readonly (readonly [number, number])[], falt: Partial<Snittled> = {}): Snittled {
  const knutar = par.map(([filmruta, rorelseruta]) => ({ filmruta, rorelseruta }));
  const [start, slut] = [knutar[0]!, knutar.at(-1)!];
  const rorelse = { avtryck: avtryck(3), forsta: start.rorelseruta, sista: slut.rorelseruta };
  return { ...GIVAR.led[2]!, forsta: start.filmruta, sista: slut.filmruta, rorelse, knutar, ...falt };
}
const snittet = (...led: readonly Snittled[]): Snitt => {
  const snitt: Snitt = { form: 1, led };
  assert.deepEqual(provaSnitt(snitt, { rutor: RUTOR }), []);
  return frys(snitt);
};
const knutarna = (snitt: Snitt | null, nr = 1) => snitt?.led[nr - 1]!.knutar.map(({ filmruta, rorelseruta }) => [filmruta, rorelseruta]);

test('samma ruta ger samma snitt', () => {
  assert.deepEqual(SNITTEN.map(({ landar }) => landar.length), [3, 2, 1], 'landningar att pröva');
  for (const { snitt, landar } of SNITTEN) {
    for (const [nr, landning] of landar) {
      const nu = landningen(snitt, nr, landning);
      assert.ok(nu, `led ${nr}`);
      assert.deepEqual(medLandningen(snitt, nr, landning, nu.ruta), snitt, `led ${nr}`);
    }
  }
});

test('varje ruta som provaSnitt godkänner går att välja, ingen annan, och bara den knuten flyttas', () => {
  for (const { snitt, landar } of SNITTEN) {
    for (const [nr, landning] of landar) {
      const { forsta, sista, knutar } = snitt.led[nr - 1]!;
      assert.equal(knutar.length, 3);
      const valbara: number[] = [];
      for (let ruta = forsta - 2; ruta <= sista + 2; ruta += 1) {
        // Facit: samma snitt med ett enda tal utbytt.
        const facit = structuredClone(snitt);
        (facit.led[nr - 1]!.knutar[1] as { filmruta: number }).filmruta = ruta;
        const duger = provaSnitt(facit, { rutor: RUTOR }).length === 0;
        assert.deepEqual(medLandningen(snitt, nr, landning, ruta), duger ? facit : null, `led ${nr}, ruta ${ruta}`);
        if (duger) valbara.push(ruta);
      }
      const nu = landningen(snitt, nr, landning)!;
      assert.deepEqual(nu, { ruta: knutar[1]!.filmruta, lagst: valbara[0], hogst: valbara.at(-1) });
      assert.deepEqual([-500, 0, 500].map((steg) => flyttat(nu, steg)), [nu.lagst, nu.ruta, nu.hogst], 'ett långt steg stannar i ändarna');
      for (const trasig of [nu.lagst + 0.5, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(medLandningen(snitt, nr, landning, trasig), null);
    }
  }
  const tio = snittet(ledet([[0, 0], [10, 12], [20, 20]]));
  assert.equal(medLandningen(tio, 1, 12, 10.5), null);
  assert.ok(medLandningen(tio, 1, 12, 11));
});

test('rörelsens ruta säger vilken knut: två kort i ett led, dealerns kort, och en rörelse som börjar senare', () => {
  // Knutarnas filmrutor och rörelserutor är olika tal, så att en förväxling syns.
  const tva = snittet(ledet([[50, 0], [70, 12], [90, 30], [110, 45]]));
  assert.deepEqual(landningen(tva, 1, 12), { ruta: 70, lagst: 51, hogst: 89 });
  assert.deepEqual(landningen(tva, 1, 30), { ruta: 90, lagst: 71, hogst: 109 });
  assert.deepEqual(knutarna(medLandningen(tva, 1, 12, 89)), [[50, 0], [89, 12], [90, 30], [110, 45]]);
  assert.deepEqual(knutarna(medLandningen(tva, 1, 30, 71)), [[50, 0], [70, 12], [71, 30], [110, 45]]);
  assert.equal(medLandningen(tva, 1, 12, 90), null, 'den andra landningens ruta');
  assert.equal(medLandningen(tva, 1, 30, 70), null, 'den första landningens ruta');

  const dealerns = SNITTEN[2].snitt.led[0]!;
  assert.deepEqual([dealerns.plats, dealerns.hand, dealerns.kort], [null, null, 5], 'dealerns kort prövas ovan, och saknar plats');

  const senare = snittet(ledet([[0, 20], [10, 44], [30, 60]]));
  assert.deepEqual(knutarna(medLandningen(senare, 1, 44, 25)), [[0, 20], [25, 44], [30, 60]]);
  assert.equal(landningen(senare, 1, 24), null, 'rutan räknas från rörelsens början, inte från ledets');
});

test('utan en landning inne i ett led med kort finns inget att flytta', () => {
  const nekas = (snitt: Snitt, nr: number, landning: number, varfor: string): void => {
    assert.equal(landningen(snitt, nr, landning), null, varfor);
    for (let ruta = 0; ruta < RUTOR; ruta += 1) assert.equal(medLandningen(snitt, nr, landning, ruta), null, `${varfor}, ruta ${ruta}`);
  };
  const okant = SERIEN.led.at(-1)!;
  assert.deepEqual([okant.kort, okant.knutar.length], [null, 3], 'seriens sista led har en knut men ingen vet vilket kort');
  nekas(SERIEN, SERIEN.led.length, okant.knutar[1]!.rorelseruta, 'ett led utan kort');

  const ett = snittet(ledet([[50, 0], [70, 12], [90, 20]]));
  assert.ok(landningen(ett, 1, 12));
  nekas(snittet(ledet([[50, 0], [90, 20]])), 1, 12, 'ingen knut i landningen');
  nekas(ett, 1, 11, 'rutan bredvid');
  nekas(ett, 1, 70, 'filmens ruta i stället för rörelsens');
  nekas(ett, 1, 0, 'ledets början');
  nekas(ett, 1, 20, 'ledets slut');
  for (const nr of [0, -1, 2, 1.5, Number.NaN]) nekas(ett, nr, 12, `led ${nr}`);
  nekas(snittet(ledet([[50, 0], [90, 20]], { rorelse: null, knutar: [] })), 1, 12, 'ett led som inte följer någon rörelse');

  // Ankaret i båda ändar är detsamma, så leden får dela rutan.
  const delad = snittet(ledet([[50, 0], [70, 12]]), ledet([[70, 12], [90, 20]]));
  nekas(delad, 1, 12, 'delad i landningen, före');
  nekas(delad, 2, 12, 'delad i landningen, efter');
});

test('kortspåret efter flytten: kortet ligger på sin plats från den nya rutan till ledets slut, och inte i rutan före', () => {
  const kallan = kallkort('P4H1C1');
  const { spar, landning } = helGiv(kallan);
  assert.ok(landning);
  const snitt = snittet(ledet([[100, 0], [140, landning], [170, spar.frames.length - 1]]));
  const platsen = kortHorn(kallan.lage);
  for (const ny of [101, 125, 140, 155, 169]) {
    const led = medLandningen(snitt, 1, landning, ny)?.led[0];
    assert.ok(led);
    const kortspar = kortsparUrKnutar(spar, led, 30);
    assert.equal(kortspar.drag.length, 1);
    /** Hornet som är längst från sin plats, i meter. */
    const ifran = (ruta: number): number =>
      Math.max(...kortIRuta(kortspar, 1, ruta - led.forsta)!.map((horn, i) => Math.hypot(...horn.map((x, j) => x - platsen[i]![j]!))));
    for (let ruta = ny; ruta <= 170; ruta += 1) assert.ok(ifran(ruta) < 1e-5, `landar i ${ny}, ruta ${ruta}`);
    assert.ok(ifran(ny - 1) > 1e-3, `landar i ${ny}, rutan före`);
  }
});
