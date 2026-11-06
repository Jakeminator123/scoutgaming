# Rörligt tal och skapade talklipp i Admin

Status: aktivt uppdrag beställt av Jakob. Detta dokument beskriver mål och återstående arbete; det intygar ingen implementation, driftsättning eller godkänd läppsynk.

## Mål och produktflöde

En gemensam implementation ska betjäna registrerade dealers, med deras egna klippbanker och röstprofiler. Två användningar ska vara tydliga:

1. Rörligt tal under spelet, genom befintlig talruntime och GPU-worker.
2. Skapa ett beständigt talklipp i befintliga Admin: välj dealer, källklipp/rörelsesekvens, språk och exakt replik → generera → förhandsgranska med ljud → spara som en ny tagning som väntar på granskning → välj talfack och publicera genom ordinarie flöde.

Det andra flödet är en egen produktförmåga. En fungerande liveström visar inte att en sparad tagning kan skapas. Bild och ljud i levererad MP4 ska höra ihop, med spårbar exakt text, röst, källklipp, bank- och rendererversion.

En separat uppladdad stillbild krävs inte för det rörliga flödet. Viloreferensen väljs som en bildruta ur dealerns video. Ingen kodmapp skapas per person.

## Astrid och befintlig kod

Den borttagna Astrid-workern kunde returnera en hel MP4 från ljud och sin förberedda stillbildsavatar. Dess helfilsgren var bunden till ursprungsavataren; generiska dealerreferenser stöddes i sessionsgrenen. Att renderaren hade detta stöd bevisar inte att ett komplett Admin-flöde för att skapa och registrera tagningar fungerade.

Astrid-raderingen ska bestå. Återanvänd lämpliga generiska kontrakt efter kontroll av aktuella konsumenter. Återskapa inte kamera, transkribering, basdealer, pensionerade helfilsrutter eller en parallell Astrid-tjänst.

Utgå från den levande [moving-workern](../../services/moving-gpu-worker/README.md), [bankberedningen](../../services/moving-gpu-prep/README.md), [Studio-workern](../../services/studio-worker/README.md), befintlig jobbjournal, medieregister, talgranskning och talfack. GPU-beräkning hör till GPU-workern; Vercel ansvarar för Admin/API. Den exakta jobbadaptern väljs efter inventering, utan att duplicera kö eller renderer.

## Arbetsordning och acceptans

| Steg | Leverans | Verifierbar acceptans |
| --- | --- | --- |
| A. Nuläge och ägarskap | Färsk main, öppna PR:er och verklig kedja för bank, röst, GPU, Admin och sparad tagning. | Varje tidigare fynd klassas som kvarvarande, redan löst, avsiktlig begränsning eller ej verifierbart. Ingen ändring bygger enbart på en gammal plan. |
| B. Felisolering | Beredskap och felorsak per dealer. En saknad, felaktig eller långsam bank påverkar inte redan friska dealers. | Två dealers: fel/timeout i den ena lämnar den andra tillgänglig; spelstarten hålls inom befintlig tidsbudget. Ägarskap, hash och releasekontroller består. Inga sena resurser skapas efter avbrott. |
| C. Bildrutor | En gemensam regel för referensposition i Admin, export och runtime, helst heltalsindex för bildrutor. | Varje giltig ruta kan väljas, inklusive sista rutan. 24 fps kräver inte att användaren räknar 125 ms-steg. Gamla sparade millisekundreferenser tolkas deterministiskt; gränser och ändrade källbytes testas. |
| D. Förbered dealer | Sammanhängande Admin-jobb för kontroll av material, bankberedning, lagring och verifierad driftkoppling. | Jobbet överlever omladdning och visar steg, fel, avbrytning och återförsök. Upprepad begäran skapar inte dubbla jobb eller kostnader. Ingen ny dealer kräver koddubbling. |
| E. Skapa talklipp | Generisk bakgrundsrendering av rörligt källmaterial plus exakt tal, kopplad till befintligt register och talgranskning. | Ny MP4 med synkat ljud, egen identitet och korrekt dealer/språk/text registreras som en ogranskad tagning. Förhandsgranskning, val av talfack och ordinarie publicering fungerar. Befintlig godkänd tagning skrivs inte över. |
| F. Verifiering och överlämning | Beteendeprov, UI-kontroll och faktiska driftprov där åtkomst och budget finns. | Minst två dealers provas oberoende. Kodprov, verklig GPU-körning och Jakobs ljud-/läppsynkacceptans redovisas separat. Saknad åtkomst eller mänsklig acceptans markeras som kvarstående. |

