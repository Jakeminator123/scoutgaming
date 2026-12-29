// Nystart: sammanställer inventeringens domar efter motgranskningen och efter slutdomarna.
// Läser nystart/inventering/<område>.json och granskning-<n>.json och skriver domar.json:
// en rad per spårad fil med område, grupp och dom. Kontrollerar att varje fil har exakt en dom.
// En granskares ändring med tom fillista gäller hela gruppen; en ändring med fillista är ett undantag
// och går före. Är två granskare oense om en fil blir domen OSAKER.
// Finns nystart/slutdomar/<område>.json läggs slutdomarna på efteråt: först områdets egna ändringar
// (tom fillista = alla filer i gruppen som har domen "fran"), sedan motläsarens i kontroll-<område>.json.
// Sist läggs ledarens avgöranden i slutdomar/ledaren.json på: uttryckliga filer med ny dom och skäl.
// Varje fil med slutdomen IN får ett sätt: flytta, bind_om eller skriv_om.
// Körs från arbetskopians rot: node nystart/sammanstall.mjs <sha>
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
for (const rad of domar.values()) efter[rad.dom] += 1

// Slutdomarna från etapp 2b.
const slutmapp = join('nystart', 'slutdomar')
const SATT = ['flytta', 'bind_om', 'skriv_om']
const slut = { omraden: [], motlasta: [], flyttar: {}, motlasaren_andrade: 0, ledaren_andrade: 0, ledaren_bytte_satt: 0, fragor: [] }
const lasSlut = (namn) => {
  try {
    return JSON.parse(readFileSync(join(slutmapp, namn), 'utf8'))
  } catch (e) {
    fel.push('slutdomar/' + namn + ' går inte att läsa: ' + String(e.message).slice(0, 80))
    return null
  }
}
const omraden = [...new Set([...domar.values()].map((r) => r.omrade))].sort()
const foreSlut = new Map([...domar.entries()].map(([p, r]) => [p, r.dom]))
for (const o of existsSync(slutmapp) ? omraden : []) {
  if (!existsSync(join(slutmapp, o + '.json'))) continue
  const d = lasSlut(o + '.json')
  if (!d) continue
  slut.omraden.push(o)
  for (const f of d.fragor || []) slut.fragor.push(o + ': ' + f)
  const iGrupp = (g) => [...domar.entries()].filter(([, r]) => r.omrade === o && r.grupp === g)
  const fore = new Map([...domar.entries()].filter(([, r]) => r.omrade === o).map(([p, r]) => [p, r.dom]))
  // Gruppändringar först, sedan undantagen med uttryckliga sökvägar.
  const ordnade = [...(d.andringar || [])].sort((x, y) => Number((x.filer || []).length > 0) - Number((y.filer || []).length > 0))
  for (const a of ordnade) {
    if (!['IN', 'RADERA'].includes(a.till) || !(a.fran in efter)) {
      fel.push('slutdomar/' + o + ': okänd dom (' + a.fran + ' -> ' + a.till + ') i ' + a.grupp)
      continue
    }
    const hela = iGrupp(a.grupp)
    if (!hela.length) {
      fel.push('slutdomar/' + o + ': hittar inte gruppen ' + a.grupp)
      continue
    }
    const berorda = (a.filer || []).length ? a.filer : hela.filter(([p]) => fore.get(p) === a.fran).map(([p]) => p)
    for (const p of berorda) {
      const rad = domar.get(p)
      if (!rad || rad.omrade !== o) {
        fel.push('slutdomar/' + o + ' ändrar en fil utanför området: ' + p)
        continue
      }
      // En post med sökväg ska utgå från filens verkliga dom före slutdomarna.
      if (fore.get(p) !== a.fran) fel.push('slutdomar/' + o + ': ' + p + ' var ' + fore.get(p) + ', slutdomen utgick från ' + a.fran)
      rad.dom = a.till
      rad.slutdom = true
    }
  }
  const satt = (poster) => {
    for (const s of [...poster].sort((x, y) => Number((x.filer || []).length > 0) - Number((y.filer || []).length > 0))) {
      if (!SATT.includes(s.satt)) {
        fel.push('slutdomar/' + o + ': okänt sätt ' + s.satt)
        continue
      }
      const berorda = (s.filer || []).length ? s.filer : iGrupp(s.grupp).map(([p]) => p)
      for (const p of berorda) {
        const rad = domar.get(p)
        if (!rad) fel.push('slutdomar/' + o + ': sätt för en fil utan dom: ' + p)
        else if (rad.omrade !== o) fel.push('slutdomar/' + o + ': sätt för en fil utanför området: ' + p)
        else if (rad.dom === 'IN') rad.satt = s.satt
      }
    }
  }
  satt(d.in_satt || [])
  if (existsSync(join(slutmapp, 'kontroll-' + o + '.json'))) {
    const k = lasSlut('kontroll-' + o + '.json')
    if (k) {
      slut.motlasta.push(o)
      for (const a of k.andringar || []) {
        if (!['IN', 'RADERA'].includes(a.till)) {
          fel.push('kontroll-' + o + ': okänd dom ' + a.till)
          continue
        }
        for (const p of a.filer || []) {
          const rad = domar.get(p)
          if (!rad || rad.omrade !== o) {
            fel.push('kontroll-' + o + ' ändrar en fil utanför området: ' + p)
            continue
          }
          // Motläsaren ska utgå från områdets slutdom.
          if (a.fran && rad.dom !== a.fran && rad.dom !== a.till) fel.push('kontroll-' + o + ': ' + p + ' var ' + rad.dom + ', motläsaren utgick från ' + a.fran)
          if (rad.dom !== a.till) {
            slut.motlasaren_andrade += 1
            rad.dom = a.till
            if (a.till === 'RADERA') delete rad.satt
          }
          rad.motlast = true
        }
      }
      satt((k.satt_andringar || []).map((s) => ({ ...s, filer: s.filer || [] })).filter((s) => s.filer.length))
    }
  }
  for (const [, r] of domar.entries()) if (r.omrade === o && r.dom !== 'IN') delete r.satt
}

