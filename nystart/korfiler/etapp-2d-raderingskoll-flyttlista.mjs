export const meta = {
  name: 'scoutgaming-nystart-2d',
  description: 'Nystart etapp 2d: pröva varje raderingsdom som bara är ett gruppbeslut, låt domare avgöra de som inte höll, och skriv flyttlistan för de 500 filer som bärs över.',
  phases: [
    { title: 'Raderingskontroll', detail: 'en agent per omgång öppnar varje fil som raderas genom ett gruppbeslut', model: 'opus' },
    { title: 'Flyttlista', detail: 'en agent per uppdrag säger ny plats, etapp och steg för varje fil som bärs över', model: 'opus' },
    { title: 'Domare', detail: 'domare försöker fälla varje påstående om att en raderingsdom inte håller', model: 'opus' },
  ],
}

// Etapp 2d. Två saker som den fristående granskningen av etapp 2 bad om innan något raderas:
//   1. Raderingskontroll: 1 484 av 2 264 raderingsdomar gällde en hel grupp, och ingen hade öppnat filen.
//   2. Flyttlista: var hamnar var och en av de 500 filer som bärs över, och i vilket steg.
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/etapp-2d-raderingskoll-flyttlista.mjs',
//   args: { rot, sha, omgangar, uppdrag } }).
// rot är arbetskopian som etappen committas från (koden på sha plus mappen nystart/).
// omgangar är listan [{ id, omrade, antal }] ur nystart/slutdomar/omgangar.json.
// uppdrag är listan [{ id, antal }] ur nystart/flyttlista/uppdrag.json.
//
// Före körningen: node nystart/sparkoll.mjs --omgangar och node nystart/flyttkoll.mjs --uppdrag.
// Efter körningen: node nystart/sparkoll.mjs och node nystart/flyttkoll.mjs.
// Skriptet kan inte läsa filer, så listorna skickas in som id och antal. Agenterna läser själva filerna.

const a = args || {}
for (const k of ['rot', 'sha', 'omgangar', 'uppdrag']) {
  if (!a[k]) throw new Error('args.' + k + ' saknas')
}
const NY = a.rot + '/nystart'
const KOLL = NY + '/slutdomar/raderingskoll'
const FLYTT = NY + '/flyttlista'

