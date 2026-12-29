export const meta = {
  name: 'scoutgaming-nystart',
  description: 'Nystart av scoutgaming, etappvis. Etapp 2: tre förslag till målbild, fem underlag och tre domare.',
  phases: [
    { title: 'Förslag', detail: 'tre arkitekter ritar var sitt mappträd ur olika utgångspunkter', model: 'opus' },
    { title: 'Underlag', detail: 'datamodell, TypeScript och CI, studions format, skyddsnät och frysning', model: 'opus' },
    { title: 'Domare', detail: 'tre domare poängsätter förslagen och pekar ut vad som ska med', model: 'opus' },
  ],
}

// Körfilen för nystarten. Protokollet i PROTOKOLL.md säger vilken etapp som gäller.
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/etapp-2a-underlag.mjs', args: { etapp, scout, casino, games, nystart, sha, ut } }).
// scout, casino och games är absoluta sökvägar till huvudcheckouterna på den dator som kör.
// nystart är mappen nystart/ i den arbetskopia som etappen committas från; där ligger protokollet och inventeringen.
// sha är den commit i scoutgaming som inventeringen gäller. ut är mappen där etappens resultat skrivs.
//
// Filen är vanlig JavaScript eftersom Workflow-verktyget kräver det. Den raderas med mappen i etapp 8.
// Varje steg har sin egen körfil i den här mappen.

const a = args || {}
for (const k of ['etapp', 'scout', 'casino', 'games', 'nystart', 'sha']) {
  if (!a[k]) throw new Error('args.' + k + ' saknas')
}
if (a.etapp !== 2) {
  throw new Error('Körfilen har etapp 2 inlagd. Protokollet säger vilken etapp som gäller.')
}

const UT = a.ut || a.nystart + '/malbild'
const INV = a.nystart + '/inventering'

// ---------------------------------------------------------------------------
// Gemensam text till alla agenter
// ---------------------------------------------------------------------------

