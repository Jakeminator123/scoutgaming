export const meta = {
  name: 'nystart-etapp-4-steg',
  description: 'Nystart etapp 4: bygg ett steg av kärnan i en egen arbetskopia (plan, paketskelett, parallella byggare, hopsättning med mutationsprov, granskning, rättning).',
  whenToUse: 'Ett steg i etapp 4 (1 databas, 2 slump och spelkärna, 3 plånbok, 4 konton och bolag, 5 publicering, 6 spelbord, 7 kanal). Körs en gång per steg, flera steg kan gå samtidigt i var sin arbetskopia.',
  phases: [
    { title: 'Plan', detail: 'en agent läser underlaget för steget och delar det i delar med åtskilda filer' },
    { title: 'Forberedelse', detail: 'paketskelett, dörrarnas typer, beroenden och rader i granser.json' },
    { title: 'Bygg', detail: 'en byggare per del, samtidigt' },
    { title: 'Hopsattning', detail: 'hela kontrollen, mutationsprov och stegets CI-jobb' },
    { title: 'Granskning', detail: 'en granskare, eller de som argumentet granskare väljer: tappat beteende, gränser och pengar, kod och prov' },
    { title: 'Rattning', detail: 'en rättare per del, samtidigt, och en slutkontroll' },
  ],
}

// args: { rot, gren, nystart, facit, sha, steg, namn, ledarord?, underlag?, del?, granskare? }
//   rot      arbetskopian för steget (skapad av ledaren, npm ci körd)
//   nystart  mappen nystart/ som underlaget läses ur (kan vara arbetskopians egen)
//   facit    den gamla koden utcheckad på sha, bara för läsning
//   underlag valfri mapp med en förplan för steget (plan-<steg>.md) och dorrar.md
//   del      valfritt namn när bara en del av steget byggs i körningen; kvittona hamnar då i steg-<steg>-<del>
//   granskare valfri lista med id:n: 'beteende', 'granser', 'kod', eller 'en' för en enda granskare som tar alla tre uppdragen. Utan listan körs 'en'. Pengar och behörighet får två: ['granser', 'beteende'].
const A = args
// Listan prövas innan något byggs. En tom lista eller ett felstavat id får aldrig ge ett ogranskat steg.
const GRANSKAR_ID = ['beteende', 'granser', 'kod', 'en']
if (A.granskare !== undefined && (!Array.isArray(A.granskare) || A.granskare.length === 0 || A.granskare.some((id) => !GRANSKAR_ID.includes(id)))) {
  throw new Error(`granskare ska vara en lista med minst ett av id:na ${GRANSKAR_ID.join(', ')}. Fick: ${JSON.stringify(A.granskare)}`)
}
const N = A.nystart
const K = `${A.rot}/nystart/etapp-4/steg-${A.steg}${A.del ? `-${A.del}` : ''}`
const STEG = `steg ${A.steg} (${A.namn})`

