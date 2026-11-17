import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Kevin 17 Nov (o1794935293820): a phone held sideways must be able to bet, in blackjack and in roulette.
const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');

test('blackjack: the sideways-phone layout loads after the other stylesheets and only for short touch screens lying down', () => {
  const html = read('index.html');
  const links = [...html.matchAll(/<link rel="stylesheet" href="\/([^"]+)"/g)].map((m) => m[1]);
  assert.equal(links.at(-1), 'phone-landscape.css', 'loaded last, so it wins over style.css, game-design.css and desk.css');
  const css = read('phone-landscape.css');
  const media = css.match(/@media ([^{]+)\{/g) ?? [];
  assert.equal(media.length, 1);
  assert.match(media[0], /\(orientation: landscape\)/);
  assert.match(media[0], /\(max-height: 500px\)/);
  assert.match(media[0], /\(pointer: coarse\)/);
  // the game panel stands beside the table (not over its boxes), and never in the desktop table (html.desk)
  assert.match(css, /\.game-dock \{[^}]*left: calc\(100% \+ var\(--lp-gap\)\)/);
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[^{]*\{/, '');
  const rules = body.match(/[^{}]+\{/g).map((r) => r.trim());
  assert.ok(rules.length >= 5);
  for (const rule of rules) assert.match(rule, /^html:not\(\.desk\)/, rule);
});

test('roulette: the desktop view never lets a phone widen the page (the table stayed off screen sideways)', () => {
  const meta = read('roulette/index.html').match(/<meta name="viewport" content="([^"]+)"/)[1];
  assert.match(meta, /width=device-width/);
  assert.match(meta, /minimum-scale=1/);
});
