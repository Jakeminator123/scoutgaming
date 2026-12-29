export const meta = {
  name: 'nystart-malbild-syntes',
  description: 'Nystart etapp 2: skriv MALBILD.md ur förslagen, underlagen, domarna och ledarens avgöranden, låt fyra kritiker pröva den och skriv slutversionen.',
  phases: [
    { title: 'Utkast', detail: 'en skribent skriver målbilden; en läsare tar fram vad som ändrats i games', model: 'opus' },
    { title: 'Kritik', detail: 'fyra kritiker prövar utkastet mot koden, besluten, byggbarheten och underlagen', model: 'opus' },
    { title: 'Slutversion', detail: 'skribenten för in det som höll', model: 'opus' },
  ],
}

// Etapp 2c: målbilden skrivs ur förslagen, underlagen, domarna och ledarens avgöranden.
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/etapp-2c-malbild.mjs', args: { scout, casino, games, nystart, sha } }).

const a = args
const NY = a.nystart
const MAL = NY + '/malbild'

const GRUND = [
  'Du arbetar i etapp 2 av en ombyggnad som Jakob beställde 29 december 2026: repot scoutgaming byggs om från en ren stomme i samma repo. Etappens resultat är nystart/MALBILD.md, som Jakob och en utomstående granskare läser innan något raderas.',
  'Ändra ingenting utanför din egen leveransfil. Skapa ingen gren och ingen worktree. Kör inga installationer, byggen eller testsviter. Committa inget. Starta ingenting som kostar pengar. Små läsande kommandon går bra (git grep, git show, git diff).',
  'Läs aldrig .env-filer och skriv aldrig ut nycklar. Skriv aldrig namn på verkliga personer som har filmats eller skannats; säg "en verklig dealer". Repot är publikt.',
  '',
  'Var saker ligger:',
  '- Scoutgaming, dagens kod: ' + a.scout + ' (commit ' + a.sha + ' plus mappen nystart/).',
  '- Casino: ' + a.casino + '. Games: ' + a.games + ' (har ändringar som ännu inte är committade; läs arbetskatalogen).',
  '- Protokollet med alla Jakobs beslut: ' + NY + '/PROTOKOLL.md. Kvittot över tömningen av Neon och Blob: ' + NY + '/tomning.md.',
  '- Etapp 2:s material i ' + MAL + '/: forslag-produkten.md, forslag-driften.md, forslag-granserna.md (tre mappträd), datamodell.md, ts-kedja-ci.md, studio-kontrakt.md, skyddsnat.md, frysning.md (fem underlag), dom-jakob.md, dom-flytten.md, dom-agenterna.md (tre domar med var sitt sammanvägda träd).',
  '- Inventeringen: ' + NY + '/inventering/ (domar.json, luckor.json, krav-*.md, importer.json) och ' + NY + '/slutdomar/krockar.json (importer från IN-filer till filer som inte är IN).',
].join('\n')

