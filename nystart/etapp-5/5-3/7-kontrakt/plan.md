# 5.3, kontraktet före PR 7: listan över skor, och bolagets väg dit

**Slutsats:** det mesta av D12 ligger redan på `main`. `Skobevissvar`, `tolkaSkobevissvar` och spelserverns lista finns. Det som saknas är ingressens väg utan `?sko=`, och hela bolagets väg: en egen adress, ytan `operator` i kanalens krav och en läsrätt i databasen. Två delar, omkring 350 rader med prov (skattat).

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `grund/ingress/vagar.ts` | Tre nya rader: `skobevis` utan fråga, och `bolagsbevis` med och utan `?sko=<uuid>`. Inget mönster breddas | dorrarna |
| `grund/ingress/LAS-MIG.md` | Vägarna, och vad en äldre spelserver svarar | dorrarna |
| `grund/konton/typer.ts`, `kanal.ts` | `{ yta: 'operator' }` i `Kanalkrav`, grenen i `skyddad`, och typen `BolagsAktor` ut genom `./kanal`. Inget annat | dorrarna |
| `grund/databas/roller/matris.ts`, `03-rattigheter.sql` | Spelservern får läsa fem kolumner i `identity.operator_memberships` | dorrarna |
| `ytor/webb/proxy.ts` | `bolagsbevis` skickas vidare som `skobevis`. Ingen sida ändras | dorrarna |
| `tjanster/spelserver/kanal/bolagsbord.ts` | Ny: står bordet hos ett bolag där aktören är aktiv medlem? | rutten |
| `tjanster/spelserver/kanal/tjanst.ts`, `typer.ts` | `bolagsbevis`: gränsen först, sedan samma läsning som chefens | rutten |
| `tjanster/spelserver/skobevis.ts`, `rutter.ts`, `LAS-MIG.md` | Bolagets rutt, en egen rad med `skyddad()` | rutten |

`spel/blackjack/kontrakt` får ingen ny kod. `tolkaSkobevissvar` prövar hela svaret och `tolkaSkoredovisning` en sko. PR 7 ska använda den första.

**Varför en egen adress för bolaget.** `dorrar-5.md` har samma adress för chefen och bolaget. Koden säger emot: en rutt läser bara sin egen ytas kaka (`grund/konton/LAS-MIG.md`), och ett prov kräver att varje rad är en enda `skyddad()`. Med en egen rad är chefens väg orörd, och proven som nekar bolaget där står kvar.

**Gränsen**

| Den som frågar | `skobevis` | `bolagsbevis` |
|---|---|---|
| Chefen | Alla bord | 401 |
| Bolagets administratör eller läsare, eget bord | 401 | 200, också för ett pausat eller borttaget spel |
| Ett annat bolags bord, ett okänt bord, eller en sko från ett annat bord | 401 | 404 `saknas`, samma svar för alla tre |
| Avstängd medlem, eller avstängt bolag | 401 | 404 `saknas` |
| Utloggad, spelare, återkallad session | 401 | 401 |

- Bolaget läses ur bordets rad i databasen. Inget i adressen, frågan eller ett huvud säger vilket bolag det gäller.
- Medlemskapet prövas av `kravBehorighet` med rätten `skobevis.lasa`, innan någon sko läses.
- **Ett skobevis läses åt gången** i hela spelservern, chefens och bolagens tillsammans, och åtta får vänta. Sedan 503 `bordet_otillgangligt`. Läsningen bär alla bords kedja, och utan kön kunde ett bolags läsare göra spelet långsamt för de andra bolagen. Den som nekas vid gränsen tar ingen plats i kön.
- **En öppen sko** visar `skoId`, `commitment`, `oppnad` och `stangd: null`, i listan och som vald. Åtagandet är en sha256 som täcker ett slumptal på 256 bitar, så korten går inte att räkna fram. Beviset kommer bara med en vald sko som är stängd och prövad.

**Två versioner samtidigt**

| Webb | Spelserver | Vad som händer |
|---|---|---|
| Gammal | Ny | `skobevis?sko=` svarar precis som i dag |
| Ny | Gammal | Listan och `bolagsbevis` ger 421 med tom kropp. Tolken nekar det, så det blir aldrig en tom lista. PR 7 säger att det inte gick att läsa |
| Ny | Ny, men läsrätten är inte lagd | `bolagsbevis` ger 503. Allt annat fungerar |

Bordets läge (`lage.ts`) rörs inte, så den som sitter vid ett bord märker ingenting.

**Lämnas till senare**

- Sidorna *Kontrollera kortleken* och klickfallet: PR 7.
- Listan läser hela kedjan, upp till 10 000 rader, fast den bara behöver skorna. En lättare läsning hör till `grund/spelbord` och ska vara gjord innan PR 7 visar ett svar per kortlek. PR 7 frågar efter en sko i taget, aldrig alla samtidigt: kön rymmer nio.

## 2. Det ägaren ser

Ingenting på skärmen. Leveransen syns i PR 7. Gränsen går att prova med `node prov/databas/kor.ts tjanster/spelserver` från repots rot.

## 3. Dörrar

