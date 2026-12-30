export const meta = {
  name: 'nystart-etapp-6-forplan',
  description: 'Nystart etapp 6, förplan för studion: sex läsare (games kedja, casinos studio, den gamla jobbkön, det etapp 4 och 5 lämnar, underlagen, läget på main), fyra planerare, en som jämkar ihop dörrarna, två kritiker och slutversion. Skriver ingen kod.',
  whenToUse: 'Medan etapp 4 och 5 byggs, så att studion kan börja byggas samma stund som dess dörrar finns.',
  phases: [
    { title: 'Lasning', detail: 'sex läsare samtidigt', model: 'sonnet' },
    { title: 'Plan', detail: 'fyra planerare: lägg ut och kartan, samtycke och jobb, film och klipp, skapa dealer och studions yta' },
    { title: 'Dorrar', detail: 'en agent jämkar ihop studions behov med dörrarna i etapp 4 och 5' },
    { title: 'Kritik', detail: 'två kritiker: ägaren med pengar och samtycke, bygget med gränsreglerna' },
    { title: 'Slutversion', detail: 'en agent rättar planerna' },
  ],
}

// args: { main, mainSha, facit, sha, casino, games, gamesSha, ut }
//   main    en arbetskopia av main på mainSha (bara läsning): koden som finns, och nystart/ med målbild och planer
//   facit   den gamla koden utcheckad på sha (bara läsning)
//   casino  casinos repo (bara läsning), games kopian av games på gamesSha (bara läsning)
//   ut      mapp utanför repot dit allt skrivs
const A = args
const N = `${A.main}/nystart`

const HUVUD = `
Du arbetar i ombyggnaden "Nystart" av ett publikt repo: förplanen för etapp 6, studion. Du skriver ingen kod, bara underlag och planer, och bara i ${A.ut}. Ändra ingenting någon annanstans.
Källor, alla bara för läsning: koden som finns i dag i ${A.main} (main på commit ${A.mainSha}: AGENTS.md, granser.json, mapparna innehall/, grund/, visning/, ytor/, tjanster/, spel/ och verktyg/LAS-MIG.md); den gamla koden på commit ${A.sha} i ${A.facit}; casino i ${A.casino}; kopian av games på commit ${A.gamesSha} i ${A.games}.
Underlag: ${N}/MALBILD.md (avsnitt 5 "Var produkten bor", avsnitt 8 "Studion", avsnitt 12 med tabellen "Etapp 6, studion" och leveranserna 6.1 till 6.8, och avsnitt 14, där ägarens beslut går först), ${N}/malbild/studio-och-kort.md, ${N}/malbild/klippmetoden.md, ${N}/malbild/scenytan.md, ${N}/malbild/datamodell.md, ${N}/etapp-5/rorelsepaketet.md, ${N}/etapp-5/plan-5-1.md, ${N}/etapp-5/dorrar-5.md, ${N}/etapp-4/dorrar.md, ${N}/etapp-4/PLAN.md, ${N}/flyttlista/LISTA.md (avsnittet "## Etapp 6, steg 3") och ${N}/flyttlista/NOTER.md.
Vad etapp 6 är: utvecklarens yta, studion. En utvecklare ska gå från underlag till ett utlagt spel utan att ändra kod: skapa eller ta emot en dealer (docka i 3D eller film), rigga, välja rörelser och klipp, välja bord och bakgrund, spara, låsa och lägga ut. Leveranserna 6.1 till 6.8 står i målbildens avsnitt 12 och är utgångspunkten.
Ägarens krav, i hans ordning:
- Studion är ett eget delprojekt i repot (ytor/studio), och ytan där man skapar en dealer eller en docka ligger "vid sidan av", med games som källa. Den gamla, fula adminvyn ska bli mycket snyggare. Få val, förval, inga tekniska ord.
- "Korten": varje klipp är ett kort med direktiv. Man ska kunna radera ett klipp, punktbeställa ett nytt, och göra varianter som slumpas in eller senare väljs av en regissör utifrån. Regissören själv byggs efter etapp 6. Sömmen byggs redan i 5.1 PR 6a: planera bara mot den.
- Klippmetoden: nivåerna i games är grunden, med ankarbilder och hela sekvenser, och kort 2 till 7 härleds. Vilka nivåer, klipp och filtyper som finns är öppet: ägaren har sagt att han kommer att göra brutala ändringar i vilka rörelsefiler som görs. Planen får därför aldrig låsa ett antal klipp, en lista av id:n eller en filtyp. Allt som läser rörelser ska styras av formatet i paketets lista, som i ${N}/etapp-5/rorelsepaketet.md.
- Bolaget väljer dealer, bakgrund och bord ur det som det har tilldelats, och ska senare kunna skapa en egen dealer. Kopplingen mellan scen och bolag ska vara enkel (de sex reglerna i protokollets beslut, återgivna i målbildens avsnitt 14).
- Ingen grunddocka tas från casino. Köpt, genererad film är en metod bland andra, men varje köp kräver ägarens ja med skattad kostnad, och kommer efter samtycke och full radering.
- GPU-workern och allt i läppsynkkedjan står kvar och rörs inte: ingen leverans i planen får stänga ned, radera eller ändra dem.
Fasta regler: repot är publikt, så skriv inga personnamn (games figurmodell och casinos förlagor bär ett verkligt förnamn: skriv "person A"), inga id:n för molnresurser, inga lokala sökvägar och inga hemligheter. Läs aldrig .env-filer. Öppna inga bilder, filmer eller dockor, och kopiera inga medier. Rörelsepaketets filer läser du inte: allt du behöver om paketet står i rorelsepaketet.md, och inget id eller filnamn ur paketet skrivs någonstans.
Skriv på svenska, kort, med slutsatsen först och tal i tabeller. Märk varje tal som mätt, räknat eller skattat. Skilj på det du har läst själv och det du antar. Fråga inte och stanna inte: avgör själv och skriv skälet.
`

