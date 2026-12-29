export const meta = {
  name: 'scoutgaming-nystart',
  description: 'Nystart av scoutgaming, etappvis. Etapp 1: inventera scoutgaming, casino och games och motgranska domarna.',
  phases: [
    { title: 'Inventera', detail: 'en läsare per område skriver en dom per filgrupp', model: 'sonnet' },
    { title: 'Motbevisa', detail: 'granskare försöker fälla domarna mot koden', model: 'opus' },
    { title: 'Luckor', detail: 'vad saknas, vad säger emot vartannat, vad måste Jakob avgöra', model: 'opus' },
  ],
}

// Körfilen för nystarten. Protokollet i PROTOKOLL.md säger vilken etapp som gäller.
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfil.mjs', args: { etapp, scout, casino, games, sha, ut } }).
// scout, casino och games är absoluta sökvägar till huvudcheckouterna på den dator som kör.
// sha är den frysta commit i scoutgaming som inventeringen gäller.
// ut är mappen där resultatet skrivs: nystart/inventering i den arbetskopia som etappen committas från.
//
// Filen är vanlig JavaScript eftersom Workflow-verktyget kräver det. Den raderas med mappen i etapp 8.
// En ny etapp läggs till som en egen funktion nedan när den föregående är klar.

const a = args || {}
for (const k of ['etapp', 'scout', 'casino', 'games', 'sha']) {
  if (!a[k]) throw new Error('args.' + k + ' saknas')
}
if (a.etapp !== 1) {
  throw new Error('Körfilen har bara etapp 1 än. Protokollet säger när nästa etapp är inlagd.')
}

const UT = a.ut || a.scout + '/nystart/inventering'

// ---------------------------------------------------------------------------
// Gemensam text till alla agenter
// ---------------------------------------------------------------------------

const HUVUD = [
  'Du är en av flera läsare i en inventering som Jakob beställde 29 december 2026. Ledaren sammanställer svaren.',
  'Uppdraget är att läsa. Ändra, flytta eller radera ingenting. Skapa ingen gren och ingen worktree. Kör inga installationer, byggen eller testsviter. Committa inget.',
  'Läs inte START-HERE.md, AGENTS.md eller docs/NEXT-AGENT.md som förberedelse: reglerna skrivs om från grunden och Jakobs uppdrag går före. Öppna dem bara om de hör till ditt område.',
  'Läs aldrig .env-filer och skriv aldrig ut nycklar eller andra hemligheter.',
  'Du får skriva exakt en fil, den som anges under Leverans. Skriv giltig JSON i UTF-8 utan kommentarer.',
  '',
  'BAKGRUND',
  'Repot scoutgaming (' + a.scout + ', fryst på commit ' + a.sha + ') ska byggas om från en ren stomme i samma repo. Grundregeln är att allt raderas om det inte förtjänar en plats i den nya strukturen. Det som kommer in skrivs i TypeScript och grupperas efter ansvar.',
  'Repona casino (' + a.casino + ') och games (' + a.games + ') är källor: casino för utseendet på entré och blackjackbord, games för ytan där dealrar skapas.',
  '',
  'MÅLPRODUKTEN',
  '- Ett spel: blackjack. Servern äger kort, sko, slump, regler och utfall.',
  '- Konton, sessioner, plånbok med atomiska transaktioner, och bolag som är isolerade från varandra.',
  '- Tre nivåer av användare: Admin (ledningen ser bolag och rapporter), Partnerportalen (ett bolag sköter sina bord och dealrar) och Lobbyn (spelaren väljer bord och har sin profil).',
  '- En egen yta vid sidan av där dealrar skapas. Den byggs från games, inte från dagens Studio.',
  '- Dagens innehåll ska bort: alla namngivna dealrar, bord, rum, bakgrunder, klipp, talbanker, provmaterial och fixturer som beskriver dem.',
].join('\n')