const AVGORANDEN = [
  'LEDARENS AVGÖRANDEN. De gäller över förslagen, underlagen och domarna där de krockar. Följ dem. Menar du att ett avgörande är fel i sak skriver du det i kvittot, inte i målbilden.',
  '',
  'A. Trädet. Produktens skal med Jakobs egna ord, fyllt med driftens lösningar och gränsernas kontroll (det är dom-jakobs sammanvägda träd, med ändringarna här). Roten har åtta mappar:',
  '   ytor/ (det man ser; två Next-appar: webb och studio), tjanster/ (det som kör utan sida: spelserver, realtidskanal, dealerworker), spel/ (bara speltyper: blackjack, och LAS-MIG.md som mall för nästa spel; ingen tom roulettemapp), innehall/ (åtta slag: personer, dockor, rigg, rorelser, rorelsescheman, bord, bakgrunder, scener), visning/ (scen3d och utseende; samma 3D-kod i studion och spelet), grund/ (konton, bolag, planbok, spelbord, publicering, jobb, slump, filer, ingress, databas), prov/ (neutral fixtur, rigg med riktig PostgreSQL, en hel hand genom kanalen), verktyg/ (bara det som CI eller en utrullning startar). I roten också granser.json, AGENTS.md, CLAUDE.md, README.md, package.json, package-lock.json, vercel.json och .github/.',
  '   - Inga rotmappar som heter paket, kontrakt, appar, enheter eller lager. Varje kontrakt ligger hos sin ägare.',
  '   - grund/: varje mapp äger tabeller eller en yttre tjänst, annars får den inte finnas.',
  '   - spel/blackjack/: kontrakt/ (kommandon, läge, händelser, gränser, fasta tider, handlingar: vad en dealer måste kunna), karna/ (regler, runda, sko, skobevis; ren kod), spelbord/ (koordinator och avräkning bakom portar), klient/, prov/.',
  '   - innehall/<slag>/: format.ts, kontroll.ts, lagring.ts, prov/ och start/ vid behov. Formatet ligger i Git, versionerna i databasen och filerna i Blob, med samma namn på alla tre ställena. Inga dockor, rörelsespår eller personnamn i Git.',
  '   - innehall/rorelsescheman/blackjack/standard-1/ med niva-1 till niva-4 och fältet kravs per handling (nivå 1 räcker inte för en hel runda). Fler standarder kan komma som standard-2.',
  '   - ytor/webb/app/: logga-in (med rollval), (spelare) med entré, lobby och bord, spelbolag, chef. ytor/studio/app/: 1-input, 2-docka, 3-rorelser, 4-gra-studio, 5-lagg-ut och bibliotek.',
  '   - Riktning: ytor och tjanster -> spel -> visning -> innehall -> grund. innehall läser aldrig spel; spelets krav och tider skickas in som argument. grund/planbok läser aldrig grund/spelbord. spel/*/karna och spel/*/kontrakt är ren kod med egen typprofil utan typer för Node och webbläsare.',
  'B. Namn. Svenska utan å, ä och ö i sökvägar och kod, som i casino och games. Ordet scen används i kod och tabeller; i ordlistan står att scen är det Jakob kallar konfiguration (dealer, bord, bakgrund och rörelseschema).',
  'C. Databasen. datamodell.md gäller, med dessa ändringar: schema- och tabellnamnen behålls som i datamodell.md, så att pengakoden rörs så lite som möjligt; varje tabell har exakt en ägande mapp, skriven i granser.json; schemat är en numrerad serie i grund/databas/schema; saldo, valuta och status ligger kvar på spelarraden och inloggningen flyttas till konton; en databasroll per del som körs (migrator, spelserver, webb, studio, dealerworker, läsning) och bara spelservern får ändra saldo och avräkning; PostgreSQL 18 också i CI. Avräkning och bordsmedlem sparar både spelarens och spelets bolag från början, med en spärr som kräver att de är lika i första versionen. Lägg till det domarna saknade: bakade rörelser per docka, två lätta varianter av dockan (dator och telefon), stol i scenversionen, fältet kravs i rörelseschemat och bordets fasta tider (leadMs, cardMs) i spelversionen. Hela ören, revisionskedja per bord och borttagen utkorg görs i egna PR:er efter att de flyttade proven är gröna. Databasen är den tömda scoutgaming_main i Neon-projektet croupier-production (PostgreSQL 18.7), som döps om i etapp 7.',
  'D. Inloggning. Webben loggar in alla konton; spelservern läser bara sessionen och ser aldrig lösenord. Försökstaket flyttas från processens minne till databasen. Ett Scout-konto väljer Chef eller Utvecklare efter inloggningen; ett bolagskonto kommer till bolagets yta; en spelare till lobbyn.',
  'E. Spelare och bolag. Varje spelare tillhör ett bolag och spelar i första versionen bara sitt bolags spel. Scout är ett bolag bland de andra. Ett bolag får spelare genom registrering på bolagets egen lobbyadress. Det här är en fråga till Jakob som inte stoppar något.',
  'F. Rörelser. Förutsättningen att nya rörelser kommer från casinos rörelseeditor var fel: editorn lägger bara färdiga klipp efter varandra. Jakob har bestämt att nivåerna ("Levels") är rörelsestandarden och att den är fristående till namnet: inga personnamn och ingen koppling till casinos dockor. Games rörelsebank är källan, games rigg och figurmodell blir de enda, casinos bordsmått de enda. Spåren sparas som lägen i bordets koordinater, bakas till ledvridningar per docka i dealerworkern, och spelaren laddar bakade klipp, ett i taget. Nya klipp kommer in som uppladdade spår i samma format eller som justeringar av hand, armbåge och blick i studion; intaget skrivs i etapp 6. Id:n med personnamn döps om vid intaget, och filen med källor går inte in i repot.',
  'G. Visning och pengar. Klienten väljer rörelse ur spelhändelsen. Dealern kan aldrig stoppa ett utfall: de fyra prov där visningen rullar tillbaka rundan vänds, importerna på rad 11 till 13 i services/game/games/blackjack/table/coordinator.mjs klipps och vägen med fasta tider på rad 192 behålls.',
  'H. TypeScript-kedjan enligt ts-kedja-ci.md: npm med arbetsytor och en låsfil, Node 24.22.3, TypeScript 7.0.2, Oxlint, Nodes egen provkörare. Next bygger de två apparna, spelservern kör .ts direkt och realtidskanalen buntas till en fil. Ett prov flyttas med koden, ses grönt och skrivs sedan om till TypeScript i samma PR.',
  'I. CI. Två flöden: CI (typkontroll, lint, gränser och form; prov mot riktig PostgreSQL 18 på varje PR; slutjobbet heter CI och har if: always(); noll körda prov är rött) och Foreign branch guard (regeln står direkt i flödet, utan hjälpfiler). Inga schemalagda flöden.',
  'J. Drift efter tömningen. Det här ersätter frysning.md där de krockar. Neon och Blob tömdes och spelmotorn pausades 29 december efter Jakobs ja (tomning.md). Det finns ingen gammal sajt att skydda och ingen återgång till den gamla produkten. Därför: stommen får bygga på Vercel direkt och visar en enkel sida på den publika adressen; varje etapp rullas ut och provas på den riktiga adressen, i stället för ett stort byte i etapp 7. Jobbworkerns automatiska bygge på Render är redan av. Nya Render-tjänster (spelservern i etapp 4, dealerworkern i etapp 6) skapas nya och kräver Jakobs ja för kostnaden. De gamla tjänsterna, projekten, lagren, GPU-platserna och hemligheterna raderas i etapp 7 efter Jakobs ja. Stommens PR mergas med gh pr merge --match-head-commit, eftersom dagens merge-verktyg kräver den gamla CI:n. Det som fortfarande gäller ur frysning.md: checkarna CI och Foreign branch guard måste finnas med samma namn i stommens PR, de schemalagda flödena tas bort, och tjänste-id:n och GPU-platser sparas i ett driftregister innan filerna raderas.',
  'K. Etapperna. 3: stommen, som raderar allt gammalt i en PR och inte flyttar något. 4: kärnan in, i ordningen facit (dagens skyddsprov körda på den gamla koden), databas med rigg och neutral fixtur med hel scenkedja, slump och spelkärna, plånbok, konton och bolag, publicering, spelbord, kanal, och sist de egna PR:erna för ören, kedja per bord och utkorg. 5: börjar med innehållsformaten, scen3d, lätt docka, bakning och mätning på telefon; sedan spelarens webb, bolagets yta och chefens översikt. 6: studion, med scen och publicering först, sedan rörelser, sedan dealerworkern med docka och input. 7: gamla tjänster och lager raderas, en hand spelas online. 8: nystart/ raderas. Två prov körs vid sidan av redan nu: telefonprovet (en lätt, bakad docka i en telefons webbläsare) och facit.',
  'L. Filer som skrivs på nytt, fler än de fyra i protokollet: services/game/server.mjs, apps/admin/lib/studio-native-runtime.mjs (upplöses: sessionen till grund/konton, databasen till grund/databas), packages/studio-registry/server/repository.mjs (lever kvar bara som transaktionen), packages/operators/server/operator-store.mjs (delas i bolag och publicering), samt shared-room-access.mjs, shared-room-service.mjs, partner-session.mjs och presentationsdelen av koordinatorn. De 19 IN-filerna i det delade bordets kanal och klient, som saknade rad i alla tre förslagen, får egna rader i flyttplanen (se dom-flytten.md avsnitt 3).',
  'M. Regler för agenter. Nya AGENTS.md ryms på en sida: arbeta i en mapp och läs mappens LAS-MIG, granser.json och AGENTS.md; nytt beroende i egen PR; ledaren delar ut migreringsnummer; en kontraktsändring går in före koden som använder den; pengar ändras bara i grund/planbok och bara av spelservern; varje rutt är skyddad() eller oppen(); inga personnamn, dockor eller spår i Git; arbetskopior utanför projektmappen; PR mot main från jakob/*, en granskning per PR.',
  'N. Raderingen. Slutdomarna i nystart/slutdomar/ och importkontrollen avgör vad som raderas. De körs medan du skriver; lämna en tydlig plats i avsnittet om flytten för de slutliga antalen (skriv "fylls i av ledaren") och hitta inte på siffror.',
].join('\n')

