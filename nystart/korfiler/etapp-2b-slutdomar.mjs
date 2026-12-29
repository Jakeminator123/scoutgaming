export const meta = {
  name: 'scoutgaming-nystart',
  description: 'Nystart av scoutgaming, etappvis. Etapp 2b: slutdom för varje osäker fil, ett område per agent, och en motläsare per område.',
  phases: [
    { title: 'Slutdomar', detail: 'en agent per område avgör varje osäker fil och säger hur varje fil som ska in tas om hand', model: 'opus' },
    { title: 'Motläsning', detail: 'en motläsare per område försöker fälla de farligaste domarna', model: 'opus' },
  ],
}

// Körfilen för nystarten. Protokollet i PROTOKOLL.md säger vilken etapp som gäller.
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/etapp-2b-slutdomar.mjs', args: { etapp, scout, casino, games, nystart, sha } }).
// scout, casino och games är absoluta sökvägar till huvudcheckouterna på den dator som kör.
// nystart är mappen nystart/ i den arbetskopia som etappen committas från.
// sha är den commit i scoutgaming som inventeringen gäller.
//
// Före körningen: node nystart/importkoll.mjs <scout>, som skriver läget per område till slutdomar/lage/.
// Lägesfilerna skrivs om varje gång importkontrollen körs. De som ligger i Git visar därför läget efter
// slutdomarna, inte det läge agenterna läste.
// Efter körningen: node nystart/sammanstall.mjs <sha>, som räknar om domarna.
//
// Filen är vanlig JavaScript eftersom Workflow-verktyget kräver det. Den raderas med mappen i etapp 8.
// Varje steg har sin egen körfil i den här mappen. Protokollet säger vilken som gäller.

const a = args || {}
for (const k of ['etapp', 'scout', 'casino', 'games', 'nystart', 'sha']) {
  if (!a[k]) throw new Error('args.' + k + ' saknas')
}
if (a.etapp !== '2b') {
  throw new Error('Körfilen har etapp 2b inlagd. Protokollet säger vilken etapp som gäller.')
}

const INV = a.nystart + '/inventering'
const MAL = a.nystart + '/malbild'
const UT = a.nystart + '/slutdomar'

