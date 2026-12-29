
export const meta = {
  name: 'scoutgaming-nystart-3',
  description: 'Nystart etapp 3: bygg stommen i en tom arbetskopia (kedja, gränser, form, en sida, CI, regler, driftregister), sätt ihop den, låt fyra granskare försöka fälla den och rätta fynden.',
  phases: [
    { title: 'Kedja', detail: 'en agent skriver paket, typregler, lint, provkommandot och repokontrollen och installerar', model: 'opus' },
    { title: 'Delar', detail: 'sex agenter skriver gränser, form, sidan och kanalen, CI och grenvakt, regler och driftregister', model: 'opus' },
    { title: 'Hopsättning', detail: 'en agent kör allt tillsammans, rättar skarvarna och visar att tre avsiktliga fel blir röda', model: 'opus' },
    { title: 'Granskning', detail: 'fyra granskare försöker fälla CI, gränser, regler och kedja', model: 'opus' },
    { title: 'Rättning', detail: 'en agent prövar varje fynd, rättar de riktiga och kör om kontrollerna', model: 'opus' },
  ],
}

// Nystart etapp 3: stommen.
//
// Körs med Workflow({ scriptPath: '<arbetskopia>/nystart/korfiler/etapp-3-stommen.mjs',
//   args: { rot, sha, casino } }).
//   rot    = arbetskopian för etapp 3, där allt gammalt redan är borttaget utom nystart/
//   sha    = den frysta commiten med den gamla koden (09a3002b...), läses med git show
//   casino = casinos checkout, bara för de låsta commit-id:n i dess arbetsflöde
//
// Varje agent skriver sitt kvitto till nystart/stomme/<id>.json och lämnar det också som svar.
// Ledaren committar, pushar och öppnar PR:en. Ingen agent gör det.

const a = args || {}
for (const k of ['rot', 'sha', 'casino']) {
  if (!a[k]) throw new Error('args.' + k + ' saknas')
}
const ROT = a.rot
const SHA = a.sha

const KVITTO = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    filer: { type: 'array', items: { type: 'string' } },
    gjort: { type: 'string' },
    provat: { type: 'array', items: { type: 'object', properties: { kommando: { type: 'string' }, utfall: { type: 'string' } }, required: ['kommando', 'utfall'] } },
    till_andra: { type: 'array', items: { type: 'string' } },
    osakert: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'filer', 'gjort', 'provat', 'till_andra', 'osakert'],
}

const FYND = {
  type: 'object',
  properties: {
    granskare: { type: 'string' },
    fynd: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nr: { type: 'number' },
          allvar: { type: 'string', enum: ['fel', 'lucka', 'smasak'] },
          fil: { type: 'string' },
          rad: { type: 'string' },
          pastaende: { type: 'string' },
          bevis: { type: 'string' },
          forslag: { type: 'string' },
        },
        required: ['nr', 'allvar', 'fil', 'pastaende', 'bevis', 'forslag'],
      },
    },
    provat: { type: 'array', items: { type: 'string' } },
    haller: { type: 'array', items: { type: 'string' } },
  },
  required: ['granskare', 'fynd', 'provat', 'haller'],
}

const RATTNING = {
  type: 'object',
  properties: {
    atgardade: { type: 'array', items: { type: 'object', properties: { granskare: { type: 'string' }, nr: { type: 'number' }, vad: { type: 'string' } }, required: ['granskare', 'nr', 'vad'] } },
    avvisade: { type: 'array', items: { type: 'object', properties: { granskare: { type: 'string' }, nr: { type: 'number' }, skal: { type: 'string' } }, required: ['granskare', 'nr', 'skal'] } },
    kontroll: { type: 'array', items: { type: 'object', properties: { kommando: { type: 'string' }, utfall: { type: 'string' } }, required: ['kommando', 'utfall'] } },
    kvar_for_ledaren: { type: 'array', items: { type: 'string' } },
  },
  required: ['atgardade', 'avvisade', 'kontroll', 'kvar_for_ledaren'],
}

