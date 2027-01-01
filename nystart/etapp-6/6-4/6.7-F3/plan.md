# 6.7-F3: Blender och två låsta Pythonmiljöer i containern

**Slutsats:** Blender 5.3.0 och två Pythonmiljöer går in i dealerworkerns avbild, låsta med version och avtryck. Omkring 450 rader med prov (skattat; förplanen sade 200) i två delar som byggs samtidigt. Ingen databasfil, inget npm-paket, inget i molnet, ingen kedjekod. Datorn som bygger saknar ett containerprogram, så **PR:ens första körning av jobbet `dealerworker` är provet av avbilden**.

## 1. Innehåll

Allt ligger i `tjanster/dealerworker/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `Dockerfile` | Debianpaketen i den `RUN` som finns. Nya lager för Blender och Python, före `WORKDIR /app` | 30 | A |
| `python/matning.txt`, `python/rigg.txt` (nya) | Låsfilerna: 19 och 4 paket, ett avtryck var | 35 | A |
| `prov/avbild.test.ts` | Reglerna för de nya raderna, utan docker | 110 | A |
| `python/prov/lasfiler.test.ts` (ny) | Proven av låsfilerna. `verktyg/prov.ts` nekar en mapp `prov/` utan provfil, så de två fallen flyttades hit vid hopsättningen | 45 | A |
| `LAS-MIG.md` | Eget avsnitt *Blender och Python*, två rader i filtabellen, och meningen att Blender och Python saknas stryks | 50 | A |
| `prov/avbild.ts` | Fyra nya funktioner och steg, se avsnitt 4 | 130 | B |
| `python/prov/blenderprov.py`, `python/prov/miljoprov.py` (nya) | Det som körs i avbilden. Monteras in, följer aldrig med | 90 | B |

**Det som låses**

| Vad | Version | Källa | Lås | Licens |
|---|---|---|---|---|
| Blender, Linux x64 | 5.3.0 | `https://download.blender.org/release/Blender5.3/blender-5.3.0-linux-x64.tar.xz` (407 MB) | sha256 `dacb8264197a3f7fda6001285a5a506fc97ee943881261c2c3bd63c882f22e05`, samma i källans lista och i den hämtade filen | GPL 3 eller senare. Gäller programmet, som körs för sig. Texterna följer med i `/opt/blender/license` |
| Python | 3.13.5 (`python3.13-venv=3.13.5-2+deb13u5`) | Debians arkiv, samma datum som FFmpeg | Version och datum | PSF |
| Mätningen | mediapipe 1.2.2, numpy 2.5.4, opencv-contrib-python 5.0.0.93, pillow 13.0.0, och 15 paket som de drar in | PyPI | sha256 per paket | Apache 2.0, BSD, MIT-CMU. Av de indragna har certifi MPL 2.0 |
| Riggen | numpy 2.4.4, scipy 1.17.1, opencv-python 4.13.0.92, pillow 12.1.1 | PyPI | sha256 per paket | BSD, Apache 2.0, MIT-CMU |

**Avgöranden**

