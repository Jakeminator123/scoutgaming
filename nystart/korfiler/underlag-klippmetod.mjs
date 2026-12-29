export const meta = {
  name: 'scoutgaming-nystart-klippmetod',
  description: 'Nystart, underlag före etapp 6: läs förlagan till ett bra klipp, nivåerna och riggen i games och filmkedjan i casino, och skriv metoden för hur en dealers klipp tillverkas: ankare, ankarbilder, hela sekvenser, kapning, och vad som spelas in och vad som härleds.',
  phases: [
    { title: 'Läsning', detail: 'sju läsare: förlagan, nivåerna, ankarna, riggen, täckningen, korten och planerna', model: 'opus' },
    { title: 'Metod', detail: 'en skribent skriver metoden', model: 'opus' },
    { title: 'Kritik', detail: 'tre kritiker prövar metoden mot ägarens ord, mot enkelheten och mot källorna', model: 'opus' },
    { title: 'Slutversion', detail: 'skribenten för in kritiken', model: 'opus' },
  ],
}

// Underlag om klippens tillverkning, beställt av ägarens ord 29 december 2026, sen natt (nystart/PROTOKOLL.md, Beslut).
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/underlag-klippmetod.mjs',
//   args: { nystart, casino, games, gamesGammal, forlaga, studiokort, ut } }).
//   nystart     = mappen nystart/ i en arbetskopia på main, bara för läsning
//   casino      = fryst läskopia av casino (27cce132d), bara för läsning
//   games       = fryst läskopia av games senaste commit (4819a13), bara för läsning
//   gamesGammal = den äldre läskopian av games (ef1210e), för jämförelse
//   forlaga     = ägarens mapp med förlagan till ett bra klipp, utanför alla repon, bara för läsning
//   studiokort  = utmappen från underlag-studio-kort.mjs (studio-och-kort.md)
//   ut          = en tom mapp utanför alla repon, där läsningarna och metoden skrivs
// Ledaren flyttar sedan klippmetoden.md till nystart/malbild/ och för in ändringarna i målbilden och planerna.

const a = args || {}
for (const k of ['nystart', 'casino', 'games', 'gamesGammal', 'forlaga', 'studiokort', 'ut']) {
  if (!a[k]) throw new Error('args.' + k + ' saknas')
}

const KVITTO = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string' },
    slutsats: { type: 'string' },
    viktigast: { type: 'array', items: { type: 'string' } },
    osakert: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'fil', 'slutsats', 'viktigast', 'osakert'],
}

const KRITIK = {
  type: 'object',
  properties: {
    kritiker: { type: 'string' },
    fynd: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nr: { type: 'number' },
          allvar: { type: 'string', enum: ['fel', 'lucka', 'smasak'] },
          var: { type: 'string' },
          pastaende: { type: 'string' },
          bevis: { type: 'string' },
          forslag: { type: 'string' },
        },
        required: ['nr', 'allvar', 'var', 'pastaende', 'bevis', 'forslag'],
      },
    },
    haller: { type: 'array', items: { type: 'string' } },
  },
  required: ['kritiker', 'fynd', 'haller'],
}

