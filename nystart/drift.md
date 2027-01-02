# Driftregister

Scoutgamings egna resurser i molnet, med id, läge och vad som ska hända med var och en. Skrivet i etapp 3, före raderingen av den gamla koden. Flyttas till `tjanster/DRIFT.md` i etapp 8.

**Så läses registret**

- Registret är skrivet ur filer. Ingen tjänst lästes när det skrevs, utom raderna med G i källan: de är lästa mot GitHub 29 december, efter granskningen. Raderna med Y och Z har ledaren läst mot tjänsten 31 december, 1 januari och 2 januari. Kolumnen Källa har filens beteckning (tabellen näst sist) och den dag uppgiften gäller.
- **Läst** betyder att filen säger att tjänsten lästes den dagen. **Inte läst mot tjänsten** betyder att uppgiften bara står i ett dokument eller en inställningsfil. Läs tjänsten innan något raderas.
- Allt annat på samma konton hör till andra och står utan id, märkt **rörs inte**.
- Radering, köp och en ny resurs som kostar pengar kräver ägarens ja. Inställningar och utrullningar av det som ligger på `main` gör ledaren utan att fråga, och säger till efteråt ([AGENTS.md](../AGENTS.md)).
- **Ägaren gav 1 januari 2027 ledaren befogenhet att göra all radering i etapp 7,** utan ja per resurs. GPU-kedjan är undantagen, se RunPod.
- En ny databasfil som ligger på `main` kör ledaren i produktens databas utan att fråga, och säger till efteråt (ägaren 31 december). En fil som tar bort data kräver ägarens ja.

## Före merge av stommen

| Nr | Det här måste vara sant | Läge |
|---:|---|---|
| 1 | **Vercel `scoutgaming` bygger `main` av sig själv, och det ska den göra.** Stommens `vercel.json` måste därför peka på mappar som finns, i samma PR som raderar de gamla. Pekar den fel faller bygget, och den gamla sidan ligger kvar. | Klart 29 december: förhandsbygget byggde båda tjänsterna, och efter mergen av stommen visar den publika adressen sidan och hälsosvaret har rätt commit |
| 2 | **Förhandsbygget är spärrat i panelen.** Projektet har `previewDeploymentsDisabled: true` och ett Ignored Build Step som bara släpper igenom `main` (R, läst 5 november). Det räcker alltså inte att tillåta grenen i `vercel.json`. | Behövdes inte: ett förhandsbygge från kommandoraden gick igenom utan att någon spärr ändrades (29 december). Spärrarna för grenar står kvar. |
| 3 | **Render `scoutgaming-studio-worker` bygger inte längre från `main`.** Annars hade den försökt bygga en raderad Dockerfile. | Klart: tjänsten är raderad 31 december (Y) |
| 4 | **Render `croupier-v3` bygger inte från `main`.** | Klart: tjänsten är raderad 1 januari (Z) |
| 5 | **Render `croupier-lab-director` och `croupier-lab-openclaw` bygger inte från `main`.** De kör vidare på sin gamla image. En manuell deploy, eller en ändrad miljövariabel som startar en deploy, faller efter mergen. | Klart: båda är raderade 2 januari (Z) |
| 6 | **Ingen för över `main` till grenen `preview`.** Vercel `scoutgaming-preview` bygger den grenen av sig själv, och kanske även Render `scoutgaming-preview-engine`. | Klart: grenen, projektet och tjänsten är raderade 1 januari (Z) |
| 7 | **Stommens PR har jobben `CI` och `Foreign branch guard`,** med exakt de namnen, och kommer från en gren `jakob/*`. | Kontrolleras på PR:en |
| 8 | **Stommens PR raderar de gamla arbetsflödena.** Tre av dem går på schema och blir annars röda: `croupier.yml`, `environments.yml` och `kretslopp.yml`. | Kontrolleras på PR:en |
| 9 | **Den nya CI:n läser inga hemligheter.** De gamla togs bort 31 december. | Kontrolleras på PR:en |
| 10 | **Inget betalt jobb kör.** | Klart: workern och jobbkön är raderade (P, T, Y) |
| 11 | **GitHub tillåter `pull_request_target` för `.github/workflows/foreign-branch-guard.yml`.** Annars startar grenvakten inte, och ingen PR till `main` går att merga. | Klart: Actions-policyn finns, och vakten var grön på PR #1336 klockan 19:07 UTC 29 december (G) |

