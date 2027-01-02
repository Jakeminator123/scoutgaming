import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { SIDOR } from '../../../sidor.ts';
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
  .concat(ram);

const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g;
/** Sidans skydd läser kärnan åt alla sidor. Därför följs det inte, men visningen får bara oppenSida därifrån. */
const SKYDDET = 'sida.ts';
const BARA_OPPEN = /import\s*\{\s*oppenSida\s*\}\s*from\s*'(?:\.\.\/)+sida\.ts'/g;
/** Logga ut på Du har inte tillgång, och listan som avgör om knappen visas. Bara en skyddad sida leder dit, och provet längre ned kräver det. */
const NEKAD = 'app/forbidden.tsx';
const UTLOGGNINGEN = 'delar/utloggning.tsx';
/** Känner igen adressen mot listan. Filen följs som alla andra. Listan läser kärnan: bara den nekade får nå den. */
const IGENKANNING = 'adress.ts';
const LISTAN = 'sidor.ts';

/** Filerna och allt i webben som de läser, i alla led. Bara sida.ts följs inte, och det som bara den nekade ser. */
function medImporter(fran: readonly string[], lasFil: (fil: string) => string = las): string[] {
  const alla = new Set(fran);
  for (const fil of alla) {
    for (const [, till = ''] of lasFil(fil).matchAll(IMPORT)) {
      const mal = posix.join(posix.dirname(fil), till);
      if (mal === SKYDDET || (fil === NEKAD && mal === UTLOGGNINGEN) || (fil === IGENKANNING && mal === LISTAN)) continue;
      alla.add(mal);
      if (mal === IGENKANNING && fil !== NEKAD) alla.add(LISTAN);
    }
  }
  return [...alla];
}
const filer = medImporter(egna);

// Visningen är öppen för alla: den får varken läsa kärnan, anropa nätet eller spara något.
const FORBJUDET =
  /@scout\/(?!visning-(?:utseende|uppslag|salong)\b)[\w-]+|\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|cookies?|caches)\b|\bnode:|\bprocess\.env\b|<form[^>]*\baction=/g;