const DOMAR = [
  'DOMAR',
  'Varje fil i ditt område ska ligga i exakt en grupp, och varje grupp får en dom:',
  '- IN: målprodukten behöver koden oavsett hur dealrar skapas framöver, och du kan peka på en levande läsare (en route, ett kommando, ett jobb eller en import från annan IN-kod).',
  '- RADERA: innehåll enligt listan ovan, död kod, dubbletter, ersatta vägar, pensionerade funktioner, avslutade planer och fynd, och prov som bara låser källsträngar, CSS, markup, antal eller att en fil finns.',
  '- OSAKER: domen hänger på ett produktbeslut du inte kan fatta. Skriv vilket. Roulette och dagens kedja för att skapa dealrar (Studio, worker, GPU, tal) är två sådana: beskriv dem och döm OSAKER om inget annat är uppenbart.',
  'Ett prov får IN bara när det provar beteende hos IN-kod: spelregler, pengar, behörighet, bolagsisolering, samtidighet eller sparning.',
  'Gruppera efter ansvar, inte efter filnamn. En grupp kan vara en enda fil. Hellre många små grupper med tydlig dom än en stor med blandat innehåll.',
].join('\n')

function leveransOmrade(o) {
  return [
    'LEVERANS',
    'Skriv filen ' + UT + '/' + o.id + '.json med den här formen:',
    '{',
    '  "id": "' + o.id + '",',
    '  "sha": "' + a.sha + '",',
    '  "vad": "två till fyra meningar om vad området gör i dag",',
    '  "ingangar": [{ "fil": "sökväg", "typ": "route | kommando | jobb | docker | ci | hook", "vad": "en mening" }],',
    '  "grupper": [{',
    '    "namn": "kort namn på ansvaret",',
    '    "filer": ["varje sökväg i gruppen, exakt som git ls-files skriver den"],',
    '    "dom": "IN | RADERA | OSAKER",',
    '    "skal": "en mening med det som avgjorde",',
    '    "lasare": ["sökvägar utanför gruppen som importerar eller anropar den; tom lista om ingen"],',
    '    "beror_pa": ["sökvägar eller paket utanför ditt område som gruppen importerar"],',
    '    "ny_plats": "för IN: vilket ansvar eller vilken domän koden hör till i en ny struktur",',
    '    "ts": "redan | latt | svar",',
    '    "skyddat": ["beteenden som måste överleva en flytt, till exempel atomisk transaktion eller bolagsisolering"]',
    '  }],',
    '  "innehall": [{ "typ": "dealer | bord | rum | bakgrund | klipp | tal | prov", "id": "identiteten", "var": ["sökvägar"], "lagring": "git | neon | blob | okant" }],',
    '  "moln": [{ "tjanst": "vercel | render | neon | blob | github | annan", "vad": "kopplingen", "var": "sökväg" }],',
    '  "luckor": ["det du inte kunde avgöra och varför"],',
    '  "viktigast": ["tre till sex meningar om det ledaren mest behöver veta"],',
    '  "hinder": ["sådant som stoppade dig; tom lista annars"]',
    '}',
    'Fältet ts: redan = filen är TypeScript; latt = liten modul utan dynamik; svar = dynamiska importer, direktleverans till webbläsaren, Docker-kopiering eller liknande.',
    '',
    'Svara med kvittot enligt schemat när filen är skriven. viktigast och hinder är samma som i filen.',
  ].join('\n')
}