const HUVUD = [
  'Du arbetar i nystarten av scoutgaming, etapp 3: stommen. Repot byggs om från en ren stomme, och du skriver en del av den.',
  '',
  'Arbetskopian är ' + ROT + '. Allt gammalt är redan borttaget där; bara nystart/ ligger kvar. Arbeta bara i den mappen.',
  'Den gamla koden läser du med: git -C "' + ROT + '" show ' + SHA.slice(0, 8) + ':<sökväg>',
  '',
  'Läs först, i den här ordningen:',
  '1. nystart/MALBILD.md avsnitt 2 (trädet), 4 (de tio reglerna) och 9 (TypeScript, bygge och CI, med listan över stommens filer).',
  '2. nystart/malbild/ts-kedja-ci.md, de avsnitt som rör din del. Där målbilden och underlaget säger olika gäller målbilden.',
  '3. Avsnittet "Etapp 3" i nystart/flyttlista/LISTA.md: de 16 gamla filer som är facit för stommens egna filer, med en not per fil.',
  '',
  'Regler för alla:',
  '- Skriv bara filerna under "Dina filer". Behöver en annan agents fil ändras skriver du det i kvittots fält till_andra, med fil och exakt ändring.',
  '- Ingen commit, ingen push, ingen git add, stash, checkout eller reset. Läsande git-kommandon går bra. Nya filer är ospårade tills ledaren committar, så en kontroll som listar repots filer tar med dem: git ls-files --cached --others --exclude-standard.',
  '- Kör inte npm install eller npm ci om ditt uppdrag inte säger det. Lägg inte till beroenden själv; be om dem i till_andra.',
  '- Läs aldrig .env-filer. Inga nycklar, lösenord eller anslutningssträngar i någon fil eller i kvittot.',
  '- Repot är publikt. Inga personnamn, inga lokala sökvägar som börjar med en enhetsbokstav eller en användarmapp, inga nätadresser till andra projekt och inga id:n för andra kontons molnresurser.',
  '- TypeScript som Node 24 kör direkt: importer med filslutet .ts, ingen enum, inget som måste skrivas om för att köras. Ingen ny JavaScript, utom där ett verktyg kräver filformen; säg det i kvittot.',
  '- Koden ska gå på både Windows och Linux. Starta inte bash från ett prov; på Windows kan det bli fel bash.',
  '- Kommentarer, felmeddelanden och dokument skrivs på svenska, kort och konkret. Fil- och mappnamn följer målbilden, utan å, ä och ö.',
  '- Stommen ska vara liten. Skriv inte mer än målbilden kräver, och skapa inga mappar i förväg. En mapp finns först när dess första riktiga fil finns.',
  '- Egna försök som inte ska bli kvar gör du i en tillfällig mapp utanför arbetskopian, och den tar du bort när du är klar.',
  '- Går något inte att göra som målbilden säger: gör det närmaste som fungerar och skriv skälet i kvittots fält osakert. Gissa inte i tysthet.',
  '',
  'Kvitto: skriv det som JSON till nystart/stomme/<ditt id>.json och lämna samma kvitto som svar. Fälten är id, filer (allt du skrev), gjort (tre till sex meningar), provat (kommando och utfall), till_andra och osakert.',
].join('\n')

const GRANSER_FORM = [
  'granser.json i roten har de här nycklarna, och de får inte byta namn, eftersom två agenter skriver mot dem samtidigt:',
  '- "lager": ["ytor", "tjanster", "spel", "visning", "innehall", "grund"], läsriktningen i regel 1. En mapp får läsa lager som står efter den.',
  '- "mappar": en post per mapp som har egna regler, till exempel "grund/planbok": { "laser": ["grund/konton", "grund/databas"] }. Sökvägar får sluta med /* för alla undermappar.',
  '- "rena": mappar som är ren kod enligt regel 3, till exempel "spel/*/karna" och "spel/*/kontrakt".',
  '- "aldrig_i_webblasaren": det som en klientfil aldrig får dra in enligt regel 7.',
  '- "spelservern_laser_aldrig": ["visning", "innehall"], regel 8.',
  '- "tabeller": tabellnamn med schema till ägande mapp och läsare, regel 4. Tom i stommen.',
  '- "form": { "speltyp": ["kontrakt", "karna", "spelbord", "klient", "prov"], "innehallsslag": ["format.ts", "kontroll.ts", "lagring.ts", "prov"] }, regel 9.',
  '- "vantar": sökvägar till delar som ännu inte finns, regel 9. Tom i stommen. Listan ska stämma åt båda håll: en del som saknas utan att stå där är ett fel, och en del som står där men finns är också ett fel.',
  '- "json_i_innehall": den korta listan över JSON-filer som får ligga i innehall/, regel 10.',
  'Agenten granser äger filen och får lägga till nycklar. Agenten form läser bara form, vantar och json_i_innehall, och form.ts tar inställningen som argument så att proven kan ge sin egen.',
].join('\n')

function uppdrag(id, titel, filer, text) {
  return [
    HUVUD,
    '',
    '=== Ditt uppdrag: ' + titel + ' (id ' + id + ') ===',
    '',
    'Dina filer:',
    ...filer.map((f) => '- ' + f),
    '',
    ...text,
  ].join('\n')
}

