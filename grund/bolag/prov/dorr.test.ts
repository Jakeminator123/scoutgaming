// Paketets fyra dörrar: exakt de här namnen, och ingen inre fil.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import * as huvud from '@scout/grund-bolag';
import * as behorighet from '@scout/grund-bolag/behorighet';
import * as borttagning from '@scout/grund-bolag/borttagning';
import * as slug from '@scout/grund-bolag/slug';

const PAKET = '@scout/grund-bolag';
const namnen = (dorr: object): string[] => Object.keys(dorr).sort();

test('huvuddörren släpper ut exakt de här namnen, och aldrig taBortBolag', () => {
  assert.deepEqual(namnen(huvud), [
    'BORTTAGNING_BEHALLER', 'BolagsFel', 'JOURNALHANDLINGAR', 'andraBolag', 'bjudIn', 'bolagBakom', 'bytMedlemsroll',
    'hittaBolag', 'kravBehorighet', 'lasBolag', 'lasBolagDelat', 'lasBolagEnsam', 'lasBolagen', 'lasJournal', 'lasTeam',
    'minaBolag', 'provaSpelartilltrade', 'sattBolagslage', 'sattMedlemslage', 'skapaBolag', 'skrivJournal', 'valjLosenord',
  ]);
});

test('./slug, ./behorighet och ./borttagning släpper ut exakt de här namnen', () => {
  assert.deepEqual(namnen(slug), ['UPPTAGNA', 'arBolagsslug', 'begartBolag']);
  assert.deepEqual(namnen(behorighet), ['VYNS_RATT', 'bolagsrollHarRatt', 'farAndraMedlem']);
  assert.deepEqual(namnen(borttagning), ['BORTTAGNING_BEHALLER', 'taBortBolag']);
});

test('ingen annan fil går att nå utifrån', () => {
  const inre = readdirSync(new URL('../', import.meta.url)).filter((fil) => fil.endsWith('.ts'));
  assert.ok(inre.includes('krav.ts') && inre.includes('medlemmar.ts'), 'paketets filer hittades inte');
  const oppna = new Set(['slug', 'behorighet', 'borttagning']);
  const vagar = inre.flatMap((fil) => [fil, fil.replace(/\.ts$/, '')]).filter((vag) => !oppna.has(vag));
  for (const vag of [...vagar, 'package.json', 'prov/hjalp.ts']) {
    assert.throws(() => import.meta.resolve(`${PAKET}/${vag}`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);
  }
});
