export const meta = {
  name: 'nystart-etapp-4-dorrar',
  description: 'Nystart etapp 4, förplan: planera steg 3 till 7 samtidigt, jämka ihop paketens dörrar till en överenskommelse, låt två kritiker pröva den och skriv slutversionen. Skriver ingen kod.',
  whenToUse: 'Medan steg 1 och 2 byggs, så att steg 3 till 7 kan starta direkt och byggas samtidigt mot samma dörrar.',
  phases: [
    { title: 'Forplan', detail: 'fem planerare, en per steg 3 till 7' },
    { title: 'Dorrar', detail: 'en agent jämkar ihop dörrarna mellan alla sju steg' },
    { title: 'Kritik', detail: 'två kritiker: pengar och behörighet, bygge och ordning' },
    { title: 'Slutversion', detail: 'en agent rättar planerna och dörrarna efter kritiken' },
  ],
}

// args: { nystart, facit, sha, stomme, steg1, steg2, ut }
//   stomme  en arbetskopia med stommen (AGENTS.md, granser.json, verktyg/), bara för läsning
//   steg1   arbetskopian där steg 1 byggs just nu, steg2 den för steg 2 (bara för läsning)
//   ut      mapp utanför repot dit planerna skrivs; ledaren flyttar in dem
const A = args
const N = A.nystart

const STEG = [
  { nr: 3, namn: 'plånbok', mappar: 'grund/planbok', effort: 'xhigh' },
  { nr: 4, namn: 'konton och bolag', mappar: 'grund/konton, grund/bolag', effort: 'xhigh' },
  { nr: 5, namn: 'publicering och filer', mappar: 'grund/publicering, grund/filer', effort: 'high' },
  { nr: 6, namn: 'spelbord', mappar: 'grund/spelbord, spel/blackjack/spelbord, spel/blackjack/kontrakt/handelser.ts', effort: 'xhigh' },
  { nr: 7, namn: 'kanal, spelserver, realtidskanal och ingress', mappar: 'tjanster/spelserver, tjanster/realtidskanal, grund/ingress, spel/blackjack/kontrakt/lage.ts', effort: 'high' },
]

const HUVUD = `
Du arbetar i ombyggnaden "Nystart" av ett publikt repo: etapp 4, kärnan. Du skriver ingen kod, bara planer. Du ändrar ingenting utanför ${A.ut}.

Läs först stommens regler: ${A.stomme}/AGENTS.md, ${A.stomme}/granser.json, ${A.stomme}/verktyg/LAS-MIG.md.

Underlag:
- ${N}/MALBILD.md: avsnitt 4 till 10 (träd, form, gränsregler, data), avsnitt 12 "Etapp 4, kärnan" (tabellen med steg 1 till 8 och punkterna efter den) och avsnitt 14 (Jakobs beslut går alltid först).
- ${N}/flyttlista/LISTA.md: ett avsnitt per steg ("## Etapp 4, steg N") som är facit för vilka filer som bärs över, vart och hur. ${N}/flyttlista/NOTER.md har noter per fil.
- ${N}/slutdomar/KRAV.md: 20 krav ur raderad kod som måste överleva.
- ${N}/malbild/datamodell.md (tabeller, invarianter, rättigheter, låsordning), ${N}/malbild/skyddsnat.md (acceptanskrav och prov som måste överleva), ${N}/malbild/ts-kedja-ci.md.
- Den gamla koden på commit ${A.sha} ligger utcheckad i ${A.facit}, bara för läsning.

Orden: "flytta" = samma kod på ny plats i TypeScript. "bind om" = samma beteende med nya kopplingar. "skriv om" = den gamla koden är bara facit för beteendet.

Det som redan är avgjort:
- Steg 1 (databas och provdatabas) och steg 2 (slump och spelkärna) byggs just nu i ${A.steg1} och ${A.steg2}. Deras planer skrivs till nystart/etapp-4/steg-1/plan.md och steg-2/plan.md i de arbetskopiorna. Läs dem om de finns.
- Baslinjen (version 1, steg 1) innehåller hela schemat i datamodellen för alla fem scheman. Senare steg lägger sina databasfunktioner i egna numrerade filer: steg 3 har 010 till 019, steg 4 har 020 till 029, steg 5 har 030 till 039, steg 6 har 040 till 049 och steg 7 har 050 till 059.
- Belopp är hela ören (heltal) från början. Scouts spelare får spela vid andra bolags bord (tillägget överst i datamodellen).
- Varje mapp på andra nivån är ett npm-paket @scout/<lager>-<mapp> med package.json (exports är dörren) och LAS-MIG.md. TypeScript som Node kör direkt, importer med .ts, ingen enum.
- Repot är publikt: inga personnamn, inga id:n för molnresurser, inga lokala sökvägar med användarmapp och inga hemligheter i det du skriver. Läs aldrig .env-filer.
- Fråga inte och stanna inte. Avgör själv, och skriv skälet.
`

