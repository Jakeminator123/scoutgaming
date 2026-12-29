# Förslag: mappträd efter produktens ord

Den här arkitekten har utgått från en enda fråga: hittar någon som aldrig sett repot rätt mapp på första försöket? Därför svarar varje huvudmapp på en sorts fråga. En roll finns i `ytor/`, ett spel i `spel/`, ett slags innehåll i `innehall/` och ett steg i studion i `ytor/studio/app/`.

Dagens kod är läst på `09a3002b`, games på `ef1210e7` (32 ändringar var inte committade när jag läste) och casino på `27cce132`. Sökvägar utan rot gäller scoutgaming. Inga prov eller byggen är körda. Ny kod som nämns finns inte ännu; det är förslag.

## 1. Trädet

Sex huvudmappar räcker: `ytor`, `spel`, `innehall`, `grund`, `tjanster` och `verktyg`. Mapparna skrivs utan å, ä och ö, som games redan gör (`rorelser`, `gemensamt`).

```text
scoutgaming/
├─ ytor/                       Det man ser. En mapp per roll; varje mapp är en egen Next-app.
│  ├─ spelare/                 Spelaren. Adress /. Publik, har ingen databasnyckel.
│  │  ├─ app/                  Entrén (/), logga-in med rollval, lobby, spel/[bolag]/[spel], konto.
│  │  ├─ delar/                Komponenter som bara spelaren ser.
│  │  └─ spelklienter.ts       En rad per speltyp: vilken klient som ritar spelbordet.
│  ├─ spelbolag/               Spelbolaget. Adress /spelbolag.
│  │  └─ app/                  mina-spel, nytt-spel, rapport, team.
│  ├─ chef/                    Chefen. Adress /chef.
│  │  └─ app/                  oversikt (ekonomi per bolag och valuta), bolag/[bolag].
│  └─ studio/                  Utvecklaren. Adress /studio.
│     ├─ app/1-input/          Skanna med webbkamera, ladda upp film, ladda upp bilder. Samtycke.
│     ├─ app/2-docka/          Köp av yta, riggning, granskning, godkänd version.
│     ├─ app/3-rorelser/       Nivå 1 till 4, uppspelning, lägga in extra klipp.
│     ├─ app/4-gra-studio/     Dockan i 3D med val av bord och bakgrund. Spara konfigurationen.
│     ├─ app/5-lagg-ut/        Tilldela bolag, publicera som spel.
│     └─ app/bibliotek/        Allt sparat: dockor, bord, bakgrunder, rörelser, utlagda spel.
├─ spel/                       Bara speltyper. Varje mapp har samma fem undermappar.
│  ├─ speltyper.ts             Listan över speltyper: namn och kontrakt.
│  ├─ blackjack/
│  │  ├─ karna/                Ren spelkärna utan nät och databas: regler.ts, runda.ts, sko.ts, skobevis.ts.
│  │  ├─ spelbord/             Serverns bord: koordinator.ts (platser, insatser, beslut), tider.ts, avrakning.ts.
│  │  ├─ klient/               Det spelaren ser och trycker på: Spelbord.tsx, Konsol.tsx, kort.ts, marker.ts, tangenter.ts.
│  │  ├─ kontrakt/             Det server och klient delar: kommandon.ts, lage.ts, handelser.ts, granser.ts.
│  │  └─ prov/                 Prov för regler, sko, pengar vid bordet och samtidighet.
│  └─ (roulette/)              Skapas den dag roulette byggs, med samma fem mappar. Ingen tom mapp nu.
├─ innehall/                   Studions innehåll. Mapparna äger format och regler, inte filerna själva.
│  ├─ dockor/                  GLB-dockor: format.ts, kontroll.ts, lagring.ts, visning.ts.
│  ├─ rigg/                    Skelettets standard, läst av både TypeScript och Python.
│  │  ├─ leder.json            Ledernas namn. Bredvid: mimik.json och handprofiler.json.
│  │  ├─ kontroll.ts           Säger varför en GLB inte kan spela rörelserna.
│  │  └─ drivning/             Räknar ut ledernas lägen ur en rörelse i three.js.
│  ├─ bord/                    Samma fyra filer, för filt, yta, sko och låda.
│  │  └─ matt/                 Bordsformens mått. Bara studiobord.ts från början.
│  ├─ bakgrunder/              Samma fyra filer: rum med ljus, horisont, källa och licens.
│  ├─ rorelser/                Samma fyra filer: ett klipp i 30 bilder per sekund med start- och slutankare.
│  ├─ rorelseschema/           Samma fyra filer: vilka klipp som spelas när, i nivå 1 till 4.
│  │  └─ blackjack/            Vilka spelhändelser som måste ha en rörelse (krav.json).
│  ├─ konfiguration/           Samma fyra filer: dealer, bord och bakgrund som ett sparat, låst val.
│  ├─ visning/                 Bygger 3D-bilden av en konfiguration: kamera.ts, ljus.ts, scen.ts.
│  └─ startpaket/              Startinnehållet som register med sha256 och licens. Filerna ligger i Blob.
├─ grund/                      Det alla spel och ytor delar.
│  ├─ konton/                  Inloggning, lösenord, sessioner, roller, behörighetspolicy.
│  ├─ bolag/                   Spelbolag, medlemskap, team, journal.
│  ├─ planbok/                 Saldo, reservation, journal, avräkning, ekonomirapport.
│  ├─ spelbord/                Maskineriet för delade bord: lås, kvitton, klocka, revisionskedja, utkorg.
│  ├─ publicering/             Spel, spelversion, tilldelning, lobbyns katalog, pausa och öppna.
│  ├─ slump/                   Kryptografisk slump med kvitto per dragning.
│  ├─ databas/                 Anslutning, transaktion, roller och schema/0001-grundschema.sql.
│  ├─ filer/                   Privata filer i Blob: spara, prova sha256, lämna ut, radera.
│  ├─ jobb/                    Kö för dealerworkern: atomisk hämtning, betalt köp högst en gång.
│  ├─ ingress/                 Signerar och prövar trafiken mellan Vercel och spelservern.
│  └─ utseende/                Färger, typsnitt, knappar och diagram i casinos stil.
├─ tjanster/                   Det som kör utan egen sida.
│  ├─ spelserver/              Render. Enda processen som kör spel och rör pengar. Dockerfile, spel.ts.
│  ├─ realtidskanal/           Vercel. Bordets socket från webbläsaren till spelservern.
│  └─ dealerworker/            Render. start.ts tar jobb; python/ mäter och riggar; export/ gör spelvarianten.
├─ verktyg/
│  ├─ kontroll/                granser.ts, form.ts, namn.ts: reglerna i avsnitt 2.
│  ├─ prov/                    Startar riktig PostgreSQL. Neutral fixtur för bolag, spel och konfiguration.
│  └─ drift/                   Miljöer, projekt-id och manuell deploy låst till en commit.
├─ .github/workflows/          Två flöden: CI och Foreign branch guard.
├─ README.md                   «Jag letar efter» med mapp, och ordlistan.
├─ AGENTS.md, CLAUDE.md        De nya reglerna.
└─ package.json, package-lock.json, tsconfig.bas.json, vercel.json
```