const HUVUD = `
Du arbetar i ombyggnaden "Nystart" av ett publikt repo: etapp 4, ${STEG}.
Arbetskopia: ${A.rot} (gren ${A.gren}). Arbeta bara där. Andra steg byggs samtidigt i andra arbetskopior; rör dem inte.

Läs först, i den här ordningen: ${A.rot}/AGENTS.md, ${A.rot}/granser.json, ${A.rot}/verktyg/LAS-MIG.md.

Underlag (läs det som rör ditt uppdrag, inte allt):
- ${N}/MALBILD.md: avsnitt 4 till 10 (träd, form, gränsregler, data), avsnitt 12 "Etapp 4, kärnan" (raderna för steg ${A.steg} i tabellen) och avsnitt 14 (ägarens beslut går alltid först).
- ${N}/flyttlista/LISTA.md: avsnittet "## Etapp 4, steg ${A.steg}" är facit för vilka filer som bärs över, vart och hur. ${N}/flyttlista/NOTER.md har noter per fil.
- ${N}/slutdomar/KRAV.md: 20 krav ur raderad kod som måste överleva.
- ${N}/malbild/datamodell.md (tabeller, invarianter, rättigheter), ${N}/malbild/skyddsnat.md (acceptanskrav och prov som måste överleva), ${N}/malbild/ts-kedja-ci.md (kedja och CI).
- Den gamla koden på commit ${A.sha} ligger utcheckad i ${A.facit}, bara för läsning. Ändra aldrig där. ${N}/facit/resultat.json säger vilka gamla prov som var gröna.

Orden: "flytta" = samma kod på ny plats, skriven i TypeScript rad för rad. "bind om" = samma beteende med nya kopplingar. "skriv om" = den gamla koden är bara facit för beteendet.

Fasta regler:
- TypeScript som Node 24 kör direkt: importer med filslutet .ts, ingen enum, ingen namespace, inga parameteregenskaper. Fil- och mappnamn utan å, ä och ö. Kommentarer och dokument på svenska, korta och konkreta.
- Varje mapp på andra nivån (grund/x, spel/x/karna och så vidare) är ett npm-paket @scout/<lager>-<mapp> med package.json (exports är dörren) och LAS-MIG.md. Andra mappar når den bara genom dörren. En mapp skapas först när dess första riktiga fil finns.
- Prov är filer som slutar på .test.ts och körs med node --test. Flytta med de gamla prov som flyttlistan pekar ut, skriv dem i TypeScript och se dem gröna mot den nya koden. Ett prov som inte kan falla är värdelöst. Hoppa aldrig över ett prov för att bli grön.
- Repot är publikt: inga personnamn, inga id:n för molnresurser, inga lokala sökvägar med användarmapp, inga hemligheter. Läs aldrig .env-filer. Rör aldrig molnet (Neon, Vercel, Render, Blob). Kör ingenting mot en databas på nätet.
- Git: bara läsning (git show, git log, git diff, git status). Ingen commit, ingen push, inget grenbyte, ingen stash, ingen återställning av andras filer. Ledaren committar.
- Rör inte verktyg/, .github/, .githooks/, rotens tsconfig, oxlint och package.json, AGENTS.md, README.md eller nystart/ (utom kvittomappen ${K}), om inte ditt uppdrag uttryckligen ger dig filen. Behöver ett verktyg eller en regel ändras: skriv det under "till_ledaren" i kvittot med ett minsta exempel.
- Kör snabba kontroller ofta: npm run typer, npm run lint, npm run granser, npm run form, node verktyg/prov.ts <din mapp>. Hela npm run kontroll tar under en minut.
- Går något inte ihop med målbilden: gör det rimliga och skriv varför i kvittot. Fråga inte och stanna inte.
${A.ledarord ? `\nLedarens avgöranden för steget:\n${A.ledarord}\n` : ''}`

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    sammanfattning: { type: 'string' },
    delar: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'kort, bara a-z och bindestreck' },
          titel: { type: 'string' },
          mappar: { type: 'array', items: { type: 'string' }, description: 'mappar eller filer som bara den här delen skriver i' },
          uppdrag: { type: 'string', description: 'vad delen ska leverera, med hänvisning till rubriken i plan.md' },
          extra_hog: { type: 'boolean', description: 'sant om delen rör pengar, behörighet, lås eller spelutfall' },
        },
        required: ['id', 'titel', 'mappar', 'uppdrag'],
      },
    },
    fragor: { type: 'array', items: { type: 'string' } },
  },
  required: ['sammanfattning', 'delar'],
}