Öppna PR #1319, #1333 och #1334 går inte att merga efter stommen. Ägaren har sagt att inget besked behövs om de två sista (P).

## Vercel

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| Team `scoutgaming` | `team_Scxorb9qtZHjNae1YEQnFCaT` | Används | Nej, är ett konto | Behålls | – | E, 7 nov; inte läst mot tjänsten |
| Projekt `scoutgaming` | `prj_VwxGpN2kOJ5gXStgM9wMWE0EbULD` | Används. Inställningarna står under Övriga. Därtill sju som ingen kod läser: ägarens och provkontonas inloggning, lagda där på hans uppdrag 31 december. Ledarens råd: bort ur Preview och Development före riktiga spelare | **Ja**, webben och realtidskanalen vid varje merge | Bygger stommen och varje etapp efter den | 3 och framåt | E, 7 nov; Y, läst 31 dec; Z, 1 jan |
| Domän `www.scoutgaming.tech` | – | Kopplad till `scoutgaming`. DNS-zonen ligger på Vercel. | Följer projektet | Behålls | – | E, 7 nov; M, 11 nov; inte läst mot tjänsten |
| Domän `croupier-lab-ui.vercel.app` | – | **Raderad 1 januari** ur `scoutgaming` | Nej | Inget kvar att göra | – | Z, 1 jan |
| Domän `croupier-frontend.vercel.app` | – | Gammal adress i `scoutgaming`, en omdirigering till `www.scoutgaming.tech`. Stod inte i registret före 1 januari | Följer projektet | Inget beslutat | – | Z, 1 jan |
| Projekt `scoutgaming-preview` | `prj_7dgyvW5zakx1qJ8YaH5pueVTVi14` | **Raderat 1 januari** | Nej | Inget kvar att göra | – | Z, 1 jan |
| Domän `preview.scoutgaming.tech` | – | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Projekt `scoutgaming-studio`, studion (`ytor/studio`) | Inte i repot | Används sedan 1 januari. Nås genom webbens `/studio`. Egna inställningar, så studion aldrig läser webbens nycklar | **Ja**, vid varje merge | Behålls | – | Z, 1 jan |

**Utrullningen föll en gång, 30 december, och är rättad.** Efter #1349 (etapp 4 steg 7, del 0a, B och C) tömde webbens `npm ci` mappen `node_modules` efter kanalens installation, och bygget föll med `ENOENT` på ett arbetsytepaket. Produktionen låg kvar på förra commiten. #1351 rättade det: båda tjänsterna i `vercel.json` har samma `installCommand`. Efter #1351, #1344 och #1352 är utrullningen grön, och `/shared-room/halsa` visar rätt commit (läst mot Vercel efter mergen; P, 30 dec). Ett prov för de två installationerna är inne som formregel i `verktyg/form.ts` (#1360).

## Render