const AGAREN = [
  'Ägarens ord, nära ordagrant (29 december 2026, sen natt). Han säger själv att det är rörligt och inte hugget i sten, och att han har en ganska bestämd idé om vad som med erfarenhet fungerar bäst:',
  '"Min idé är att det redan finns en grund i fyra steg i form av de här nivåerna. Framför allt nivå 1, nivå 2 och nivå 3 kommer att innehålla ungefär alla klipp som behövs för att sätta en standard och få allting att flyta på normalt. Det kommer säkert att dyka upp fler varianter av klipp som behövs längs vägen. Jag jobbar dessutom lite med det här."',
  '"Jag vill nästan hellre att vi tittar där, så att vi inte stirrar oss blinda på GLB-dockan, alltså grunddockan som kommer från repot casino. Den är visserligen bra, men gör att nya GLB:er som skapas blir lite konstigt anpassade."',
  '"Grundmetoden är att skapa en GLB-dealer utifrån grunddockan. Här kanske jag i stället vill använda rörelsefilerna, som numera kanske bättre motsvarar det som får dealern att röra sig."',
  '"Jag tror att vi spelar in 3D-klipp och märker upp exakt när de passerar olika typer av ankare eller ankarbilder, men jag är inte säker på att det går till så. Först, när vi har en grund-GLB-dealer, ska den placeras vid de olika ankarbilderna, kanske omkring 10 till 15 stycken."',
  '"Sedan tror jag att vi ska skicka in tre referensbilder för att skapa nya typer av realistiska ankarbilder. Då får man se verklighetstrogna bilder av den riktiga personen vid de olika ankarna. De ska sparas."',
  '"Därefter skickar man in hela sekvenser med GLB-dockan, utformade så att vi inte stannar mitt i olika uppsättningar eller sekvenser, till exempel giv eller annat."',
  '"I slutfasen kan vi framför allt utifrån P1, H1, C1 till P7, H1, C1 efterarbeta och skapa sekvenser eller klipp som liknar dem tillräckligt mycket. Då behöver vi bara flytta upp korten lite mot dealern, med någon form av logik. Detsamma gäller vid split. Om en person splittar måste vi spela in rörelsen som flyttar ett av korten till rätt plats."',
  '"Även här tror jag att det första utdelningsklippet kan användas för att skapa en helt ny uppsättning, som det också ska finnas logik för. Gräv djupt i detta utan att göra det onödigt komplicerat."',
  '"Var du ska kolla för att få den bästa logiken är i repot games. Men också i en separat mapp som är lite av en förgrund till denna logik, som helt enkelt skapade ett bra klipp för ett tag sedan, som gav upphov till metoden."',
  '',
  'Ledarens första läsning, som du får pröva och säga emot:',
  '- Förlagan (mappen med det bra klippet) gjordes med casinos filmkedja: tre bilder av personen, en GLB av personen med grunddockans rörelser, en 3D-film av en hel sekvens med märkta ankarpassager, en ankarbild per ankare (ställningen i 3D och bilderna av personen), en beställning till en videomodell med första bild, åtta mellanbilder, sista bild och 3D-filmen som referens, och till sist kapning vid ankarna till tio klipp. Den kostade drygt 700 krediter.',
  '- Nivåerna och det som nu får dealern att röra sig (riggen, figurmodellen, rörelsefilerna, handprofilerna) ligger i games, och har ändrats i fem commits samma dag. Planen för 5.1 flyttar redan figurmodellen ur games (leverans F5), men mot en äldre version.',
  '- Det ägaren beskriver i slutfasen är en regel för vad som spelas in och vad som härleds: given till första kortet på varje plats spelas in, övriga kort görs genom efterarbete där kortet hamnar lite högre upp, split kräver en egen inspelad rörelse, och ett bra utdelningsklipp kan bli förlaga för en hel ny uppsättning.',
].join('\n')