const DISPOSITION = [
  'Skriv ' + NY + '/MALBILD.md, högst 480 rader, med exakt dessa avsnitt:',
  ' 1. Slutsats. Högst tolv rader: vad som byggs, hur trädet ser ut i en mening, vad som är störst risk och vad Jakob ska säga ja eller nej till.',
  ' 2. Trädet. Ett kodblock ned till tre nivåer med en kort kommentar per mapp. spel/blackjack och innehall visas ned till fyra nivåer.',
  ' 3. Ordlista. En tabell med de ord som måste betyda samma sak överallt (scen, spelbord, spelversion, docka, rigg, rörelse, rörelseschema, nivå, handling, bolag, spelare, konto, yta, tjänst).',
  ' 4. Gränser. Högst tio regler. För varje: regeln, varför, och hur en maskin fäller ett brott.',
  ' 5. Var produkten bor. En tabell: rollvalet, chefens översikt, studions fem steg, bolagets yta, entré och lobby, spelbordets klient, spelservern, plånbok och avräkning, bolag och behörighet, publicering, realtidskanalen, dealerworkern.',
  ' 6. Lägga till något nytt. Steg för steg med filerna som skapas: ett nytt spel, en ny dealer, ett nytt bord, en ny bakgrund, en ny rörelse.',
  ' 7. Databasen. Ägande mapp per tabellgrupp, rollerna och ändringarna mot datamodell.md. Peka på datamodell.md för kolumnerna.',
  ' 8. Studion. Formaten i korthet och vägen från input till spelbar dealer, med vad som finns, vad som är oprovat och vad som måste skrivas. Peka på studio-kontrakt.md.',
  ' 9. TypeScript, bygge och CI. Kedjan, de körande delarna och var de byggs, och stommens första innehåll (listan med filer som gör en tom stomme grön).',
  '10. Skyddsnätet. Vad som bärs över, i antal och per del, och vad som ska finnas innan första flytten. Peka på skyddsnat.md.',
  '11. Drift. Läget efter tömningen, vad som finns kvar i molnet, vad som skapas nytt och när, och vad som kräver Jakobs ja.',
  '12. Etapperna 3 till 8. För varje etapp: vad som går in i vilken ordning och vad som är klart när. Flyttabellen för etapp 4 ska ha en rad per del av dagens kod som går in, med dagens sökväg, ny plats och sättet (flytta, bind om, skriv om).',
  '13. Risker, i fallande ordning, med vad som görs åt var och en.',
  '14. Beslut. Tre delar: Jakobs beslut (kort lista), ledarens avgöranden (tabell: fråga, val, vem som sa annat), och högst tre frågor till Jakob som inte stoppar något.',
  '',
  'Så skriver du: svenska, enkla ord, hela meningar, slutsatsen först i varje avsnitt, tabeller där det jämförs. Skriv för någon som inte har läst förslagen. Varje påstående om dagens kod har sökväg och rad. Märk egna bedömningar med ordet Bedömning och tal du inte kan mäta med ordet skattning. Hitta inte på filer, kommandon eller versionsnummer; det du inte har sett skriver du som okänt. Länka till underlagen i malbild/ i stället för att upprepa dem.',
].join('\n')