const HUVUD = [
  'Du arbetar i etapp 2 av en ombyggnad som Jakob beställde 29 december 2026: repot scoutgaming byggs om från en ren stomme i samma repo. I etapp 1 fick varje spårad fil en dom: IN, RADERA eller OSAKER. Nu ska varje osäker fil få sin slutdom, och varje raderingsdom prövas en sista gång innan något raderas.',
  'Uppdraget är att läsa och döma. Ändra, flytta eller radera ingenting utanför din egen leveransfil. Skapa ingen gren och ingen worktree. Kör inga installationer, byggen eller testsviter. Committa inget. Starta ingenting som kostar pengar. Du får köra små läsande kommandon (git grep, git show, node för att läsa en JSON-fil).',
  'Läs aldrig .env-filer och skriv aldrig ut nycklar eller andra hemligheter. Namn på miljövariabler går bra.',
  'Dagens AGENTS.md, START-HERE.md och docs/ beskriver det gamla och skrivs om från grunden. Följ dem inte som regler; besluten nedan går före.',
  '',
  'Var saker ligger:',
  '- Scoutgaming, koden som döms. Läs den i ' + a.scout + ' (står på commit ' + a.sha + ' plus mappen nystart/).',
  '- Inventeringen: ' + INV + '/<område>.json (grupper med skäl, läsare, beroenden och skyddade beteenden), domar.json (dom per fil efter motgranskning), luckor.json (motsägelser, skyddade beteenden, molnlås), granskning-1.json till granskning-6.json.',
  '- Läget per område, uträknat med maskin: ' + UT + '/lage/<område>.json. Varje fil har sin dom, och där det gäller: lases_av_in (filer med domen IN som importerar den) och importerar_ej_in (filer utan domen IN som den importerar). Bara statiska importer hittas; sökvägar som byggs i körning, SQL, arbetsflöden, Dockerfiler och konfiguration måste du läsa själv.',
  '- Underlagen till målbilden: ' + MAL + '/skyddsnat.md (vilka prov som bärs över), datamodell.md (vilka tabeller som går in), studio-kontrakt.md, ts-kedja-ci.md, frysning.md, och de tre förslagen till mappträd.',
  '- Casino (' + a.casino + ') och games (' + a.games + ') är källor till det nya och döms inte här.',
  '',
  'Besluten som avgör domarna. De första är Jakobs egna; de senare är ledarens val som Jakob har godtagit eller inte sagt emot.',
  ' 1. Produkten: vid inloggning väljer man chef eller utvecklare. Chefen ser ekonomi och översikter över spelbolagen. Utvecklaren styr studion. Ett spelbolag loggar in och publicerar ett spel för sina spelare. Spelaren går entré, lobby, bord.',
  ' 2. Dagens dealerkedja raderas helt: filmade klipp, Runway, jobbworkern, klippkartan, filmbankerna, lagerpaketen för film, GPU-arbetarna, allt som väljer, mäter, skär eller spelar upp film. Dealern blir en 3D-docka (GLB) som visas i spelarens webbläsare, byggd i en ny studio från games och casino.',
  ' 3. Tal, läppsynk och AI-dealerchatt är inte med: OpenClaw, Director, talbank, repliker, röster. Det delade bordets realtidskanal, som i dag ligger i apps/speech, behålls.',
  ' 4. Blackjack först. Solobordet raderas; delat bord är enda flödet. Roulette har plats i strukturen men ingen kod i första stommen.',
  ' 5. Ett publicerat spel sparas som egna versioner i databasen (scenversion, spel, spelversion). Dagens paketkedja med frysta paket per bolag raderas helt, liksom godkännandeflödet där Scout släpper varje paket.',
  ' 6. Inte med i första stommen: bolagens API-nycklar, startlänkar och demolänkar, bordsmusik, valutabyte, bolagets eget tema, spelarens val av bakgrund, betald AI-generering av bakgrunder, previewmiljön, design-preview.',
  ' 7. Ny, tom databas med ett rent grundschema. Dagens migreringar, engångsskript och städskript för databasen raderas; grundschemat skrivs nytt ur datamodell.md. Neon och Blob töms.',
  ' 8. Alla dagens dealrar, bord, bakgrunder och andra mediefiler raderas. Kortbaksida och kortbilder som spelbordet behöver får vara kvar om de har en levande läsare.',
  ' 9. Nästan alla prov och hela CI görs om. Kvar blir skyddsnätet: prov för spelregler, pengar, behörighet, bolagsisolering, samtidighet och sparning. skyddsnat.md säger vilka. Ett prov som bärs över får domen IN med sättet flytta eller bind_om. Ett prov vars krav ska skrivas i ett nytt prov får RADERA, med kravet i skälet.',
  '10. Alla regler och dokument skrivs om från grunden: AGENTS.md, START-HERE.md, docs/, IDE-regler, systemkartan, kretsloppet, miljöregistret. De får RADERA om inte en fil bär ett faktum som inte finns någon annanstans (till exempel ett tjänste-id); säg då vilket faktum.',
  '11. TypeScript är standard. Fyra knutfiler skrivs på nytt: services/game/server.mjs, apps/admin/lib/studio-native-runtime.mjs, packages/studio-registry/server/repository.mjs och packages/operators/server/operator-store.mjs. packages/presentation ersätts av smala kontrakt för spelhändelse, scen och publicerat spel.',
  '12. UX från scoutgaming behålls, utseendet hämtas från casino. Entré, lobby och spelbord hamnar i samma webbapp. En sida eller komponent får IN om dess flöde ska finnas i målprodukten (inloggning, rollval, lobby, spelbordets klient, bolagets yta, chefens översikt), även om utseendet byts.',
  '',
  'Vad domarna betyder:',
  '- IN: beteendet ska finnas i den nya stommen och den här filen är källan till det. Ange sättet: flytta (går in nästan ordagrant och skrivs sedan om till TypeScript), bind_om (går in, men importer, fixturer eller anrop mot sådant som raderas måste bytas först) eller skriv_om (ny kod skrivs; den gamla filen är bara facit för beteendet).',
  '- RADERA: ingenting i den nya stommen kommer från filen.',
  '- OSAKER får inte finnas kvar. Går en fil verkligen inte att avgöra utan Jakob skriver du frågan under fragor och väljer ändå den dom du tror mest på.',
  'Standard är att radera. Tveka inte, men radera aldrig något som bär ett skyddat beteende utan att säga var beteendet tar vägen.',
  '',
  'Så skriver du: svenska, enkla ord. Skälen ska vara en mening med belägg (sökväg och rad där det behövs). Hitta inte på filer: varje sökväg du skriver ska finnas i lägesfilen.',
].join('\n')

