
export const meta = {
  name: 'scoutgaming-nystart-scenytan',
  description: 'Nystart, underlag före etapp 5: läs casinos studio, scen och kortlogik och skriv ett förslag till ytan som binder ihop studion med scenen, där filmklipp och en GLB-docka kan spelas.',
  phases: [
    { title: 'Läsning', detail: 'fyra läsare: studion, scenen, kortens logik och GLB-dockan', model: 'opus' },
    { title: 'Förslag', detail: 'en skribent skriver förslaget till scenytan', model: 'opus' },
    { title: 'Kritik', detail: 'tre kritiker prövar förslaget mot Jakobs ord, mot reglerna och mot byggbarheten', model: 'opus' },
    { title: 'Slutversion', detail: 'skribenten för in kritiken', model: 'opus' },
  ],
}

// Underlag om scenytan, beställt av Jakobs besked 29 december 2026 (nystart/PROTOKOLL.md, Beslut).
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/underlag-scenytan.mjs',
//   args: { nystart, casino, games, ut } }).
//   nystart = mappen nystart/ i en arbetskopia, bara för läsning
//   casino  = casinos checkout (27cce132d), bara för läsning
//   games   = kopian av games (ef1210e), bara för läsning
//   ut      = en tom mapp utanför alla repon, där läsningarna och förslaget skrivs
// Ledaren flyttar sedan scenytan.md till nystart/malbild/.

