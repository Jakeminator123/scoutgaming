# Dom: kan många agenter arbeta i trädet samtidigt?

**Slutsats.** Ta trädet från `forslag-driften.md` och reglerna från `forslag-granserna.md`. Driften delar bäst i mappar som inte krockar: varje innehållsslag har sitt eget lager, och samtycke och radering har en plats. Gränserna har de bästa reglerna, men trädet samlar allas arbete i två gemensamma mappar. Produkten har den tydligaste ordlistan och den bästa inre formen för ett spel. Segern är knapp, och inget av förslagen går att bygga exakt som det står.

Läst: alla åtta filer, protokollet och koden på `84e9bc44f` (samma kod som `09a3002b`), casino och games. Inget är byggt eller provkört av mig. `BJ/` betyder `services/game/games/blackjack/`. Alla poäng är Bedömning.

## 1. Poäng

| Mått (1–5) | Produkten | Driften | Gränserna |
|---|---|---|---|
| Tydlighet | **4.** Roll, spel och innehåll hittas direkt. Ordlistan skiljer bord från spelbord. | **3.** Tolv mappar i `paket/`. Webbens skärmar delas mellan `app/` och `ytor/`. `verkstad` och `kanal` kräver förklaring. | **3.** Tre mappar heter något med bord och två heter `innehall`. |
| Följer besluten | **4.** Alla tjugo följs i trädet. Gemensam inloggning är eget val och är märkt som det. | **4.** Följer alla. Säger rakt ut att punkt 19 och 20 inte stämmer. | **4.** Följer alla. Samtycke nämns i flödet men saknar plats. |
| Flyttbarhet | **3.** Bra tabell med rader, men saldots krock med kontot är inte sedd (avsnitt 2). | **4.** Mest komplett lista. «Ordagrant» för plånboken håller inte mot datamodellen. | **3.** Hittar kopplingarna bäst, men skriver om den känsligaste SQL-koden i onödan. |
| Kontrollerbara gränser | **3.** Tio maskinella regler, men en av dem går inte att uppfylla. | **3.** Nio regler. Ingen säger vad `paket/` får importera eller vem som äger en tabell. | **4.** En rad per modul, tre kompileringsprofiler och tabellägare. Delvis provat. |
| Bygge och drift | **3.** Fyra Next-appar. Realtidskanalen står utan byggsteg. | **4.** Säger vad som händer när varje del står still och har roll per enhet. Ett andra Vercel-projekt är oprovat. | **4.** Ser att `.ts` inte körs när paketet är kopierat och buntar därför kanalen. |
| Studion | **3.** Stegen är lätta att hitta. Personen har en tabell men ingen mapp. | **4.** Har personer, samtycke, lätt variant och bakning på var sin plats. | **2.** Räknar om rörelser i spelarens webbläsare och saknar plats för person, samtycke och bakning. |
| **Summa av 30** | **20** | **22** | **20** |

Räknas gränserna dubbelt, eftersom de är min lins, blir det 23, 25 och 24. Ordningen håller, men avståndet är ett poäng.

## 2. Det största felet i varje förslag

**Produkten: regel 4 och 5 går inte att uppfylla med den plånbok som ska flyttas.**
- Regel 5 säger att varje del av `grund/` bara skriver i sitt eget schema. Konton och plånbok är två delar.
- I dag ligger saldo och kontostatus på samma rad, och en trigger prövar dem tillsammans (`ops/neon-game/008-shared-wallet.sql`, `shared_wallet_player_guard`). Kontokoden skriver status på samma rad (`packages/storage/server/player-administration.mjs:33`).
- Förslaget skriver att triggrarna «följer med» (rad 223) och nämner inte krocken. Två agenter i `grund/konton` och `grund/planbok` hamnar därför i samma tabell.
- Näst störst: `grund/publicering` ska pröva gränser och konfiguration, men gränserna ligger i `spel/` och konfigurationen i `innehall/`. Regel 1 förbjuder importen. De måste skickas in av appen, och det står inte.