**Ordlista.** Tre ord har två betydelser i dag. Ordlistan ligger i README och gäller mappar, tabeller och text på skärmen.

| Ord | Betyder alltid | Bor i |
|---|---|---|
| Bord | Möbeln man väljer i studion | `innehall/bord` |
| Spelbord | Platsen där en runda spelas | `spel/<speltyp>/spelbord`, `grund/spelbord` |
| Speltyp | Blackjack, roulette | `spel/` |
| Spel | Ett publicerat spel hos ett bolag | en rad i databasen, ägd av `grund/publicering` |
| Konfiguration | Dealer, bord och bakgrund, sparat tillsammans | `innehall/konfiguration` |
| Dealer | En docka med ett rörelseschema | `innehall/dockor` och `innehall/rorelseschema` |

**Samma ord på tre ställen.** En dealer ligger aldrig i Git. Repot är publikt, dockorna är 54 till 81 MB och rörelserna kommer från film av verkliga personer. Mappen `innehall/dockor` äger formatet, tabellen `innehall.dockor` äger versionerna och Blob-prefixet `innehall/dockor/<id>/<version>/` äger filerna. Den som kan ett av namnen kan alla tre.

**Språk i koden.** Mappar, nya filer, tabeller och nya begrepp är på svenska. Namn inne i kod som flyttas behålls på engelska tills filen ändå skrivs om. Annars blandas flytten av pengakod med ett namnbyte.

