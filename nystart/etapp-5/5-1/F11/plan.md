# F11: fillagrets riktiga leverantör

**Slutsats:** två commits och två delar. Först beroendet `@vercel/blob` 3.0.1, sedan en översättning till `BlobKlient` på 94 rader med 16 provfall, 686 ändrade rader utan låsfilen, planen och kvittona (räknat). Det privata och det publika lagret får var sin funktion, och ingen av dem kan be om det andra lagrets åtkomst. Inget kopplas in i någon tjänst, och inget i molnet rörs.

## 1. Innehåll

| Fil | Gör | Commit | Del |
|---|---|---|---|
| `grund/filer/package.json` | Raden `"@vercel/blob": "3.0.1"` | 1 | oversattningen |
| `package-lock.json` | 24 paket till (räknat), inget med installationsskript | 1 | oversattningen |
| `grund/filer/package.json` | Dörren `"./blob": "./blob.ts"` | 2 | oversattningen |
| `grund/filer/blob.ts` (ny) | Översättningen, och de två sätten att skapa den | 2 | oversattningen |
| `grund/filer/prov/blob.test.ts` (ny) | Prov mot påhittade funktioner | 2 | oversattningen |
| `granser.json` | Två rader sist i `aldrig_i_webblasaren` | 2 | oversattningen |
| `grund/filer/prov/hjalp-blob.ts` (ny) | En påhittad leverantör som svarar i stället för nätet | 2 | paketet |
| `grund/filer/prov/blob-paketet.test.ts` (ny) | Prov av det riktiga paketet, utan nät | 2 | paketet |
| `grund/filer/LAS-MIG.md` | Dörren, reglerna och det paketet självt läser ur miljön | 2 | paketet |

**Versionen är 3.0.1:** senaste stabila (`latest`, 21 december), låst utan `^`. Planernas 2.8.0 är inte ens sist i sin egen serie. Version 3 använder Nodes egen `fetch` i stället för ett eget `undici`, och kräver Node 22. Repot kör 24. Paketets typer och kod är lästa, och anropen är prövade utan nät.

**Avgöranden**

1. **Åtkomsten sitter i funktionen, inte i anropet.** `skapaPrivatKlient` skickar alltid `access: 'private'` och `skapaPublikKlient` alltid `'public'`. Ber anroparen om det andra blir det `nekad` utan anrop. Det finns inget förval. Paketets `head` och `del` har ingen `access` att ange: där avgör bara nyckeln, se Till ledaren, punkt 6.
2. **Nyckeln prövas före varje anrop.** Saknas den letar paketet själv efter en annan: i miljön, och på en egen dator i Vercels inloggning. En tom nyckel eller en av fel form ger därför `lagring` utan anrop.
3. **Bara vår egen sökväg släpps fram**, annars `felformad`. Paketet godtar också en hel adress, och skickar då nyckeln till den värden. Det publika lagret nekar `personer` i alla fyra anropen. `put` nekar en typ som inte hör till filslutet, som den lokala klienten.
4. **Svaret bär bara `BlobKlient`s fält.** Paketets `downloadUrl` följer aldrig med.
5. **En publik adress i svaret på ett privat `put` fälls av lagret, inte av översättningen.** Kastade översättningen hade lagret trott att inget sparades och låtit filen ligga. I dag prövar lagret adressen och tar bort filen. Ett prov går hela den vägen.
6. **Paketets fel går orörda till lagren**, som redan gör dem till `FilFel` utan text och adress. Gjorde översättningen det hade ett avbrott blivit `lagring` i stället för `avbruten`, och diagnosen tappat felets sort. Det enda som läggs till är klassens namn: paketet kallar alla sina fel `Error`.
7. **`head` ger `null` bara för `BlobNotFoundError`.** Ett lager som inte finns är ett annat fel och kastar. Annars hade städningen trott att filen var borta. `del` godtar att filen saknas.
8. **Avvikelse från etapp 4:** `cacheControlMaxAge: 60` gäller bara det privata lagret. Det publika skickar `livslangdSek` när den finns, annars gäller leverantörens förval. Så säger `typer.ts` och `publikt.ts`, som är nyare än planraden.
9. **Egen dörr.** Genom `index.ts` hade varje tjänst som läser `grund/filer` laddat paketet.