const HUVUD = [
  'Du skriver underlag till nystarten av scoutgaming. Scoutgaming byggs om från en ren stomme, och casino, games och förlagan är källor som bara läses.',
  '',
  'Läs bara, ändra ingenting i någon källa:',
  '- förlagan: ' + a.forlaga + ' (ägarens mapp med ett bra klipp och allt som gjorde det; en undermapp med åtta numrerade mappar, en PDF och tre filmer)',
  '- games: ' + a.games + ' (commit 4819a13, en fryst kopia av det som är spårat i Git; kör ingenting i den)',
  '- games, äldre: ' + a.gamesGammal + ' (commit ef1210e, för jämförelse; där finns också mappen material/, som är lokal och aldrig får kopieras)',
  '- casino: ' + a.casino + ' (commit 27cce132d, en fryst kopia)',
  '- nystart: ' + a.nystart + ' (målbilden MALBILD.md, protokollet PROTOKOLL.md, underlagen i malbild/ och planerna i etapp-4/ och etapp-5/)',
  '- underlaget om studion och korten: ' + a.studiokort + '/studio-och-kort.md (finns slut.json bredvid är det slutversionen, annars ett utkast)',
  'Skriv bara i mappen ' + a.ut + '.',
  '',
  AGAREN,
  '',
  'Regler:',
  '- Läs aldrig .env-filer. Inga nycklar, anslutningssträngar eller id:n för molnresurser i det du skriver.',
  '- Förlagan innehåller foton av en verklig person. Öppna inte mobilfotona och standardbilderna i mappen som börjar på 4 (läs bara prompttexterna där). Kopiera inga bilder, filmer eller GLB-filer någonstans. Vill du se ett ögonblick ur en film får du ta ut enstaka rutor med ffmpeg till ' + a.ut + '/rutor/ och titta på dem; de stannar där.',
  '- Det du skriver hamnar i ett publikt repo. Skriv aldrig namn på personer, inte heller när namnet står i ett filnamn, ett id eller en rörelses namn: skriv "person A" för den som förlagan föreställer och "källdealern" för den vars rörelse härmas, och "<källa>" där namnet står i en sträng (till exempel lyft-grund-till-bytet-<källa>). Skriv inga lokala sökvägar med enhetsbokstav; skriv "förlagan: <sökväg i mappen>", "casino: <sökväg i repot>" och "games: <sökväg i repot>". Om ursprunget till filmer och rörelser skriver du bara "ursprung och rättighet är inte klarlagda".',
  '- Varje påstående om koden eller förlagan har fil och rad, eller fil och fält. Det du inte har läst skriver du som "inte läst". Tal som är uppmätta ur ett kvitto märks "uppmätt", övriga "skattning".',
  '- Sökverktyget grep i Bash ger ibland fel antal på den här datorn. Använd Grep-verktyget.',
  '- Skriv på svenska, slutsatsen först, sedan punktlistor och tabeller. Korta meningar. Ingen utfyllnad. Enkla ord: läsaren är ägaren, som inte är programmerare.',
  '- Ägaren bad om djup utan onödig krånglighet. Hittar du två sätt att göra samma sak: säg vilket som är enklast och varför. Inför inga nya ord om ett gammalt finns.',
  '- Starta inga servrar och bygg ingenting. Kör inga kommandon som skriver i källorna. Rör aldrig molnet och beställ ingenting.',
].join('\n')

