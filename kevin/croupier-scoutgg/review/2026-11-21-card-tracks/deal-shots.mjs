// Kevin 21 Nov ("korten ska se bättre ut och ligga på bordet"): plays one opening deal at a live bank dealer's table in a hidden
// browser and photographs the table every 150 ms, to see the real card follow the dealer's tracked card and land where he put it.
import { chromium } from 'playwright';
const dealer = process.argv[2] || 'skorpionbetsson', dest = `review/2026-11-21-card-tracks/shots/${dealer}-${Date.now()}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 540, height: 1170 }, deviceScaleFactor: 2 })).newPage();
  page.setDefaultTimeout(60000); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:8600/?dealer=${dealer}&room=darkhall&lang=en&session=${dealer}-qa-${Date.now()}&table=${dealer}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => [...document.querySelectorAll('video')].some(v => v.currentTime > .1 && !v.paused));
  const sel = page.getByRole('button', { name: 'Select box 4', exact: true });
  if (await sel.count()) { await sel.click(); if (await page.locator('#enter').isVisible()) { await page.locator('#enter').click(); await page.locator('#playerName').fill('Card QA'); await page.locator('#enter').click(); } }
  for (const box of (process.env.BOXES || '4').split(',')) {
    const bet = page.getByRole('button', { name: `Bet on box ${box}`, exact: true });
    if (!(await bet.count())) { console.log('buttons:', (await page.getByRole('button').evaluateAll(b => b.map(x => x.getAttribute('aria-label') || x.textContent.trim()).filter(Boolean))).slice(0, 40).join(' | ')); throw new Error(`no "Bet on box ${box}" button`); }
    await bet.click();
  }
  await page.locator('#dealNow').click();
  const t0 = Date.now(); let i = 0;
  while (Date.now() - t0 < (Number(process.env.SHOT_MS) || 14000)) {
    await page.screenshot({ path: `${dest}-${String(i).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 70, clip: { x: 0, y: 330, width: 540, height: 340 } });
    i++; await page.waitForTimeout(150);
  }
  console.log(`${i} shots in ${((Date.now() - t0) / 1000).toFixed(1)} s to ${dest}-*.jpg · page errors: ${errors.length ? errors.slice(0, 3).join(' / ') : 'none'}`);
} finally { await browser.close(); }