phase('Forplan')
const forplaner = await parallel(
  STEG.map((s) => () =>
    agent(
      `${HUVUD}
DITT UPPDRAG: skriv förplanen för steg ${s.nr} (${s.namn}; mappar: ${s.mappar}).
Skriv ${A.ut}/plan-${s.nr}.md med de här rubrikerna:
1. Vad steget levererar: paket och filer, en rad per fil.
2. Rad för rad ur flyttlistan för steg ${s.nr}: gammal fil, ny fil, sätt, och vilken del som tar den. Öppna de gamla filerna: planen ska bygga på vad koden gör, inte på filnamnen.
3. Dörrarna: vad varje paket släpper ut, med TypeScript-signaturer, feltyper och vilka tabeller paketet äger. Skriv också vad steget BEHÖVER av andra pakets dörrar (grund/databas, grund/slump, spelkärnan och de andra stegen), med den signatur du räknar med.
4. Proven: varje gammal provfil och dess nya plats, antalet fall, och nya prov som målbilden eller skyddsnätet kräver (till exempel ett prov per nekat fall, och prov som ses falla när skyddet tas bort).
5. Databasfunktioner och filnummer som steget lägger till.
6. Ändringar i granser.json.
7. Delarna: 2 till 6 delar som kan byggas samtidigt utan att skriva i samma filer.
8. Vad steget kan bygga innan stegen före är klara (mot dörrens typer), och vad som verkligen måste vänta.
9. Risker, och det som lämnas till steg 8 eller senare.
Svara med högst tio rader: stegets dörrar i korthet och de tre största riskerna.`,
      { label: `förplan:${s.nr}`, phase: 'Forplan', model: 'opus', effort: s.effort },
    ),
  ),
)
log(`Förplaner klara: ${forplaner.filter(Boolean).length} av ${STEG.length}.`)