const LASARE = [
  { id: 'forlagan', titel: 'förlagan: hur det bra klippet gjordes, steg för steg', text: [
    'Läs hela förlagan: textfilen ovrigt.txt, PDF:en på åtta sidor, mapparna 1 till 8 (beställningen till videomodellen med prompten på engelska och svenska, ankarbildernas mappar med ställningen i 3D, den färdiga ankarbilden och prompten, kvittot för 3D-modellen, rörelsekatalogen, de nio rörelsefilerna och tabellen över händernas tider, de tio klippen, och kvittona: planen, registret, 3D-inspelningens inställningar, beställningar och krediter). Titta på ställningen i 3D bredvid den färdiga ankarbilden för två ankare, och ta ut några rutor ur filmen där 3D-filmen visas bredvid resultatet. Läs sedan koden i casino som gjorde detta: filmen/setfilm.ts, filmen/planering/tackning.ts, dockan/verktyg/titta.ts och det de anropar (inspelningen av dockan, märkningen av ankarpassager, jämförelsen av bilder, beställningen, kapningen och registret).',
    'Svara på: Kedjan i den ordning det gjordes: vad går in och vad kommer ut i varje steg (filer, antal, storlek, tid, krediter), och vad gjorde en människa för hand? Hur märks ankarpassagerna i 3D-filmen (fältet stopp och rutorna per klipp), hur räknas de om till den färdiga filmens rutor (30 mot 24 bilder per sekund, fälten stilla och dockrutor), och hur väl träffar filmen ankarna? Hur gjordes en ankarbild: vilka bilder gick in, vilken modell, vad säger prompten, hur prövades att bilden stämmer med 3D-ställningen (fältet provade)? Vad står i beställningen av filmen: första bild, mellanbilder, sista bild, referensfilm, prompt, längd, upplösning, och vilka gränser har videomodellen (längsta film, antal mellanbilder, pris per sekund)? Hur kapas filmen, och vilka sammansatta klipp görs av två steg? Vad är överlappet (vänsterhanden drar nästa kort medan högerhanden är på väg tillbaka) och vad sparar det? Vad blev fel eller fult, och vad säger kvittona om omtag och kostnad? Vad i kedjan gäller bara den här tagningen, och vad är allmänt?',
  ] },
  { id: 'nivaerna', titel: 'nivåerna i games: vad nivå 1, 2 och 3 innehåller', text: [
    'Läs games: spel/blackjack/level-1.ts, level-2.ts och level-3.ts, rorelser/level-3.ts, studio/level-1/, studio/level-2.ts, studio/server/level2-paket.ts och level3-paket.ts, app/granska/level-2/, tester/level-1.test.ts till level-3.test.ts, rorelser/README.md, bank.json och bank.ts, dokumentation/spel/blackjack/ (också rörelseplanen i PDF) och dokumentation/rorelser/. Sök efter en fjärde nivå. Jämför med den äldre kopian där de fem senaste commitsen har ändrat något.',
    'Svara på: Vad är en nivå, och vad innehåller nivå 1, 2, 3 (och 4 om den finns): vilka rörelser eller klipp, hur många, mellan vilka ankare, för vilka platser, händer och kort? Vilka händelser i spelet täcker varje nivå (vila, redo, giv till spelare, dealerns egna kort, hålkort, hit, stand, dubbla, split, försäkring, bust, blackjack, utbetalning, insamling, blandning)? Vad räcker för "en standard där allt flyter normalt", och vilka händelser saknar rörelse i nivå 1 till 3? Hur namnges en rörelse, och hur hänger namnet ihop med strängar som A2.3-P2H1C1-A2.3overlapp? Vad är uppmätt ur en källa och vad är härlett? Vad säger koden om varianter av samma rörelse? Lämna en tabell: nivå, rörelse, från-ankare, till-ankare, stadium, plats, hand och kort, längd, slag av källa. Namn på personer byts mot "<källa>".',
  ] },
  { id: 'ankarna', titel: 'ankarna, stadierna och strängarna', text: [
    'Läs i förlagan 6-rorelser-och-schema/rorelsekatalogen.json (nycklarna om, samling, begrepp, lagen, ankare, stadier, rorelser, bryggor, harmas_inte och aldre) och handernas-tider.csv. Läs i casino det som definierar ankare, stadier och bryggor i dockan/ och filmen/ (också filmen/spel/ och lagret/filmregister.ts) och nystart/malbild/scenytan.md och scenytan-las-kortlogik.md. Läs i games rorelser/ (bank.json, kallor.json, mellanpose.ts, vilopos.ts, kortbana.ts, overlapp-prov.json, gester.ts), studio/Ankarmoten.tsx, studio/moten.ts och studio/klipp.ts.',
    'Svara på: Den fullständiga listan över ankare: namn, vad kroppen och händerna gör där, vilka som är vilor, vilka som bär plats, hand och kort, och vilka som bara är varianter av samma ställning. Hur många behövs för en standard (ägaren tror 10 till 15)? Stadierna (till exempel VILA, REDO, GIV, TILLBAKA) och vilka övergångar som är tillåtna: skriv grafen som en tabell. Grammatiken för en sträng som A2.3-P2H1C1-A2.3overlapp: varje del, vad tecknen @ och : betyder (A3P3C1@bytet-p3-<källa>, A2M:<källa>), och fem exempel. Vad är en brygga, och vad betyder "härmas inte"? Skiljer sig ankarna mellan casino och games (namn, antal, ställning), och vilken lista bör gälla i scoutgaming? Vad måste ett ankare bära för att en ny dealer ska kunna ställas i det och fotograferas: ställning i 3D, kamera, bordets mått, kortens läge? Stämmer underlaget studio-och-kort.md med detta: var avviker dess fält och dess sträng?',
  ] },
  { id: 'riggen', titel: 'riggen: grunddockan i casino mot rörelsefilerna i games', text: [
    'Läs games: rorelser/rigg/ (också dockan/kropp/figure-model.ts), gemensamt/rigg/, motor/bygge/, motor/forlagor/, studio/grunddocka.ts, studio/dealerglb.ts, studio/dealerkamera.ts, studio/scenprofil.ts, studio/personer/, verktyg/dealer.ts, verktyg/anpassning.ts, verktyg/mat-hand.ts, rorelser/anpassningsprov.ts, dokumentation/arkitektur/, dokumentation/personer/ och dokumentation/rorelser/. Läs vad de fem senaste commitsen ändrade genom att jämföra med den äldre kopian: kamera 4, dealerhöjd, handprofiler, sammanhängande vilor, fingerleders djup, tumbasens lyft, mimik, handpunkter, grepp vid skon, sargpassage, riggens mått. Läs casino: dockan/ (grunddockan, och hur en persons GLB får grunddockans rörelser; i förlagan heter dockan "grund" och 5-3d-modell/kvitto.json säger var personens GLB kom ifrån). Läs nystart/etapp-5/plan-5-1.md om leveranserna F5 (figurmodellen ur games), F9 (måtten), F10 (bakningen) och PR 2 (Dealern), och etapp-5/sidoprov/games-aterlasning.md.',
    'Svara på: Vad är grunddockan i casino, och vad är figurmodellen och rörelsefilerna i games: samma skelett eller två olika? Hur spelas en rörelse på en ny persons GLB i vardera repot (omriktning, mått, handprofil, höjd), och vad är det som gör nya GLB:er "konstigt anpassade" när de formas efter casinos grunddocka? Vad i games är det som i dag bäst motsvarar "det som får dealern att röra sig"? Vad förutsätter planen för 5.1 i F5, F9, F10 och PR 2: vilken docka, vilka mått, vilken version av games? Vad i de leveranserna måste ändras, och vad kan stå kvar? Hur ska intaget göras så att en ny version av games rigg kan hämtas igen utan omskrivning, eftersom den rör sig just nu? Vilka mått ändrades i de fem commitsen som F9 måste följa? Lämna en tabell: leverans, vad planen säger, vad som bör gälla, rader (skattning).',
  ] },
  { id: 'tackningen', titel: 'täckningen: hela sekvenser, tagningar och kostnad per nivå', text: [
    'Läs casino: filmen/planering/ (tackning.ts och grannarna), filmen/setfilm.ts, formatet i filmen/bibliotek (inga medier), och dokument/ om tagningar, täckning och kostnad. Läs i förlagan 8-kvitton/planen.json (fälten per med ny, variant, fornyar och upprepning; ankarpass; mellanbilder; betaldaSekunder; krediter) och bestallningar-och-krediter.json. Läs games: studio/server/level2-paket.ts och level3-paket.ts, studio/Serieval.tsx, studio/klipp.ts, studio/Uttag.tsx och produktion/. Läs underlaget studio-och-kort.md om beställning av klipp.',
    'Svara på: Vad är en tagning, hur lång får den vara, hur många ankarpassager ryms, och var får den börja och sluta? Ägaren vill ha hela sekvenser som inte stannar mitt i en giv eller en annan uppsättning: vilka sekvenser är det för nivå 1, 2 och 3, och vilken regel avgör var en sekvens får delas? Hur många tagningar, sekunder och krediter behövs för att täcka nivå 1, nivå 2 och nivå 3 för en dealer: räkna ur planeringskoden och kvittona, visa uträkningen och märk skattningar. Vad spelas in en gång och återanvänds, och vad måste spelas in per plats? Vad händer när ett klipp ur en tagning blir dåligt: tas hela tagningen om, eller går det att punktbeställa ett klipp mellan två ankare? Hur hålls utseendet lika mellan tagningar (samma sparade ankarbilder som första och sista bild)? Vad behöver sparas om en tagning för att den ska kunna göras om senare?',
  ] },
  { id: 'korten', titel: 'korten: inspelat, härlett eller eget lager', text: [
    'Läs i förlagan 8-kvitton/registret.json (fältet korten med värdena lager och i bilden, och fälten fore och efter med paFilten, iHanden och iSlasken) och prompten till videomodellen (vad den säger om korten). Läs casino: det i filmen/ och scenen/ som rör kortlagret, pålagda kort och slasken. Läs games: rorelser/kortbana.ts, studio/level-1/giv.ts och egna-kort.ts, studio/bord.ts, studio/insamling.ts och spel/blackjack/. Läs nystart/etapp-5/plan-5-1.md om leveransen 2b (Korten) och formaten för moment, och nystart/malbild/scenytan.md om kortlagret och om omsplit till fyra händer per plats.',
    'Svara på: Var ligger varje kort: platserna P1 till P7, händerna H1 till H4 efter split och korten C1 och uppåt, i bordets mått och i bilden, och hur långt flyttas nästa kort upp mot dealern? Ägarens idé: spela in given till P1H1C1 till P7H1C1 och gör klippen för övriga kort genom efterarbete, så att kortet bara hamnar lite högre upp. Håller det: vad i bilden måste ändras (kortets slutläge, handens sista decimetrar, skuggan), räcker det att kortet är ett eget lager som läggs på filmen, och vid vilket kort i ordningen börjar handen synas fel? Vad måste spelas in för sig: split (rörelsen som flyttar det ena kortet till rätt plats), dubbling, dealerns egna kort och hålkortet, insamlingen? Ägarens idé: det första utdelningsklippet kan användas för att skapa en helt ny uppsättning. Vad kan det betyda i kedjan (klippet som referensfilm för övriga platser, eller för nästa dealer), och vilken logik behövs? Föreslå den enklaste regeln som fungerar: en tabell med varje klipp i en standard för nivå 1 till 3, och om det spelas in, härleds ur ett annat klipp (vilket, och hur) eller bara är kortlagret som rör sig. Räkna hur många klipp som då måste spelas in, mot hur många som finns i standarden.',
  ] },
  { id: 'planerna', titel: 'vad planerna och underlaget om studion och korten redan säger', text: [
    'Läs nystart: MALBILD.md avsnitt 8 och 14, malbild/scenytan.md, malbild/studio-kontrakt.md, malbild/datamodell.md (schemat studio och innehållet), etapp-5/plan-5-1.md (formaten för filmklipp, rörelser och moment, och leveranserna F5, F9, F10, 2, 2b och 3a till 8), etapp-5/plan-5-0.md (studions fem steg) och PROTOKOLL.md (Beslut). Läs underlaget studio-och-kort.md.',
    'Svara punkt för punkt mot ägarens ord: vad täcker planerna och underlaget redan, med fil och rad, vad säger de emot, och vad saknas? En rad per sak: nivå 1 till 3 som standard; rörelsefilerna i stället för casinos grunddocka; 10 till 15 ankare; tre referensbilder till ankarbilder som sparas; hela sekvenser som inte stannar mitt i en giv; kapning vid ankare; härledda klipp för kort 2 och uppåt; split som egen inspelad rörelse; ny uppsättning ur första utdelningsklippet. Säg för varje rad vilken leverans i etapp 5 eller vilket steg i etapp 6 som berörs. Just nu byggs 5.0 PR 1 (utseendet och entrén) och 5.1 F3 (provsidan och provdockan i kod), och på tur står 5.1 F4 (granser.json), F9 (måtten), F5 (figurmodellen ur games) och F10 (bakningen): måste något av det ändras? Vilka fält och tabeller i datamodellen berörs?',
  ] },
]