Arbetsytan hade elva tjänster 1 januari (Z). Två är scoutgamings: `spelserver` och `dealerworker`. De två labbtjänsterna raderades 2 januari. De andra hör till andra projekt och rörs inte. Ingen Blueprint hör till scoutgaming.

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| Workspace | `tea-d19jsa63jp1c73ch0sc0` | Används. Har även andra projekts tjänster: **de rörs inte.** | Nej, är ett konto | Behålls | – | J, 6 nov; S, 18 nov |
| `croupier-v3`, gamla spelmotorn | `srv-dbd6nfon74is73aiblf0` | **Raderad 1 januari.** Var pausad och hade ingen disk. Inställningarna sparades först krypterade hos ledaren, också nycklarna till RunPod och inställningarna för rörligt tal. Casino och games nämner tjänsten bara i dokument och i ett prov | Nej | Inget kvar att göra här. Minst en mall hos RunPod pekade på adressen, se RunPod | – | Z, 1 jan |
| `scoutgaming-studio-worker`, gamla jobbworkern | – | **Raderad 31 december**, med sin disk. Ägaren lät ledaren avgöra. Skälen: koden är raderad, jobbkön och lagren tömdes 29 december på ägarens ord, och disken höll enligt workerns egen beskrivning arbetsmappar och hämtade kopior av bankerna. Tjänstens tio inställningar sparades först krypterade hos ledaren | Nej | Inget kvar att göra | – | Y, läst 31 dec |
| Disken `studio-worker-data`, 25 GB | – | **Raderad 31 december** med tjänsten. Innehållet lästes inte, eftersom tjänsten var pausad. Kostade 6,25 USD i månaden | Nej | Inget kvar att göra | – | Y, läst 31 dec |
| `scoutgaming-preview-engine` | `srv-dbf61l0m7kps73ft7mk0` | **Raderad 1 januari.** Var pausad och hade ingen disk. Inställningarna sparades först krypterade hos ledaren | Nej | Inget kvar att göra | – | Z, 1 jan |
| `croupier-lab-director`, med disken `lab-catalog` på 1 GB | `srv-danhlpjtqb8s73bv530g` | **Raderad 2 januari,** med disken. Var pausad sedan 29 december. Inställningarna sparades först krypterade hos ledaren | Nej | Inget kvar att göra | – | T, 29 dec; Z, 2 jan; F och O för pris och disk |
| `croupier-lab-openclaw`, med disken `openclaw-state` på 1 GB | `srv-danhiv3tqb8s73burkq0` | **Raderad 2 januari,** med disken. Var pausad sedan 29 december. Inställningarna sparades först krypterade hos ledaren | Nej | Inget kvar att göra | – | T, 29 dec; Z, 2 jan; F och O för pris och disk |
| Spelservern, `spelserver`, en web service | Inte i repot | Används sedan 31 december. Senast rullad ut 2 januari, på commiten för #1623. Efter utrullningen på #1615 samma dag skrev den, en minut efter starten, loggraden `bokforing` med utfallet `stammer` och 0 avvikelser | Nej: för hand, låst till en commit, med `verktyg/utrullning.ts` | Behålls. Ledaren rullar ut det som ligger på `main` och säger till efteråt | – | Y, läst 31 dec; Z, 2 jan |
| Dealerworkern, `dealerworker`, en bakgrundstjänst med disk på 5 GB | Inte i repot | Används sedan 1 januari, med ägarens ja. Senast rullad ut 2 januari, på commiten för #1623. Omkring 26 USD i månaden (skattat ur listpriset) | Nej: för hand, låst till en commit | Behålls. Ledaren rullar ut det som ligger på `main` och säger till efteråt | – | Z, 1 och 2 jan |

## Neon

Neon läser inte GitHub, så inget här byggs från `main`.

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| Organisationen för scoutgaming | `org-green-butterfly-00780270` | Används | Nej | Behålls | – | S, 18 nov; inte läst mot tjänsten |
| Projekt `croupier-production` | `wandering-hill-60561912` | **Raderat 1 januari.** Lästes först: `scoutgaming_main` hade 0 tabeller och 0 rader. Neon kan återställa ett raderat projekt inom sju dagar | Nej | Inget kvar att göra | – | Z, 1 jan |
| Projekt `scoutgaming-nystart` med databasen `scoutgaming` | Inte i repot | Används sedan 31 december. PostgreSQL 18, Frankfurt. 26 databasfiler är körda, `001` till `075` i serier med luckor. `073` och `074` kördes 2 januari, tillsammans med en rättighet för rollen `studio`. Sex roller, där `migrator`, `webb`, `spelserver`, `studio` och `dealerworker` har lösenord. Här ligger Scouts första konto, startscenen och demospelet sedan 31 december. Skapat genom Vercels koppling till Neon, utan koppling till något projekt. Kopplingen står kvar | Nej | Behålls. Döps inte om | – | Y, läst 31 dec; Z, 1 och 2 jan |
| Resursen hos Vercel för `croupier-production` | `store_f0uLTbYiQKqQjLCY` | **Raderad 1 januari,** och projektet försvann med den. Den var bortkopplad från `scoutgaming` sedan 31 december. De 16 namnen `CROUPIER_NEON_*` är borta ur Vercel | Nej | Inget kvar att göra | – | Y, läst 31 dec; Z, 1 jan |
| Grenen `main` i `croupier-production` | `br-flat-fog-b161a6r8` | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Grenens anslutningspunkt | `ep-fragrant-meadow-b1qzb0qv` | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Databasen `scoutgaming_main` | – | **Raderad 1 januari** med projektet. Steget *databasen döps om* är struket: produkten fick en ny databas som redan heter `scoutgaming` | Nej | Inget kvar att göra | – | Z, 1 jan |
| Rollerna `scoutgaming_main_migrator`, `_app`, `_readonly` och `_worker` | – | **Raderade 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Rollerna `croupier_game`, `croupier_game_app` och `croupier_game_readonly` | – | **Raderade 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| QA-rollerna `croupier_game_qa` och `croupier_studio_qa_abc92154cb15` | – | **Raderade 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Rollen `neondb_owner` i `croupier-production`, Neons standardroll | – | **Raderad 1 januari** med projektet. Produktens projekt har sin egen, som ingen tjänst använder | Nej | Inget kvar att göra | – | Z, 1 jan |
| Rollen `READONLY_USE` | – | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| En läsroll för en annan utvecklare | Namnet står i S, stycket under tabellen Identiteter | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra. Ägaren avgör om en läsroll ska finnas i den nya databasen | – | Z, 1 jan |
| Projekt `scoutgaming-preview` | `red-violet-36066351` | **Raderat 1 januari.** Neon kan återställa ett raderat projekt inom sju dagar | Nej | Inget kvar att göra | – | Z, 1 jan |
| Grenen `main` i `scoutgaming-preview` | `br-plain-voice-b9yu49xi` | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Grenens anslutningspunkt | `ep-billowing-surf-b93x7p3c` | **Raderad 1 januari** med projektet | Nej | Inget kvar att göra | – | Z, 1 jan |
| Databasen `neondb` i `scoutgaming-preview` | – | **Raderad 1 januari** med projektet. Lästes först: 0 tabeller | Nej | Inget kvar att göra | – | Z, 1 jan |
| Säkerhetskopior: sex grenar och en ögonblicksbild i `croupier-production`, en gren i `scoutgaming-preview` | – | **Raderade 29 december** | Nej | Inget kvar att göra | – | T, 29 dec |
| Fyra andra Neon-projekt | Utan id | **Rörs inte** | Nej | Inget | – | T, 29 dec; S i historiken |

