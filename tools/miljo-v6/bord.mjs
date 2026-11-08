#!/usr/bin/env node
// Borden i v6 (Svarta bordet, Gröna bordet) med bord A:s geometri. Gratis och lokalt; Runway-stegen står i generera.mjs.
//   node tools/miljo-v6/bord.mjs form --ut <mapp>                      plattorna Runway målar om: bord A på enfärgad grå platta
//   node tools/miljo-v6/bord.mjs passa <kandidat.png> --ut <bord.png> [--platta 2912x1248]
//        registrerar kandidaten mot bord A:s alfa, för över den till 2048 × 928 och sätter bord A:s alfa byte för byte
//   node tools/miljo-v6/bord.mjs markera <bord.png> --ut <bord.png> --placering <v3.json>
//        sju svaga platsmarkeringar på filten där korten landar på datorn (Gröna bordet)
import fs from 'node:fs';
import path from 'node:path';
import { BORD, PLATTA, alfaMask, bordIPlatta, filtMask, overfor, registrera, silhuett } from './lib/bord.mjs';
import { platsmarkeringar } from './lib/tryck.mjs';
import { FILER, lasRgba, sharp, skrivJson, skrivPng, r3 } from './lib/verktyg.mjs';

const args = process.argv.slice(2), cmd = args[0];
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
export const PLATTOR = Object.freeze({ gpt: [2912, 1248], gen4: [2112, 912] });

async function form(ut) {
  fs.mkdirSync(ut, { recursive: true });
  const bytes = fs.readFileSync(FILER.bordA);
  for (const [namn, [w, h]] of Object.entries(PLATTOR)) {
    const [x, , bw] = bordIPlatta(w, h), bord = await sharp()(bytes).resize(Math.round(bw), h, { kernel: 'lanczos3' }).png().toBuffer();
    const file = path.join(ut, `bord-a-platta-${w}x${h}.png`);
    await sharp()({ create: { width: w, height: h, channels: 3, background: { r: PLATTA[0], g: PLATTA[1], b: PLATTA[2] } } })
      .composite([{ input: bord, left: Math.round(x), top: 0 }]).png().toFile(file);
    console.log(`${namn}: ${file}`);
  }
}

async function passa(kandidat, ut) {
  const bordA = await lasRgba(FILER.bordA), alfa = alfaMask(bordA);
  let platta = await lasRgba(kandidat);
  const [pw, ph] = (opt('platta') ?? '').split('x').map(Number);
  // Runway kan svara i en annan upplösning än plattan; passningen räknas i plattans px.
  if (pw && (platta.width !== pw || platta.height !== ph)) {
    const { data, info } = await sharp()(kandidat).resize(pw, ph, { kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    platta = { data, width: info.width, height: info.height };
  }
  const sil = silhuett(platta), start = bordIPlatta(platta.width, platta.height);
  const fit = registrera(alfa, sil, start);
  const { bild, fylldaPx, bordAFargPx, bordAFargTackandePx } = overfor(platta, sil, bordA, fit);
  // Kontroll: bord A:s alfa är oförändrad.
  for (let i = 3; i < bild.data.length; i += 4) if (bild.data[i] !== bordA.data[i]) throw new Error('alfan avviker från bord A');
  await skrivPng(bild, ut);
  const rapport = { kandidat: path.basename(kandidat), platta: [platta.width, platta.height], start: start.map(v => r3(v)),
    passning: { sx: r3(fit.sx), sy: r3(fit.sy), tx: r3(fit.tx), ty: r3(fit.ty), iou: r3(fit.iou) },
    avvikelseMotStart: { skala: r3(fit.sx / (start[2] / BORD.width) - 1), x: r3(fit.tx - start[0]), y: r3(fit.ty - start[1]) },
    fylldaKantpx: fylldaPx, bordAFargPx, bordAFargTackandePx, bordAlfa: 'bord A (A-oliv-tryckt.png) byte för byte' };
  skrivJson(ut.replace(/\.png$/, '.passning.json'), rapport);
  console.log(JSON.stringify(rapport));
}

async function markera(file, ut, placeringFil) {
  const bordA = await lasRgba(FILER.bordA), bord = await lasRgba(file), placering = JSON.parse(fs.readFileSync(placeringFil, 'utf8'));
  const rows = platsmarkeringar(bord, filtMask(bordA), placering.placements[0]);
  await skrivPng(bord, ut);
  console.log(JSON.stringify(rows));
}

if (cmd === 'form') await form(path.resolve(opt('ut', '.')));
else if (cmd === 'passa') await passa(path.resolve(args[1]), path.resolve(opt('ut')));
else if (cmd === 'markera') await markera(path.resolve(args[1]), path.resolve(opt('ut')), path.resolve(opt('placering')));
else { console.log('kommando: form, passa, markera'); process.exit(1); }
