export const meta = {
  name: 'nystart-etapp-4-in',
  description: 'Nystart etapp 4: gör byggda steg klara för main. Arbetskopian är omlagd på nya main; en agent per steg för in dörrarnas ändringar och ledarens avgöranden och rättar det stommens kontroller fäller, en annan prövar varje punkt.',
  whenToUse: 'När ett steg i etapp 4 är byggt, granskat och rättat med etapp-4-steg.mjs, och ledaren har lagt om stegets gren på nya main. Flera steg kan gå i samma körning.',
  phases: [
    { title: 'Inlaggning', detail: 'en agent per steg: kontrollen grön på nya main, dörrarnas punkter och ledarens avgöranden' },
    { title: 'Provning', detail: 'en agent per steg prövar varje punkt mot koden och kör kontroll och bygge' },
  ],
}

// args: { nystart, underlag, steg: [{ nr, namn, rot, gren, punkter, ledarord?, extra_hog? }] }
//   nystart   mappen nystart/ som målbilden läses ur
//   underlag  mappen med dorrar.md och plan-<steg>.md (förplanen för steg 3 till 7)
//   rot       stegets arbetskopia, omlagd på nya main av ledaren, npm ci körd
//   punkter   rubriken i dorrar.md som gäller steget, till exempel "avsnitt 6, tabellen Steg 1"
const A = args
const N = A.nystart
const U = A.underlag

const huvud = (s) => `
Du arbetar i ombyggnaden "Nystart" av ett publikt repo: etapp 4, steg ${s.nr} (${s.namn}).
Arbetskopia: ${s.rot} (gren ${s.gren}). Arbeta bara där. Andra steg byggs samtidigt i andra arbetskopior; rör dem inte.

Läget: steget är byggt, granskat och rättat. Det byggdes på en ögonblicksbild av stommen. Ledaren har nu lagt om grenen på nya main, där stommens kontroller är skärpta (regler om SQL, ren kod, överhoppade prov, hjälpfiler för prov och vad ci.yml får innehålla). Under tiden har de kommande stegen planerats, och planen kräver några små ändringar i det här steget.

Läs först: ${s.rot}/AGENTS.md, ${s.rot}/granser.json, ${s.rot}/verktyg/LAS-MIG.md.
Läs sedan: ${s.rot}/nystart/etapp-4/steg-${s.nr}/plan.md och kvittona i samma mapp (hopsattning.json, granskning-*.json, rattning*.json), och ${U}/dorrar.md: ${s.punkter}, avsnitt 5 ("Filer som flera steg rör" och "granser.json, hela ändringen") och de delar av avsnitt 2 som rör stegets paket.
Målbilden ligger i ${N}/MALBILD.md. Jakobs beslut i avsnitt 14 går alltid först.

Fasta regler:
- TypeScript som Node 24 kör direkt: importer med filslutet .ts, ingen enum. Fil- och mappnamn utan å, ä och ö. Kommentarer och dokument på svenska, korta och konkreta.
- Repot är publikt: inga personnamn, inga id:n för molnresurser, inga lokala sökvägar med användarmapp, inga hemligheter. Läs aldrig .env-filer. Rör aldrig molnet. Kör ingenting mot en databas på nätet.
- Git: bara läsning. Ingen commit, ingen push, inget grenbyte, ingen stash. Ledaren committar.
- En kontroll som fäller koden rättas i koden. Försvaga aldrig en regel, ett prov eller en rättighet för att bli grön. Är regeln fel: låt den stå och skriv varför under "till_ledaren".
- Datorn är hårt belastad. Kör riktade kontroller (npm run typer, npm run granser, npm run form, node verktyg/prov.ts <mapp>) medan du arbetar och hela npm run kontroll högst tre gånger.
${s.ledarord ? `\nLedarens avgöranden för steget:\n${s.ledarord}\n` : ''}`

