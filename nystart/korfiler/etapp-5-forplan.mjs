export const meta = {
  name: 'nystart-etapp-5-forplan',
  description: 'Nystart etapp 5, förplan: sex läsare (casinos utseende, scoutgamings UX för spelare, bolag och chef, spelbordets klient, flyttlistan), fyra planerare, en som jämkar ihop dörrarna mot etapp 4, tre kritiker och slutversion. Skriver ingen kod.',
  whenToUse: 'Medan etapp 4 byggs, så att ytorna kan börja byggas samma stund som kärnans dörrar finns.',
  phases: [
    { title: 'Lasning', detail: 'sex läsare samtidigt', model: 'sonnet' },
    { title: 'Plan', detail: 'fyra planerare: format och scen, spelarens webb, bolag och chef, sidkarta och rollval' },
    { title: 'Dorrar', detail: 'en agent jämkar ihop ytornas behov med kärnans dörrar' },
    { title: 'Kritik', detail: 'tre kritiker: Jakobs ögon, bygget, reglerna' },
    { title: 'Slutversion', detail: 'en agent rättar planerna' },
  ],
}

// args: { nystart, facit, sha, casino, games, stomme, e4, ut }
//   facit   den gamla koden utcheckad på sha (bara läsning)
//   casino  casinos repo (bara läsning), games kopian av games (bara läsning)
//   stomme  en arbetskopia med stommen (bara läsning)
//   e4      mappen med förplanen för etapp 4 (plan-3.md till plan-7.md, dorrar.md när den finns)
//   ut      mapp utanför repot dit allt skrivs
const A = args
const N = A.nystart

const HUVUD = `
Du arbetar i ombyggnaden "Nystart" av ett publikt repo: förplanen för etapp 5, ytorna. Du skriver ingen kod, bara underlag och planer, och bara i ${A.ut}.
Källor, alla bara för läsning: den gamla koden på commit ${A.sha} i ${A.facit}; casino i ${A.casino}; kopian av games i ${A.games}; stommen i ${A.stomme} (AGENTS.md, granser.json, verktyg/LAS-MIG.md).
Underlag: ${N}/MALBILD.md (avsnitt 1 till 10, avsnitt 12 "Etapp 5, ytorna" och avsnitt 14, där Jakobs beslut går först), ${N}/malbild/scenytan.md, ${N}/malbild/telefonprov.md, ${N}/flyttlista/LISTA.md (avsnitten "## Etapp 5, steg 1", "steg 2" och "steg 3"), ${N}/flyttlista/NOTER.md, ${N}/slutdomar/KRAV.md, ${N}/malbild/datamodell.md, ${N}/malbild/skyddsnat.md.
Jakobs krav på ytorna, i hans ordning: utseendet kommer från casino och flödena (UX) från scoutgaming. Vid inloggning väljer man roll: chef (ekonomi och översikter) eller utvecklare (studion i fem steg). Spelbolaget får en enklare yta. Få val, förval, inga tekniska ord. Allt är TypeScript.
Fasta regler: repot är publikt, så skriv inga personnamn, inga id:n för molnresurser, inga lokala sökvägar med användarmapp och inga hemligheter. Läs aldrig .env-filer. Skriv på svenska, kort, med slutsatsen först och tal i tabeller. Märk varje tal som mätt, räknat eller skattat. Fråga inte och stanna inte: avgör själv och skriv skälet.
`

