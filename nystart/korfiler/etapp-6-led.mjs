export const meta = {
  name: 'nystart-etapp-6-led',
  description: 'Nystart etapp 6: bygg ett led av leveranser ur en förplan i en egen arbetskopia, en i taget (plan, byggare samtidigt, hopsättning med skärmbilder, granskare, rättning och en lokal commit per leverans).',
  whenToUse: 'Ett led av leveranser i etapp 6 (studion) som bygger på varandra (till exempel 6.8-1 eller 6.7-0 ur vågen som inte väntar på kärnan). Flera led kan gå samtidigt i var sin arbetskopia. Ledaren pushar och öppnar en PR per commit.',
  phases: [
    { title: 'Plan', detail: 'en agent per leverans delar den i delar med åtskilda filer' },
    { title: 'Bygg', detail: 'en byggare per del, samtidigt' },
    { title: 'Hopsattning', detail: 'hela kontrollen, bygget och skärmbilder av det som syns' },
    { title: 'Granskning', detail: 'ägarens ögon, gränser och kod' },
    { title: 'Rattning', detail: 'rättning, slutkontroll och lokal commit' },
  ],
}

// args: { rot, gren, nystart, underlag, e4, e5, casino, games, facit, sha, plan, port, led: [{ id, namn, liten?, syns?, extra_hog?, ord?, granskare? }], ledarord? }
//   rot       arbetskopian för ledet (skapad av ledaren från main, npm ci körd)
//   underlag  mappen med PLAN-6.md, plan-6-<n>.md, dorrar-6.md och läsarnas las-*.md
//   e4        mappen med etapp 4:s dorrar.md, e5: mappen med etapp 5:s dorrar-5.md och förplaner
//   casino    fryst läskopia av casino (utseendet), games: kopian av games (dockor och rörelser), facit: gamla scoutgaming på sha (flöden)
//   plan      förplanens nummer, till exempel "6-3" (plan-6-3.md); leveransens id är planens eget, till exempel "6.8-1"
//   port      första porten som ledets provservrar får använda (ledet har tio portar)
//   led       leveranserna i den ordning de byggs; liten = ingen egen plan och en granskare; syns = ägaren ska kunna se den;
//             granskare = valfri lista med 'agaren' (bara när leveransen syns), 'granser', 'kod' och 'en'. Utan listan körs en enda granskare, 'en', som tar alla uppdragen.
//             Pengar och behörighet får två: ['granser', 'kod']. En liten leverans har alltid sin enda granskare.
//   namnkoll  valfri sökväg till ledarens lokala kontroll utanför repot (personnamn, lokala sökvägar, adresser)
const A = args
if (!A.e5) throw new Error('Argumentet e5 saknas: mappen med etapp 5:s dorrar-5.md.')
// Listorna prövas innan något byggs. En tom lista eller ett id som inte finns för leveransen får aldrig ge en ogranskad leverans.
for (const L of A.led) {
  if (L.granskare === undefined || L.liten) continue
  const finns = [...(L.syns ? ['agaren'] : []), 'granser', 'kod', 'en']
  const kanda = ['agaren', 'granser', 'kod', 'en']
  if (!Array.isArray(L.granskare) || L.granskare.some((id) => !kanda.includes(id)) || !L.granskare.some((id) => finns.includes(id))) {
    throw new Error(`Leveransen ${L.id}: granskare ska vara en lista med minst ett av id:na ${finns.join(', ')}. Fick: ${JSON.stringify(L.granskare)}`)
  }
}
const N = A.nystart
const U = A.underlag
const RUBRIK = 'Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>'
// git diff visar inte nya, ospårade filer, och nästan allt i en leverans är nytt. Därför söks filerna, inte diffen.
const NAMNKOLL = A.namnkoll
  ? `Kör ledarens lokala kontroll: node ${A.namnkoll} ${A.rot}. Den läser alla ändrade, nya (också ospårade) och committade filer och slutar med kod 1 vid en hård träff. En hård träff i leveransens filer eller kvitton rättas. En träff i en fil som leveransen inte har rört skrivs till ledaren.`
  : 'Sök i filerna själva, också de nya och ospårade (git ls-files -mo --exclude-standard), inte bara i git diff.'

