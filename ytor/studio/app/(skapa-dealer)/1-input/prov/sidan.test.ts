// Steg 1 som sidan ritas av servern, med en påhittad databas som bara kan frågan om personerna.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rad, Tx } from '@scout/grund-databas';
import { oppnaSida } from '../../../../prov/rita.ts';

const NAMN = 'Provperson A';
const [ENA, ANDRA, RADERAD] = ['00000000-0000-4000-8000-0000001a2b3c', '00000000-0000-4000-8000-0000004d5e6f', '00000000-0000-4000-8000-000000777777'];

const databasen = (personer: readonly object[]): Tx => ({
  lage: 'las',
  async query<R extends Rad>(sql: string) {
    assert.match(sql, /FROM studio\.persons p ORDER BY/, 'okänd fråga');
    return { rows: personer as unknown as R[], rowCount: personer.length, command: 'SELECT' };
  },
}) as Tx;
/** Det som syns på varje kort, utan märkning. */
const korten = (html: string): string[] =>
  /<ul aria-label="Personer"[^>]*>(.*?)<\/ul>/s.exec(html)![1]!.split('</li>').slice(0, -1).map((kort) => kort.replaceAll(/<[^>]+>/g, ' ').replaceAll(/\s+/g, ' ').trim());

test('två personer som heter lika går att skilja åt på korten, och en raderad visar inget mer än förut', async () => {
  const person = { label: NAMN, status: 'active', bevis: false };
  const oppna = await oppnaSida(new URL('../page.tsx', import.meta.url), databasen([
    { id: ENA, ...person }, { id: ANDRA, ...person }, { id: RADERAD, label: 'Raderad', status: 'erased', bevis: null },
  ]));
  const { html } = await oppna('');
  const [ena, andra, raderad] = korten(html) as [string, string, string];
  assert.notEqual(ena, andra);
  assert.match(ena, /^Provperson A Beteckning 1A2B3C Bevis saknas /);
  assert.match(andra, /^Provperson A Beteckning 4D5E6F Bevis saknas /);
  assert.equal(raderad, 'Raderad person Raderad Allt om personen är borttaget.');
  // Skärmläsaren får beteckningen med varje knapp som gäller personen.
  const beskrivna = [...html.matchAll(/<button[^>]*aria-describedby="([^"]*)"[^>]*>(?:Lämna beviset|Ta tillbaka samtycket|Radera allt om personen)</g)].map(([, idn]) => idn!.split(' '));
  assert.equal(beskrivna.length, 6);
  for (const idn of beskrivna) assert.ok(idn.some((id) => new RegExp(`id="${id}"[^>]*>Beteckning `).test(html)), idn.join(' '));
});
