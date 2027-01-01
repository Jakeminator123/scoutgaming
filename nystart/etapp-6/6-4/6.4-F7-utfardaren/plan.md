# 6.4-F7-utfardaren: nyckeln som webbläsaren laddar upp med

**Slutsats:** en del, skattat 350 rader med prov. `grund/filer/blob.ts` får två funktioner: en utfärdare som ger en nyckel för en enda fil i det privata lagret, och en som säger hur webbläsaren skickar filen med den. Paketet räknar ut nyckeln själv, utan nät. Ingen tjänst kopplas in, inget i molnet rörs, och `granser.json` behöver ingen ny rad. Leveransen står inte i förplanen: ledaren har beställt den.

## 1. Innehåll

| Fil | Gör |
|---|---|
| `grund/filer/blob.ts` | `skapaUtfardare` och `beskrivUppladdning`. Läser också `@vercel/blob/client` |
| `grund/filer/format.ts`, `index.ts` | `UPPLADDNINGSADRESS`, en rad var. `proxy.ts` i studion behöver adressen i sin säkerhetsregel och ska inte ladda paketet |
| `grund/filer/prov/utfardare.test.ts` (ny) | Proven i avsnitt 4 |
| `grund/filer/LAS-MIG.md` | Dörren, steg 2 i *Ladda upp*, och vad nyckeln ger och inte ger i *Lagret i molnet* |

**Avgöranden**

1. **Klientnyckeln, inte paketets signerade adress** (`issueSignedToken`). Klientnyckeln räknas ut här och går att pröva helt utan nät. Den signerade adressen kräver ett anrop till leverantören per fil. Den säger däremot uttryckligen att bara `put` är tillåtet, så den är reserven om provet mot ett riktigt lager visar att klientnyckeln kan mer än att skriva.
2. **Allt prövas före paketet.** Paketet godtar en tid som har gått, och letar i miljön när nyckeln är tom (båda lästa, den första körd). `kravPost` i `leverantor.ts` prövar sökväg, typ och byte. Typen måste stå i `FILTYPER`, så `video/*` kommer aldrig in i en nyckel.
3. **Svaret prövas också.** Bara en klientnyckel för samma lager lämnas ut. `beskrivUppladdning` nekar allt annat, så lagrets egen nyckel kan aldrig hamna i ett huvud till webbläsaren.
4. **Livslängden 60 sekunder skickas med**, som i `put`. Annars gäller leverantörens förval, en månad, och en raderad persons fil kunde ligga kvar i dess mellanlager.
5. **Huvudena är de som paketets egen `put` skickar**, varken fler eller färre, så att vi inte gissar vilka som går att vara utan. Ett prov jämför med paketet. Byts versionen och något ändras faller provet.
6. **Ingen egen övre gräns för tiden.** Den kommer ur raden i databasen, och raderingen väntar på samma rad.
7. **Ingen utfärdare för det publika lagret.** Webbläsaren laddar aldrig upp dit.

**Lämnas:** inkopplingen i `ytor/studio` (nästa leverans), uppladdning i delar och alla prov mot ett riktigt lager.

## 2. Det ägaren kan se

Inget nytt på skärmen. Från repots rot, efter `npm ci`:

```
node --test grund/filer/prov/utfardare.test.ts
```

## 3. Dörrar

```ts
// @scout/grund-filer/blob
import type { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';

/**
 * Ger webbläsaren en nyckel för en enda fil i det privata lagret. nyckel är lagrets egen, ur tjänstens miljö.
 * Utan andra argumentet används det riktiga paketet.
 */
export function skapaUtfardare(nyckel: () => string | null, gorNyckel?: typeof generateClientTokenFromReadWriteToken): Utfardare;

export type Uppladdning = { adress: string; metod: 'PUT'; huvuden: Readonly<Record<string, string>> };
/** Så skickar webbläsaren filen: kroppen är filen och inget annat. nyckel är den som utfärdaren gav, fältet token i Tillstand. */
export function beskrivUppladdning(fil: { path: string; contentType: string; nyckel: string }): Uppladdning;

// @scout/grund-filer/format, och därmed @scout/grund-filer
/** Dit webbläsaren skickar filen. Det är inte lagrets egen värd. */
export const UPPLADDNINGSADRESS = 'https://vercel.com/api/blob/';
```

`Utfardare`, `Tillstand` och `hamtaNyckel` ändras inte. En tjänst skriver:

```ts
const { id, token, gallerTill } = await hamtaNyckel(skapaUtfardare(() => privatNyckel), rad);
const { adress, huvuden } = beskrivUppladdning({ path: rad.path, contentType: rad.contentType, nyckel: token });
```