## 2. Gränser

Tio regler räcker, och alla går att kontrollera utan en människa. Grunden finns redan: `tools/core-boundary.mjs` (311 rader) läser importer med en egen lexer och underkänner spelkärnan om den importerar fel. Det verktyget skrivs om till `verktyg/kontroll/granser.ts` och får gälla hela repot.

| # | Regel | Så kontrollerar en maskin den |
|---|---|---|
| 1 | Riktningen är `ytor` och `tjanster` → `spel` → `innehall` → `grund`. Ingen importerar uppåt. En yta importerar aldrig en annan yta, och en speltyp aldrig en annan speltyp. | `granser.ts` läser alla importer mot en tabell i en fil. |
| 2 | Över en paketgräns nås bara det som paketets `exports` räknar upp. Relativa sökvägar ut ur paketet är förbjudna. | Node vägrar själv (se avsnitt 5). `granser.ts` stoppar de relativa sökvägarna. |
| 3 | Spelkärnan får bara använda sig själv, `grund/slump` och `createHash`. Ingen klocka, inget nät, ingen SQL, ingen egen slump. | `granser.ts`, med dagens regler ur `services/game/games/core-boundary.json`. Undantagslistan ska vara tom; i dag har den fyra poster. |
| 4 | Bara `grund/planbok` skriver saldo, reservation, journal och avräkning. Den anropas bara inne i bordets transaktion i spelservern. | Databasrollerna: bara spelserverns roll har skrivrätt i schemat `planbok`. Ett prov loggar in som varje annan roll och kräver nej. |
| 5 | SQL finns bara i `grund/` och i filer som heter `lagring.ts` i `innehall/`. Varje del av `grund/` har ett databasschema med mappens namn och skriver bara i det. | `granser.ts` letar SQL-ord och schemanamn per mapp. |
| 6 | Varje ändring tar emot en aktör som bara `grund/konton` kan skapa. Rätten prövas på servern, efter lås och före skrivning, och journalraden skrivs i samma transaktion. | Typen har ingen publik konstruktor, så fel anrop faller i typkontrollen. Ett tabellstyrt prov kör varje skrivande funktion med fel bolag och kräver nej. |
| 7 | Kod för webbläsaren (`klient`, `visning`) importerar aldrig `karna`, `spelbord`, `lagring`, `planbok` eller `databas`. Serverkod importerar aldrig `klient`. | `granser.ts`. |
| 8 | Kod namnger aldrig en dealer, ett bord, en bakgrund eller ett bolag. | `namn.ts` tar alla id ur `innehall/startpaket` och letar efter dem i övrig kod. Id börjar med slaget (`rum-`, `docka-`, `bord-`), så att sökningen inte träffar vanliga ord. |
| 9 | Varje speltyp har `karna`, `spelbord`, `klient`, `kontrakt` och `prov`. Varje innehållsslag har `format.ts`, `kontroll.ts`, `lagring.ts` och `visning.ts`. | `form.ts` jämför mapparna. `rigg`, `visning` och `startpaket` är de enda undantagen. |
| 10 | Python finns bara i `tjanster/dealerworker/python`. Den får en mapp in och lämnar en mapp ut, utan nycklar till databas eller Blob. | `granser.ts` letar filändelser. Ett prov startar Python med workerns lista över tillåtna miljövariabler. |

