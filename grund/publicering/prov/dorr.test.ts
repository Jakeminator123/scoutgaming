// Paketets tre dörrar: exakt de här namnen, och ingen inre fil.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import * as huvud from '@scout/grund-publicering';
import * as adress from '@scout/grund-publicering/adress';
import * as lobbyform from '@scout/grund-publicering/lobbyform';

const PAKET = '@scout/grund-publicering';
const namnen = (dorr: object): string[] => Object.keys(dorr).sort();
const ADRESS = ['SPELTYPER', 'arSpeladress', 'lasSpeladress', 'lasSpeltyp', 'speladress'];
const LOBBYFORM = ['provaBolagslista', 'provaBolagslobby'];

test('huvuddörren släpper ut exakt de här namnen, och allt i de två andra', () => {
  assert.deepEqual(namnen(huvud), [
    'PubliceringsFel', 'aterkallaScen', 'bytAdress', 'bytNamn', 'foljScenen', 'lasAktuellVersion', 'lasAnvandning', 'lasBolagetsSpel',
    'lasBolagslista', 'lasBolagslobby', 'lasChefensSpel', 'lasSpelMedScen', 'lasSpelnamn', 'lasSpelstart', 'lasSpelversion', 'lasTilldelade',
    'lasVersionensDealer', 'provaBolagsborttagning', 'provaBorttagning', 'publiceraVersion', 'sattLage', 'skapaSpel', 'slaUppAdress', 'taBortBolagMedSpel',
    'taBortSpel', 'tilldelaScen',
    ...ADRESS, ...LOBBYFORM,
  ].sort());
});

test('./adress och ./lobbyform släpper ut exakt de här namnen', () => {
  assert.deepEqual(namnen(adress), ADRESS);
  assert.deepEqual(namnen(lobbyform), LOBBYFORM);
});

test('ingen annan fil går att nå utifrån', () => {
  const inre = ['', 'lagring/'].flatMap((mapp) =>
    readdirSync(new URL(`../${mapp}`, import.meta.url)).filter((fil) => fil.endsWith('.ts')).map((fil) => mapp + fil));
  assert.ok(inre.includes('tak.ts') && inre.includes('lagring/gemensamt.ts'), 'paketets filer hittades inte');
  const oppna = new Set(['adress', 'lobbyform']);
  const vagar = inre.flatMap((fil) => [fil, fil.replace(/\.ts$/, '')]).filter((vag) => !oppna.has(vag));
  for (const vag of [...vagar, 'package.json', 'prov/hjalp.ts']) {
    assert.throws(() => import.meta.resolve(`${PAKET}/${vag}`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);
  }
});
