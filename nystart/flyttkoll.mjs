// Nystart: flyttlistan säger var varje fil med domen IN hamnar i det nya trädet, och när.
// Stommen i etapp 3 raderar alla filer. De 500 som bärs över hämtas sedan ur historiken,
// och listan är det som säger vilka, i vilken ordning och vart.
//
//   node nystart/flyttkoll.mjs --uppdrag   skriver flyttlista/uppdrag.json: IN-filerna per uppdrag
//   node nystart/flyttkoll.mjs             kontrollerar flyttlista/<uppdrag>.json och skriver
//                                          flyttlista/kontroll.json och flyttlista/LISTA.md
//
// En rad i flyttlista/<uppdrag>.json: { fil, plats, aven, etapp, steg, not }.
//   plats  mapp i det nya trädet, med filnamn där målbilden har ett
//   aven   fler platser, när filen delas
//   etapp  3 (stommen), 4 (kärnan), 5 (ytorna), 6 (studion) eller 7 (drift)
//   steg   stegets nummer i etappen enligt MALBILD.md avsnitt 12; 0 där etappen saknar steg
// Kontrollen prövar att varje IN-fil står exakt en gång, att platsen finns i trädet, att läsriktningen
// mellan de nya platserna följer regel 1 i målbilden, och att en fil inte tas in före det den läser.
// Körs från arbetskopians rot, efter sammanstall.mjs och importkoll.mjs.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const inv = join('nystart', 'inventering')
const mapp = join('nystart', 'flyttlista')
const las = (p) => JSON.parse(readFileSync(p, 'utf8'))
const domar = las(join(inv, 'domar.json')).domar
const importer = las(join(inv, 'importer.json'))
const inFiler = Object.entries(domar).filter(([, r]) => r.dom === 'IN')
mkdirSync(mapp, { recursive: true })

// Små områden delar på ett uppdrag.
const SMA = ['admin-lib-dealers-rum', 'presentation', 'regler-dokument', 'studio-tal', 'verktyg-leverans', 'worker-gpu']
if (process.argv.includes('--uppdrag')) {
  const per = new Map()
  for (const [p, r] of inFiler) {
    const id = SMA.includes(r.omrade) ? 'smaomraden' : r.omrade
    if (!per.has(id)) per.set(id, [])
    per.get(id).push({ fil: p, omrade: r.omrade, grupp: r.grupp, satt: r.satt })
  }
  const uppdrag = [...per.entries()].sort().map(([id, filer]) => ({ id, omraden: [...new Set(filer.map((f) => f.omrade))].sort(), filer }))
  writeFileSync(join(mapp, 'uppdrag.json'), JSON.stringify({ uppdrag }, null, 1) + '\n')
  console.log('uppdrag', uppdrag.length, uppdrag.map((u) => u.id + ':' + u.filer.length).join(' '))
  process.exit(0)
}

// Trädet i MALBILD.md avsnitt 2. En plats måste börja med en av de här mapparna, eller vara en fil i roten.
const TRAD = [
  'ytor/webb', 'ytor/studio',
  'tjanster/spelserver', 'tjanster/realtidskanal', 'tjanster/dealerworker', 'tjanster/DRIFT.md',
  'spel/blackjack/kontrakt', 'spel/blackjack/karna', 'spel/blackjack/spelbord', 'spel/blackjack/klient', 'spel/blackjack/prov',
  'innehall/personer', 'innehall/dockor', 'innehall/rigg', 'innehall/rorelser', 'innehall/rorelsescheman', 'innehall/bord', 'innehall/bakgrunder', 'innehall/scener',
  'visning/scen3d', 'visning/utseende',
  'grund/konton', 'grund/bolag', 'grund/planbok', 'grund/spelbord', 'grund/publicering', 'grund/jobb', 'grund/slump', 'grund/filer', 'grund/ingress', 'grund/databas',
  'prov/fixtur', 'prov/databas', 'prov/hand',
  'verktyg', '.github/workflows', '.githooks',
]
const modul = (plats) => {
  const p = String(plats || '').replace(/\\/g, '/').replace(/\/+$/, '')
  if (p && !p.includes('/') && !TRAD.includes(p)) return 'rot'
  return TRAD.filter((t) => p === t || p.startsWith(t + '/')).sort((a, b) => b.length - a.length)[0] || null
}
const arProv = (plats) => /(^|\/)prov(\/|$)/.test(plats) || /\.test\.ts$/.test(plats)

