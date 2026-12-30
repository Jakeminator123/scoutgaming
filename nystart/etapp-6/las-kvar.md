# Vad etapp 4 och 5 lämnar till etapp 6

**Slutsats**

- Det mesta har en plats i 6.1 till 6.8. Tyngst är 6.1, 6.2 och 6.3.
- Det som inte passar är mest grundarbete för studion: skydd före första uppladdningen, roller, dealerworkern som tjänst, `vantar`-listan, Pythonproven och egna tider.
- Inget underlag lämnar något uttryckligen till 6.6 (finlira).
- Kvittona säger sällan "etapp 6". Raderna under B är min bedömning av vilken leverans de hör till.

| Tal | Värde | Slag |
|---|---:|---|
| Rader i tabell A (planer) | 26 | räknat |
| Rader i tabell B (kvitton) | 14 | räknat |
| Rader i C (passar inte) | 12 | räknat |
| Regel 4, ny spelversion per spel | omkring 80 rader med prov | skattat i planerna |

**Hur jag har läst.** Sökt i `etapp-4/*.md`, `etapp-5/*.md`, MALBILD och PROTOKOLL efter "etapp 6", "6.x" och "studion". Listorna `kvar`, `till_ledaren` och `kvar_for_ledaren` i kvittona under 5-0 och 5-1 är utdragna med skript, och långa punkter utan studioord är bara lästa i början. Flyttlistan är inte genomgången här.

Förkortningar: MB = `MALBILD.md`, PK = `PROTOKOLL.md`, e4 = `etapp-4/`, e5 = `etapp-5/`. Slag: **K** krav, **F** förslag, **Ö** öppen fråga.

## A. Uttryckligen lämnat i planerna

