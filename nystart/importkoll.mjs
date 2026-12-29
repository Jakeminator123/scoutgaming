// Nystart: räknar vilka filer som importerar vilka, och ställer det mot domarna.
// Läser koden i <repo> (huvudcheckouten, som står på den frysta commiten plus nystart/) och domarna i
// nystart/inventering/domar.json. Skriver:
//   nystart/inventering/importer.json   fil -> [filer den importerar], bara träffar inom repot
//   nystart/slutdomar/lage/<område>.json  läget per område: grupp, fil, dom, vem bland IN som läser filen
//   nystart/slutdomar/krockar.json      importer från IN-filer till filer som inte är IN, med läsarens sätt,
//                                       och de relativa importer som inte gick att följa
// Lägesfilerna skrivs om vid varje körning och visar läget med de domar som gäller då.
// Skriver också ut krockarna: filer med domen IN som importerar en fil som inte är IN.
// Bara statiska importer med text i klartext hittas. Sökvägar som byggs i körning, SQL och arbetsflöden
// hittas inte; de läser områdets agent för hand.
// Körs från arbetskopians rot: node nystart/importkoll.mjs <repo>
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'

const repo = process.argv[2]
if (!repo) throw new Error('ange huvudcheckouten: node nystart/importkoll.mjs <repo>')
const inv = join('nystart', 'inventering')
const facit = JSON.parse(readFileSync(join(inv, 'domar.json'), 'utf8'))
const domar = facit.domar
const alla = Object.keys(domar)
const finns = new Set(alla)
const KOD = /\.(mjs|cjs|js|jsx|ts|tsx|mts|cts)$/
const SLUT = ['', '.mjs', '.js', '.ts', '.tsx', '.jsx', '.cjs', '.json', '.mts', '/index.mjs', '/index.js', '/index.ts', '/index.tsx']

// Arbetsytornas paketnamn -> mapp och exports.
const paket = new Map()
for (const p of alla.filter((f) => f.endsWith('package.json'))) {
  try {
    const j = JSON.parse(readFileSync(join(repo, p), 'utf8'))
    if (j.name) paket.set(j.name, { mapp: posix.dirname(p), exports: j.exports, main: j.main })
  } catch {}
}
// Närmaste mapp med tsconfig eller jsconfig, för importer som börjar med @/.
const rotter = alla.filter((f) => /(^|\/)(tsconfig|jsconfig)\.json$/.test(f)).map((f) => posix.dirname(f))
const approt = (fil) => rotter.filter((r) => r === '.' || fil.startsWith(r + '/')).sort((a, b) => b.length - a.length)[0]

function prova(bas) {
  const ren = posix.normalize(bas)
  for (const s of SLUT) if (finns.has(ren + s)) return ren + s
  // En import som slutar på .js kan peka på en .ts-fil.
  const utan = ren.replace(/\.(js|mjs)$/, '')
  if (utan !== ren) for (const s of ['.ts', '.tsx', '.mts']) if (finns.has(utan + s)) return utan + s
  return null
}

function exportmal(exp, under) {
  if (!exp) return null
  if (typeof exp === 'string') return under === '.' ? exp : null
  const val = (v) => (typeof v === 'string' ? v : v && (v.import || v.default || v.node || v.require || v.types))
  if (exp[under] !== undefined) return val(exp[under])
  for (const [k, v] of Object.entries(exp)) {
    if (!k.includes('*')) continue
    const [fore, efter] = k.split('*')
    if (under.startsWith(fore) && under.endsWith(efter)) {
      const mitt = under.slice(fore.length, under.length - efter.length)
      const m = val(v)
      if (typeof m === 'string') return m.replace('*', mitt)
    }
  }
  return null
}

function los(fran, spec) {
  if (spec.startsWith('.')) return prova(posix.join(posix.dirname(fran), spec))
  if (spec.startsWith('@/') || spec.startsWith('~/')) {
    const r = approt(fran)
    return r === undefined ? null : prova(posix.join(r, spec.slice(2)))
  }
  const delar = spec.split('/')
  const namn = spec.startsWith('@') ? delar.slice(0, 2).join('/') : delar[0]
  const p = paket.get(namn)
  if (!p) return null
  const under = '.' + spec.slice(namn.length)
  const mal = exportmal(p.exports, under)
  if (mal) return prova(posix.join(p.mapp, mal))
  if (under === '.') return prova(posix.join(p.mapp, p.main || 'index'))
  return prova(posix.join(p.mapp, under))
}