// Regel 1: ytor och tjanster -> spel -> visning -> innehall -> grund. Syskon enligt målbildens avsnitt 4.
const RANG = { ytor: 5, tjanster: 5, spel: 4, visning: 3, innehall: 2, grund: 1 }
const INNEHALL = { bord: 1, bakgrunder: 1, personer: 1, rorelser: 2, rigg: 3, dockor: 4, rorelsescheman: 4, scener: 5 }
const SYSKON = {
  'spel/blackjack/karna': ['spel/blackjack/kontrakt'],
  'spel/blackjack/spelbord': ['spel/blackjack/karna', 'spel/blackjack/kontrakt'],
  'spel/blackjack/klient': ['spel/blackjack/kontrakt'],
  'grund/konton': ['grund/databas'],
  'grund/bolag': ['grund/konton', 'grund/databas'],
  'grund/planbok': ['grund/konton', 'grund/databas'],
  'grund/publicering': ['grund/bolag', 'grund/databas'],
  'grund/spelbord': ['grund/planbok', 'grund/publicering', 'grund/slump', 'grund/databas'],
  'grund/jobb': ['grund/databas'],
  'grund/filer': ['grund/databas'],
  'grund/slump': [],
  'grund/ingress': [],
}
function brott(a, b) {
  if (a === b || a === 'rot' || b === 'rot') return null
  const [ra] = a.split('/')
  const [rb] = b.split('/')
  if (ra === 'prov' || ra === 'verktyg' || ra.startsWith('.')) return null
  if (rb === 'prov' || rb === 'verktyg' || rb.startsWith('.')) return 'bara prov och verktyg läser ' + rb + '/'
  if (a === 'tjanster/spelserver' && (rb === 'visning' || rb === 'innehall')) return 'regel 8: spelservern läser varken visning eller innehall'
  if (a === 'spel/blackjack/klient' && ['spel/blackjack/karna', 'spel/blackjack/spelbord', 'grund/planbok', 'grund/spelbord', 'grund/databas'].includes(b)) return 'regel 7: klienten får inte med kärna, spelbord, plånbok, lagring eller databas'
  if (ra !== rb) return RANG[ra] > RANG[rb] ? null : 'regel 1: ' + ra + ' läser inte ' + rb
  if (ra === 'innehall') return INNEHALL[a.split('/')[1]] > INNEHALL[b.split('/')[1]] ? null : 'innehall: fel ordning mellan slagen'
  return (SYSKON[a] || []).includes(b) ? null : 'syskon läser inte varandra'
}

const rader = new Map()
const fel = []
const listor = readdirSync(mapp).filter((n) => n.endsWith('.json') && !['uppdrag.json', 'kontroll.json'].includes(n)).sort()
for (const namn of listor) {
  for (const r of las(join(mapp, namn)).filer || []) {
    if (!domar[r.fil]) fel.push(namn + ': okänd fil ' + r.fil)
    else if (domar[r.fil].dom !== 'IN') fel.push(namn + ': filen har inte domen IN: ' + r.fil)
    else if (rader.has(r.fil)) fel.push(namn + ': filen står två gånger: ' + r.fil)
    else rader.set(r.fil, { ...r, lista: namn })
  }
}
for (const [p] of inFiler) if (!rader.has(p)) fel.push('saknas i flyttlistan: ' + p)

const STEG = { 3: [0, 0], 4: [1, 8], 5: [1, 3], 6: [1, 3], 7: [0, 0] }
for (const [p, r] of rader) {
  const platser = [r.plats, ...(r.aven || [])]
  for (const pl of platser) if (!modul(pl)) fel.push('platsen finns inte i trädet: ' + pl + ' (' + p + ')')
  if (!STEG[r.etapp]) fel.push('okänd etapp ' + r.etapp + ': ' + p)
  else if (!Number.isInteger(r.steg) || r.steg < STEG[r.etapp][0] || r.steg > STEG[r.etapp][1]) fel.push('steg ' + r.steg + ' finns inte i etapp ' + r.etapp + ': ' + p)
}