const HUVUD = [
  'Du arbetar i etapp 2 av en ombyggnad som Jakob beställde 29 december 2026: repot scoutgaming byggs om från en ren stomme i samma repo. Målbilden är skriven och står i ' + NY + '/MALBILD.md. Den går före allt annat i mappen.',
  'Etapp 3 raderar alla 2 764 filer från main och lägger in en tom stomme. De 500 filer som har domen IN hämtas sedan ur historiken, en del i taget, till det nya trädet. En fil med domen RADERA hämtas aldrig. Koden finns kvar i historiken, så det som kan gå förlorat är inte filen utan kunskapen om att ett beteende fanns.',
  'Uppdraget är att läsa och döma. Ändra, flytta eller radera ingenting utanför din egen leveransfil. Skapa ingen gren och ingen worktree. Kör inga installationer, byggen eller testsviter. Committa inget. Starta ingenting som kostar pengar. Du får köra små läsande kommandon (git grep, git show, node för att läsa en JSON-fil).',
  'Läs aldrig .env-filer och skriv aldrig ut nycklar eller andra hemligheter. Skriv aldrig namn på verkliga personer. Repot är publikt.',
  'Dagens AGENTS.md, START-HERE.md och docs/ beskriver det gamla och skrivs om från grunden. Följ dem inte som regler.',
  '',
  'Var saker ligger:',
  '- Koden som döms: ' + a.rot + ' (commit ' + a.sha + ' plus mappen nystart/).',
  '- Målbilden: ' + NY + '/MALBILD.md. Trädet står i avsnitt 2, gränsreglerna i avsnitt 4, var produkten bor i avsnitt 5, databasen i avsnitt 7, studion i avsnitt 8, skyddsnätet i avsnitt 10 och flyttordningen med etapper och steg i avsnitt 12.',
  '- Domen per fil: ' + NY + '/inventering/domar.json (fältet domar: sökväg, område, grupp, dom, och sättet för filer med domen IN).',
  '- Varför gruppen fick sin dom: ' + NY + '/inventering/<område>.json (grupper med skäl), ' + NY + '/slutdomar/<område>.json (slutdomar med in_satt, krav och hinder) och ' + NY + '/slutdomar/kontroll-<område>.json (motläsarens prövning).',
  '- Kraven som ska överleva: ' + NY + '/malbild/skyddsnat.md. Tabellerna: ' + NY + '/malbild/datamodell.md. Vem som importerar vem: ' + NY + '/inventering/importer.json.',
  '',
  'Det här är inte med i den nya produkten, enligt Jakobs beslut: filmade dealrar och allt som väljer, mäter, skär eller spelar upp film; Runway, jobbworkern för film, klippkartan, filmbankerna och GPU-arbetarna; tal, läppsynk och AI-dealerchatt (OpenClaw, Director, talbank, repliker, röster); solobordet och roulette; paketkedjan med frysta paket och Scouts godkännande av varje paket; bolagens API-nycklar, startlänkar och demolänkar; bordsmusik, valutabyte, bolagets eget tema, spelarens val av bakgrund, betalda AI-bakgrunder, previewmiljön och design-preview; dagens migreringar, engångsskript och städskript för databasen; alla dagens dealrar, bord, bakgrunder och mediefiler; dagens regler och dokument; dagens CI.',
  'Det här ska finnas: blackjack vid delat bord med en dealer i 3D i webbläsaren; spelregler, sko, slump, plånbok, avräkning och revisionskedja; inloggning för Scout, bolag och spelare, med rollval chef eller utvecklare; bolag, medlemmar, behörighet och journal; publicering av spel som rader i databasen; lobby och spelbordets klient; chefens ekonomi; realtidskanalen; en studio i fem steg som bygger en docka, rörelser och en scen; en jobbkö där ett betalt jobb bara startas en gång. Scouts spelare får spela hos alla bolag, och ett annat bolags spelare bara hos sitt eget.',
  '',
  'Så skriver du: svenska, enkla ord, korta meningar. Belägg är sökväg och rad. Hitta inte på filer: varje sökväg du skriver ska finnas.',
].join('\n')

function uppdragKoll(o) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: raderingskontroll, omgången ' + o.id + ' i området ' + o.omrade + ' (' + o.antal + ' filer).',
    'Listan står i ' + NY + '/slutdomar/omgangar.json, under den omgång som har id ' + o.id + '. Varje fil där har domen RADERA genom ett gruppbeslut: gruppen fick domen, och ingen har öppnat just den filen för domens skull. Du är den som öppnar den.',
    '',
    'Fråga för varje fil: bär filen ett beteende som den nya produkten ska ha, och som ingen fil med domen IN bär?',
    '- Kod: leta regler om pengar, spelregler, behörighet, bolagsgränser, samtidighet, sparning, inloggning, publicering och lobby. Hittar du en sådan regel, sök upp var samma regel finns bland IN-filerna eller i målbilden. Finns den där håller raderingen.',
    '- Prov: skyddar provet ett krav i skyddsnat.md eller ett beteende hos en IN-fil, som varken ett prov med domen IN eller skyddsnätets lista över nya prov täcker?',
    '- Dokument, konfiguration och skript: bär filen ett faktum som produktionen behöver och som inte står någon annanstans, till exempel ett id, en gräns eller en inställning?',
    '- Medier och andra binära filer: öppna dem inte. Döm efter sökväg och grupp.',
    'Standard är att raderingen håller. Säg att den inte håller bara när du kan peka på rad och beteende, och när du har sökt efter samma beteende bland IN-filerna utan att hitta det. Att en fil är välskriven eller nyss ändrad är inget skäl.',
    'Läs filerna grupp för grupp, så ser du snabbt vad gruppen gör. Öppna varje kodfil, men läs bara så mycket som frågan kräver.',
    '',
    'Leverans: skriv ' + KOLL + '/' + o.id + '.json (JSON, inget annat i filen):',
    '{',
    '  "id": "' + o.id + '",',
    '  "omrade": "' + o.omrade + '",',
    '  "provade": [',
    '    { "fil": "<sökväg>", "haller": true, "bevis": "högst 20 ord: vad filen gör och varför den går" },',
    '    { "fil": "<sökväg>", "haller": false, "beteende": "vad som skulle gå förlorat, en mening", "bevis": "sökväg:rad", "forslag": "IN eller KRAV", "var": "var beteendet hör hemma i det nya trädet" }',
    '  ]',
    '}',
    'Varje fil i din omgång ska stå exakt en gång i provade. forslag IN betyder att filen ska bäras över. KRAV betyder att filen kan raderas men att kravet måste skrivas in i målbilden.',
    'Kontrollera innan du svarar: läs din fil igen och räkna raderna mot omgången. Svara sedan med kvittot.',
  ].join('\n')
}