const LASARE = [
  { id: 'games', uppdrag: `Läs games kedja för att göra en dealer, från underlag till färdig docka och rörelser: vilka steg finns (underlag och mått, docka i 3D, rigg, figurmodell, rörelser och spår, film av dockan, nivåer och klipp), vilket skript eller vilken sida gör varje steg, vad som är handarbete och vad som är kod, vad varje steg tar in och lämnar ut (filtyp och form, inte innehåll), och vilka yttre tjänster som anropas (bara namnet på tjänsten, aldrig nycklar). Jämför med det som redan är intaget på main (innehall/rigg, innehall/rorelser, innehall/bord, innehall/dockor om den finns): vad finns, vad saknas. Skriv ${A.ut}/las-games.md.` },
  { id: 'casino', uppdrag: `Läs casinos grå studio och dess efterarbete av film: skärmarna och stegen i studion, och koden som gör grön film till spelarens format (friläggning, mask, kortspår, kortfoljd.ts och det som räknar fram kort 2 till 7 ur film). Säg för varje del: filer och rader, vad den gör, vad förplanen för etapp 5 redan tar (läs flyttlistorna i ${N}/etapp-5/plan-5-1.md) och vad som är kvar till etapp 6. Skriv ${A.ut}/las-casino.md.` },
  { id: 'jobb', uppdrag: `Läs den gamla koden för betalda och långa jobb: services/studio-worker/lib/queue.mjs, packages/studio-registry/server/studio-jobs-contract.mjs, apps/admin/lib/studio-jobs-store.mjs och det de anropar. Hur garanteras att ett betalt jobb startas en gång och att två klick ger ett jobb? Vilka jobbtyper finns, vilka lägen har ett jobb, hur redovisas kostnad, och vad händer när workern startas om mitt i ett jobb? Läs också hur samtycke och radering av en persons underlag fungerade, om det fanns. Läs flyttlistans avsnitt "## Etapp 6, steg 3" och noterna: vilka rader, vart de ska och på vilket sätt. Skriv ${A.ut}/las-jobb.md, med skyddsproven som måste följa med.` },
  { id: 'kvar', uppdrag: `Samla allt som etapp 4 och 5 uttryckligen lämnar till etapp 6. Sök efter "etapp 6" och "6." i ${N}/etapp-4/*.md, ${N}/etapp-5/*.md, ${N}/MALBILD.md och ${N}/PROTOKOLL.md, och läs listorna "kvar" och "till_ledaren" i kvittona under ${N}/etapp-5/5-0 och ${N}/etapp-5/5-1 (JSON-filer). Skriv ${A.ut}/las-kvar.md: en tabell med vad som lämnas, var det står (fil och rad), vilken av leveranserna 6.1 till 6.8 det hör till, och om det är ett krav, ett förslag eller en öppen fråga. Säg också vad som inte passar i någon av de åtta.` },
  { id: 'underlagen', uppdrag: `Läs de fyra underlagen ${N}/malbild/studio-och-kort.md, ${N}/malbild/klippmetoden.md, ${N}/malbild/scenytan.md och ${N}/etapp-5/rorelsepaketet.md, och målbildens avsnitt 8 och 12. Skriv ${A.ut}/las-underlagen.md: för var och en av leveranserna 6.1 till 6.8 vad som ska byggas enligt underlagen (skärmar, tabeller, dörrar, jobb), vad som är avgjort och vad som är öppet, och varje motsägelse mellan underlagen. Rörelsepaketet kom sist (30 december): säg vad i de äldre underlagen som det ersätter eller gör inaktuellt.` },
  { id: 'main', uppdrag: `Läs det som finns på main i dag och som studion ska bygga på: paketen i innehall/ (format, kontroll, lagring per slag), grund/filer, tabellerna i schemana studio och publish (grund/databas, baslinjen och de senare databasfilerna), rollernas rättigheter (grund/databas/roller), reglerna i granser.json om ytor/studio och tjanster/dealerworker, skelettet i ytor/studio om det finns, och visning/scen3d. Skriv ${A.ut}/las-main.md: en tabell per område med vad som finns (dörr och signatur), vad som är förberett men tomt, och vad som saknas helt för leveranserna 6.1 till 6.8.` },
]

