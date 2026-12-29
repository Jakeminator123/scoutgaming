export const meta = {
  name: 'nystart-sidoprov',
  description: 'Nystart: två prov vid sidan av målbilden. Facit kör dagens skyddsprov på den gamla koden; telefonprovet mäter en lätt, bakad docka i en telefons webbläsare.',
  phases: [
    { title: 'Facit', detail: 'dagens skyddsprov körs på 09a3002b i en egen arbetskopia, utfallen sparas', model: 'opus' },
    { title: 'Telefonprov', detail: 'en neutral docka görs lätt, får bakade klipp och mäts med strypt processor', model: 'opus' },
  ],
}

// Etapp 2c, vid sidan av målbilden: facit och telefonprov.
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/etapp-2c-sidoprov.mjs', args: { scout, casino, games, nystart, sha, arbete } }).
// arbete är mappen bredvid projektmappen där proven får skapa egna arbetskopior.

const a = args
const NY = a.nystart

const REGLER = [
  'Du arbetar vid sidan av en ombyggnad av repot scoutgaming som Jakob beställde 29 december 2026. Ledaren skriver just nu målbilden; ditt prov ger den ett mätt svar i stället för en bedömning.',
  'Regler som alltid gäller:',
  '- Ändra ingenting i ' + a.scout + ', ' + a.casino + ' eller ' + a.games + '. Du får läsa dem och kopiera filer ur dem till din egen arbetsmapp. Jakob arbetar i dem.',
  '- Läs aldrig .env-filer och kopiera dem inte. Skriv aldrig ut nycklar. Ditt prov ska gå utan nycklar och utan nät mot molntjänster: ingen databas i molnet, inget objektlager, ingen betald tjänst (Meshy, Runway, RunPod, ElevenLabs, OpenAI). Kräver ett steg en nyckel hoppar du över det och skriver det.',
  '- Använd aldrig modeller, bilder eller filmer av verkliga personer. Skriv aldrig namn på verkliga personer i din rapport; säg "en verklig dealer".',
  '- Installera inga program på datorn. npm-paket får installeras i din egen arbetsmapp.',
  '- Committa ingenting och pusha ingenting. Rör inga grenar.',
  '- Tar ett steg orimligt lång tid eller går det inte alls: skriv vad som hände och gå vidare. Ett ärligt "gick inte, av det här skälet" är ett fullgott resultat.',
  'Skriv rapporten på svenska med enkla ord, slutsatsen först, mätta tal med enhet, och ordet skattning på det du inte har mätt.',
].join('\n')

const facit = [
  REGLER,
  '',
  'DITT UPPDRAG: facit. Kör dagens skyddsprov på den gamla koden och spara utfallen, så att etapp 4 kan visa att den flyttade koden beter sig likadant. I etapp 3 raderas den gamla koden från main, och dagens CI kör inte de här proven på en vanlig PR, så det här är sista bekväma tillfället.',
  '',
  'Så gör du:',
  '1. Skapa en egen arbetskopia av den gamla koden utanför projektmappen: git -C ' + a.scout + ' worktree add --detach ' + a.arbete + '/facit-09a3002b ' + a.sha + '. Finns mappen redan använder du den. Arbeta bara där. Ingen .env-fil ska finnas i den.',
  '2. Läs ' + NY + '/malbild/skyddsnat.md. Avsnitt 1 listar acceptanskraven med dagens prov, avsnitt 4 riggarna som kör de starkaste proven (till exempel tools/run-engine-qa.mjs och tools/run-shared-table-qa.mjs). Listan över prov som bärs över (63 som flyttas, 70 som binds om) är din provlista.',
  '3. Ta reda på hur proven körs i dag: package.json-skripten, .github/workflows/croupier.yml (jobben som kör regressionen), tools/ci-changes.mjs och test/fixtures. Installera beroenden med npm ci i de mappar som behövs (läs i arbetsflödet vilka). Databasproven ska gå mot den inbyggda databasen i provfixturen (pglite) eller en lokal PostgreSQL om en sådan redan finns på datorn; aldrig mot molnet.',
  '4. Kör proven, grupp för grupp, på samma sätt som CI gör. Spara för varje provfil: grön, röd, hoppad eller gick inte att köra, antal prov, tid, och första felraden om den är röd. Kör en röd fil en gång till för att se om den är ostadig.',
  '5. Provet med slumpade rundor och de andra prov som tar ett frö: kör dem med minst 20 fasta frön och spara utfallet per frö (till exempel en kontrollsumma av sluttillståndet eller raden med resultatet), så att samma frön kan köras mot den nya koden. Säg exakt hur fröet sätts.',
  '6. Skyddsnätet säger att sju databasprovfiler saknar test() och blir gröna utan att prova något om de körs direkt. Kör dem på det sätt som verkligen provar något och säg hur.',
  '',
  'Leverans, skriv till ' + NY + '/facit/:',
  '- resultat.json: { "sha", "datum_saknas": true, "node", "sa_kordes": [kommandon], "filer": [ { "fil", "grupp", "utfall", "antal_prov", "sekunder", "fel" } ], "fron": [ { "prov", "fro", "utfall" } ] }',
  '- LAS-MIG.md, högst 80 rader: slutsatsen (hur många filer är gröna, röda, hoppade), exakt hur man kör om allt i arbetskopian, vilka prov som är röda redan i dag och varför, vilka som inte gick att köra utan moln eller nycklar, och hur lång tid allt tar.',
  'Lämna arbetskopian kvar; etapp 4 använder den. Svara med kvittot.',
].join('\n')