Regel 3 är också skälet till att dagens koordinator måste ändras vid flytten. Den importerar presentation och film på rad 11 till 13 i `services/game/games/blackjack/table/coordinator.mjs`, och en dealer utan film kan därför stoppa ett utfall.

## 3. Var produkten bor

Varje del av produkten har en plats, och adressen säger mappen: `/chef` bor i `ytor/chef`, `/studio` i `ytor/studio`, `/spelbolag` i `ytor/spelbolag` och allt annat i `ytor/spelare`.

| Produktdel | Mapp | Kommentar |
|---|---|---|
| Inloggning och rollval | `ytor/spelare/app/logga-in` och `grund/konton` | En inloggning för alla. Spelaren hamnar i lobbyn, bolaget i sin yta, och ett Scout-konto får två knappar: Chef eller Utvecklare. |
| Chefens översikt | `ytor/chef/app/oversikt` | Siffrorna kommer från `grund/planbok/rapport.ts`, en rad per bolag och valuta. |
| Studio steg 1, input | `ytor/studio/app/1-input` | Mätning i `dealerworker/python/matning`. |
| Studio steg 2, docka och rigg | `ytor/studio/app/2-docka` | Format i `innehall/dockor` och `innehall/rigg`, jobb i `grund/jobb`, riggen i `dealerworker/python/rigg`. |
| Studio steg 3, rörelser | `ytor/studio/app/3-rorelser` | Editorn från casinos `dockan/rorelseeditor`. Format i `innehall/rorelser` och `innehall/rorelseschema`. |
| Studio steg 4, grå studion | `ytor/studio/app/4-gra-studio` | 3D-scenen i `innehall/visning`, samma som spelaren ser. |
| Studio steg 5, lägg ut | `ytor/studio/app/5-lagg-ut` | Samma funktion i `grund/publicering` som bolaget använder. |
| Spelbolagets yta | `ytor/spelbolag` | Väljer en tilldelad konfiguration, namn, språk och gräns. |
| Entré och lobby | `ytor/spelare/app` | Listan kommer från `grund/publicering/katalog.ts` genom spelservern. |
| Spelbordets klient | `spel/blackjack/klient` | Sidan i `ytor/spelare` är bara en ram runt den. |
| Spelservern | `tjanster/spelserver` | Startar, tar emot, slår upp speltypen i `spel.ts`. Inga regler här. |
| Plånbok och avräkning | `grund/planbok` | En avräkningsrad per spelare och runda i samma transaktion som utbetalningen. Raden bär spelets bolag och spelarens bolag. |
| Bolag och behörighet | `grund/bolag` och `grund/konton/behorighet.ts` | Chefen skapar bolag och kan öppna, pausa och ta bort deras spel. Bolaget sköter sitt team. |
| Publicering av spel | `grund/publicering` | Ny låst spelversion, ny pekare och journalrad under bolagslås. |
| Realtidskanalen | `tjanster/realtidskanal` | Dagens `apps/speech` utan taladresserna. |
| Python-workern | `tjanster/dealerworker` | TypeScript tar jobbet, sköter köp och filer; Python räknar. |

**En inloggning i stället för tre.** Det är mitt val, inte Jakobs beslut. Spelets inloggning tar redan emot både Scout-konton och spelarkonton och ger administratören Scouts kaka (`services/game/storage/async-player-auth.mjs:226-241`). Namnen är redan unika över alla kontotyper (`packages/studio-access/server/account-credentials.mjs:8-28`). Skillnaden blir att en inloggning ger exakt en kaka, så att de tre kakorna aldrig godkänner varandra. Vill Jakob ha skilda sidor flyttas bara sidan; `grund/konton` är densamma.

**Studion och spelaren ser samma bild.** `innehall/visning` är den enda koden som bygger 3D-scenen. Casinos `byggScen` läser i dag sina val ur adressfältet (`dockan/editor/scen.ts:146, 158, 160, 282`). Den skrivs om så att en konfiguration är argumentet.