/** Rummet bakom sidorna ligger i två paket. De följs inte som webbens filer, så allt i dem prövas. Därifrån når man bara bordens mått. */
const RUMMET = ['visning/uppslag', 'visning/salong'];
const BORDEN = /@scout\/innehall-bord\b/g;
// Vägar till en annan fil som medImporter inte ser. De får inte finnas, för då följs filen inte.
const OSEDD = /\bimport\s*\((?!\s*['"])|\brequire\s*\(|\bnew\s+URL\s*\([^)]*import\.meta/g;

/** Det förbjudna i filerna och i allt som de når. */
const brotten = (fran: readonly string[], lasFil: (fil: string) => string = las): string[] =>
  medImporter(fran, lasFil).flatMap((fil) => {
    const kod = lasFil(fil);
    const mer = [...kod.replaceAll(BARA_OPPEN, '').matchAll(IMPORT)].some(([, till = '']) => posix.join(posix.dirname(fil), till) === SKYDDET);
    return [...(kod.match(FORBJUDET) ?? []).map((traff) => `${fil}: ${traff}`), ...(mer ? [`${fil}: läser mer än oppenSida ur ${SKYDDET}`] : [])];
  });

test('visningen läser inte kärnan, anropar inte nätet och sparar inget', () => {
  assert.ok(filer.includes('app/visning/layout.tsx') && filer.some((fil) => fil.startsWith('app/visning/studio/')), 'hittar inte visningens filer');
  assert.ok(filer.includes('delar/scenbild.tsx') && filer.includes('delar/osparat.ts'), 'följer inte importerna in i delar/');
  for (const fil of ['app/layout.tsx', 'app/not-found.tsx', 'app/forbidden.tsx', 'app/error.tsx']) assert.ok(ram.includes(fil), `hittar inte ramfilen ${fil}`);
  assert.ok(RAMNAMN.test('template.tsx') && !RAMNAMN.test('page.tsx'));
  for (const fil of ['delar/sidsprak.tsx', 'delar/beskedsida.tsx', 'texter/sprak.ts']) assert.ok(filer.includes(fil), `följer inte ramen till ${fil}`);
  assert.deepEqual(brotten(egna), []);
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

test('rummet bakom sidorna läser inte heller kärnan, anropar inte nätet och sparar inget', () => {
  for (const mapp of RUMMET) {
    const filerna = readdirSync(join(WEBBEN, '../..', mapp), { recursive: true, encoding: 'utf8' })
      .filter((fil) => /\.tsx?$/.test(fil) && !/(?:^|[/\\])(?:prov|node_modules)[/\\]/.test(fil));
    assert.ok(filerna.includes('index.ts') && filerna.length > 5, `hittar inte filerna i ${mapp}`);
    for (const fil of filerna) assert.deepEqual(las(`../../${mapp}/${fil}`).replaceAll(BORDEN, '').match(FORBJUDET) ?? [], [], `${mapp}/${fil}`);
  }
});

test('en fil i visningen som når anropen, utloggningen eller sidans skydd fälls, också genom en annan fil', () => {
  const sida = 'app/visning/studio/page.tsx';
  const brottMed = (kod: string, extra: Record<string, string> = {}) =>
    brotten(egna, (fil) => utanTyper(fil === sida ? `${las(fil)}\n${kod}` : (extra[fil] ?? las(fil))));
  assert.match(brottMed("import { skicka } from '../../../delar/skicka.ts';").join(), /delar\/skicka\.ts: fetch/);
  assert.match(brottMed("export { skicka } from '../../../delar/skicka.ts';").join(), /delar\/skicka\.ts: fetch/);
  assert.match(brottMed("const del = await import('../../../delar/skicka.ts');").join(), /delar\/skicka\.ts: fetch/);
  assert.match(brottMed("import { Utloggning } from '../../../delar/utloggning.tsx';").join(), /delar\/skicka\.ts: fetch/);
  assert.match(brottMed("import { Skal } from '../../../delar/skal.tsx';").join(), /delar\/skicka\.ts: fetch/);
  assert.match(
    brottMed("import { x } from '../../../delar/mellan.ts';", { 'delar/mellan.ts': "import { Skal } from './skal.tsx';" }).join(),
    /delar\/skicka\.ts: fetch/,
  );
  assert.match(brottMed("import { app } from '../../../miljo.ts';").join(), /miljo\.ts: @scout\/grund-/);
  assert.match(brottMed("import { skyddadSida } from '../../../sida.ts';").join(), /mer än oppenSida/);
  assert.match(brottMed("import { oppenSida, inloggade } from '../../../sida.ts';").join(), /mer än oppenSida/);
  // Listan över sidor läser kärnan. Bara den nekade får nå den, och ett anrop i filen däremellan syns ändå.
  assert.match(brottMed("import { hittaSida } from '../../../adress.ts';").join(), /sidor\.ts: @scout\/grund-/);
  assert.match(brottMed('', { 'adress.ts': `${las('adress.ts')}\nexport const w = () => fetch('/api/x');` }).join(), /^adress\.ts: fetch$/);
  assert.deepEqual(brottMed("import type { Utfall } from '../../../delar/skicka.ts';"), []);
});

test('Logga ut på Du har inte tillgång visas bara på en skyddad sida, och varje sida i visningen är öppen', () => {
  assert.match(las(NEKAD), /\{skydd === 'oppen' \? null : <Utloggning /);
  // En adress som inte står i listan räknas som öppen.
  assert.match(las(NEKAD), /\?\.rad\.skydd \?\? 'oppen';/);
  const visningens = SIDOR.filter(({ vag }) => vag === '/visning' || vag.startsWith('/visning/'));
  assert.ok(visningens.length > 0);
  for (const { vag, skydd } of visningens) assert.equal(skydd, 'oppen', vag);
  // Undantaget gäller bara den filen. Från en annan fäller samma import.
  assert.match(brotten(['app/not-found.tsx'], (fil) => (fil === 'app/not-found.tsx' ? las(NEKAD) : las(fil))).join(), /delar\/skicka\.ts: fetch/);
});

test('bandet Exempel står på varje sida', () => {
  const layout = las('app/visning/layout.tsx').replaceAll(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  for (const del of ['{start.exempel}', '{start.besked}', '{children}', 'href="/visning"']) assert.ok(layout.includes(del), `layouten saknar ${del}`);
  assert.equal(start.exempel, 'Exempel');
  assert.match(start.besked, /påhittade.*inget sparas/);
});