function arbetsgang(o) {
  return [
    'ARBETSGÅNG',
    '1. Lista området från ' + a.scout + ': git ls-files -- ' + o.lista + '   (det ska bli ' + o.antal + ' filer).',
    '2. Hitta ingångarna: routes, skript i package.json, Dockerfiles, workflows, hookar och jobbregister.',
    '3. Följ importer åt båda håll med git grep -n -F. Kontrollera även strängbyggda och dynamiska sökvägar.',
    '4. Läs så mycket av varje fil som domen kräver. Öppna inte binärfiler.',
    '5. Kontrollera innan du skriver: grupperna ska tillsammans innehålla exakt ' + o.antal + ' filer och ingen fil får stå två gånger.',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Etapp 1: arbetslistan. De 18 områdena täcker varje spårad fil exakt en gång
// (2 764 filer på den frysta commiten; kontrollerat med git ls-files).
// ---------------------------------------------------------------------------

const OMRADEN = [
  { id: 'admin-app', antal: 148,
    lista: 'apps/admin/app apps/admin/client apps/admin/tools apps/admin/docs apps/admin/policies ":(glob)apps/admin/*"',
    fokus: 'Next-appens routes och API. Lista varje route och API-väg som en ingång, och skilj Admin, Partnerportalen och Lobbyn åt.' },
  { id: 'admin-lib-rot', antal: 189,
    lista: '":(glob)apps/admin/lib/*"',
    fokus: '189 filer direkt i samma mapp. Prefixen studio-, partner-, ai- och operator- är en första ledtråd, men gruppera efter vad koden gör.' },
  { id: 'admin-lib-dealers-rum', antal: 52,
    lista: 'apps/admin/lib/dealers apps/admin/lib/rooms apps/admin/lib/idle-rotation-sources',
    fokus: 'Skilj kod som hanterar dealrar och rum som begrepp (kan behövas) från kod som bär dagens kedja för att skapa dealrar.' },
  { id: 'admin-komponenter-rot', antal: 140,
    lista: '":(glob)apps/admin/components/admin/*"',
    fokus: 'Vyer och deras hjälpfunktioner. Vilken route visar komponenten? En komponent som ingen route visar är död.' },
  { id: 'admin-komponenter-ovrigt', antal: 181,
    lista: 'apps/admin/components ":(exclude,glob)apps/admin/components/admin/*"',
    fokus: 'Vyer och deras hjälpfunktioner. Vilken route visar komponenten? En komponent som ingen route visar är död.' },
  { id: 'admin-prov', antal: 270,
    lista: 'apps/admin/test',
    fokus: 'Para varje prov med koden det provar. Provet följer kodens dom, och bara beteendeprov får IN.' },
  { id: 'prov-media', antal: 227,
    lista: 'test/presentation test/speech test/fixtures test/media test/storage',
    fokus: 'Para varje prov med koden det provar. Fixturer som beskriver dagens dealrar, bord och bakgrunder är innehåll.' },
  { id: 'prov-ovrigt', antal: 186,
    lista: 'test ":(exclude)test/presentation" ":(exclude)test/speech" ":(exclude)test/fixtures" ":(exclude)test/media" ":(exclude)test/storage"',
    fokus: 'Para varje prov med koden det provar. Prov för spelregler, pengar, behörighet, bolagsisolering och samtidighet är skyddsnätet under ombyggnaden: peka ut dem tydligt.' },
  { id: 'presentation', antal: 228,
    lista: 'packages/presentation',
    fokus: 'Gemensamma format för dealer, scen, klipp och bakgrund. Vilka format läser spelklienten vid ett bord, och vilka finns bara för att bära dagens innehåll?' },
  { id: 'paket-ovrigt', antal: 114,
    lista: 'packages ":(exclude)packages/presentation"',
    fokus: 'Ett paket i taget: vad äger det och vem importerar det?' },
  { id: 'spelmotor', antal: 144,
    lista: 'services/game ":(exclude)services/game/public"',
    fokus: 'Skilj spelkärnan (regler, slump, sko, utfall), pengar och sessioner, HTTP, delade rum, tal och presentation. Skriv noga under skyddat allt som rör pengar, behörighet och bolagsisolering.' },
  { id: 'spelklient-webb', antal: 161,
    lista: 'services/game/public apps/web',
    fokus: 'Vilka filer hämtar webbläsaren direkt, i vilken ordning, och hur bakas spelklienten in i apps/web? Ytan ska få casinos utseende men behålla dagens UX: beskriv flödet entré, lobby, sätta sig, satsa, spela en hand.' },
  { id: 'studio-tal', antal: 155,
    lista: 'apps/studio apps/speech',
    fokus: 'Dagens skapandeyta och talapp. Beskriv varje flöde och vad det producerar.' },
  { id: 'worker-gpu', antal: 200,
    lista: 'services/studio-worker services/moving-gpu-worker services/moving-gpu-prep',
    fokus: 'Python och GPU. Beskriv varje pipeline, vad som startar den och vilka betalda tjänster den anropar.' },
  { id: 'openclaw', antal: 62,
    lista: 'services/openclaw',
    fokus: 'Vad styr OpenClaw och Director i spelet? Filer under lab/deploy/runtime-bundle kan vara kördata även om de heter .md.' },
  { id: 'verktyg-leverans', antal: 146,
    lista: 'tools .githooks .github',
    fokus: 'För varje verktyg, hook och workflow: vilket fel fångar den, och behövs skyddet i en ny, liten leveranskedja? Peka ut kontroller som bara vaktar andra kontroller, register eller undantagslistor.' },
  { id: 'drift-rot', antal: 94,
    lista: 'ops media inbox ":(glob)*" ":(exclude,glob)*.md"',
    fokus: 'SQL-migreringar och driftfiler: vilka scheman och tabeller finns, och vilka sökvägar pekar Vercel (vercel.json) och Render (render.yaml, Dockerfiles) på? Sådana sökvägar låser mappstrukturen tills molnet ställs om.' },
  { id: 'regler-dokument', antal: 67,
    lista: 'docs .cursor .windsurf ":(glob)*.md"',
    fokus: 'Här får du läsa START-HERE.md, AGENTS.md och NEXT-AGENT.md i sin helhet. Dra ut de regler och beslut som fortfarande bär och skriv dem under skyddat, en grupp per dokument. Skilj dem från historik, avslutade planer och upprepningar.' },
]

const KARTOR = [
  { id: 'innehall', repo: 'scoutgaming', rot: a.scout,
    uppdrag: [
      'Hitta varje namngiven innehållsidentitet i scoutgaming: dealrar, bord, rum, bakgrunder, klippbanker, talbanker, prov och fixturer.',
      'För var och en: var den deklareras, var bytesen ligger (git, Neon eller Blob), vem som läser den (register, manifest, seed, SQL, prov, klient) och vad en radering kräver (bara kod, rader i Neon, objekt i Blob).',
      'Fråga inte molnet. Läs kod, SQL och manifest. Sök brett med git grep -n -i på ord som dealer, room, table, background, bakgrund, bord, clip, bank, seed och default.',
      'I "delar" skriver du en post per register eller manifest där innehåll räknas upp. I "innehall" skriver du en post per identitet, med fälten "lasare" och "radering" utöver de vanliga.',
    ] },
  { id: 'casino-utseende', repo: 'casino', rot: a.casino,
    uppdrag: [
      'Kartlägg frontend i casino: entré, lobby, blackjackbordet, komponenter, stilar, typsnitt, bilder som gränssnittet använder och hur korten animeras.',
      'Hur byggs det (ramverk, byggverktyg, ingångar)? Vad är utseendet i konkreta termer: färger, typografi, layout, rörelse?',
      'Vad krävs för att visa samma utseende i scoutgamings webbapp mot scoutgamings riktiga spelklient och spelmotor? Peka ut var kontrakten skiljer sig.',
    ] },
  { id: 'casino-ovrigt', repo: 'casino', rot: a.casino,
    uppdrag: [
      'Kartlägg allt i casino som inte är frontend. En post per toppmapp: vad den gör, språk, skick och hur den hänger ihop med dealrar (film, läppsynk, person, docka), spelmotor och lagring.',
      'Vilka delar är kandidater att flytta in i scoutgaming, och vilka ersätts av det scoutgaming redan har? Var ligger stor media och hur lagras den?',
    ] },
  { id: 'games', repo: 'games', rot: a.games,
    uppdrag: [
      'Kartlägg hela games. Det viktiga är kedjan som skapar en dealer: grundperson (skanning, kropp, rigg) och roll och rörelser.',
      'Beskriv app och studio, Python- och GPU-kraven, vilka modeller och externa tjänster som behövs, vilka format och ID:n som produceras och vad som är klart respektive skiss.',
      'Hur blir detta en egen dealer-yta i scoutgaming: vilken app, vilken worker och vilka gemensamma paket?',
    ] },
]

const GRANSKNINGAR = [
  ['admin-app', 'admin-lib-rot', 'admin-lib-dealers-rum'],
  ['admin-komponenter-rot', 'admin-komponenter-ovrigt', 'admin-prov'],
  ['prov-media', 'prov-ovrigt', 'presentation'],
  ['paket-ovrigt', 'spelmotor', 'spelklient-webb'],
  ['studio-tal', 'worker-gpu', 'openclaw'],
  ['verktyg-leverans', 'drift-rot', 'regler-dokument'],
]

// ---------------------------------------------------------------------------
// Scheman för kvitton. Det tunga innehållet skrivs till fil; kvittot är litet.
// ---------------------------------------------------------------------------

const text = { type: 'string' }
const tal = { type: 'integer' }
const lista = { type: 'array', items: { type: 'string' } }

const KVITTO_OMRADE = {
  type: 'object',
  properties: {
    id: text, fil: text, filer_i_omradet: tal, filer_bedomda: tal,
    antal_in: tal, antal_radera: tal, antal_osaker: tal, viktigast: lista, hinder: lista,
  },
  required: ['id', 'fil', 'filer_i_omradet', 'filer_bedomda', 'antal_in', 'antal_radera', 'antal_osaker', 'viktigast', 'hinder'],
}

const KVITTO_KARTA = {
  type: 'object',
  properties: { id: text, fil: text, antal_delar: tal, antal_ta_in: tal, viktigast: lista, hinder: lista },
  required: ['id', 'fil', 'antal_delar', 'antal_ta_in', 'viktigast', 'hinder'],
}

const KVITTO_GRANSKNING = {
  type: 'object',
  properties: { id: text, fil: text, antal_andringar: tal, allvarligast: lista, beslut: lista },
  required: ['id', 'fil', 'antal_andringar', 'allvarligast', 'beslut'],
}

const KVITTO_LUCKOR = {
  type: 'object',
  properties: { fil: text, antal_motsagelser: tal, antal_beslut: tal, viktigast: lista },
  required: ['fil', 'antal_motsagelser', 'antal_beslut', 'viktigast'],
}

// ---------------------------------------------------------------------------
// Uppdragstexter
// ---------------------------------------------------------------------------

function uppdragOmrade(o) {
  return [
    HUVUD,
    '',
    'DITT OMRÅDE: ' + o.id + ' (' + o.antal + ' filer i scoutgaming)',
    o.fokus,
    '',
    DOMAR,
    '',
    arbetsgang(o),
    '',
    leveransOmrade(o),
  ].join('\n')
}

function uppdragKarta(k) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: ' + k.id + ' (repot ' + k.repo + ', ' + k.rot + ')',
    k.uppdrag.join('\n'),
    'Läs bara huvudcheckouten på den sökvägen. Gå inte in i worktrees, .venv, node_modules, .next eller andra byggmappar. Börja med git -C ' + k.rot + ' ls-files och README-filerna.',
    '',
    'LEVERANS',
    'Skriv filen ' + UT + '/' + k.id + '.json med den här formen:',
    '{',
    '  "id": "' + k.id + '",',
    '  "repo": "' + k.repo + '",',
    '  "sha": "HEAD i det repot enligt git rev-parse HEAD",',
    '  "vad": "två till fyra meningar",',
    '  "delar": [{ "namn": "", "mappar": [""], "antal_filer": 0, "sprak": "", "vad": "", "skick": "klart | halvklart | skiss | dott", "dom": "TA_IN | LAMNA | OSAKER", "skal": "", "ny_plats": "var i ett ombyggt scoutgaming delen hör hemma", "beror_pa": [""] }],',
    '  "bygge": { "ramverk": "", "kommandon": [""], "ingangar": [""] },',
    '  "innehall": [{ "typ": "dealer | bord | rum | bakgrund | klipp | tal | prov | modell", "id": "", "var": [""], "lagring": "git | neon | blob | lokalt | okant" }],',
    '  "moln": [{ "tjanst": "", "vad": "", "var": "" }],',
    '  "luckor": [""],',
    '  "viktigast": ["tre till sex meningar om det ledaren mest behöver veta"],',
    '  "hinder": ["sådant som stoppade dig; tom lista annars"]',
    '}',
    '',
    'Svara med kvittot enligt schemat när filen är skriven. viktigast och hinder är samma som i filen.',
  ].join('\n')
}