phase('Lasning')
const lasning = await parallel(
  LASARE.map((l) => () =>
    agent(`${HUVUD}\nDITT UPPDRAG: ${l.uppdrag}\nHögst fyra sidor. Svara med fem rader om det viktigaste.`, { label: `läsare:${l.id}`, phase: 'Lasning', model: 'sonnet', effort: 'medium' }),
  ),
)
log(`Läsare klara: ${lasning.filter(Boolean).length} av ${LASARE.length}.`)

const PLANER = [
  { id: '6-1', namn: 'lägg ut, och kartan blir skrivbar', effort: 'xhigh', uppdrag: `Leveranserna 6.1 och 6.2. Spara, låsa och lägga ut en scen från studions steg 5: *Lägg ut* låser och tilldelar av sig självt, och när en scen läggs ut igen skriver samma transaktion en ny spelversion för varje spel som använder den. En återkallad scen stoppar bara nya val. Chefens *Lägg till* tas bort. Kartan över klippen blir skrivbar: förval, välj bort, dra tillbaka och radera, med den gemensamma spärren mot att ett spel använder klippet, och direktivet på varje kort.` },
  { id: '6-2', namn: 'samtycke, radering, mottagning och jobb', effort: 'xhigh', uppdrag: `Leveranserna 6.3 och 6.4. Samtycke och full radering av en person, som ska vara klara före den första uppladdningen. *Ta emot en färdig docka*, och en filmdealer utan docka. Jobben i tjanster/dealerworker: lätta varianter, bakning, film av dockan, punktbeställning av ett klipp och variant av ett klipp, med ett gemensamt beställningsnummer. Ett betalt jobb startas en gång, två klick ger ett jobb, och kostnaden redovisas. Säg för varje jobbtyp om den kostar pengar hos en yttre tjänst, och hur ägarens ja hämtas in innan det första köpet.` },
  { id: '6-3', namn: 'film och klipp', effort: 'xhigh', uppdrag: `Leveranserna 6.5 och 6.8. Ladda upp en tagning och kapa den vid ankarna. Grön film till spelarens format: friläggning, mask och kortspår. Kort 2 till 7 räknas fram ur film. Provet utan kostnad (samma giv i gammal och ny version av games bredvid varandra), sedan ankarbilder och köp av genererad film med tabeller för ankarbild och tagning. Allt formatstyrt mot rörelsepaketets lista: inga antal, inga id:n och ingen fast filtyp i kod eller prov. Säg tydligt vad som ändras om ägaren byter nivåer eller klipp, och visa att planen tål det.` },
  { id: '6-4', namn: 'skapa dealer, finlir och studions yta', effort: 'high', uppdrag: `Leveranserna 6.6 och 6.7, och studions yta som helhet. *Skapa dealer*: först ett skelett av en färdig yta i 3D, sedan underlag och köp. Finlir: justera händer, armbågar och blick. Sidkartan för ytor/studio: varje adress, vem som når den, skyddad() eller oppen(), de fem stegen och var ytan för att skapa en dealer ligger. Utseendet: vad som tas ur visning/utseende, och vad ägaren ser och klickar på efter varje leverans. Sömmen för regissören utifrån byggs i 5.1 PR 6a (valet av variant): planera bara mot den, och säg var studion läser och skriver det valet.` },
]