const KVITTO = {
  type: 'object',
  properties: {
    fil: { type: 'string' },
    rader: { type: 'number' },
    viktigast: { type: 'array', items: { type: 'string' } },
    invandningar: { type: 'array', items: { type: 'string' }, description: 'avgöranden du menar är fel i sak, med belägg; tom lista om inga' },
    oklart: { type: 'array', items: { type: 'string' } },
  },
  required: ['fil', 'rader', 'viktigast', 'invandningar', 'oklart'],
}

const skribent = [
  GRUND,
  '',
  'DITT UPPDRAG: skriv målbilden. Läs först protokollets avsnitt Beslut, de tre domarna i sin helhet och tomning.md. Läs sedan de tre förslagen och de fem underlagen. Öppna koden där du behöver belägg.',
  '',
  AVGORANDEN,
  '',
  DISPOSITION,
  '',
  'Svara med kvittot.',
].join('\n')

const gamesDelta = [
  GRUND,
  '',
  'DITT UPPDRAG: games har ändrats sedan kartan och kravrapporten skrevs. Jakob säger att ändringarna där är klara för tillfället. Ta reda på vad som ändrats och vad det betyder för målbilden.',
  'Kartan lästes på commit ef1210e. Läs git log, git status, git diff ef1210e och git diff --cached ef1210e i ' + a.games + ' (ändringarna kan ligga committade, köade eller i arbetskatalogen; läs alla tre). Läs också dokumentationen som ändrats (dokumentation/, README.md) och en eventuell överlämning från agenten som arbetat där.',
  'Jämför med ' + NY + '/inventering/krav-games-dealerkedja.md, ' + NY + '/inventering/games.json och ' + MAL + '/studio-kontrakt.md.',
  'Leverans: skriv ' + MAL + '/games-delta.md, högst 120 rader: (1) vad som ändrats, grupperat efter del (input, personbygge, rigg och handprofiler, kamera och ljus, rörelser och nivåer, export av dockan, dokument), med fil och vad ändringen gör; (2) vilka påståenden i kravrapporten och i studio-kontrakt.md som inte längre stämmer, med rad; (3) vad det betyder för formaten i innehall/ (docka, rigg, rörelse, rörelseschema, scen) och för vägen från input till spelbar dealer; (4) det du inte kunde avgöra.',
  'Svara med kvittot.',
].join('\n')

