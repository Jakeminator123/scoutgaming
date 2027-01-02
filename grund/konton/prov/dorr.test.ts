// Paketets tre dörrar: exakt de här namnen, och ingen inre fil.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import * as huvud from '@scout/grund-konton';
import * as kanal from '@scout/grund-konton/kanal';
import * as regler from '@scout/grund-konton/regler';

const PAKET = '@scout/grund-konton';
const namnen = (dorr: object): string[] => Object.keys(dorr).sort();

test('huvuddörren släpper ut exakt de här namnen', () => {
  assert.deepEqual(namnen(huvud), [
    'KontoFel', 'begarNyttLosenord', 'bjudInScout', 'bytRoll', 'egetBevis', 'filsvar', 'fornyaInbjudan', 'hittaKonto', 'kontonamn',
    'kravOmlast', 'lasEgenProfil', 'lasOmAktor', 'lasScoutkonton', 'lasScoutnamn', 'loggaIn', 'loggaUt', 'oppen', 'provaSida',
    'registreraSpelare', 'sattSpelarlosenord', 'skapaApp', 'skapaInbjudet', 'skapaMejl', 'skickaOm', 'skyddad',
    'sokSpelare', 'sparaProfil', 'svar', 'taBortScout', 'valjMedLank',
  ]);
});

test('./regler släpper ut exakt de här namnen', () => {
  assert.deepEqual(namnen(regler), [
    'LOSENORD', 'RATTER', 'kontobrist', 'lasProfil', 'losenordDuger', 'maskeraEpost', 'normaliseraEpost',
    'normaliseraNamn', 'scoutHarRatt', 'visningsnamn', 'vyerFor', 'ytaFor',
  ]);
});

test('./kanal släpper ut exakt de här namnen, och skyddet är ett annat än ytornas', () => {
  assert.deepEqual(namnen(kanal), ['gallerAnnu', 'lasSession', 'oppen', 'provaUnderLas', 'skyddad']);
  assert.notEqual(kanal.skyddad, huvud.skyddad);
  assert.notEqual(kanal.oppen, huvud.oppen);
});

test('ingen annan fil går att nå utifrån', () => {
  const inre = readdirSync(new URL('../', import.meta.url)).filter((fil) => fil.endsWith('.ts'));
  assert.ok(inre.includes('aktor.ts') && inre.includes('session.ts'), 'paketets filer hittades inte');
  const oppna = new Set(['regler', 'kanal']);
  const vagar = inre.flatMap((fil) => [fil, fil.replace(/\.ts$/, '')]).filter((vag) => !oppna.has(vag));
  for (const vag of [...vagar, 'package.json']) {
    assert.throws(() => import.meta.resolve(`${PAKET}/${vag}`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);
  }
});