### Förberedelse och kapacitet

- Inventera stöd för upplösning, bildfrekvens, klipplängd och friläggning före export. Visa begripliga åtgärder i Admin. Material som avvisas får inte försvinna tyst ur förberedelsen.
- Behåll ett exakt internt mediaformat när renderaren kräver det. Vid konvertering skapas separata härledda filer med spårbar källa och uttryckligt val av beskärning/skala; original och godkända bytes lämnas kvar.
- Hårdkodade max åtta driftprofiler ska omprövas. Gör kapacitet explicit, validerad och synlig; ersätt godtyckliga kopplingar till JSON-listans längd där en konfigurerbar gräns räcker. Bevisa med fler än åtta syntetiska profiler om gränsen flyttas. Ingen obegränsad GPU-start.
- Egen endpoint per dealer är i dag en isoleringsmekanism: en dealers avstängning får inte dränera en annans jobb. Behåll detta tills en eventuell delad scheduler bevisar samma isolering. Automatisera anslutningen innan en större poolombyggnad övervägs.
- Röstprofil, klippbank, release och miljö ska kontrolleras tillsammans. Visa tydligt skillnaden mellan sparad konfiguration, verifierad beredskap och faktiskt genomfört talprov.
- Publicera en ny bank först när hela uppsättningen verifierats. Avbruten beredning får inte ersätta en fungerande bank. Ändrade källbytes kräver ny härledning och ny granskning.

### Skapade talklipp

