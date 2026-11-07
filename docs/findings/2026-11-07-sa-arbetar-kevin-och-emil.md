# Så arbetar Kevin och Emil: ankarbild, en tagning per klipp och klippgränser

Datum: 7 november 2026. Underlag: Emils klippaket för Astrid (24 september 2026, README i paketet `astrid1-emil-crf12`), Emils demo 2.0 och V3 (README och INTEGRATION i paketen `croupier-scoutgg` och `astrid-demo-v3-emil`), Kevins gren `kevin-staging` (se [Kevins staging mot main](2026-11-07-kevin-staging-vs-main.md)) och snabbkedjans kod på main. Skriven för att svara på frågan "hur når vi deras kvalitet": det är metoden som skiljer, inte modellen.

## Kort version

- **Allt utgår från en ankarbild.** Emils och Kevins dealer har en enda startbild (1080 × 1920, dealern i vila med rummet inbakat). Varje klipp börjar byte för byte i den bilden och slutar i den, eller i den plus ett vitt kort på platsen. Därför kan klippen spelas i valfri ordning utan övertoning och utan passning.
- **En tagning per klipp.** Varje klipp är en egen generering (MiniMax Hailuo 3) från samma ankarbild med ett eget prompt. Ingen film styckas upp. Det är därför tröjan, ljuset och rummet är identiska mellan klipp: alla klipp läser samma pixlar som start.
- **Få, korta och många klipp.** Åtta givar (plats 1 till 7 och dealerns), fyra till sex vilor på tre sekunder, väntbitar på en sekund, repliker på samma bild. Vilorna väljs viktat och upprepas aldrig två gånger i rad.
- **Klienten klipper aldrig mitt i en rörelse.** Gesten landar, nästa klipp startar på klippgräns, ett sent klipp glider i fas i stället för att söka. Två videoelement växlar över stillbilden.
- **Talet ligger på ankarbilden.** Munnen läppsynkas med MuseTalk på startbilden (eller på en kedja av lugna vilor), rösten kommer från Cartesia eller ElevenLabs, och klippet slutar med stängd mun som tonar tillbaka till startbilden.

## Emils klipp (september 2026)

| | Emils val | Varför det ser bra ut |
| --- | --- | --- |
| Format | MP4 H.264 crf 12, yuv420p, BT.709, 24 fps, 1080 × 1920, utan ljud | crf 12 ger ungefär 7 Mbit/s; ingen omkodning efter genereringen |
| Startbild | Hailuo 3:s egen återgivning av Kevins ankarbild, inte ankarbilden själv | klippen matchar startbilden utan hopp eftersom modellen själv ritat den |
| Giv | kortet dras ur skon, glider, vänds och läggs med vit framsida; handen tillbaka; 2,7 till 3,5 s | gränssnittet ritar valören över det vita kortet när det ligger stilla |
| Kortets läge | fast centrum per plats, kort 63 × 85 px, i `kortpositioner.json` | landningen är känd i förväg, ingen spårning behövs |
| Vilor | sex klipp à 73 rutor: stilla, blinkning, andetag, blick åt sidan, hand mot kinden, förnärmad | varje klipp börjar och slutar i startbilden; viktning: stilla och blinkning mest, kind och förnärmad sällan |
| Repliker | 17 repliker läppsynkade på startbilden (MuseTalk, rösten Victoria från Cartesia) | samma start- och slutbild som vilorna, så talet går in mellan vila och giv |

I demo V3 tog Emil bort två vilor (blinkning och förnärmad) för att de inte såg bra ut, gjorde om alla repliker med hela slutet (munnen stängs och tonar tillbaka till startbilden), lade färgkorrektion och skärpning på MuseTalks mun, och ritar ett riktigt kort med valör exakt över klippets kort när det ligger på plats.

## Emils demo: hur klienten spelar

- Stillbilden ligger underst, två videoelement växlar ovanpå. Alla klipp börjar och slutar i startbilden, så bytet vid klippgräns är osynligt.
- När ingenting händer går vilorna i en viktad slumpföljd. Svar och spelhändelser köas och spelas vid nästa klippgräns. Medan dealern tänker startas ingen ny vila, så svaret behöver sällan vänta.
- Repliker finns i tre varianter per spelhändelse och slumpas. 17 händelser gånger tre blir 51 klipp per språk.
- Levande tal: text från en språkmodell strömmas till rösten medan den skrivs, läppsynken görs på GPU med NVENC, och klippet skickas till alla vid bordet. Mätt ungefär fyra sekunder från meddelande till färdigt klipp med varm GPU. Servern väljer bort långsamma GPU-maskiner.
- Ljudnivå −16 LUFS på repliker; vilor och givar är tysta.