function lasning(l) {
  return [
    HUVUD,
    '',
    '=== Ditt uppdrag: läs ' + l.titel + ' (id ' + l.id + ') ===',
    '',
    ...l.text,
    '',
    'Skriv svaret till ' + a.ut + '/las-' + l.id + '.md, högst 250 rader: slutsats, svaren på frågorna med fil och rad, tabellerna som efterfrågas, och det du inte hann läsa.',
    'Lämna ett kort kvitto: id, fil, slutsats i två meningar, de fem viktigaste iakttagelserna och det som är osäkert.',
  ].join('\n')
}

const METOD = [
  HUVUD,
  '',
  '=== Ditt uppdrag: skriv metoden för klippens tillverkning (id metod) ===',
  '',
  'Sju läsare har skrivit ' + a.ut + '/las-forlagan.md, las-nivaerna.md, las-ankarna.md, las-riggen.md, las-tackningen.md, las-korten.md och las-planerna.md. Läs dem, och läs underlaget studio-och-kort.md, målbildens avsnitt 8 (studion) och 14 (besluten), malbild/scenytan.md och protokollets Beslut. Slå själv upp det i källorna som läsarna är oense om. Ägaren vill att ledaren väljer och rapporterar: ge ett förval för varje vägval, inte en lista med alternativ. Varje regel ska gå att säga i en mening. Hellre en tabell än tre nya begrepp.',
  '',
  'Skriv ' + a.ut + '/klippmetoden.md, högst 300 rader, i den här ordningen:',
  '1. Slutsats för ägaren, högst tio rader: metoden i en mening per steg, vad som ändras mot planen, och vad som inte ändras.',
  '2. Kedjan, en tabell med en rad per steg från tre bilder av en person till klipp i korten: vad som går in, vad som kommer ut och sparas, om det görs i "skapa dealer" eller i studion, om det är automatiskt eller kräver ett öga, var koden finns i dag (casino eller games, fil), och kostnad (uppmätt ur förlagan eller skattning). Säg rakt ut var ägarens bild av kedjan stämmer och var den avviker från hur förlagan faktiskt gjordes (han var osäker på hur ankarpassagerna märks).',
  '3. Grunden: nivåerna och rörelsefilerna, inte casinos grunddocka. Vad som är grund i scoutgaming (vilka filer ur games, vilken version), vad nivå 1, 2 och 3 täcker i en tabell (händelse i spelet, nivå, antal klipp), vad som saknas för en standard, och hur intaget görs så att games kan röra sig vidare.',
  '4. Ankarna: listan som gäller (namn, ställning, vila eller inte, bär plats, hand och kort), antalet, stadierna med tillåtna övergångar, och strängen: grammatik och fem exempel. En lista, inte två: säg vilken källa som vinner där casino och games skiljer sig.',
  '5. Ankarbilderna: vad som går in (ställningen i 3D och tre bilder), vad som prövas innan bilden godkänns, att de sparas per dealer och ankare och används som första bild, mellanbild och sista bild i varje tagning.',
  '6. Tagningarna: hela sekvenser. Regeln för var en sekvens får börja, sluta och delas. Sekvenserna för nivå 1, 2 och 3, med antal tagningar, sekunder och kostnad per dealer (uträkningen syns). Vad som händer när ett klipp blir dåligt.',
  '7. Inspelat, härlett eller kortlager: tabellen över klippen i en standard, och de enkla reglerna: första kortet per plats spelas in, kort 2 och uppåt härleds (säg exakt hur, och var gränsen går), split, dubbling, dealerns egna kort, insamling, och vad "en ny uppsättning ur det första utdelningsklippet" blir som regel. Räkna vad reglerna sparar i antal klipp och pengar.',
  '8. Vad som sparas om varje sak, fält för fält, i ord som ägaren känner igen: person, docka, ankarbild, tagning, klipp. Ursprunget i tre led (referensmaterial, bearbetade rörelsedata, eget slutresultat). Det ska gå ihop med klippets direktiv i studio-och-kort.md: säg vilka fält som läggs till eller ändras där.',
  '9. Följder, en tabell med en rad per ändring: etapp-5/plan-5-1.md (F5, F9, F10, 2, 2b, 3a till 8), studio-och-kort.md, MALBILD.md avsnitt 8, malbild/datamodell.md, malbild/scenytan.md och listan för etapp 6. För varje rad: vad, var, rader (skattning), och om det måste in nu (så att inget byggs fel), hör till etapp 5 eller hör till etapp 6.',
  '10. Risker, med sannolikhet och påverkan 1 till 5, och vad som dämpar var och en.',
  '11. Högst fem frågor till ägaren, var och en med det förval som byggs om han inte svarar.',
  'Procent och poäng där det går att mäta eller skatta; skattningar märks. Lämna ett kort kvitto.',
].join('\n')