// Läsriktning och ordning, för importer mellan två filer som båda bärs över.
const riktning = []
const ordning = []
const nar = (r) => r.etapp * 10 + r.steg
for (const [p, r] of rader) {
  const fran = modul(r.plats)
  if (!fran || arProv(r.plats)) continue
  for (const q of importer[p] || []) {
    const m = rader.get(q)
    if (!m || q === p) continue
    const till = [m.plats, ...(m.aven || [])].map(modul).filter(Boolean)
    const skal = till.map((t) => brott(fran, t))
    // Delas den lästa filen räcker det att en av dess platser får läsas.
    if (till.length && skal.every(Boolean)) riktning.push({ fil: p, satt: domar[p].satt, plats: r.plats, laser: q, dess_plats: m.plats, skal: skal[0] })
    if (STEG[r.etapp] && STEG[m.etapp] && nar(m) > nar(r)) ordning.push({ fil: p, satt: domar[p].satt, nar: r.etapp + '.' + r.steg, laser: q, dess_nar: m.etapp + '.' + m.steg })
  }
}
const perSatt = (lista) => lista.reduce((ut, x) => ({ ...ut, [x.satt]: (ut[x.satt] || 0) + 1 }), {})
const perEtapp = {}
const perRot = {}
for (const [p, r] of rader) {
  const k = r.etapp + '.' + r.steg
  perEtapp[k] = (perEtapp[k] || 0) + 1
  const m = modul(r.plats) || 'okänd'
  perRot[m] = (perRot[m] || 0) + 1
}
const sorterad = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })))
const ut = {
  in_filer: inFiler.length,
  i_listan: rader.size,
  per_etapp_och_steg: sorterad(perEtapp),
  per_plats: sorterad(perRot),
  fel,
  lasriktning: { antal: riktning.length, per_satt: perSatt(riktning), rader: riktning },
  ordning: { antal: ordning.length, per_satt: perSatt(ordning), rader: ordning },
}
writeFileSync(join(mapp, 'kontroll.json'), JSON.stringify(ut, null, 1) + '\n')

// En läsbar lista, sorterad på etapp, steg och plats.
const SATT = { flytta: 'flytta', bind_om: 'bind om', skriv_om: 'skriv om' }
const alla = [...rader.entries()].sort(([a, x], [b, y]) => nar(x) - nar(y) || String(x.plats).localeCompare(String(y.plats), 'en') || a.localeCompare(b, 'en'))
const md = [
  '# Flyttlistan',
  '',
  'Var varje fil som bärs över hamnar, och i vilket steg. Skriven av [flyttkoll.mjs](../flyttkoll.mjs) ur listorna i den här mappen; ändra där och kör om. Etapper och steg står i [MALBILD.md](../MALBILD.md) avsnitt 12. Den gamla filen läses med `git show 09a3002b:<sökväg>`.',
  '',
]
let rubrik = ''
for (const [p, r] of alla) {
  const k = 'Etapp ' + r.etapp + (r.steg ? ', steg ' + r.steg : '')
  if (k !== rubrik) {
    rubrik = k
    md.push('', '## ' + k, '', '| Dagens fil | Ny plats | Sätt | Not |', '|---|---|---|---|')
  }
  const plats = [r.plats, ...(r.aven || [])].map((x) => '`' + x + '`').join(', ')
  md.push('| `' + p + '` | ' + plats + ' | ' + (SATT[domar[p].satt] || '') + ' | ' + String(r.not || '').replace(/\|/g, '/').replace(/\s+/g, ' ') + ' |')
}
writeFileSync(join(mapp, 'LISTA.md'), md.join('\n') + '\n')

console.log('IN-filer', inFiler.length, 'i listan', rader.size, 'listor', listor.length)
console.log('per etapp och steg', JSON.stringify(ut.per_etapp_och_steg))
console.log('läsriktning', riktning.length, JSON.stringify(ut.lasriktning.per_satt), 'ordning', ordning.length, JSON.stringify(ut.ordning.per_satt))
if (fel.length) {
  console.log('FEL (' + fel.length + '):')
  for (const f of fel.slice(0, 40)) console.log(' - ' + f)
  process.exitCode = 1
}