const KEDJA = uppdrag('kedja', 'kedjan', [
  'package.json och package-lock.json i roten',
  'tsconfig.bas.json, tsconfig.json, oxlint.config.ts',
  'verktyg/prov.ts och verktyg/prov.test.ts',
  'verktyg/repo.test.ts (och verktyg/repo.ts om provet behöver en hjälpfil)',
  '.gitignore, .gitattributes, .cursorignore, .githooks/pre-commit',
  'ytor/webb/package.json och tjanster/realtidskanal/package.json, bara som start: namn, version, private, type och beroenden. Agenten webb fyller på resten.',
], [
  'Du går först och ensam. De andra agenterna startar när du är klar och får inte installera något, så allt som stommen behöver ska vara installerat när du lämnar.',
  '',
  'Krav:',
  '- package.json: privat, type module, arbetsytor enligt trädet (varje mapp på andra nivån är ett paket, och spel/<speltyp>/klient är ett eget). Ett mönster som inte träffar någon mapp än får inte ge fel; prova det. Node 24.22.3 och npm 11.19.1 låses på ett enda ställe som också CI kan läsa. Säg i kvittot exakt vilket fält CI ska läsa.',
  '- Versionerna låses exakt, utan ^ och ~: typescript 7.0.2, oxlint 1.100.0, esbuild 0.28.2, next 16.4.6, react och react-dom 19.3.0, och typpaketen för Node och React i passande exakta versioner. Kontrollera varje version med npm view innan du skriver den. Finns en version inte: ta den närmaste som finns och säg det i osakert. three och Tailwind kommer först i etapp 5.',
  '- Paketnamnen följer sökvägen: @scout/ytor-webb och @scout/tjanster-realtidskanal. next, react och react-dom är beroenden i ytor/webb, esbuild i tjanster/realtidskanal, resten i roten.',
  '- Kommandon i roten: typer, lint, granser, form, prov, kontroll och bygg. typer kör rotens typkontroll och sedan varje arbetsytas eget kommando typer om det finns. bygg kör varje arbetsytas bygg om det finns. granser är node verktyg/granser.ts och form är node verktyg/form.ts; de filerna skrivs av andra agenter. kontroll kör typer, lint, granser, form och prov och stannar vid första fel.',
  '- tsconfig.bas.json: strict, noEmit, erasableSyntaxOnly, verbatimModuleSyntax, allowImportingTsExtensions, noUncheckedIndexedAccess. tsconfig.json gäller all kod som Node kör (module nodenext) och undantar ytor/, nystart/ och node_modules. Den ska gå igenom också nu, när bara verktyg/ och tjanster/realtidskanal finns.',
  '- oxlint.config.ts: kontrollera att Oxlint 1.100.0 läser en inställning i TypeScript. Gör den inte det: använd den form som fungerar och säg det i osakert. nystart/ undantas. Slå på reglerna mot cirklar och mot oanvända importer, och det som underlaget nämner och som faktiskt finns.',
  '- verktyg/prov.ts: letar upp alla filer som slutar på .test.ts (inte i node_modules, .next, nystart eller byggmappar), startar node --test på dem och lämnar samma slutkod. Noll provfiler är ett fel. En mapp som har en undermapp prov/ utan en enda provfil är också ett fel, så att ett felstavat filslut syns. Ett argument begränsar körningen till en mapp. verktyg/prov.test.ts visar båda felen i tillfälliga mappar.',
  '- verktyg/repo.test.ts: (1) ingen fil över 1 MB och inga dockor, spår eller medier i Git (bland annat .glb, .gltf, .fbx, film, ljud; facit är tools/check-repo-limits.mjs och test/delivery/check-repo-limits.mjs i den gamla koden); (2) relativa länkar i Markdown leder till en fil (facit tools/check-documentation.mjs); (3) ingen ny JavaScript (.js, .mjs, .cjs, .jsx) utanför en kort lista med skäl; (4) krav 14 i nystart/slutdomar/KRAV.md: när en basgren är känd (till exempel genom miljövariabeln GITHUB_BASE_REF) prövas filtyp och storlek för varje fil som någon commit i PR:en har lagt till, också om den togs bort igen. nystart/ undantas från 1, 3 och 4 men inte från 2. Varje förbud har ett eget prov som visar att det fäller.',
  '- .gitattributes: alla textfiler har LF i arbetskopian, också på Windows. .gitignore: node_modules, .next, .vercel, alla .env-filer, .claude/, byggmappar och loggar. .cursorignore enligt noten i flyttlistan.',
  '- .githooks/pre-commit: ett sh-skript som kör typer, lint, granser och form. Under tio sekunder, inga prov, inget bygge och inget nät. Det ska gå i Git Bash på Windows och på Linux.',
  '',
  'Kör npm install en gång så att package-lock.json blir till, och prova sedan att npm ci går igenom. Kör npm run typer, npm run lint och npm run prov och redovisa utfallet. granser och form saknar sina filer än; det är väntat.',
])