const KRITIKER = [
  { id: 'agaren', text: 'Pröva metoden mot ägarens ord ovan, mening för mening, och mot hans beslut i protokollet och i målbildens avsnitt 14. Hitta det i hans ord som metoden har missat, lagt till utan grund eller tolkat för snävt. Han sa att det är rörligt: behandlar metoden något som låst som han lämnade öppet, eller tvärtom? Står det rakt ut var hans bild av kedjan avviker från hur förlagan gjordes? Skulle han känna igen sina ankare, sina strängar och sina nivåer? Är slutsatsen begriplig för honom på tio rader utan tekniska ord?' },
  { id: 'enkelhet', text: 'Ägaren bad om djup "utan att göra det onödigt komplicerat". Pröva varje regel, varje fält och varje begrepp i metoden: behövs den, eller går samma sak att nå med något som redan finns i förlagan, i games eller i planerna? Hitta dubbletter (två ord för samma sak, två listor över ankare, två sätt att härleda ett klipp), regler som inte går att säga i en mening, fält som ingen läser, och steg som kräver en människa i onödan. För varje fynd: säg vad som kan strykas eller slås ihop, och vad som då går förlorat. Hitta också motsatsen: en förenkling i metoden som inte håller mot källorna.' },
  { id: 'sanning', text: 'Pröva varje påstående om fakta i metoden mot källorna: förlagans kvitton (rutor, sekunder, krediter, antal bilder), koden i casino och games (fil och rad), nivåernas innehåll, ankarnas namn och antal, kortens lägen och måtten. Räkna om uträkningarna av tagningar och kostnad. Pröva särskilt påståendena om vad som kan härledas genom efterarbete: finns det något i källorna som visar att det fungerar, eller är det en förhoppning? Pröva följderna mot det som byggs just nu (5.0 PR 1 och 5.1 F3) och det som står på tur (5.1 F4, F9, F5 och F10): krockar något? Varje fynd har beviset med fil och rad eller fil och fält.' },
]

