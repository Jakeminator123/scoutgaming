#!/usr/bin/env node
// Materialen i v6 ur valda kandidater: fil, V3-manifest, kontur, placering och kontrollbild. Gratis och lokalt.
//   node tools/miljo-v6/material.mjs kasinohallen --kandidat <K*.png> [--ut <mapp>]
//        bakgrunden i scenramens 1920 × 1440 (lanczos) + kasinohallen.png.v3.json + matt.json (alla kandidater i kandidater/)
//   node tools/miljo-v6/material.mjs bord <svart|gront> --kandidat <passad.png> [--bakgrund <png>] [--ut <mapp>]
//        bordsbilden (Gröna bordet får sina platsmarkeringar), kontur.json ur alfan, V3-manifest med Standard 2-placeringen,
//        kontroll.png (1920 × 1080: bakgrund, Astrids VILA nycklad, kropp bakom och händer framför bordet) och kontroll.json
import fs from 'node:fs';
import path from 'node:path';
import { matBakgrund, valjBakgrund } from '../../services/studio-worker/pipelines/snabblage/lib/bakgrund.mjs';
import { TABLE_STANDARD } from '../../packages/presentation/contracts/table-standard.mjs';
import { BORD, filtMask } from './lib/bord.mjs';
import { dealerFarger, komponera } from './lib/kontroll.mjs';
import { avvikelse, konturBrak, matKontur, overkant, alfaAv } from './lib/kontur.mjs';
import { FILMBANK, manifestFor, passaPlacering } from './lib/manifest.mjs';
import { platsmarkeringar } from './lib/tryck.mjs';
import { FILER, TOOLS, V6, lasRgba, sha256File, sharp, skrivJson, skrivPng } from './lib/verktyg.mjs';

const args = process.argv.slice(2), cmd = args[0];
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
const MATT_DATUM = '2026-11-07';
const NAMN = { svart: { fil: 'svarta-bordet', namn: 'Svarta bordet' }, gront: { fil: 'grona-bordet', namn: 'Gröna bordet' } };