**Lämnas**

| Vad | Till |
|---|---|
| Inkopplingen i studion och dealerworkern, lagringsplatserna och nycklarna | Egen leverans, efter ägarens ja |
| `Utfardare` mot leverantören: webbläsarens egen uppladdning | Före studions uppladdning i molnet |
| Uppladdning i delar för stora filer | Inkopplingen mäter först med en fil på omkring 80 MB |

## 2. Det ägaren kan se

Inget nytt på skärmen. Från repots rot, efter `npm ci`:

```
node --test grund/filer/prov/blob.test.ts grund/filer/prov/blob-paketet.test.ts
```

## 3. Dörrar

```ts
// @scout/grund-filer/blob (ny)
import type { del, get, head, put } from '@vercel/blob';
export type Blobpaket = { put: typeof put; head: typeof head; get: typeof get; del: typeof del };
/** Utan argument används det riktiga paketet. Proven skickar in egna funktioner. */
export function skapaPrivatKlient(paket?: Blobpaket): BlobKlient;
export function skapaPublikKlient(paket?: Blobpaket): BlobKlient;
```

`BlobKlient`, `Lagerval` och lagren ändras inte. En tjänst skriver `skapaPrivatLager({ klient: async () => skapaPrivatKlient(), nyckel: () => nyckeln })`.

Fast i varje anrop: `put` har `addRandomSuffix: false` och `allowOverwrite: false`, `get` har `useCache: false`, och alla fyra får `token` och samma `abortSignal`. En `get` med annan status än 200 kastar.

## 4. Prov

Ett fall flyttas ur det gamla repot: rad 41 i `cloud-media-store.test.mjs`, leverantörens egna omförsök. Femton är nya. **S** ska ses falla en gång när skyddet tas bort.

| Fil | Fall |
|---|---|
| `blob.test.ts` | **S** Exakt vad varje anrop får, i båda lagren, med samma `abortSignal` och rätt livslängd |
| | **S** Fel lager i `put` och `get`: `nekad`, noll anrop |
| | **S** `personer` i det publika lagret: `nekad` i alla fyra, noll anrop |
| | En hel adress, en främmande sökväg och fel typ: noll anrop |
| | **S** Tom, blank eller felformad nyckel: `lagring`, noll anrop |
| | `null` bara när filen saknas. Saknat lager, nekad nyckel och status 304 kastar |
| | Svaret bär bara fälten i `BlobKlient` |
| | En del av ett större minne skickas som just den delen |
| `blob-paketet.test.ts` | **S** Rad 41: leverantören svarar 500 och sedan 200. Båda försöken bär hela filen och samma inställningar. En läsning görs aldrig om |
| | **S** Svaret tappas, eller avbrottet kommer, när filen redan är sparad: `lagring` eller `avbruten`, filen ligger kvar, skrivs aldrig över och går att ta bort |
| | En ström skickas aldrig om: ett försök, `lagring` och ingen halv fil |
| | **S** Privat lager hela vägen: spara, pröva, läsa, ta bort. Varje anrop bär nyckeln och ber om privat, inget går till en publik värd, och en främmande nyckel i miljön används aldrig |
| | Publikt lager hela vägen: adressen är den som `publikAdress` ger |
| | **S** Privat `put` som får en publik adress till svar: `lagring`, och filen är borttagen |
| | Paketets fel blir `FilFel`. Varken fel eller diagnos bär nyckel, adress eller paketets text |
| | Avbrott ger `avbruten`. En tidsgräns avbryter anropet |

`blob-paketet.test.ts` byter ut `globalThis.fetch`. En adress som den påhittade leverantören inte känner fäller provet, så inget når nätet.