const HUVUD = [
  'Du arbetar i etapp 2 av en ombyggnad som Jakob beställde 29 december 2026: repot scoutgaming byggs om från en ren stomme i samma repo. Ledaren sammanställer svaren till en målbild som Jakob säger ja eller nej till.',
  'Uppdraget är att läsa och skriva ett förslag. Ändra, flytta eller radera ingenting utanför din egen leveransfil. Skapa ingen gren och ingen worktree. Kör inga installationer, byggen eller testsviter. Committa inget. Starta ingenting som kostar pengar.',
  'Läs aldrig .env-filer och skriv aldrig ut nycklar eller andra hemligheter. Namn på miljövariabler går bra.',
  'Dagens AGENTS.md, START-HERE.md och docs/ beskriver det gamla och skrivs om från grunden. Följ dem inte som regler för ditt förslag; Jakobs beslut nedan går före.',
  '',
  'Var saker ligger:',
  '- Scoutgaming (det som byggs om), läs på commit ' + a.sha + ': ' + a.scout,
  '- Casino (källa till utseende, grå studio, bord, bakgrunder): ' + a.casino,
  '- Games (källa till dealerkedjan: input, GLB-docka, rigg, rörelser): ' + a.games,
  '- Protokollet med Jakobs beslut: ' + a.nystart + '/PROTOKOLL.md  (läs avsnittet Beslut först)',
  '- Inventeringen: ' + INV + '/  Viktigast: luckor.json (insikter, motsägelser, 29 beslut med förslag, 88 skyddade beteenden, molnlås), domar.json (dom per fil: IN, RADERA, OSAKER), och de tre kravrapporterna krav-games-dealerkedja.md, krav-casino-gra-studio.md och krav-scout-roller-publicering-ekonomi.md. Områdesfilerna (<område>.json) och kartorna (games.json, casino-utseende.json, casino-ovrigt.json, innehall.json) läser du när du behöver detaljer.',
  '',
  'Fasta förutsättningar. De tio första är Jakobs egna beslut; resten är ledarens val som Jakob får säga nej till. Rita efter dem och säg till under Invändningar om du menar att något av dem är fel.',
  ' 1. Produkten: vid inloggning väljer man chef eller utvecklare. Chefen ser ekonomi och översikter över spelbolagen. Utvecklaren styr studion. Ett spelbolag har en enklare variant: logga in och publicera ett spel för sina spelare. Spelaren går entré, lobby, bord.',
  ' 2. Studion bygger en dealer i fem steg: input på tre sätt (skanning, film, bilder), en GLB-docka som riggas, rörelser i tre eller fyra nivåer där extra klipp kan läggas in längs vägen, dockan som förval i den grå studion där bord och bakgrund väljs, och till sist sparad konfiguration (dealer, bord, bakgrund) som läggs ut som spel.',
  ' 3. Ett spel per mapp med samma inre form: spel/blackjack, spel/roulette och så vidare. Spelkärnan och spelets övriga logik ligger på samma ställe i varje spel.',
  ' 4. Samma tanke för studions innehåll: dockor (GLB), rigg, bord och rörelsescheman har var sin fasta plats och sitt fasta format, så att nästa dealer, bord eller rörelse läggs in på samma sätt som den förra.',
  ' 5. Blackjack först. Roulette är inte med i första stommen men har sin plats i strukturen. Solobordet raderas; delat bord är enda flödet.',
  ' 6. Dagens dealerkedja raderas helt: filmade klipp, Runway, jobbworkern, klippkartan, filmbankerna, lagerpaketen för film.',
  ' 7. Tal, läppsynk och AI-dealerchatt är inte med i stommen (OpenClaw, Director, talbank raderas). Tal kan komma tillbaka senare som egen modul. Det delade bordets realtidskanal, som i dag ligger i apps/speech, behålls.',
  ' 8. TypeScript är standard. JavaScript blir kvar bara där det inte går att undvika. UX från scoutgaming behålls; utseendet hämtas från casino.',
  ' 9. Standard är att radera. En fil kommer in bara om den har en levande läsare och en plats i målprodukten. Ingen mapp med gammal kod ligger kvar. Alla regler och AGENTS.md skrivs om från grunden.',
  '10. Nästan alla prov och hela CI görs om. Kvar blir ett skyddsnät: prov för spelregler, pengar, behörighet, bolagsisolering, samtidighet och sparning, flyttade med koden de provar och skrivna i TypeScript. CI blir liten. Checkarna CI och Foreign branch guard är obligatoriska på main och måste finnas kvar med samma namn.',
  '11. Dealern visas i 3D direkt i spelarens webbläsare, inte som film. Det kräver en lätt spelvariant av dockan (dagens är 54 till 81 MB).',
  '12. Den grå studion är casinos dockstudio i 3D (three.js). En bordsform; valen gäller filt, yta, sko och låda. Start med casinos grå studiobord, dealerstolen och de åtta rum webben redan använder.',
  '13. Ett publicerat spel sparas som egna versioner i databasen (scenversion, spel, spelversion) i stället för dagens frysta paket per bolag. Hela paketkedjan raderas. En pågående runda byter aldrig regler.',
  '14. Spelbolaget väljer en färdig scen ur en lista det tilldelats och anger namn, språk och gräns. Det publicerar utan att Scout godkänner varje spel. Chefen kan öppna, pausa och ta bort ett bolags spel, inte ändra dem.',
  '15. Studion ligger i scoutgaming, som egen app och egna paket, inte i ett eget repo. Riggkedjan (cirka 14 000 rader Python med MediaPipe, numpy, scipy och Blender) får vara kvar i Python, men bara i en avgränsad worker.',
  '16. Ny, tom databas med ett rent grundschema. Konton, saldon och historik flyttas inte; alla belopp är demokrediter. Varje spelare tillhör exakt ett bolag, med Scout som eget bolag för spelare i den gemensamma lobbyn.',
  '17. Chef och utvecklare är ett konto med två vyer, ingen spärr mellan dem i första versionen, men schemat ska ha plats för fler roller. Ekonomi visas per bolag och valuta, aldrig hopräknat över valutor.',
  '18. Inte med i första stommen: bolagens API-nycklar, startlänkar och demolänkar, bordsmusik, valutabyte, bolagets eget tema, spelarens val av bakgrund, betald AI-generering av bakgrunder, previewmiljön.',
  '19. Skanning betyder huvudet med webbkamera, med genererad kropp som i games i dag. Bara Scouts utvecklare skannar, med sparat samtycke och full radering per person. Nya rörelser och extra klipp kommer från casinos rörelseeditor; dagens Extramaterial blir nivå 4.',
  '20. Entré, lobby och spelbord ligger i samma webbapp. Fyra filer skrivs på nytt i stället för att flyttas: services/game/server.mjs, apps/admin/lib/studio-native-runtime.mjs, packages/studio-registry/server/repository.mjs och packages/operators/server/operator-store.mjs. packages/presentation ersätts av smala kontrakt.',
  '',
  'Så skriver du: svenska, enkla ord, hela meningar. Ledaren och Jakob läser utan att ha sett din läsning. Skriv slutsatsen först i varje avsnitt. Belägg påståenden om dagens kod med sökväg och rad. Märk egna bedömningar med ordet Bedömning och tal du inte kan mäta med ordet skattning. Hitta inte på filer, kommandon eller versionsnummer: det du inte har sett skriver du som okänt.',
].join('\n')

