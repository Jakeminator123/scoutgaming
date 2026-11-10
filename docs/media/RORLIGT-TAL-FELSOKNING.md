# Rörligt tal: så fungerar det och så felsöker man

Sidan är till för den som ska förstå, följa upp eller felsöka dealerns rörliga tal (tal med läppsynk) vid det delade bordet. Drift och teknik står i [TALKEDJA-RUNPOD](TALKEDJA-RUNPOD.md), läget just nu i [NEXT-AGENT](../NEXT-AGENT.md). Siffrorna är mätta i produktionen 10 november 2026.

## Kedjan, steg för steg

En fråga i chatten går genom sju led. Tiderna gäller en varm worker.

1. **Webbläsaren** skickar frågan till motorn (`croupier-v3` på Render, Frankfurt).
2. **Motorn kontrollerar** att spelaren sitter vid bordet och läser bordets läge och spelarens minne (cirka 2 s).
3. **Texten** hämtas från OpenClaw via Director (2–4 s). Den visas i chatten så fort den finns.
4. **Förvärmningen** startar samtidigt som steg 2. Motorn kontrollerar röst, publicering, driftläge och budget och postar ett jobb till dealerns egen GPU-bana på RunPod (5–7 s sedan #1269, förut 8–10 s).
5. **Workern**, en container med läppsynksmodellen, tar jobbet, kontrollerar modell och talbank och ringer upp motorn (cirka 6–7 s varm, 30–55 s kall; den nya releasen i #1270, utrullad 10 november, ska ta det varma till cirka 1,5 s, ännu inte mätt).
6. **Rösten** hämtas från ElevenLabs när texten finns (0,3 s för hela svaret).
7. **Munrutorna** ritas av workern i stycken om 12 rutor (0,5 s film) och går via motorn till alla webbläsare vid bordet. Webbläsaren startar ljudet när 24 rutor har kommit och lägger munnen ovanpå dealerns kroppsklipp.

Från fråga till ljud tar det 13–15 s med varm worker och 50–70 s med kall.

Dealern har **en bana**, alltså en GPU-worker. Två saker kan inte renderas samtidigt för samma dealer; den som kommer tvåa får svaret som bara text.

### Öppningsrepliken: tal medan hon delar ut

- Vid rundans **första insats** begär motorn en kort lyckönskning (högst 10 ord) och förvärmer banan.
- Repliken renderas mot de givklipp bordet kommer att spela, så att munnen följer given.
- Insatsfönstret är **20 s**. Är repliken klar när given startar sägs den under given. Annars spelas den inspelade lyckönskningen som förut. Given väntar aldrig.
- Går modellens svar inte att säga (för långt, fel sorts svar eller fel) säger hon svarets första mening eller "Lycka till, <namn>!" (#1276).
- Dealern behöver en filmad givprofil, en talbank som innehåller givklippen och givtagningar som är kopplade till projektets rader i de posvarianter öppningen behöver. **Maud och Vera saknar det sista** (10 november): repliken släpps med `moving_deal_exact_video_missing` och den inspelade lyckönskningen spelas. Ett sådant bord pausas en timme (#1278), så att felet inte ger en kallstart per runda.

## Det som är rätt inställt i dag

- **Konto och image:** produktionen kör på Jakobs RunPod-konto med en endpoint per dealer (`bo8xu23swg5cmr` maud, `1pt07624s5iqfg` vera-v1), RTX 4090/A40/A6000 i europeiska datacenter, min 0 och max 1. Alla dealers delar en image ([IMAGES](../operations/IMAGES.md)). Det som är per dealer är talbanken i Blob.
- **Röst:** dealerns röst står i hennes talprofil i Admin (Röst och persona), inte i någon miljövariabel. Maud har sin klonade röst. Talköraren för inspelade repliker läser samma profil (#1267).
- **Driftläge:** Sparläge för Maud och Vera. Av nekar allt tal.
- **Anslutningar:** `node tools/env-ping.mjs --env-file .env.local` provar varje nyckel (Render, Vercel, Neon, Blob, RunPod, ElevenLabs) utan att skriva ut något värde.

## Det som ofta går fel

| Symptom | Orsak | Så syns det | Åtgärd |
|---|---|---|---|
| Väntan 50–70 s | Kallstart: modellen laddas i 30–50 s | `tal-logg`: kall | Se nästa rad |
| Kallstart mitt i en session | Ett jobb avbröts hos RunPod (`cancel: provider`), vilket startar om workern. Vanligast: en öppningsreplik som släpptes, ett svar som klipptes av en giv, en spelare som lämnade | `moving_speech_session_end … cancel: provider` följt av ett kallt svar | Releasen i #1270 är utrullad 10 november och behåller modellen när workern hinner sluta själv |
| Bara text, inget tal | Banan tog inte emot: den laddar eller startar om efter ett avbrott, är upptagen av ett annat svar, står på Av, eller motorn deployades nyss | `moving_speech_preparation_failed … cause` | Vänta tills antagningen är öppen och fråga igen |
| Talet klipps mitt i | Sidan återanslöt, fliken doldes eller bordet stängdes. En giv eller en ny fråga klipper inte längre ett svar (10 nov 2026) | `moving_speech_stream_interrupted … moving_speech_no_listeners` | Se "Kända svagheter" |
| Svaret tystnar efter 4–5 s utan giv | Kroppen ritas ur viloklippet, som har en enda nyckelruta. Varje påfyllning avkodade klippet från början och hann till slut inte före uppspelningen | `moving_source_frame_unavailable` i webbläsaren, `stalls` 0 | Rättat 10 nov 2026: avkodaren fortsätter där den slutade. En sen kroppsruta pausar svaret och avbryter det inte |
| Ljudet hackar eller pausar | Munrutorna kom för glest (ett stycke räcker 0,5 s) | `moving_speech_stream_timing … maxGapMs` över 1000 | Takten rättades i #1262; följ `maxGapMs` |
| Hon talar inte under given | Öppningsrepliken släpptes: materialet kan inte bära den (`moving_deal_exact_video_missing`), texten gick inte att säga (rättat i #1276) eller den hann inte på 20 s | `opening_line_dropped … reason` | Se "Öppningsrepliken" ovan och NEXT-AGENT |
| Inget tal efter en ändring på RunPod | Endpointen ändrades medan en varm worker körde (`drift_observation_unverified`) | Admin › Taldrift | Sätt `workers.min` 0 och vänta ut workern |
| Fel röst på inspelade repliker | Replikerna gjordes före #1267 med fabrikens förvalda röst | Admin › dealerns Klipp › talfacken | Gör om replikerna |

## Kända svagheter

- **En giv klipper inte längre ett svar (10 nov 2026).** Startar en plan medan dealern talar, talar hon klart. Planens kort läggs på sin tid på bordsklockan utan film, och planens inspelade repliker hoppas över. Slutar svaret mitt i planen spelas nästa steg med film (`shared-room-presentation.mjs`, `speechLive()` per steg). Den tysta slutdelen av ett svar (kroppens varv går klart) lämnar plats direkt när en giv eller nästa svar väntar.
- **Svar väntar på sin tur, högst 30 s.** Webbläsaren löser in biljetten direkt och buffrar svaret. Talet börjar först när ingen plan spelas eller väntar, tidigare svar är klara och insatsfönstret inte stänger inom svarets talade del plus 1,5 s; annars väntar det till efter given. Efter 30 s blir svaret text (`speech_wait_timeout`). Klientens transportgräns är 45 s från anslutningen, så ett svar som buffrat länge och sedan väntar länge kan sluta som `speech_playback_failed`.
- **En dold flik** kan ge fel på ett svar som hördes klart (`moving_speech_sequence_incomplete`).
- **Loggen säger inte varför antagningen nekade** (`drift_not_admitting` har ingen underorsak i raden).
- **Webbläsaren rapporterar inte** vad den faktiskt spelade. Pauser i uppspelningen (`stalls`) syns bara i ett prov.

## Följa upp

- **`node tools/tal-logg.mjs --minutes 60`** ger en rad per fråga och replik: väntan, kall eller varm, var tiden gick och varför något avbröts.
- **`node tools/tal-status.mjs`** visar om röst, repliker, talbank, driftprofiler och image hänger ihop, med OK eller AVVIKER per sak ([Tal: en källa per sak](TAL-KALLOR.md)).
- **Motorns rader** i Render-loggen för `croupier-v3`: `shared_room_chat_timing`, `moving_speech_start` (med tid per fas i förvärmningen), `moving_speech_stream_timing`, `moving_speech_session_end`, `moving_speech_preparation_failed`, `moving_speech_stream_interrupted`, `opening_line_*` och `moving_speech_warm`. Raderna bär aldrig text, spelare eller rum. Taken räknas per timme.
- **Workerns diagnostik** finns hos RunPod i cirka 30 minuter efter ett jobb, och bara när jobbet inte avbröts via API.
- **Prov vid bordet** görs i en Chrome med fönster. En fönsterlös ritar inga munrutor. En plats utan insats släpps efter cirka 90 s.

## Regler som håller det stabilt

- Ändra aldrig en endpoint medan en varm worker kör.
- Kalla inte talet klart förrän ett helt svar har spelats i en vanlig webbläsare.
- Vänta efter en motordeploy tills antagningen är öppen innan ett prov räknas.
- Bygg ingen talbank mellan merge av en ny workerrelease och utrullningen av imagen.
- Byt inte röstmodell eller språkmodell för fartens skull. De står för under 4 s av väntan.