const LINSER = [
  {
    id: 'koden',
    text: 'Pröva målbilden mot koden. Välj minst 20 påståenden om dagens filer (sökvägar, rader, vad en fil gör, vad som importerar vad, vad som går att flytta ordagrant) och öppna koden. Pröva särskilt flyttabellen i avsnitt 12: finns varje sökväg, stämmer sättet (flytta, bind om, skriv om) med vad filen importerar enligt inventering/importer.json och slutdomar/krockar.json, och saknas någon del av det delade bordet, plånboken, inloggningen eller bolagen?',
  },
  {
    id: 'besluten',
    text: 'Pröva målbilden mot Jakobs beslut och ord. Gå igenom varje beslut i protokollets avsnitt Beslut och varje avgörande från ledaren: syns det i målbilden, motsägs det någonstans, och är något av Jakobs ord borttappat (rollvalet chef eller utvecklare, studions fem steg, ett spel per mapp med samma inre form, fast plats och fast format för dockor, rigg, bord och rörelsescheman, nivåerna som fristående rörelsestandard, spelbolagets enklare variant, TypeScript, radera utan att tveka)? Pröva också språket: skulle Jakob förstå varje avsnitt utan att ha läst förslagen, finns det en mapp som luktar diversehylla eller kvarleva, och förekommer namn på verkliga personer?',
  },
  {
    id: 'bygget',
    text: 'Pröva om målbilden går att bygga och kontrollera. Rita importriktningen ur avsnitt 2 och 4 och leta cirklar (till exempel innehall som behöver spelets tider, planbok och spelbord, visning och innehall). Är varje gränsregel verkligen kontrollerbar med den maskin som anges? Håller TypeScript-kedjan (Node kör .ts i länkade paket men inte i kopierade; Vercels tjänster med en låsfil i roten; Next som kompilerar kod utanför appens mapp)? Räcker stommens första innehåll för att CI och Foreign branch guard ska bli gröna i stommens egen PR och i nästa PR? Pröva mot .github/workflows, vercel.json och package.json-filerna i dagens repo och mot casino.',
  },
  {
    id: 'underlagen',
    text: 'Pröva målbilden mot underlagen, ett i taget. datamodell.md: har varje tabell en ägande mapp i trädet, och är ledarens tillägg (bakade rörelser, två lätta varianter, stol, kravs, fasta tider, två bolagskolumner) möjliga utan att bryta invarianterna i avsnitt 3 där? studio-kontrakt.md och games-delta.md: har varje format en plats, stämmer vägen från input till spelbar dealer med vad som finns i games i dag, och är det sagt var Python måste köras? skyddsnat.md: finns varje acceptanskrav kvar, och finns riggen och fixturen före första flytten? frysning.md och tomning.md: stämmer driftavsnittet med läget efter tömningen, och har något ur frysning.md som fortfarande gäller fallit bort? Domarna: är varje punkt under "ta med" och varje "fel i sak" antingen införd eller uttryckligen avvisad?',
  },
]

const FYND = {
  type: 'object',
  properties: {
    lins: { type: 'string' },
    fil: { type: 'string' },
    fynd: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          allvar: { type: 'string', enum: ['fel', 'lucka', 'oklart'] },
          avsnitt: { type: 'string' },
          pastaende: { type: 'string', description: 'vad målbilden säger eller saknar' },
          bevis: { type: 'string', description: 'sökväg och rad, eller stället i underlaget' },
          forslag: { type: 'string', description: 'vad som ska stå i stället' },
        },
        required: ['allvar', 'avsnitt', 'pastaende', 'bevis', 'forslag'],
      },
    },
    holl: { type: 'number', description: 'antal prövade påståenden som höll' },
  },
  required: ['lins', 'fil', 'fynd', 'holl'],
}

