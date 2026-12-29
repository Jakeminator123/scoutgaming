// Nystart: vilket spår har varje raderingsdom?
// Läser inventeringen, granskningarna, slutdomarna, motläsningarna, ledarens avgöranden och,
// om den finns, raderingskontrollen i slutdomar/raderingskoll/. Skriver slutdomar/spar.json:
// antal per slag av spår och listan över filer med domen RADERA som ingen har prövat var för sig.
// En fil räknas som prövad var för sig när minst ett av detta gäller:
//   stickprov      en granskare i etapp 1 tog filen som stickprov
//   slutpost       områdets slutdom nämner filen med sökväg
//   lasarpost      områdets slutdom har en post i radera_med_lasare för filen
//   provad         motläsaren prövade filen
//   motlast        motläsaren ändrade filens dom
//   ledaren        ledaren avgjorde filen
//   raderingskoll  raderingskontrollen prövade filen
// Allt annat är gruppbeslut: domen gäller gruppen filen ligger i, och ingen har öppnat just den filen
// för domens skull.
// Körs från arbetskopians rot, efter sammanstall.mjs: node nystart/sparkoll.mjs
// Med --omgangar skrivs också slutdomar/omgangar.json: filerna med bara gruppbeslut, delade per område
// i omgångar om högst 85 filer. Det är raderingskontrollens arbetslista och skrivs en gång, före kontrollen.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const inv = join('nystart', 'inventering')
const slut = join('nystart', 'slutdomar')
const las = (p) => JSON.parse(readFileSync(p, 'utf8'))
const domar = las(join(inv, 'domar.json')).domar

const spar = new Map(Object.keys(domar).map((p) => [p, { forsta: null, granskning: null }]))
const fel = []
const hamta = (p, kalla) => {
  const s = spar.get(p)
  if (!s) fel.push(kalla + ' nämner en fil utan dom: ' + p)
  return s
}

// Etapp 1: gruppens dom, sedan granskarnas ändringar och stickprov.
const grupper = new Map()
for (const namn of readdirSync(inv).filter((n) => n.endsWith('.json')).sort()) {
  const d = las(join(inv, namn))
  if (!Array.isArray(d.grupper)) continue
  for (const g of d.grupper) {
    grupper.set(d.id + '\n' + g.namn, g.filer || [])
    for (const p of g.filer || []) {
      const s = hamta(p, namn)
      if (s) s.forsta = g.dom
    }
  }
}
for (const namn of readdirSync(inv).filter((n) => n.startsWith('granskning-')).sort()) {
  const d = las(join(inv, namn))
  for (const a of d.andringar || []) {
    const berorda = (a.filer || []).length ? a.filer : grupper.get(a.omrade + '\n' + a.grupp) || []
    for (const p of berorda) {
      const s = hamta(p, namn)
      if (s) s.granskning = a.till
    }
  }
  for (const k of d.stickprov || []) {
    const s = k.fil && spar.get(k.fil)
    if (s) s.stickprov = true
  }
}

// Etapp 2b: områdets slutdom och motläsarens kontroll.
const omraden = [...new Set(Object.values(domar).map((r) => r.omrade))].sort()
for (const o of omraden) {
  const fil = join(slut, o + '.json')
  if (existsSync(fil)) {
    const d = las(fil)
    for (const a of d.andringar || []) {
      const uttryckliga = (a.filer || []).length > 0
      const berorda = uttryckliga ? a.filer : grupper.get(o + '\n' + a.grupp) || []
      for (const p of berorda) {
        const s = hamta(p, 'slutdomar/' + o)
        if (!s) continue
        if (uttryckliga) s.slutpost = 'fil'
        else if (!s.slutpost) s.slutpost = 'grupp'
      }
    }
    for (const r of d.radera_med_lasare || []) {
      const s = r.fil && spar.get(r.fil)
      if (s) s.lasarpost = true
    }
  }
  const kontroll = join(slut, 'kontroll-' + o + '.json')
  if (existsSync(kontroll)) {
    const k = las(kontroll)
    for (const p of k.provade || []) {
      const s = p.fil && spar.get(p.fil)
      if (s) s.provad = true
    }
    for (const a of k.andringar || []) for (const p of a.filer || []) {
      const s = hamta(p, 'kontroll-' + o)
      if (s) s.motlast = true
    }
  }
}
if (existsSync(join(slut, 'ledaren.json'))) {
  for (const a of las(join(slut, 'ledaren.json')).andringar || []) for (const p of a.filer || []) {
    const s = hamta(p, 'ledaren.json')
    if (s) s.ledaren = true
  }
}