const GRANSER = uppdrag('granser', 'gränserna', [
  'granser.json',
  'verktyg/granser.ts och verktyg/granser.test.ts',
], [
  GRANSER_FORM,
  '',
  'verktyg/granser.ts läser alla importer i repot och jämför med granser.json. Importläsaren utgår från tools/core-boundary.mjs rad 108 till 206 i den gamla koden, och facit för proven är test/games/core-boundary.mjs. Räkningen av coreSha hör inte hit.',
  '',
  'Det ska fälla:',
  '- regel 1: en import mot läsriktningen, och de två särskilda förbuden (innehall läser aldrig spel, grund/planbok läser aldrig grund/spelbord). Ordningen inne i innehall/ och inne i grund/ står under tabellen i målbildens avsnitt 4 och skrivs in i "mappar".',
  '- regel 2: en relativ import som lämnar sitt paket, och en import av ett paket som inte står i det egna paketets package.json. Paketens beroenden jämförs också med granser.json, åt båda håll.',
  '- regel 3: klockan (Date.now, new Date utan argument, performance.now), Math.random, fetch, process.env och importer av Node-moduler i de rena mapparna. Bara createHash och structuredClone släpps in.',
  '- regel 4: ett tabellnamn med schema som används av en mapp som varken äger eller får läsa tabellen, och SQL utanför grund/, innehall/*/lagring.ts och prov/.',
  '- regel 7: allt som en klientfil drar in, följt genom hela kedjan av importer. Klientfiler är filer med "use client" och allt i spel/*/klient.',
  '- regel 8: spelservern når varken visning eller innehall, följt genom hela kedjan.',
  '- regel 9, andra halvan: syskon läser inte varandra om inte granser.json säger det.',
  '',
  'Varje förbud får ett eget prov som bygger ett litet träd i en tillfällig mapp, kör kontrollen och kräver att just det brottet rapporteras med fil och rad. Ett sista prov kör kontrollen på det riktiga repot och kräver noll brott. Körd som kommando (node verktyg/granser.ts) skriver filen ut brotten och slutar med kod 1 när det finns något.',
  'Jämförelsen mellan vad spelservern når och vad dess Dockerfile kopierar in kommer i etapp 4; skriv det i osakert och bygg det inte nu.',
  'Kör dina prov med node --test verktyg/granser.test.ts.',
])

const FORM = uppdrag('form', 'formen', [
  'verktyg/form.ts och verktyg/form.test.ts',
], [
  GRANSER_FORM,
  '',
  'verktyg/form.ts fäller det som inte är importer:',
  '- regel 6: en rutt i en Next-app (route.ts under ytor/*/app/) som varken anropar skyddad() eller oppen(), och varje fil som innehåller "use server". Kommandona i spelserverns kanal kommer i etapp 4; skriv det i osakert.',
  '- regel 9, första halvan: en speltyp under spel/ eller ett innehållsslag under innehall/ som saknar en del, mätt mot form och vantar i granser.json, åt båda håll.',
  '- regel 10: JSON i innehall/ utanför listan json_i_innehall, och Python utanför tjanster/dealerworker/python.',
  '- trädet: varje mapp på andra nivån under ytor, tjanster, innehall, visning, grund och prov har en package.json och en LAS-MIG.md. Under spel/ gäller det speltypens mapp och dess klient.',
  '',
  'Funktionen tar repots rot och inställningen som argument. Varje förbud får ett eget prov som bygger ett litet träd i en tillfällig mapp och kräver att just det brottet rapporteras. Ett sista prov kör kontrollen på det riktiga repot med den riktiga granser.json och kräver noll brott; finns filen inte än när du provar, kör med inställningen ur uppdraget och säg det i kvittot.',
  'Körd som kommando (node verktyg/form.ts) skriver filen ut brotten och slutar med kod 1 när det finns något.',
  'Kör dina prov med node --test verktyg/form.test.ts.',
])

const WEBB = uppdrag('webb', 'sidan, realtidskanalen och Vercel', [
  'ytor/webb/: package.json (fyll på kedjans start), next.config.ts, tsconfig.json, app/layout.tsx, app/page.tsx, en liten stilfil och LAS-MIG.md',
  'tjanster/realtidskanal/: package.json (fyll på kedjans start), start.ts, ett prov, byggkommandot och LAS-MIG.md',
  'vercel.json',
], [
  'Sidan: en enda enkel sida på svenska som säger att Scout Gaming byggs om. Inga rutter, ingen inloggning, ingen Tailwind och inga bilder. Sidan ska inte visas av sökmotorer förrän lobbyn finns. Säkerhetsrubrikerna i next.config.ts har apps/web/next.config.mjs i den gamla koden som facit; behåll dem som fortfarande har en mening och säg i kvittot vilka du strök och varför. Sätt agentRules: false, så att next dev inte skriver en egen AGENTS.md. Bygget använder Nexts förval, Turbopack.',
  'ytor/webb/package.json får kommandona dev, bygg och typer. typer ska gå utan att sidan först har byggts.',
  '',
  'Realtidskanalen: en liten HTTP-server i start.ts med node:http, utan beroenden. Den svarar på en hälsofråga under /shared-room/ med JSON som säger att den lever och vilken commit den byggdes från, när den uppgiften finns i miljön. Allt annat får 404. Porten läses ur miljön. Facit för hur dagens tjänst lyssnar är apps/speech/server.mjs. Kommandot bygg buntar start.ts till en enda JavaScript-fil med esbuild i en byggmapp som är ignorerad av Git. Provet startar servern på en ledig port och frågar hälsoadressen.',
  '',
  'vercel.json: bara main byggs. Två tjänster, webben och realtidskanalen, med /shared-room/ till kanalen och allt annat till webben. Facit är vercel.json i den gamla koden. Installationen ska hitta låsfilen i roten fast tjänsten ligger i en undermapp; det är risk 6 i målbilden och går inte att prova lokalt, så skriv reservvägen i LAS-MIG.md. Slå upp formen i Vercels dokumentation innan du skriver filen; verktyget mcp__claude_ai_Vercel__search_vercel_documentation finns genom ToolSearch. Ställ bara allmänna frågor där, utan projektets namn.',
  '',
  'Kör: npm run typer -w @scout/ytor-webb, npm run bygg -w @scout/ytor-webb, npm run bygg -w @scout/tjanster-realtidskanal, starta den buntade filen och fråga hälsoadressen, och kör kanalens prov. Det är vanliga byggen av repots egen kod. Starta ingenting hos Vercel.',
])