function kritik(k) {
  return [
    HUVUD,
    '',
    '=== Ditt uppdrag: kritisera metoden (id kritik-' + k.id + ') ===',
    '',
    'Läs ' + a.ut + '/klippmetoden.md och de sju läsningarna bredvid. Din uppgift är att fälla metoden, inte att bekräfta den.',
    k.text,
    'Varje fynd har nummer, allvar (fel, lucka eller smasak), var i metoden, ett påstående, beviset, och ett förslag till ändring. Under haller skriver du det du prövade som höll.',
    'Skriv svaret som JSON till ' + a.ut + '/kritik-' + k.id + '.json och lämna samma svar.',
  ].join('\n')
}

phase('Läsning')
const lasta = await parallel(
  LASARE.map((l) => () => agent(lasning(l), { label: 'läsare:' + l.id, phase: 'Läsning', schema: KVITTO, model: 'opus', effort: 'high' })),
)
const utan = LASARE.filter((l, i) => !lasta[i]).map((l) => l.id)
if (utan.length) log('Läsare utan kvitto: ' + utan.join(', ') + '.')

phase('Metod')
const metod = await agent(
  METOD + (utan.length ? '\n\nDe här läsningarna saknas och får du läsa själv i källan: ' + utan.join(', ') + '.' : ''),
  { label: 'skribent:metod', phase: 'Metod', schema: KVITTO, model: 'opus', effort: 'xhigh' },
)
if (!metod) throw new Error('Metoden uteblev.')

