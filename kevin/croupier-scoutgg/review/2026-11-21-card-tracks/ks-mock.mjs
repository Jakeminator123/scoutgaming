// Klippstudio's own page in a hidden browser with its Tauri commands mocked from fixtures (the app's window does not draw while
// hidden behind another one): checks the new per-dealer tabs (Kevin 21 Nov, Paow and Astrid under their own filter).
import { chromium } from 'playwright';
const tab = process.argv[2] || 'paow', out = process.argv[3], action = process.argv[4] || '';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--mute-audio'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript((tab) => {
    localStorage.setItem('ks.tab', tab);
    window.__TAURI__ = { opener: { openUrl: async () => {} }, core: { invoke: async (cmd, args) => {
      if (cmd === 'list_clips') return (await fetch(`/fixture-${args?.dealer || 'skorpion'}.json`)).json();
      if (cmd === 'list_lines') return (await fetch(`/fixture-lines-${args?.dealer || 'paow'}.json`)).json();
      if (cmd === 'voice_list') return JSON.stringify(args.provider === 'cartesia'
        ? { voices: [{ id: 'f', name: 'Freja (spelets, engelska)', kind: 'spelets' }], own: null, defaults: { sv: { voice: 'f', model: 'sonic-3.5' } } }
        : { voices: [{ id: 'WZ', name: 'Paow', kind: 'cloned' }, { id: 'dr', name: 'Dragge', kind: 'cloned' }], own: 'WZ', defaults: { sv: { voice: 'WZ', model: 'eleven_v3', settings: { stability: 0.5, similarity_boost: 0.85 } } } });
      if (cmd === 'voice_line') return JSON.stringify({ file: 'paow/repliker/_work/sv/x.wav', audio: '_work/sv/x.wav', seconds: 2.3, text: 'x', edited: false, provider: 'elevenlabs', label: 'ElevenLabs · Paow · v3 · stab 0.5' });
      if (cmd === 'line_job') return '{}';
      if (cmd === 'set_clip_off' || cmd === 'set_track_off') return 'ok';
      if (cmd === 'service_status') return JSON.stringify({ game: '200', gpu: '530', health: null, live: { pod: true, avatars: { paow_vila2x: { up: false } } } });
      if (cmd === 'lipsync_line' || cmd === 'revert_line') return 'ok';
      if (cmd === 'get_picks') return {};
      if (cmd === 'list_candidates') return [];
      if (cmd === 'read_candidate_index') return '';
      if (cmd === 'build_dealer') return '';
      throw new Error('mock: ' + cmd);
    } } };
  }, tab);
  await page.goto('http://127.0.0.1:8711/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  if (action.startsWith('click-line=')) {   // Repliker: open a line's reference panel, then make a take in it
    await page.locator('.card', { hasText: action.slice(11) }).first().click(); await page.waitForTimeout(2500);
    await page.locator('#vMake').click().catch(() => {}); await page.waitForTimeout(1500);
  }
  if (action === 'layout') {   // a clip's detail view, then its grip dragged to the studio column (shot mid-drag and after)
    await page.locator('#grid .card .vidwrap').first().click(); await page.waitForTimeout(1200);
    const g = await page.locator('#detailWrap .grip').boundingBox();
    await page.mouse.move(g.x + 5, g.y + 5); await page.mouse.down();
    const st = await page.locator('.stagerow').boundingBox();
    await page.mouse.move(st.x + st.width / 2, st.y + st.height - 60, { steps: 8 }); await page.waitForTimeout(400);
    await page.screenshot({ path: out.replace(/\.png$/, '-drag.png') });
    await page.mouse.up(); await page.waitForTimeout(800);
  }
  if (action === 'layout2') {   // a deal clip's detail (card tracking dropdown), the studio edge dragged wider, Monitor expanded
    await page.locator('.chip', { hasText: 'Deal-klipp' }).first().click(); await page.waitForTimeout(800);
    await page.locator('#grid .card .vidwrap').first().click(); await page.waitForTimeout(1000);
    const sp = await page.locator('.split[data-split="studio"]').boundingBox();
    await page.mouse.move(sp.x + 3, sp.y + 200); await page.mouse.down(); await page.mouse.move(sp.x + 160, sp.y + 200, { steps: 6 });
    await page.screenshot({ path: out.replace(/\.png$/, '-resize.png') }); await page.mouse.up(); await page.waitForTimeout(400);
    await page.locator('.pane-max[data-max="mon"]').click(); await page.waitForTimeout(800);
  }
  if (action === 'game-click') {   // what the game pane sends: Paow says bust_2, an idle starts, then a click in the game
    await page.evaluate(() => {
      const send = (data) => window.dispatchEvent(new MessageEvent('message', { data, origin: 'http://localhost:8600' }));
      send({ type: 'ks-clip', dealer: 'paow', url: '/media/dealers/paow/v2/axlar6101.mp4', kind: 'idle', at: Date.now() - 9000 });
      send({ type: 'ks-clip', dealer: 'paow', url: '/media/dealers/paow/repliker/sv/bust_2.mp4?v=ks1', kind: 'event', sound: true, at: Date.now() - 4000 });
      send({ type: 'ks-clip', dealer: 'paow', url: '/media/dealers/paow/v2/andas.mp4', kind: 'idle', at: Date.now() - 1000 });
      send({ type: 'ks-click', dealer: 'paow', at: Date.now() });
    });
    await page.waitForTimeout(3500);
  }
  const tabs = await page.locator('#modeSwitch').innerText();
  const stats = await page.locator('#stats').innerText().catch(() => '');
  await page.screenshot({ path: out });
  console.log(`tabs: ${tabs.replace(/\s+/g, ' ')} · stats: ${stats.replace(/\s+/g, ' ')} · errors: ${errors.length ? errors.join(' / ') : 'none'}`);
} finally { await browser.close(); }