const huvud = (L, K) => `
Du arbetar i ombyggnaden "Nystart" av ett publikt repo: etapp 6 (studion), leveransen ${L.id} (${L.namn}) ur förplan ${A.plan}.
Arbetskopia: ${A.rot} (gren ${A.gren}). Arbeta bara där. Andra led, etapp 4 och etapp 5 byggs samtidigt i andra arbetskopior; rör dem inte.

Läs först: ${A.rot}/AGENTS.md, ${A.rot}/granser.json, ${A.rot}/verktyg/LAS-MIG.md.

Underlag (läs det som rör ditt uppdrag, inte allt):
- ${U}/plan-${A.plan}.md är förplanen. Leveransen ${L.id} står i avsnitt 7 (leveranser i ordning); skärmar, jobb och format i avsnitt 2, flyttlistans rader i avsnitt 3, databasen i avsnitt 4, dörrar i avsnitt 5 och prov i avsnitt 6.
- ${U}/dorrar-6.md jämkar ihop förplanerna och säger vad studion får av kärnan och innehållet. Ledarens avgöranden står i dess avsnitt 2. Säger den och förplanen olika gäller dorrar-6.md. ${U}/PLAN-6.md är ordningen och det ägaren ska få se.
- ${N}/MALBILD.md: träd, form och gränsregler. Avsnitt 14 är ägarens beslut och går alltid först. ${N}/malbild/studio-och-kort.md beskriver studion och korten, ${N}/malbild/klippmetoden.md klippen och ${N}/malbild/scenytan.md scenytan.
- Läsarnas underlag: ${U}/las-casino.md, las-games.md, las-jobb.md, las-kvar.md, las-main.md, las-underlagen.md.
- Utseendet kommer från casino: en fryst läskopia ligger i ${A.casino}. Flöden och ord kommer från gamla scoutgaming: ${A.facit} (commit ${A.sha}). Dockor kommer från games: ${A.games}. Rörelserna kommer ur ägarens rörelsepaket genom lasSpar i innehall/rorelser/paket, inte som kopior ur games. Alla tre är bara för läsning. Ändra aldrig där.
- Etapp 4 och 5 byggs samtidigt. Deras dörrar står i ${A.e4}/dorrar.md och ${A.e5}/dorrar-5.md. Behöver du en dörr som inte finns i arbetskopian: skriv mot typen och ett påhittat svar om förplanen säger det, annars hör koden till en senare leverans.
- Tidigare leveranser i ledet är redan committade i arbetskopian (git log). Deras kvitton ligger i ${A.rot}/nystart/etapp-6/${A.plan}/.

Fasta regler:
- TypeScript som Node 24 kör direkt: importer med filslutet .ts, ingen enum, ingen namespace. Fil- och mappnamn utan å, ä och ö. Kommentarer och dokument på svenska, korta och konkreta.
- Varje mapp på andra nivån är ett npm-paket @scout/<lager>-<mapp> med package.json (exports är dörren) och LAS-MIG.md. En mapp skapas först när dess första riktiga fil finns.
- Text som en användare läser: enkla svenska ord, få val, inga tekniska ord. Ordlistan i förplanen säger vilka ord som inte får synas.
- Prov är filer som slutar på .test.ts och körs med node --test. Ett prov som inte kan falla är värdelöst. Hoppa aldrig över ett prov för att bli grön.
- Repot är publikt. Källorna har namn på verkliga personer i filnamn, id:n, kommentarer och data: inget av dem får följa med. Byt till neutrala beteckningar överallt. Inga id:n för molnresurser, inga lokala sökvägar med användarmapp, inga hemligheter. Läs aldrig .env-filer.
- Kvittona committas och blir publika. Citera aldrig ett personnamn i ett kvitto, ett fynd eller ett commit-meddelande: skriv "ett personnamn" med fil och rad.
- Inga dockor, spår, filmer eller andra medier i Git, och ingen fil över 1 MB. Det som behövs för ett prov skrivs i kod eller som en liten fil.
- Rör aldrig molnet (Neon, Vercel, Render, Blob) och kör ingenting mot en databas på nätet. Sidor provas på den egna datorn.
- Git: bara läsning (git show, git log, git diff, git status). Ingen push, inget grenbyte, ingen stash. Bara den som gör slutkontrollen committar, lokalt.
- Rör inte verktyg/, .github/, .githooks/, rotens tsconfig, oxlint och package.json, AGENTS.md, README.md eller nystart/ (utom kvittomappen ${K}), om inte förplanen eller ditt uppdrag uttryckligen ger leveransen filen. Behöver ett verktyg eller en regel ändras utöver det: skriv det under "till_ledaren" i kvittot.
- En kontroll som fäller koden rättas i koden. Försvaga aldrig en regel eller ett prov för att bli grön.
- Provservrar: använd bara portarna ${A.port} till ${A.port + 9}, och stäng det du startar. Skärmbilder tas med datorns webbvy-skript (se dina instruktioner om webbvy) och läggs utanför repot.
- Kör snabba kontroller ofta: npm run typer, npm run lint, npm run granser, npm run form, node verktyg/prov.ts <din mapp>.
- Går något inte ihop med målbilden eller förplanen: gör det rimliga och skriv varför i kvittot. Fråga inte och stanna inte.
${A.ledarord ? `\nLedarens avgöranden för ledet:\n${A.ledarord}\n` : ''}${L.ord ? `\nLedarens avgöranden för leveransen ${L.id}:\n${L.ord}\n` : ''}`

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    sammanfattning: { type: 'string' },
    delar: {
      type: 'array',
      minItems: 1,
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'kort, bara a-z och bindestreck' },
          titel: { type: 'string' },
          mappar: { type: 'array', items: { type: 'string' }, description: 'mappar eller filer som bara den här delen skriver i' },
          uppdrag: { type: 'string' },
        },
        required: ['id', 'titel', 'mappar', 'uppdrag'],
      },
    },
  },
  required: ['sammanfattning', 'delar'],
}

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
          fil: { type: 'string' },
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
const FYND = 'Svara med fynden och skriv samma lista till filen. Varje fynd: { "id", "allvar" 1 till 5 (5 = pengar, behörighet, ett personnamn eller en hemlighet i repot, eller att ägaren inte får det planen lovar), "fil", "vad", "bevis", "forslag" }. Bara fynd du har belagt genom att läsa koden, köra den eller se sidan. Hittar du inget: tom lista. Ändra ingen kod.'