phase('Plan')
const planer = await parallel(
  PLANER.map((p) => () =>
    agent(
      `${HUVUD}
DITT UPPDRAG: skriv förplanen "${p.namn}".
${p.uppdrag}
Läs läsarnas underlag i ${A.ut}/las-*.md. Bygg mot dörrarna som finns eller är planerade: ${N}/etapp-4/dorrar.md och ${N}/etapp-5/dorrar-5.md. Öppna källorna själv där underlaget inte räcker.
Skriv ${A.ut}/plan-${p.id}.md med rubrikerna:
1. Vad delen levererar, och vad ägaren kan se och klicka på när den är klar.
2. Skärmar, jobb eller format, en rad var: vad, förlaga (fil i casino, games eller den gamla koden), ny plats i trädet.
3. Rader ur flyttlistan som hör hit, med ny fil och sätt (flytta, skriv om, nytt), och antal rader (mätt eller skattat).
4. Databasen: nya tabeller, kolumner, rättigheter per roll och transaktionslås. Ge inga nummer till databasfiler eller låsklasser: skriv "ledaren delar ut numret" och säg vad filen gör.
5. Vad delen behöver av dörrarna i etapp 4 och 5 (paket, funktion, signatur), och vad som saknas.
6. Prov: vad som provas utan webbläsare, vad som kräver en webbläsare, vad som bara kan provas mot en yttre tjänst, och vilka skyddsprov ur den gamla koden som följer med.
7. Leveranser i ordning: PR:er på högst omkring 1 500 rader med prov, var och en med vad som syns, vad den väntar på (i etapp 4, 5 eller 6) och vad som kan byggas samtidigt. Förarbeten som inte syns räknas för sig. Ett nytt beroende och ett ändrat kontrakt går i en egen PR.
8. Vad som kostar pengar eller ändrar något i molnet, och kräver ägarens ja: vad, när i ordningen och skattat belopp.
9. Risker med sannolikhet och påverkan 1 till 5, och det som lämnas till efter etapp 6.
Svara med högst tio rader.`,
      { label: `plan:${p.id}`, phase: 'Plan', model: 'opus', effort: p.effort },
    ),
  ),
)
log(`Planer klara: ${planer.filter(Boolean).length} av ${PLANER.length}.`)

phase('Dorrar')
const dorrar = await agent(
  `${HUVUD}
DITT UPPDRAG: jämka ihop studions behov med dörrarna som finns och planeras.
Läs ${A.ut}/plan-6-1.md, plan-6-2.md, plan-6-3.md och plan-6-4.md, ${N}/etapp-4/dorrar.md, ${N}/etapp-5/dorrar-5.md och ${N}/etapp-5/plan-5-1.md (avsnitt 6, leveranserna).
Skriv ${A.ut}/dorrar-6.md:
1. Varje anrop från studion och dealerworkern till kärnan och innehållet: vem som anropar, paket, funktion, och om dörren finns på main, är planerad i etapp 4 eller 5, eller saknas.
2. Det som saknas, och vilken leverans i etapp 4, 5 eller 6 som bör ta det, så att ledaren kan föra det dit innan leveransen byggs.
3. Motsägelser mellan de fyra planerna (samma skärm, tabell eller fil i två planer, olika namn på samma sak, två leveranser som skriver samma fil) och hur de löses. Rätta planerna.
4. Alla databasfiler och låsklasser som planerna behöver, i en lista i byggordning, utan nummer.
5. Byggordningen för etapp 6: vågor, vad som kan börja innan etapp 5 är klar (och mot vad), vad som måste vänta, vad som går samtidigt, och de längsta kedjorna. Räkna PR:erna: hur många syns och hur många är förarbeten, per del och totalt, och rader med prov (skattat).
Svara med högst tolv rader.`,
  { label: 'dörrar:6', phase: 'Dorrar', model: 'opus', effort: 'xhigh' },
)