// Raderingskontrollen: en fil per omgång, med en rad per prövad fil. Domarnas filer (dom-<n>.json)
// avgör de domar som omgången sa inte höll: haller, krav (filen raderas, kravet skrivs in) eller in.
const kollmapp = join(slut, 'raderingskoll')
const kollnamn = existsSync(kollmapp) ? readdirSync(kollmapp).filter((n) => n.endsWith('.json')).sort() : []
const kravlista = []
let kollfiler = 0
for (const namn of kollnamn.filter((n) => !n.startsWith('dom-'))) {
  kollfiler += 1
  for (const p of las(join(kollmapp, namn)).provade || []) {
    const s = hamta(p.fil, 'raderingskoll/' + namn)
    if (!s) continue
    if (s.raderingskoll) fel.push('raderingskoll: ' + p.fil + ' är prövad två gånger')
    s.raderingskoll = p.haller === false ? 'haller_inte' : 'haller'
  }
}
for (const namn of kollnamn.filter((n) => n.startsWith('dom-'))) {
  for (const p of las(join(kollmapp, namn)).domar || []) {
    const s = hamta(p.fil, 'raderingskoll/' + namn)
    if (!s) continue
    if (!['haller', 'krav', 'in'].includes(p.utfall)) fel.push('raderingskoll/' + namn + ': okänt utfall för ' + p.fil)
    else if (s.raderingskoll !== 'haller_inte' && !s.avgjord) fel.push('raderingskoll/' + namn + ' avgör en fil som ingen omgång fällde: ' + p.fil)
    else {
      s.raderingskoll = p.utfall
      s.avgjord = true
      if (p.utfall === 'krav') kravlista.push({ fil: p.fil, krav: p.krav || '', var: p.var || '', skal: p.skal || '' })
    }
  }
}

const ENSKILT = ['stickprov', 'lasarpost', 'provad', 'motlast', 'ledaren', 'raderingskoll']
const enskilt = (s) => s.slutpost === 'fil' || ENSKILT.some((k) => s[k])
const radera = Object.entries(domar).filter(([, r]) => r.dom === 'RADERA').map(([p]) => p)
const rakna = (lista) => {
  const ut = { filer: lista.length, provade_var_for_sig: 0, bara_gruppbeslut: 0 }
  for (const k of ['stickprov', 'slutpost_fil', 'slutpost_grupp', 'lasarpost', 'provad', 'motlast', 'ledaren', 'raderingskoll']) ut[k] = 0
  for (const p of lista) {
    const s = spar.get(p)
    if (enskilt(s)) ut.provade_var_for_sig += 1
    else ut.bara_gruppbeslut += 1
    if (s.slutpost === 'fil') ut.slutpost_fil += 1
    if (s.slutpost === 'grupp') ut.slutpost_grupp += 1
    for (const k of ENSKILT) if (s[k]) ut[k] += 1
  }
  return ut
}
// Varifrån raderingsdomen kom: gruppens dom i etapp 1, en granskare i etapp 1, eller etapp 2.
const ursprung = (p) => {
  const s = spar.get(p)
  if (s.slutpost || s.motlast || s.ledaren) return 'etapp_2'
  if (s.granskning === 'RADERA') return 'granskning_etapp_1'
  return 'grupp_etapp_1'
}
const perUrsprung = {}
for (const u of ['grupp_etapp_1', 'granskning_etapp_1', 'etapp_2']) perUrsprung[u] = rakna(radera.filter((p) => ursprung(p) === u))
const utanSpar = radera.filter((p) => !enskilt(spar.get(p)))
const perOmrade = {}
for (const p of utanSpar) perOmrade[domar[p].omrade] = (perOmrade[domar[p].omrade] || 0) + 1

