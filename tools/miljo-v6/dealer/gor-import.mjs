#!/usr/bin/env node
// Gör astrid-import.mjs ur repots robot-import.mjs (services/studio-worker/pipelines/snabblage/skript/) med samma enda ändring i
// sak som Märtas gor-astrid-import.mjs (återställningsmappen 2026-11-06/astrid-in): landningarna skickas som egen mätning
// (PUT /admin-app/api/dealers/<id>/filmed-profile {measurement}) när leveransen har admin_export/filmed_measurement.json.
// Varför: Astrids klipp är filmbanken Standard 2:s egna bytes, och en kopia av banken får inte binda bankens egna filer
// (studio-profile.mjs: "A copy binds the dealer's own clips: never the bank's own (Kevin's) media"). Märtas undantag
// (filmBankDealer, ab4649b4c) togs bort med henne (3e209e14c). Kvittona skrivs i ../kvitton i stället för receipts/.
//   node tools/miljo-v6/dealer/gor-import.mjs --ut <mapp>   (skriptet hamnar i <mapp>/astrid-import.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { REPO } from '../lib/verktyg.mjs';

const i = process.argv.indexOf('--ut');
if (i < 0) { console.log('--ut <mapp> krävs'); process.exit(1); }
const FROM = path.join(REPO, 'services/studio-worker/pipelines/snabblage/skript/robot-import.mjs');
let text = fs.readFileSync(FROM, 'utf8');
const source = createHash('sha256').update(text).digest('hex');
const swap = (from, to, n = 1) => {
  const hits = text.split(from).length - 1;
  if (hits !== n) throw new Error(`väntade ${n} träff, fick ${hits}: ${from.slice(0, 90)}`);
  text = text.split(from).join(to);
};
swap('// Ny dealer från en Dealer Factory-leverans', `// astrid-import.mjs: gjord av tools/miljo-v6/dealer/gor-import.mjs ur robot-import.mjs (sha256 ${source.slice(0, 12)}). Enda ändringen i sak:
// admin_export/filmed_measurement.json ger egen mätning (PUT {measurement}) i stället för en kopia av en kodprofil. Kvitton i ../kvitton.
// Ny dealer från en Dealer Factory-leverans`);
swap("HERE, 'receipts'", "HERE, '..', 'kvitton'", 2);
swap("const { importedFilmedProfile } = await import(repo('apps/admin/lib/dealers/dealer-filmed-profile.mjs'));",
  "const { importedFilmedProfile, measuredFilmedProfile } = await import(repo('apps/admin/lib/dealers/dealer-filmed-profile.mjs'));");
swap("const FACTORY_PROFILE = PROFILE_READ ?? { id: null, plane: { width: 1080, height: 1920, fps: 24 }, positions: {}, takes: [] };",
  `const FACTORY_PROFILE = PROFILE_READ ?? { id: null, plane: { width: 1080, height: 1920, fps: 24 }, positions: {}, takes: [] };
// Egen mätning (Admin › Landningar, kind measured): samma serverkod som PUT {measurement} kör (dealer-filmed-profile.mjs).
const MEASUREMENT_FILE = path.join(EXPORT, 'filmed_measurement.json');
const MEASUREMENT = fs.existsSync(MEASUREMENT_FILE) ? readDelivery(MEASUREMENT_FILE, 'profile') : null;
const ownProfile = (records) => (MEASUREMENT
  ? measuredFilmedProfile({ dealerId: D.id, measurement: clone(MEASUREMENT), records, now: new Date(KK.measuredAt ?? Date.now()) })
  : importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records }));`);
swap('const NOTES = `Dealer Factory v${FACTORY_VERSION}, profil ${KK.profileId}. Ingen visuell acceptans.`;',
  "const NOTES = typeof KK.notes === 'string' ? KK.notes.slice(0, 1400) : `Dealer Factory v${FACTORY_VERSION}, profil ${KK.profileId}. Ingen visuell acceptans.`;");
swap('LOCAL.profile = importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records: simulatedRecords([]) });', 'LOCAL.profile = ownProfile(simulatedRecords([]));');
swap('const fp = importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records: recordsOf(videos) });', 'const fp = ownProfile(recordsOf(videos));');
swap('try { wanted = importedFilmedProfile({ dealerId: D.id, profile: clone(FACTORY_PROFILE), records: recordsOf(s.videos) }); }', 'try { wanted = ownProfile(recordsOf(s.videos)); }');
// Mätningens measuredAt sätts av servern: jämför profilens id (räknat utan measuredAt) i stället för hela värdet.
swap('if (!same(dealer.filmedProfile, wanted)) {', 'if (MEASUREMENT ? dealer.filmedProfile?.id !== wanted.id : !same(dealer.filmedProfile, wanted)) {');
swap('{ expectedRevision: project.revision, profile: clone(FACTORY_PROFILE) }',
  '(MEASUREMENT ? { expectedRevision: project.revision, measurement: clone(MEASUREMENT) } : { expectedRevision: project.revision, profile: clone(FACTORY_PROFILE) })');
const ut = path.resolve(process.argv[i + 1]);
fs.mkdirSync(ut, { recursive: true });
fs.writeFileSync(path.join(ut, 'astrid-import.mjs'), text);
console.log(`${path.join(ut, 'astrid-import.mjs')} ur ${path.relative(REPO, FROM)} (sha256 ${source.slice(0, 12)})`);