const OMRADEN = [
  { id: 'admin-app', effort: 'high' },
  { id: 'admin-komponenter-ovrigt', effort: 'high' },
  { id: 'admin-komponenter-rot', effort: 'high' },
  { id: 'admin-lib-dealers-rum', effort: 'high' },
  { id: 'admin-lib-rot', effort: 'xhigh' },
  { id: 'admin-prov', effort: 'high' },
  { id: 'drift-rot', effort: 'high' },
  { id: 'openclaw', effort: 'high' },
  { id: 'paket-ovrigt', effort: 'xhigh' },
  { id: 'presentation', effort: 'high' },
  { id: 'prov-media', effort: 'high' },
  { id: 'prov-ovrigt', effort: 'xhigh' },
  { id: 'regler-dokument', effort: 'high' },
  { id: 'spelklient-webb', effort: 'high' },
  { id: 'spelmotor', effort: 'xhigh' },
  { id: 'studio-tal', effort: 'high' },
  { id: 'verktyg-leverans', effort: 'high' },
  { id: 'worker-gpu', effort: 'high' },
]

const FORMAT = [
  'Filens format (JSON, inget annat i filen):',
  '{',
  '  "id": "<område>",',
  '  "andringar": [ { "grupp": "<gruppens namn exakt som i lägesfilen>", "filer": [], "fran": "OSAKER", "till": "IN" eller "RADERA", "skal": "en mening" } ],',
  '  "in_satt": [ { "grupp": "<gruppens namn>", "filer": [], "satt": "flytta" eller "bind_om" eller "skriv_om", "krav": "vad som måste överleva, en mening", "hinder": "vad som måste bytas eller klippas först, eller tom text" } ],',
  '  "radera_med_lasare": [ { "fil": "<sökväg>", "lasare": ["<IN-fil som läser den>"], "losning": "vad som händer med läsaren" } ],',
  '  "fragor": [ "bara det som verkligen kräver Jakob" ],',
  '  "viktigast": [ "tre till sex meningar som ledaren måste se" ]',
  '}',
  'Regler för formatet:',
  '- "fran" är filens dom i lägesfilen, "till" din slutdom. Ta med en ändring för varje fil som är OSAKER, och för varje fil där du ändrar IN till RADERA eller RADERA till IN.',
  '- Tom lista i "filer" betyder alla filer i gruppen som i lägesfilen har domen "fran". Har gruppen blandade slutdomar skriver du en post med tom lista för huvuddelen och en post med uttryckliga sökvägar för undantagen; posten med sökvägar går före.',
  '- "in_satt" ska täcka varje fil som har slutdomen IN, också de som var IN från början. Tom lista i "filer" betyder alla filer i gruppen som har slutdomen IN.',
  '- "radera_med_lasare" ska ha en post för varje fil med slutdomen RADERA som läses av en fil med slutdomen IN, enligt lases_av_in eller din egen läsning.',
]

function uppdragOmrade(o) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: sätt slutdom på området ' + o.id + '.',
    'Börja med ' + UT + '/lage/' + o.id + '.json och ' + INV + '/' + o.id + '.json. Gå igenom varje grupp:',
    '1. Varje fil som är OSAKER får IN eller RADERA. Besluten ovan avgör de flesta. Där de inte räcker öppnar du filen och ser vem som läser den.',
    '2. Varje fil som är RADERA och har lases_av_in: avgör om läsaren också ska raderas, om läsaren ska bindas om, eller om raderingsdomen är fel och ska bli IN. En raderingsdom som kom genom ett gruppbeslut utan egen läsning är inte bevisad; pröva den.',
    '3. Varje fil som är IN: stämmer det fortfarande efter besluten ovan? En IN-fil vars enda uppgift hör till film, tal, solobordet, paketkedjan eller något annat som raderas ska bli RADERA. Ange sättet för dem som blir kvar, och säg under hinder vad som måste klippas (importerar_ej_in visar var).',
    '4. Leta efter läsare som maskinen inte ser: sökvägar i text, Dockerfiler, arbetsflöden, package.json-skript, SQL och konfiguration.',
    '',
    'Leverans: skriv ' + UT + '/' + o.id + '.json.',
    ...FORMAT,
    '',
    'Kontrollera innan du svarar: läs din fil igen och räkna. Varje fil som är OSAKER i lägesfilen ska träffas av en ändring, och varje gruppnamn och sökväg ska finnas i lägesfilen.',
    'Svara sedan med kvittot.',
  ].join('\n')
}

const KVITTO = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string', description: 'absolut sökväg till filen du skrev' },
    osakra_fore: { type: 'number', description: 'antal filer som var OSAKER i lägesfilen' },
    till_in: { type: 'number' },
    till_radera: { type: 'number' },
    in_totalt: { type: 'number', description: 'antal filer med slutdomen IN i området' },
    fragor: { type: 'array', items: { type: 'string' } },
    viktigast: { type: 'array', items: { type: 'string' } },
    hinder: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'fil', 'osakra_fore', 'till_in', 'till_radera', 'in_totalt', 'fragor', 'viktigast', 'hinder'],
}

