// Rörelserna i stil.css: namnen, och reglerna som gör att en rörelse aldrig ändrar vad sidan säger.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const stil = readFileSync(new URL('../stil.css', import.meta.url), 'utf8');
const RORELSER = [...stil.matchAll(/^ {2}--animate-([a-z-]+): ([a-z-]+) (\d+)ms ([^;]+);/gm)].map(([, namn = '', bild = '', tid = '', resten = '']) => ({
  namn,
  bild,
  tid: Number(tid),
  resten,
}));
/** Nyckelbilderna under sitt namn, med stegen: from, eller en andel. */
const BILDER = new Map([...stil.matchAll(/^ {2}@keyframes ([a-z-]+) \{\n([\s\S]*?)\n {2}\}$/gm)].map(([, namn = '', steg = '']) => [namn, steg]));
const kurvor = new Set([...stil.matchAll(/^ {2}--ease-([a-z]+): cubic-bezier\(/gm)].map(([, namn]) => `var(--ease-${namn})`));
/** Klassen som den står i stil.css, från @utility till blockets slut. */
const klass = (namn: string): string => stil.match(new RegExp(`^@utility ${namn} \\{\\n[\\s\\S]*?\\n\\}$`, 'm'))?.[0] ?? '';

test('det finns tio rörelser, och var och en har en bild, en tid och en kurva', () => {
  assert.equal(stil.match(/^\s*--animate-/gm)?.length, RORELSER.length, 'en rörelse har en annan form än de andra');
  assert.deepEqual(
    RORELSER.map(({ namn }) => namn),
    ['tona-in', 'fram', 'upp-in', 'poppa-in', 'sida-in', 'studs-in', 'skaka', 'puls', 'skimmer', 'svep'],
  );
  assert.deepEqual(kurvor, new Set(['var(--ease-ut)', 'var(--ease-studs)']));
  for (const { namn, bild, tid, resten } of RORELSER) {
    assert.ok(BILDER.has(bild), `${namn}: nyckelbilderna ${bild} finns inte i stil.css`);
    assert.ok(tid >= 100 && tid <= 2000, `${namn}: ${tid} ms`);
    const [kurva = ''] = resten.split(' ');
    assert.ok(['ease-out', 'ease-in-out', 'linear'].includes(kurva) || kurvor.has(kurva), `${namn}: kurvan ${kurva} har inget namn i stil.css`);
  }
  assert.deepEqual([...BILDER.keys()].filter((bild) => !RORELSER.some((en) => en.bild === bild)), [], 'nyckelbilder som ingen rörelse använder');
});

test('ingen rörelse har ett slut, så en avbruten rörelse ändrar ingenting', () => {
  for (const [namn, steg] of BILDER) {
    const lagen = [...steg.matchAll(/^ {4}(\S+) \{$/gm)].map(([, lage]) => lage);
    assert.ok(lagen.length > 0, namn);
    for (const lage of lagen) assert.match(lage ?? '', /^(?:from|[1-9]\d?%)$/, `${namn} har läget ${lage}`);
  }
});

test('en rörelse flyttar, tonar eller skalar, och räknar aldrig upp ett tal', () => {
  const far = new Set(['opacity', 'translate', 'scale', 'background-position', 'top']);
  for (const [namn, steg] of BILDER) {
    for (const [, egenskap = ''] of steg.matchAll(/^ {6}([a-z-]+):/gm)) assert.ok(far.has(egenskap), `${namn} ändrar ${egenskap}`);
  }
  // Ett tal som räknas upp i CSS kräver en egen egenskap eller en räknare.
  assert.doesNotMatch(stil, /@property|counter-(?:reset|set|increment)/);
});

test('med mindre rörelse står allt på plats genast, också det som annars går runt', () => {
  const stilla = stil.match(/^@media \(prefers-reduced-motion: reduce\) \{\n[\s\S]*?\n\}$/m)?.[0] ?? '';
  for (const rad of ['animation-duration: 0.01ms !important;', 'animation-delay: 0s !important;', 'animation-iteration-count: 1 !important;', 'transition-duration: 0.01ms !important;']) {
    assert.ok(stilla.includes(rad), `regeln för mindre rörelse saknar ${rad}`);
  }
  assert.match(stilla, /^ {2}\*,\n {2}::before,\n {2}::after \{$/m, 'regeln gäller inte allt');
  assert.ok(RORELSER.some(({ resten }) => resten.includes('infinite')));
});

test('med tvingade färger har det som en rörelse ritar med färg en ersättning', () => {
  // Bakgrunder och skuggor försvinner. De andra rörelserna flyttar, tonar eller skalar något som redan syns.
  assert.match(klass('skimmer'), /@media \(forced-colors: active\) \{\s*outline: 1px solid GrayText;/);
  assert.match(klass('svep'), /@media \(forced-colors: active\) \{\s*background-color: Highlight;/);
  for (const namn of ['skimmer', 'svep']) assert.ok(klass(namn).includes(`animation: var(--animate-${namn});`), namn);
});
