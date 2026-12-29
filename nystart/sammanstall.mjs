// Nystart: sammanställer inventeringens domar efter motgranskningen.
// Läser nystart/inventering/<område>.json och granskning-<n>.json och skriver domar.json:
// en rad per spårad fil med område, grupp och dom. Kontrollerar att varje fil har exakt en dom.
// En granskares ändring med tom fillista gäller hela gruppen; en ändring med fillista är ett undantag
// och går före. Är två granskare oense om en fil blir domen OSAKER.
// Körs från arbetskopians rot: node nystart/sammanstall.mjs <sha>
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const sha = process.argv[2]
if (!sha) throw new Error('ange commit: node nystart/sammanstall.mjs <sha>')
const mapp = join('nystart', 'inventering')
const sparade = execFileSync('git', ['ls-tree', '-r', '--name-only', sha], { maxBuffer: 1 << 26 })
  .toString()
  .split('\n')
  .filter(Boolean)
const kanda = new Set(sparade)
const las = (namn) => JSON.parse(readFileSync(join(mapp, namn), 'utf8'))
const filer = readdirSync(mapp).filter((n) => n.endsWith('.json')).sort()

const domar = new Map()
const fel = []
const fore = { IN: 0, RADERA: 0, OSAKER: 0 }
for (const namn of filer) {
  const d = las(namn)
  if (!Array.isArray(d.grupper)) continue
  for (const g of d.grupper) {
    for (const p of g.filer || []) {
      if (!kanda.has(p)) fel.push('okänd sökväg i ' + namn + ': ' + p)
      if (domar.has(p)) fel.push('dubbel dom: ' + p)
      if (!(g.dom in fore)) fel.push('okänd dom ' + g.dom + ' i ' + namn)
      domar.set(p, { omrade: d.id, grupp: g.namn, dom: g.dom, granskad: false })
      fore[g.dom] += 1
    }
  }
}
for (const p of sparade) if (!domar.has(p)) fel.push('saknar dom: ' + p)

const flyttar = {}
const oeniga = []
let stickprov = 0
for (const namn of filer.filter((n) => n.startsWith('granskning-'))) {
  const d = las(namn)
  stickprov += (d.stickprov || []).length
  // Gruppändringar först, så att samma granskares undantag för enskilda filer vinner.
  const ordnade = [...(d.andringar || [])].sort((x, y) => (x.filer || []).length - (y.filer || []).length)
  for (const a of ordnade) {
    if (!(a.till in fore) || !(a.fran in fore)) {
      fel.push(namn + ': okänd dom i ändring (' + a.fran + ' -> ' + a.till + ') för ' + a.omrade + ' / ' + a.grupp)
      continue
    }
    // En ändring utan fillista gäller hela gruppen.
    const hela = [...domar.entries()].filter(([, r]) => r.omrade === a.omrade && r.grupp === a.grupp).map(([p]) => p)
    const berorda = (a.filer || []).length ? a.filer : hela
    if (!hela.length) fel.push(namn + ': hittar inte gruppen ' + a.omrade + ' / ' + a.grupp)
    for (const p of berorda) {
      const rad = domar.get(p)
      if (!rad) {
        fel.push(namn + ' ändrar en fil utan dom: ' + p)
        continue
      }
      // Två granskare kan ha ändrat samma fil. Är de oense blir domen OSAKER.
      if (rad.omrade !== a.omrade) fel.push(namn + ': ' + p + ' ligger i ' + rad.omrade + ', inte i ' + a.omrade)
      const oense = rad.granskad && rad.granskad !== namn && rad.dom !== a.till
      if (rad.dom !== a.fran && !rad.granskad) fel.push(namn + ': ' + p + ' var ' + rad.dom + ', granskaren utgick från ' + a.fran)
      const till = oense ? 'OSAKER' : a.till
      if (oense) oeniga.push(p + ': ' + rad.dom + ' mot ' + a.till)
      const nyckel = rad.dom + ' -> ' + till
      if (rad.dom !== till) flyttar[nyckel] = (flyttar[nyckel] || 0) + 1
      rad.dom = till
      rad.granskad = namn
    }
  }
}

const efter = { IN: 0, RADERA: 0, OSAKER: 0 }
const perOmrade = {}
for (const rad of domar.values()) {
  efter[rad.dom] += 1
  perOmrade[rad.omrade] ||= { IN: 0, RADERA: 0, OSAKER: 0 }
  perOmrade[rad.omrade][rad.dom] += 1
}
const ut = {
  sha,
  filer: sparade.length,
  fore_granskning: fore,
  efter_granskning: efter,
  flyttade_av_granskning: flyttar,
  stickprov,
  granskare_oense: oeniga,
  per_omrade: perOmrade,
  domar: Object.fromEntries(
    [...domar.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'en'))
      .map(([p, r]) => [p, { ...r, granskad: Boolean(r.granskad) }]),
  ),
}
writeFileSync(join(mapp, 'domar.json'), JSON.stringify(ut, null, 1) + '\n')
console.log('filer', sparade.length, 'med dom', domar.size)
console.log('före granskning', JSON.stringify(fore))
console.log('efter granskning', JSON.stringify(efter))
console.log('flyttar', JSON.stringify(flyttar), 'stickprov', stickprov)
console.table(perOmrade)
if (oeniga.length) console.log('granskare oense, dom OSAKER:', oeniga)
if (fel.length) {
  console.log('FEL (' + fel.length + '):')
  for (const f of fel.slice(0, 40)) console.log(' - ' + f)
  process.exitCode = 1
}