## Kevins tillägg i spelet

Kevins staging bygger på samma klippdisciplin och lägger till spelbeteende (detaljer och radhänvisningar i [Kevins staging mot main](2026-11-07-kevin-staging-vs-main.md)):

1. **Gesten landar.** En vila som är nästan klar spelas ut i upp till 2,5 gånger hastighet i stället för att klippas när kortet kommer.
2. **Glid i fas.** Ett klipp som startar sent spelas något snabbare tills det är i fas; sökning i filmen används bara som reserv.
3. **Dealern över korten.** Händer och ärm ritas i ett lager över kortlagret; filmkortet maskas efter spårets fyra hörn.
4. **Viktat vilourval med minne.** Senast spelade vilor får vikt 0, en fjärdedel och hälften; huvudrörelser sällan; väntbitar på en sekund under spelarens beslut.
5. **Tal över en kedja av lugna vilor**, deterministisk från talets seed, med sömlös överlämning (ledtid 100 ms).
6. **Rummet inbakat.** Bakgrund, bord och sko är en bild i dealerplanets koordinater; bredbilden 2560 × 1440 är planet skalat 0,75 i mitten. Standard 2-filmen skär själv kroppen vid relingen.
7. **Ljud och format.** Ambiens som sänks under tal, effekter för kort och marker, AV1 eller HEVC per enhet med samma rutantal som originalet, förladdning av varianter innan bordet öppnar.

## Så skiljer sig snabbkedjan på main

| | Kevin och Emil | Snabbkedjan (main 7 november) |
| --- | --- | --- |
| Källa | en ankarbild, en tagning per klipp | referensbild plus bankens film; tio block (vila, redo, giv, redo, vila) renderas med aleph2 och styckas efteråt |
| Konsekvens mellan klipp | given av att alla klipp startar i samma pixlar | nyckelbilder i par, VILA-pose inom tolerans, passning per klipp; blocken skickas utan seed och färg/textur matchas inte |
| Rörelsemodell | en modell (Hailuo 3) | två: aleph2 för blocken, wan3 för vilor, gest, talkropp och till/från bord, med olika utseende och 30 till 24 fps |
| Kodning | en gång, crf 12 | tre till fyra omkodningar, delningen med B-rutor; 3,4 till 4,1 Mbit/s mot bankens 5,7 |
| Rummet | inbakat i klippet | grön dealer nycklad på lager (bakgrund, bord A, detalj) |
| Spelaren | landar, glider, händer över kort, viktade vilor | portat 7 november på gren (Samling 17): gesten landar, glid ikapp, framdel över korten, viktat vilourval och väntbitar |

Det som är medvetet annorlunda och ska förbli så står i [Kevins staging mot main](2026-11-07-kevin-staging-vs-main.md): servern äger utfallet, en dealer per bord, bord A och egna bakgrunder i lager, fabrikstillverkade dealers.

## Vad vi tar med oss

1. **Ankardisciplin även med block:** fast seed per dealer, samma modell för all rörelse (aleph2 också för vilorna med bankens vilotagningar som källa), färg- och texturmatchning per klipp mot referensbilden, en enda kodning utan B-rutor. Se [DEALERKEDJAN](../media/DEALERKEDJAN.md), avsnittet om texturdrift.
2. **Mät textur i fasta punkter.** Spara färg och textur i några punkter på tröjan per klipp i journalen, som matchning och som varning för drift. Samma mekanism som färgmatchningen.
3. **Prova en tagning per klipp för vilorna.** Litet prov: fyra vilor från en gemensam ankarbild, jämför med dagens block. Om skillnaden är stor är det argumentet för Emils metod på fler klipptyper.
4. **Behåll klientporten.** Landa, glid, lager och viktade vilor är redan gjorda på gren och kräver inga nya klipp.
5. **Kvar att porta:** tal över vilokedja, ljud på delade bordet, format per enhet, förladdning. Ägare enligt arbetsfördelningen: klipplogik Emil, visning Kevin.

Bedömning 7 november: scenen är på deras nivå med inbakat rum eller v6; dealerklippen ligger på ungefär 6 av 10 mot deras 9, främst på grund av texturdrift och de två utseendena. Med punkt 1 och 2 bör 8 till 8,5 nås utan systembyte. Full jämlikhet kräver riktig filmning eller en tagning per klipp från ankarbild.