const KVITTO = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string', description: 'absolut sökväg till filen du skrev' },
    rader: { type: 'number' },
    viktigast: { type: 'array', items: { type: 'string' }, description: 'tre till sex meningar som ledaren måste se' },
    invandningar: { type: 'array', items: { type: 'string' }, description: 'fasta förutsättningar du menar är fel, med skäl; tom lista om inga' },
    hinder: { type: 'array', items: { type: 'string' }, description: 'det du inte kunde läsa eller avgöra' },
  },
  required: ['id', 'fil', 'rader', 'viktigast', 'invandningar', 'hinder'],
}

// ---------------------------------------------------------------------------
// Tre förslag till mappträd, ur tre utgångspunkter
// ---------------------------------------------------------------------------

const ARKITEKTER = [
  {
    id: 'produkten',
    utgang: 'Utgå från produkten och orden Jakob använder. Någon som aldrig sett repot ska hitta rätt mapp på första försöket: ett spel, en roll, ett steg i studion, ett slags innehåll. Mappnamnen ska vara de ord Jakob säger. Väg tydlighet tyngst.',
  },
  {
    id: 'driften',
    utgang: 'Utgå från det som faktiskt körs och byggs: webbappen på Vercel, spelservern på Render, Python-workern för rigg, databasen, objektlagret. Varje körbar enhet ska kunna byggas, provas och rullas ut för sig, och det ska synas i trädet vad som hamnar i vilken container eller funktion. Väg enkel drift och få rörliga delar tyngst.',
  },
  {
    id: 'granserna',
    utgang: 'Utgå från gränser som går att kontrollera med maskin: vem får importera vem, var pengar och behörighet får röras, vad som är ren logik utan I/O och vad som är adapter. En AI-agent som får en uppgift ska kunna hålla sig i en mapp utan att läsa resten, och ett regelbrott ska fälla en check. Väg små regler och kontrollerbara gränser tyngst.',
  },
]

function uppdragArkitekt(k) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: rita ett komplett förslag till nytt mappträd för scoutgaming. Du är en av tre arkitekter som ritar var sitt förslag utan att se varandras. Tre domare jämför dem sedan.',
    'Din utgångspunkt: ' + k.utgang,
    '',
    'Läs först protokollets beslut, luckor.json (insikter, motsägelser, skyddat) och de tre kravrapporterna. Läs sedan i koden det du behöver för att förslaget ska hålla: spelkärnan (services/game/games/blackjack), det delade bordet, plånboken, inloggningen, och i casino och games de delar som ska in. Förslaget ska gå att bygga, inte bara se rent ut.',
    '',
    'Leverans: skriv ' + UT + '/forslag-' + k.id + '.md, högst 320 rader, med exakt dessa avsnitt:',
    '1. Trädet. Hela trädet ned till tre nivåer i ett kodblock, med en kort kommentar per mapp om vad den äger. Visa spel/blackjack och studions innehåll (dockor, rigg, bord, bakgrunder, rörelser, rörelseschema, konfiguration) ned till fyra nivåer.',
    '2. Gränser. Fem till tio regler för vem som får importera vem och var pengar, behörighet och databas får röras. Säg för varje regel hur en maskin kontrollerar den.',
    '3. Var produkten bor. En tabell: rollvalet, chefens översikt, utvecklarens studio steg för steg (fem steg), spelbolagets yta, entré och lobby, spelbordets klient, spelservern, plånbok och avräkning, bolag och behörighet, publicering av spel, realtidskanalen, Python-workern.',
    '4. Lägga till något nytt. Steg för steg, med de filer som skapas: ett nytt spel (roulette), en ny dealer, ett nytt bord, en ny bakgrund, en ny rörelse i ett rörelseschema.',
    '5. Bygge och drift. Vilka körbara enheter som finns, vad som bygger var (Vercel, Render), pakethanteraren och hur TypeScript körs i varje enhet. Skriv okänt där du inte vet.',
    '6. Från dagens kod. För de delar som är IN och rena enligt luckor.json (spelkärnan, bordets lagring, plånboken, spelarinloggningen, behörighetspolicyn, bolag och medlemskap): dagens sökväg och ny plats. Och i vilken ordning etapp 4 till 6 bör flytta in saker.',
    '7. Svagheter. De tre största svagheterna i ditt eget förslag och vad de kostar.',
    '8. Invändningar. Fasta förutsättningar du menar är fel, med skäl. Skriv Inga om du inte har några.',
    '',
    'Svara sedan med kvittot. id ska vara "forslag-' + k.id + '".',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Fem underlag som målbilden behöver oavsett träd