// Ledarens avgöranden går sist och gäller över både slutdom och motläsning.
if (existsSync(join(slutmapp, 'ledaren.json'))) {
  const l = lasSlut('ledaren.json')
  for (const a of (l && l.andringar) || []) {
    if (!['IN', 'RADERA'].includes(a.till) || !a.skal) {
      fel.push('ledaren.json: ändring utan giltig dom eller skäl')
      continue
    }
    for (const p of a.filer || []) {
      const rad = domar.get(p)
      if (!rad) {
        fel.push('ledaren.json ändrar en fil utan dom: ' + p)
        continue
      }
      if (rad.dom !== a.till) slut.ledaren_andrade += 1
      else if (SATT.includes(a.satt) && rad.satt !== a.satt) slut.ledaren_bytte_satt += 1
      rad.dom = a.till
      rad.ledaren = true
      if (a.till === 'RADERA') delete rad.satt
      else if (SATT.includes(a.satt)) rad.satt = a.satt
    }
  }
}
// Räknas per fil, från domen efter motgranskningen till den slutliga domen.
for (const [p, r] of domar.entries()) {
  if (!slut.omraden.includes(r.omrade)) continue
  const nyckel = foreSlut.get(p) + ' -> ' + r.dom
  if (foreSlut.get(p) !== r.dom) slut.flyttar[nyckel] = (slut.flyttar[nyckel] || 0) + 1
}

const efterSlut = { IN: 0, RADERA: 0, OSAKER: 0 }
const perSatt = { flytta: 0, bind_om: 0, skriv_om: 0, saknas: 0 }
const perOmrade = {}
for (const rad of domar.values()) {
  efterSlut[rad.dom] += 1
  perOmrade[rad.omrade] ||= { IN: 0, RADERA: 0, OSAKER: 0 }
  perOmrade[rad.omrade][rad.dom] += 1
  if (rad.dom === 'IN' && slut.omraden.includes(rad.omrade)) perSatt[rad.satt || 'saknas'] += 1
}
if (slut.omraden.length) {
  const kvar = [...domar.entries()].filter(([, r]) => r.dom === 'OSAKER' && slut.omraden.includes(r.omrade)).map(([p]) => p)
  for (const p of kvar.slice(0, 60)) fel.push('fortfarande OSAKER efter slutdom: ' + p)
  if (kvar.length > 60) fel.push('… och ' + (kvar.length - 60) + ' till som fortfarande är OSAKER')
  const utan = [...domar.entries()].filter(([, r]) => r.dom === 'IN' && slut.omraden.includes(r.omrade) && !r.satt).map(([p]) => p)
  for (const p of utan.slice(0, 60)) fel.push('IN utan sätt: ' + p)
  if (utan.length > 60) fel.push('… och ' + (utan.length - 60) + ' till som är IN utan sätt')
}
const ut = {
  sha,
  filer: sparade.length,
  fore_granskning: fore,
  efter_granskning: efter,
  flyttade_av_granskning: flyttar,
  stickprov,
  granskare_oense: oeniga,
  efter_slutdomar: efterSlut,
  slutdomar: {
    omraden_med_slutdom: slut.omraden.length,
    omraden_motlasta: slut.motlasta.length,
    flyttar: slut.flyttar,
    motlasaren_andrade: slut.motlasaren_andrade,
    ledaren_andrade: slut.ledaren_andrade,
    ledaren_bytte_satt: slut.ledaren_bytte_satt,
    in_per_satt: perSatt,
    fragor: slut.fragor,
  },
  per_omrade: perOmrade,
  domar: Object.fromEntries(
    [...domar.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'en'))
      .map(([p, r]) => [p, { omrade: r.omrade, grupp: r.grupp, dom: r.dom, granskad: Boolean(r.granskad), ...(r.satt ? { satt: r.satt } : {}), ...(r.motlast ? { motlast: true } : {}), ...(r.ledaren ? { ledaren: true } : {}) }]),
  ),
}
writeFileSync(join(mapp, 'domar.json'), JSON.stringify(ut, null, 1) + '\n')
console.log('filer', sparade.length, 'med dom', domar.size)
console.log('före granskning', JSON.stringify(fore))
console.log('efter granskning', JSON.stringify(efter))
console.log('flyttar', JSON.stringify(flyttar), 'stickprov', stickprov)
if (slut.omraden.length) {
  console.log('efter slutdomar', JSON.stringify(efterSlut), 'områden', slut.omraden.length, 'motlästa', slut.motlasta.length)
  console.log('slutdomarnas flyttar', JSON.stringify(slut.flyttar), 'motläsaren ändrade', slut.motlasaren_andrade, 'ledaren ändrade', slut.ledaren_andrade, 'och bytte sätt på', slut.ledaren_bytte_satt, 'sätt', JSON.stringify(perSatt))
}
console.table(perOmrade)
if (oeniga.length) console.log('granskare oense, dom OSAKER:', oeniga)
if (fel.length) {
  console.log('FEL (' + fel.length + '):')
  for (const f of fel.slice(0, 40)) console.log(' - ' + f)
  process.exitCode = 1
}
