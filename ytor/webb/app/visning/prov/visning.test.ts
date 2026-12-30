import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { start } from '../../../texter/visning/start.ts';

const WEBBEN = join(import.meta.dirname, '../../..');
const las = (fil: string) => readFileSync(join(WEBBEN, fil), 'utf8');
const egna = ['app/visning', 'texter/visning']
  .flatMap((mapp) => readdirSync(join(WEBBEN, mapp), { recursive: true, encoding: 'utf8' }).map((fil) => `${mapp}/${fil.replaceAll('\\', '/')}`))
  .filter((fil) => /\.tsx?$/.test(fil) && !fil.includes('/prov/'));

/** Filerna och allt i webben som de läser, i alla led. Bara sida.ts följs inte: den är sidornas skydd och läser kärnan. */
function medImporter(fran: readonly string[]): string[] {
  const alla = new Set(fran);
  for (const fil of alla) {
    for (const [, till = ''] of las(fil).matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
      const mal = posix.join(posix.dirname(fil), till);
      if (mal !== 'sida.ts') alla.add(mal);
    }
  }
  return [...alla];
}
const filer = medImporter(egna);

// Visningen är öppen för alla: den får varken läsa kärnan, anropa nätet eller spara något.
const FORBJUDET =
  /@scout\/(?!visning-utseende\b)[\w-]+|\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|cookies?|caches)\b|\bnode:|\bprocess\.env\b|<form[^>]*\baction=/g;

test('visningen läser inte kärnan, anropar inte nätet och sparar inget', () => {
  assert.ok(filer.includes('app/visning/layout.tsx') && filer.some((fil) => fil.startsWith('app/visning/studio/')), 'hittar inte visningens filer');
  assert.ok(filer.includes('delar/scenbild.tsx') && filer.includes('delar/osparat.ts'), 'följer inte importerna in i delar/');
  assert.deepEqual(filer.flatMap((fil) => (las(fil).match(FORBJUDET) ?? []).map((traff) => `${fil}: ${traff}`)), []);
  // Spelarens huvud läser kärnan, också genom det som det i sin tur läser.
  for (const fil of ['delar/spelare.ts', 'sidor.ts']) assert.match(las(fil), FORBJUDET, fil);
  assert.ok(medImporter(['delar/spelarhuvud.tsx']).includes('sidor.ts'), 'följer inte importerna i flera led');
  for (const rad of ["from '@scout/grund-konton'", "await fetch('/api')", 'window.localStorage', "from 'node:fs'"]) {
    assert.notEqual(rad.match(FORBJUDET), null, rad);
  }
});

test('bandet Exempel står på varje sida', () => {
  const layout = las('app/visning/layout.tsx').replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  for (const del of ['{start.exempel}', '{start.besked}', '{children}', 'href="/visning"']) assert.ok(layout.includes(del), `layouten saknar ${del}`);
  assert.equal(start.exempel, 'Exempel');
  assert.match(start.besked, /påhittade.*inget sparas/);
});
