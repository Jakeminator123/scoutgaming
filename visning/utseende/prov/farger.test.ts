import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const mapp = new URL('../', import.meta.url);
const stil = readFileSync(new URL('stil.css', mapp), 'utf8');
const farger = new Map([...stil.matchAll(/--color-([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((traff) => [traff[1], traff[2]]));
const YTOR = ['bakgrund', 'yta', 'upphojd'];

/** Ljusheten enligt WCAG 2.2. */
function ljushet(namn: string): number {
  const farg = farger.get(namn);
  assert.ok(farg, `stil.css saknar --color-${namn}`);
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((plats) => {
    const del = Number.parseInt(farg.slice(plats, plats + 2), 16) / 255;
    return del <= 0.04045 ? del / 12.92 : ((del + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function provaKontrast(framfor: string, bakom: string, minst: number): void {
  const [ljus = 0, mork = 0] = [ljushet(framfor), ljushet(bakom)].sort((a, b) => b - a);
  const kontrast = (ljus + 0.05) / (mork + 0.05);
  assert.ok(kontrast >= minst, `${framfor} på ${bakom}: ${kontrast.toFixed(2)}:1, minst ${minst}:1`);
}

test('text når 4,5:1 på alla ytor', () => {
  for (const text of ['skrift', 'svag', 'accent', 'godkant', 'varning', 'fel']) {
    for (const yta of [...YTOR, 'dampad']) provaKontrast(text, yta, 4.5);
  }
  provaKontrast('pa-accent', 'accent', 4.5);
});

test('fältets kant och fokus når 3:1 på alla ytor', () => {
  const fokus = stil.match(/\n:focus-visible \{\s*outline: 2px solid var\(--color-([a-z-]+)\)/)?.[1];
  assert.ok(fokus, 'stil.css saknar fokus');
  for (const kant of ['faltkant', fokus]) {
    for (const yta of YTOR) provaKontrast(kant, yta, 3);
  }
});

test('med tvingade färger väger det valdas ram mindre än fokus', () => {
  const tvingade = stil.slice(stil.indexOf('@media (forced-colors: active)'));
  assert.match(tvingade, /^ {2}:where\(\s*\[aria-current\][^{]*\) \{[^}]*\}\s*:focus-visible \{/m);
});

test('med tvingade färger har det markerade i rullistan en ram', () => {
  const tvingade = stil.slice(stil.indexOf('@media (forced-colors: active)'));
  assert.match(tvingade, /^ {2}:where\([^{]*\[data-highlighted\][^{]*\) \{\s*outline: 2px solid Highlight;/m);
});

test('ingen komponent skriver en färg direkt', () => {
  const filer = readdirSync(mapp).filter((namn) => namn.endsWith('.tsx'));
  assert.ok(filer.length > 0, 'hittade inga komponenter');
  const direkt = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(|\b(?:white|black)\b/gi;
  const brott = filer.flatMap((namn) =>
    [...readFileSync(new URL(namn, mapp), 'utf8').matchAll(direkt)].map((traff) => `${namn}: ${traff[0]}`),
  );
  assert.deepEqual(brott, []);
});