const DOM_SCHEMA = {
  type: 'object',
  properties: {
    godkant: { type: 'boolean' },
    kontroll: { type: 'string' },
    bygg: { type: 'string' },
    punkter: {
      type: 'array',
      items: {
        type: 'object',
        properties: { punkt: { type: 'string' }, gjord: { type: 'boolean' }, belagg: { type: 'string' } },
        required: ['punkt', 'gjord', 'belagg'],
      },
    },
    kvar: { type: 'array', items: { type: 'string' } },
  },
  required: ['godkant', 'kontroll', 'bygg', 'punkter', 'kvar'],
}

const resultat = await pipeline(
  A.steg,
  (s) => {
    const K = `${s.rot}/nystart/etapp-4/steg-${s.nr}`
    return agent(
      `${huvud(s)}
DITT UPPDRAG: gör steg ${s.nr} klart för main.

1. Kör npm run kontroll och npm run bygg. Rätta det som faller. Skriv upp varje fel och hur du rättade det.
2. Gå igenom punkterna i ${U}/dorrar.md, ${s.punkter}, en i taget. Kontrollera först om punkten redan är gjord. Gör den annars, med ett prov som faller om ändringen tas bort. Rör bara de filer punkten nämner och det som måste följa med (dörr, prov, LAS-MIG.md, granser.json enligt avsnitt 5).
3. Gör ledarens avgöranden ovan, om några står där.
4. Kör hela kontrollen och bygget igen. Båda ska vara gröna.
5. Skriv kvittot ${K}/in.json: { "kontroll_fore": "...", "rattat": [{ "fel": "...", "hur": "..." }], "punkter": [{ "punkt": "...", "var_gjord": true, "hur": "...", "prov": "..." }], "ledarord": [{ "sak": "...", "hur": "..." }], "kontroll_efter": "...", "bygg_efter": "...", "till_ledaren": ["..."] }.

Svara med en kort sammanfattning: vad som ändrades, vad som återstår och utfallet av sista kontrollen.`,
      { label: `in:${s.nr}`, phase: 'Inlaggning', model: 'opus', effort: s.extra_hog ? 'xhigh' : 'high' },
    )
  },
  (_, s) => {
    const K = `${s.rot}/nystart/etapp-4/steg-${s.nr}`
    return agent(
      `${huvud(s)}
DITT UPPDRAG: pröva att steg ${s.nr} är klart för main. En annan agent har just fört in ändringarna och skrivit ${K}/in.json. Lita inte på kvittot: läs koden.

1. För varje punkt i ${U}/dorrar.md, ${s.punkter}, och för varje avgörande från ledaren ovan: öppna filerna och avgör om punkten är gjord så som den står. Citera rad och fil som belägg. Finns ett prov som faller om ändringen tas bort? Pröva det på de två punkter som rör rättigheter, pengar eller lås mest: ta bort ändringen, se provet falla, ställ tillbaka filen exakt.
2. Läs git diff mot main för de filer som stommen äger (verktyg/, .github/, granser.json, rotens package.json och tsconfig). Är någon regel, något prov eller någon rättighet försvagad? Det är ett fel, också om kontrollen är grön.
3. Kör npm run kontroll och npm run bygg en gång var. Skriv antal prov, gröna, röda och överhoppade.
4. Rätta själv det som är litet och entydigt (en missad export, en rad i LAS-MIG.md, ett stavfel i en dörr). Allt annat skriver du under "kvar".
5. Skriv kvittot ${K}/in-provning.json med samma innehåll som ditt svar.

godkant är sant bara om kontrollen och bygget är gröna, varje punkt är gjord och ingenting är försvagat.`,
      { label: `pröva:${s.nr}`, phase: 'Provning', model: 'opus', effort: 'high', schema: DOM_SCHEMA },
    )
  },
)

const rader = A.steg.map((s, i) => {
  const r = resultat[i]
  return r ? `steg ${s.nr}: ${r.godkant ? 'godkänt' : 'INTE godkänt'}, kvar ${r.kvar.length}` : `steg ${s.nr}: ingen dom`
})
log(rader.join(' | '))