phase('Plan')
const plan = await agent(
  `${HUVUD}
DITT UPPDRAG: skriv planen för ${STEG}. Du skriver ingen kod.
${A.underlag ? `Det finns en förplan: ${A.underlag}/plan-${A.steg}.md och de överenskomna dörrarna i ${A.underlag}/dorrar.md. Utgå från dem. Kontrollera dem mot koden som nu finns i arbetskopian (tidigare steg är byggda) och rätta det som inte längre stämmer.` : ''}

Skriv ${K}/plan.md med de här rubrikerna:
1. Vad steget levererar: paket och filer, en rad per fil.
2. Rad för rad ur flyttlistan för steg ${A.steg}: gammal fil, ny fil, sätt, vilken del som tar den. Varje rad ska ha exakt en del. Säger flyttlistan att en bit av filen hör till ett annat steg: skriv vilket steg och varför.
3. Dörrarna: vad varje paket släpper ut, med TypeScript-signaturer. Senare steg bygger mot dem, så var noga.
4. Proven: varje gammal provfil och dess nya plats, och nya prov som målbilden eller skyddsnätet kräver. Läs antalet fall i de gamla filerna så att granskaren kan jämföra.
5. Beroenden: paket med exakt version (kontrollera med npm view <paket> version) och varför. Inget beroende som målbilden inte ger stöd för.
6. Ändringar i granser.json (till exempel tabellernas ägare).
7. Förberedelsen: vad som måste finnas innan delarna byggs samtidigt (paketskelett, delade typer, dörrfiler).
8. Delarna: 2 till 6 delar som kan byggas samtidigt utan att skriva i samma filer. Säg per del vilka mappar eller filer den äger.
9. Risker och det som lämnas till senare steg.

Lämna sedan delarna som strukturerat svar. Fältet uppdrag ska räcka för att en byggare ska förstå sin del tillsammans med plan.md.`,
  { label: `plan:${A.steg}`, phase: 'Plan', model: 'opus', effort: 'xhigh', schema: PLAN_SCHEMA },
)
const delar = plan ? plan.delar : []
log(`Plan för ${STEG}: ${delar.length} delar. ${plan ? plan.sammanfattning : 'Planeraren lämnade inget svar.'}`)

let forberedelse = null
let bygge = []
let hopsattning = null
let granskning = []
let rattning = null

