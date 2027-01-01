// Bakningens del av raden i studio.motion_bakes, och handplanen som bakningen lämnar därhän.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { provdocka } from '@scout/prov-klick/provdocka';
import { skapaBakare, type Bakrad } from '../baka.ts';
import { handankare } from '../figur/handankare.ts';
import { docka, KORT_CM, LAGEN, LANGD_CM, rorelseUr, rutorUr } from './provrorelse.ts';

/** De kolumner som den som sparar bakningen fyller i. */
const LAGRINGENS = ['dealer_id', 'dealer_version', 'bake_version', 'motion_id', 'motion_version', 'asset_id', 'created_at'];

const schema = readFileSync(new URL('../../../grund/databas/schema/001-baslinje.sql', import.meta.url), 'utf8');
const tabell = /^CREATE TABLE studio\.motion_bakes \(\n([^]*?)^\);/m.exec(schema)![1]!;
const kolumner = [...tabell.matchAll(/^ {2}([a-z_]+) (text|integer|uuid|timestamptz) (.*?),?$/gm)].map(([, namn, typ, villkor]) => ({ namn: namn!, typ, villkor: villkor! }));

const raden = async (lage: (typeof LAGEN)[number], langdCm = LANGD_CM): Promise<Bakrad> => (await (await skapaBakare(docka(lage, undefined, langdCm))).bakad(rorelseUr(rutorUr('vila', 0, 1)))).rad;

test('radens nycklar är tabellens kolumner, utom de som lagringen fyller i', async () => {
  for (const lage of LAGEN) {
    assert.deepEqual([...Object.keys(await raden(lage)), ...LAGRINGENS].sort(), kolumner.map(({ namn }) => namn).sort());
  }
});

test('värdena klarar kolumnernas villkor', async () => {
  for (const lage of LAGEN) {
    const rad = await raden(lage);
    for (const [namn, varde] of Object.entries(rad)) {
      const { typ, villkor } = kolumner.find((k) => k.namn === namn)!;
      const [, langst] = /char_length\(\w+\) BETWEEN 1 AND (\d+)/.exec(villkor) ?? [];
      const [, tecken, minst] = /CHECK \(\w+ (>=?) (\d+)\)/.exec(villkor) ?? [];
      if (typ === 'text') assert.ok(typeof varde === 'string' && varde.length >= 1 && varde.length <= Number(langst), namn);
      else assert.ok(typeof varde === 'number' && Number.isInteger(varde) && (tecken === '>' ? varde > Number(minst) : tecken === '>=' && varde >= Number(minst)), `${namn}: ${varde}`);
    }
  }
  assert.equal((await raden('person')).scene_height_mm, 1730);
  // En person på 160 cm står på 9,1 cm. Den neutrala dockan har aldrig fotstöd.
  assert.deepEqual([(await raden('person', KORT_CM)).footrest_mm, (await raden('person')).footrest_mm, (await raden('docka')).footrest_mm], [91, 0, 0]);
  assert.deepEqual([(await raden('person')).hand_profile, (await raden('docka')).hand_profile], ['prov', 'grund']);
});

test('en vald handprofil går före den som filen anger, i raden och i posen', async () => {
  const vald = { namn: 'kvinna', version: 3 };
  const bakare = await skapaBakare({ ...docka('person'), handprofil: vald });
  assert.deepEqual([bakare.rad.hand_profile, bakare.rad.hand_profile_version], ['kvinna', 3]);
  // Handen nära filten, där figurmodellen böjer handleden olika med och utan en egen profil.
  const rorelse = rorelseUr(rutorUr('lag-hand'));
  const { rad, bakning } = await bakare.bakad(rorelse);
  assert.equal(rad, bakare.rad, 'raden är densamma för varje rörelse');

  // Provdockan säger inget om sina händer. Med en vald profil ställs hon som den som bär sin egen, och utan blir posen en annan.
  const utan = docka('person', provdocka());
  const varden = async (en: Parameters<typeof skapaBakare>[0]): Promise<unknown> => (await (await skapaBakare(en)).bakad(rorelse)).bakning.varden;
  assert.deepEqual(await varden({ ...utan, handprofil: vald }), bakning.varden);
  assert.notDeepEqual(await varden(utan), bakning.varden);
  await assert.rejects(skapaBakare({ ...utan, handprofil: { namn: 'inte en kod', version: 3 } }), /handprofil har fel form/);
});

test('handplanens justeringar är noll, så bakningen behöver inte läsa dem', () => {
  const tal = Object.values(handankare.mal).flatMap(({ justeringMm }) => Object.values(justeringMm).flatMap((fingrar) => Object.values(fingrar).flat()));
  assert.ok(tal.length > 0);
  assert.ok(
    tal.every((mm) => mm === 0),
    'En handpose flyttar fingrarna. Släpp ut handplan ur dörren ./figur, ge baka.ts handposerna per ruta, och höj KODVERSION.',
  );
});
