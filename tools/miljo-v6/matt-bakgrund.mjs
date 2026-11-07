#!/usr/bin/env node
// Mäter bakgrundskandidater med snabblägets egna mått (bakgrund.mjs matBakgrund: kontrast i väggzonen mot dealerns hår och
// plagg, golvets kanttäthet mot bildens median) och väljer med valjBakgrund. Hår- och plaggfärgen mäts i Astrids VILA.
//   node tools/miljo-v6/matt-bakgrund.mjs <png>... [--ut matt.json]
import path from 'node:path';
import { matBakgrund, valjBakgrund } from '../../services/studio-worker/pipelines/snabblage/lib/bakgrund.mjs';
import { FILER, TOOLS, lasRgba, skrivJson } from './lib/verktyg.mjs';
import { dealerFarger } from './lib/kontroll.mjs';

const args = process.argv.slice(2), ut = args.includes('--ut') ? args[args.indexOf('--ut') + 1] : null;
const files = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--ut');
const farger = dealerFarger(await lasRgba(FILER.vila));
console.log(`Astrid: hår ${farger.harfarg.join(',')} · plagg ${farger.kladfarg.join(',')}`);
const ctx = { tools: TOOLS };
const rows = [];
for (const file of files) rows.push({ kandidat: path.basename(file, '.png'), ...(await matBakgrund(ctx, file, farger)) });
for (const r of rows) console.log(`${r.kandidat}: vägg ${r.vaggMedel.join(',')} kontrast hår ${r.kontrastHar} plagg ${r.kontrastKlad} (min ${r.minKontrast}) · golv ${r.golvKanttathet}/${r.bildMedian} = ${r.golvKvot}`);
const val = valjBakgrund(rows);
console.log(`val: ${val.vald} (${val.regel})`);
if (ut) skrivJson(ut, { farger, rows: rows.map(({ fil, ...r }) => ({ fil: path.basename(fil), ...r })), ...val, at: new Date().toISOString() });