const CI = uppdrag('ci', 'CI och grenvakten', [
  '.github/workflows/ci.yml',
  '.github/workflows/foreign-branch-guard.yml',
  'verktyg/ci.test.ts och verktyg/grenvakt.test.ts',
], [
  'GitHub kräver två checkar på main, med exakt de här namnen: CI och Foreign branch guard. Båda måste komma från GitHub Actions. Namnet är jobbets name.',
  '',
  'ci.yml: körs på varje PR oavsett basgren, på push till main och för hand. Inget schema och inget sökvägsfilter på flödet. Utkast kör samma sak. Jobb:',
  '- kod: hämtar hela PR:ens historik (krav 14), installerar med npm ci och kör typer, lint, granser, form och prov. Basgrenen ges till provet så att repokontrollen kan pröva varje commit.',
  '- bygg: npm ci och npm run bygg, startar sedan den buntade realtidskanalen och frågar hälsoadressen.',
  '- CI: slutjobbet, med name: CI och if: always(). Det blir rött om något annat jobb föll, avbröts eller hoppades över.',
  'Node-versionen läses ur det fält i package.json som kedjans kvitto pekar ut (nystart/stomme/kedja.json). Varje jobb har en tidsgräns på tio minuter. Rättigheterna är contents: read. Inget jobb läser en hemlighet. Varje action låses till ett helt commit-id; de finns i casinos arbetsflöde (' + a.casino + '/.github/workflows/kontroll.yml) och i den gamla koden (.github/workflows/croupier.yml).',
  '',
  'foreign-branch-guard.yml: körs på pull_request_target, utan att hämta någon kod och utan rättigheter. Jobbet heter Foreign branch guard. Regeln står direkt i filen: PR:en kommer från samma repo, är öppnad av repots ägare och kommer från en gren som börjar med jakob/. Facit för dagens regel är .github/workflows/foreign-branch-guard.yml och tools/foreign-branch-guard.mjs i den gamla koden; grenen preview följer inte med. Inget filter på basgren, så att vakten går att prova mot en provgren före merge.',
  'Värden ur PR:en, som grenens namn, får aldrig stå direkt i ett skript. De ges som miljövariabler. Skriv regeln som ett litet Node-skript direkt i flödet, så att verktyg/grenvakt.test.ts kan plocka ut exakt det skriptet ur filen och köra det med Node på både Windows och Linux. Provet kör rätt gren, fel gren, fel konto och en PR från en kopia av repot, och kräver ja bara för den första.',
  'Flödet läses från main. Den nya vakten körs därför första gången i PR:en efter stommen, och är den trasig då kan ingen PR laga den. Var noga med citattecken och indrag i YAML.',
  '',
  'verktyg/ci.test.ts läser de två filerna som text och kräver: jobbnamnen CI och Foreign branch guard finns exakt, slutjobbet har if: always() och beror på alla andra jobb, inget schema, inget sökvägsfilter, ingen hemlighet, varje action är låst till ett commit-id, grenvakten har inget steg som hämtar kod, och inget värde ur PR:en står direkt i ett skript.',
  'Kör dina prov med node --test verktyg/ci.test.ts verktyg/grenvakt.test.ts.',
])

const REGLER = uppdrag('regler', 'reglerna', [
  'AGENTS.md, CLAUDE.md och README.md i roten',
  'verktyg/LAS-MIG.md',
], [
  'AGENTS.md ryms på en sida, högst 60 rader, och säger det som målbildens avsnitt 9 räknar upp under "Nya AGENTS.md". Lägg till det här, som också gäller:',
  '- En agent går aldrig förbi en check: aldrig --admin, aldrig --no-verify och ingen tvingad push. En PR mergas med gh pr merge <nr> --merge --match-head-commit <sha>, när båda checkarna är gröna.',
  '- I nuläget ändrar bara Jakob main. Utrullning, radering och ändringar i molnet kräver hans ja.',
  '- Hemligheter finns bara lokalt och i molntjänsternas inställningar, aldrig i Git, i en logg eller i ett svar. Läs inte .env-filer.',
  '- Repot är publikt: inga personnamn och inga id:n för andras molnresurser.',
  '- Dokument och kod skrivs på svenska där det går, kort och konkret.',
  '- Tills etapp 8 gäller också nystart/PROTOKOLL.md och nystart/MALBILD.md; säger de olika gäller målbilden.',
  'Skriv reglerna som korta punkter, en regel per rad, med skälet bara där det inte är självklart. Kopiera inget ur den gamla AGENTS.md; den ersätts helt.',
  '',
  'CLAUDE.md: en eller två rader som pekar på AGENTS.md.',
  'README.md: vad scoutgaming är i tre meningar, trädet som det ser ut nu och som det ska bli (kort, ur målbildens avsnitt 2), och hur man startar: npm ci, git config core.hooksPath .githooks, npm run kontroll, och hur sidan startas lokalt. Kommandonas exakta namn står i package.json och i ytor/webb/package.json; läs dem där, och finns de inte än när du skriver, följ uppdragstexten: typer, lint, granser, form, prov, kontroll, bygg.',
  'verktyg/LAS-MIG.md: en kort sida om vad varje fil i verktyg/ gör och hur man lägger till en regel.',
])