**Driften: importriktningen är inte bestämd, och förslaget bryter mot sin egen tanke.**
- Regel 1–3 och 9 (rad 133–141) säger inget om vad `paket/` och `innehall/` får importera.
- `innehall/rorelsescheman/kontroll.ts` ska läsa tiden i `spel/blackjack/bord/tider.ts` (rad 208). Samtidigt läser `spel/blackjack/klient` schemats format i `innehall/`. Det blir en cirkel, och filen ligger i en mapp som bara ska köras i spelservern (rad 44).
- En agent i studion måste alltså läsa spelserverns kod, och ingen kontroll fäller det.
- Näst störst: studion i ett eget Vercel-projekt. Kakan och kontrollen av ursprung är oprovade genom vidareskick, vilket förslaget medger. `frysning.md` ställer bara om ett projekt.

**Gränserna: spelets server och klient har ingen gemensam plats för sina ord.**
- Klienten får importera `kontrakt`, `innehall`, `visning/*` och `./rorelse` (rad 122). Händelserna ligger i `bord/handelser.ts` (rad 41), som klienten inte når.
- Då måste blackjacks kommandon, läge och händelser ligga i rotens `kontrakt/`. Nästa spel måste också skriva där, trots att steg 1 lovar att det räcker med en ny mapp. Den mapp som alla läser blir den som alla ändrar.
- Samma sak i `lager/innehall`: alla sju slag delar en lagermapp, så agenten för bord krockar med agenten för bakgrunder.
- Näst störst: rörelsen «räknas om vid uppspelning» (rad 190). `studio-kontrakt.md:168` mätte 12–16 ms per ruta på en dator, innan något ritas. Casinos webbscen spelar redan bakade rutor (`casino/studion/entre/scen.mjs:180`).

## 3. Ta med ur vart och ett

| Från | Ta med | Varför för agenterna |
|---|---|---|
| Produkten | `kontrakt/` inne i varje spel, skrivet först | Server och klient kan byggas samtidigt av två agenter. |
| Produkten | `form.ts`: varje spel och slag har samma delar | En halvfärdig mapp blir röd i CI. |
| Produkten | Ordlistan, `spelbord` för serverns bord, en mapp per studiosteg | Samma ord i mapp, tabell och text. |
| Driften | `lager.ts` i varje innehållsslag och mappen `personer/` | Ett slag är en agents hela uppdrag. |
| Driften | Jämförelsen mellan importer, `COPY` i Dockerfile och byggfilter | Ett glömt paket upptäcks i CI och inte vid utrullning. |
| Driften | Roller per enhet, `prov/` i roten, ordningen schema–server–webb, privat och publikt lager | Databasen stoppar det som granskaren missar. |
| Gränserna | Slaget «ren» med egen `tsconfig` | Fungerar för bordet: koordinatorn får klocka och slump inskickade och använder bara `structuredClone` utöver språket. |
| Gränserna | `skyddad()`/`oppen()` på varje rutt, låsta poster, `miljo.ts` per enhet | Varje regel fäller i maskin. |
| Gränserna | Tabellen «vad en agent behöver läsa» | Den hör hemma i nya AGENTS.md. |
| `ts-kedja-ci.md` | Paketets egen `package.json` säger vad det använder, plus en kort riktningstabell | Ersätter `granser.json`. Två facit för samma sak glider isär. |
| `ts-kedja-ci.md` | Provkommandot vägrar noll prov; `CI` har `if: always()` | Annars blir en trasig flytt grön. |
| `skyddsnat.md` | Fixtur och rigg före första flytten; prov ses falla en gång | Alla agenter i etapp 4 behöver samma grund. |

## 4. Motsägelser som ledaren måste avgöra