const KVITTO_KOLL = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string', description: 'absolut sökväg till filen du skrev' },
    provade: { type: 'number' },
    haller_inte: { type: 'number' },
    misstankta: {
      type: 'array',
      description: 'varje fil där raderingen inte håller, samma uppgifter som i filen',
      items: {
        type: 'object',
        properties: {
          fil: { type: 'string' },
          beteende: { type: 'string' },
          bevis: { type: 'string' },
          forslag: { type: 'string', enum: ['IN', 'KRAV'] },
          var: { type: 'string' },
        },
        required: ['fil', 'beteende', 'bevis', 'forslag', 'var'],
      },
    },
    iakttagelser: { type: 'array', items: { type: 'string' }, description: 'högst tre saker ledaren bör veta' },
  },
  required: ['id', 'fil', 'provade', 'haller_inte', 'misstankta', 'iakttagelser'],
}

function uppdragDomare(n, lista) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: du är domare ' + n + ' i raderingskontrollen. Andra agenter har öppnat filer som raderas och pekat ut ' + lista.length + ' där de menar att raderingen inte håller. Försök fälla varje påstående. Du har inte sett hur de resonerade, bara det som står nedan.',
    'Pröva i den här ordningen:',
    '1. Finns beteendet redan i en fil med domen IN? Sök i koden och slå upp domen i domar.json. Öppna filen och se att regeln verkligen står där.',
    '2. Säger besluten att beteendet inte ska med? Listan står ovan, och målbildens avsnitt 1 och 14 har resten.',
    '3. Står kravet redan i skyddsnat.md, i målbildens flyttabell eller i dess avsnitt 7, 8 och 10 som något som skrivs nytt?',
    '4. Stämmer belägget? Öppna raden.',
    'Utfall för varje fil:',
    '- haller: raderingen håller som den är. Skriv varför, med sökväg till det som bär eller ersätter beteendet.',
    '- krav: filen raderas, men kravet finns inte någon annanstans och måste skrivas in. Skriv kravet i en mening och säg var det hör hemma i det nya trädet.',
    '- in: filen ska bäras över. Ange sättet: flytta (går in nästan ordagrant), bind_om (går in, men importer eller anrop mot sådant som raderas byts först) eller skriv_om (ny kod skrivs, den gamla är facit).',
    'Är du osäker mellan haller och krav väljer du krav. Mellan krav och in väljer du krav, om inte koden själv behövs.',
    '',
    'Påståendena:',
    JSON.stringify(lista, null, 1),
    '',
    'Leverans: skriv ' + KOLL + '/dom-' + n + '.json (JSON, inget annat i filen):',
    '{ "id": "dom-' + n + '", "domar": [ { "fil": "<sökväg>", "utfall": "haller, krav eller in", "satt": "bara vid in", "krav": "bara vid krav: kravet i en mening", "var": "plats i det nya trädet, vid krav och in", "skal": "en till två meningar med belägg" } ] }',
    'Varje fil ovan ska stå exakt en gång. Svara sedan med kvittot.',
  ].join('\n')
}

const KVITTO_DOM = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string' },
    domar: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          fil: { type: 'string' },
          utfall: { type: 'string', enum: ['haller', 'krav', 'in'] },
          satt: { type: 'string' },
          krav: { type: 'string' },
          var: { type: 'string' },
          skal: { type: 'string' },
        },
        required: ['fil', 'utfall', 'skal'],
      },
    },
  },
  required: ['id', 'fil', 'domar'],
}