function uppdragMotlasare(o) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: du är motläsare för området ' + o.id + '. En annan agent har just satt slutdomar i ' + UT + '/' + o.id + '.json. Försök fälla dem. Du har inte sett hur den agenten resonerade, bara resultatet.',
    'Läs slutdomarna, lägesfilen ' + UT + '/lage/' + o.id + '.json och koden. Välj de 15 till 25 domar där ett fel kostar mest, i den här ordningen:',
    '1. RADERA på en fil som läses av något som blir IN, eller som bär ett skyddat beteende enligt luckor.json (pengar, regler, behörighet, bolagsisolering, samtidighet, sparning).',
    '2. RADERA som kom genom en post med tom fillista, alltså ett gruppbeslut. Öppna minst fem sådana filer och se om någon skiljer sig från gruppen.',
    '3. IN med sättet flytta där filen i själva verket importerar sådant som raderas, och IN på filer vars uppgift hör till film, tal, solobordet eller paketkedjan.',
    '4. Fel i formatet: en fil som fortfarande är OSAKER, ett gruppnamn eller en sökväg som inte finns i lägesfilen, en IN-fil utan post i in_satt.',
    'Är du osäker på om en dom håller, säg att den inte håller och skriv varför. Ändra inte agentens fil.',
    '',
    'Leverans: skriv ' + UT + '/kontroll-' + o.id + '.json:',
    '{',
    '  "id": "kontroll-' + o.id + '",',
    '  "omrade": "' + o.id + '",',
    '  "provade": [ { "fil": "<sökväg>", "slutdom": "IN eller RADERA", "haller": true eller false, "bevis": "sökväg och rad" } ],',
    '  "andringar": [ { "grupp": "<gruppens namn>", "filer": ["<sökväg>"], "fran": "<agentens slutdom>", "till": "<din dom>", "skal": "en mening med belägg" } ],',
    '  "satt_andringar": [ { "filer": ["<sökväg>"], "satt": "flytta, bind_om eller skriv_om", "skal": "en mening" } ],',
    '  "formatfel": [ "…" ],',
    '  "allvarligast": [ "de tre fynd ledaren måste se" ]',
    '}',
    'I dina ändringar ska "filer" alltid vara uttryckliga sökvägar, aldrig en tom lista.',
    'Svara sedan med kvittot.',
  ].join('\n')
}

const KVITTO_KONTROLL = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string' },
    provade: { type: 'number' },
    holl_inte: { type: 'number' },
    andrade_filer: { type: 'number' },
    formatfel: { type: 'number' },
    allvarligast: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'fil', 'provade', 'holl_inte', 'andrade_filer', 'formatfel', 'allvarligast'],
}

log('Etapp 2b: ' + OMRADEN.length + ' områden får slutdom, vart och ett med egen motläsare. Resultatet skrivs till ' + UT)

const resultat = await pipeline(
  OMRADEN,
  (o) => agent(uppdragOmrade(o), { label: 'slutdom:' + o.id, phase: 'Slutdomar', schema: KVITTO, model: 'opus', effort: o.effort }),
  (kvitto, o) =>
    agent(uppdragMotlasare(o), { label: 'motläsning:' + o.id, phase: 'Motläsning', schema: KVITTO_KONTROLL, model: 'opus', effort: 'high' }).then(
      (k) => ({ omrade: o.id, kvitto, kontroll: k }),
      (e) => ({ omrade: o.id, kvitto, kontroll: null, fel: e.message }),
    ),
)

const klara = resultat.filter(Boolean)
const utan = OMRADEN.filter((o) => !klara.some((r) => r.omrade === o.id)).map((o) => o.id)
const utanKontroll = klara.filter((r) => !r.kontroll).map((r) => r.omrade)
let tillIn = 0
let tillRadera = 0
let hollInte = 0
let provade = 0
for (const r of klara) {
  tillIn += r.kvitto.till_in || 0
  tillRadera += r.kvitto.till_radera || 0
  if (r.kontroll) {
    hollInte += r.kontroll.holl_inte || 0
    provade += r.kontroll.provade || 0
  }
}
if (utan.length) log('Områden utan slutdom, måste köras om: ' + utan.join(', '))
if (utanKontroll.length) log('Områden utan motläsning: ' + utanKontroll.join(', '))
log('Klart: ' + klara.length + ' av ' + OMRADEN.length + ' områden. Osäkra till IN ' + tillIn + ', till RADERA ' + tillRadera + '. Motläsarna prövade ' + provade + ' domar, ' + hollInte + ' höll inte. Ledaren kör nu sammanstall.mjs.')