function kritiker(l) {
  return [
    GRUND,
    '',
    'DITT UPPDRAG: du är en av fyra kritiker av utkastet till målbild, ' + NY + '/MALBILD.md. Du har inte skrivit det. Hitta det som är fel, saknas eller inte går att förstå. Beröm behövs inte.',
    'Din lins: ' + l.text,
    '',
    'Ledarens avgöranden, som utkastet ska följa:',
    AVGORANDEN,
    '',
    'Var hård men saklig: varje fynd ska ha belägg som går att slå upp. Ett fynd utan belägg räknas inte. Skilj på fel (målbilden säger något som inte stämmer), lucka (något som måste stå där saknas) och oklart (går inte att förstå eller följa).',
    'Leverans: skriv ' + MAL + '/kritik-' + l.id + '.md, högst 140 rader, med fynden i fallande allvar. Svara sedan med fynden.',
  ].join('\n')
}

log('Målbilden skrivs. Samtidigt läses ändringarna i games.')
const [utkast, delta] = await parallel([
  () => agent(skribent, { label: 'skribent:utkast', phase: 'Utkast', schema: KVITTO, model: 'opus', effort: 'xhigh' }),
  () => agent(gamesDelta, { label: 'läsare:games-delta', phase: 'Utkast', schema: KVITTO, model: 'opus', effort: 'high' }),
])
if (!utkast) throw new Error('Skribenten levererade inget utkast.')
log('Utkastet är ' + utkast.rader + ' rader. Fyra kritiker prövar det.')

const kritik = (
  await parallel(LINSER.map((l) => () => agent(kritiker(l), { label: 'kritiker:' + l.id, phase: 'Kritik', schema: FYND, model: 'opus', effort: 'high' })))
).filter(Boolean)
const antal = kritik.reduce((s, k) => s + k.fynd.length, 0)
log(kritik.length + ' av 4 kritiker klara med ' + antal + ' fynd.')

const SLUT = {
  type: 'object',
  properties: {
    fil: { type: 'string' },
    rader: { type: 'number' },
    inforda: { type: 'number' },
    avvisade: { type: 'array', items: { type: 'object', properties: { fynd: { type: 'string' }, skal: { type: 'string' } }, required: ['fynd', 'skal'] } },
    kvar_for_ledaren: { type: 'array', items: { type: 'string' }, description: 'det bara ledaren eller Jakob kan avgöra' },
  },
  required: ['fil', 'rader', 'inforda', 'avvisade', 'kvar_for_ledaren'],
}

const slut = await agent(
  [
    GRUND,
    '',
    'DITT UPPDRAG: skriv slutversionen av målbilden. Utkastet ligger i ' + NY + '/MALBILD.md. Fyra kritiker har prövat det; deras fynd ligger i ' + MAL + '/kritik-koden.md, kritik-besluten.md, kritik-bygget.md och kritik-underlagen.md. Ändringarna i games står i ' + MAL + '/games-delta.md' + (delta ? '' : ' (kan saknas; läs då git diff i games själv)') + '.',
    'Gå igenom varje fynd. Slå upp belägget. Håller fyndet för du in ändringen i målbilden. Håller det inte avvisar du det med ett skäl i kvittot. Ett fynd som kräver ett beslut av ledaren eller Jakob för du inte in; skriv det under kvar_for_ledaren. För också in det i games-delta.md som ändrar studions format eller vägen från input till dealer.',
    'Ändra i filen, skriv inte om den från början. Behåll avsnitten och ordningen. Högst 500 rader. Lämna platsen för de slutliga antalen från slutdomarna orörd.',
    '',
    'Ledarens avgöranden gäller fortfarande:',
    AVGORANDEN,
    '',
    'Svara med kvittot.',
  ].join('\n'),
  { label: 'skribent:slutversion', phase: 'Slutversion', schema: SLUT, model: 'opus', effort: 'xhigh' },
)
log('Slutversion: ' + (slut ? slut.rader + ' rader, ' + slut.inforda + ' fynd införda, ' + slut.avvisade.length + ' avvisade, ' + slut.kvar_for_ledaren.length + ' kvar för ledaren.' : 'uteblev; utkastet och kritiken ligger kvar.'))