const LASARE = [
  { id: 'utseende', uppdrag: `Läs casinos utseende: färger, typsnitt, avstånd, knappar, kort, tabeller, formulär, rörelse och mörkt läge. Var definieras de (filer och rader), vilka delar återkommer på flera sidor, och vad är engångslösningar? Skriv ${A.ut}/las-utseende.md: en lista över det som ska bli visning/utseende (värden, komponenter), med källa per rad, och det som inte ska följa med.` },
  { id: 'ux-spelare', uppdrag: `Läs scoutgamings flöden för spelaren i den gamla koden: inloggning och registrering, entré, lobby, väg in till ett bord, väntan, och vad spelaren ser när något går fel. Skriv ${A.ut}/las-ux-spelare.md: varje skärm med vad den visar, vad man kan göra, vilka lägen den har och vilka texter som bär flödet, med källa per skärm.` },
  { id: 'ux-bolag', uppdrag: `Läs scoutgamings yta för spelbolaget i den gamla koden (apps/admin/components/partner och portal, apps/admin/lib/partner-*). Skriv ${A.ut}/las-ux-bolag.md: varje skärm med vad den visar och vad bolaget kan göra (spel, bord, team, rapport), vad som är nödvändigt och vad som bara är tekniskt brus, med källa per skärm.` },
  { id: 'ux-chef', uppdrag: `Läs scoutgamings yta för Scout själva i den gamla koden (apps/admin/components/admin, apps/admin/app/admin, lib/economy-journal.mjs): ekonomi, översikter, konton, bolag och drift. Skriv ${A.ut}/las-ux-chef.md: varje skärm med vad den visar och vilka beslut den stöder, vilka tal chefen faktiskt behöver, med källa per skärm.` },
  { id: 'klient', uppdrag: `Läs spelbordets klient i den gamla koden (services/game/public/shared-room-*.mjs, blackjack-entry.mjs, presentation-startup.mjs, abort-signals.mjs): vad den tar emot, hur den ritar, hur den skickar kommandon, hur den återansluter, och var film och tal är invävda. Skriv ${A.ut}/las-klient.md: delarna, deras ansvar, vad som följer med till spel/blackjack/klient och vad som klipps, med rader.` },
  { id: 'flytt', uppdrag: `Läs flyttlistans tre avsnitt för etapp 5 och noterna. Skriv ${A.ut}/las-flytt.md: antal filer per steg och sätt, vilka mappar de hamnar i, vilka rader som hänger ihop och måste gå i samma PR, vilka provfiler som följer med (antal fall om du kan räkna dem), och rader som krockar med scenytan.md.` },
]

phase('Lasning')
const lasning = await parallel(
  LASARE.map((l) => () =>
    agent(`${HUVUD}\nDITT UPPDRAG: ${l.uppdrag}\nHögst fyra sidor. Svara med fem rader om det viktigaste.`, { label: `läsare:${l.id}`, phase: 'Lasning', model: 'sonnet', effort: 'medium' }),
  ),
)
log(`Läsare klara: ${lasning.filter(Boolean).length} av ${LASARE.length}.`)

const PLANER = [
  { id: '5-1', namn: 'format, scen i 3D och scenytan', effort: 'xhigh', uppdrag: `Steg 1: innehållets format i innehall/ (personer, dockor, rigg, rörelser, rörelsescheman, bord, bakgrunder, scener och filmklipp enligt scenytan.md), visning/scen3d med de två uppspelarna bakom ett gränssnitt, lätt docka och bakning, startinnehållet, och skalet av ytor/studio med scenytan utan sparande (leveranserna A, B och C i scenytan.md avsnitt 6). Ta med ändringarna i trädet, datamodellen och granser.json som scenytan.md avsnitt 9 räknar upp.` },
  { id: '5-2', namn: 'spelarens webb och spelbordets klient', effort: 'xhigh', uppdrag: `Steg 2: inloggning, entré, lobby och spelbordets klient (spel/blackjack/klient) i ytor/webb. Klienten spelar samma händelser med docka eller film, kommer ikapp den som ansluter sent, och får aldrig stoppa ett utfall.` },
  { id: '5-3', namn: 'bolagets yta och chefens översikt', effort: 'high', uppdrag: `Steg 3: bolagets yta (spel, bord, team, rapport) och chefens översikt (ekonomi, konton, bolag, drift) i ytor/webb. Bolagets yta ska vara enklare än dagens.` },
  { id: '5-0', namn: 'sidkarta, rollval och utseende', effort: 'high', uppdrag: `Det som alla steg delar: sidkartan för ytor/webb och ytor/studio (varje adress, vem som når den, skyddad() eller oppen()), rollvalet vid inloggning (chef eller utvecklare) och vart varje roll landar, visning/utseende (värden och komponenter ur casino, en lista att bygga först), språk och texter, och hur ytorna når kärnan (vilka dörrar i grund/ och vilka rutter).` },
]

phase('Plan')
const planer = await parallel(
  PLANER.map((p) => () =>
    agent(
      `${HUVUD}
DITT UPPDRAG: skriv förplanen "${p.namn}".
${p.uppdrag}
Läs läsarnas underlag i ${A.ut}/las-*.md. Läs förplanen för etapp 4 i ${A.e4} (dorrar.md om den finns, annars plan-3.md till plan-7.md): ytorna bygger mot de dörrarna. Öppna källorna själv där underlaget inte räcker.
Skriv ${A.ut}/plan-${p.id}.md med rubrikerna:
1. Vad delen levererar, och vad Jakob kan se och klicka på när den är klar.
2. Skärmar eller format, en rad var: vad, förlaga (fil i casino, games eller den gamla koden), ny plats.
3. Rad för rad ur flyttlistan som hör hit, med ny fil och sätt.
4. Vad delen behöver av kärnans dörrar (paket, funktion, signatur) och av andra delar i etapp 5.
5. Prov: vad som provas utan webbläsare, vad som kräver en webbläsare, och vad som kräver en riktig telefon.
6. Leveranser i ordning: 3 till 8 PR:er som var och en ger något synligt, med vad som kan byggas samtidigt.
7. Risker med sannolikhet och påverkan 1 till 5, och det som lämnas till etapp 6.
Svara med högst tio rader.`,
      { label: `plan:${p.id}`, phase: 'Plan', model: 'opus', effort: p.effort },
    ),
  ),
)
log(`Planer klara: ${planer.filter(Boolean).length} av ${PLANER.length}.`)

