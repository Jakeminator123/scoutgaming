export const meta = {
  name: 'scoutgaming-nystart-studio-kort',
  description: 'Nystart, underlag före etapp 6: läs de gamla korten och klippkartan, casinos karta, games steg 1 till 3 och klippens tillverkning, och skriv ett förslag till hur dealerbygget lämnar över till studion och hur klipp läggs i kort, tas bort, beställs och styrs.',
  phases: [
    { title: 'Läsning', detail: 'sex läsare: gamla korten, casinos karta, games steg, klippens tillverkning, planerna och styrningen utifrån', model: 'opus' },
    { title: 'Förslag', detail: 'en skribent skriver förslaget', model: 'opus' },
    { title: 'Kritik', detail: 'tre kritiker prövar förslaget mot ägarens ord, mot reglerna och mot byggbarheten', model: 'opus' },
    { title: 'Slutversion', detail: 'skribenten för in kritiken', model: 'opus' },
  ],
}

// Underlag om studion och korten, beställt av ägarens tankar 29 december 2026, natt (nystart/PROTOKOLL.md, Beslut).
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/underlag-studio-kort.mjs',
//   args: { nystart, casino, games, facit, ut } }).
//   nystart = mappen nystart/ i en arbetskopia på main, bara för läsning
//   casino  = fryst läskopia av casino (27cce132d), bara för läsning
//   games   = återläst kopia av games (ef1210e), bara för läsning
//   facit   = gamla scoutgaming utcheckad på 09a3002b, bara för läsning
//   ut      = en tom mapp utanför alla repon, där läsningarna och förslaget skrivs
// Ledaren flyttar sedan studio-och-kort.md till nystart/malbild/ och för in ändringarna i målbilden och planerna.

const a = args || {}
for (const k of ['nystart', 'casino', 'games', 'facit', 'ut']) {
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
  'Ägarens tankar, nära ordagrant (29 december 2026, natt). Han säger själv att det inte är gjutet i sten, utom punkt a och b sist, som är "bra att ta fasta på":',
  '"Kanske ha ett semi-eget repo, undermapps-projekt, för just studio. Men också ett annat som just är det där man kan skapa en dealer, GLB, 3D-docka och så vidare. Dessa två ska rimligtvis hänga ihop. Min idé var att de steg 1 och steg 2 som finns i games-repot i dag aldrig riktigt ska bygga det tänkta steg 3. När en dealer skapats automatiskt från steg 1 och steg 2 kommer helt enkelt denna GLB in i studion. Först här får man välja vilka levels eller klippsekvenser man vill skapa, och vilken kvalitet. Men också hur: om det är via ankarbilder och 3D-docka eller inte, och så vidare. Då kan man finlira lite mer i studion innan man publicerar för att kunna spela i realtid."',
  '"a) Den fula /admin-vyn som fanns internt för alla inloggade måste bli väldigt mycket snyggare."',
  '"b) De kort som fanns i scoutgaming, som motsvarar ett förenklat nodschema eller en karta (vi har lite olika ord för det i repona), som styrs av stadium och klipp som från tagningar kapas vid ankare, ska på ett smart och logiskt, men kanske lite mer sofistikerat sätt kunna placeras in i olika kort. Respektive klipp som finns där ska ha tydliga direktiv: vilket ankare det går från och slutar vid, vilket stadium, och ofta en sträng (typ A2.3-P2H1C1-A2.3overlapp eller liknande). Man ska kunna radera och på sikt kunna punktbeställa sådana nya klipp, men också varianter som sedan ska kunna randomiseras in eller styras av typ Sprites 2 eller OpenClaw eller liknande."',
  '',
  'Ledarens första läsning, som du får pröva och säga emot:',
  '- Målbildens fem steg i studion (input, docka och rigg, rörelser, grå studio, lägg ut) delas i två ytor som hänger ihop: "skapa dealer" (steg 1 och 2, ur games) och "studion" (allt efter att dockan finns). Överlämningen är en färdig docka: GLB, riggversion och mått.',
  '- Det som games kallar steg 3 byggs aldrig där. Att välja nivåer och klippsekvenser, kvalitet och metod, och att beställa klippen, görs i studion.',
  '- Mycket av punkt b finns redan i malbild/scenytan.md: start- och slutankare med version, förval, variant och bortvald, variant som sås ur rundans id, trappan när ett klipp saknas. Det som verkar saknas är kartan som bild, stadiet som eget fält, den läsbara strängen, riktig radering, punktbeställning och en dörr för styrning utifrån.',
  '- Punkt a gäller i den nya strukturen chefens yta, rollvalet och studion. Planen för 5.0 lovar casinos utseende.',
].join('\n')