const DRIFT = uppdrag('drift', 'driftregistret', [
  'nystart/drift.md',
], [
  'Driftregistret är listan över scoutgamings egna resurser i molnet, med id, läge och vad som ska hända med var och en. Det behövs före raderingen av den gamla koden, eftersom flera id:n bara står i filer som försvinner (krav 10 i nystart/slutdomar/KRAV.md). Det flyttas till tjanster/DRIFT.md i etapp 8.',
  '',
  'Källor, alla i arbetskopian eller i den gamla koden: nystart/tomning.md, nystart/malbild/frysning.md, avsnitt 11 i nystart/MALBILD.md, posterna om molnets låsta namn i nystart/inventering/luckor.json, och i den gamla koden tools/render-services.json, tools/environments.json, docs/operations/IMAGES.md, docs/operations/images.json, docs/operations/ENVIRONMENT-RESTORATION.md (gallringslistan vid rad 247 till 252), services/studio-worker/render.yaml och vercel.json.',
  '',
  'Regler för just den här filen:',
  '- Bara scoutgamings egna resurser får stå med id. Det som hör till ett annat konto, ett labb eller ett annat projekt står som en rad utan id, märkt "rörs inte", med hänvisning till den gamla filen i historiken.',
  '- Inga hemligheter, inga anslutningssträngar, inga värden på miljövariabler. Namn på miljövariabler går bra.',
  '- Inga personnamn och inga namn på dealrar. Skriv "dealerplats 1" och så vidare.',
  '- Läs ingenting i molnet. Varje rad säger vilken fil uppgiften kommer ur och när den lästes; det som inte är läst mot tjänsten står som "inte läst mot tjänsten".',
  '',
  'Form: en tabell per tjänst (Vercel, Render, Neon, Blob, RunPod, GitHub, övriga), med kolumnerna resurs, id, läge, bygger den av sig själv från main, vad som ska hända och i vilken etapp. Överst en kort lista "Före merge av stommen": det som måste vara sant innan main byter innehåll, till exempel vilka tjänster som fortfarande bygger från main och vad som händer med dem när den gamla koden försvinner. Sist en lista över det som källorna säger olika om.',
])

const HOP = uppdrag('hopsattning', 'hopsättningen', [
  'Du får ändra i alla stommens filer utanför nystart/, men bara så mycket som skarvarna kräver.',
  'nystart/stomme/hopsattning.json (ditt kvitto)',
], [
  'Sju agenter har skrivit var sin del. Deras kvitton ligger i nystart/stomme/. Läs dem alla först, särskilt fälten till_andra och osakert.',
  '',
  'Gör det här, i ordning:',
  '1. För in det som kvittona ber om i till_andra, om det är rimligt. Det du inte för in säger du med skäl.',
  '2. Behövs ett nytt beroende: lägg det i rätt package.json med exakt version och kör npm install. Annars: kör npm ci och kräv att det går igenom utan att låsfilen ändras.',
  '3. Kör npm run kontroll tills det är grönt. Rätta skarvfel med minsta möjliga ändring i den fil där felet sitter. Stäng inte av en kontroll för att bli grön; går en kontroll inte att få grön skriver du det i osakert.',
  '4. Kör npm run bygg. Starta den buntade realtidskanalen och fråga hälsoadressen.',
  '5. Kör hooken .githooks/pre-commit med sh och mät tiden.',
  '6. Visa att stommen fäller tre avsiktliga fel, ett i taget, och ta bort vart och ett efteråt: (a) ett typfel i en ny fil under verktyg/ ska göra npm run typer rött; (b) en förbjuden import, till exempel från tjanster/realtidskanal in i ytor/webb, ska göra npm run granser rött; (c) en mapp med prov/ där provfilens filslut är felstavat ska göra npm run prov rött. Skriv kommandot, slutkoden och den rad i utskriften som visar felet.',
  '7. Kontrollera till sist med git status att inga provfiler, byggmappar eller tillfälliga filer ligger kvar ospårade, och att node_modules, .next och byggmappen är ignorerade.',
  '',
  'Du får köra npm install och npm ci. Du gör ingen commit och ingen git add.',
])

