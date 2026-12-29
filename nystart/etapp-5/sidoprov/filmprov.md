# Filmprovet: en filmad dealer i telefonens webbläsare

**Slutsats: formatet fungerar i Edge på datorn, men ingen riktig telefon är provad.** Filmen blev genomskinlig och inga av de cirka 490 bildrutorna per läge tappades. Skarvarna blev utan paus, men bara när nästa klipp ställdes fram sent. Sidan är klar för en iPhone och en enkel Android.

## Starta och öppna

Kör `node <arbetsmappen>/telefonprov/verktyg/start.mjs --telefon` och öppna adressen vid *Telefonen* (port 4391) på en telefon i samma nät.

- Tryck **Kör alla fem** (cirka två minuter): tre filmprov och två 3D-prov. Tryck sedan **Kopiera resultatet**.
- Frågar Windows om Node får ta emot trafik: svara ja. Stäng med Ctrl+C.
- Alla i samma nät når sidan medan den är igång. Filmen visar filmdealer 1, en verklig person. Enligt casinos README finns ett ja till att samma film ligger öppet på startsidan. Utan `--telefon` når bara datorn sidan. Jag körde den aldrig mot nätet.

## Talen från min körning

Mätt i Edge utan fönster, skärm 390 × 844, RTX 3060, 20 sekunder och 10 skarvar per rad. Skärmen gick i 120 bilder per sekund. Andra program tog 78–100 % av processorn under hela mätningen.

| Läge | Filens storlek i punkter | Första bilden | Tappade rutor | Längsta paus i skarven | Hörnets skillnad mot bakgrunden | play() nekades |
|---|---|---:|---:|---:|---:|---:|
| Hel bild | 1920 × 2160 | 1,1 s | 0 av 491 | 43 ms | 0 av 255 | 0 |
| Utsnitt | 1152 × 1920 | 1,0 s | 0 av 491 | 42 ms | 0 av 255 | 0 |
| Stående | 1152 × 1920 | 0,9 s | 0 av 490 | 42 ms | 0 av 255 | 0 |

En skarv utan paus är 42 ms, alltså en vanlig bildruta i 24 per sekund.

**Med strypt processor (mätt, men osäkert).** Datorn var redan fullt belagd, så talen är sannolikt sämre än de borde vara och säger inte om en telefon klarar det.

| Strypt | Första bilden | Tappade rutor | Längsta paus i skarven |
|---|---:|---:|---:|
| 4 gånger, tre lägen | 3,0–5,2 s | 1,6–6,7 % | 63–106 ms |
| 6 gånger, tre lägen | 3,5–4,6 s | 7,9–15,1 % | 68–84 ms |
| 4 gånger och 10 Mbit/s, hel bild och utsnitt | 4,0–4,1 s | 0,4–0,6 % | 64–80 ms |

## Det provet lärde oss om spelaren

| Fynd | Tal (mätt) | Betyder för `visning/scen3d` |
|---|---|---|
| Ett klipp som ställs fram för tidigt startar långsamt | 750 ms före skarven: 42 ms paus. En sekund före eller tidigare: oftast cirka 260 ms | Hämta tidigt men ställ fram sent. Regel 14 bör få talet 0,75 s. iPhone är oprövad. |
| Kortets bild och grafikprogram byggdes när första kortet syntes | Filmen stod still 279 och 997 ms vid strypt processor | Rita allt en gång innan filmen startar. Det görs nu i provet. |
| Klippen är lättare än skattat | 0,43 MB per klipp med mask, 1152 × 1920 | 87 klipp blir cirka 37 MB (räknat), mot 60–100 MB i scenytan.md. Källan var redan komprimerad och klippen korta (2 s), så talet kan vara lågt. |

## Vad en riktig telefon ska visa

Gränserna är mitt förslag och står på sidan i grönt eller rött. Kör varje telefon två gånger.

| Mått | Gräns | Om det faller |
|---|---|---|
| Genomskinlig | ja, och ingen svart eller grå ruta runt dealern för ögat | Formatet godkänns inte |
| Tappade bildrutor | högst 2 % | Prova en mindre fil |
| Längsta paus i skarven | högst 200 ms | Ändra hur tidigt nästa klipp ställs fram, `&framstallt=<rutor>` i adressen |
| Första bilden | högst 3 s på wifi | Visa bordet först och filmen när den är klar |
| Fick starta själv | ja | Spelet behöver ett tryck före filmen, till exempel *Sätt dig* |

- **Godkänt format:** *Utsnitt* och *Stående* klarar alla gränser på både iPhone och enkel Android. *Hel bild* får falla, eftersom den ligger över gränsen på 8 704 makroblock.
- **iPhone:** kör en extra gång med strömsparläge. Nekas filmen ska knappen *Tryck för att starta filmen* komma, och resten ska fungera efter trycket.
- **Titta också själv:** kortet ska ligga under handen och följa den, och handen ska stå stilla mot bordet.

## Vad som byggdes

Allt ligger i mappen `telefonprov/` i arbetsmappen utanför repot. 3D-provets filer är orörda och casino är oförändrat.

| Del | Innehåll |
|---|---|
| `sida-film/` | Startsidan, filmprovet och en ram som visar 3D-provet och läser av resultatet |
| `film/` | 7 klipp i två storlekar (2,4 och 3,0 MB), bakgrund och kortens väg ruta för ruta |
| `verktyg/start.mjs` | Visar alla sidor på port 4391. Den gamla `server.mjs` på 4390 fungerar som förut |
| `verktyg/filmklipp.mjs` | Gör klippen ur casinos färdiga fil med mask (`scenen/media/entre/levande/giv.mp4`) |
| `verktyg/filmmat.mjs`, `filmkoll.mjs` | Mätningen och fem funktionsprov. Mätdata i `ut/film-matning.json` |

- **Funktionsproven gick igenom, 5 av 5:** trasig mask upptäcks, nekad `play()` ger en knapp som startar filmen, saknat klipp ger fel, kopiering fungerar utan https, och svepet kör alla fem prov.
- **Hel bild är omräknad.** Källan är redan beskuren, så dealern lades tillbaka på sin plats i en tom bild på 1920 × 1080. Hon har därför färre punkter där (988 på bredden) än i utsnittet (1152).

## Inte provat

- Riktig telefon: Safari, värme, batteri, strömsparläge och telefonens egen videokrets.
- Ljud, sju platser, marker och fler än tre kort.
- Skuggor från bordet. Handens skugga ligger i filmen.
