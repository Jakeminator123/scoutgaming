import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { ID } from './id.ts';
import { fixturrader } from './innehall.ts';

// All text i fixturen. En ny beteckning läggs till här för hand, så att någon ser att den är neutral:
// inga personer, inga riktiga bolag och inga riktiga filer.
const BETECKNINGAR = {
  bolag: ['Bolag A', 'Bolag B', 'Bolag C', 'bolag-a', 'bolag-b', 'bolag-c'],
  konton: [
    'Scout administratör', 'Administratör A', 'Administratör B', 'Läsare A', 'Läsare B', 'Avstängd medlem A',
    'Spelare Scout 1', 'Spelare Scout 2', 'Spelare A1', 'Spelare A2', 'Spelare B1', 'Spelare B2', 'Spelare C1', 'Spelare C2',
    'scout-admin', 'a-admin', 'b-admin', 'a-lasare', 'b-lasare', 'a-avstangd',
    'spelare-scout-1', 'spelare-scout-2', 'spelare-a1', 'spelare-a2', 'spelare-b1', 'spelare-b2', 'spelare-c1', 'spelare-c2',
  ],
  spel: ['Spel A1', 'Spel A2', 'Spel A3', 'Spel B1', 'spel-a1', 'spel-a2', 'spel-a3', 'spel-b1'],
  studio: [
    'rigg-1', 'Dealer 1', 'Dealer 2', 'dealer-1', 'dealer-2', 'hand-1', 'kod-1', 'Vila', 'vila', 'vila-1', 'Kort 1', 'kort-1', 'Standard 1', 'ge-kort',
    'Bord 1', 'halvcirkel', '#0f5540', '#e9dcb4', '#5a5f63', 'Sko 1', 'Slask 1', 'Stol 1', 'kamera-1', 'Bakgrund 1', 'Bakgrund 2', 'licens-1', 'källa-1',
    'scen-1', 'scen-2',
    // Versionerna av måtten och av kortens platser. De byts när ett nytt bord tas in.
    MATT.version, PLATSVERSION,
  ],
  filer: [
    'prov/rigg-1.json', 'prov/vila.json', 'prov/kort-1.json', 'prov/stol-1.glb', 'prov/scen-1.webp', 'prov/scen-2.webp',
    'prov/bakgrund-1.webp', 'prov/bakgrund-2.webp',
    ...['dealer-1', 'dealer-2'].flatMap((dealer) => ['tung', 'dator', 'telefon', 'vila', 'kort-1'].map((fil) => `prov/${dealer}/${fil}.glb`)),
  ],
  varden: [
    'SEK', 'EUR', 'sv', 'en', 'admin', 'operator', 'player', 'member', 'name', 'active', 'suspended', 'start_credit',
    'blob', 'public', 'repo', 'rigg', 'dockor', 'rorelser', 'bakgrunder', 'bord', 'scener',
    'model/gltf-binary', 'application/json', 'image/webp', 'ready', 'approved', 'drawn', 'cleared',
    'docka', 'sko', 'slask', 'stol', 'rum',
    'blackjack', 'live', 'paused', 'removed', 'current', 'previous', 'casual', 'prive', 'open', 'null',
  ],
};

const UUID = /^00000000-0000-4000-8000-[0-9a-f]{12}$/;
const MASKINTEXT = /^(?:[0-9a-f]{64}|start_credit:[0-9a-f-]{36}|\d{4}-\d\d-\d\dT[\d:.]+Z)$/;

function* texter(varde: unknown): Generator<string> {
  if (typeof varde === 'string') yield varde;
  else if (typeof varde === 'object' && varde !== null) for (const del of Object.values(varde)) yield* texter(del);
}

test('varje beteckning står i listan, och inget annat', () => {
  const alla = [...texter(fixturrader({ salt: '', hash: '' }).map(({ rader }) => rader))];
  const funna = new Set(alla.filter((text) => text !== '' && !UUID.test(text) && !MASKINTEXT.test(text)));
  assert.deepEqual([...funna].sort(), Object.values(BETECKNINGAR).flat().sort());
});

test('varje id är fast och används av en enda sak', () => {
  const ider = [...texter(ID)];
  assert.equal(new Set(ider).size, ider.length);
  for (const id of ider) assert.match(id, UUID);
  const egna = fixturrader({ salt: '', hash: '' })
    // Spelarens id är kontots id.
    .filter(({ tabell }) => tabell !== 'play.players')
    .flatMap(({ rader }) => rader.flatMap((rad) => ('id' in rad ? [rad.id] : [])));
  assert.equal(new Set(egna).size, egna.length);
});