phase('Dorrar')
const dorrar = await agent(
  `${HUVUD}
DITT UPPDRAG: jämka ihop ytornas behov med kärnans dörrar.
Läs ${A.ut}/plan-5-0.md, plan-5-1.md, plan-5-2.md och plan-5-3.md, och förplanen för etapp 4 i ${A.e4} (dorrar.md, PLAN.md om de finns, annars planerna).
Skriv ${A.ut}/dorrar-5.md:
1. Varje anrop från en yta till kärnan: yta, paket, funktion, och om dörren finns i etapp 4 eller saknas.
2. Det som saknas i etapp 4 och som ytorna behöver. Säg vilket steg i etapp 4 som bör ta det, så att ledaren kan föra det dit innan steget byggs.
3. Motsägelser mellan de fyra planerna (samma skärm i två planer, samma fil i två PR:er, olika namn på samma sak) och hur de löses. Rätta planerna.
4. Byggordningen för etapp 5: vad som kan börja innan etapp 4 är klar (mot dörrarnas typer och påhittade svar), vad som måste vänta, och vad som går samtidigt.
Svara med högst tolv rader.`,
  { label: 'dörrar:5', phase: 'Dorrar', model: 'opus', effort: 'xhigh' },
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
  { id: 'jakob', uppdrag: `Läs planerna som Jakob skulle: han vill se casinos utseende, scoutgamings flöden, rollval vid inloggning, en enkel yta för bolaget, en studio i fem steg, och han vill kunna klicka på något tidigt. Leta efter: en skärm han bett om som saknas, ett tekniskt ord i en yta, för många val, en leverans som inte ger något synligt, och något han sagt nej till som ändå är med.` },
  { id: 'bygge', uppdrag: `Läs planerna som den som ska bygga dem samtidigt med flera agenter. Leta efter: två PR:er som skriver i samma fil, en skärm som behöver en dörr som inte finns, en leverans som är för stor för en PR, prov som inte går att köra i CI, och en rad i flyttlistan som ingen plan tar eller som två planer tar.` },
  { id: 'regler', uppdrag: `Läs planerna mot målbildens tio gränsregler och stommens granser.json. Leta efter: kod i webbläsaren som når kärnan, lagringen, plånboken eller databasen, en rutt utan skyddad() eller oppen(), bolagets data utan prövad aktör, visning som kan stoppa ett utfall, medier eller personnamn i Git, och ett syskon som läser ett syskon.` },
]
phase('Kritik')
const kritik = await parallel(
  KRITIKER.map((k) => () =>
    agent(
      `${HUVUD}
DITT UPPDRAG: ${k.uppdrag}
Läs ${A.ut}/plan-5-*.md och ${A.ut}/dorrar-5.md. Belägg varje fynd med en rad i en plan, i målbilden eller i en källa.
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
Läs ${A.ut}/kritik-jakob.json, kritik-bygge.json och kritik-regler.json, planerna och dorrar-5.md. Pröva varje fynd. Stämmer det: rätta planen. Stämmer det inte: avvisa det med skälet.
Skriv sist ${A.ut}/PLAN-5.md, högst två sidor: slutsatsen för Jakob i fem rader (vad han får se och i vilken ordning), en tabell med leveranserna (PR, vad som syns, vad den väntar på, vad som går samtidigt), det som måste in i etapp 4 först, de fem största riskerna med sannolikhet och påverkan, och frågor till Jakob med ett förval var.
Skriv ${A.ut}/slut-5.json: { "atgardade": [...], "avvisade": [...], "till_ledaren": [...] }.
Svara med antalen och med det ledaren måste avgöra.`,
  { label: 'slutversion:5', phase: 'Slutversion', model: 'opus', effort: 'xhigh' },
)

const resultat = { lasare: lasning.filter(Boolean).length, planer: planer.filter(Boolean).length, dorrar, fynd: antalFynd, slut }
// Ingen return på toppnivå: filen ska gå igenom node --check.
log(`Resultat förplan etapp 5: ${JSON.stringify(resultat).slice(0, 3000)}`)