const a = args || {}
for (const k of ['nystart', 'casino', 'games', 'ut']) {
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

const JAKOB = [
  'Jakobs besked, ordagrant (29 december 2026):',
  '"Ang 3d så skulle jag vilja ha en yta som sammanbinder typ som det som är \'studio\' i casino idag, men med det som typ är \'scenen\'. Men du får ganska fria händer faktiskt. Det skulle i denna yta kunna vara väldigt nyttigt att kunna kanske lägga som den gröna bordsbakgrunden, studiobakgrunden - men också alla andra bakgrunder man skulle vilja ha. Detsamma för borden, sko och slask. Framförallt vill jag att man ska kunna spela videoklipp som sätts samman såklart enligt det som idag har med eller som heter \'korten\', som ska få en utökad logik. Men att kunna sätta in sin glb som spelas där skulle vara väldigt bra om man är utvecklare på scoutgaming, utan tvekan."',
  '',
  'Ledarens tolkning, som du får pröva och säga emot: ytan är steg 4 i studion (den grå studion). Scenen spelar två slags dealer, filmklipp som sätts ihop efter kortens logik och en GLB-docka med sina rörelser. Bakgrund, bord, sko och slask väljs var för sig. Scoutgamings gamla filmkedja raderas ändå; filmklippens uppspelning hämtas ur casino.',
].join('\n')

const HUVUD = [
  'Du skriver underlag till nystarten av scoutgaming. Scoutgaming byggs om från en ren stomme, och casino och games är källor som bara läses.',
  '',
  'Läs bara, ändra ingenting i något repo:',
  '- casino: ' + a.casino + ' (commit 27cce132d)',
  '- games: ' + a.games + ' (commit ef1210e, en kopia; arbeta aldrig i den)',
  '- nystart: ' + a.nystart + ' (målbilden MALBILD.md, protokollet PROTOKOLL.md och underlagen i malbild/)',
  'Skriv bara i mappen ' + a.ut + '.',
  '',
  JAKOB,
  '',
  'Regler:',
  '- Läs aldrig .env-filer. Inga nycklar eller anslutningssträngar i det du skriver.',
  '- Det du skriver hamnar i ett publikt repo. Skriv aldrig namn på personer, inte heller när namnet står i en sökväg: skriv "person A", "dealrar/<person>/film/". Skriv inga lokala sökvägar med enhetsbokstav; skriv "casino: <sökväg i repot>" och "games: <sökväg i repot>". Om ursprunget till filmer och rörelser skriver du bara "ursprung och rättighet är inte klarlagda", inget om vilka som är filmade.',
  '- Varje påstående om koden har fil och rad. Det du inte har läst skriver du som "inte läst". Skattningar märks "skattning".',
  '- Skriv på svenska, slutsatsen först, sedan punktlistor och tabeller. Korta meningar. Ingen utfyllnad.',
  '- Starta inga servrar och bygg ingenting. Kör inga kommandon som skriver i repona.',
].join('\n')

const LASARE = [
  { id: 'studion', titel: 'casinos studio', text: [
    'Läs casino: studion/ (sidorna, komponenterna och servern), särskilt studion/sidor/components/spelet/SpelView.tsx, studion/sidor/lib/spelbild.ts och studion/server/spel-routes.ts, och dokument/kedjan.md.',
    'Svara på: Vad är "studion" i casino i dag, sida för sida: vad kan en användare se, välja och spela upp? Hur väljs person, klipp, utseende, bakgrund och bord? Vad sparas, i vilken form och var? Hur spelas "Spelet": vad frågar sidan servern om, hur ofta, och vad ritar den själv? Vad i gränssnittet är värt att behålla, och vad är bundet till en lokal användare och en lokal disk? Vilka filer är stora nog att bära över som de är, och vilka är så hopvuxna med casinos mappar att de måste skrivas om?',
  ] },
  { id: 'scenen', titel: 'casinos scen, bord, sko, slask och bakgrunder', text: [
    'Läs casino: scenen/, standarden/ (bordets mått), dockan/bygge/ (bord, sko, lådan för använda kort, kortens modeller) och allt som rör bakgrunder: den gröna bordsbakgrunden, studiobakgrunden och andra. Läs också avsnitt 8 i målbilden och malbild/studio-kontrakt.md om bord och bakgrund.',
    'Svara på: Vad är "scenen" i casino: vilka delar har den (kamera, ljus, bord, sko, slask, bakgrund, kort, marker), och hur byts var och en ut i dag? Vilka mått och koordinater är låsta, och varför? Hur hänger den filmade bilden ihop med scenen (filmkameran, den gröna bakgrunden, friläggning, ljussättning)? Vilka bakgrunder, bord, skor och slaskar finns, i vilka format och storlekar? Vad krävs för att en utvecklare ska kunna lägga in en ny bakgrund, ett nytt bord, en ny sko eller en ny slask utan att kort och händer hamnar fel?',
  ] },
  { id: 'kortlogik', titel: 'korten och klippens logik', text: [
    'Läs casino: filmen/spel/ (spelordnare.ts, vagvaljare.ts, spelgranskning.ts och det de läser), dockan/editor/kortlage.ts, dockan/kropp/vilval.ts, klippens spårfiler (tagning.json och kortspår), domen/DOMAR.md om korten, och hur SpelView ritar korten. Läs också krav 11 och 12 i slutdomar/KRAV.md i nystart och avsnitt 8 i målbilden om nivåerna.',
    'Svara på: Vad är "korten" i casino: kortlagret som ritas ovanpå klippen, och logiken som väljer klipp efter vilka kort som ges? Beskriv hela vägen från en spelhändelse till en spelad ruta: steg, ankare, vägar, väljaren, vilan. Vilket format har ett klipp och dess spår, och hur vet spelet var ett kort ska ritas i varje ruta? Vad klarar logiken inte i dag: steg utan klipp, kort 8 och uppåt, delning, försäkring, dubbling, insamling, flera platser samtidigt, byten mellan klipp som inte möts i samma ankare? Vad vore en rimlig "utökad logik", i fem till tio konkreta regler, och vad av det finns redan halvvägs?',
  ] },
  { id: 'glb', titel: 'GLB-dockan i scenen', text: [
    'Läs casino: dockan/editor/ (hur dockan visas och spelas), dockan/README.md och titta.ts; games: studions visning av dockan, produktion/dealerglb.ts och hur bakade rörelser spelas; och i nystart: avsnitt 8 i målbilden, malbild/studio-kontrakt.md och malbild/telefonprov.md.',
    'Svara på: Hur spelas en GLB-docka i dag i casino och i games: vilken kod laddar den, vilka animationer finns i filen, och hur väljs nästa klipp? Vad krävs för att en utvecklare ska kunna "sätta in sin GLB" i scenen och spela den: vilka krav måste filen klara (leder, skala, animationernas namn, storlek), vad kan kontrolleras med maskin vid uppladdningen, och vad händer med en GLB utan rigg eller utan rörelser? Kan samma logik som väljer filmklipp välja dockans klipp, alltså en väljare och två slags uppspelare? Vad säger målbilden redan om lätta dockor, bakning och gränser för telefonen, och vad av det gäller den här ytan?',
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
    'Skriv svaret till ' + a.ut + '/las-' + l.id + '.md, högst 250 rader: slutsats, svaren på frågorna med fil och rad, en tabell över de filer som är värda att bära över (fil, vad den gör, rader, flytta, bind om eller skriv om), och det du inte hann läsa.',
    'Lämna ett kort kvitto: id, fil, slutsats i två meningar, de fem viktigaste iakttagelserna och det som är osäkert.',
  ].join('\n')
}

const FORSLAG = [
  HUVUD,
  '',
  '=== Ditt uppdrag: skriv förslaget till scenytan (id forslag) ===',
  '',
  'Fyra läsare har skrivit ' + a.ut + '/las-studion.md, las-scenen.md, las-kortlogik.md och las-glb.md. Läs dem, och läs målbildens avsnitt 2 (trädet), 4 (de tio reglerna), 7 (databasen), 8 (studion) och 14 (besluten), och protokollets Beslut. Jakob har sagt ja till trädet och reglerna; förslaget ska rymmas i dem. Behövs ett tillägg i trädet säger du exakt vilket och varför.',
  '',
  'Skriv ' + a.ut + '/scenytan.md, högst 320 rader, i den här ordningen:',
  '1. Slutsats för Jakob, högst tio rader: vad ytan är, vad man kan göra i den och vad som byggs först.',
  '2. Ytan, sedd av utvecklaren: en skiss i text av skärmen (vad som ligger var), och en tabell över det man kan göra: välja bakgrund, bord, sko och slask, spela en runda med filmklipp, sätta in en GLB och spela den, spara som utkast till en scen. Säg för varje rad vad som finns i casino i dag och vad som måste skrivas.',
  '3. Två slags dealer i samma scen: vad som är gemensamt (väljaren, ankarena, kortlagret, bordets koordinater, kameran) och vad som skiljer (uppspelaren, filerna, kraven). Säg om ledarens tolkning håller, och om en scen bör kunna byta slag.',
  '4. Kortens utökade logik: reglerna, numrerade, med vad varje regel löser och var den hamnar i trädet. Håll isär det som är spelets krav (speltypens kontrakt) och det som är val av klipp (innehåll och visning).',
  '5. Format och lagring: vad som är nytt jämfört med målbildens avsnitt 8 (filmklipp, kortspår, fältet för dealerslag, sko och slask som egna val), vad som ligger i Git, i databasen och i Blob, och storlekar (skattning).',
  '6. Plats i trädet och i etapperna: vilka mappar som berörs, vad som tas ur casino fil för fil (flytta, bind om eller skriv om), och vad som görs i etapp 5 respektive 6. Säg hur regel 7, 8 och 10 hålls.',
  '7. Risker, med sannolikhet och påverkan 1 till 5, och vad som dämpar var och en. Ta med telefonens gränser, filmernas storlek och att ursprung och rättighet inte är klarlagda.',
  '8. Högst fem frågor till Jakob, var och en med det förval som byggs om han inte svarar. En av dem: ser spelaren film eller 3D i ett publicerat spel, eller säger scenen vilket?',
  '9. Det som skiljer sig från målbilden, som en lista över exakta ändringar i MALBILD.md och datamodellen.',
  'Procent och poäng där det går att mäta eller skatta; skattningar märks. Lämna ett kort kvitto.',
].join('\n')

const KRITIKER = [
  { id: 'jakob', text: 'Pröva förslaget mot Jakobs ord ovan, mot hans beslut i protokollet och i målbildens avsnitt 14, och mot det han har sagt om produkten (rollval, fem steg i studion, bolagets enklare yta, nivåerna). Hitta det i hans besked som förslaget har missat, lagt till utan grund eller tolkat för snävt. Är det tydligt för honom, på tio rader, vad han får?' },
  { id: 'regler', text: 'Pröva förslaget mot trädet i målbildens avsnitt 2 och de tio reglerna i avsnitt 4, särskilt regel 1 (läsriktningen), 7 (vad webbläsaren får med), 8 (visningen kan aldrig stoppa ett utfall) och 10 (inga medier och inga personnamn i Git), och mot datamodellen i malbild/datamodell.md. Hitta varje ställe där förslaget kräver en import, en tabell eller en fil som reglerna nekar, och varje nytt ord som krockar med ordlistan i avsnitt 3.' },
  { id: 'bygge', text: 'Pröva förslaget mot koden i casino och games och mot det som går att bygga: stämmer det som sägs finnas, med fil och rad? Vad är underskattat (film ruta för ruta i en telefon, klippens storlek och antal, förladdning, synk mellan kortlager och film, byte mellan klipp)? Vad kostar lagringen och trafiken, i storleksordning? Går det som läggs i etapp 5 att göra utan det som läggs i etapp 6?' },
]

function kritik(k) {
  return [
    HUVUD,
    '',
    '=== Ditt uppdrag: kritisera förslaget (id kritik-' + k.id + ') ===',
    '',
    'Läs ' + a.ut + '/scenytan.md och de fyra läsningarna bredvid. Din uppgift är att fälla förslaget, inte att bekräfta det.',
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
log('Kritiken: ' + fynd.length + ' fynd, varav ' + fynd.filter((f) => f.allvar === 'fel').length + ' fel.')

phase('Slutversion')
const slut = await agent(
  [
    HUVUD,
    '',
    '=== Ditt uppdrag: skriv slutversionen av förslaget (id slutversion) ===',
    '',
    'Förslaget ligger i ' + a.ut + '/scenytan.md, och tre kritiker har svarat i kritik-*.json bredvid. Pröva varje fynd mot källan. Stämmer det: för in ändringen i scenytan.md. Stämmer det inte, eller säger det emot Jakobs ord: låt texten stå, och skriv fyndet och skälet sist i filen under rubriken "Avvisad kritik". Samma ordning och samma längdgräns som förut, högst 320 rader plus den sista rubriken.',
    'Kontrollera till sist att filen inte innehåller något personnamn, någon lokal sökväg eller något påstående utan fil och rad där det behövs.',
    'Lämna ett kort kvitto: i viktigast skriver du de ändringar kritiken ledde till, och i osakert det som ledaren måste avgöra.',
    '',
    'Fynden:',
    JSON.stringify(fynd, null, 1),
  ].join('\n'),
  { label: 'skribent:slutversion', phase: 'Slutversion', schema: KVITTO, model: 'opus', effort: 'xhigh' },
)
log('Scenytan: ' + (slut ? slut.slutsats : 'slutversionen uteblev; utkastet ligger kvar.'))
