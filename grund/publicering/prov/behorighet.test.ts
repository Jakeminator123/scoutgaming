// Varje funktion i dörren har en behörighetsrad, eller ett skäl att inte ha någon. Raderna körs av delarnas egna prov.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as dorren from '@scout/grund-publicering';
import type { Behorighetsrad } from './hjalp.ts';

const PUBLIK = 'publik läsning: visar bara det som går att spela nu';
const SPELSERVERN = 'spelserverns läsning: den som anropar har prövat spelaren eller läser åt bordet';
const REN = 'ren kod: läser inget';
const MED_BEVIS = 'tar ett läsbevis i stället för aktören: varje omfång och rätt prövas i spelnamn.test.ts';
/** Funktionerna utan aktör. */
const UTAN_RAD: Readonly<Record<string, string>> = {
  lasBolagslista: PUBLIK, lasBolagslobby: PUBLIK, slaUppAdress: PUBLIK, lasSpelstart: PUBLIK,
  lasSpelversion: SPELSERVERN, lasAktuellVersion: SPELSERVERN, lasVersionensDealer: SPELSERVERN, lasSpelnamn: MED_BEVIS,
  arSpeladress: REN, lasSpeladress: REN, lasSpeltyp: REN, speladress: REN, provaBolagslista: REN, provaBolagslobby: REN,
  PubliceringsFel: 'felklassen',
};
/** Skriver aldrig en rad i journalen. Alla andra med en rad ska göra det. */
const LASER_BARA = [
  'lasAnvandning', 'lasBolagetsSpel', 'lasChefensSpel', 'lasSpelMedScen', 'lasTilldelade', 'provaBolagsborttagning', 'provaBorttagning',
];

const mapp = new URL('./', import.meta.url);
const radfiler = readdirSync(new URL('rader/', mapp)).sort();
const rader = (await Promise.all(radfiler.map(async (fil) =>
  ((await import(new URL(`rader/${fil}`, mapp).href)) as { RADER: readonly Behorighetsrad[] }).RADER))).flat();
/** Det som står före ett komma i radens namn är funktionen. */
const funktion = ({ namn }: Behorighetsrad): string => namn.split(',')[0]!;

const funktioner = Object.entries(dorren).filter(([, varde]) => typeof varde === 'function');
const tarAktor = (varde: unknown): boolean => /^[^{]*?\([^)]*\baktor\b/.test(String(varde));

test('varje funktion i dörren har en rad eller ett skäl, aldrig båda', () => {
  const medRad = new Set(rader.map(funktion));
  assert.deepEqual([...medRad, ...Object.keys(UTAN_RAD)].sort(), funktioner.map(([namn]) => namn).sort());
});

test('den som tar en aktör har en rad, och bara den', () => {
  const medRad = new Set(rader.map(funktion));
  for (const [namn, varde] of funktioner) assert.equal(tarAktor(varde), medRad.has(namn), namn);
});

test('bara läsningarna saknar en rad i journalen', () => {
  const tysta = new Set(rader.filter(({ handling }) => handling === null).map(funktion));
  assert.deepEqual([...tysta].sort(), LASER_BARA);
});

test('varje fil med rader körs av ett prov, också mot en spärrad journal när den skriver', async () => {
  const proven = readdirSync(mapp).filter((fil) => fil.endsWith('.test.ts') && fil !== 'behorighet.test.ts')
    .map((fil) => readFileSync(new URL(fil, mapp), 'utf8'));
  for (const fil of radfiler) {
    const { RADER } = (await import(new URL(`rader/${fil}`, mapp).href)) as { RADER: readonly Behorighetsrad[] };
    const importen = new RegExp(`import \\{[^}]*\\bRADER\\b[^}]*\\} from '\\./rader/${fil.replace('.', '\\.')}'`);
    const kor = proven.filter((text) => importen.test(text)).join('\n');
    assert.match(kor, /\bprovaRader\([^;]*\bRADER\)/, `${fil} körs inte med provaRader`);
    if (RADER.some(({ handling }) => handling !== null)) {
      assert.match(kor, /\bprovaJournalfel\([^;]*\bRADER\)/, `${fil} körs inte med provaJournalfel`);
    }
  }
});
