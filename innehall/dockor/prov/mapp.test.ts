// Dockmappens fil docka.json: en hel fil går att läsa, och allt annat ger null.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Dockmapp, lasMappfil } from '../mapp.ts';

const HEL: Dockmapp = {
  form: 1, basdocka: '0123456789abcdef'.repeat(4), kallhojdMm: 1720,
  rad: { hand_profile: 'grund', hand_profile_version: 1, scene_height_mm: 1730, footrest_mm: 0, profile_revision: 3, code_version: 'prov-1' },
};
const FOR_STORT = 2_147_483_648;

test('en hel fil går att läsa, och fel form, okända fält och tal som databasen inte tar ger null', () => {
  assert.deepEqual(lasMappfil(JSON.stringify(HEL, null, 2)), HEL);
  const { kallhojdMm: _hojd, ...utanHojd } = HEL;
  const { code_version: _version, ...utanVersion } = HEL.rad;
  const fall: Readonly<Record<string, unknown>> = {
    'ingen post': [HEL], tomt: null, 'en annan form': { ...HEL, form: 2 }, 'ett okänt fält': { ...HEL, namn: 'x' }, 'ett fält saknas': utanHojd,
    'ett kort avtryck': { ...HEL, basdocka: 'abc' }, 'ingen höjd': { ...HEL, kallhojdMm: 0 }, 'halva millimeter': { ...HEL, kallhojdMm: 1720.5 },
    'höjd som text': { ...HEL, kallhojdMm: '1720' }, 'för stor höjd': { ...HEL, kallhojdMm: FOR_STORT }, 'raden saknar ett fält': { ...HEL, rad: utanVersion },
    ...Object.fromEntries(Object.entries({
      okant: 1, hand_profile: '', hand_profile_version: 0, scene_height_mm: 0, footrest_mm: -1, profile_revision: FOR_STORT, code_version: 'x'.repeat(101),
    }).map(([falt, varde]) => [`raden: ${falt}`, { ...HEL, rad: { ...HEL.rad, [falt]: varde } }])),
  };
  for (const [vad, varde] of Object.entries(fall)) assert.equal(lasMappfil(JSON.stringify(varde)), null, vad);
  assert.equal(lasMappfil('{"form": 1'), null);
});