// ---------------------------------------------------------------------------

const UNDERLAG = [
  {
    id: 'datamodell',
    effort: 'xhigh',
    text: [
      'DITT UPPDRAG: föreslå det rena grundschemat för den nya, tomma databasen (PostgreSQL hos Neon).',
      'Läs dagens SQL under ops/neon-game och ops/neon-studio, plånboken och bordets lagring (services/game/games/blackjack/table/postgres-wallet.mjs och postgres-store.mjs med grannar), inloggning och sessioner (packages/studio-access, services/game/storage/async-player-auth.mjs), bolag och medlemskap (packages/operators), och kravrapporten om roller, publicering och ekonomi.',
      'Det som måste överleva oförändrat i sak: atomisk transaktion runt insats och utfall, låsordningen, den unika nyckeln som hindrar dubbel in- och utbetalning, sessioner som dör vid byte av roll eller lösenord (epok), bolagslås med kontroll av förväntad version, journal i samma transaktion, och att en pågående runda aldrig byter regler.',
      'Leverans: skriv ' + UT + '/datamodell.md, högst 300 rader:',
      '1. Tabellerna, grupperade efter ägare (konton och sessioner, bolag och medlemskap, spelare och plånbok, bord och rundor, spel och publicering, avräkning för chefens ekonomi, studions innehåll: person, docka, rigg, rörelse, rörelseschema, bord, bakgrund, scenversion, jobb och köp). För varje tabell: kolumner med typ, nycklar, index och en rad om vad den är till för.',
      '2. Vilka av dagens tabeller och migreringar som går in i sak, vilka som slås ihop och vilka som försvinner. Belägg med fil.',
      '3. Invarianterna ovan: var i schemat och i vilken kod var och en säkras, och vilket av dagens prov som bevisar den (sökväg).',
      '4. Rättigheter i databasen: vilka roller som behövs (motor, webb, worker, läsning) och vad var och en får göra.',
      '5. Hur schemat versioneras framåt från en ren baslinje, utan dagens två ledgrar.',
      '6. Öppna frågor och det du inte kunde avgöra.',
    ],
  },
  {
    id: 'ts-kedja-ci',
    effort: 'high',
    text: [
      'DITT UPPDRAG: föreslå TypeScript-kedjan och en liten CI för den nya stommen.',
      'Läs hur scoutgaming bygger och provar i dag (.github/workflows, .githooks, tools/precommit-checks.mjs, package.json-filerna, vercel.json, ops/cloud/Dockerfile.game), hur casino och games gör (package.json, tsconfig, tester, Node-version, hur .ts körs utan byggsteg), och inventeringens områden verktyg-leverans.json och drift-rot.json.',
      'Läs versionerna ur lockfiler och package.json. Gissa inga versionsnummer och inga flaggor: det du inte har sett i en fil eller i verktygets egen hjälp skriver du som okänt att kontrollera. Du får slå upp aktuell dokumentation om du har ett verktyg för det.',
      'Leverans: skriv ' + UT + '/ts-kedja-ci.md, högst 260 rader:',
      '1. Rekommendation i fem rader: pakethanterare och arbetsytor, Node-version, hur TypeScript körs i webbappen, i spelservern och i prov, typkontroll, lint med importgränser, provverktyg.',
      '2. Skälen, med vad casino och games redan gör och vad som talar emot.',
      '3. Var JavaScript måste bli kvar (till exempel konfigurationsfiler och Workflow-skript) och varför. Python-workern: hur den provas och byggs.',
      '4. CI: vilka jobb, vad de kör, hur lång tid de får ta (skattning), och vad som körs lokalt före commit. Checkarna CI och Foreign branch guard måste finnas kvar med samma namn; säg exakt var de namnen sätts i dag (fil och rad) och hur stommen behåller dem. Lista dagens schemalagda flöden som måste bort.',
      '5. Vad av dagens hookar och leveransverktyg (merge-pr, grenvakt, säkerhetsstatus, dokumentkontroll) som är värt att behålla i sak, och vad som försvinner. Jakob är ensam leverantör till main.',
      '6. Stommens allra första innehåll: listan med filer som måste finnas för att en tom stomme ska vara grön i CI.',
    ],
  },
  {
    id: 'studio-kontrakt',
    effort: 'high',
    text: [
      'DITT UPPDRAG: föreslå formaten för studions innehåll och vägen från games docka till en lätt 3D-dealer i spelarens webbläsare.',
      'Läs det som inventeringen inte hann: i games produktion/dealerglb.ts, rorelser/ (spårformat, rigg, figure-model), spel/blackjack/ (levels, ankare, rorelseschema.json), gemensamt/ (leder, mimik, person); i casino dockan/editor, dockan/kropp, standarden/, studion/entre/ med verktyg/ (bord.mjs, dealer.mjs, rorelser.mjs, dela.mjs), dockan/rorelseeditor och dockan/tagningar. Casinos omräkning av rörelser pekar på repot jakobo-nystart (pipeline/roller/dealer/las-modell.mjs); leta efter det i <dev>/jakobo-nystart och läs bara den filen och dess närmaste importer.',
      'Leverans: skriv ' + UT + '/studio-kontrakt.md, högst 300 rader:',
      '1. Formaten, ett avsnitt var: person och samtycke, docka (GLB, tung källa och lätt spelvariant), rigg (ledlista, krav), rörelse (ett spår), rörelseschema (vad ett spel kräver av en dealer; blackjack som exempel med nivå 1 till 4), bord (form, mått, filt, yta, sko, låda), bakgrund, scenversion (dealer, bord, bakgrund, ljus, kamera). För varje: fält, id och version, var filen ligger (objektlager eller repo) och vad som står i databasen.',
      '2. Vägen från input till spelbar dealer, steg för steg, med vilken kod som finns i dag (sökväg), vad som är oprovat och vad som måste skrivas. Särskilt: hur dockan blir lätt nog för en telefon (dagens siffror, casinos väg med 5,2 MB modell och 3,4 MB rörelser), och om rörelserna spelas som lägen i bordets koordinater eller bakas till ledvridningar.',
      '3. Skillnaderna mellan games och casinos kopior av rigg, figure-model och bordsmått: vilka filer som finns i två kopior, vad som skiljer, och vilken som ska bli den enda.',
      '4. Extra klipp längs vägen: vad casinos rörelseeditor kan i dag, vad som krävs för att lägga in ett klipp utan kodändring, och hur ankarkontrollen bevaras.',
      '5. Vad som måste ligga i Python-workern, vad som kan vara TypeScript och vad som körs i webbläsaren.',
      '6. Risker och det som är obevisat, i fallande ordning.',
    ],
  },
  {
    id: 'skyddsnat',
    effort: 'high',
    text: [
      'DITT UPPDRAG: beskriv skyddsnätet, alltså de prov och beteenden som måste överleva när nästan alla prov och hela CI görs om.',
      'Utgå från listan skyddat i luckor.json (88 beteenden) och från domar.json: provfilerna med dom IN i områdena prov-ovrigt, prov-media och admin-prov, och granskarnas fynd i granskning-2.json och granskning-3.json. Öppna proven och koden de provar.',
      'Leverans: skriv ' + UT + '/skyddsnat.md, högst 300 rader:',
      '1. Acceptanskrav per del av målprodukten (spelregler och sko, plånbok och avräkning, delat bord och samtidighet, inloggning och sessioner, bolag och behörighet, bolagsisolering, publicering av spel, slump och bevis). För varje krav: en mening om beteendet, dagens kod (sökväg), dagens prov som bevisar det (sökväg) och om provet kan flyttas, måste bindas om eller måste skrivas nytt.',
      '2. Prov som i dag går genom kod som ska raderas (solobordet, paketkedjan, namngivna dealrar i fixturer, engångsskript som bygger schemat) och vad som krävs för att binda om dem. Belägg med fil och rad.',
      '3. Provens grund: vad en neutral fixtur för bolag, spel och scen måste innehålla och hur databasproven får ett rent schema utan dagens engångsskript.',
      '4. Vilka riggar i CI som i dag kör de starkaste proven (till exempel tools/run-engine-qa.mjs och run-shared-table-qa.mjs), vad de gör som node --test inte gör, och vad som ersätter dem.',
      '5. Antal: hur många av dagens provfiler som bärs över i sak, hur många som försvinner, per område.',
      '6. Skyddade beteenden som saknar prov i dag.',
    ],
  },
  {
    id: 'frysning',
    effort: 'high',
    text: [
      'DITT UPPDRAG: skriv den exakta planen för hur produktionen fryses på dagens bygge innan stommen läggs på main (etapp 3) och hur driften ställs om efteråt (etapp 7).',
      'Läs vercel.json, render.yaml-filerna (services/studio-worker, services/openclaw/lab), ops/cloud (Dockerfile.game, RENDER-V3.md), tools/environments.json, tools/render-services.json, .github/workflows, listan molnlas i luckor.json och området drift-rot.json. Läs bara filer i repot; logga inte in i någon tjänst och anropa inget moln.',
      'Leverans: skriv ' + UT + '/frysning.md, högst 240 rader:',
      '1. Varje tjänst som i dag bygger eller rullar ut av sig själv när main ändras: namn, var det står (fil och rad), vad som händer om stommen mergas utan åtgärd, och exakt vad som ska ändras och var (fil i repot eller inställning i tjänstens panel). Säg vilka åtgärder som kräver Jakobs eget ja.',
      '2. Ordningen: stegen före stommens merge, i samma PR och efter, med en kontroll efter varje steg som visar att det tog.',
      '3. Vad som fortsätter kosta pengar medan produktionen är fryst (tjänster, diskar, GPU-platser, databaser) och vad som kan stängas direkt när Jakob säger ja. Belopp bara om de står i repot; annars okänt.',
      '4. Hur man backar: vad som krävs för att få tillbaka dagens bygge på main om stommen måste dras tillbaka.',
      '5. Etapp 7: vad som måste ställas in på nytt för de nya sökvägarna (rotmappar, Dockerfile-sökvägar, miljövariabler vid namn, domäner, roller i databasen).',
      '6. Det som inte går att avgöra ur repot och måste läsas i tjänsternas paneler.',
    ],
  },
]

