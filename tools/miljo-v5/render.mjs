#!/usr/bin/env node
// Miljö v5: snabbskapa en miljö och ett bord ur ett recept (README.md i samma mapp).
//   node tools/miljo-v5/render.mjs --recept tools/miljo-v5/recept/skog.json --ut <mapp> [--loop] [--skala 2]
// Skriver bakgrund.png (1920 × 1440), bord.png med alfa och bord.png.v3.json (kontur och placeringar för Standard 2 och
// PAOW), kontroll.png med Veras VILA inpassad och kontroll.json med måtten; med --loop även bakgrund-loop.mp4.
// Allt är lokal rendering: headless Chrome (playwright-core ur apps/studio) med three.js ur apps/studio, inga nätanrop.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BAND, FRAME, PLANE, camera, fitDealerPlacement, landingsOnFelt, landingsVisible, project, rowAt, TABLE, RAIL_Z } from './lib/geometri.mjs';
import { FILM_BANKS, backgroundManifest, placementFor, printShapes, strictV3, tableContour, tableManifest } from './lib/placering.mjs';
import { drawDealer, drawImage, measureVila } from './lib/kontroll.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = resolve(HERE, '..', '..');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const FFMPEG = 'C:/Users/jakem/AppData/Local/Programs/CroupierTestTools/ffmpeg-9.0.1-essentials_build/bin/ffmpeg.exe';
const studioRequire = createRequire(join(REPO, 'apps', 'studio', 'package.json'));
const repoModule = path => import(pathToFileURL(join(REPO, path)).href);
const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100;

function args(argv) {
  const out = { loop: false, skala: 2, ffmpeg: FFMPEG };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--recept') out.recept = argv[++i]; else if (a === '--ut') out.ut = argv[++i]; else if (a === '--loop') out.loop = true;
    else if (a === '--skala') out.skala = Number(argv[++i]); else if (a === '--ffmpeg') out.ffmpeg = argv[++i]; else throw new Error(`Okänd flagga: ${a}`);
  }
  if (!out.recept || !out.ut) throw new Error('Användning: node tools/miljo-v5/render.mjs --recept <recept.json> --ut <mapp> [--loop] [--skala 2] [--ffmpeg <ffmpeg.exe>]');
  if (![1, 2].includes(out.skala)) throw new Error('--skala är 1 eller 2.');
  return out;
}

/** Receptets filer: varje sträng som är en absolut sökväg måste finnas; servern lämnar bara ut dem. */
function recipeFiles(recipe) {
  const files = [];
  const walk = value => { if (typeof value === 'string' && /^[A-Za-z]:[\\/]|^\//.test(value)) files.push(value); else if (value && typeof value === 'object') Object.values(value).forEach(walk); };
  walk(recipe);
  for (const file of files) if (!existsSync(file)) throw new Error(`Receptets fil saknas: ${file}`);
  return files;
}
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif' };
async function serve(files) {
  const three = resolve(REPO, 'apps', 'studio', 'node_modules', 'three');
  if (!existsSync(join(three, 'build', 'three.module.js'))) throw new Error(`three saknas i ${three} (node tools/worktree-deps.mjs länkar huvudcheckoutens node_modules).`);
  const roots = { '/three/': three, '/v5/': HERE };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = null;
    if (path.startsWith('/fil/')) file = files[Number(path.slice(5))] ?? null;
    else for (const [prefix, root] of Object.entries(roots)) if (path.startsWith(prefix)) { const f = resolve(root, '.' + path.slice(prefix.length - 1)); if (f.startsWith(root + sep)) file = f; }
    if (!file || !existsSync(file) || !statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  return { server, base: `http://127.0.0.1:${server.address().port}`, url: file => `/fil/${files.indexOf(file)}` };
}

async function openPage(base, onLog) {
  const { chromium } = studioRequire('playwright-core');
  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 400)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 400)); else onLog?.(m.text()); });
  await page.goto(`${base}/v5/web/index.html`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.v5ready === true || null, null, { timeout: 60_000 }).catch(() => { throw new Error(`Sidan startade inte: ${errors.join(' | ')}`); });
  return { browser, page, errors };
}
const decodeUrl = url => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

async function raw(sharp, input) { const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height }; }
/** Alfans ram (alfa ≥ 8) i en RGBA-bild. */
function alphaBox(img) {
  let x0 = img.width, y0 = img.height, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 3] >= 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