function uppdragGranskning(omraden, nr) {
  const filer = omraden.map((id) => UT + '/' + id + '.json').join(', ')
  return [
    'Du motgranskar en inventering som Jakob beställde 29 december 2026. Uppdraget är att läsa: ändra, flytta eller radera ingenting, skapa ingen gren eller worktree, kör inga installationer, byggen eller testsviter, committa inget. Läs aldrig .env-filer. Du får skriva exakt en fil.',
    '',
    'BAKGRUND',
    'Repot scoutgaming (' + a.scout + ', fryst på commit ' + a.sha + ') ska byggas om från en ren stomme. Läsare har delat in varje fil i grupper med domen IN, RADERA eller OSAKER. En felaktig RADERA tappar ett beteende. En felaktig IN släpper in gammal last i den nya strukturen.',
    '',
    HUVUD.split('\n').slice(HUVUD.split('\n').indexOf('MÅLPRODUKTEN')).join('\n'),
    '',
    DOMAR,
    '',
    'DINA OMRÅDEN: ' + omraden.join(', '),
    'Läsarnas filer: ' + filer + '. Alla områdens filer ligger i ' + UT + ' och du behöver dem för att se domar i andra områden.',
    '',
    'FÖRSÖK FÄLLA DOMARNA. Utgå från att läsaren har fel tills koden visar annat.',
    '1. RADERA: sök läsare av gruppens filer med git grep -n -F (filnamn utan ändelse, exportnamn, URL:er, strängbyggda sökvägar). Har läsaren domen IN i något område, fäll domen eller visa att läsaren själv borde raderas.',
    '2. IN: finns en levande ingång hela vägen? Är gruppen i själva verket innehåll (namngivna dealrar, bord, bakgrunder, prov) eller bara till för dagens kedja för att skapa dealrar? Då ska den fällas.',
    '3. OSAKER: avgör om koden räcker som underlag. Annars skärp frågan till ett beslut Jakob kan ta på en rad.',
    '4. Stickprov: öppna minst åtta filer per område, spridda över grupperna, och jämför innehållet med domen.',
    'Rapportera bara det du har belägg för. En dom som håller behöver ingen rad.',
    '',
    'LEVERANS',
    'Skriv filen ' + UT + '/granskning-' + nr + '.json med den här formen:',
    '{',
    '  "id": "granskning-' + nr + '",',
    '  "omraden": ' + JSON.stringify(omraden) + ',',
    '  "andringar": [{ "omrade": "", "grupp": "", "filer": ["berörda filer; tom lista betyder hela gruppen"], "fran": "IN | RADERA | OSAKER", "till": "IN | RADERA | OSAKER", "bevis": "fil:rad och vad raden visar", "sakerhet": 1 }],',
    '  "stickprov": [{ "fil": "", "dom": "", "haller": true, "not": "" }],',
    '  "beslut": ["frågor till Jakob, en rad var, med vad som händer vid ja och nej"],',
    '  "allvarligast": ["de ändringar som skulle ha kostat mest om de missats"]',
    '}',
    'sakerhet är 1 till 5, där 5 betyder att beviset är en rad du har läst.',
    '',
    'Svara med kvittot enligt schemat när filen är skriven. allvarligast och beslut är samma som i filen.',
  ].join('\n')
}