**Rörelsen väljs av klienten.** Servern skickar bara spelhändelser (kort delat, kort vänt, avräknat, din tur). Klienten slår upp klippet i rörelseschemat. Dealern kan därför aldrig stoppa ett utfall.

## 4. Lägga till något nytt

Ett nytt spel är kod. En ny dealer, ett nytt bord, en ny bakgrund och en ny rörelse är innehåll och kräver ingen kodändring, så länge bordsformen är densamma.

### Ett nytt spel: roulette

1. Skapa `spel/roulette/package.json` och de fem mapparna. Kontrollen `form.ts` är röd tills alla finns.
2. Skriv `kontrakt/kommandon.ts`, `lage.ts`, `handelser.ts` och `granser.ts` först. Då kan server och klient byggas var för sig.
3. Skriv `karna/regler.ts` och `karna/runda.ts` med slump från `grund/slump`, och prov i `prov/`.
4. Skriv `spelbord/koordinator.ts` och `spelbord/avrakning.ts` ovanpå `grund/spelbord`. Lås, kvitton, klocka och plånbok återanvänds.
5. Skriv `klient/Spelbord.tsx`.
6. Lägg till tre rader: i `spel/speltyper.ts`, `tjanster/spelserver/spel.ts` och `ytor/spelare/spelklienter.ts`.
7. Skriv `innehall/rorelseschema/roulette/krav.json`. Roulette behöver också en egen bordsform, se nedan. Ingen ny tabell behövs om läget sparas som JSON, som dagens bord gör (`ops/neon-game/009-shared-blackjack.sql`).

### En ny dealer

Ingen fil skapas i Git. Utvecklaren går igenom stegen, och varje steg lämnar en låst version efter sig.

| Steg | Rad i databasen | Fil i Blob |
|---|---|---|
| 1 Input | `innehall.underlag` med samtycke och valda porträtt | `innehall/dockor/<id>/underlag/` |
| 2 Docka | `jobb.jobb`, sedan `innehall.dockor` med sha256 och förra versionen | `innehall/dockor/<id>/<version>/hel.glb` och `spel.glb` |
| 3 Rörelser | Ny rad i `innehall.rorelseschema` bara om schemat ändras | `innehall/dockor/<id>/<version>/rorelser.json`, omräknade för dockan |
| 4 Grå studio | `innehall.konfiguration` med dealer, bord och bakgrund | ingen |
| 5 Lägg ut | `publicering.tilldelningar`, `publicering.spel`, `publicering.spelversioner`, `bolag.journal` | ingen |

### Ett nytt bord

1. Öppna biblioteket, välj Nytt bord och sätt filt, tryck, yta, sko och låda. Ladda upp en textur om den saknas.
2. `innehall/bord/kontroll.ts` prövar värdena och `lagring.ts` sparar en ny rad i `innehall.bord`. Texturen hamnar i `innehall/bord/<id>/<version>/`.
3. En ny bordsform är något annat. Den kräver `innehall/bord/matt/<form>.ts` och nya eller omräknade rörelser, eftersom rörelserna är punkter i bordets koordinater.

### En ny bakgrund

1. Ladda upp en 360-gradersbild i biblioteket och fyll i namn, källa och licens. Ljus, vridning och horisont ställs in med bilden framme.
2. `innehall/bakgrunder/kontroll.ts` kräver samma fält som casinos `scenen/rum.json`: storlek, sha256, licens, källa, ljus och horisont.
3. En rad i `innehall.bakgrunder` och en fil i `innehall/bakgrunder/<id>/<version>/`. Bakgrunden syns direkt i steg 4.

### En ny rörelse i ett rörelseschema