function uppdragUnderlag(u) {
  return [HUVUD, '', ...u.text, '', 'Svara sedan med kvittot. id ska vara "' + u.id + '".'].join('\n')
}

// ---------------------------------------------------------------------------
// Tre domare
// ---------------------------------------------------------------------------

const DOMARE = [
  {
    id: 'jakob',
    lins: 'Döm som Jakob skulle: är det supertydligt var saker ligger, följer förslaget hans ord (ett spel per mapp, fast plats och fast format för dockor, rigg, bord och rörelsescheman, rollvalet chef eller utvecklare), och finns det någon mapp som luktar kvarleva eller diversehylla?',
  },
  {
    id: 'flytten',
    lins: 'Döm flyttbarheten: går spelkärnan, bordets lagring, plånboken, inloggningen och bolagen att flytta in utan att dra med sig det som ska raderas, hamnar de fyra knutfilerna rätt, och fungerar ordningen för etapp 4 till 6? Öppna koden och pröva minst fem av förslagens påståenden om dagens filer.',
  },
  {
    id: 'agenterna',
    lins: 'Döm arbetsbarheten för många AI-agenter samtidigt: går gränserna att kontrollera med maskin, kan en agent arbeta i en mapp utan att läsa resten, är reglerna få och entydiga, och krockar två agenter som arbetar i olika mappar? Pröva också bygge och drift: finns det något i förslaget som inte går att bygga så som det står?',
  },
]

