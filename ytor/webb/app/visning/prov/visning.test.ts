import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { start } from '../../../texter/visning/start.ts';

const WEBBEN = join(import.meta.dirname, '../../..');
/** Koden utan sina rena typimporter: de finns inte kvar när den körs. En import som också hämtar ett värde står kvar. */
const utanTyper = (kod: string) => kod.replaceAll(/^[ \t]*import\s+type\s+(?:\{[^{}]*\}|\*\s+as\s+\w+|\w+)\s+from\s*['"][^'"]+['"];?/gm, '');
const las = (fil: string) => utanTyper(readFileSync(join(WEBBEN, fil), 'utf8'));
// Ramen ritas runt varje sida i visningen: rotens layout och sidorna för saknat, nekat och fel. Namnen är Nexts, samma som i verktyg/form.ts.
const RAMNAMN = /^(?:layout|template|loading|default|error|global-error|not-found|global-not-found|forbidden|unauthorized)\.tsx?$/;
const ram = readdirSync(join(WEBBEN, 'app'))
  .filter((fil) => RAMNAMN.test(fil))
  .map((fil) => `app/${fil}`);
const egna = ['app/visning', 'texter/visning']
  .flatMap((mapp) => readdirSync(join(WEBBEN, mapp), { recursive: true, encoding: 'utf8' }).map((fil) => `${mapp}/${fil.replaceAll('\\', '/')}`))
  .filter((fil) => /\.tsx?$/.test(fil) && !fil.includes('/prov/'))
  // Bordsbilden är en öppen del som entrén delar.
  .concat(ram, 'delar/bordsbild.tsx');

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
// Vägar till en annan fil som medImporter inte ser. De får inte finnas, för då följs filen inte.
const OSEDD = /\bimport\s*\((?!\s*['"])|\brequire\s*\(|\bnew\s+URL\s*\([^)]*import\.meta/g;

test('visningen läser inte kärnan, anropar inte nätet och sparar inget', () => {
  assert.ok(filer.includes('app/visning/layout.tsx') && filer.some((fil) => fil.startsWith('app/visning/studio/')), 'hittar inte visningens filer');
  assert.ok(filer.includes('delar/scenbild.tsx') && filer.includes('delar/osparat.ts'), 'följer inte importerna in i delar/');
  for (const fil of ['app/layout.tsx', 'app/not-found.tsx', 'app/forbidden.tsx', 'app/error.tsx']) assert.ok(ram.includes(fil), `hittar inte ramfilen ${fil}`);
  assert.ok(RAMNAMN.test('template.tsx') && !RAMNAMN.test('page.tsx'));
  for (const fil of ['delar/sidsprak.tsx', 'delar/beskedsida.tsx', 'texter/sprak.ts']) assert.ok(filer.includes(fil), `följer inte ramen till ${fil}`);
  assert.deepEqual(filer.flatMap((fil) => (las(fil).match(FORBJUDET) ?? []).map((traff) => `${fil}: ${traff}`)), []);
  assert.deepEqual(filer.flatMap((fil) => (las(fil).match(OSEDD) ?? []).map((traff) => `${fil}: ${traff}`)), []);
  // Spelarens huvud läser kärnan, också genom det som det i sin tur läser.
  for (const fil of ['delar/spelare.ts', 'sidor.ts']) assert.notEqual(las(fil).match(FORBJUDET), null, fil);
  assert.ok(medImporter(['delar/spelarhuvud.tsx']).includes('sidor.ts'), 'följer inte importerna i flera led');
  for (const rad of ["from '@scout/grund-konton'", "await fetch('/api')", 'window.localStorage', "from 'node:fs'"]) {
    assert.notEqual(rad.match(FORBJUDET), null, rad);
  }
  for (const rad of ['import(`./x.ts`)', "import(/* sen */ './x.ts')", "require('./x.ts')", "new URL('./x.ts', import.meta.url)"]) {
    assert.notEqual(rad.match(OSEDD), null, rad);
  }
  for (const rad of ["import('./x.ts')", "import(\n  './x.ts'\n)", "import ( './x.ts' )", 'new URL(lank.href, har)', "type A = typeof import('./x.ts')"]) {
    assert.equal(rad.match(OSEDD), null, rad);
  }
  // En ren typimport räknas inte, men en import som också hämtar ett värde gör det, också på raden efter en typimport utan semikolon.
  assert.equal(utanTyper("import type { A } from '@scout/grund-konton';").match(FORBJUDET), null);
  for (const rad of [
    "import { type A, b } from '@scout/grund-konton';",
    "import type { A } from './a.ts'\nimport { b } from '@scout/grund-konton';",
    "/*\nimport type { gammal\n*/\nimport { b } from '@scout/grund-konton';",
  ]) {
    assert.notEqual(utanTyper(rad).match(FORBJUDET), null, rad);
  }
});

test('bandet Exempel står på varje sida', () => {
  const layout = las('app/visning/layout.tsx').replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  for (const del of ['{start.exempel}', '{start.besked}', '{children}', 'href="/visning"']) assert.ok(layout.includes(del), `layouten saknar ${del}`);
  assert.equal(start.exempel, 'Exempel');
  assert.match(start.besked, /påhittade.*inget sparas/);
});