const HUVUD = [
  'Du skriver underlag till nystarten av scoutgaming. Scoutgaming byggs om från en ren stomme, och casino, games och gamla scoutgaming är källor som bara läses.',
  '',
  'Läs bara, ändra ingenting i något repo:',
  '- casino: ' + a.casino + ' (commit 27cce132d, en fryst kopia)',
  '- games: ' + a.games + ' (commit ef1210e, en återläst kopia; kör ingenting i den)',
  '- gamla scoutgaming: ' + a.facit + ' (commit 09a3002b, koden som raderades i etapp 3)',
  '- nystart: ' + a.nystart + ' (målbilden MALBILD.md, protokollet PROTOKOLL.md, underlagen i malbild/ och planerna i etapp-4/ och etapp-5/)',
  'Skriv bara i mappen ' + a.ut + '.',
  '',
  AGAREN,
  '',
  'Regler:',
  '- Läs aldrig .env-filer. Inga nycklar eller anslutningssträngar i det du skriver.',
  '- Det du skriver hamnar i ett publikt repo. Skriv aldrig namn på personer, inte heller när namnet står i en sökväg, ett id eller en sträng: skriv "person A", "dealer 1", "dealrar/<person>/film/". Skriv inga lokala sökvägar med enhetsbokstav; skriv "casino: <sökväg i repot>", "games: <sökväg i repot>" och "gamla: <sökväg i repot>". Om ursprunget till filmer och rörelser skriver du bara "ursprung och rättighet är inte klarlagda".',
  '- Varje påstående om koden har fil och rad. Det du inte har läst skriver du som "inte läst". Skattningar märks "skattning".',
  '- Sökverktyget grep i Bash ger ibland fel antal på den här datorn. Använd Grep-verktyget.',
  '- Skriv på svenska, slutsatsen först, sedan punktlistor och tabeller. Korta meningar. Ingen utfyllnad. Enkla ord: läsaren är ägaren, som inte är programmerare.',
  '- Starta inga servrar och bygg ingenting. Kör inga kommandon som skriver i repona. Rör aldrig molnet.',
].join('\n')