1. Gör klippet i rörelseeditorn i steg 3, eller ladda upp en `rorelse.json`. Ge det ett neutralt id; dagens id innehåller personnamn, till exempel `fler-<personnamn>-vila-1` i games `spel/blackjack/rorelseschema.json`.
2. `innehall/rorelser/kontroll.ts` kräver 30 bilder per sekund, rätt bordsform och att första och sista posen är ett känt ankare. Raden hamnar i `innehall.rorelser`.
3. Öppna schemat, välj nivå och plats mellan två ankare och lägg in klippet. `innehall/rorelseschema/kontroll.ts` stoppar en skarv där poserna skiljer sig, som games gör i dag (`spel/blackjack/level-3.ts:33`), och prövar mot `krav.json` att varje spelhändelse har en rörelse.
4. Schemat sparas som en ny version. Redan utlagda spel behåller den gamla tills de publiceras på nytt.

## 5. Bygge och drift

Sju enheter kör: fem på Vercel och två på Render. Det är lika många Vercel-tjänster som i dag plus en (`vercel.json` har `speech`, `web`, `studio` och `admin`).

| Enhet | Var | Bygge | Så körs TypeScript |
|---|---|---|---|
| `ytor/spelare`, `ytor/spelbolag`, `ytor/chef`, `ytor/studio` | Vercel, ett projekt | `next build` per app | Next kompilerar appen och paketen i `spel`, `innehall` och `grund`. |
| `tjanster/realtidskanal` | Vercel, Node-tjänst | inget | Okänt om ingången får heta `.ts`. Reserv: en rad JavaScript som importerar resten. |
| `tjanster/spelserver` | Render, Docker | bara `npm ci` | `node tjanster/spelserver/start.ts` utan byggsteg. |
| `tjanster/dealerworker` | Render, Docker | Node, Python, Blender och FFmpeg i samma avbild | `node start.ts` startar Python per jobb. |

- **Pakethanterare: npm med workspaces.** En `package.json` och ett lås i roten ersätter dagens sex `package-lock.json`. Paketen heter efter mappen, till exempel `@scout/blackjack` och `@scout/planbok`.
- **Node kör `.ts` direkt.** Jag provade i en tillfällig mapp med Node 24.22.3: ett länkat paket med `.ts` i `exports` gick att importera, och en fil utanför `exports` nekades med `ERR_PACKAGE_PATH_NOT_EXPORTED`. Games och casino kör redan sina skript så (`package.json` i båda). Koden får bara använda typer som kan strykas, alltså inga `enum`. Typkontrollen är ett eget steg med `tsc --noEmit`.
- **Versioner som redan finns i repot:** Node 24.22.2 i motorns avbild (`ops/cloud/Dockerfile.game:5`), TypeScript 7.0.2, Next 16.4.5 och React 19.3.0 (`apps/web/package.json`). Three 0.180.0 används i både casino och games.
- **CI har en obligatorisk check, `CI`,** med fem steg: typkontroll, reglerna i avsnitt 2, prov utan databas, databasprov mot riktig PostgreSQL och bygge av de appar som ändrats. `Foreign branch guard` blir ett fristående flöde som inte läser andra mappar.
- **Deploy.** Spelservern och dealerworkern deployas för hand och låst till en commit. Adressregler och mappnamn i `vercel.json` ändras i samma commit.

Okänt, och bör provas med en nästan tom yta i etapp 3:
1. Om Vercels `services` kan installera från ett gemensamt lås i roten. I dag har varje tjänst eget lås och når `packages/` med `file:`. Det är reserven.
2. Hur stor dealerworkerns avbild blir och hur mycket minne riggningen behöver. Kedjan har aldrig körts på Linux. Casino kör Blender i Docker på Render (`casino/render.yaml`), så den delen är prövad.
3. Vad fem tjänster på Vercel och två på Render kostar per månad.

## 6. Från dagens kod

Kärnan kan flyttas nästan ordagrant, men bordets lagring behöver delas i en gemensam del och en blackjackdel. Flytta i ordningen databas, slump, pengar, konton, bord. Då är varje steg provat innan nästa vilar på det.