1. **Blender 5.3.0, inte 5.3.1.** Kedjan kräver 5.3, och 5.3.0 är den som är installerad där den har körts. Debians paket är 4.3.2 och duger inte.
2. **Två miljöer,** för mätningen och bygget kräver olika numpy, pillow och OpenCV, och de två OpenCV-paketen lägger båda modulen `cv2`. Blenders egen Python (numpy 2.3.4) är en tredje och rörs inte.
3. **De 15 indragna är låsta i samma versioner som i kedjans egen miljö,** där de inte står i listan. En upplösning för Linux gav samma 19.
4. **Debians Python 3.13.5.** Kedjan har körts med 3.13.11. Hjulen är desamma (cp313).
5. **Ett avtryck per paket,** för hjulet till Linux x64. `pip install --require-hashes --only-binary=:all: --no-cache-dir`: saknas ett paket i listan eller skiljer ett avtryck stannar bygget, och inget byggs ur källkod.
6. **Blender hämtas med `curl` i samma `RUN`** som prövar avtrycket (`sha256sum --check --strict`), packar upp och tar bort arkivet. Det är flera källor, den officiella först och sedan tre speglar ur Blenders egen lista, för den officiella nekar byggmaskiner i molnet (403 i PR:ens första körning). Avtrycket är låset, inte källan. Byts versionen byts avtrycket och sökvägen i alla källor tillsammans.
7. **Systembiblioteken är lästa ur filernas egna listor,** inte gissade. Nya utöver FFmpegs: `libsm6` (Blender), `libegl1` och `libgles2` (mediapipe). De som FFmpeg redan drar in skrivs också ut: `libx11-6 libxext6 libxfixes3 libxi6 libxrender1 libxkbcommon0 libgl1 libglib2.0-0t64`. För hämtningen: `ca-certificates curl xz-utils`.
8. **Lagrens ordning:** Debian, Blender, låsfilerna, Python, sedan dagens rader. Inget nytt `ENV` och inget `ARG`. Allt i `/opt` ägs av root.
9. **Ingen cache i CI och ingen ändring i `ci.yml`.** Jobbet tog 64 till 85 s i tre körningar den 1 januari, och taket är tio minuter. Med det nya blir det 3 till 4 minuter (skattat). En cache skulle flytta omkring 2 GB per körning och kräva en ny action.

**Lämnas:** kedjans kod, Pythonstegets start och Pythonjobbet i CI (6.7-F4 till F6), mätmodellerna (se sist), dealerworkern i molnet (efter 6.7-1, ägarens ja).

## 2. Det ägaren kan se

Inget nytt på någon sida. I loggen för jobbet `dealerworker` på GitHub står raderna `Blender:`, `Python:`, `Blenderminne:` och `Avbildens storlek:`. Avbilden går inte att öppna på den egna datorn utan docker.

## 3. Dörrar

Inget i `exports`. Platserna i avbilden är kontraktet mot 6.7-F4: `/opt/blender/blender`, `/opt/python/matning/bin/python` och `/opt/python/rigg/bin/python`. Mellan delarna, i `prov/avbild.ts`. **Del B skriver dem först av allt:**

```ts
export const BLENDER = '/opt/blender/blender';
export const PYTHONMILJOER = ['matning', 'rigg'] as const;
export type Last = { namn: string; version: string; sha256: string };
/** En rad per paket: namn==version --hash=sha256:<64 tecken>. Kommentarer och tomma rader hoppas över. En annan form kastar. */
export function lasLasfil(text: string): Last[];
/** I byte, uppackad. */
export const STORSTA_AVBILD = 4_000_000_000;
```

## 4. Prov

Inga flyttas (0 fall): kedjans prov hör till dess kod. Nya:

| Var | Vad | Fall |
|---|---|---:|
| `prov/avbild.test.ts` och `python/prov/lasfiler.test.ts` | Dagens prov jämför hela filen rad för rad och får de nya raderna. Nya fall: (1) Blender utan avtryck, utan prövning, över http, från en annan värd eller med olika version i källorna fälls; (2) pip utan `--require-hashes` eller `--only-binary` fälls; (3) låsfilerna har kedjans åtta versioner, ett avtryck per paket, inget namn två gånger, ett enda `cv2`-paket och ingen annan källa; (4) `lasLasfil` nekar en rad utan version eller avtryck | 4 |
| `provaBlender` | Utan nät, som `node`, med kedjans flaggor: versionen är den i Dockerfile, `bpy`, `mathutils.bvhtree` och `numpy` går att läsa, en egen figur skrivs som GLB och läses tillbaka, och en liten bild ritas med Cycles på processorn med brusreducering | – |
| `provaPython` | Per miljö, utan nät: de installerade paketen är precis låsfilens (utom pip), och de viktigaste räknar något. `mediapipe.Image` skapas, för först då läses programbiblioteket som behöver `libEGL` | – |
| `matBlender` | Blender läser minnesprovets tunga docka med 4 GB och två kärnor. Högsta minnet och tiden skrivs ut | – |
| `provaStorleken` | Under `STORSTA_AVBILD`, och `node` kan inte skriva i `/opt` | – |