| Vad | Var | Lev. | Slag |
|---|---|---|---|
| Spara, ångra, låsa, lösa krockar, lägga ut (KRAV 20) | e5/plan-5-1.md:572, plan-5-0.md:439, plan-5-2.md:558 | 6.1 | K |
| *Lägg ut* trycks en gång, ett eller flera bolag, Scout förvalt. Låser och tilldelar själv med `tilldelaScen`. Hos Scout öppnas ett spel direkt | e4/dorrar.md:800, PK:234, e5/plan-5-3.md:449 | 6.1 | K |
| Studion får en egen motsvarighet till `publicera.ts` (får inte läsa `ytor/webb`) | e5/plan-5-3.md:449 | 6.1 | K |
| Ändrad scen ger ny spelversion per spel i samma transaktion, bolagets val följer med | PK:387, MB:588, e4/dorrar.md:810, plan-5.md:242, plan-6.md:482 | 6.1 | K |
| Chefens *Lägg till* tas bort när *Lägg ut* finns | e4/dorrar.md:802, e5/plan-5-3.md:44 | 6.1 | K |
| Det låsta är fast. Saknas handprofilen går scenen inte att låsa, och beskedet säger vad som saknas | PK:388, PK:391 | 6.1 | K |
| Kartan skrivbar: förval, välj bort, dra, radera, beställa, justera. Använt klipp dras tillbaka | e5/plan-5-1.md:107, :577, plan-5-0.md:438 | 6.2 (beställa 6.4, justera 6.6) | K |
| Parkerade klipp kan bli varianter bara om de får en handling | e5/rorelsepaketet.md:174 | 6.2 | K |
| Biblioteket, *Lägg till*, uppladdning, *Bygg som docka* | e5/plan-5-1.md:573, plan-5-0.md:438 | 6.3, 6.4 | K |
| Förarbete före `skyddad`:s transaktion och tre gamla fall i `studio-admin-api`, före första uppladdningen | e5/plan-5-1.md:574, dorrar-5.md:199 | 6.3 (före) | K |
| Film och dockor av personer kräver samtycke och full radering | e5/plan-5-1.md:575, plan-5-2.md:557, MB:503 | 6.3 | K |
| Radering av en person: egen databasfunktion. Pausar spelen (`erasure`), stryker raderna när filerna är borta | e4/dorrar.md:43, plan-3.md:495, MB:247 | 6.3 | K |
| Raderingen läser också `studio.upload_permits` (ny funktion i dörren). Äldre tillstånd väntas in eller nekas. `sistaTillstand` | e4/PLAN.md:80, plan-5.md:297 | 6.3 | K |
| Jobb som raderar filer, städning, föräldralösa filer (KRAV 1 och 13), gravsten. SVG-prov vänds till att neka | e4/plan-5.md:349, :513, e5/plan-5-1.md:579 | 6.3 ("etapp 6 steg 3") | K |
| Bolagets text *Pausat: dealern är borttagen. Välj en ny dealer.* | e5/plan-5-3.md:453 | 6.3 (yta i `ytor/webb`) | K |
| Verktygen blir jobb i dealerworkern. Bakningen körs från studion, inte i games | e5/plan-5-1.md:57, :578, PLAN-5.md:97 | 6.4 | K |
| Beställningens nummer på `film_clips`. Var variantens slutord bor är inte bestämt | MB:274 | 6.4 (slutordet 6.2) | K / Ö |
| Intaget av rörelsepaketet som jobb | e5/rorelsepaketet.md:174 | 6.4 | F |
| `utrullning.ts` frågar `grund/jobb` före utrullning av dealerworkern | e4/plan-7.md:513 | 6.4 | K |
| Seriernas skarvar i paketet är kapdata | e5/rorelsepaketet.md:24, :174 | 6.5 | F |
| `kortfoljd.ts` följer med från casino | PK:381, MB:517 | 6.5 | K |
| Studions steg 1 och 2: underlag till docka, kontroller | e5/plan-5-0.md:112-113, :438 | 6.3, 6.7 | K |
| Köpt film: sist, varje köp kräver ägarens ja med skattad kostnad. Först skarvprovet T1 och T2 (omkring 508 krediter, skattat) | PK:379, MB:316, e5/plan-5-1.md:576 | 6.8 | K |
| Prov utan kostnad före första köpet: samma giv på person A:s docka i gammal och ny games. Ingen grunddocka ur casino | PK:380, MB:317, e5/plan-5-1.md:236 | 6.8 | K |
| Ingen film köps på dagens rörelsepaket medan ägaren gör om rörelserna | e5/rorelsepaketet.md:174 | 6.8 | K |
| GPU-kedjan står kvar. Flyttlistans rader som stryker GPU-platser och jobbtyper i etapp 6 väntar på ägarens ord | PK:394, MB:427 | 6.4 (får inte röra) | K |

## B. Ur kvittonas `kvar` och `till_ledaren` (e5/)

| Vad | Var (kvitto) | Lev. | Slag |
|---|---|---|---|
| Den som skriver scener måste fylla `placement` (mått-, plats- och riggversion) och lägga stolen i `studio.table_props`, annars visas inte scenen | 5-1/F7/hopsattning.json:23, F6/hopsattning.json:21 | 6.1 (börjar i 5.1 PR 3a) | K |
| En egen scen ska ligga först i bolagets lista | 5-0/6a/del-studio.json:42 | 6.1 | F |
| Vem sätter namn, språk och gräns: utvecklaren i steg 5 (målbilden) eller bolaget i *Nytt spel* (visningen)? PK:234 nämner bara bolagsvalet | 5-0/6a/rattning.json:14 | 6.1 | Ö |
| En pensionerad dealer går fortfarande att välja så länge scenen är aktiv (kontrollerat i `innehall/scener/lagring.ts`) | 5-1/F7/hopsattning.json:21 | 6.1 | Ö |
| Webben läser bara klipp ur låsta scener bara om en vy byggs | 5-1/F6/rattning.json:30 | 6.1 | Ö |
| Lugn (`calm`) finns för filmklipp men inte för dockans rader | 5-1/F6/del-databasen.json:283 | 6.2 | Ö |
| Databasen nekar inte en `dealer_versions`-rad för en filmdealer | 5-1/F6/del-databasen.json:284 | 6.3 | Ö |
| Prov som låser att bara rollen `studio` skriver granskningen av filmklipp och filmdealer | 5-1/F6/del-databasen.json:285 | 6.3 eller 6.5 | F |
| Intaget lägger en egen fil som underlag (spärren täcker bara filmer och kortspår) | 5-1/F6/rattning.json:31 | 6.3, 6.5 | F |
| Klipp ur samma tagning sparas i en transaktion eller ett i taget (lås per fil) | 5-1/F6/rattning.json:32 | 6.5 | K |
| Riggens version får aldrig bära ett personnamn, och kontrollen ser det inte | 5-1/F9/rattning.json:27 | 6.3, 6.7 | K |
| Får mått ur de två filmade förlagorna användas i en publik produkt? Obesvarad | 5-1/F5/hopsattning.json:33 | 6.7 (gäller redan nu) | Ö |
| Kartans stadier och klippkort i visningen är påhittade och byts när listan finns | 5-0/6a/del-studio.json:43 | 6.2 (troligen löst i 5.1 PR 5d) | F |
| Dealerns handlingar har ingen reserv. Den hör till reservtrappan (5.1 PR 6a) | 5-1/F6/hopsattning.json:23 | 6.2, om den inte byggs i 5.1 | Ö |