**En återställning är provad 1 januari.** En gren ur `scoutgaming-nystart`, vid en tidpunkt 13 minuter tidigare, hade 65 tabeller, 23 körda databasfiler, de fem rollerna och 16 avräkningar. Produkten har sex roller, varav fem med lösenord, och vilka fem som lästes är inte antecknat. Nuet hade 17: en hand spelades emellan. Grenen togs bort efter provet. Neon sparar 24 timmars historik för projektet, så en återställning når ett dygn bakåt. Längre historik är en inställning som kan kosta, och den är inte ändrad.

## Blob

De tre gamla lagren är raderade 1 januari. Alla tre lästes med 0 filer och 0 byte samma minut. Produkten har två nya. Alla ligger hos teamet `scoutgaming` på Vercel.

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| `scoutgaming-main-media` | `store_2JzgrF9f6fNlHVTZ` | **Raderat 1 januari.** De tre inställningarna på `BLOB_` som det gav `scoutgaming` är borta. Ingen kod läste dem | Nej | Inget kvar att göra | – | Z, 1 jan |
| `croupier-media-private` | `store_AqwvebTbBHarOjvG` | **Raderat 1 januari** | Nej | Inget kvar att göra | – | Z, 1 jan |
| `scoutgaming-preview-blob` | `store_7E06N1P4w9Mu1dZD` | **Raderat 1 januari** med projektet `scoutgaming-preview` | Nej | Inget kvar att göra | – | Z, 1 jan |
| `scoutgaming-privat` | Inte i repot | Används sedan 1 januari. Privat, Frankfurt. Kopplat till studion | Nej | Behålls | – | Z, 1 jan |
| `scoutgaming-publikt`, för det spelaren ändå ser | Inte i repot | Används sedan 1 januari. Publikt, Frankfurt. Kopplat till studion | Nej | Behålls | – | Z, 1 jan |
| Ett annat projekts lager | Utan id | **Rörs inte** | Nej | Inget | – | T, 29 dec |

## RunPod

**Ägarens beslut 29 december: `moving-gpu-worker` raderas inte, och hålls uppe tills vidare.** Paketet, GPU-platserna som kör det, mallarna, läsnyckeln och nycklarna raderas inte i etapp 7. Ägaren nämnde bara workern; att mallarna, läsnyckeln, nycklarna och den äldre platsen räknas dit är ledarens tolkning. Platserna har 0 som högsta antal arbetare: de står kvar, men kör inget förrän talet höjs. Ledarens avgörande 30 december: hela GPU-kedjan behålls tills ägaren säger annat, också platsen där munrörelserna provas. Inget av det rörs utan ett nytt ord från ägaren. Ägaren sa samma dag att nedstängningen av läppsynkmotorn, det som talet använder, är pausad tills han säger till. Pausen gäller bara den kedjan. Resten av etapp 7 får ledaren radera sedan 1 januari, men kedjan är undantagen.