const ut = {
  radera: rakna(radera),
  per_ursprung: perUrsprung,
  raderingskoll_filer: kollfiler,
  haller_inte_utan_avgorande: radera.filter((p) => spar.get(p).raderingskoll === 'haller_inte'),
  ska_in: radera.filter((p) => spar.get(p).raderingskoll === 'in'),
  krav_skrivs_in: radera.filter((p) => spar.get(p).raderingskoll === 'krav'),
  bara_gruppbeslut_per_omrade: Object.fromEntries(Object.entries(perOmrade).sort()),
  bara_gruppbeslut: utanSpar.sort((a, b) => a.localeCompare(b, 'en')),
}
writeFileSync(join(slut, 'spar.json'), JSON.stringify(ut, null, 1) + '\n')
console.log('RADERA', JSON.stringify(ut.radera))
for (const [u, r] of Object.entries(perUrsprung)) console.log(u, JSON.stringify(r))
console.log('bara gruppbeslut per område', JSON.stringify(ut.bara_gruppbeslut_per_omrade))
// Kraven som bara fanns i filer som raderas, som en läsbar lista.
if (kravlista.length) {
  const ren = (t) => String(t).replace(/\|/g, '/').replace(/\s+/g, ' ').trim()
  const md = [
    '# Krav ur filer som raderas',
    '',
    'Raderingskontrollen öppnade varje fil som raderas genom ett gruppbeslut. De här kraven fanns bara där. Filerna raderas ändå, och kraven skrivs som nya prov när platsen byggs. Skriven av [sparkoll.mjs](../sparkoll.mjs) ur domarnas filer i [raderingskoll/](raderingskoll/). Den gamla filen läses med `git show 09a3002b:<sökväg>`.',
    '',
    '| Nr | Krav | Plats i det nya trädet | Fanns i |',
    '|---:|---|---|---|',
    ...kravlista.sort((a, b) => a.var.localeCompare(b.var, 'sv') || a.fil.localeCompare(b.fil, 'en')).map((k, i) => '| ' + (i + 1) + ' | ' + ren(k.krav) + ' | ' + ren(k.var) + ' | `' + k.fil + '` |'),
  ]
  writeFileSync(join(slut, 'KRAV.md'), md.join('\n') + '\n')
}
console.log('raderingskontrollen: utan avgörande', ut.haller_inte_utan_avgorande.length, 'ska in', ut.ska_in.length, 'krav skrivs in', ut.krav_skrivs_in.length)
if (process.argv.includes('--omgangar')) {
  const omgangar = []
  for (const [o] of Object.entries(perOmrade).sort()) {
    const filer = ut.bara_gruppbeslut.filter((p) => domar[p].omrade === o)
    const antal = Math.ceil(filer.length / 85)
    const storlek = Math.ceil(filer.length / antal)
    for (let i = 0; i < antal; i += 1) {
      omgangar.push({
        id: antal > 1 ? o + '-' + (i + 1) : o,
        omrade: o,
        filer: filer.slice(i * storlek, (i + 1) * storlek).map((p) => ({ fil: p, grupp: domar[p].grupp })),
      })
    }
  }
  writeFileSync(join(slut, 'omgangar.json'), JSON.stringify({ omgangar }, null, 1) + '\n')
  console.log('omgångar', omgangar.length, omgangar.map((x) => x.id + ':' + x.filer.length).join(' '))
}
if (fel.length) {
  console.log('FEL (' + fel.length + '):')
  for (const f of fel.slice(0, 40)) console.log(' - ' + f)
  process.exitCode = 1
}