async function main() {
  const opt = args(process.argv.slice(2));
  const recipe = JSON.parse(await readFile(resolve(opt.recept), 'utf8')), out = resolve(opt.ut);
  const files = recipeFiles(recipe); await mkdir(out, { recursive: true });
  const sharp = studioRequire('sharp'), S = opt.skala, today = new Date().toISOString().slice(0, 10);
  const log = (...m) => console.log(`[${recipe.id}]`, ...m);

  // 1. Dealern och kameran: fingertopparna ur VILA, placeringen ur kameran.
  const vila = await raw(sharp, recipe.dealer.vila);
  if (vila.width !== PLANE.width || vila.height !== PLANE.height) throw new Error(`VILA ska vara ${PLANE.width} × ${PLANE.height}, är ${vila.width} × ${vila.height}.`);
  const body = measureVila(vila), d = recipe.dealer;
  const cam = camera(recipe.kamera), place = fitDealerPlacement(cam, { fingertipRow: d.fingertipRow ?? body.fingertipRow, handHeight: d.handHeight, handDepth: d.handDepth, bodyDepth: d.bodyDepth });
  if (place.fitted) log(`handdjupet ${place.wantedHandDepth} gav landningar under den närmre relingen; ${place.handDepth} är närmast där alla syns`);
  const landings = landingsOnFelt(cam, place.rect), visible = landingsVisible(cam, place.rect), print = printShapes(cam, place.rect);
  log(`kamera ${JSON.stringify(cam.settings)}, dealerplan k=${r2(place.k * 1000) / 1000}, ${place.world.heightM.toFixed(3)} m högt på djupet ${place.world.depth.toFixed(3)} m`);

  // 2. Rendering i webbläsaren.
  const { server, base, url } = await serve(files);
  const { browser, page, errors } = await openPage(base, m => log('sida:', m));
  try {
    const R = recipe.rum, T = recipe.bord;
    const params = {
      camera: { eye: cam.eye, x: cam.x, y: cam.y, z: cam.z, fovDeg: cam.fovDeg },
      room: { kind: R.typ, panorama: url(R.panorama), rotationDeg: R.rotationDeg ?? 0, skyHeight: R.skyHeight, skyRadius: R.skyRadius, tint: R.tint ?? null, photoWidth: R.photoWidth, photoPosition: R.photoPosition,
        ground: R.mark ? { ...R.mark, diffuse: url(R.mark.diffuse), normal: url(R.mark.normal), rough: url(R.mark.rough) } : null },
      table: { palette: T.palett, textures: Object.fromEntries(Object.entries(T.texturer).map(([k, v]) => [k, url(v)])), print: { color: T.tryck?.color ?? 'rgba(215,207,165,0.62)', shapes: print.shapes } },
      light: { sun: recipe.ljus.sol, hemi: recipe.ljus.himmel, environmentIntensity: recipe.ljus.environmentIntensity, exposure: recipe.ljus.exposure, shadowOpacity: recipe.ljus.shadowOpacity },
      effects: recipe.effekter ?? {}, loop: recipe.loop ?? { seconds: 10, fps: 24 },
    };
    const info = await page.evaluate(p => window.v5.init(p), params);
    log('webgl:', info.renderer, 'max textur', info.maxTexture);
    // Kamerans projektion i three.js mot geometri.mjs (ramens px).
    const probes = [[0, TABLE.railTop, RAIL_Z], [1, .809, .4], [-1.2, 0, -.3], [0, 1.4, -.66]];
    const seen = await page.evaluate(p => window.v5.project(p), probes);
    const projectionErrorPx = Math.max(...probes.map((p, i) => { const q = project(cam, p); return Math.hypot(q.x - seen[i][0], q.y + FRAME.headroom - seen[i][1]); }));
    log(`projektion three.js mot geometri.mjs: största avvikelse ${projectionErrorPx.toFixed(4)} px`);
    const still = await page.evaluate(s => window.v5.still(s), S);

    // 3. Bakgrunden (nedskalad från S ×) och bordet beskuret till sin alfa.
    const bgPng = await sharp(decodeUrl(still.background)).resize(FRAME.width, FRAME.height, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(join(out, 'bakgrund.png'), bgPng);
    // Alfans ram med 2 bandpx tom kant runt om, så att konturen kan ligga ovanför relingens översta rad (konturLyftPx).
    const tableFull = await raw(sharp, decodeUrl(still.table)), tight = alphaBox(tableFull), pad = 2 * S;
    const box = [Math.max(0, tight[0] - pad), Math.max(0, tight[1] - pad)]; box.push(Math.min(tableFull.width, tight[0] + tight[2] + pad) - box[0], Math.min(tableFull.height, tight[1] + tight[3] + pad) - box[1]);
    const bordPng = await sharp(decodeUrl(still.table)).extract({ left: box[0], top: box[1], width: box[2], height: box[3] }).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(join(out, 'bord.png'), bordPng);
    const tableRect = [box[0] / S, box[1] / S - FRAME.headroom, box[2] / S, box[3] / S];
    const mask = await raw(sharp, decodeUrl(still.mask));
    log(`bord.png ${box[2]} × ${box[3]} (skala ${S}), i bandet [${tableRect.map(r1).join(', ')}]`);

    // 4. Kontur, placeringar och manifest.
    const liftPx = recipe.bord.konturLyftPx ?? 1, contour = tableContour(cam, tableRect, { liftPx });
    const note = `Miljö v5 ${recipe.id}: kameran ${cam.fovDeg.toFixed(1)}° på ${cam.settings.radius} m, rad 737 på relingen, fingertoppar på ${d.handHeight} m (djup ${place.handDepth}). Förslag ur render.mjs, inte uppmätt i spelet.`;
    const placements = Object.values(FILM_BANKS).map(bank => placementFor(bank, { cam, dealerRect: place.rect, tableRectPx: tableRect, contour, measuredAt: today, note }));
    const bordBytes = { sha256: sha256(bordPng), size: bordPng.length, width: box[2], height: box[3] };
    const manifest = tableManifest({ id: recipe.id, recipeVersion: recipe.version ?? 1, bytes: bordBytes, placements, contour: contour.fractions });
    const { validateMediaStandardV3 } = await repoModule('packages/presentation/contracts/media-standard-v3.mjs');
    const { applyTableStandard } = await repoModule('packages/presentation/contracts/table-standard.mjs');
    const { defaultCompositionSettings } = await repoModule('packages/presentation/contracts/composition-settings.mjs');
    validateMediaStandardV3(strictV3(manifest));
    for (const placement of placements) applyTableStandard({ ...defaultCompositionSettings(), tableFront: false }, { tableId: '00000000-0000-4000-8000-000000000000', placement, contour: contour.fractions }, { dealerSplit: true });
    await writeFile(join(out, 'bord.png.v3.json'), JSON.stringify(manifest, null, 2) + '\n');
    const bgManifest = backgroundManifest({ id: recipe.id, recipeVersion: recipe.version ?? 1, bytes: { sha256: sha256(bgPng), size: bgPng.length, width: FRAME.width, height: FRAME.height } });
    validateMediaStandardV3(bgManifest);
    await writeFile(join(out, 'bakgrund.png.v3.json'), JSON.stringify(bgManifest, null, 2) + '\n');

    // 5. Kontrollbilden: bakgrund, kroppen bakom bordet, bordet, armar och händer framför (spelets split).
    const { contourOnDealer, contourRow } = await repoModule('packages/presentation/compositor/compositor.js');
    const { stageGeometry, tableRect: gameTableRect } = await repoModule('packages/presentation/compositor/geometry.js');
    const desktop = placements[0].desktop, st = stageGeometry({ layout: 'desktop', stage: { desktop: desktop.dealer, mobile: placements[0].mobile.dealer } });
    const dealerRect = [st.x, st.y, PLANE.width * st.s, PLANE.height * st.s];
    const gameTable = gameTableRect({ tablePlacement: desktop.table }, { width: box[2], height: box[3] }, { dims: [BAND.width, BAND.height], x: 0, y: 0, s: 1 });
    const onDealer = contourOnDealer(contour.fractions, gameTable, dealerRect), rowOf = u => contourRow(onDealer, u);
    const frameRect = r => [r[0], r[1] + FRAME.headroom, r[2], r[3]];
    const bg = await raw(sharp, bgPng), bord = await raw(sharp, bordPng), canvas = { data: Buffer.from(bg.data), width: bg.width, height: bg.height };
    drawDealer(canvas, vila, frameRect(dealerRect), rowOf, 'body');
    drawImage(canvas, bord, frameRect(gameTable));
    drawDealer(canvas, vila, frameRect(dealerRect), rowOf, 'hands');
    const kontrollPng = await sharp(canvas.data, { raw: { width: canvas.width, height: canvas.height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
    await writeFile(join(out, 'kontroll.png'), kontrollPng);

    // 6. Mått. Glappet: kroppens nederkant (rad 737 i planet) mot relingens överkant i dealerns mittkolumn, både mot
    // konturen och mot bordsbildens alfa. Händerna: VILA-pixlar i händernas del, klassade mot bordets delmask.
    const k = dealerRect[2] / PLANE.width, midX = dealerRect[0] + dealerRect[2] / 2, bodyBottom = dealerRect[1] + PLANE.railRow * k;
    const alphaTop = col => { const x = Math.round(col * S); for (let y = 0; y < tableFull.height; y++) if (tableFull.data[(y * tableFull.width + x) * 4 + 3] >= 128) return y / S - FRAME.headroom; return null; };
    const railMeasured = alphaTop(midX);
    const splitRowPlane = rowOf(.5) * PLANE.height;
    const classOf = (bx, by) => { const x = Math.round(bx * S), y = Math.round((by + FRAME.headroom) * S); if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) return 'utanför'; const i = (y * mask.width + x) * 4; if (mask.data[i + 3] < 128) return 'utanför'; const [r, g, b] = [mask.data[i], mask.data[i + 1], mask.data[i + 2]]; return g >= r && g >= b ? 'filt' : r >= b ? 'läder' : 'trä'; };
    const handCount = { filt: 0, läder: 0, trä: 0, utanför: 0 }, tipCount = { filt: 0, läder: 0, trä: 0, utanför: 0 };
    for (let py = PLANE.railRow; py <= body.fingertipRow; py++) for (let px = 250; px < 800; px++) {
      if (body.alpha[py * PLANE.width + px] <= .5 || py < rowOf((px + .5) / PLANE.width) * PLANE.height) continue;
      const c = classOf(dealerRect[0] + (px + .5) * k, dealerRect[1] + (py + .5) * k); handCount[c]++; if (py >= body.fingertipRow - 12) tipCount[c]++;
    }
    const pct = o => { const n = Object.values(o).reduce((a, b) => a + b, 0) || 1; return Object.fromEntries(Object.entries(o).map(([key, v]) => [key, r1(100 * v / n)])); };
    const toBand = ([x0, y0, x1, y1]) => [dealerRect[0] + x0 * k, dealerRect[1] + y0 * k, dealerRect[0] + (x1 + 1) * k, dealerRect[1] + (y1 + 1) * k];
    const { SCENE_STANDARD } = await repoModule('packages/presentation/contracts/scene-standard.mjs');
    const wall = SCENE_STANDARD.wall, head = toBand(body.head), headInWall = head[0] >= wall[0] && head[1] >= wall[1] && head[2] <= wall[2] && head[3] <= wall[3];
    const mobileTable = placements[0].mobile.table;
    const report = {
      recept: recipe.id, datum: today, kamera: { ...cam.settings, fovDegEffektiv: r2(cam.fovDeg), fokalPx: r2(cam.focal), oga: cam.eye.map(v => Math.round(v * 1e4) / 1e4) },
      projektionThreeMotGeometriPx: Math.round(projectionErrorPx * 1e4) / 1e4,
      rum: (() => {
        // Hur många av panoramats px som täcker bandets bredd (1920): under 1920 är bakgrunden uppskalad.
        const hfov = 2 * Math.atan(Math.tan(cam.fovDeg * Math.PI / 360) * BAND.width / BAND.height) * 180 / Math.PI, size = info.panoramaSize;
        return { typ: R.typ, panorama: R.panorama, panoramaPx: size ?? null, bandetsHorisontellaFaltGrader: r1(hfov),
          ...(size && R.typ !== 'foto' ? { kallpxOverBandetsBredd: Math.round(size[0] * hfov / 360), uppskalning: r2(BAND.width / (size[0] * hfov / 360)) } : {}) };
      })(),
      dealer: { vila: d.vila, fingertoppsrad: body.fingertipRow, huvud: { planPx: body.head, bandPx: head.map(r1), vaggzon: wall, iVaggzonen: headInWall },
        k: Math.round(k * 1e6) / 1e6, rektangelBand: dealerRect.map(r2), planHojdM: Math.round(place.world.heightM * 1e4) / 1e4, planBreddM: Math.round(place.world.widthM * 1e4) / 1e4,
        planDjupM: Math.round(place.world.depth * 1e4) / 1e4, planHornVarld: place.world.corners, handpunkt: { hojdM: d.handHeight, z: place.handDepth, receptetsZ: place.wantedHandDepth, anpassad: place.fitted, bandY: r2(place.hand.y) } },
      bord: { fil: 'bord.png', px: [box[2], box[3]], skala: S, rektangelBand: tableRect.map(r2), konturPunkter: contour.fractions.length, konturFelPx: r2(contour.errorPx) },
      inpassning: {
        glappPxMotKontur: r2(bodyBottom - rowAt(contour.points, midX)), glappPxMotAlfa: railMeasured === null ? null : r2(bodyBottom - railMeasured),
        konturLyftPx: liftPx, splitRadIPlanet: r2(splitRowPlane), splitMotRad737Px: r2((splitRowPlane - PLANE.railRow) * k),
        hander: { andelPct: pct(handCount), fingertoppar12RaderPct: pct(tipCount) },
        landningar: Object.fromEntries(Object.entries(landings).map(([id, l]) => [id, { bandPx: l.screen.map(r1), varldXZ: [l.world[0], l.world[2]], kortM: l.cardM, filtMarginalM: l.feltMarginM, paFilt: l.onFelt, friFranNarmreRelingenPx: r1(visible[id].clearancePx), syns: visible[id].visible, mask: classOf(...l.screen) }])),
      },
      placering: { desktop, mobile: placements[0].mobile, dealerSplit: placements[0].dealerSplit, contactY: placements[0].contactY },
      mobilBordBredd: mobileTable.width, fel: errors,
    };
    await writeFile(join(out, 'kontroll.json'), JSON.stringify(report, null, 2) + '\n');
    // En markerad kopia: väggzonen, konturen, dealerplanets ram och landningarna.
    const fy = y => y + FRAME.headroom, poly = contour.points.map(([x, y]) => `${x.toFixed(1)},${fy(y).toFixed(1)}`).join(' ');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME.width}" height="${FRAME.height}">`
      + `<rect x="${wall[0]}" y="${fy(wall[1])}" width="${wall[2] - wall[0]}" height="${wall[3] - wall[1]}" fill="none" stroke="#ffd34d" stroke-width="2" stroke-dasharray="8 6"/>`
      + `<rect x="${dealerRect[0]}" y="${fy(dealerRect[1])}" width="${dealerRect[2]}" height="${dealerRect[3]}" fill="none" stroke="#7fd1ff" stroke-width="1.5"/>`
      + `<line x1="${dealerRect[0]}" x2="${dealerRect[0] + dealerRect[2]}" y1="${fy(bodyBottom)}" y2="${fy(bodyBottom)}" stroke="#7fd1ff" stroke-width="1"/>`
      + `<polyline points="${poly}" fill="none" stroke="#ff4d6d" stroke-width="1.5"/>`
      + Object.values(landings).map(l => `<circle cx="${l.screen[0]}" cy="${fy(l.screen[1])}" r="3" fill="${l.onFelt ? '#6bff8f' : '#ff3b3b'}"/>`).join('')
      + '</svg>';
    await sharp(kontrollPng).composite([{ input: Buffer.from(svg) }]).png().toFile(join(out, 'kontroll-markerad.png'));
    log(`glapp ${report.inpassning.glappPxMotKontur} px (kontur), ${report.inpassning.glappPxMotAlfa} px (alfa); händer ${JSON.stringify(report.inpassning.hander.andelPct)}; huvud i väggzonen ${headInWall}`);

    // 7. Effektloopen: rummet utan bord och dealer, ruta för ruta till ffmpeg. Ruta N = ruta 0, så den skrivs inte.
    if (opt.loop) {
      const { seconds = 10, fps = 24 } = recipe.loop ?? {}, frames = Math.round(seconds * fps), file = join(out, 'bakgrund-loop.mp4');
      const ff = spawn(opt.ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow', '-movflags', '+faststart', '-r', String(fps), file], { stdio: ['pipe', 'inherit', 'inherit'] });
      const started = Date.now();
      for (let i = 0; i < frames; i++) {
        const png = decodeUrl(await page.evaluate(([t]) => window.v5.frame(t, 1), [i / fps]));
        if (!ff.stdin.write(png)) await once(ff.stdin, 'drain');
        if (i % 24 === 0) log(`loop ruta ${i}/${frames} (${((Date.now() - started) / 1000).toFixed(0)} s)`);
      }
      ff.stdin.end(); const [code] = await once(ff, 'exit'); if (code !== 0) throw new Error(`ffmpeg avslutade med ${code}`);
      const mp4 = await readFile(file);
      const loopManifest = backgroundManifest({ id: recipe.id, recipeVersion: recipe.version ?? 1, bytes: { sha256: sha256(mp4), size: mp4.length, contentType: 'video/mp4', width: FRAME.width, height: FRAME.height, video: { fps, frames, durationMs: frames / fps * 1000, hasAudio: false } } });
      validateMediaStandardV3(loopManifest);
      await writeFile(`${file}.v3.json`, JSON.stringify(loopManifest, null, 2) + '\n');
      log(`bakgrund-loop.mp4: ${frames} rutor, ${fps} fps, ${(mp4.length / 1e6).toFixed(1)} MB`);
    }
    if (errors.length) log('fel i sidan:', errors.join(' | '));
  } finally { await browser.close(); server.close(); }
}
main().catch(error => { console.error(error.stack ?? error.message); process.exit(1); });