| Dagens sökväg | Rader | Ny plats | Att göra vid flytten |
|---|---:|---|---|
| `services/game/games/blackjack/{core,round,shoe-proof}.mjs` | 618 | `spel/blackjack/karna` | Bara sökvägar och typer. |
| `packages/shared/blackjack-shoe-rules.mjs` | 21 | `spel/blackjack/karna/sko.ts` | Innehållet i regelobjektet ändras inte. |
| `packages/game-rng/index.mjs`, `services/game/games/secure-random.mjs` | 314 | `grund/slump` | Bara typer. |
| `…/blackjack/table/{ports,postgres-runtime}.mjs` | 396 | `grund/spelbord` | Koordinatorn skickas in. I dag är blackjacks förval i `postgres-runtime.mjs:57`. |
| `…/blackjack/table/postgres-store.mjs` | 328 | `grund/spelbord/lagring.ts` | Tre blackjackdelar lyfts ut: aktiva händer (rad 197), skor (rad 239 till 252) och fasta tider (rad 318 till 319). Låset på spelarraden (rad 163) blir en funktion i `grund/planbok`. |
| `…/blackjack/table/audit-chain.mjs` | 81 | `grund/spelbord/kedja.ts` | `shoeClosingEvidence` (rad 32 och framåt) går till `spel/blackjack/spelbord`. Kedjan får en egen `digest`, som i dag lånas ur skobeviset (rad 5). |
| `…/blackjack/table/coordinator.mjs` | 970 | `spel/blackjack/spelbord/koordinator.ts` | Rad 11 till 13 bort. Fasta steg per händelse i `tider.ts`. |
| `…/blackjack/table/postgres-wallet.mjs` | 144 | `grund/planbok` | Nya schemanamn. Avräkningsraden är ny. |
| `ops/neon-game/008-shared-wallet.sql`, `009-shared-blackjack.sql` | – | `grund/databas/schema` | Triggrar och unika nycklar följer med. Tabellerna `configs` och `config_heads` ersätts av `publicering.spelversioner` och pekaren i `publicering.spel`. |
| `packages/storage/server/postgres-transaction-context.mjs` | 69 | `grund/databas` | Bara typer. |
| `services/game/storage/async-player-auth.mjs` | 317 | `grund/konton` | Ta bort start med API-nyckel. En kaka per inloggning. |
| `packages/studio-access/studio-native-auth.mjs`, `server/account-credentials.mjs` | 142 | `grund/konton` | Den äldre kakan `lab_session` utgår. |
| `packages/studio-access/{studio-access-policy,server/partner-access-policy}.mjs` | 241 | `grund/konton/behorighet.ts` | En fil för Scouts och bolagets rättigheter. |
| Bolag och medlemskap ur `packages/operators/server/operator-store.mjs` | del av 1 024 | `grund/bolag` | Skrivs på nytt. Reglerna om sista administratören, revision och journal hämtas ur filen. |
| Gränserna i `packages/presentation/contracts/room-game-config.mjs:5-10` | 6 | `spel/blackjack/kontrakt/granser.ts` | Tre profiler: casual, prive och high. |
| `apps/speech`, `packages/server-transport` | – | `tjanster/realtidskanal` | Taladresserna bort ur `paths.mjs`. |

Bordet läser sina regler genom en egen port, `latest` och `frozen` (`postgres-store.mjs:254-262`). Koordinatorn använder den när rummet skapas och när ett nytt satsningsfönster öppnas (`coordinator.mjs:224-225, 294-295`). Byts portens källa till `grund/publicering` följer regeln att en pågående runda aldrig byter regler med, utan ändring i koordinatorn.

**Ordning, etapp 4**
1. Kör dagens databasprov en gång på `09a3002b`. Det är facit; det är inte belagt att de är gröna i dag.
2. `grund/databas` med grundschemat och den neutrala fixturen i `verktyg/prov`.
3. `grund/slump` och `spel/blackjack/karna`. De behöver ingen databas och provar TypeScript-kedjan.
4. `grund/planbok`, sedan `grund/konton`, `grund/bolag` och `grund/publicering`.
5. `grund/spelbord` och `spel/blackjack/spelbord`. Flytta filerna hela först, få proven gröna, dela sedan.
6. `tjanster/spelserver` och `tjanster/realtidskanal`, skrivna på nytt med säkerhetsreglerna ur dagens `server.mjs`.