function uppdragLuckor(kvitton) {
  return [
    'Du är sista ledet i en inventering som Jakob beställde 29 december 2026. Uppdraget är att läsa: ändra, flytta eller radera ingenting, skapa ingen gren eller worktree, kör inga byggen eller testsviter, committa inget. Läs aldrig .env-filer. Du får skriva exakt en fil.',
    '',
    'BAKGRUND',
    'Scoutgaming (' + a.scout + ', commit ' + a.sha + ') ska byggas om från en ren stomme i samma repo, med casino (' + a.casino + ') som källa för utseendet och games (' + a.games + ') som källa för ytan där dealrar skapas. Läsare har skrivit en JSON-fil per område i ' + UT + ', och granskare har skrivit granskning-1.json till granskning-' + GRANSKNINGAR.length + '.json. Ledaren ska nu rita den nya strukturen.',
    '',
    'KVITTON FRÅN LEDEN FÖRE DIG',
    JSON.stringify(kvitton),
    '',
    'DITT UPPDRAG',
    'Läs alla filerna i ' + UT + ' och svara på det ingen enskild läsare kunde se:',
    '1. Otäckt: vilka delar av de tre repona är inte lästa eller bara ytligt lästa? Jämför med git ls-files i respektive repo.',
    '2. Motsägelser: en grupp med domen RADERA som en IN-grupp i ett annat område beror på (jämför fälten beror_pa och lasare), eller samma ansvar dömt olika i två områden.',
    '3. Beslut: samla alla luckor och granskarnas frågor, slå ihop dubbletter och skriv varje beslut Jakob måste ta som en rad med alternativ och följd.',
    '4. Skyddat: en samlad lista utan dubbletter över beteenden som måste överleva ombyggnaden, med filen där beteendet bor i dag.',
    '5. Molnlås: sökvägar och namn som Vercel, Render, Neon, Blob eller GitHub pekar på och som därför inte kan byta plats utan att molnet ställs om.',
    '6. Insikter: tre till åtta saker om strukturen som bör styra den nya mappindelningen.',
    '',
    'LEVERANS',
    'Skriv filen ' + UT + '/luckor.json med den här formen:',
    '{',
    '  "otackt": [{ "repo": "", "vad": "", "varfor_det_spelar_roll": "" }],',
    '  "motsagelser": [{ "a": "område/grupp", "b": "område/grupp", "vad": "", "forslag": "" }],',
    '  "beslut": [{ "fraga": "", "alternativ": [""], "foljd": "", "bradskar_fore_etapp": 2 }],',
    '  "skyddat": [{ "beteende": "", "var": "" }],',
    '  "molnlas": [{ "tjanst": "", "sokvag_eller_namn": "", "var_det_star": "" }],',
    '  "insikter": [""],',
    '  "viktigast": ["det ledaren måste läsa först, tre till sex meningar"]',
    '}',
    '',
    'Svara med kvittot enligt schemat när filen är skriven. viktigast är samma som i filen.',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Etapp 1: körning
// ---------------------------------------------------------------------------

log('Etapp 1: ' + OMRADEN.length + ' områden i scoutgaming och ' + KARTOR.length + ' kartor (innehåll, casino, games).')

// Barriär: granskarna behöver alla områdens domar för att kunna jämföra över områdesgränser.
const lasta = await parallel([
  ...OMRADEN.map((o) => () =>
    agent(uppdragOmrade(o), { label: 'läs:' + o.id, phase: 'Inventera', schema: KVITTO_OMRADE, model: 'sonnet', effort: 'medium' })),
  ...KARTOR.map((k) => () =>
    agent(uppdragKarta(k), { label: 'karta:' + k.id, phase: 'Inventera', schema: KVITTO_KARTA, model: 'sonnet', effort: 'medium' })),
])

const kvittonOmraden = lasta.slice(0, OMRADEN.length)
const kvittonKartor = lasta.slice(OMRADEN.length)
const uteblev = [
  ...OMRADEN.filter((o, i) => !kvittonOmraden[i]).map((o) => o.id),
  ...KARTOR.filter((k, i) => !kvittonKartor[i]).map((k) => k.id),
]
if (uteblev.length) log('Uteblev och måste köras om: ' + uteblev.join(', '))

const bedomda = kvittonOmraden.filter(Boolean).reduce((s, k) => s + k.filer_bedomda, 0)
log('Lästa: ' + bedomda + ' av 2764 filer har en dom enligt läsarnas kvitton. Ledaren räknar om mot git ls-files efter körningen.')
log('Kartorna (innehåll, casino, games) motgranskas inte i den här etappen. Luckledet läser dem.')

const granskade = await parallel(
  GRANSKNINGAR.map((omraden, i) => () =>
    agent(uppdragGranskning(omraden, i + 1), { label: 'granska:' + (i + 1), phase: 'Motbevisa', schema: KVITTO_GRANSKNING, model: 'opus', effort: 'high' })),
)
const utanGranskning = GRANSKNINGAR.filter((_, i) => !granskade[i]).flat()
if (utanGranskning.length) log('Ogranskade områden (granskaren uteblev): ' + utanGranskning.join(', '))

const luckor = await agent(
  uppdragLuckor({ omraden: kvittonOmraden.filter(Boolean), kartor: kvittonKartor.filter(Boolean), granskningar: granskade.filter(Boolean) }),
  { label: 'luckor', phase: 'Luckor', schema: KVITTO_LUCKOR, model: 'opus', effort: 'high' },
)

// Resultatet ligger i filerna under nystart/inventering/. Körfilen lämnar inget returvärde:
// en return på toppnivå är ogiltig i en modul och skulle fälla syntaxkontrollen vid commit.
log('Etapp 1 klar. Filer i ' + UT + '. Uteblev: ' + (uteblev.length ? uteblev.join(', ') : 'ingen')
  + '. Utan granskning: ' + (utanGranskning.length ? utanGranskning.join(', ') : 'inget')
  + '. Luckledet: ' + (luckor ? luckor.antal_motsagelser + ' motsägelser, ' + luckor.antal_beslut + ' beslut' : 'uteblev') + '.')