const telefon = [
  REGLER,
  '',
  'DITT UPPDRAG: telefonprovet. Målbilden säger att dealern visas som en 3D-docka direkt i spelarens webbläsare, också på en telefon. Det är den största obevisade delen. Mät om det håller.',
  '',
  'Vad som är känt (läs ' + NY + '/malbild/studio-kontrakt.md, särskilt avsnitten om vägen till en lätt docka, och ' + NY + '/inventering/krav-casino-gra-studio.md och krav-games-dealerkedja.md):',
  '- Games gör en riggad docka (GLB, 54 till 81 MB) och rörelser som lägen i bordets koordinater, i nivåer.',
  '- Casino har en lätt väg i studion/entre/ med verktyg/ (dealer.mjs, rorelser.mjs, bord.mjs, dela.mjs): modell cirka 5 MB och bakade rörelser cirka 3 MB för en person, bord cirka 0,7 MB, visat med three.js i webbläsaren.',
  '- Att räkna en ruta direkt ur spåren tog 12 till 16 ms på en stationär dator, så rörelserna måste bakas till ledvridningar i förväg.',
  '- Ingen har kört games export genom casinos lätta väg, och ingen har mätt på en telefon.',
  '',
  'Så gör du:',
  '1. Arbeta bara i ' + a.arbete + '/telefonprov/ (skapa mappen; den är ingen git-kopia). Kopiera dit det du behöver.',
  '2. Välj en neutral docka: grunddockan eller en annan figur som inte föreställer en verklig person. Leta i games (gemensamt/, material/ utom privata mappar, produktion/) och i casino. Finns ingen neutral riggad docka skriver du det och använder den enklaste riggade figur du hittar som inte är en verklig person.',
  '3. Gör dockan lätt med casinos väg, eller med gltf-transform om casinos verktyg inte går att köra på games export. Skriv exakt vad som krävdes och vad som gick sönder. Gör två varianter om det går: en för dator och en för telefon med mindre bilder.',
  '4. Baka tre till fem klipp ur games nivå 1 (till exempel vila, ge ett kort, vända ett kort) till ledvridningar för dockan. Använd games och casinos egen kod för omräkningen där den går att köra. Går inga av games klipp att baka använder du casinos redan bakade klipp och säger det tydligt.',
  '5. Bygg en liten statisk sida med samma three.js-version som casino använder: bordet, dockan, ett enkelt rum, och klippen spelade efter varandra i en slinga. Ingen ramverkskod behövs.',
  '6. Mät i en riktig webbläsare utan fönster (playwright-core finns på datorn, med Edge). Mät med telefonens skärmstorlek och med processorn strypt 4 och 6 gånger, och ostrypt som jämförelse: tid till första bild, median och 95:e percentilen för tiden per bildruta under 20 sekunder uppspelning, antal ritanrop och trianglar, nedladdad mängd (modell, bilder, klipp), och storleken på bilderna uppackade i grafikminnet (uträknat ur bildernas mått). Spara en skärmbild.',
  '7. Säg rakt ut vad mätningen inte visar: en strypt dator är inte en telefon, och grafikkortet stryps inte alls. Lämna sidan så att Jakob kan öppna den på sin egen telefon, och skriv de två kommandon som behövs för det.',
  '',
  'Leverans: skriv ' + NY + '/malbild/telefonprov.md, högst 150 rader: slutsatsen först (håller 3D i telefonens webbläsare, och på vilka villkor), tabellen med mätvärden, vad som krävdes för att få games docka genom den lätta vägen, vad som inte gick, och vad resultatet betyder för visning/scen3d, för spelets klient och för dealerworkern. Lägg skärmbilden i ' + NY + '/malbild/telefonprov.png om den är under 400 kB. Svara med kvittot.',
].join('\n')

const KVITTO = {
  type: 'object',
  properties: {
    prov: { type: 'string' },
    fil: { type: 'string', description: 'absolut sökväg till rapporten' },
    slutsats: { type: 'string' },
    matvarden: { type: 'array', items: { type: 'string' }, description: 'de viktigaste mätta talen, ett per rad, med enhet' },
    gick_inte: { type: 'array', items: { type: 'string' } },
    arbetsmapp: { type: 'string' },
  },
  required: ['prov', 'fil', 'slutsats', 'matvarden', 'gick_inte', 'arbetsmapp'],
}

const [f, t] = await parallel([
  () => agent(facit, { label: 'facit:09a3002b', phase: 'Facit', schema: KVITTO, model: 'opus', effort: 'high' }),
  () => agent(telefon, { label: 'telefonprov', phase: 'Telefonprov', schema: KVITTO, model: 'opus', effort: 'high' }),
])
log('Facit: ' + (f ? f.slutsats : 'uteblev'))
log('Telefonprov: ' + (t ? t.slutsats : 'uteblev'))