const KVITTO_DOMARE = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string' },
    poang: {
      type: 'array',
      description: 'en post per förslag',
      items: {
        type: 'object',
        properties: {
          forslag: { type: 'string', enum: ['produkten', 'driften', 'granserna'] },
          tydlighet: { type: 'number', description: '1 till 5' },
          foljer_besluten: { type: 'number', description: '1 till 5' },
          flyttbarhet: { type: 'number', description: '1 till 5' },
          kontrollerbara_granser: { type: 'number', description: '1 till 5' },
          drift: { type: 'number', description: '1 till 5' },
          studion: { type: 'number', description: '1 till 5' },
          storsta_fel: { type: 'string' },
          basta_ide: { type: 'string' },
        },
        required: ['forslag', 'tydlighet', 'foljer_besluten', 'flyttbarhet', 'kontrollerbara_granser', 'drift', 'studion', 'storsta_fel', 'basta_ide'],
      },
    },
    vinnare: { type: 'string', enum: ['produkten', 'driften', 'granserna'] },
    ta_med: { type: 'array', items: { type: 'string' }, description: 'det ledaren ska ta med ur de andra förslagen och ur underlagen' },
    fel_i_sak: { type: 'array', items: { type: 'string' }, description: 'påståenden om dagens kod som du prövade och som inte höll, med fil och rad' },
    hinder: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'fil', 'poang', 'vinnare', 'ta_med', 'fel_i_sak', 'hinder'],
}