phase('Kritik')
const kritiken = await parallel(
  KRITIKER.map((k) => () => agent(kritik(k), { label: 'kritiker:' + k.id, phase: 'Kritik', schema: KRITIK, model: 'opus', effort: 'high' })),
)
const fynd = kritiken.filter(Boolean).flatMap((k) => k.fynd.map((f) => ({ kritiker: k.kritiker, ...f })))
const tysta = KRITIKER.filter((k, i) => !kritiken[i]).map((k) => k.id)
log('Kritiken: ' + fynd.length + ' fynd, varav ' + fynd.filter((f) => f.allvar === 'fel').length + ' fel.' + (tysta.length ? ' Kritiker utan svar: ' + tysta.join(', ') + '.' : ''))

phase('Slutversion')
const slut = await agent(
  [
    HUVUD,
    '',
    '=== Ditt uppdrag: skriv slutversionen av metoden (id slutversion) ===',
    '',
    'Metoden ligger i ' + a.ut + '/klippmetoden.md, och tre kritiker har svarat i kritik-*.json bredvid. Pröva varje fynd mot källan. Stämmer det: för in ändringen i klippmetoden.md. Stämmer det inte, eller säger det emot ägarens ord: låt texten stå, och skriv fyndet och skälet sist i filen under rubriken "Avvisad kritik". Samma ordning och samma längdgräns som förut, högst 300 rader plus den sista rubriken. Blir texten längre av kritiken stryker du det som kritikern för enkelhet pekade ut först.',
    'Skriv också ' + a.ut + '/slut.json: { "atgardade": [{ "kritiker", "nr", "hur" }], "avvisade": [{ "kritiker", "nr", "varfor" }], "till_ledaren": ["..."], "andra_i_studio_och_kort": ["..."], "andra_i_plan_5_1": ["..."] }.',
    'Kontrollera till sist att filerna inte innehåller något personnamn (inte heller i en rörelses namn eller ett id), någon lokal sökväg eller något tal utan märket uppmätt eller skattning.',
    'Lämna ett kort kvitto: i viktigast skriver du de ändringar kritiken ledde till, och i osakert det som ledaren måste avgöra.',
    '',
    'Fynden:',
    JSON.stringify(fynd, null, 1),
  ].join('\n'),
  { label: 'skribent:slutversion', phase: 'Slutversion', schema: KVITTO, model: 'opus', effort: 'xhigh' },
)
log('Klippmetoden: ' + (slut ? slut.slutsats : 'slutversionen uteblev; utkastet ligger kvar.'))