FFmpeg, Node, tjänsten och dagens minnesprov är orörda. **Fälla:** Blender skriver `Blender quit` sist på stdout, så `lasSvar` duger inte. Skriptet skriver `SVAR ` och JSON, och raden letas upp. Båda skripten prövas på den egna datorn före första körningen i CI: Blender med samma version, Python i en tillfällig miljö utanför repot.

## 5. Beroenden och gränser

Leveransen är beroendets egen PR (avgörande 16 i [dorrar-6.md](../../dorrar-6.md)). `granser.json`, `package.json`, låsfilen, `ci.yml` och `verktyg/` ändras inte. `form.ts` tillåter Python bara i `tjanster/dealerworker/python/`. En ändring i `python/` startar redan jobbet `dealerworker` (prövat med `ciplan.ts`).

## 6. Delar

| Del | Skriver |
|---|---|
| **A: containerfilen** | `Dockerfile`, `python/matning.txt`, `python/rigg.txt`, `prov/avbild.test.ts`, `LAS-MIG.md` |
| **B: containerprovet** | `prov/avbild.ts`, `python/prov/blenderprov.py`, `python/prov/miljoprov.py` |

## 7. Till ledaren

1. **Läs i PR:ens första körning:** tiden för bygget, storleken och Blenderminnet. De skrivs sedan in i `LAS-MIG.md`. Skattat: 3 GB uppackad. Bygget får ta 360 s i skriptet, och `ci.test.ts` tillåter högst tio minuter per jobb. Räcker det inte måste jobbet delas.
2. **Molnet, inget görs här:** värden tar avbilder för `linux/amd64` upp till 10 GB komprimerat (värdens dokumentation, läst 1 januari). På den egna datorn tog Blender 972 MB när det läste den tunga dockan (mätt, Windows). Hela bygget av en dealer är inte mätt, så 2 GB är inte visat räcka.
3. **Mätmodellerna saknar plats.** Kedjan läser tre modellfiler (3,8, 7,8 och 30,7 MB) som i förlagan ligger i Git. Här är gränsen 1 MB. De behöver hämtas i containerbygget med avtryck, innan ett steg som läser dem kan köras. Det första är `rigg/track_render.py`, som hör till kropp och skelett (6.7-F4). Avtrycken står i förlagans `motor/bygge/lokalt.py`.
4. **Nya yttre källor i varje körning:** `download.blender.org` med tre speglar, och PyPI. Är PyPI eller alla fyra källorna till Blender nere blir jobbet rött fast koden är rätt. `curl` och `pip` försöker igen.
5. **Läst i förlagan games, commit `82ad49f3`:** `requirements.txt`, `motor/bygge/requirements.txt`, `motor/bygge/lokalt.py`, `README.md`, `dokumentation/personer/PERSONBYGGE.md`, `motor/forlagor/original.py` och `originalbilder.py`. Utanför Git, bara avläst: versionerna i dess mätmiljö, bas-Python och det installerade Blender. Resten ur paketens uppgifter på PyPI, Debians paketlista för 2026-12-25 och Blenders arkiv.
6. **Till 6.7-F4:** kör alltid Blender med `--background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1`, och Python med `-I -B`.
7. **Inget i miljön `matning` får nå nätet, och det är inte löst här.** mediapipe 1.2.2 skickar mätvärden om prestanda och användning till Google när en mätning körs. Det står i paketets egna uppgifter, och programbiblioteket har adressen `play.googleapis.com/log`. Bilderna stannar på datorn, enligt samma text. Ingen avstängning är hittad i paketet, och `-I -B` stänger inte nätet. Proven går utan nät och startar aldrig en mätning, så de visar det inte. 6.7-F4 måste bestämma hur nätet stängs, för steget `rigg/track_render.py` kör redan mediapipe, och mun och mätning (F5 och F6) gör det också. Det ska vara prövat innan en bild på en person mäts.
8. **mediapipe 1.2.2 är oprövad hos värden.** Förlagan casino har 0.10.35 i sin container, för att 1.2.2 avbröt i värdens byggmiljö (`studion/docker/Dockerfile`, och [ts-kedja-ci.md](../../../malbild/ts-kedja-ci.md)). Går den i CI är det bara visat för GitHubs Linux.