const LASARE = [
  { id: 'gamla-korten', titel: 'korten, klippkartan och den interna vyn i gamla scoutgaming', text: [
    'Läs gamla scoutgaming: allt som rör "korten", klippkartan eller nodschemat för dealerns filmklipp. Börja i nystart/inventering/ (sök efter klippkarta, kort, stadium, ankare, tagning, overlapp) för att hitta filerna, och läs sedan koden: formatet för ett kort och ett klipp, hur ett klipp får sitt id eller sin sträng (till exempel A2.3-P2H1C1-A2.3overlapp), vad stadium betyder och vilka stadier som finns, hur tagningar kapas vid ankare, hur klipp läggs i kort, hur varianter väljs i spelet, och hur kartan ritades och redigerades i Admin och i studion. Läs också den interna vyn under /admin som alla inloggade såg: vilka sidor, vad de visade och hur de såg ut (layout, komponenter, CSS).',
    'Svara på: Vad är ett kort, exakt: vilka fält, och vad styr vilket klipp som spelas? Vad betyder varje del av strängen, med grammatik och fem exempel utan personnamn? Vilka stadier och ankare finns, och hur många kort och klipp fanns? Vad kunde man göra i kartan (flytta, byta, välja bort, radera, spela upp), och vad saknades? Vad gick ofta fel (klipp i fel kort, hål, hopp i bilden)? Vad i den interna /admin-vyn var fult eller rörigt, konkret, och vad var värt att behålla?',
  ] },
  { id: 'casino-kartan', titel: 'casinos klippkarta, regivy och filmregister', text: [
    'Läs casino: studion/sidor/components/karta/ (Nodkarta.tsx och det den läser), studion/sidor/lib/klippval.ts, studion/server/film-routes.ts, regivyn i studion/sidor/components/spelet/SpelView.tsx, lagret/filmregister.ts, filmen/spel/ (spelordnare.ts, vagvaljare.ts, serieval.ts, viloschema.ts), och dokument/ om kedjan från tagning till klipp. Läs också nystart/malbild/scenytan.md och scenytan-las-kortlogik.md, som redan sammanfattar en del.',
    'Svara på: Hur ser kartan ut i casino: vad är en nod och en linje, vad visas på ett kort, vad händer vid klick? Vilka fält har ett klipp i registret (start- och slutankare, steg eller stadium, plats, hand, kort, variant, överlapp, längd, tagning), och hur byggs dess namn? Hur väljs förval, variant och bortvald, och var sparas valet? Hur kapas en tagning vid ankare, och hur läggs ett nytt klipp in? Går det att radera ett klipp, och vad händer då med kartan? Vad i casinos karta är bättre än den gamla i scoutgaming, och vad är sämre?',
  ] },
  { id: 'games-steg', titel: 'steg 1, steg 2 och det tänkta steg 3 i games', text: [
    'Läs games: README.md, AGENTS.md, dokumentation/, app/ (sidorna och API-rutterna), studio/, motor/, produktion/ och spel/blackjack/. Ta reda på vad games själv kallar steg 1, steg 2 och steg 3. Läs också nystart/MALBILD.md avsnitt 8 och nystart/malbild/studio-kontrakt.md, och sidoprovets rapport nystart/etapp-5/sidoprov/games-aterlasning.md.',
    'Svara på: Vad gör steg 1 och steg 2 i dag, skärm för skärm och kommando för kommando: vad lämnar användaren in, vad räknas ut, vad godkänner hon, och vad kommer ut (filer, format, storlekar, metadata)? Vad är automatiskt och vad kräver handpåläggning? Vad var steg 3 tänkt att vara, och hur mycket av det finns? Vad exakt är "den färdiga dealern" som kan lämnas över till en studio: GLB, rigg, mått, handprofil, ansiktsformer, granskning? Vilka nivåer (levels) och klippsekvenser finns definierade, och hur vet man vilka klipp en nivå kräver? Vad i games är byggt som en webbyta och vad är verktyg på kommandoraden? Vad måste till för att steg 1 och 2 ska kunna köras som jobb av en tjänst i stället för på en utvecklares dator?',
  ] },
  { id: 'klipptillverkning', titel: 'hur klipp tillverkas: ankarbilder, 3D-docka, kvalitet och kostnad', text: [
    'Läs gamla scoutgaming: studions och videostudions kedja för att skapa dealerklipp (sök i nystart/inventering/ efter studio, video, ankare, anchor, generering, jobb, kvalitet, och läs sedan koden i apps/ och services/ som pekas ut): hur en ankarbild görs, hur ett klipp beställs mellan två ankare, vilka modeller och kvalitetsnivåer som fanns, vad ett klipp kostade och tog i tid, hur jobben köades och hur resultatet granskades och godkändes. Läs casino: dokument/kedjan.md och allt om att filma eller rendera dockan (till exempel verktyg som filmar 3D-dockan med mask). Läs nystart/etapp-5/plan-5-1.md om leveransen "Filma dockan" (PR 8) och sidoprovets filmprov.md.',
    'Svara på: Vilka sätt att tillverka ett klipp finns eller har funnits: (1) filmad person som kapas vid ankare, (2) genererad film från ankarbilder, med eller utan 3D-dockan som förlaga, (3) 3D-dockan filmad eller renderad med mask, (4) ren 3D som spelas hos spelaren? För varje sätt: vad krävs som indata, vilka kvalitetsnivåer finns, vad kostar ett klipp och en hel nivå i pengar och tid (uppmätt där det finns, annars skattning), vad går fel, och hur säkras att klippet börjar och slutar exakt i sina ankare? Vad av kedjan finns kvar som kod att bära över, och vad raderades i etapp 3? Vad behöver en beställning innehålla för att kunna göras om senare (direktiv, frö, modell, version)?',
  ] },
  { id: 'planerna', titel: 'vad planerna redan säger, och vad som byggs just nu', text: [
    'Läs nystart: MALBILD.md avsnitt 2, 4, 7, 8, 12 och 14; malbild/scenytan.md, malbild/studio-kontrakt.md och malbild/datamodell.md (schemat studio); etapp-5/PLAN-5.md, dorrar-5.md, plan-5-0.md (studions fem steg, chefens översikt, visningen, utseendet), plan-5-1.md (formaten för filmklipp och rörelser, moment, väljaren, trappan, leveranserna 3a till 8) och plan-5-3.md (chefens och bolagets sidor, avsnitt 7 om Director och OpenClaw); PROTOKOLL.md (Beslut, och Ledarens avgöranden).',
    'Svara på, punkt för punkt mot ägarens tankar: vad täcker planerna redan, med fil och rad? Vad säger de emot? Vad saknas helt? Gör en tabell med en rad per sak han nämner (två ytor som hänger ihop, överlämning av GLB, välja nivåer och klippsekvenser, kvalitet, metod, finlir före publicering, snyggare intern vy, kort som karta, klippets direktiv med från- och tillankare, stadium och sträng, radera, punktbeställa, varianter, slump, styrning utifrån). Säg för varje rad vilken leverans i etapp 5 eller vilket steg i etapp 6 som berörs. Just nu byggs 5.0 F1, 1, 6a, F2 och 6b och 5.1 F1 till F4 och F9: måste något av det ändras, eller räcker det att ändra leveranser som inte är påbörjade? Vilka fält och tabeller i datamodellen berörs?',
  ] },
  { id: 'styrning', titel: 'styrning utifrån: Director, OpenClaw och en framtida regissör', text: [
    'Läs gamla scoutgaming: det som styrde dealerns klipp och tal utifrån (sök i nystart/inventering/openclaw.json och paket-ovrigt.json, och läs sedan koden i packages/director och det som anropade den): vad regissören fick veta om bordet, vad den fick bestämma, hur ofta, och vad som hände när den var långsam eller borta. Läs nystart/etapp-5/plan-5-3.md avsnitt 7, malbild/scenytan.md (regel 8 och 12 bland kortens regler) och MALBILD.md avsnitt 4 (regel 8: visningen stoppar aldrig ett utfall).',
    'Svara på: Vad skulle en regissör utifrån (OpenClaw, eller en annan agentmiljö som ägaren kallar Sprites 2; gissa inte vad den är) rimligen få styra: vilken variant av ett klipp, en ton eller stämning, extra klipp i vilan? Vad får den aldrig se eller påverka: dolda kort, utfall, pengar, tiderna som spelet väntar på? Hur ska dörren se ut så att spelet går precis lika bra utan regissören: vad är förvalet (slump med frö), hur länge väntar man på ett svar, och hur hålls alla spelare vid bordet på samma variant? Vad av den gamla kopplingen var bra, och vad gjorde bordet skört? Vad kostar en sådan tjänst i drift, i storleksordning (skattning)?',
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
    'Skriv svaret till ' + a.ut + '/las-' + l.id + '.md, högst 250 rader: slutsats, svaren på frågorna med fil och rad, en tabell över det som är värt att bära över (fil, vad den gör, rader, flytta, bind om eller skriv om), och det du inte hann läsa.',
    'Lämna ett kort kvitto: id, fil, slutsats i två meningar, de fem viktigaste iakttagelserna och det som är osäkert.',
  ].join('\n')
}

const FORSLAG = [
  HUVUD,
  '',
  '=== Ditt uppdrag: skriv förslaget om studion och korten (id forslag) ===',
  '',
  'Sex läsare har skrivit ' + a.ut + '/las-gamla-korten.md, las-casino-kartan.md, las-games-steg.md, las-klipptillverkning.md, las-planerna.md och las-styrning.md. Läs dem, och läs målbildens avsnitt 2 (trädet), 4 (de tio reglerna), 7 (databasen), 8 (studion) och 14 (besluten), malbild/scenytan.md och protokollets Beslut. Ägaren har sagt ja till trädet, reglerna och scenytan; förslaget ska rymmas i dem. Behövs ett tillägg säger du exakt vilket och varför. Ägaren vill att ledaren väljer och rapporterar: ge ett förval för varje vägval, inte en lista med alternativ.',
  '',
  'Skriv ' + a.ut + '/studio-och-kort.md, högst 340 rader, i den här ordningen:',
  '1. Slutsats för ägaren, högst tio rader: vad som ändras mot planen, vad han får se och när.',
  '2. Två ytor som hänger ihop: vad "skapa dealer" äger och vad "studion" äger, vad som lämnas över (den färdiga dockan, fält för fält), och vad som händer med games tänkta steg 3. Säg om det ska vara en app med två delar eller två projekt, med kostnad för varje (byggen, inloggning, PR:er), och välj. Visa målbildens tabell över de fem stegen som den blir efter ändringen.',
  '3. Beställa klipp i studion: välja nivåer och klippsekvenser, kvalitet och metod (filmad person, genererat från ankarbilder med eller utan dockan som förlaga, dockan filmad med mask, ren 3D). En tabell: metod, vad den kräver, kvalitetsnivåer, kostnad och tid per klipp och per nivå (uppmätt eller skattning), vad som finns och vad som måste skrivas. Säg hur en beställning sparas så att den kan göras om, och hur kostnaden visas innan man trycker.',
  '4. Korten och kartan: vad ett kort är i den nya modellen (handling och moment mellan två ankare, i ett stadium), klippets direktiv fält för fält (från- och tillankare med version, stadium, handling, plats, hand, kort, variant, överlapp, längd, ursprung, metod), och den läsbara strängen: grammatik, tre till fem exempel utan personnamn, och regeln att strängen byggs ur fälten och aldrig skrivs för hand. Hur kartan ritas och vad ett klick gör. Hur ett klipp läggs i ett kort, och vad som nekas (fel ankare eller ankarversion, för långt, fel stadium). Skillnaden mellan att välja bort och att radera, och vad radering gör med publicerade scener. Punktbeställning från ett kort som saknar klipp, och beställning av en variant.',
  '5. Varianter, slump och styrning utifrån: förvalet (slump med frö, lika för alla vid bordet, aldrig ur ett dolt kort), dörren för en regissör utifrån (vad den får sätta, vad den aldrig ser, tidsgräns, vad som händer utan svar), och var dörren ligger i trädet. Ingen tjänst byggs nu: bara dörren.',
  '6. Den interna vyn: vad som ersätter gamla /admin, vad planen redan lovar, och fem konkreta saker som gör den mycket snyggare, med förlaga i casino där det finns.',
  '7. Exakta ändringar: en tabell med en rad per ändring i MALBILD.md (avsnitt och rad), malbild/datamodell.md (tabell och fält), malbild/scenytan.md, etapp-5/plan-5-0.md, plan-5-1.md och plan-5-3.md (leverans för leverans), och listan för etapp 6. För varje rad: vad, i vilken leverans eller vilket steg, rader (skattning), och om något som byggs just nu måste göras om. Håll isär det som måste in nu (formatets fält, så att inget byggs fel), det som hör till etapp 5 och det som hör till etapp 6 eller senare.',
  '8. Risker, med sannolikhet och påverkan 1 till 5, och vad som dämpar var och en. Ta med kostnaden för genererade klipp, att ursprung och rättighet inte är klarlagda, och att kartan blir svår att överblicka med flera hundra klipp.',
  '9. Högst fem frågor till ägaren, var och en med det förval som byggs om han inte svarar.',
  'Procent och poäng där det går att mäta eller skatta; skattningar märks. Lämna ett kort kvitto.',
].join('\n')

const KRITIKER = [
  { id: 'agaren', text: 'Pröva förslaget mot ägarens ord ovan, mot hans beslut i protokollet och i målbildens avsnitt 14, och mot det han har sagt om produkten (rollval, fem steg i studion, nivåerna, scenytan, få val och inga tekniska ord). Hitta det i hans tankar som förslaget har missat, lagt till utan grund eller tolkat för snävt. Han sa att tankarna inte är gjutna i sten utom a och b: behandlar förslaget rätt saker som fasta? Är det tydligt för honom, på tio rader, vad som ändras och vad han får se? Skulle han känna igen sina kort, sina strängar och sin karta?' },
  { id: 'regler', text: 'Pröva förslaget mot trädet i målbildens avsnitt 2 och de tio reglerna i avsnitt 4, särskilt regel 1 (läsriktningen), 7 (vad webbläsaren får med), 8 (visningen kan aldrig stoppa ett utfall) och 10 (inga medier och inga personnamn i Git), mot datamodellen i malbild/datamodell.md och mot kortens regler i malbild/scenytan.md (särskilt 8, 9 och 12). Hitta varje ställe där förslaget kräver en import, en tabell eller en fil som reglerna nekar, varje ställe där en regissör utifrån kan påverka utfall, pengar eller det dolda kortet, och varje nytt ord som krockar med ordlistan i avsnitt 3 eller med ordlistan för text som användare läser (etapp-5/plan-5-0.md).' },
  { id: 'bygge', text: 'Pröva förslaget mot koden i casino, games och gamla scoutgaming och mot planerna i etapp-5/: stämmer det som sägs finnas, med fil och rad? Vad är underskattat (generering av film, kostnad och tid per klipp, att träffa ankaret exakt, kartan med flera hundra klipp, radering av filer som en publicerad scen använder)? Krockar någon ändring med det som byggs just nu (5.0 F1, 1, 6a, F2, 6b och 5.1 F1 till F4 och F9) eller med etapp 4:s dörrar (etapp-4/dorrar.md)? Går det som läggs i etapp 5 att göra utan det som läggs i etapp 6? Är raderna och kostnaderna rimliga?' },
]

function kritik(k) {
  return [
    HUVUD,
    '',
    '=== Ditt uppdrag: kritisera förslaget (id kritik-' + k.id + ') ===',
    '',
    'Läs ' + a.ut + '/studio-och-kort.md och de sex läsningarna bredvid. Din uppgift är att fälla förslaget, inte att bekräfta det.',
    k.text,
    'Varje fynd har nummer, allvar (fel, lucka eller smasak), var i förslaget, ett påstående, beviset med fil och rad, och ett förslag till ändring. Under haller skriver du det du prövade som höll.',
    'Skriv svaret som JSON till ' + a.ut + '/kritik-' + k.id + '.json och lämna samma svar.',
  ].join('\n')
}

phase('Läsning')
const lasta = await parallel(
  LASARE.map((l) => () => agent(lasning(l), { label: 'läsare:' + l.id, phase: 'Läsning', schema: KVITTO, model: 'opus', effort: 'high' })),
)
const utan = LASARE.filter((l, i) => !lasta[i]).map((l) => l.id)
if (utan.length) log('Läsare utan kvitto: ' + utan.join(', ') + '.')

phase('Förslag')
const forslag = await agent(
  FORSLAG + (utan.length ? '\n\nDe här läsningarna saknas och får du läsa själv i källan: ' + utan.join(', ') + '.' : ''),
  { label: 'skribent:förslag', phase: 'Förslag', schema: KVITTO, model: 'opus', effort: 'xhigh' },
)
if (!forslag) throw new Error('Förslaget uteblev.')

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
    '=== Ditt uppdrag: skriv slutversionen av förslaget (id slutversion) ===',
    '',
    'Förslaget ligger i ' + a.ut + '/studio-och-kort.md, och tre kritiker har svarat i kritik-*.json bredvid. Pröva varje fynd mot källan. Stämmer det: för in ändringen i studio-och-kort.md. Stämmer det inte, eller säger det emot ägarens ord: låt texten stå, och skriv fyndet och skälet sist i filen under rubriken "Avvisad kritik". Samma ordning och samma längdgräns som förut, högst 340 rader plus den sista rubriken.',
    'Skriv också ' + a.ut + '/slut.json: { "atgardade": [{ "kritiker", "nr", "hur" }], "avvisade": [{ "kritiker", "nr", "varfor" }], "till_ledaren": ["..."] }.',
    'Kontrollera till sist att filerna inte innehåller något personnamn, någon lokal sökväg eller något påstående utan fil och rad där det behövs.',
    'Lämna ett kort kvitto: i viktigast skriver du de ändringar kritiken ledde till, och i osakert det som ledaren måste avgöra.',
    '',
    'Fynden:',
    JSON.stringify(fynd, null, 1),
  ].join('\n'),
  { label: 'skribent:slutversion', phase: 'Slutversion', schema: KVITTO, model: 'opus', effort: 'xhigh' },
)
log('Studion och korten: ' + (slut ? slut.slutsats : 'slutversionen uteblev; utkastet ligger kvar.'))