**Innan talet kan gå igen måste en adress bytas.** Minst en mall pekade på `croupier-v3`, som är raderad. Inget är ändrat hos RunPod (Z, 1 jan).

Alla scoutgamings platser hade 0 varma arbetare och 0 som högsta antal den 29 december, och inga poddar körde (T). Id:na är från 11 november. Platser och mallar som skapats senare saknas här. Där inget annat står ligger platsen på ägarens konto, som scoutgaming använder. Platsernas namn innehåller dealrarnas namn och skrivs därför inte ut.

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| GPU-plats, dealerplats 1 | `bo8xu23swg5cmr` | Vilar utan kostnad | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I och X, 11 nov; T, 29 dec |
| Mall till dealerplats 1 | `g6fxpfjog4` | Bokförd till platsen | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I, läst 11 nov |
| GPU-plats, dealerplats 2 | `1pt07624s5iqfg` | Vilar utan kostnad | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I och X, 11 nov; T, 29 dec |
| Mall till dealerplats 2 | `u9s97qja8c` | Bokförd till platsen | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I, läst 11 nov |
| GPU-plats, dealerplats 3 | `aitw3igocyrcf4` | Vilar utan kostnad. Ingen mall bokförd. | Nej | Behålls tills vidare (ägaren, 29 dec) | – | X, 11 nov; T, 29 dec |
| GPU-plats, dealerplats 4 | `52zzvr5p1nbi6h` | Vilar utan kostnad. Ingen mall bokförd. | Nej | Behålls tills vidare (ägaren, 29 dec) | – | X, 11 nov; T, 29 dec |
| GPU-plats, dealerplats 5, äldre | `7rc53e1qr8cefa` | Vilar utan kostnad. Ägarens beslut har varit öppet sedan november. | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I och X, 11 nov; T, 29 dec |
| Mall till dealerplats 5 | `smtrv35r4l` | Bokförd till platsen | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I, läst 11 nov |
| Äldre mall till en plats som raderades 10 november | `5dkkc3wolw` | Saknas i inventeringen 11 november; kan vara borta | Nej | Läses; behålls tills vidare (ägaren, 29 dec) | – | N, läst 30 okt |
| Läsnyckeln till GitHub-paketet, sparad hos RunPod | Id saknas i källorna | Används när en plats startar | Nej | Behålls tills vidare (ägaren, 29 dec): platserna behöver den för att starta | – | I, 11 nov; inte läst mot tjänsten |
| GPU-plats där munrörelserna provas | Id saknas i källorna | Finns, enligt ägaren | Nej | Behålls: inget raderas utan ägarens nya ord (ledarens avgörande 30 dec) | – | P, 30 dec; inte läst mot tjänsten |
| Ett labbs plats och dess mall, **på samma konto** | Utan id; `docs/operations/IMAGES.md` i historiken | **Rörs inte, någonsin** | Nej | Inget. Jämför id innan något på kontot raderas. | – | I och X, 11 nov |
| Två platser och tre mallar på ett annat konto | Utan id; `docs/operations/IMAGES.md` i historiken | **Rörs inte** | Nej | Inget | – | I, 11 nov |