if (delar.length > 0) {
  phase('Forberedelse')
  forberedelse = await agent(
    `${HUVUD}
DITT UPPDRAG: förbered ${STEG} så att delarna kan byggas samtidigt. Läs ${K}/plan.md, särskilt rubrik 3, 5, 6 och 7.
- Skapa paketens package.json (namn @scout/<lager>-<mapp>, "type": "module", exports enligt dörrarna) och LAS-MIG.md (vad mappen gör, vad den släpper ut, vad den aldrig gör).
- Skriv dörrfilerna med typer och signaturer som delarna delar på. Där en funktion ännu inte finns: bara typen, ingen påhittad kropp.
- Lägg in beroendena med exakt version: npm install <paket>@<version> --save-exact -w <mapp>. Du får därför ändra package-lock.json.
- Gör ändringarna i granser.json som planen säger. Du får ändra den filen.
- Skapa ingen tom prov-mapp: en prov/ utan provfil fäller kontrollen. Byggarna lägger dit proven.
- Kör npm run typer, npm run lint, npm run granser och npm run form. De ska vara gröna när du lämnar.
Skriv kvittot ${K}/forberedelse.json: { "filer": [...], "beroenden": [...], "granser": [...], "till_ledaren": [...] }.
Svara med tre rader om vad som finns och vad byggarna ska veta.`,
    { label: `förbered:${A.steg}`, phase: 'Forberedelse', model: 'opus', effort: 'high' },
  )

  phase('Bygg')
  bygge = await parallel(
    delar.map((d) => () =>
      agent(
        `${HUVUD}
DITT UPPDRAG: bygg delen "${d.titel}" (id ${d.id}) i ${STEG}.
${d.uppdrag}
Du äger och skriver bara i: ${d.mappar.join(', ')}. De andra delarna byggs samtidigt av andra agenter: ${delar.filter((x) => x.id !== d.id).map((x) => `${x.id} (${x.mappar.join(', ')})`).join('; ') || 'inga'}. Skriv aldrig i deras filer. Behöver du något av dem: använd dörren som förberedelsen skrev, och skriv behovet i kvittot.
Läs hela ${K}/plan.md och ${K}/forberedelse.json innan du börjar.
- Bär över varje rad i flyttlistan som planen ger din del. Läs den gamla filen i ${A.facit} och noten i flyttlistan.
- Flytta proven som hör till, skriv dem i TypeScript och se dem gröna: node verktyg/prov.ts <mapp>. Räkna fallen före och efter. Stryker du ett fall ska kvittot säga varför.
- Skriv de nya prov som planen kräver. Pröva att ett prov kan falla genom att tillfälligt bryta koden, och återställ.
- Uppdatera LAS-MIG.md i dina mappar om dörren ändrades.
- Före du lämnar: npm run typer, npm run lint, npm run granser, npm run form och node verktyg/prov.ts <dina mappar>. Faller något på en annan dels halvfärdiga fil: skriv det i kvittot, rätta inte deras fil.
Skriv kvittot ${K}/del-${d.id}.json: { "filer": [...], "prov": { "gamla_fall": n, "nya_fall": n, "grona": n, "roda": [...] }, "struket": [{ "vad": "...", "varfor": "..." }], "avvikelser": [...], "till_ledaren": [...] }.
Svara med högst fem rader: vad som är klart, vad som är rött och vad som lämnas.`,
        { label: `bygg:${A.steg}:${d.id}`, phase: 'Bygg', model: 'opus', effort: d.extra_hog ? 'xhigh' : 'high' },
      ),
    ),
  )

  phase('Hopsattning')
  hopsattning = await agent(
    `${HUVUD}
DITT UPPDRAG: sätt ihop ${STEG}. Byggarna är klara. Läs ${K}/plan.md och alla kvitton i ${K}/ (del-*.json, forberedelse.json).
1. Kör npm run kontroll. Rätta det som faller i stegets egna mappar. Ett fel i verktyg/ som fäller riktig kod rättar du inte: skriv det under till_ledaren med ett minsta exempel.
2. Lös det som byggarna lämnat åt varandra (behov i kvittona), och ta bort dubbletter och döda filer.
3. Kör stegets alla prov tre gånger i rad. Ett prov som svajar är ett fel: hitta orsaken.
4. Mutationsprov: välj fem ställen i den nya koden där ett fel skulle kosta pengar, ändra ett utfall, släppa förbi en obehörig eller tappa data. Ändra ett ställe i taget, kör mappens prov, se att minst ett faller, och återställ. Faller inget: skriv provet som saknas. Kontrollera sist med git diff att ingen mutation ligger kvar.
5. Gå igenom flyttlistans rader för steget en sista gång: finns varje fil på sin nya plats, eller står skälet i ett kvitto?
6. Säger ledarens avgöranden att steget lägger till ett jobb i .github/workflows/ci.yml får du ändra den filen, och bara för det. verktyg/ci.test.ts ska vara grönt efteråt.
Skriv kvittot ${K}/hopsattning.json: { "kontroll": "gron" eller felet, "prov": { "filer": n, "fall": n, "tid_s": n }, "mutationer": [{ "fil": "...", "andring": "...", "foll": true }], "rattat": [...], "kvar": [...], "till_ledaren": [...] }.
Svara med högst sex rader.`,
    { label: `hopsättning:${A.steg}`, phase: 'Hopsattning', model: 'opus', effort: 'high' },
  )

  const FYND_SCHEMA = {
    type: 'object',
    properties: {
      fynd: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            allvar: { type: 'integer', minimum: 1, maximum: 5 },
            fil: { type: 'string', description: 'sökväg från arbetskopians rot, med snedstreck' },
            rad: { type: 'integer' },
            vad: { type: 'string' },
            bevis: { type: 'string' },
            forslag: { type: 'string' },
          },
          required: ['id', 'allvar', 'fil', 'vad', 'forslag'],
        },
      },
    },
    required: ['fynd'],
  }
  const FYND = `Skriv fynden till filen och svara med samma lista. Varje fynd: { "id": "...", "allvar": 1 till 5 (5 = pengar, utfall, behörighet eller tappad data), "fil": "...", "rad": n, "vad": "...", "bevis": "kommando eller rader som visar det", "forslag": "..." }. Bara fynd du har belagt genom att läsa koden eller köra den. Hittar du inget: tom lista. Ändra ingen kod.`
  const TRE = [
    {
      id: 'beteende',
      effort: 'xhigh',
      uppdrag: `Leta efter tappat beteende. Gå igenom varje rad i flyttlistan för steg ${A.steg}, varje krav i KRAV.md som rör steget och varje acceptanskrav i skyddsnat.md som rör steget. Öppna den gamla filen i ${A.facit} och den nya bredvid varandra. Leta efter: en kontroll som försvann, en konstant som ändrades, en felväg som blev tyst, en ordning som bytte plats, ett prov som ströks eller blev svagare (jämför antalet fall), ett prov som inte kan falla.`,
    },
    {
      id: 'granser',
      effort: 'xhigh',
      uppdrag: `Leta efter brott mot gränserna och mot det som skyddar pengar och behörighet. Målbildens tio gränsregler (avsnitt 6 till 9), datamodellens invarianter och rättigheter. Leta efter: belopp som inte är hela ören, saldo som ändras utanför grund/planbok, SQL som byggs av strängar, en transaktion som kan lämna halva ändringar, lås i fel ordning, en dörr som släpper ut mer än den behöver, kod i webbläsaren som når det den inte får, hemligheter, personnamn, lokala sökvägar och id:n för molnresurser i filerna.`,
    },
    {
      id: 'kod',
      effort: 'high',
      uppdrag: `Leta efter fel i koden och proven. Kör npm run kontroll själv. Leta efter: any, as-kast och ts-ignore som döljer ett fel, undantag som sväljs, resurser som inte stängs, prov som beror på klockan eller på varandra, prov som tar onödigt lång tid, filer utan läsare, dubbletter, package.json och LAS-MIG.md som inte stämmer med koden, och ett CI-jobb som kan bli grönt utan att ha kört proven.`,
    },
  ]
  // Ägaren, 30 december: en granskare är förvalet, och två bara för pengar och behörighet. 'en' tar de tre uppdragen i ordning efter vad ett fel kostar.
  const EN = {
    id: 'en',
    effort: 'xhigh',
    uppdrag: `Du är stegets enda granskare. Ta de tre uppdragen i den här ordningen och lägg tiden där ett fel kostar mest. Rapportera bara fynd med allvar 3 eller högre.\n1. ${TRE[1].uppdrag}\n2. ${TRE[0].uppdrag}\n3. ${TRE[2].uppdrag}`,
  }
  const GRANSKARE = A.granskare ? [...TRE, EN].filter((g) => A.granskare.includes(g.id)) : [EN]
  if (GRANSKARE.length === 0) throw new Error(`${STEG}: ingen granskare är vald, och ett ogranskat steg går inte vidare.`)
  phase('Granskning')
  granskning = await parallel(
    GRANSKARE.map((g) => () =>
      agent(
        `${HUVUD}
DITT UPPDRAG: granska ${STEG} som en utomstående som försöker fälla det. Du ändrar ingenting.
${g.uppdrag}
Läs ${K}/plan.md och kvittona i ${K}/ för att veta vad som påstås, och pröva påståendena mot koden.
${FYND}
Fil: ${K}/granskning-${g.id}.json med formen { "fynd": [...] }.`,
        { label: `granska:${A.steg}:${g.id}`, phase: 'Granskning', model: 'opus', effort: g.effort, schema: FYND_SCHEMA },
      ),
    ),
  )

  // Fynden delas efter vilken del som äger filen, så att rättarna kan arbeta samtidigt i var sina mappar.
  const allaFynd = granskning.flatMap((g, i) => (g ? g.fynd.map((x) => ({ ...x, id: `${GRANSKARE[i].id}:${x.id}` })) : []))
  const rensa = (m) => String(m).replaceAll('\\', '/').replace(/\/\*+$/, '').replace(/\/+$/, '')
  const agare = (fil) => {
    const sokvag = rensa(fil)
    const del = delar.find((d) => d.mappar.some((m) => sokvag === rensa(m) || sokvag.startsWith(rensa(m) + '/')))
    return del ? del.id : 'ovrigt'
  }
  const grupper = new Map()
  for (const x of allaFynd) {
    const id = agare(x.fil)
    if (!grupper.has(id)) grupper.set(id, [])
    grupper.get(id).push(x)
  }
  log(`Granskning ${STEG}: ${allaFynd.length} fynd, delade på ${[...grupper.entries()].map(([id, l]) => `${id} ${l.length}`).join(', ') || 'ingen'}.`)

  phase('Rattning')
  const rattare = await parallel(
    [...grupper.entries()].map(([id, fynd]) => () => {
      const del = delar.find((d) => d.id === id)
      const mitt = del
        ? del.mappar.join(', ')
        : 'stegets filer som ingen del äger: paketens package.json och LAS-MIG.md, granser.json, package-lock.json och stegets eget CI-jobb om ledaren gett det'
      const andra = [...grupper.keys()].filter((k) => k !== id)
      return agent(
        `${HUVUD}
DITT UPPDRAG: rätta fynden nedan i ${STEG}. De gäller ${del ? `delen "${del.titel}"` : 'det som ingen del äger'}.
Du skriver bara i: ${mitt}. ${andra.length ? `Andra rättare arbetar samtidigt med ${andra.join(', ')}: skriv aldrig i deras filer. Kräver ett fynd en ändring hos dem, skriv det under "till_slutkontrollen".` : ''}
- Pröva varje fynd mot koden. Stämmer det: rätta det och skriv ett prov som hade fångat det. Stämmer det inte: avvisa det med skälet och raden som visar varför.
- Kör dina mappars prov och npm run typer, npm run lint, npm run granser och npm run form innan du lämnar. Faller något på en annan rättares halvfärdiga ändring: skriv det, rätta det inte.
Fynden (JSON):
${JSON.stringify(fynd)}
Skriv kvittot ${K}/rattning-${id}.json: { "atgardade": [{ "id": "...", "hur": "..." }], "avvisade": [{ "id": "...", "varfor": "..." }], "till_slutkontrollen": [...] }.
Svara med antalen.`,
        { label: `rätta:${A.steg}:${id}`, phase: 'Rattning', model: 'opus', effort: 'xhigh' },
      )
    }),
  )
  rattning = await agent(
    `${HUVUD}
DITT UPPDRAG: slutkontroll av ${STEG} efter rättningen. ${rattare.filter(Boolean).length} rättare har arbetat samtidigt i var sina mappar.
- Läs ${K}/rattning-*.json. Gör det som står under "till_slutkontrollen", också där det går över två delar.
- Kör npm run kontroll. Rätta det som faller i stegets mappar. Kör stegets prov två gånger till; ett prov som svajar är ett fel.
- Du får skriva i stegets alla mappar. Du får inte skriva i verktyg/, .github/ (utom stegets eget jobb om ledaren gett det) eller nystart/ utom kvittomappen.
Skriv kvittot ${K}/rattning.json: { "fynd": ${allaFynd.length}, "atgardade": n, "avvisade": [{ "id": "...", "varfor": "..." }], "kvar_for_ledaren": [...], "kontroll": "gron" eller felet }, där talen är summan av rättarnas kvitton.
Svara med antalen och med det som ledaren måste avgöra.`,
    { label: `slutkontroll:${A.steg}`, phase: 'Rattning', model: 'opus', effort: 'high' },
  )
}

const resultat = {
  steg: A.steg,
  delar: delar.map((d) => d.id),
  fragor: plan && plan.fragor ? plan.fragor : [],
  forberedelse,
  bygge,
  hopsattning,
  granskare_klara: granskning.filter(Boolean).length,
  rattning,
}
// Ingen return på toppnivå: filen ska gå igenom node --check. Kvittona ligger i steg-mappen.
log(`Resultat ${STEG}: ${JSON.stringify(resultat).slice(0, 3000)}`)