phase('Dorrar')
const dorrar = await agent(
  `${HUVUD}
DITT UPPDRAG: jämka ihop dörrarna mellan alla sju steg till en överenskommelse som byggarna kan lita på.
Läs ${A.ut}/plan-3.md till plan-7.md. Läs planerna för steg 1 och 2 i ${A.steg1}/nystart/etapp-4/steg-1/plan.md och ${A.steg2}/nystart/etapp-4/steg-2/plan.md. Finns någon av dem inte än: vänta, och titta igen varannan minut i högst tio minuter. Finns den ändå inte: utgå från målbilden och datamodellen och skriv det tydligt.
Skriv ${A.ut}/dorrar.md:
1. En tabell över paketen i kärnan: paket, steg, vad det äger (tabeller, databasfunktioner), vad det släpper ut, vem som får läsa det.
2. Per paket: dörren med TypeScript-signaturer och feltyper. Där två planer räknar med olika signaturer för samma sak: välj en, skriv skälet och rätta planen som fick fel (du får ändra plan-3.md till plan-7.md).
3. Varje anrop över en paketgräns som planerna räknar med: vem anropar vem, och att det är tillåtet enligt granser.json och målbildens gränsregler. Ett anrop åt fel håll löses här, inte av byggarna.
4. Det som saknas: något ett steg behöver som inget steg levererar, och vem som tar det.
5. Byggordningen: vilka steg som kan byggas samtidigt så snart steg 1 och 2 finns, vilka som måste vänta på vad, och vilka filer flera steg rör (granser.json, package-lock.json, kontraktens filer) med en regel för vem som skriver vad.
6. Avvikelser mot planerna för steg 1 och 2 som ledaren måste föra tillbaka till de byggena.
Svara med högst tolv rader: motsägelserna du löste, byggordningen och det ledaren måste göra.`,
  { label: 'dörrar', phase: 'Dorrar', model: 'opus', effort: 'xhigh' },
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
  {
    id: 'pengar',
    uppdrag: `Pröva planerna och dörrarna som den som ska stå för pengarna och behörigheten. Leta efter: ett sätt att ändra saldo utanför grund/planbok, en dörr som låter webben nå det den inte får, en transaktion som delas över två paket utan att någon äger den, en låsordning som skiljer sig mellan två steg eller mot datamodellen, ett nekat fall utan prov, ett krav i KRAV.md eller skyddsnätet som ingen plan tar, och ett beteende i den gamla koden (öppna den) som planerna tappar.`,
  },
  {
    id: 'bygge',
    uppdrag: `Pröva planerna och dörrarna som den som ska bygga stegen samtidigt. Leta efter: två steg som skriver i samma fil, en signatur som inte går att uppfylla med tabellerna i datamodellen, en cirkel mellan paket, ett anrop som granser.json förbjuder, en rad i flyttlistan som ingen plan tar eller som två planer tar, ett steg som sägs kunna byggas tidigt men behöver kod som inte finns, och prov som behöver en riktig databas men planeras på PGlite.`,
  },
]
phase('Kritik')
const kritik = await parallel(
  KRITIKER.map((k) => () =>
    agent(
      `${HUVUD}
DITT UPPDRAG: ${k.uppdrag}
Läs ${A.ut}/dorrar.md och ${A.ut}/plan-3.md till plan-7.md. Belägg varje fynd med en rad i en plan, i målbilden eller i den gamla koden.
Skriv fynden till ${A.ut}/kritik-${k.id}.json med formen { "fynd": [...] } och lämna samma lista som svar. allvar är 1 till 5, där 5 är pengar, utfall, behörighet eller ett bygge som inte går ihop.`,
      { label: `kritik:${k.id}`, phase: 'Kritik', model: 'opus', effort: 'xhigh', schema: KRITIK_SCHEMA },
    ),
  ),
)
const antalFynd = kritik.filter(Boolean).reduce((n, k) => n + k.fynd.length, 0)
log(`Kritik klar: ${antalFynd} fynd.`)

phase('Slutversion')
const slut = await agent(
  `${HUVUD}
DITT UPPDRAG: rätta dörrarna och planerna efter kritiken.
Läs ${A.ut}/kritik-pengar.json och ${A.ut}/kritik-bygge.json, ${A.ut}/dorrar.md och planerna. Pröva varje fynd. Stämmer det: rätta dorrar.md och den plan det gäller. Stämmer det inte: avvisa det med skälet.
Skriv sist ${A.ut}/PLAN.md, högst två sidor, som ledaren och Jakob kan läsa: en tabell per steg 3 till 7 (delar, antal filer ur flyttlistan, antal gamla provfall, nya prov, vad steget väntar på), byggordningen med vad som går samtidigt, de fem största riskerna med sannolikhet och påverkan 1 till 5, och det ledaren måste avgöra.
Skriv ${A.ut}/slut.json: { "atgardade": [{ "id": "...", "hur": "..." }], "avvisade": [{ "id": "...", "varfor": "..." }], "till_ledaren": [...] }.
Svara med antalen och med det ledaren måste avgöra.`,
  { label: 'slutversion', phase: 'Slutversion', model: 'opus', effort: 'xhigh' },
)

const resultat = { forplaner: forplaner.filter(Boolean).length, dorrar, fynd: antalFynd, slut }
// Ingen return på toppnivå: filen ska gå igenom node --check.
log(`Resultat förplan: ${JSON.stringify(resultat).slice(0, 3000)}`)