## GitHub

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| Repot `scoutgaming`, publikt | `1380630440` | Används | Kör arbetsflöden vid push till `main` | Behålls | – | S, 18 nov |
| Regelsamlingen för `main` | `24642403` | Kräver PR, `CI` och `Foreign branch guard` | Nej | Behålls | – | L, läst 29 dec |
| Actions-policyn `Grenvakten: pull_request_target` | `43593` | Aktiv. Gäller bara `.github/workflows/foreign-branch-guard.yml` och tillåter bara `pull_request_target`. | Nej | Behålls. Byter filen namn måste policyn ändras först. | – | G, 29 dec |
| Äldre grenskydd på `main`, utanför regelsamlingen | – | **Raderat 1 januari.** Regelsamlingarna för `main` kräver redan PR, de två checkarna och stopp för radering och tvingad push | Nej | Inget kvar att göra | – | Z, 1 jan |
| Regelsamlingen för `preview` | `26090808` | **Raderad 1 januari** | Nej | Inget kvar att göra | – | Z, 1 jan |
| Grenen `preview` | – | **Raderad 1 januari.** Grenens två egna commits, från december och bara om den gamla motorn, är sparade i en fil hos ledaren | Nej | Inget kvar att göra | – | Z, 1 jan |
| Regelsamlingen för namngivna äldre grenar | `25556822` | Skyddar andras och äldre grenar mot radering | Nej | Inget beslutat; ägaren avgör | – | L, 29 dec |
| Gamla arbetsflöden i `.github/workflows` | – | Tre går på schema och fyra startar vid push till `main` | Ja, till mergen | Raderas med stommen | 3 | F, 29 dec |
| Hemligheterna `CROUPIER_GAME_DATABASE_URL` och `CROUPIER_PREVIEW_DATABASE_URL` | – | Borttagna 31 december, på ägarens uppdrag. Repot har inga hemligheter | Nej | Klart | – | Y, läst 31 dec |
| Miljön `Production – scoutgaming` | – | Skapad av Vercel, utan hemligheter | Nej | Behålls, eftersom projektet används | – | G, 29 dec |
| Miljöerna `Preview`, `Preview – scoutgaming`, `Production`, `Production – croupier-frontend`, `Production – croupier-lab-ui` och `Production – github-work-vercel-entry` | – | **Raderade 31 december.** Bara `Production – scoutgaming` finns | Nej | Inget kvar att göra | – | Z, 1 jan |
| Miljön `kretslopp-moln` | – | **Raderad 31 december.** Hemligheten `VERCEL_TOKEN` togs bort samma dag, och nyckeln är återkallad hos Vercel | Nej | Inget kvar att göra | – | Y, läst 31 dec; Z, 1 jan |
| Det privata paketet `moving-gpu-worker`, hos repots ägare | Sex versioner, 40,8 GB | Kostnaden är inte kontrollerad | Nej, publiceras för hand | Behålls tills vidare (ägaren, 29 dec). Se de två raderna under. | – | I, läst 11 nov |
| Paketversioner som bara scoutgaming använder | `1540392238`, `1537979105`, `1473904119` | De två första är motorns senaste, den tredje gjorde talbanker | Nej | Behålls tills vidare (ägaren, 29 dec) | – | I, läst 11 nov |
| Paketversioner som även ett labb eller ett annat konto använder | `1517022548`, `1526644668`, `1405718867` | De andras platser kan inte starta om versionen raderas | Nej | **Rörs inte** förrän de andra har slutat använda dem | – | I, läst 11 nov |

**Vad checkarna skyddar mot.** `CI` och `Foreign branch guard` skyddar mot misstag, inte mot uppsåt. Regelsamlingen kräver bara checkarnas namn, och fyra konton utöver ägarens har skrivrätt (G). Den som har skrivrätt kan alltså skapa en egen check med samma namn. Vakten nekar en push från ett annat konto till ägarens PR, men blir grön igen när ägaren pushar efteråt. Då måste ägaren läsa vad som kom emellan. Fullt skydd kräver en inställning hos GitHub: en regelsamling där bara ägaren får uppdatera `main` och `jakob/**`, eller en Actions-policy där bara ägaren får starta flöden. Inget av det är beslutat.

## Övriga

Källorna har inga konto-id:n för de här tjänsterna. Namnen på alla gamla miljövariabler står i N i historiken. Den nya listan skrivs i etapp 4.