async function kasinohallen() {
  const kandidat = path.resolve(opt('kandidat')), ut = path.resolve(opt('ut', `${V6}/kasinohallen`));
  const dir = path.dirname(kandidat), filer = fs.readdirSync(dir).filter(f => /^K.*\.png$/.test(f)).map(f => path.join(dir, f));
  const farger = dealerFarger(await lasRgba(FILER.vila)), rows = [];
  for (const file of filer) rows.push({ kandidat: path.basename(file, '.png'), ...(await matBakgrund({ tools: TOOLS }, file, farger)) });
  const regel = valjBakgrund(rows), vald = path.basename(kandidat, '.png');
  const fil = path.join(ut, 'kasinohallen.png');
  await sharp()(kandidat).resize(1920, 1440, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toFile(fil);
  const sha = sha256File(fil);
  const { manifest, check } = await manifestFor(fil, { kind: 'background', assetVersion: `kasinohallen-${sha.slice(0, 12)}`, recipeId: 'miljo-v6-kasinohallen',
    sourceSha256: sha256File(kandidat), ffprobe: TOOLS.ffprobe });
  skrivJson(`${fil}.v3.json`, manifest);
  const slut = await matBakgrund({ tools: TOOLS }, fil, farger);
  skrivJson(path.join(ut, 'matt.json'), { farger, kandidater: rows.map(({ fil: f, ...r }) => ({ fil: path.basename(f), ...r })), regel, vald,
    kasinohallen: { fil: 'kasinohallen.png', sha256: sha, ...Object.fromEntries(Object.entries(slut).filter(([k]) => k !== 'fil' && k !== 'sha256')) }, v3: check, at: new Date().toISOString() });
  console.log(`regeln väljer ${regel.vald}; vald ${vald} → ${fil} (${sha.slice(0, 12)}), min kontrast ${slut.minKontrast}, golvkvot ${slut.golvKvot}`);
}

async function bord(sort) {
  const { fil: namn } = NAMN[sort], ut = path.resolve(opt('ut', `${V6}/bord/${sort}`)), kandidat = path.resolve(opt('kandidat'));
  const bakgrundFil = path.resolve(opt('bakgrund', `${V6}/kasinohallen/kasinohallen.png`));
  const bordA = await lasRgba(FILER.bordA), filt = filtMask(bordA), bild = await lasRgba(kandidat);
  const bas = JSON.parse(fs.readFileSync(FILER.bordAStandard2, 'utf8')).placements.find(row => row.filmBank === FILMBANK);
  const { placement, flytt, glapp } = passaPlacering(bas, { tableSize: BORD, measuredAt: MATT_DATUM,
    note: `Förslag (miljö v6): bord A:s Standard 2-placering med dealern flyttad så att planets rad 737 möter relingens överkant i mittkolumnen. Samma alfa som bord A.` });
  let markeringar = null;
  if (sort === 'gront') markeringar = platsmarkeringar(bild, filt, placement);
  const fil = path.join(ut, `${namn}.png`);
  await skrivPng(bild, fil);
  // Konturen ur den sparade filens alfa (som J3_RAIL mättes) och jämförd med standardens J3-kontur.
  const sparad = await lasRgba(fil), kontur = matKontur(sparad), top = overkant({ width: sparad.width, height: sparad.height, alpha: alfaAv(sparad) });
  const j3 = TABLE_STANDARD.contour.map(([x, y]) => [x * BORD.width, y * BORD.height]), motJ3 = avvikelse(top, j3);
  const alfaLikaBordA = sparad.data.every((v, i) => i % 4 !== 3 || v === bordA.data[i]);
  const konturJson = { fil: `${namn}.png`, matt: 'första raden med alfa >= 128 per kolumn, förenklad (Ramer–Douglas–Peucker) till högst 16 punkter',
    px: kontur.px, brak: konturBrak(kontur.px, BORD), punkter: kontur.px.length, toleransPx: kontur.tolerans, maxAvvikelsePx: Math.round(kontur.max * 100) / 100,
    medelAvvikelsePx: Math.round(kontur.medel * 100) / 100, kolumner: kontur.kolumner, j3: { punkter: j3.length, maxAvvikelsePx: Math.round(motJ3.max * 100) / 100,
      medelAvvikelsePx: Math.round(motJ3.medel * 100) / 100 }, alfaLikaBordA, scenensKontur: 'TABLE_STANDARD.contour (J3): alfan är bord A:s byte för byte, så tableContourFor ger J3' };
  skrivJson(path.join(ut, 'kontur.json'), konturJson);
  const sha = sha256File(fil);
  const { manifest, check } = await manifestFor(fil, { kind: 'table', assetVersion: `${namn}-j3-${sha.slice(0, 12)}-standard-2`, recipeId: `miljo-v6-${namn}`,
    sourceSha256: sha256File(path.join(path.dirname(path.dirname(kandidat)), 'kandidater', path.basename(kandidat))), placements: [placement], ffprobe: TOOLS.ffprobe });
  skrivJson(`${fil}.v3.json`, manifest);
  // Kontrollbilden på datorn och måtten i båda layouterna.
  const bakgrund = await lasRgba(bakgrundFil), vila = await lasRgba(FILER.vila), contour = TABLE_STANDARD.contour;
  const dator = komponera({ bakgrund, vila, bord: sparad, contour, placement, layout: 'desktop', filt });
  await skrivPng(dator.bild, path.join(ut, 'kontroll.png'));
  const mobil = komponera({ bakgrund, vila, bord: sparad, contour, placement, layout: 'mobile', filt });
  await skrivPng(mobil.bild, path.join(ut, 'kontroll-mobil.png'));
  const fore = komponera({ bakgrund, vila, bord: sparad, contour, placement: bas, layout: 'desktop', filt }).matt;
  skrivJson(path.join(ut, 'kontroll.json'), { bord: `${namn}.png`, sha256: sha, bakgrund: path.basename(bakgrundFil), bakgrundSha256: sha256File(bakgrundFil),
    dealer: 'Astrid, VILA (standard-2/astrid2-v1/pose_references/VILA.png), nycklad med dealerns standardnyckel', kontur: 'TABLE_STANDARD.contour (J3)',
    flyttPx: flytt, glappEfterFlyttPx: glapp, dator: dator.matt, mobil: mobil.matt, borAPlaceringUtanFlytt: { glappKonturPx: fore.glappKonturPx, glappAlfaPx: fore.glappAlfaPx },
    ...(markeringar ? { platsmarkeringar: markeringar } : {}), v3: check, at: new Date().toISOString() });
  console.log(`${fil} ${sha.slice(0, 12)} · kontur ${kontur.px.length} p, max ${kontur.max.toFixed(2)} px; J3 max ${motJ3.max.toFixed(2)} px · alfa = bord A: ${alfaLikaBordA}`);
  console.log(`flytt ${JSON.stringify(flytt)} → glapp ${JSON.stringify(glapp)} · dator ${JSON.stringify(dator.matt)}`);
  console.log(`mobil ${JSON.stringify(mobil.matt)}`);
}

if (cmd === 'kasinohallen') await kasinohallen();
else if (cmd === 'bord' && NAMN[args[1]]) await bord(args[1]);
else { console.log('kommando: kasinohallen | bord svart|gront'); process.exit(1); }
