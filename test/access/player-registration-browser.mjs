// Real Chrome on the production sign-in page (HTML, CSS, theme script, tokens and entry module)
// against the real player auth on PostgreSQL (PGlite with the product schema). Only /game is a
// stand-in that shows which table the signed-in player reached; the engine's own table and wallet
// are proven over HTTP in test/blackjack/blackjack-entry-http.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { playerAuth } from '../../services/game/storage/async-player-auth.mjs';
import { playerPageAsset } from '../../services/game/player/player-page-assets.mjs';
import { decorateGameEntryHtml } from '../../services/game/public/game-entry-contract.mjs';
import { presentationPublicSource } from '../../packages/presentation/public-modules.mjs';
import { approvedGameQuery, playerLoginDestination } from '../../packages/navigation/game-entry.mjs';
import { createPgliteStore } from '../fixtures/pglite-pool.mjs';

const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const repo = new URL('../../', import.meta.url), publicRoot = new URL('services/game/public/', repo);
const password = 'Synthetic-Browser-Password';
const PAGE_FILES = new Map([['/blackjack-entry.css', 'text/css'], ['/blackjack-entry.mjs', 'text/javascript'], ['/player-account-rules.mjs', 'text/javascript']]);

// Runs in the page: the contrast of every visible text node and field against the surface it is drawn on.
function textContrast() {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = color => { context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  const over = (top, bottom) => top.slice(0, 3).map((value, index) => value * top[3] + bottom[index] * (1 - top[3]));
  const surface = element => {
    const layers = [];
    for (let node = element; node; node = node.parentElement) layers.push(rgba(getComputedStyle(node).backgroundColor));
    return layers.reverse().reduce((below, layer) => over(layer, below), [255, 255, 255]);
  };
  const luminance = rgb => rgb.map(value => { const c = value / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; })
    .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
  const samples = [], walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const measure = (element, text) => {
    const background = surface(element), foreground = over(rgba(getComputedStyle(element).color), background);
    const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    samples.push({ text: text.slice(0, 40), ratio: Math.round((light + .05) / (dark + .05) * 100) / 100 });
  };
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.textContent.trim() && node.parentElement.checkVisibility()) measure(node.parentElement, node.textContent.trim());
  }
  for (const input of document.querySelectorAll('input')) if (input.checkVisibility() && input.value) measure(input, input.value);
  return samples;
}