| Resurs | Id | Läge | Bygger av sig själv från `main` | Vad som ska hända | Etapp | Källa |
|---|---|---|---|---|---|---|
| Miljövariabler i Vercel och Render | – | Vercel `scoutgaming`: 17 gamla borttagna 31 december, på ägarens uppdrag, och Blobs tre 1 januari. Koden läser `WEBB_DATABAS_URL`, `PUBLIK_ADRESS`, `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` och `STUDIO_ADRESS`. Tre äldre står kvar: `RESEND_API_KEY`, `CROUPIER_STUDIO_MOVING_DRIFT_API` och `CROUPIER_STUDIO_MOVING_DRIFT_PROFILES`. `CROUPIER_STUDIO_MAIL_FROM` togs bort 2 januari. Samma dag sattes fyra leverantörers nycklar dit igen, se raderna nedan. De raderade projektens och tjänsternas inställningar försvann med dem, labbtjänsternas 2 januari | Nej. I Render kan en ändring starta en deploy. | `RESEND_API_KEY` står kvar med flit: webben läser nyckeln under det namnet. De två om rörelserna står kvar med GPU-kedjan | – | Y, läst 31 dec; Z, 1 och 2 jan |
| Meshy | – | Används av games | Nej | Egen nyckel i dealerworkern, med köptak | 6 | B, 29 dec |
| Resend, mejl | – | Koden läser nyckeln ur `MEJL_NYCKEL`, och annars ur dess gamla namn `RESEND_API_KEY`. Nyckeln står kvar under det gamla namnet i Vercel: värdet går inte att läsa ut och namnet inte att byta. Avsändaren läses bara ur `MEJL_AVSANDARE`, som är satt i produktionen. Utan den går inget mejl iväg. Mejlet är påslaget sedan #1620, och ett riktigt provbrev gick iväg 2 januari | Nej | Behålls. Nyckeln är ägarens och återanvänds. Inget nytt konto. Det gamla avsändarnamnet togs bort 2 januari | – | P, 30 dec; Z, 1 och 2 jan |
| OpenAI (`OPENAI_API_KEY`, `OPENCLAW_MODEL_API_KEY`) | – | Borttagen ur Vercel `scoutgaming` 31 december. Kopian i `scoutgaming-preview` försvann 1 januari. Kopian i `croupier-lab-openclaw` försvann med tjänsten 2 januari. Nyckeln är inte återkallad, och står åter i Vercel `scoutgaming` sedan 2 januari | Nej | Återanvänds (ägaren, 2 januari). Återkallas inte | – | Y, läst 31 dec; Z, 1 och 2 jan; P, 2 jan |
| ElevenLabs (`ELEVENLABS_API_KEY`) | – | Kopiorna i spelmotorerna och jobbworkern försvann med tjänsterna. Nyckeln är inte återkallad, och står åter i Vercel `scoutgaming` sedan 2 januari | Nej | Återanvänds (ägaren, 2 januari). Återkallas inte | – | N, 11 nov; Z, 1 och 2 jan; P, 2 jan |
| Cartesia (`CARTESIA_API_KEY`) | – | Borttagen ur Vercel 31 december. Kopian i spelmotorn försvann 1 januari. Nyckeln är inte återkallad, och står åter i Vercel `scoutgaming` sedan 2 januari | Nej | Återanvänds (ägaren, 2 januari). Återkallas inte | – | Y, läst 31 dec; Z, 1 och 2 jan; P, 2 jan |
| Runway (`RUNWAY_API_KEY`) | – | Borttagen ur Vercel 31 december. Kopian i jobbworkern försvann med den samma dag. Nyckeln är inte återkallad, och står åter i Vercel `scoutgaming` sedan 2 januari | Nej | Återanvänds (ägaren, 2 januari). Återkallas inte | – | Y, läst 31 dec; Z, 1 och 2 jan; P, 2 jan |
| RunPod (`RUNPOD_API_KEY`, `CROUPIER_MOVING_SPEECH_RUNPOD_API_KEY`, `STUDIO_WORKER_RUNPOD_API_KEY`) | – | Satt i den gamla spelmotorn, som är raderad 1 januari. Nycklarna är sparade krypterade hos ledaren och inte återkallade | Nej | Behålls så länge GPU-platserna står kvar. Den tjänst som ska anropa workern får nyckeln när den behövs | – | N, 11 nov; Z, 1 jan |
| GitGuardian | – | Styrs i tjänsten, inte i repot. Ingen obligatorisk check, stoppar ingen merge. Om den redan är bortkopplad är inte läst | Nej. Söker i varje PR tills den är bortkopplad | Kopplas bort (ägaren, 30 dec). Blir den röd till dess läser ledaren raden och mergar om det inte är en riktig hemlighet. Kvar som skydd: GitHubs hemlighetsskanning med push-spärr och `verktyg/repo.ts` | – | P, 30 dec; inte läst mot tjänsten |

Ägaren avgjorde 2 januari att nycklarna hos OpenAI, ElevenLabs, Cartesia och Runway återanvänds. Ingen av dem återkallas. Samma dag sattes de åter i Vercel `scoutgaming`, i alla tre miljöer, på ägarens uppdrag och ur hans egna värden (Z). Ingen kod läser dem än. En tjänst får nyckeln, under det namn koden läser, först när en leverans behöver den. Köpen är avstängda. Nycklarna till RunPod står kvar med GPU-kedjan.

## Källor

Gamla filer läses med `git show 09a3002b:<sökväg>`. Datumet är filens senaste ändring. Alla filer lästes 29 december 2026, och P lästes om 30 december.