`till-skon` stod som öppen i kvittona men är avgjord: `kravs` är sant i `spel/blackjack/kontrakt/handlingar.ts` (läst på main).

## C. Passar inte i någon av de åtta

| Vad | Var | Slag | Mitt förslag |
|---|---|---|---|
| Dealerworkern som ny Render-tjänst: minnet mäts först, ägarens ja, container med Node, två Python-miljöer och Blender, utrullning för hand | MB:171, :341, :423, PK:195 | K | Egen förleverans före 6.4 |
| Pythonproven in i CI | MB:347 | K | Samma förleverans |
| Egen Meshy-nyckel med köptak, ägarens ja | MB:428 | K | 6.7, men ja:et begärs i förväg |
| `vantar` i `granser.json` ska vara tom efter etapp 6 | MB:146 | K | Slutvillkor för etappen |
| Klart när: underlag till utlagt spel utan kodändring, bolag publicerar samma scen, en person raderad på prov | MB:525 | K | Slutprov för etappen |
| Roller `chief` och `developer` delas ut. Först rättas att `chief` har `konto.bjud_in` fast bara `admin` går att bjuda in. Skilda konton för chef och utvecklare | e5/plan-5-0.md:440, plan-5-3.md:454 | K / F | Liten egen PR, eller senare |
| Egna tider per scen (`lead_ms`, `card_ms`) | e5/plan-5-1.md:581, plan-5-2.md:561, dorrar-5.md:185 | F | Vänta, förvalet räcker |
| Resten av casinos skor och slaskar, val av stol | e5/plan-5-1.md:580 | F | Vänta |
| Scener med egna filmade dealrar i bolagets lista | e5/plan-5-3.md:452 | F | Följer av 6.1 och 6.5 |
| Bolaget skapar en egen dealer | MB:521, PK:240, e5/plan-5-3.md:451 | K (senare) | Efter 6.8. Bygg inte nu, men stäng inte vägen |
| Regissören utifrån: dörr och minne. Bara sömmen finns från 5.1 PR 6a | MB:524, PK:384 | K (efter etapp 6) | Ingen leverans i etapp 6 |
| Varianter vid en händelse | MB:523, e5/plan-5-1.md:195 | F (senare) | Efter etapp 6 |

## Att tänka på i förplanen (min bedömning)

- **Fasta antal:** PK:376 förbjuder utskrivna antal. MB:274 och :317 och flera kvitton nämner ändå tal ur dagens games. De ska inte in i planen som krav.
- **6.6 saknar underlag** i det jag läst för etapp 4 och 5. Förplanen får hämta det ur målbilden och de gamla källorna.
- **Ordningen** (MB:509) är 6.1, sedan 6.2, sedan dealerworkern. Raderingen (6.3) behöver jobbkön och workern, så förleveransen i C måste ligga före 6.3, inte bara före 6.4.
