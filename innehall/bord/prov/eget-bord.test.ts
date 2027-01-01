// Reglerna för ett eget bord i studions steg 4. Mätningen av filen prövas i visning/scen3d/prov/eget-bord.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDSBREDD, type Bordsbrist, type Bordsmatning, BORDSPUNKTER, provaBordsmatt } from '../kontroll.ts';
import { MATT } from '../matt.ts';

test('ett eget bord passar när ytan finns under allt och ligger på höjden 0, och annars säger varje brist varför', () => {
  const plan = (hojd: number | null) => BORDSPUNKTER.map(() => hojd);
  /** Ytan är plan, utom i den första punkten. */
  const utom = (hojd: number, forst: number | null) => [forst, ...plan(hojd).slice(1)];
  const bredd = BORDSBREDD;
  const fall: Record<string, readonly [Bordsmatning, readonly Bordsbrist[]]> = {
    passar: [{ bredd, iFilen: plan(0), flyttat: null }, []],
    'en hårsmån över': [{ bredd, iFilen: plan(0.00019), flyttat: null }, []],
    'täcker korten': [{ bredd, iFilen: plan(0.0003), flyttat: plan(0.0003) }, ['hojd']],
    'två millimeter under': [{ bredd, iFilen: plan(-0.002), flyttat: null }, []],
    'för lågt': [{ bredd, iFilen: plan(-0.004), flyttat: plan(-0.004) }, ['hojd']],
    'golvet på noll': [{ bredd, iFilen: plan(1.05), flyttat: plan(1.05) }, ['hojd']],
    'på fel ställe': [{ bredd, iFilen: plan(null), flyttat: plan(0) }, ['plats']],
    'på fel ställe och för högt': [{ bredd, iFilen: plan(null), flyttat: plan(1.05) }, ['plats', 'hojd']],
    'når inte ut': [{ bredd, iFilen: utom(0, null), flyttat: utom(0, null) }, ['for-litet']],
    'en knöl under ett kort': [{ bredd, iFilen: utom(0, 0.001), flyttat: utom(0, 0.001) }, ['ojamnt']],
    centimeter: [{ bredd: bredd * 100, iFilen: plan(0), flyttat: plan(0) }, ['storlek']],
    millimeter: [{ bredd: bredd / 1000, iFilen: plan(null), flyttat: plan(null) }, ['storlek']],
    'inget bord alls': [{ bredd, iFilen: plan(null), flyttat: plan(null) }, ['for-litet']],
  };
  for (const [namn, [matning, brister]] of Object.entries(fall)) assert.deepEqual(provaBordsmatt(matning).brister, brister, namn);
  assert.deepEqual(provaBordsmatt(fall['på fel ställe och för högt']![0]), { brister: ['plats', 'hojd'], bredd, hojd: 1.05 });
  assert.equal(provaBordsmatt(fall['inget bord alls']![0]).hojd, null);
});

test('punkterna ligger på det uppmätta bordet, så ett bord med de måtten får aldrig höra att det är för litet', () => {
  const { mitt, radie, bakkant } = MATT.filt;
  for (const [x, , z] of BORDSPUNKTER) assert.ok(z > bakkant && Math.hypot(x - mitt[0], z - mitt[2]) < radie, `${x}, ${z}`);
});