function uppdragDomare(d, klara) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: du är en av tre domare. Tre arkitekter har ritat var sitt förslag till mappträd, och fem underlag beskriver datamodell, TypeScript och CI, studions format, skyddsnät och frysning. Läs alla, pröva dem mot koden och döm.',
    'Din lins: ' + d.lins,
    '',
    'Filer att läsa, alla i ' + UT + '/:',
    ...klara.map((k) => '- ' + k),
    'Saknas ett förslag i listan har arkitekten inte levererat; döm då de som finns och säg det under hinder.',
    '',
    'Var hård. Ett förslag som ser rent ut men inte går att bygga eller som bryter mot ett av Jakobs beslut ska få låga poäng. Poäng 3 betyder godkänt utan mer; 5 ger du bara det du inte kan förbättra.',
    '',
    'Leverans: skriv ' + UT + '/dom-' + d.id + '.md, högst 160 rader: poängtabell med ett skäl per siffra, det största felet i varje förslag med belägg, vad som ska tas med ur vart och ett, motsägelser mellan förslagen och underlagen (till exempel ett träd som inte har plats för en tabellägare eller ett format), och ditt förslag till sammanvägt träd på högst 40 rader.',
    'Svara sedan med kvittot. id ska vara "dom-' + d.id + '".',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Körning
// ---------------------------------------------------------------------------

log('Etapp 2: ' + ARKITEKTER.length + ' förslag och ' + UNDERLAG.length + ' underlag skrivs till ' + UT)

const forsta = await parallel([
  ...ARKITEKTER.map((k) => () => agent(uppdragArkitekt(k), { label: 'förslag:' + k.id, phase: 'Förslag', schema: KVITTO, model: 'opus', effort: 'xhigh' })),
  ...UNDERLAG.map((u) => () => agent(uppdragUnderlag(u), { label: 'underlag:' + u.id, phase: 'Underlag', schema: KVITTO, model: 'opus', effort: u.effort })),
])

const namn = [...ARKITEKTER.map((k) => 'forslag-' + k.id), ...UNDERLAG.map((u) => u.id)]
const klara = []
const uteblev = []
forsta.forEach((r, i) => {
  if (r && r.fil) klara.push(namn[i] + '.md')
  else uteblev.push(namn[i])
})
if (uteblev.length) log('Uteblev och måste köras om: ' + uteblev.join(', '))
log('Klara: ' + klara.length + ' av ' + namn.length + '. Domarna läser dem nu.')

const domar = await parallel(
  DOMARE.map((d) => () => agent(uppdragDomare(d, klara), { label: 'domare:' + d.id, phase: 'Domare', schema: KVITTO_DOMARE, model: 'opus', effort: 'high' })),
)

const roster = {}
for (const d of domar.filter(Boolean)) roster[d.vinnare] = (roster[d.vinnare] || 0) + 1
log('Domarnas röster: ' + JSON.stringify(roster) + '. Ledaren skriver nu MALBILD.md ur förslagen, underlagen och domarna i ' + UT)
