import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDemoLinks } from '../server/demo-links.mjs';

// John G.'s demo-site spec (5 Nov; Kevin via Support 18 Nov): "Build your table" for visitors, the loading screen's three
// steps, and personal links /d/<slug>.
const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('personal links: every field optional, cleaned, unguessable slug, public view without the owner, opens counted', () => {
  const dir = mkdtempSync(join(tmpdir(), 'links-')), file = join(dir, 'l.json');
  try {
    const links = createDemoLinks(file);
    const blank = links.create({}, 'sales');
    assert.match(blank.slug, /^demo-[a-f0-9]{6}$/); assert.equal(blank.company, ''); assert.equal(blank.lang, 'en'); assert.equal(blank.logo, null);
    const l = links.create({ company: ' Acme <b>Gaming</b> ', name: 'Antonio', lang: 'sv', logo: 'data:image/png;base64,iVBORw0KGgo=' }, 'sales');
    assert.match(l.slug, /^acme-bgaming-b-[a-f0-9]{6}$|^acme-b-gaming-b-[a-f0-9]{6}$|^acme-[a-z-]*[a-f0-9]{6}$/);
    assert.ok(!/[<>]/.test(l.company), 'no markup characters');
    assert.equal(l.lang, 'sv');
    assert.deepEqual(Object.keys(links.pub(l)).sort(), ['company', 'lang', 'logo', 'name', 'slug']);
    assert.throws(() => links.create({ logo: 'https://evil.test/x.png' }), /Logo must be/);
    assert.throws(() => links.create({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' }), /Logo must be/);
    assert.equal(links.create({ lang: 'xx' }).lang, 'en');
    links.opened(l.slug); links.opened(l.slug);
    const again = createDemoLinks(file);   // persisted
    assert.equal(again.get(l.slug).opens, 2);
    assert.equal(again.get('../etc'), null);
    assert.equal(again.ownedBy('sales').length, 2); assert.equal(again.ownedBy('other').length, 0);
    assert.equal(again.remove(l.slug, 'other'), false); assert.equal(again.remove(l.slug, 'sales'), true); assert.equal(again.get(l.slug), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('server: /d/<slug> to the start page with the slug, the public link API, the BO-only link tool, /build/', () => {
  const s = read('server/server.mjs');
  assert.match(s, /const personal=\/\^\\\/d\\\/\(\[a-z0-9-\]\{3,48\}\)\\\/\?\$\/\.exec\(p\);/);
  // the query (?lang=sv) travels on to the start page; an unknown slug opens the standard demo (review 18 Nov)
  assert.match(s, /const q=new URL\(req\.url,"http:\/\/x"\)\.search;/);
  assert.match(s, /Location:\(l\?"\/"\+q\+"#d="\+l\.slug:"\/"\+q\)/, 'an unknown slug opens the standard demo, the query kept');
  const api = s.slice(s.indexOf('route === "demo/links"'), s.indexOf('route === "studio/mine"'));
  assert.match(api, /if \(!who\) return json\(res, 401/);
  assert.match(api, /who\.user === process\.env\.DEMO_BO_USER\) return json\(res, 403/, 'never the shared demo-password account');
  assert.match(api, /if \(!sameOrigin\(req\)\) return json\(res, 403/);
  assert.match(s, /if\(p==="\/build\/"\)return sendFile\(req,res,path\.join\(PUBLIC,"build","index\.html"\)\);/);
});

test('builder: only what the game has, launches the open demo tables, felt and logo per viewer, one lime element', () => {
  const js = read('public/build/build.js'), css = read('public/build/build.css'), html = read('public/build/index.html');
  assert.match(js, /astrid2: \{ name: 'Astrid'.*langs: \['en'\], desk: 'prive-blackjack-174', mobile: 'prive-blackjack-168' \}/);
  assert.match(js, /paow: \{ name: 'Paow'.*langs: \['en', 'sv'\], desk: 'prive-blackjack-164', mobile: 'prive-blackjack-167' \}/);
  assert.match(js, /const FELTS = \{ prive: \{ c: null, sw: '#1c1e21' \}, emerald: \{ c: '#125c43' \}, midnight: \{ c: '#213e70' \}, burgundy: \{ c: '#70253c' \} \};/);
  assert.match(js, /store\.set\('astrid-table-style:' \+ slug, \{ preset: st\.felt, color: FELTS\[st\.felt\]\.c, shape: 'original' \}\);/);
  assert.match(js, /sessionStorage\.setItem\('scout-demo-logo'/);
  assert.ok(!/fetch\('\/api\/studio\/table'/.test(js) && !/method: 'POST'/.test(js), 'builds no table on the server');
  for (const [k, v] of Object.entries({ '--ink': '#0A0B0D', '--surface': '#14171C', '--surface-2': '#1A1E24', '--lime': '#D6FF3A', '--coral': '#FF6A4D', '--error': '#FF8A7A', '--text': '#F2F1ED', '--muted': '#A3ABB5', '--disabled': '#6B737E' })) assert.ok(css.includes(`${k}: ${v};`), k);
  assert.equal((css.match(/background: var\(--lime\)/g) ?? []).length, 1, 'only Launch table is lime');
  assert.match(html, /<script type="module" src="\/build\/build\.js"><\/script>/);
  assert.ok(!/<script>/.test(html), 'no inline script (CSP script-src self)');
  const st = read('public/studio-table.js');
  assert.match(st, /sessionStorage\.getItem\('scout-demo-logo'\)/);
  assert.match(st, /\/\^data:image\\\/\(png\|jpeg\|webp\);base64,\[A-Za-z0-9\+\/\]\+=\{0,2\}\$\/\.test\(mine\)/, 'only a raster data URL');
});

test('loading screen: spec look and three steps tied to real readiness, the GPU rules unchanged', () => {
  const g = read('public/gpu-grind.js');
  assert.match(g, /background:#0A0B0D/); assert.match(g, /\.stapel i\{display:block;height:100%;width:0;background:#D6FF3A/);
  assert.match(g, /<li data-steg="sitter" data-s="pagar">/); assert.match(g, /<li data-steg="dukar" data-s="vantar">/); assert.match(g, /<li data-steg="rost" data-s="vantar">/);
  assert.match(g, /const sitter = \(\) => \[\.\.\.document\.querySelectorAll\("#stage video\.v"\)\]\.some\(\(v\) => v\.readyState >= 2\)/, 'seated = the dealer\'s first frame');
  assert.match(g, /const a = sitter\(\), b = mediaKlar\(\);/, 'dressed = the table\'s clips');
  assert.match(g, /if \(lage === "laddar"\) steg\("rost", g\.redo \? "klar" : "pagar"\);/, 'voice = the approved lip-sync worker');
  assert.match(g, /clearInterval\(stegTimer\)/);
});

// Review 18 Nov (root·4292, GRANSKNING.md): items 1, 2, 4, 5, 6, 10.
test('review fixes: the builder never changes a shared table\'s language, roulette notice, desktop always the desk table', () => {
  const js = read('public/build/build.js');
  assert.match(js, /const LANG_TABLES = \{\n  paow: \{ sv: \{ desk: 'prive-blackjack-16', mobile: 'prive-blackjack-16' \} \},/, 'Swedish goes to Paow\'s Swedish table');
  assert.match(js, /const d = DEALERS\[st\.dealer\], mobile = phone\(\), byLang = LANG_TABLES\[st\.dealer\]\?\.\[st\.lang\];/, 'the toggle is preview only');
  assert.match(js, /o\.hidden = !d\.langs\.includes\(o\.dataset\.val\) \|\| \(o\.dataset\.val !== 'en' && !LANG_TABLES\[st\.dealer\]\?\.\[o\.dataset\.val\]\)/, 'no language without its own table');
  assert.match(js, /if \(q\.get\('game'\) === 'roulette'\) document\.body\.classList\.add\('no-roulette'\);/);
  assert.match(read('public/build/index.html'), /id="rouletteSoon"/);
});

test('review fixes: feedback through the endpoint, thanks only when sent, the address from the server, text only', () => {
  const fb = read('public/demo-feedback.js');
  assert.match(fb, /fetch\('\/api\/demo\/feedback', \{ method: 'POST'/);
  assert.match(fb, /if \(r\.ok\) return \{ sent: true \};/);
  assert.match(fb, /if \(sent\) \{ p\.textContent = t\.thanks/);
  assert.match(fb, /if \(!to\) \{ p\.textContent = t\.failed; return \[p\]; \}/);
  assert.ok(!/innerHTML/.test(fb) && !/hello@/.test(fb), 'no markup, no hard-coded address');
  for (const f of ['public/build/build.js', 'public/demo-menu.js']) { const s = read(f); assert.ok(!/hello@scoutgaminggroup/.test(s), f); assert.match(s, /from '\/?(\.\/)?demo-feedback\.js'|from '\.\/demo-feedback\.js'/, f); }
});

test('review fixes: the game menu has Customise table (back to the builder with dealer and room) and Feedback, 44 px', () => {
  const m = read('public/demo-menu.js'), html = read('public/index.html');
  assert.match(html, /<script type="module" src="\/demo-menu\.js"><\/script>/);
  assert.match(m, /for \(const k of \['dealer', 'room', 'lang'\]\) if \(q\.get\(k\)\) build\.set\(k, q\.get\(k\)\);/);
  assert.match(m, /custom\.href = '\/build\/'/);
  assert.match(m, /min-height:44px/);
  assert.match(read('public/build/build.js'), /if \(DEALERS\[q\.get\('dealer'\)\]\) st\.dealer = q\.get\('dealer'\);/);
});