const GRANSKARE = [
  { id: 'ci', titel: 'CI och grenvakten', text: [
    'Läs .github/workflows/ci.yml, .github/workflows/foreign-branch-guard.yml, verktyg/ci.test.ts, verktyg/grenvakt.test.ts och verktyg/prov.ts.',
    'Försök hitta: ett sätt att få checken CI grön fast ett jobb föll, avbröts, hoppades över eller körde noll prov; ett sätt att komma förbi grenvakten (en kopia av repot, ett annat konto, ett grennamn med konstiga tecken, ett värde ur PR:en som hamnar i ett skript); ett fel i YAML eller i det inbäddade skriptet som gör att vakten aldrig blir grön, vilket skulle låsa main; en action som inte är låst till ett commit-id; en hemlighet eller en rättighet som inte behövs; ett jobb som kan ta längre tid än sin gräns.',
    'Kör det inbäddade skriptet själv med olika miljövariabler. Jämför checknamnen tecken för tecken med CI och Foreign branch guard.',
  ] },
  { id: 'granser', titel: 'gränserna och formen', text: [
    'Läs granser.json, verktyg/granser.ts, verktyg/form.ts och deras prov, och målbildens avsnitt 4.',
    'Gå igenom regel 1 till 10 en i taget: finns kontrollen, och finns ett prov som verkligen faller när kontrollen tas bort? Pröva det genom att i en kopia i en tillfällig mapp stänga av en kontroll i taget och köra proven. Försök också skriva ett litet träd som bryter mot en regel men går igenom: en import genom en mellanfil, ett dynamiskt import(), en re-export, en sökväg med .. som lämnar paketet, ett tabellnamn satt ihop av delar, "use server" med andra citattecken, en JSON-fil i innehall/ med annat filslut.',
    'Säg också om någon kontroll fäller sådant som är riktigt, så att den kommer att stängas av i etapp 4.',
  ] },
  { id: 'regler', titel: 'reglerna, dokumenten och det publika repot', text: [
    'Läs AGENTS.md, CLAUDE.md, README.md, alla LAS-MIG.md, nystart/drift.md och målbildens avsnitt 2, 4, 9, 11 och 14.',
    'Hitta: en regel i AGENTS.md som säger emot målbilden eller Jakobs beslut i avsnitt 14; något ur listan "Nya AGENTS.md" i avsnitt 9 som saknas; ett kommando i README som inte finns i package.json; ett träd i README som inte stämmer med det som finns.',
    'Sök sedan igenom varje ny fil utanför nystart/, och nystart/drift.md, efter sådant som inte får ligga i ett publikt repo: nycklar, anslutningssträngar, värden på miljövariabler, personnamn, lokala sökvägar, e-postadresser, nätadresser till andra projekt och id:n för resurser på andra konton. I drift.md: stämmer varje id med källan den anger, och saknas någon resurs som källorna nämner?',
  ] },
  { id: 'kedja', titel: 'kedjan och bygget', text: [
    'Läs package.json, package-lock.json, tsconfig.bas.json, tsconfig.json, oxlint.config.ts, verktyg/prov.ts, verktyg/repo.test.ts, .gitignore, .gitattributes, .cursorignore, .githooks/pre-commit, ytor/webb/, tjanster/realtidskanal/ och vercel.json.',
    'Hitta: en version som inte är exakt låst eller som skiljer sig mellan package.json och låsfilen; en typregel ur underlaget som saknas eller inte verkar (skriv en fil som borde ge fel och se att den gör det); en lintregel som inte körs; ett sätt att få npm run prov grönt med noll prov eller med ett prov som inte hittas; en lucka i repokontrollen (en stor fil, en docka, en film, en JavaScript-fil, en bruten länk, en fil som läggs till och tas bort i samma PR); något i .gitignore som släpper igenom en .env-fil eller en byggmapp; en hook som inte går på Windows eller Linux eller tar över tio sekunder.',
    'Jämför vercel.json med Vercels dokumentation (mcp__claude_ai_Vercel__search_vercel_documentation genom ToolSearch, bara allmänna frågor): finns nycklarna, och byggs verkligen bara main? Kontrollera säkerhetsrubrikerna i next.config.ts mot den gamla apps/web/next.config.mjs.',
    'Du får köra npm run kontroll och npm run bygg för att se utfallet, men ändra inget.',
  ] },
]

function granskning(g) {
  return [
    HUVUD,
    '',
    '=== Ditt uppdrag: granska ' + g.titel + ' (id granskning-' + g.id + ') ===',
    '',
    'Stommen är skriven och hopsatt. Din uppgift är att försöka fälla den, inte att bekräfta den. Kvittona från dem som skrev ligger i nystart/stomme/.',
    'Du ändrar ingenting i arbetskopian utom ditt eget kvitto. Egna försök gör du i en kopia i en tillfällig mapp utanför arbetskopian, som du tar bort efteråt.',
    '',
    ...g.text,
    '',
    'Varje fynd har ett nummer, ett allvar (fel: något går sönder eller ett skydd saknas; lucka: något målbilden kräver är inte gjort; smasak), fil och rad, ett påstående, beviset (kommandot du körde och vad det gav, eller raden du läste) och ett förslag. Ett fynd utan bevis räknas inte. Under haller skriver du det du försökte fälla men som höll.',
    'Skriv svaret som JSON till nystart/stomme/granskning-' + g.id + '.json och lämna samma svar.',
  ].join('\n')
}