const PLATSER = [
  'ytor/webb, ytor/studio',
  'tjanster/spelserver (med undermappen kanal), tjanster/realtidskanal, tjanster/dealerworker',
  'spel/blackjack/kontrakt, spel/blackjack/karna, spel/blackjack/spelbord, spel/blackjack/klient, spel/blackjack/prov',
  'innehall/personer, innehall/dockor, innehall/rigg, innehall/rorelser, innehall/rorelsescheman, innehall/bord, innehall/bakgrunder, innehall/scener',
  'visning/scen3d, visning/utseende',
  'grund/konton, grund/bolag, grund/planbok, grund/spelbord, grund/publicering, grund/jobb, grund/slump, grund/filer, grund/ingress, grund/databas',
  'prov/fixtur, prov/databas, prov/hand',
  'verktyg, .github/workflows, .githooks, eller en fil direkt i roten (till exempel .gitignore eller vercel.json)',
]

function uppdragFlytt(u) {
  return [
    HUVUD,
    '',
    'DITT UPPDRAG: flyttlistan för uppdraget ' + u.id + ' (' + u.antal + ' filer).',
    'Listan står i ' + FLYTT + '/uppdrag.json, under det uppdrag som har id ' + u.id + '. Varje fil där har domen IN och ett sätt: flytta, bind_om eller skriv_om. Stommen raderar alla filer, så listan du skriver är det som säger vart filen ska när den hämtas ur historiken.',
    '',
    'Säg för varje fil:',
    '- plats: mappen i det nya trädet, med filnamn där målbilden har ett (till exempel spel/blackjack/karna/regler.ts). För sättet skriv_om är platsen den mapp där den nya koden som bär beteendet hamnar. Platsen måste börja med en av de här mapparna:',
    ...PLATSER.map((p) => '    ' + p),
    '- aven: fler platser, bara när filen delas mellan mappar. Annars en tom lista.',
    '- etapp och steg, enligt målbildens avsnitt 12:',
    '    etapp 3, steg 0: stommen. Bara filer som stommen själv behöver, till exempel .gitignore.',
    '    etapp 4: 1 databas, fixtur och provdatabas. 2 slump och spelkärna. 3 plånbok. 4 konton och bolag. 5 publicering. 6 spelbord. 7 kanal, spelserverns start, realtidskanal, container och ingress. 8 de fyra egna PR:erna.',
    '    etapp 5: 1 format, visning, lätt docka och startinnehåll. 2 spelarens webb: inloggning, entré, lobby och spelbordets klient. 3 bolagets yta och chefens översikt.',
    '    etapp 6: 1 scen och publicering i studion. 2 rörelser. 3 dealerworkern med jobbkö, docka och input.',
    '    etapp 7, steg 0: drift.',
    '- not: högst en mening om vad som måste klippas eller bytas, eller vilket krav som ska överleva. Tom text går bra.',
    '',
    'Regler:',
    '1. Nämns filen i flyttabellen i målbildens avsnitt 12 gäller tabellens plats och steg.',
    '2. Annars avgör du själv. Öppna filen och läs områdets slutdom (' + NY + '/slutdomar/<område>.json, in_satt med krav och hinder). Fältet ny_plats i inventeringen är ett äldre förslag och kan vara fel.',
    '3. Läsriktningen i det nya trädet är ytor och tjanster, sedan spel, visning, innehall och sist grund. En fil får bara läsa det som ligger efter den i den ordningen. Se i importer.json vad filen läser bland andra IN-filer, och lägg den så att riktningen håller. Går det inte skriver du det i noten.',
    '4. Ett prov flyttas med koden det provar: samma etapp och steg, och platsen är mappens prov-del (till exempel grund/planbok/prov eller spel/blackjack/prov). Ett prov som rör flera mappar går till prov/hand, och fixturer till prov/fixtur eller prov/databas.',
    '5. En fil tas inte in före det den läser. Läser filen en annan IN-fil ska den andra ha samma eller tidigare etapp och steg.',
    '6. Sidor och komponenter för spelaren, bolaget och chefen hör till ytor/webb, och studions till ytor/studio. Logik som en sida bär men som hör till kärnan (behörighet, pengar, bolag, publicering) läggs i sin mapp i grund/.',
    '',
    'Leverans: skriv ' + FLYTT + '/' + u.id + '.json (JSON, inget annat i filen):',
    '{ "id": "' + u.id + '", "filer": [ { "fil": "<sökväg>", "plats": "<mapp eller fil i nya trädet>", "aven": [], "etapp": 4, "steg": 3, "not": "" } ] }',
    'Varje fil i uppdraget ska stå exakt en gång. Kontrollera innan du svarar: läs din fil igen och räkna raderna mot uppdraget. Svara sedan med kvittot.',
  ].join('\n')
}