**Ordning, etapp 5**
1. `innehall/` med format, `visning` och `startpaket` med grunddockan. Det ligger i etapp 6 i dagens plan men måste komma först, annars har spelbordet ingen dealer att visa.
2. `grund/utseende` ur casino, sedan `ytor/spelare`, `ytor/spelbolag` och `ytor/chef`.

**Ordning, etapp 6**
1. Läs om games och casino på nya commits. Casinos och games kopior av riggen har glidit isär; games äger `innehall/rigg`, casino äger `innehall/bord/matt`.
2. `tjanster/dealerworker` med de 13 694 raderna Python från games `motor/`. Lossa samtidigt `produktion/dealerglb.ts:6-7` från games studio.
3. Studions steg i ordning 4, 5, 2, 1, 3. Steg 4 och 5 går att köra med grunddockan och ger ett helt spel tidigt.

## 7. Svagheter

De tre största svagheterna kommer alla av att tydlighet har vägt tyngst.

1. **Mapparna i `innehall/` är tomma på innehåll.** Den som öppnar `innehall/dockor` för att se dealrarna hittar fyra kodfiler. Dealrarna finns i databasen och syns bara i studions bibliotek. Det kostar en extra förklaring för varje ny person och agent, och utan nät eller nyckel syns inget. README måste säga det på första raden i mappen, och biblioteket måste vara bra redan i första versionen.
2. **Fyra Next-appar, och en inloggning som hänger på spelservern.** Chefens yta har två sidor men får eget bygge, egen inställning och eget paket. Skattning: sex till åtta extra filer per app. Alla fyra byggs om när något i `grund/utseende` ändras. Ligger spelservern nere kan ingen logga in som chef eller utvecklare, men den som redan är inne kan fortsätta. Slås chef och spelbolag ihop försvinner ett bygge, men då är inte längre en roll en mapp.
3. **`grund/spelbord` delas ut ur blackjack innan ett andra spel finns.** Skarven är ritad efter ett enda spel och kan visa sig ligga fel när roulette kommer. Priset är att pengakoden öppnas på tre ställen redan i etapp 4. Skattning: 150 till 250 av cirka 1 800 rader skrivs om. Alternativet är att låta allt ligga i `spel/blackjack` och dela först med roulette. Det är säkrare nu men gör att den andra speltypen får flytta den förstas pengakod.

## 8. Invändningar

Ingen av de tjugo förutsättningarna är fel i sak, och trädet följer alla. Fyra saker bör ändå rättas eller avgöras innan Jakob säger ja.

1. **Punkt 13 och 14 säger scenversion och färdig scen, punkt 2 säger konfiguration.** Det är samma sak med två namn, och just sådant gjorde dagens repo svårt att hitta i. Jag föreslår att konfiguration vinner överallt, även i tabellnamnet.
2. **Punkt 11, 3D direkt i spelet, är obevisad i telefon.** Ingen docka från games har provats där. Casinos förlaga är cirka 5,2 MB modell och 3,4 MB rörelser (`krav-casino-gra-studio.md`, avsnitt 1). Gör ett prov med en lätt docka före etapp 5. Faller det ändras `innehall/visning`, `spel/blackjack/klient` och workerns export.
3. **Rätten till rörelserna saknas i listan.** Beslut 25 i `luckor.json` frågar om rörelser vars ursprung och rättighet inte är klarlagda får användas i produkten. Nivå 1 till 3 bygger till stor del på dem, och `innehall/startpaket` kan inte fyllas utan ett svar.
4. **Punkt 16 lämnar en regel öppen.** Den säger inte om Scouts egna spelare får spela hos andra bolag. I dag får de det. Trädet klarar båda, men lobbyns katalog och chefens siffror behöver svaret före etapp 5.