## 5. Beroenden och gränser

- **Yttre:** `@vercel/blob` 3.0.1, i `grund/filer`, den enda mappen som importerar det.
- **`granser.json`:** `"grund/filer/blob.ts"` och `"@vercel/blob"` sist i `aldrig_i_webblasaren`.
- **Commit 1 bör gå grön ensam.** `verktyg/granser.ts` prövar att en import har sitt beroende, aldrig tvärtom (läst). Låsfilen gör att CI kör alla jobb.

## 6. Delarna

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `oversattningen` | Beroendet först av allt, sedan dörren, `blob.ts`, dess prov och `granser.json` | 260 |
| `paketet` | Den påhittade leverantören, proven av det riktiga paketet och `LAS-MIG.md`. Skriver mot signaturerna i avsnitt 3 | 310 |

**Två commits av samma `package.json`:** slutkontrollen tar tillfälligt bort raden `./blob`, committar `grund/filer/package.json` och `package-lock.json`, lägger tillbaka raden och committar resten.

## Till ledaren

1. **Dealerworkern, `tjanster/dealerworker`.** I `program.ts`: rad 60 och 61 (klienten och nyckeln `'lokal'`) blir två val, ett per lager. `adressenNekar` från rad 66 ska fråga den publika adressen på nätet. `farStada` på rad 52 och 127 ska släppa fram molnet när båda lagren är molnets. I `miljo.ts`: `lasMiljo` läser nycklarna, och `DEALERWORKER_FILMAPP` krävs bara lokalt.
2. **Studion, `ytor/studio/lager.ts`.** Rad 39 (klienten) och `lasInstallning` på rad 53. `tillstand` behöver `Utfardare`, så utan den kan studion läsa men inte ladda upp i molnet. Namnen prövas i `prov/miljo.test.ts` rad 83.
3. **Startinnehållet, `tjanster/dealerworker/jobb/startinnehall/lagret.ts`.** `NYCKEL = 'ingen'` på rad 8 nekas av översättningen. Ska kommandot ladda upp till molnet måste nyckeln skickas in.
4. **Webben** har ingen filklient och behöver ingen nyckel, bara det publika lagrets värd.
5. **Miljövariabler (förslag på namn):** `FILLAGER_PRIVAT_NYCKEL` och `FILLAGER_PUBLIK_NYCKEL` i studion och dealerworkern, och `FILVARD`, som studion redan har. Sätt aldrig `BLOB_READ_WRITE_TOKEN`, som paketet tar till på egen hand, eller `VERCEL_BLOB_API_URL`, som skickar nyckeln till en annan värd (också med `NEXT_PUBLIC_` före).
6. **Förväxlade nycklar syns inte vid en radering:** fel lager svarar att filen är borta, och raden säger det för alltid. Dealerworkern använder i dag det privata lagret bara till att ta bort, så inget annat avslöjar det. Inkopplingens uppdrag ska därför ha ett prov och inte en kontroll för hand: tjänsten sparar, läser och tar bort en påhittad fil i varje lager vid varje start. Går det inte är städningen, `radera-person` och `PERSONFILER_OPPNA` avstängda.
7. **Jobben i etapp 6 som sparar en privat fil** skriver en rad med sökvägen före `spara`, som uppladdningen gör med sitt tillstånd. Ett fel ur `spara` säger inte om filen sparades: tappas svaret, eller kommer avbrottet eller tidsgränsen för sent, ligger filen kvar. Utan raden hittar varken städningen eller raderingen av en person den. Samma fil går inte heller att spara igen på samma id. I dag sparar inget jobb en privat fil.
8. **Valt bort: att `put` frågar `head` efter ett fel och svarar med filen som finns.** Svaret skiljer inte en fil som anropet nyss sparade från en som låg där förut. Lagret hade då tagit en gammal fil för sin egen, och tagit bort den om läsningen efteråt föll.