| # | Vad | Vem säger vad | Mitt förslag |
|---|---|---|---|
| 1 | Schema och ägare | Datamodellen har fem scheman (`identity`, `play`, `publish`, `studio`, `ops`). Produkten och gränserna kräver ett schema per mapp. | Behåll datamodellens fem och saldot på spelarraden. Ägaren gäller per tabell, i `databas/agare.json`. |
| 2 | Tabeller utan ägare | `rigs` saknar lager i driften och produkten. `persons`, `person_consents` och `person_inputs` saknar mapp i produkten och gränserna. `purchases` nämns inte i gränserna. `journal` skrivs av flera delar. | Rigg får `lager.ts`, personer egen mapp, köp i `jobb`. Journalen skrivs genom en funktion i `databas/kod`. |
| 3 | Bakade rörelser | `studio-kontrakt.md` kräver en fil per docka, två lätta varianter, en stol och fältet *krävs*. Datamodellen har ingen tabell för bakningen, bara en `play_asset_id`, ingen stol och inget *krävs*. | Lägg till dem innan grundschemat skrivs. |
| 4 | Var bordets tider bor | Datamodellen: `motion_schedules.timing`, läst av motorn. Förslagen: fast fil i spelet. Skyddsnätet: spelversionen. | Fast i `spel/<spel>/kontrakt/tider.ts` och fryst i spelversionen. Motorn läser aldrig studion. |
| 5 | Spelare hos andra bolag | Datamodellen och skyddsnätet: nej. Driften antar ja. Produkten och gränserna sparar båda bolagen. | Nej tills Jakob säger ja. Det är ett beslut före grundschemat. |
| 6 | Spelarens inloggning | Datamodellen och driften: webben. Produkten och gränserna: spelservern. | Webben. Då kan lobby och chef användas när motorn står still. |
| 7 | Låsordning, utkorg och kedja | Skyddsnätet flyttar provet av globalt lås, och alla tre förslagen behåller utkorgen. Datamodellen tar bort det globala låset och utkorgen och gör en kedja per bord. | Flytta oförändrat först och se grönt. Byt sedan i en egen PR. |
| 8 | Belopp | Datamodellen: hela ören som `bigint`. Dagens kod skriver decimaltal (`BJ/table/postgres-wallet.mjs:63`). Driften säger «ordagrant». | Byt till ören, men räkna det som en ändring av pengakod. |
| 9 | PostgreSQL i CI | TypeScript-underlaget: version 18 i tjänstecontainer. Skyddsnätet: 16, eget kluster med TLS och omstart. | Version 18 i ett eget kluster som riggen startar. En tjänstecontainer räcker inte utan extra arbete. |
| 10 | Databasroller | Datamodellen har fyra arbetande roller, gränserna fyra andra, driften fem, frysningen en gemensam `_app`. | `spelserver`, `webb`, `studio`, `dealerworker`, `lasare` och ägaren `migrator`. |
| 11 | Migreringar | Gränserna: `schema.sql` per modul. Datamodellen: en serie. | En serie. Filer per modul kan inte ordna främmande nycklar mellan modulerna. |
| 12 | Tomma ytor | Protokollets etapp 3 vill ha tomma ytor. TypeScript-underlaget skapar inga tomma mappar. | Inga tomma mappar. Undantag: en minsta Next-app för att prova Vercel med en låsfil. |

## 5. Bygge: detta måste provas i etapp 3

1. **En låsfil i roten med Vercels `services`.** I dag har varje tjänst eget `root` och eget `npm ci` (`vercel.json`). Alla tre förslagen vilar på att roten hittas. Ingen har provat.
2. **Realtidskanalen ska buntas.** `apps/speech/.npmrc` har `install-links=true`, alltså kopierade paket. Då vägrar Node köra `.ts`. Produktens reserv, en rad JavaScript som importerar resten, hjälper inte om resten är kopierad `.ts`.
3. **Spelserverns container.** Vilka `package.json` som `npm ci` kräver när bara vissa arbetsytor kopieras är okänt. Prova innan regeln om `COPY` skrivs.
4. **En lätt docka i en riktig telefon** före spelbordets klient. Alla underlag säger samma sak.

## 6. Regler som saknas i alla tre