phase('Kedja')
const kedja = await agent(KEDJA, { label: 'kedja', phase: 'Kedja', schema: KVITTO, model: 'opus', effort: 'high' })
if (!kedja) throw new Error('Kedjan gav inget kvitto. Kör om från början.')
log('Kedjan klar: ' + kedja.filer.length + ' filer. Osäkert: ' + kedja.osakert.length + '.')

phase('Delar')
const DELAR = [
  { id: 'granser', text: GRANSER },
  { id: 'form', text: FORM },
  { id: 'webb', text: WEBB },
  { id: 'ci', text: CI },
  { id: 'regler', text: REGLER },
  { id: 'drift', text: DRIFT },
]
const delar = await parallel(
  DELAR.map((d) => () => agent(d.text, { label: d.id, phase: 'Delar', schema: KVITTO, model: 'opus', effort: 'high' })),
)
const utan = DELAR.filter((d, i) => !delar[i]).map((d) => d.id)
if (utan.length) log('Delar utan kvitto: ' + utan.join(', ') + '. Hopsättningen får säga vad som saknas.')
log('Delarna klara: ' + delar.filter(Boolean).length + ' av ' + DELAR.length + '.')

phase('Hopsättning')
const hop = await agent(
  HOP + (utan.length ? '\n\nDe här delarna lämnade inget kvitto och kan vara halvfärdiga: ' + utan.join(', ') + '. Säg i osakert vad som saknas.' : ''),
  { label: 'hopsättning', phase: 'Hopsättning', schema: KVITTO, model: 'opus', effort: 'high' },
)
log('Hopsättningen: ' + (hop ? hop.provat.length + ' kommandon redovisade, osäkert ' + hop.osakert.length + '.' : 'uteblev.'))

phase('Granskning')
const fynd = await parallel(
  GRANSKARE.map((g) => () => agent(granskning(g), { label: 'granskare:' + g.id, phase: 'Granskning', schema: FYND, model: 'opus', effort: 'high' })),
)
const alla = fynd.filter(Boolean).flatMap((f) => f.fynd.map((x) => ({ granskare: f.granskare, ...x })))
const utanGranskning = GRANSKARE.filter((g, i) => !fynd[i]).map((g) => g.id)
if (utanGranskning.length) log('Granskare utan svar: ' + utanGranskning.join(', ') + '.')
log('Granskningen: ' + alla.length + ' fynd (' + alla.filter((x) => x.allvar === 'fel').length + ' fel, ' + alla.filter((x) => x.allvar === 'lucka').length + ' luckor, ' + alla.filter((x) => x.allvar === 'smasak').length + ' småsaker).')

phase('Rättning')
let ratt = null
if (alla.length) {
  ratt = await agent(
    [
      HUVUD,
      '',
      '=== Ditt uppdrag: rätta granskningens fynd (id rattning) ===',
      '',
      'Fyra granskare har försökt fälla stommen. Deras svar ligger i nystart/stomme/granskning-*.json, och fynden står också här nedan.',
      'Du får ändra i alla stommens filer utanför nystart/, och i nystart/drift.md. Du får köra npm install om ett fynd kräver ett beroende.',
      '',
      'För varje fynd: pröva först om det stämmer, genom att göra om beviset. Stämmer det: rätta det i den fil där felet sitter, och lägg till eller skärp ett prov när fyndet visar att ett prov saknades. Stämmer det inte, eller säger det emot målbilden: avvisa det med skäl. Stäng aldrig av en kontroll för att slippa ett fynd. Det som kräver ett beslut av ledaren eller Jakob lägger du under kvar_for_ledaren.',
      'Kör till sist npm run kontroll och npm run bygg och redovisa utfallet. Kontrollera med git status att inga tillfälliga filer ligger kvar.',
      'Skriv svaret som JSON till nystart/stomme/rattning.json och lämna samma svar: atgardade (granskare, nr, vad), avvisade (granskare, nr, skal), kontroll (kommando, utfall) och kvar_for_ledaren.',
      '',
      'Fynden:',
      JSON.stringify(alla, null, 1),
    ].join('\n'),
    { label: 'rättning', phase: 'Rättning', schema: RATTNING, model: 'opus', effort: 'high' },
  )
}
log('Rättningen: ' + (ratt ? ratt.atgardade.length + ' åtgärdade, ' + ratt.avvisade.length + ' avvisade, ' + ratt.kvar_for_ledaren.length + ' kvar för ledaren.' : alla.length ? 'uteblev.' : 'inga fynd att rätta.'))