Läge 6 nov 2026 kväll: filadaptern finns i workern (`op:"bake"`, [README](../../services/moving-gpu-worker/README.md#bakat-talklipp-fil-operation)) och imagen är publicerad. Veras `placebets` på svenska är bakad lokalt (RTX 3060 i Docker, cirka 110 s per replik). Dealer Factory har en replik åt gången (`cli.py speech-runpod`) och hela serien per dealer och språk (`cli.py speech-bank` en gång, sedan `cli.py speech-series`, lokalt eller mot en endpoint). Ingen endpoint finns, och Admin-jobbet nedan saknas: /snabb kan inte baka tal själv eftersom studio-workern på Render saknar GPU.

- Återanvänd samma renderer och bildrute-/ljudkontrakt för liveström och sparad tagning, med en tunn jobbadapter för filutdata där den behövs. Kopiera inte hela livekedjan eller dess sessioner till en ny tjänst.
- En bakgrundsrendering ska fungera utan att en spelare eller webbläsarflik hålls ansluten. Admin visar köad, pågående, klar, misslyckad och avbruten status från serverns journal.
- Frys dealer, källrevisioner, text, språk och röst när jobbet skapas. Servern kontrollerar behörighet och miljö/bolag vid beställning, status och resultat. Sena svar eller ändrad profil får inte skriva över ett annat jobb.
- Första leveransen kan använda ett valt kompatibelt klipp eller en redan stödd rörelsesekvens. Om repliken inte ryms ska flödet ge ett begripligt val eller avslag; klipp inte ljud och loopa inte en färdiginspelad mening som ersättning.
- Spara via befintliga medie- och recorded-speech-kontrakt. Automatisk filkontroll är inte visuell acceptans. Ny tagning väntar på granskning och väljs inte automatiskt som standard eller publiceras.
- Kostnadsreservation, timeout, avbrott, återförsök och städning ska använda befintliga budget-/jobbprinciper. En återkörd begäran får inte debitera samma arbete igen utan en uttrycklig ny beställning.

## Prov och vad som räknas som klart

Riktade prov ska täcka bankfel per dealer, exakt bildruteval, behörighet mellan dealers/bolag/miljöer, samtidiga jobb, återförsök, avbrott, omstart och sena resultat. UI-provet ska omfatta skapa → omladdning → färdigt resultat → granska → välj talfack → spara. När en godkänd syntetisk eller uttryckligen tillåten testtagning finns provas även ordinarie publicering och uppspelning.

För verklig GPU-verifiering krävs identifierad miljö, fungerande provideråtkomst och en verifierad budget med avstängning/städning. Använd aktuell godkänd testmiljö enligt [START-HERE](../../START-HERE.md); äldre previewadresser är inte bevis på att miljön fortfarande får användas. Skapa inga nya produktionsresurser eller kostnadstak på antagande.

Jakobs ljud-/läppsynkacceptans för ändrade talmedier följer repots regler och kan inte självsigneras under nattarbetet. Förbered spelbara prov och lämna den punkten öppet om Jakob inte har bedömt dem. Grön CI, korrekta hashar och första munrörelse bevisar inte synk.

Leverera prövbar kod så långt åtkomsten medger även om ett separat driftprov är blockerat. Rapportera exakt blockerare och nästa åtgärd. Markera inte hela uppdraget klart med enbart mockade providerprov.

## Samarbete medan main ändras

- Plan-PR:n innehåller bara denna beställda plan och dess ingång i dokumentindexet. Den är inte en påstådd funktionsleverans.
- Nattagenten äger implementationsarbete i egna `jakob/codex-*`-brancher från färsk `main`, med PR:er mot `main`. Börja med sammanhängande B–C och därefter D–E; kombinera bara där beroendena motiverar det.
- Läs [AGENTS](../../AGENTS.md), [START-HERE](../../START-HERE.md), aktuell överlämning och öppna PR:ers exakta fillistor före varje delsteg och före leverans. Prioritera oberoende filer när en annan agent äger överlappande ändringar.
- Vid uppstart är PR #1010 relevant för Studio-worker/infrastruktur, PR #1011 för Admin och PR #830 för talreservationer. Numren är samordningsingångar; hämta aktuellt tillstånd och anta inte att de fortfarande är öppna.
- Integrera aktuell main i egen featurebranch när överlapp eller kontraktsändringar kräver det, följt av riktad omprovning och färsk CI. Ingen force-push, ingen ändring av andras brancher, ingen merge av miljöbranchen preview in i en featurebranch.
- Ett redan löst fynd stängs med konkret evidens; det implementeras inte igen. Om en PR i uppdraget redan mergats skapas nästa egen branch från den nya main.
- Leverera kod-PR:er för mergande agent. Ingen automatisk produktionsmerge eller produktionsändring ingår i nattkörningen. Repoanvisningar för schema, GPU-budget och acceptans gäller; förbered allt oberoende arbete innan ett konkret beslut efterfrågas.

## Till mergande agent och dokumentation

Plan-PR:n kan granskas som dokumentation. Att merga den slår inte på någon worker och bevisar inte att kodarbetet är färdigt. Läs implementationens PR:er och aktuella verifieringsresultat separat.

Varje implementations-PR uppdaterar de sakguider som dess beteende ändrar:

| Ändring | Beständig dokumentation |
| --- | --- |
| Skapa, granska och använda talklipp | [Admins användarguide](../../apps/studio/docs/README.md) och Admins Hjälp |
| Bildrutor, ljud, tagningar och bankidentitet | [PRESENTATION-RUNTIME](../media/PRESENTATION-RUNTIME.md) |
| Bankberedning, GPU och endpointanslutning | [PAOW-BANK-KORNING](../media/PAOW-BANK-KORNING.md) samt berörda worker-README; gör körbeskrivningen generell när implementationen är generell |
| Miljövariabler | [ENVIRONMENT-VARIABLES](../operations/ENVIRONMENT-VARIABLES.md) och [JSON-registret](../environment-variables.json), bara namn och betydelse |
| Ändrat schema eller lagringsflöde | [BLOB-NEON](../storage/BLOB-NEON.md) och aktuell migreringsberedskap |
| Överlämning | [NEXT-AGENT](../NEXT-AGENT.md), kort och utan dubblerad historik |

Ompröva berörda delar i [TALKEDJA](TALKEDJA.md) och [RunPod-underlaget](../media/TALKEDJA-RUNPOD.md) mot det som faktiskt levererats. Uppdatera förbrukade tester, registreringar och Atlas-relationer i samma leverans. Återinför inte pensionerad kod för att uppfylla en gammal dokumentlänk.

Mergande agent kontrollerar ägarskap, exakt PR-head, aktuell main, buggranskning, obligatorisk CI och eventuell schema-/driftordning enligt repoets mergeverktyg. Källguiderna ska beskriva verklig funktion efter merge. När alla steg är avslutade och kvarvarande driftsbeslut har rätt hemvist tas denna tillfälliga plan och dess indexlänk bort; Git och PR:er behåller historiken.
