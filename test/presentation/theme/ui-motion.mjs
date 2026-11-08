import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// The shared motion layer (packages/ui/motion.css, reveal.mjs): it reads the colours of tokens.css and
// adds only motion tokens of its own, it switches movement off under prefers-reduced-motion, and the
// reveal helper is safe where there is no window (Next's server render, tests).
const ui = new URL('../../../packages/ui/', import.meta.url);
const read = name => readFile(new URL(name, ui), 'utf8');
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');
const defined = css => new Set([...stripComments(css).matchAll(/(--sg-[\w-]+)\s*:/g)].map(match => match[1]));
const used = css => new Set([...stripComments(css).matchAll(/var\(\s*(--sg-[\w-]+)/g)].map(match => match[1]));
// The block a top-level at-rule opens, up to its matching brace.
function block(css, opener) {
  const start = css.indexOf(opener);
  if (start < 0) return null;
  let depth = 0;
  for (let index = css.indexOf('{', start); index < css.length; index += 1) {
    if (css[index] === '{') depth += 1;
    else if (css[index] === '}' && --depth === 0) return css.slice(start, index + 1);
  }
  return null;
}

test('motion.css reads only --sg-* tokens that tokens.css or the motion layer defines', async () => {
  const tokens = defined(await read('tokens.css')), motion = await read('motion.css'), own = defined(motion);
  for (const name of used(motion)) assert.ok(tokens.has(name) || own.has(name), `${name} has no value in tokens.css or motion.css`);
  // The motion layer gives no colour token a new value; its own names are motion, shine, lift and hooks.
  for (const name of own) {
    assert.ok(!tokens.has(name), `${name} is a tokens.css token and gets its value there`);
    assert.match(name, /^--sg-(?:ease|dur|stagger|reveal|lift|shine|shadow-lift|flip|link)(?:-|$)/, `${name} is a motion token`);
  }
  // No literal colours outside the tokens: every colour comes from a --sg-* value.
  assert.doesNotMatch(stripComments(motion), /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i, 'motion.css has no literal colours');
});

test('reduced motion turns off flipping, sliding, lifting and the shine', async () => {
  const motion = stripComments(await read('motion.css'));
  const reduced = block(motion, '@media (prefers-reduced-motion: reduce)');
  assert.ok(reduced, 'motion.css has a prefers-reduced-motion: reduce block');
  for (const selector of ['.sg-flip__card', '.sg-lift', '.sg-reveal', '.sg-stagger', '.sg-shine::after', '.sg-flip__back::after'])
    assert.ok(reduced.includes(selector), `reduced motion covers ${selector}`);
  assert.match(reduced, /transform:\s*none\s*!important/);
  assert.match(reduced, /animation:\s*none\s*!important/);
  // The scroll-bound fallback runs only when movement is allowed.
  assert.ok(block(motion, '@media (prefers-reduced-motion: no-preference)')?.includes('animation-timeline: view()'));
  // The layer never hides the focus ring: no outline rules at all.
  assert.doesNotMatch(motion, /outline\s*:/);
});

test('motion.css animates only transform and opacity, apart from the underline and the text shine', async () => {
  const motion = stripComments(await read('motion.css'));
  for (const [, list] of motion.matchAll(/transition:\s*([^;]+);/g)) {
    if (list.trim() === 'none') continue;
    for (const part of list.split(/,(?![^(]*\))/)) {
      const property = part.trim().split(/\s+/)[0];
      assert.ok(['transform', 'opacity', 'color', 'background-color', 'border-color', 'background-size'].includes(property), `transition of ${property}`);
    }
  }
  const keyframes = [...motion.matchAll(/@keyframes\s+([\w-]+)\s*\{([\s\S]*?\})\s*\}/g)];
  assert.deepEqual(keyframes.map(([, name]) => name).sort(), ['sg-reveal-in', 'sg-shine-sweep', 'sg-shine-text']);
  for (const [, name, body] of keyframes) {
    for (const [, property] of body.matchAll(/([\w-]+)\s*:/g))
      assert.ok(['transform', 'opacity', ...(name === 'sg-shine-text' ? ['background-position'] : [])].includes(property), `@keyframes ${name} animates ${property}`);
  }
});

test('reveal.mjs does nothing without window and tolerates repeated calls', async () => {
  assert.equal(globalThis.window, undefined);
  const { revealOnScroll, revealReadyClass, revealedClass } = await import('../../../packages/ui/reveal.mjs');
  assert.doesNotThrow(() => revealOnScroll());
  assert.equal(typeof revealOnScroll(), 'function');
  assert.doesNotThrow(() => revealOnScroll()());

  // A minimal document: one .sg-reveal and one .sg-stagger, and an observer that records its targets.
  const observed = [], html = new Set(), element = () => { const classes = new Set(); return { classList: { add: c => classes.add(c), contains: c => classes.has(c) }, classes }; };
  const reveal = element(), steps = element();
  class FakeObserver {
    constructor(callback) { this.callback = callback; FakeObserver.last = this; }
    observe(target) { observed.push(target); }
    unobserve(target) { observed.splice(observed.indexOf(target), 1); }
  }
  const document = { documentElement: { classList: { add: c => html.add(c) } }, querySelectorAll: () => [reveal, steps] };
  globalThis.window = { document, IntersectionObserver: FakeObserver };
  try {
    const stop = revealOnScroll(document);
    assert.ok(html.has(revealReadyClass));
    assert.deepEqual(observed, [reveal, steps]);
    revealOnScroll(document);
    assert.deepEqual(observed, [reveal, steps], 'a repeated call observes nothing twice');
    FakeObserver.last.callback([{ isIntersecting: true, target: reveal }, { isIntersecting: false, target: steps }]);
    assert.ok(reveal.classes.has(revealedClass));
    assert.ok(!steps.classes.has(revealedClass));
    assert.deepEqual(observed, [steps], 'a revealed element is no longer observed');
    stop();
    assert.deepEqual(observed, []);
    revealOnScroll(document);
    assert.deepEqual(observed, [steps], 'after stop, a new call takes the unrevealed element again');
  } finally { delete globalThis.window; }
});