const MONSTER = [
  /\bfrom\s*['"]([^'"\n]+)['"]/g,
  /\bimport\s*['"]([^'"\n]+)['"]/g,
  /\bimport\s*\(\s*['"]([^'"\n]+)['"]/g,
  /\brequire\s*\(\s*['"]([^'"\n]+)['"]/g,
  /new\s+URL\s*\(\s*['"]([^'"\n]+)['"]\s*,\s*import\.meta\.url/g,
]

const importer = {}
const lasare = {}
const olosta = []
for (const fil of alla) {
  if (!KOD.test(fil)) continue
  const full = join(repo, fil)
  if (!existsSync(full) || statSync(full).size > 3_000_000) continue
  const text = readFileSync(full, 'utf8')
  const mal = new Set()
  for (const m of MONSTER) {
    for (const t of text.matchAll(m)) {
      const hit = los(fil, t[1])
      if (hit && hit !== fil) mal.add(hit)
      else if (!hit && (t[1].startsWith('.') || t[1].startsWith('@/'))) olosta.push({ fil, import: t[1] })
    }
  }
  if (mal.size) importer[fil] = [...mal].sort()
  for (const m of mal) (lasare[m] ||= []).push(fil)
}
writeFileSync(join(inv, 'importer.json'), JSON.stringify(importer, null, 1) + '\n')

const ar = (f) => domar[f].dom
const krockar = []
for (const [fil, mal] of Object.entries(importer)) {
  if (ar(fil) !== 'IN') continue
  for (const m of mal) if (ar(m) !== 'IN') krockar.push({ fil, satt: domar[fil].satt, importerar: m, dom: ar(m) })
}

const ut = join('nystart', 'slutdomar', 'lage')
mkdirSync(ut, { recursive: true })
const omraden = [...new Set(alla.map((f) => domar[f].omrade))].sort()
for (const o of omraden) {
  const kalla = JSON.parse(readFileSync(join(inv, o + '.json'), 'utf8'))
  const grupper = kalla.grupper.map((g) => ({
    namn: g.namn,
    dom_fore_granskning: g.dom,
    skal: g.skal,
    filer: (g.filer || []).map((f) => {
      const rad = { fil: f, dom: ar(f), granskad: domar[f].granskad }
      const las = lasare[f] || []
      const iIn = las.filter((l) => ar(l) === 'IN')
      if (las.length) rad.lases_av = las.length
      if (iIn.length) rad.lases_av_in = iIn.slice(0, 8)
      const ut2 = (importer[f] || []).filter((m) => ar(m) !== 'IN')
      if (ar(f) !== 'RADERA' && ut2.length) rad.importerar_ej_in = ut2.slice(0, 8).map((m) => m + ' (' + ar(m) + ')')
      return rad
    }),
  }))
  writeFileSync(join(ut, o + '.json'), JSON.stringify({ id: o, grupper }, null, 1) + '\n')
}

const per = {}
for (const k of krockar) per[k.dom] = (per[k.dom] || 0) + 1
const raderaMedInLasare = alla.filter((f) => ar(f) === 'RADERA' && (lasare[f] || []).some((l) => ar(l) === 'IN'))
// Olösta importer: de i filer som raderas spelar ingen roll, de i filer som bärs över ska läsas för hand.
const olostaPer = { raderas: 0, flytta: 0, bind_om: 0, skriv_om: 0 }
for (const o of olosta) olostaPer[ar(o.fil) === 'IN' ? domar[o.fil].satt : 'raderas'] += 1
const olostaIn = olosta.filter((o) => ar(o.fil) === 'IN').map((o) => ({ ...o, satt: domar[o.fil].satt }))
const lasarePerSatt = {}
for (const f of new Set(krockar.map((k) => k.fil))) lasarePerSatt[domar[f].satt] = (lasarePerSatt[domar[f].satt] || 0) + 1
console.log('kodfiler med importer:', Object.keys(importer).length, 'olösta relativa importer:', olosta.length, JSON.stringify(olostaPer))
console.log('IN-filer som importerar en fil som inte är IN, per sätt:', JSON.stringify(lasarePerSatt))
console.log('IN-fil importerar fil som inte är IN:', krockar.length, JSON.stringify(per))
console.log('RADERA-filer som läses av minst en IN-fil:', raderaMedInLasare.length)
writeFileSync(join('nystart', 'slutdomar', 'krockar.json'), JSON.stringify({ in_importerar_ej_in: krockar, radera_med_in_lasare: raderaMedInLasare, lasare_per_satt: lasarePerSatt, olosta_importer: { antal: olosta.length, per_satt: olostaPer, i_filer_som_bars_over: olostaIn } }, null, 1) + '\n')