const SLUT_SCHEMA = {
  type: 'object',
  properties: {
    commit: { type: 'string', description: 'den lokala commitens hash, eller tom om ingen commit gjordes' },
    kontroll: { type: 'string' },
    bygg: { type: 'string' },
    rader: { type: 'integer', description: 'tillagda rader i commiten, utan package-lock.json' },
    syns: { type: 'string', description: 'vad ägaren kan se och hur det öppnas, eller tom' },
    kvar: { type: 'array', items: { type: 'string' } },
  },
  required: ['commit', 'kontroll', 'bygg', 'kvar'],
}

const utfall = []
let forra = ''
for (const L of A.led) {
  const K = `${A.rot}/nystart/etapp-6/${A.plan}/${L.id}`
  const H = huvud(L, K)
  const hog = L.extra_hog ? 'xhigh' : 'high'
  let delar = [{ id: 'allt', titel: L.namn, mappar: ['det förplanen ger leveransen'], uppdrag: `Bygg hela leveransen ${L.id} så som förplanen beskriver den.` }]

  if (!L.liten) {
    const plan = await agent(
      `${H}
DITT UPPDRAG: skriv planen för leveransen ${L.id}. Du skriver ingen kod.
Skriv ${K}/plan.md, högst två sidor:
1. Vad leveransen innehåller: paket och filer, en rad per fil, och vad som medvetet lämnas till en senare leverans.
2. Det ägaren ska kunna se när den är inne, och hur det öppnas på den egna datorn.
3. Dörrar som leveransen skapar eller ändrar, med TypeScript-signaturer.
4. Proven: vilka som flyttas ur de gamla repona (med antal fall) och vilka som är nya.
5. Beroenden och ändringar i granser.json. Ett nytt beroende hör hemma i ledets beroendeleverans; saknas det där, skriv det under "till ledaren".
6. Delarna: en till fyra delar som kan byggas samtidigt utan att skriva i samma filer. Behövs delade typer eller ett paketskelett först, lägg det i den första delen och säg att de andra läser dörren som den delen skriver först av allt.
Riktmärket är 2 500 rader med prov, och det är inget tak (ägaren 31 december): dela inte en leverans bara för radantalets skull. Dela där det finns en naturlig skarv: ett ändrat kontrakt går in före koden som använder det, och det som ändrar pengar, spelutfall eller behörighet hålls för sig och under 1 500 rader, så att granskarna hinner läsa allt. Blir leveransen mycket större än riktmärket: säg vad som kan flyttas till nästa.
Lämna sedan delarna som strukturerat svar.`,
      { label: `plan:${A.plan}:${L.id}`, phase: 'Plan', model: 'opus', effort: hog, schema: PLAN_SCHEMA },
    )
    if (plan && plan.delar.length > 0) delar = plan.delar
    log(`${A.plan} ${L.id}: ${delar.length} delar. ${plan ? plan.sammanfattning : 'Ingen plan, bygger som en del.'}`)
  }

  await parallel(
    delar.map((d) => () =>
      agent(
        `${H}
DITT UPPDRAG: bygg delen "${d.titel}" (id ${d.id}) i leveransen ${L.id}.
${d.uppdrag}
${delar.length > 1 ? `Du äger och skriver bara i: ${d.mappar.join(', ')}. De andra delarna byggs samtidigt: ${delar.filter((x) => x.id !== d.id).map((x) => `${x.id} (${x.mappar.join(', ')})`).join('; ')}. Skriv aldrig i deras filer.` : ''}
${L.liten ? '' : `Läs ${K}/plan.md innan du börjar.`}
- Bär över det förplanen pekar ut ur casino, gamla scoutgaming och games. Läs källan, skriv den i den nya formen och tvätta bort alla personnamn.
- Skriv proven som förplanen kräver och se dem gröna: node verktyg/prov.ts <mapp>. Pröva att ett prov kan falla genom att tillfälligt bryta koden, och återställ.
- Lägger leveransen till beroenden: npm install <paket>@<exakt version> --save-exact -w <mapp>. Kontrollera versionen med npm view. Lägg bara till det förplanen ger leveransen.
- Uppdatera LAS-MIG.md i de mappar du skapar eller ändrar.
- Före du lämnar: npm run typer, npm run lint, npm run granser, npm run form och node verktyg/prov.ts <dina mappar>.
Skriv kvittot ${K}/del-${d.id}.json: { "filer": [...], "prov": { "fall": n, "grona": n, "roda": [...] }, "avvikelser": [...], "till_hopsattningen": [...], "till_ledaren": [...] }.
Svara med högst fem rader.`,
        { label: `bygg:${A.plan}:${L.id}:${d.id}`, phase: 'Bygg', model: 'opus', effort: hog },
      ),
    ),
  )

  await agent(
    `${H}
DITT UPPDRAG: sätt ihop leveransen ${L.id}. Byggarna är klara. Läs kvittona i ${K}/.
1. Kör npm run kontroll och npm run bygg. Rätta det som faller i leveransens filer. Gör det byggarna lämnat åt hopsättningen.
2. Kör leveransens prov tre gånger. Ett prov som svajar är ett fel.
${L.syns ? `3. Ägaren ska kunna se den här leveransen. Starta det som behövs på den egna datorn, öppna varje sida eller läge som förplanen lovar, och ta skärmbilder i datorns bredd och i telefonens (390 punkter). Titta på bilderna. Jämför med förebilden i casino (${U}/las-casino.md säger var den ligger) och med förplanens avsnitt 2. Rätta det som är trasigt: överlapp, text som inte får plats, fel färg, en knapp som inte gör något, en sida som är tom. Skriv i kvittot exakt hur ägaren öppnar det (kommando och adress).` : '3. Leveransen syns inte för ägaren. Pröva i stället dörren: skriv ett litet anrop utifrån, så som nästa leverans kommer att använda den.'}
4. Läs git diff --stat mot föregående commit. Räkna raderna utan package-lock.json. Ligger något i diffen som inte hör till leveransen: ta bort det.
5. Leta efter personnamn ur källorna, lokala sökvägar, id:n för molnresurser och hemligheter i leveransens filer och i kvittona. ${NAMNKOLL} Finns något: ta bort det.
Skriv kvittot ${K}/hopsattning.json: { "kontroll": "...", "bygg": "...", "prov": { "filer": n, "fall": n }, "rader": n, "syns": "...", "rattat": [...], "kvar": [...], "till_ledaren": [...] }.
Svara med högst sex rader.`,
    { label: `hopsättning:${A.plan}:${L.id}`, phase: 'Hopsattning', model: 'opus', effort: 'high' },
  )

  const VANLIGA = L.liten
    ? [
        {
          id: 'allt',
          effort: 'high',
          uppdrag: `Leveransen är liten. Pröva att den gör exakt det förplanen säger och inget mer: rätt beroenden med exakt version och i rätt paket, rätt rader i granser.json, inga regler eller prov försvagade, inga personnamn, sökvägar, id:n eller hemligheter. Kör npm run kontroll själv.`,
        },
      ]
    : [
        ...(L.syns
          ? [
              {
                id: 'agaren',
                effort: 'high',
                uppdrag: `Se leveransen med ägarens ögon. Läs vad ${U}/PLAN-6.md och förplanens avsnitt 1 och 2 lovar att han får se, och ägarens beslut i målbildens avsnitt 14. Starta det på den egna datorn så som ${K}/hopsattning.json säger, ta egna skärmbilder i datorns och telefonens bredd och titta på dem. Leta efter: något som utlovas men inte finns eller inte går att klicka på, tekniska ord i text som en användare läser, för många val, ett utseende som inte är casinos (färger, stora rubriker, bordet i bild), svenska som är krånglig, text som inte får plats i telefonen, och sidor som ser trasiga ut.`,
              },
            ]
          : []),
        {
          id: 'granser',
          effort: L.extra_hog ? 'xhigh' : 'high',
          uppdrag: `Leta efter brott mot gränserna och mot det som skyddar pengar, behörighet och det publika repot. Målbildens gränsregler och granser.json; ${U}/dorrar-6.md om vad studion får nå. Leta efter: kod i webbläsaren som når serverns dörrar, en sida eller rutt utan skydd eller utan uttalad öppenhet, belopp som inte är hela ören, hemligheter eller nycklar i klientkod, personnamn ur källorna (i filnamn, id:n, kommentarer, provdata och bakade filer), medier eller stora filer i Git, lokala sökvägar, id:n för molnresurser, och en regel eller ett prov som försvagats (läs git diff för verktyg/, .github/ och granser.json).`,
        },
        {
          id: 'kod',
          effort: 'high',
          uppdrag: `Leta efter fel i koden och proven. Kör npm run kontroll och npm run bygg själv. Leta efter: prov som inte kan falla eller som beror på klockan eller på varandra, any och as-kast som döljer ett fel, undantag som sväljs, resurser och lyssnare som inte stängs, det som inte fungerar med tangentbord eller skärmläsare, package.json och LAS-MIG.md som inte stämmer med koden, döda filer, och beteende ur de gamla repona som förplanen säger ska följa med men som tappats.`,
        },
      ]
  // Ägaren, 30 december: en granskare är förvalet, och två bara för pengar och behörighet. 'en' tar leveransens uppdrag i
  // ordning efter vad ett fel kostar. En liten leverans har redan en enda granskare, 'allt', och den körs alltid.
  const ORDNING = ['granser', 'agaren', 'kod']
  const EN = {
    id: 'en',
    effort: 'xhigh',
    uppdrag: `Du är leveransens enda granskare. Ta uppdragen i den här ordningen och lägg tiden där ett fel kostar mest. Rapportera bara fynd med allvar 3 eller högre.\n${ORDNING.map((id) => VANLIGA.find((g) => g.id === id)).filter(Boolean).map((g, i) => `${i + 1}. ${g.uppdrag}`).join('\n')}`,
  }
  const GRANSKARE = L.liten ? VANLIGA : L.granskare ? [...VANLIGA, EN].filter((g) => L.granskare.includes(g.id)) : [EN]
  if (GRANSKARE.length === 0) throw new Error(`Leveransen ${L.id}: ingen granskare är vald, och en ogranskad leverans går inte in.`)
  const granska = (g) =>
    agent(
      `${H}
DITT UPPDRAG: granska leveransen ${L.id} som en utomstående som försöker fälla den. Du ändrar ingenting.
${g.uppdrag}
Läs ${L.liten ? '' : `${K}/plan.md och `}kvittona i ${K}/ för att veta vad som påstås, och pröva påståendena. Leveransen är det som skiljer arbetskopian från senaste commit (git status, git diff, och de nya filerna i git ls-files -o --exclude-standard).
${FYND}
Fil: ${K}/granskning-${g.id}.json med formen { "fynd": [...] }.`,
      { label: `granska:${A.plan}:${L.id}:${g.id}`, phase: 'Granskning', model: 'opus', effort: g.effort, schema: FYND_SCHEMA },
    )
  let granskning = await parallel(GRANSKARE.map((g) => () => granska(g)))
  // En granskare utan svar körs om en gång. Saknas svaret ändå committas inget: en ogranskad leverans går inte in.
  const saknas = GRANSKARE.filter((_, i) => !granskning[i])
  if (saknas.length > 0) {
    log(`${A.plan} ${L.id}: ${saknas.length} granskare utan svar, körs om en gång.`)
    const om = await parallel(saknas.map((g) => () => granska(g)))
    granskning = granskning.map((g, i) => g || om[saknas.indexOf(GRANSKARE[i])] || null)
  }
  if (granskning.some((g) => !g)) {
    utfall.push({ id: L.id, commit: '', kontroll: 'ogranskad', bygg: '', kvar: ['en granskare lämnade inget svar, och leveransen är inte committad'] })
    log(`${A.plan}: ledet stannar vid ${L.id}, eftersom en granskare saknar svar. Arbetet ligger ocommittat i arbetskopian.`)
    break
  }
  const fynd = granskning.flatMap((g, i) => g.fynd.map((x) => ({ ...x, id: `${GRANSKARE[i].id}:${x.id}` })))
  log(`${A.plan} ${L.id}: ${fynd.length} fynd från ${granskning.filter(Boolean).length} granskare.`)

  const slut = await agent(
    `${H}
DITT UPPDRAG: rätta granskningens fynd i leveransen ${L.id}, gör slutkontrollen och committa lokalt.
1. Pröva varje fynd mot koden. Stämmer det: rätta det, och skriv ett prov som hade fångat det där det går. Stämmer det inte: avvisa det med skälet.
2. Kör npm run kontroll och npm run bygg. Båda ska vara gröna. ${L.syns ? 'Ta nya skärmbilder av det du ändrat i det som syns, och titta på dem.' : ''}
3. Skriv kvittot ${K}/rattning.json: { "fynd": ${fynd.length}, "atgardade": [{ "id": "...", "hur": "..." }], "avvisade": [{ "id": "...", "varfor": "..." }], "kvar_for_ledaren": [...], "kontroll": "...", "bygg": "..." }.
4. Leta en sista gång efter personnamn ur källorna, lokala sökvägar, id:n för molnresurser, hemligheter och filer över 1 MB, i leveransens filer och i kvittona. ${NAMNKOLL} Committa inte om något finns kvar.
5. Committa lokalt, bara om kontrollen och bygget är gröna: git add -A och git commit med ett meddelande i en fil. Första raden: "Nystart etapp 6: ${L.id}, <vad leveransen är, högst sex ord>". Sedan en tom rad, två till fem korta rader om vad som går in, en tom rad och sist raden "${RUBRIK}". Commit-hooken ska gå igenom. Använd aldrig --no-verify, pusha inte och ändra inte tidigare commits. Går hooken inte igenom: rätta felet och försök igen; går det inte, lämna ocommittat och skriv varför.
Fynden (JSON):
${JSON.stringify(fynd)}
Svara med hashen för den commit du just gjorde (git rev-parse HEAD efter commiten), eller en tom sträng om du inte committade. Svara aldrig med en äldre commits hash. Svara också med utfallet av kontrollen och bygget, antal tillagda rader utan package-lock.json, hur ägaren öppnar det som syns, och det som är kvar.`,
    { label: `slut:${A.plan}:${L.id}`, phase: 'Rattning', model: 'opus', effort: hog, schema: SLUT_SCHEMA },
  )
  utfall.push({ id: L.id, ...(slut || { commit: '', kontroll: 'ingen slutkontroll', bygg: '', kvar: ['slutkontrollen lämnade inget svar'] }) })
  log(`${A.plan} ${L.id}: commit ${slut && slut.commit ? slut.commit.slice(0, 9) : 'saknas'}, kontroll ${slut ? slut.kontroll : '?'}, kvar ${slut ? slut.kvar.length : '?'}.`)
  // Samma hash som förra leveransen betyder att ingen ny commit gjordes.
  if (!slut || !slut.commit || slut.commit === forra) {
    log(`${A.plan}: ledet stannar efter ${L.id}, eftersom nästa leverans bygger på en commit som inte finns.`)
    break
  }
  forra = slut.commit
}

// Ingen return på toppnivå: filen ska gå igenom node --check. Kvittona ligger i nystart/etapp-6/<plan>/<leverans>/.
log(`Led ${A.plan} klart: ${JSON.stringify(utfall).slice(0, 3000)}`)