```ts
// grund/ingress
export type Signerad = 'kommando' | 'skobevis' | 'bolagsbevis' | 'anslutning';
// GET /api/shared-room/<uuid>/skobevis      och  ?sko=<uuid>
// GET /api/shared-room/<uuid>/bolagsbevis   och  ?sko=<uuid>

// grund/konton/kanal. operator bär varken rätt eller bolag: rutten prövar bolaget själv, som i Krav
export type Kanalkrav = { yta: 'player' } | { yta: 'operator' } | { yta: 'scout'; vy: Vy; ratt: Ratt };
export type { BolagsAktor } from './typer.ts';

// Inne i tjanster/spelserver
export function arBolagetsBord(pool: Databaspool, aktor: BolagsAktor, bordId: string): Promise<boolean>; // kanal/bolagsbord.ts
// Kanaltjanst. null: bordet eller den valda skon finns inte hos aktörens bolag
bolagsbevis(aktor: BolagsAktor, bordId: string, skoId: string | null): Promise<Skobevissvar | null>;
export function svaraBolagsbevis(tjanst: Pick<Kanaltjanst, 'bolagsbevis'>): (aktor: BolagsAktor, begaran: Request) => Promise<Response>;
```

```sql
GRANT SELECT (operator_id, account_id, role, status, revision) ON identity.operator_memberships TO spelserver;
```

Svaret är `Skobevissvar` på båda vägarna. Utan `?sko=` är `vald` `null`.

## 4. Prov

Inget flyttas ur de gamla repona: de fallen ligger redan i `skobevis.test.ts`. Ett gammalt fall ändras bara där det säger att vägen utan fråga inte finns, eller att spelservern inte får läsa medlemskap.

| Fil | Fall |
|---|---|
| `grund/ingress/prov/vagar.test.ts`, `ingress.test.ts`, `hjalp.ts` | Ändrat: vägen utan fråga godtas. Nytt: `bolagsbevis` med samma trasiga frågor, fel metod och dubbla huvuden |
| `grund/konton/prov/kanal.test.ts` | Nytt: `operator` släpper bara in bolagets kaka. Spelarens, Scouts, en återkallad och en främmande sajt nekas |
| `grund/bolag/prov/bolag.test.ts` | Ändrat: spelservern läser de fem kolumnerna men inte `created_at`. Studion nekas som förut |
| `ytor/webb/prov/proxy.test.ts` | Nytt: de tre nya vägarna signeras, `POST` gör det inte |
| `spel/blackjack/prov/kommandon.test.ts` | Nytt: svaret från en äldre spelserver (tomt, eller bara en kod) är ett fel i tolken |
| `tjanster/spelserver/prov/skobevis.test.ts`, `tjanst.test.ts` | Nytt: bolagets rutt, frågan, 404 och 503, att gränsen prövas före läsningen, och att två skobevis aldrig läses samtidigt |
| `tjanster/spelserver/prov/behorighet.test.ts` (databas) | Nytt: hela tabellen *Gränsen* med riktiga konton. Ett annat bolags bord och ett okänt ger samma status och kod. En öppen sko har exakt fyra fält i listan, på båda vägarna |
| `tjanster/spelserver/prov/matris.test.ts`, `kanalens-granser.test.ts` | Ändrat: bolaget läser en gång, så den nya rätten används. Raden `bolagsbevis` är `skyddad` |

## 5. Beroenden och gränser

Inget nytt beroende, ingen ändring i `granser.json`, `package.json` eller låsfilen, och ingen ny databasfil. Spelservern läser redan `grund/bolag`, och dess SQL mot medlemskapen ligger där.

**Till ledaren**

1. **Två mappar utanför ledets lista ändras.** `grund/konton`: kravet i `typer.ts`, grenen i `kanal.ts` och ett prov. `grund/bolag/prov/bolag.test.ts`: en rad. Stödet är avgörandet 29 december i `PROTOKOLL.md` och `etapp-4/dorrar.md`: ytan `operator` i `Kanalkrav` byggs i 5.3 PR 7. Ska det inte in här stryks allt om `bolagsbevis`, läsrätten och de här raderna. Chefens lista står för sig.
2. **En ny rättighet i databasen behövs,** fast `dorrar-5.md` säger att ingen gör det. Spelservern får i dag inte läsa medlemskapen. Ordning: merga, kör `grund/databas/installera.ts --kor` (den lägger rättigheterna också utan ny fil), rulla sedan ut spelservern.
3. `dorrar-5.md` bör få bolagets egen adress.

## 6. Delar

| Del | Skriver i | Rader (skattat) |
|---|---|---:|
| `dorrarna` | `grund/ingress`, de namngivna filerna i `grund/konton`, `grund/databas/roller` och `grund/bolag/prov`, `ytor/webb/proxy.ts` och dess prov, `spel/blackjack/prov/kommandon.test.ts` | 130 |
| `rutten` | `tjanster/spelserver` | 220 |

`dorrarna` skriver `Signerad`, `Kanalkrav` och läsrätten först av allt. `rutten` läser dem och börjar med `bolagsbord.ts` och typerna.