const KVITTO_FLYTT = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fil: { type: 'string' },
    rader: { type: 'number' },
    utan_sjalvklar_plats: { type: 'array', items: { type: 'string' }, description: 'filer där platsen eller steget är ett val som ledaren bör se, med skälet' },
    krockar: { type: 'array', items: { type: 'string' }, description: 'ställen där läsriktningen eller ordningen inte gick ihop' },
  },
  required: ['id', 'fil', 'rader', 'utan_sjalvklar_plats', 'krockar'],
}

log('Etapp 2d: ' + a.omgangar.length + ' omgångar raderingskontroll och ' + a.uppdrag.length + ' uppdrag i flyttlistan.')

// Flyttlistan är fristående och går samtidigt som raderingskontrollen.
const flytten = parallel(
  a.uppdrag.map((u) => () => agent(uppdragFlytt(u), { label: 'flyttlista:' + u.id, phase: 'Flyttlista', schema: KVITTO_FLYTT, model: 'opus', effort: 'high' })),
)

// Raderingskontrollen måste vara klar innan domarna börjar, eftersom påståendena delas mellan dem.
const koll = await parallel(
  a.omgangar.map((o) => () => agent(uppdragKoll(o), { label: 'koll:' + o.id, phase: 'Raderingskontroll', schema: KVITTO_KOLL, model: 'opus', effort: 'high' })),
)
const klara = koll.filter(Boolean)
const utan = a.omgangar.filter((o) => !klara.some((k) => k.id === o.id)).map((o) => o.id)
if (utan.length) log('Omgångar utan resultat, måste köras om: ' + utan.join(', '))
const misstankta = klara.flatMap((k) => (k.misstankta || []).map((m) => ({ omgang: k.id, ...m })))
log('Raderingskontrollen: ' + klara.reduce((s, k) => s + (k.provade || 0), 0) + ' filer prövade, ' + misstankta.length + ' där raderingen sägs inte hålla.')

// Högst fyra domare, högst 15 påståenden var. Blir det fler påståenden får de sista domarna mer.
const antalDomare = Math.min(4, Math.ceil(misstankta.length / 15))
const delar = Array.from({ length: antalDomare }, () => [])
misstankta.forEach((m, i) => delar[Math.floor((i * antalDomare) / misstankta.length)].push(m))
const domar = await parallel(
  delar.map((lista, i) => () => agent(uppdragDomare(i + 1, lista), { label: 'domare:' + (i + 1), phase: 'Domare', schema: KVITTO_DOM, model: 'opus', effort: 'high' })),
)
const flytt = await flytten

const avgjorda = domar.filter(Boolean).flatMap((d) => d.domar || [])
const rakna = (u) => avgjorda.filter((d) => d.utfall === u).length
log('Domarna: ' + rakna('haller') + ' raderingar håller, ' + rakna('krav') + ' krav skrivs in, ' + rakna('in') + ' filer ska bäras över.')
log('Flyttlistan: ' + flytt.filter(Boolean).length + ' av ' + a.uppdrag.length + ' uppdrag klara.')

// Körningen lämnade det här som returvärde (return resultat). Repots syntaxkontroll tillåter
// inte return på toppnivå, så här står det som en konstant. Noterna ur körningen är sparade i
// flyttlista/NOTER.md och slutdomar/raderingskoll/IAKTTAGELSER.md. Vid en ny körning: lägg
// "return resultat" sist i den kopia som körs.
const resultat = {
  omgangar_utan_resultat: utan,
  provade: klara.reduce((s, k) => s + (k.provade || 0), 0),
  misstankta,
  avgjorda,
  iakttagelser: klara.flatMap((k) => (k.iakttagelser || []).map((t) => k.id + ': ' + t)),
  flytt: flytt.map((f, i) => f || { id: a.uppdrag[i].id, fel: 'inget resultat' }),
}
log('Resultat: ' + resultat.provade + ' filer prövade, ' + resultat.misstankta.length + ' fällda, ' + resultat.avgjorda.length + ' avgjorda, ' + resultat.iakttagelser.length + ' iakttagelser.')