const KRITIK_SCHEMA = {
  type: 'object',
  properties: {
    fynd: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          allvar: { type: 'integer', minimum: 1, maximum: 5 },
          var: { type: 'string' },
          vad: { type: 'string' },
          forslag: { type: 'string' },
        },
        required: ['id', 'allvar', 'var', 'vad', 'forslag'],
      },
    },
  },
  required: ['fynd'],
}
const KRITIKER = [
  { id: 'agaren', uppdrag: `Läs planerna som ägaren skulle, och som den som vaktar pengar och personuppgifter. Leta efter: något han bett om som saknas (korten med direktiv, radera, punktbeställa, varianter, en snygg och enkel yta, skapa dealer vid sidan av), ett tekniskt ord eller för många val i en yta, en leverans som inte ger något synligt, ett antal klipp, ett id eller en filtyp som är låst trots att han kommer att ändra rörelsefilerna, ett köp eller en ändring i molnet utan hans ja, ett betalt jobb som kan startas två gånger, en uppladdning före samtycke och full radering, en radering som lämnar något kvar (filer, kopior, härledda filer, jobb, loggar), och något som rör GPU-workern eller läppsynkkedjan.` },
  { id: 'bygge', uppdrag: `Läs planerna som den som ska bygga dem samtidigt med flera agenter, och mot gränsreglerna i ${A.main}/AGENTS.md och ${A.main}/granser.json. Leta efter: två PR:er som skriver i samma fil, en skärm eller ett jobb som behöver en dörr som inte finns, en leverans som är för stor för en PR, prov som inte går att köra i CI, en rad i flyttlistan som ingen plan tar eller som två planer tar, kod i webbläsaren som når kärnan, lagringen, plånboken eller databasen, en rutt utan skyddad() eller oppen(), dealerworkern som läser något den inte får läsa, medier eller personnamn i Git, och ett syskon som läser ett syskon utan rad i granser.json.` },
]
phase('Kritik')
const kritik = await parallel(
  KRITIKER.map((k) => () =>
    agent(
      `${HUVUD}
DITT UPPDRAG: ${k.uppdrag}
Läs ${A.ut}/plan-6-*.md och ${A.ut}/dorrar-6.md. Belägg varje fynd med en rad i en plan, i målbilden eller i en källa. Hitta inte på fynd.
Skriv fynden till ${A.ut}/kritik-${k.id}.json med formen { "fynd": [...] } och lämna samma lista som svar.`,
      { label: `kritik:${k.id}`, phase: 'Kritik', model: 'opus', effort: 'high', schema: KRITIK_SCHEMA },
    ),
  ),
)
const antalFynd = kritik.filter(Boolean).reduce((n, k) => n + k.fynd.length, 0)
log(`Kritik klar: ${antalFynd} fynd.`)

phase('Slutversion')
const slut = await agent(
  `${HUVUD}
DITT UPPDRAG: rätta planerna efter kritiken.
Läs ${A.ut}/kritik-agaren.json och kritik-bygge.json, planerna och dorrar-6.md. Pröva varje fynd. Stämmer det: rätta planen. Stämmer det inte: avvisa det med skälet.
Skriv sist ${A.ut}/PLAN-6.md, högst två sidor: slutsatsen för ägaren i fem rader (vad han får se och i vilken ordning), en tabell med leveranserna (PR, vad som syns, vad den väntar på, vad som går samtidigt), det som måste in i etapp 4 eller 5 först, det som kostar pengar eller kräver hans ja, de fem största riskerna med sannolikhet och påverkan, och frågor till ägaren med ett förval var.
Gå sedan igenom varje fil du har skrivit eller rättat i ${A.ut}: inga personnamn, inga lokala sökvägar (skriv mappar från repots rot eller "<mapp med games>"), inga id:n för molnresurser och inga id:n eller filnamn ur rörelsepaketet.
Skriv ${A.ut}/slut-6.json: { "atgardade": [...], "avvisade": [...], "till_ledaren": [...] }.
Svara med antalen och med det ledaren måste avgöra.`,
  { label: 'slutversion:6', phase: 'Slutversion', model: 'opus', effort: 'xhigh' },
)

const resultat = { lasare: lasning.filter(Boolean).length, planer: planer.filter(Boolean).length, dorrar, fynd: antalFynd, slut }
// Ingen return på toppnivå: filen ska gå igenom node --check.
log(`Resultat förplan etapp 6: ${JSON.stringify(resultat).slice(0, 3000)}`)