test('Chrome: a new player creates an account on the sign-in page and lands on the table they came from', {
  skip: !browserModule && 'Browser acceptance NOT RUN: set CROUPIER_BROWSER_FIXTURE_MODULE to installed Playwright.', timeout: 120000,
}, async t => {
  const store = await createPgliteStore(), db = store.db;
  const auth = playerAuth(db, async ({ name }) => {
    const id = randomUUID();
    await db.prepare('INSERT INTO players (id,name,created_at) VALUES (?,?,?)').run(id, name, new Date(0).toISOString());
    return { id };
  }, null, { playerAccounts: true });
  const page = decorateGameEntryHtml(await readFile(new URL('blackjack-entry.html', publicRoot), 'utf8'))
    .replace('<script src="/admin-app/assistant-widget.js" defer></script>', '');
  const registrations = [], unexpected = [];
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://fixture.invalid'), path = url.pathname;
      const send = (status, type, body, headers = {}) => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...headers }); res.end(body); };
      if (path === '/api/auth/player/register') registrations.push(req.method);
      if (await auth.handle(req, res)) return;
      const session = await auth.session(req);
      if (path === '/api/auth/session') return send(200, 'application/json', JSON.stringify({ authenticated: !!session, guest: false, sharedCredentials: true, playerAccounts: true }));
      if (path === '/player-login') return send(200, 'text/html; charset=utf-8', page);
      if (path === '/game') {
        if (!session) return send(303, 'text/plain', '', { Location: playerLoginDestination(url) });
        const query = approvedGameQuery(url.searchParams, { origin: 'http://fixture.invalid', includeLaunch: false });
        return send(200, 'text/html; charset=utf-8', `<!doctype html><html lang="sv"><meta charset="utf-8"><title>Spelbord</title>
          <h1 id="table">${query.get('operator')}/${query.get('table')}</h1>`);
      }
      const asset = playerPageAsset(path);
      if (asset) return send(200, asset.type, asset.read());
      if (PAGE_FILES.has(path)) return send(200, PAGE_FILES.get(path), await readFile(new URL(path.slice(1), publicRoot)));
      const source = presentationPublicSource(path);
      if (source) return send(200, 'text/javascript', await readFile(new URL(source, repo)));
      if (path !== '/favicon.ico') unexpected.push(path);
      send(404, 'text/plain', '');
    } catch (error) { if (!res.headersSent) { res.writeHead(500); res.end(); } unexpected.push(String(error?.message)); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await store.close(); });
  const entry = origin + '/player-login?operator=north&table=room-one&returnTo=' + encodeURIComponent('https://evil.invalid/steal');

  for (const mode of ['dark', 'light']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    const tab = await context.newPage(), errors = [];
    tab.on('pageerror', error => errors.push(error.message));
    // The saved choice decides the mode, never the operating system's.
    await tab.emulateMedia({ colorScheme: mode === 'dark' ? 'light' : 'dark' });
    if (mode === 'light') await tab.addInitScript(() => localStorage.setItem('sg-theme', 'light'));
    await tab.goto(entry);
    const offer = tab.getByRole('button', { name: 'Skapa spelarkonto' });
    await offer.waitFor();
    assert.equal(await tab.evaluate(() => document.documentElement.className), mode);
    assert.equal(await tab.evaluate(() => getComputedStyle(document.body).backgroundColor), mode === 'dark' ? 'rgb(10, 11, 13)' : 'rgb(242, 241, 237)');
    await offer.click();
    assert.equal(await tab.evaluate(() => document.activeElement?.id), 'register-username');
    assert.equal(await tab.locator('#login-form').isVisible(), false);
    // One primary action per view (R1): the account form's own submit button.
    assert.equal(await tab.getByRole('button', { name: 'Skapa konto och spela' }).isVisible(), true);

    const username = `ny-spelare-${mode}`;
    await tab.locator('#register-form').getByLabel('Användarnamn', { exact: true }).fill(username);
    await tab.locator('#register-form').getByLabel('Lösenord', { exact: true }).fill('kort');
    await tab.locator('#register-form').getByLabel('Bekräfta lösenord').fill('kort');
    await tab.getByRole('button', { name: 'Skapa konto och spela' }).click();
    const problem = tab.getByRole('alert');
    assert.match(await problem.textContent(), /Lösenordet ska vara 12–128 tecken/);
    assert.equal(await tab.evaluate(() => [document.activeElement?.id, document.activeElement?.getAttribute('aria-invalid')].join()), 'register-password,true');
    assert.equal(registrations.length, 0, 'invalid details are not sent');
    const samples = await tab.evaluate(textContrast);
    assert.ok(samples.some(sample => /12–128 tecken/.test(sample.text)) && samples.length >= 10, `${mode}: ${samples.length} text samples`);
    for (const sample of samples) assert.ok(sample.ratio >= 4.5, `${mode}: ${JSON.stringify(sample)}`);

    await tab.locator('#register-form').getByLabel('Lösenord', { exact: true }).fill(password);
    await tab.locator('#register-form').getByLabel('Bekräfta lösenord').fill(password);
    await tab.locator('#register-form').getByLabel('Bekräfta lösenord').press('Enter');
    await tab.waitForURL(url => url.pathname === '/game');
    assert.equal(new URL(tab.url()).search, '?table=room-one&operator=north');
    assert.equal(await tab.locator('#table').textContent(), 'north/room-one');
    const cookie = (await context.cookies()).find(row => row.name === 'player_session');
    assert.ok(cookie?.httpOnly); assert.equal(cookie.sameSite, 'Strict');
    const player = await db.prepare("SELECT p.name,p.currency,p.balance FROM players p JOIN player_accounts a ON a.player_id=p.id WHERE a.email=?").get(`username:${username}`);
    assert.deepEqual({ ...player, balance: Number(player.balance) }, { name: username, currency: 'USD', balance: 1000 });

    // Another visitor choosing the same name stays on the page with a plain explanation.
    const other = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const second = await other.newPage();
    await second.goto(entry);
    await second.getByRole('button', { name: 'Skapa spelarkonto' }).click();
    await second.locator('#register-form').getByLabel('Användarnamn', { exact: true }).fill(username.toUpperCase());
    await second.locator('#register-form').getByLabel('Lösenord', { exact: true }).fill(password);
    await second.locator('#register-form').getByLabel('Bekräfta lösenord').fill(password);
    await second.getByRole('button', { name: 'Skapa konto och spela' }).click();
    await second.getByText('Användarnamnet är upptaget', { exact: false }).waitFor();
    assert.equal(new URL(second.url()).pathname, '/player-login');
    assert.equal(await second.evaluate(() => document.activeElement?.id), 'register-username');
    await other.close();
    assert.deepEqual(errors, []);
    await context.close();
    registrations.length = 0;
  }
  assert.deepEqual(unexpected, []);
});