**Paketet får exakt:** `token`, `pathname`, `allowedContentTypes: [contentType]`, `maximumSizeInBytes: bytes`, `validUntil` (ms), `addRandomSuffix: false`, `allowOverwrite: false`, `cacheControlMaxAge: 60`.

**Felen före paketet:** sökväg `felformad`, typ `fel_typ`, byte `for_stor` eller `ogiltigt`, tid `inaktuell`, nyckel `lagring`. `hamtaNyckel` gör dem alla till `lagring`.

## 4. Prov

Inget flyttas ur de gamla repona. Sju fall är nya, alla utan nät och databas. **S** ska ses falla en gång när skyddet tas bort.

| Fall |
|---|
| **S** Paketet får exakt villkoren i avsnitt 3 och inget mer, också för en persons fil |
| **S** Noll anrop vid: hel adress, främmande sökväg, `video/*` eller fel typ, 0, bråk eller för många byte, en tid som är nu, har gått eller är ogiltig, och en nyckel som saknas, är blank, är en klientnyckel eller har fel form |
| **S** Riktiga paketet: nyckelns innehåll är exakt villkoren, signaturen är gjord med lagrets nyckel, och varken den nyckeln eller en främmande nyckel i miljön syns eller används |
| **S** Svarar paketet med lagrets egen nyckel, ett annat lagers id eller tomt blir det `lagring` |
| **S** `beskrivUppladdning` ger samma adress, metod och huvuden som paketets egen `put` med samma nyckel |
| **S** `beskrivUppladdning` nekar lagrets egen nyckel, en främmande sökväg och fel typ. `VERCEL_BLOB_API_URL` i miljön flyttar aldrig adressen |
| Genom `hamtaNyckel`: ett riktigt tillstånd, och ett fel som varken bär nyckel, sökväg eller paketets text |

Fel storlek och fel innehåll i den uppladdade filen prövas redan i `tillstand.test.ts`.

## 5. Beroenden och gränser

Inget nytt beroende och ingen ny version. `./client` är en del av samma paket (3.0.1), och raden `@vercel/blob` i `aldrig_i_webblasaren` täcker också den (läst i `verktyg/granser.ts`).

## 6. Delarna

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `utfardaren` | Allt i avsnitt 1 | 350 |

## Till ledaren

1. **Villkor som nyckeln inte kan bära** (typen `BlobClientTokenConstraintOptions`):
   - **Exakt antal byte:** bara *högst*. `provaUppladdning` läser hela filen och jämför storlek och avtryck innan den registreras.
   - **Det privata lagret:** nyckeln säger vilket lager, inte vilken åtkomst. Den står i ett huvud som webbläsaren skickar. En fil som hamnar publikt registreras aldrig, för servern läser bara från den privata värden. Är nycklarna förväxlade ligger filen ändå i fel lager. Startprovet i `LAS-MIG.md` (spara, läs, ta bort) ska därför gå igenom innan studion ger ut en enda nyckel.
   - **Bara skriva:** står inte i nyckeln. Paketet har ett fel för anrop som nekas med en klientnyckel, men säger inte vilka de är.
2. **Nästa leverans behöver en rad i `visning/utseende/csp.ts`,** som ligger utanför ledets filer. Webbläsaren skickar till `UPPLADDNINGSADRESS`, och `connect-src` släpper i dag bara fram den egna adressen och det publika lagret. Utan raden stoppas varje uppladdning. Förslag: `uppladdning?: string` i `Cspval`, bara på sidor som laddar upp. `delar/uppladdning.ts` och `Tillstandssvar` duger som de är.
3. **Läst i `node_modules/@vercel/blob/dist`:**
   - `client.js` 16–37 (`put`), 225–230 (innehållet) och 460–497 (nyckeln)
   - `chunk-LNAVPVPL.js` 140 och 301–311 (adressen), 746–754 (versionen), 821–825 (nekade anrop), 859–910 och 1058–1108 (huvudena), 1663–1741 (metoden och sökvägen)
   - `create-folder-j6uICKB-.d.ts` 235–283 (villkoren) och 342–386 (den signerade adressen)

## Kvar: bara ett riktigt lager kan visa

- Att leverantören nekar en annan sökväg, en annan typ, en för stor fil, en fil som finns och en nyckel vars tid är ute.
- Att nyckeln inte kan läsa, lista eller ta bort, och inte lägga en fil publikt.
- Att webbläsaren får skicka från vår adress, och att en fil på 250 MB går i ett enda anrop.