| Beteckning | Fil | Ändrad |
|---|---|---|
| B | `nystart/MALBILD.md`, avsnitt 11 och 12 | 29 december |
| D | `docs/operations/DATABASE-ROLES.md` | 9 november |
| E | `tools/environments.json` | 7 november |
| F | `nystart/malbild/frysning.md` | 29 december |
| G | GitHub, läst med `gh api` | 29 december |
| I | `docs/operations/IMAGES.md` och `images.json` | 11 november |
| J | `tools/render-services.json` | 6 november |
| K | `docs/operations/ENVIRONMENT-RESTORATION.md`, rad 44 och 241 till 252 | 7 november |
| L | `nystart/inventering/luckor.json` | 29 december |
| M | `docs/plans/MILJOER.md` | 11 november |
| N | `docs/operations/ENVIRONMENT-VARIABLES.md` | 11 november |
| O | `services/openclaw/lab/render.yaml` | 31 oktober |
| P | `nystart/PROTOKOLL.md` | 30 december, och 2 januari för ägarens avgörande om nycklarna |
| R | `docs/plans/REN-PRODUKTION.md` | 7 november |
| S | `START-HERE.md` | 18 november |
| T | `nystart/tomning.md`, kvittot på tömningen | 29 december |
| V | `ops/cloud/RENDER-V3.md` | 8 november |
| W | `services/studio-worker/render.yaml` | 11 november |
| X | `docs/NEXT-AGENT.md` | 11 november |
| Y | Tjänsten själv, läst av ledaren genom tjänstens eget gränssnitt. Ingen fil | 31 december |
| Z | Som Y, före och efter raderingen | 1 och 2 januari |

## Det som källorna säger olika om

Tabellen skrevs 29 december. En del av resurserna är raderade sedan dess, och då gäller tabellerna ovan.

| Fråga | Källorna | Registret följer |
|---|---|---|
| Ska Vercel bygga `main`? | F: stäng av till etapp 7. B: bygg stommen direkt. | B. F skrevs före tömningen. |
| Bygger `scoutgaming-studio-worker` från `main`? | W: ja. P: avstängt och läst tillbaka 29 december. | P |
| Bygger `scoutgaming-preview-engine` av sig själv från `preview`? | S: ja. V: "om auto-deploy är av". | Oklart. Tjänsten är pausad. |
| Räcker det att tillåta stommens gren i `vercel.json` för ett förhandsbygge? | B nämner bara att ägarens ja krävs. R: branchbyggen är avstängda i projektet. | R, tills panelen är läst |
| Är Blob-lagren publika eller privata? | B: inte läst. S och R: `scoutgaming-main-media` och `croupier-media-private` är privata. | S och R för de två; det tredje är okänt |
| Vilka databaser finns? | E, D och S: `croupier_staging` och `croupier_game` finns. T: raderade 29 december. | T |
| Vilka säkerhetskopior fanns i `croupier-production`? | T: sex, utan namn. K har namn på sex, men en av dem skulle försvinna av sig själv 7 november. Minst en av de sex som raderades är alltså okänd till namnet. | T: alla är borta |
| Hur många mallar finns hos RunPod? | [Krav 10](slutdomar/KRAV.md) säger sju. I har sju, men tre ligger på ett annat konto och en är ett labbs. N har en åttonde, äldre. | Tre egna med id, den äldre som "läses", resten utan id |
| Vilka GPU-platser är scoutgamings? | I saknar dealerplats 3 och 4. X har dem. L räknar två platser till ur ett annat namn, varav en ligger på ett annat konto. | I och X tillsammans: fem egna |
| Ska dealerplats 5 raderas? | X och den gamla koden: ägarens beslut är öppet och platsen är skyddad mot radering. B sa före 29 december: alla egna platser raderas i etapp 7. | Nej, inte nu: ägaren håller GPU-workern uppe (29 dec) |
| Kan hela GPU-paketet på GitHub raderas? | B sa före 29 december: ja, efter platserna, utom det som tillhör andra. I: tre av sex versioner används av ett labb eller ett annat konto. | Nej, inte nu: ägaren håller GPU-workern uppe (29 dec). Om den raderas senare: bara de tre egna versionerna |
| Vad kostar de tjänster som kör? | F: 57 USD i månaden med workern. T och B: 32 USD utan den. | T och B, plus 0,50 USD för diskarna |