Alla förslag har filer som två agenter ändrar samtidigt fast de arbetar i olika mappar. Mitt förslag är fyra korta regler:

- **Låsfilen:** ett nytt beroende går in i en egen liten PR före arbetet som behöver det.
- **Migreringar:** numret delas ut av ledaren. CI fäller två filer med samma nummer och en ändrad gammal fil.
- **Kontrakt först:** en ändring i `spel/*/kontrakt` eller `innehall/*/format.ts` går in före koden på båda sidor.
- **Listor med en rad per spel** ligger på exakt två ställen: spelservern och webben.

## 7. Sammanvägt träd

```text
scoutgaming/
├─ appar/                      Vercel, ett projekt. Importeras aldrig av någon.
│  ├─ webb/                    app/{(spelare),logga-in,bolag,chef}; en yta importerar inte en annan
│  ├─ studio/                  app/ och steg/{input,docka,rorelser,scen,lagg-ut}; steg känner inte syskon
│  └─ kanal/                   bordets socket och kommandon; buntas till en fil
├─ tjanster/                   Render. Importeras aldrig av någon.
│  ├─ spelserver/              enda processen som rör pengar; Dockerfile, spellista.ts
│  └─ dealerworker/            jobb/ (kö, bakning, lätt docka) i TypeScript; python/ enda platsen för Python
├─ spel/
│  └─ blackjack/               roulette får samma form när det byggs
│     ├─ kontrakt/             kommandon, läge, händelser, gränser, tider, rörelsekrav; ren
│     ├─ karna/                regler, runda, sko, skobevis; ren
│     ├─ spelbord/             koordinator och avräkning bakom portar; ren
│     ├─ klient/               bordets yta; når kontrakt, scen3d och innehållets format
│     └─ prov/
├─ innehall/                   varje slag: format.ts, kontroll.ts, lager.ts, prov/, start/ vid behov
│  ├─ personer/                samtycke, underlag, radering
│  ├─ dockor/                  tung källa och lätta varianter
│  ├─ rigg/                    leder.json, mimik.json, handprofiler.json, figurmodell, bakning
│  ├─ rorelser/                spår med ankare, ursprung och rättighet; inga personnamn
│  ├─ rorelsescheman/          nivå 1 till 4 och «krävs»; kraven kommer in från spelet som argument
│  ├─ bord/                    former/ med mått; val av filt, yta, sko, låda och stol
│  ├─ bakgrunder/              bild, ljus, horisont, licens
│  └─ scener/                  dealer + bord + bakgrund + schema; det Jakob kallar konfiguration
├─ paket/                      delat; varje paket säger i package.json vad det använder
│  ├─ konton/ bolag/           inloggning, sessioner, aktör; medlemmar och behörighet
│  ├─ planbok/                 saldo, journal, avräkning; egen dörr ./rapport som bara läser
│  ├─ bordsmotor/              portar, lagring, kvitton, klocka, revisionskedja
│  ├─ publicering/             spel och spelversion; dörren ./las når aldrig innehall
│  ├─ slump/                   ./kvitto är ren, ./kalla bara i spelservern
│  ├─ jobb/ filer/ ingang/     kö och köp; objektlager; signerad trafik
│  └─ scen3d/ utseende/        three.js för studion och spelet; casinos färger och knappar
├─ databas/                    schema/0001-…, roller/, kod/, agare.json, installera.ts
├─ prov/                       neutral fixtur, rigg med riktig PostgreSQL, hel hand genom kanalen
├─ verktyg/                    granser, form, prov, driftsatt
└─ .github/workflows/          CI och Foreign branch guard
```

**Riktningen:** `appar` och `tjanster` → `spel` → `paket/{scen3d,publicering}` → `innehall` → övriga `paket` → `databas/kod`, utan cirklar. Innehållet importerar aldrig ett spel; studions app skickar in spelets krav.

**En agent läser:** sin mapp, kontrakten i de paket som mappens `package.json` räknar upp, och AGENTS.md.
