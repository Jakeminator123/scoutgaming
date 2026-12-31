# 5.3 PR 5: konton

**Slutsats:** chefen får *Konton* med två delar. *Spelare* har sök, händelser och spärr. *Personal* har listan, *Bjud in* och *Ta bort*. Alla dörrar i `grund/` finns redan, så `grund/`, `granser.json` och paketfilerna ändras inte. Tre delar, omkring 1 190 rader med prov (skattat). Förplanens 700 räknade inte med gränsproven.

## 1. Innehåll

Allt ligger i `ytor/webb/` om inget annat sägs.

| Fil | Vad | Del |
|---|---|---|
| `sidor.ts` | `/chef/konton` förlorar `kommer` och får `sok: ['sok']` och rätten `spelare.lasa`. Nya sist: `/chef/konton/personal` (`konto.lasa`) och `/chef/konton/[spelare]` (`spelare.lasa`) | spelare |
| `app/api/bolagskroppar.ts` | Tre kroppar till: `lasSpelarlage`, `lasPersoninbjudan`, `lasPersonborttag` | spelare |
| `texter/chef/konton.ts` | Orden för spelarna, och länkarna *Spelare* och *Personal* | spelare |
| `app/chef/konton/{page,flikar}.tsx` | Sökfältet, listan och länkarna mellan de två delarna | spelare |
| `app/chef/konton/spelare.ts` | Läser listan, en spelare och händelserna | spelare |
| `app/chef/konton/handelser.ts` | Ren kod: namnen på plånbokens sju slag. Ett okänt slag heter *Annan händelse* | spelare |
| `app/chef/konton/atgarder.ts` | Ren kod: vad som går att göra i varje läge, och orsaken 1–500 tecken | spelare |
| `app/chef/konton/[spelare]/{page,lagesknapp}.tsx` | Spelarens sida, och knappen med fråga och orsak | spelare |
| `app/api/chef/spelare/{route,rutt}.ts` | Spärra, öppna och stäng för gott | spelare |
| `app/chef/konton/personal/{page,personal}.tsx`, `personalen.ts` | Listan med maskerad e-post, *Bjud in* och *Ta bort* | personal |
| `app/api/chef/personal/{route,rutt}.ts`, `ta-bort/{route,rutt}.ts` | De två rutterna | personal |
| `texter/chef/personal.ts` | Orden för personalen | personal |
| `prov/hand/sparren.test.ts`, `prov/klick/startat/sidan/konton.ts` | En spärr mitt i en hand, och stegen i Chrome | avstamning |

**Så fungerar det**

| Läge | Skärmen |
|---|---|
| Sök | Vanligt formulär med ordet i adressen, högst 80 tecken. Söker i visningsnamn och inloggningsnamn. Utan ord: de nyaste först |
| Listan är kapad | *Visar de 100 första* vid sökning (dörrens tak) och *de 500 nyaste* utan ord |
| Ingen träff, inga spelare, gick inte att läsa | Tre olika besked. En oläst lista är aldrig tom, och ett oläst saldo aldrig 0 |
| Spelarens sida | Namn, bolag, saldo, läge och de 100 senaste händelserna med belopp, saldo efter och tid. E-post visas aldrig: den som bara har e-post får raden *Loggar in med e-post* |
| Okänt eller felskrivet id, eller ett id för personal | 404, samma svar |
| Aktivt | *Spärra* och *Stäng för gott*. Spärrat: *Öppna* och *Stäng för gott*. Stängt: ingen knapp |
| Frågan före spärren | *Spelaren loggas ut direkt. En insats som redan är lagd gäller och handen spelas klart. Saldot ändras inte.* |
| Stäng för gott mitt i en hand | Nekas: *Spelaren är mitt i en runda* |
| Oklart svar | Knapparna låses och *Läs in igen* visas, som på chefens andra sidor (`skapaAndring`) |
| Personal | Det egna kontot är märkt *Du* och har ingen knapp. Den sista administratören går inte att ta bort. En chef utan administratörens roll ser listan men inga knappar för *Bjud in* |
| Mejlet är inte påslaget | *Inbjudan är sparad, men mejlet gick inte iväg.* Länken visas aldrig. Frågan före *Ta bort* säger att personen inte kan släppas in igen förrän mejlet är påslaget |
| Två ser likadana ut | Personal: maskens början blir längre tills raderna skiljer sig åt. Spelare: användarnamnet står under ett visningsnamn som är ett annat |

- **Pengar:** rutten anropar bara `sattSpelarstatus`, som inte skriver i saldo, bokföring eller reservationer. `lasOmAktor` körs först i samma transaktion, annars faller den.
- **Gränsen:** *Konton* är bara chefens, och chefen ser alla bolags spelare. Bolagets konton, spelare, utvecklare och utloggade når varken sidorna eller rutterna, och får samma svar för en spelare som finns och en som inte finns.
- `lasScoutkonton` ger hela e-postadressen. Den maskeras i `personalen.ts`, på servern, innan något ritas.

**Lämnas till senare**

- *Skicka igen* till personal, och *Nytt lösenord* till en spelare: tillsammans med mejlet och sidan där lösenordet väljs (5.0 PR 3b). Till dess: ta bort och bjud in igen.
- Vem som spärrade och varför, på spelarens sida: dörren saknas, se avsnitt 5. Orsaken sparas från första dagen, och hjälptexten säger att den inte visas än.
- En egen spelarlista för bolaget (avsnitt 5), och *Ny spelare* (avgörande 5).
- **Går det mot 1 500 rader** flyttas *Bjud in* till 5.0 PR 3b. Listan och *Ta bort* är kvar.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel` från repots rot. Öppna adressen som skrivs ut.

1. Skapa ett spelarkonto på `/logga-in/registrera?bolag=provbolaget` och spela en hand på `/provbolaget/blackjack/kvallsbordet`. Låt fliken vara öppen.
2. Logga in med `scout-prov` i en ny flik på `/chef`, välj *Konton* och sök på namnet. Tryck på spelaren: saldot, startkrediten, insatsen och utbetalningen.
3. *Spärra* med en orsak. Ladda om spelarens flik: utloggad, och det går inte att logga in. *Öppna*: det går igen, med samma saldo.
4. Välj *Personal*: ditt eget konto är märkt *Du*. Bjud in `ny@scout.test` och ta bort den igen.

## 3. Dörrar

Alla är nya och inne i webben.

```ts
// app/chef/konton/spelare.ts. Kontots namn är null när det inte gick att läsa, bolagets när det är borttaget
export type Spelaren = Spelarrad & { namn: string | null; inloggning: string | null; bolag: string | null };
export function lasSokord(sok: URLSearchParams): string;                                                    // '' utan ord, annars högst 80 tecken
export function lasSpelarna(tx: Tx, aktor: ScoutAktor, sokord: string): Promise<Lista<Spelaren>>;
export function lasSpelaren(tx: Tx, aktor: ScoutAktor, id: string): Promise<Spelaren | null>;               // null: 404
export function lasHandelserna(tx: Tx, aktor: ScoutAktor, id: string): Promise<Lista<Journalrad>>;          // Journalrad ur grund/planbok/rapport

// app/chef/konton/handelser.ts och atgarder.ts, ren kod
export function handelsenamn(slag: string): string;
export type Atgard = { lage: Spelarstatus; knapp: string; rubrik: string; foljder: readonly string[] };
export function atgarder(status: Spelarstatus): readonly Atgard[];                                          // closed: tom
export function lasOrsak(text: string): string | null;                                                      // null: tom eller över 500 tecken

// app/chef/konton/flikar.tsx
export function Kontoflikar(p: { vald: 'spelare' | 'personal' }): ReactElement;

// app/chef/konton/personal/personalen.ts
export type Person = { id: string; namn: string; epost: string | null; vantar: boolean; du: boolean };      // epost är maskerad
export function lasPersonalen(tx: Tx, aktor: ScoutAktor): Promise<readonly Person[]>;

// app/api/bolagskroppar.ts. Exakt de här fälten, annars 422
export const lasSpelarlage: (ra: unknown) => { spelare: string; lage: Spelarstatus; skal: string } | null;
export const lasPersoninbjudan: (ra: unknown) => { epost: string } | null;
export const lasPersonborttag: (ra: unknown) => { konto: string } | null;
```

| Rutt | Rätt (`scout`, vy `chef`) | Svar |
|---|---|---|
| `POST /api/chef/spelare` | `spelare.sparra` | `{ ok: true }` |
| `POST /api/chef/personal` | `konto.bjud_in`, `tak: 'inbjudan'` | `{ skickat }`. Brevet går efter commit |
| `POST /api/chef/personal/ta-bort` | `konto.tabort` | `{ ok: true }` |

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `app/chef/konton/prov/konton.test.ts` | `account-actions` 2 av 11 (rad 46, 56), `admin-arkiv-konto` 2 av 9 (rad 44, 60) | 3 | Åtgärderna per läge, orsakens gränser och händelsernas namn |
| `app/chef/konton/prov/spelare.test.ts` | `admin-ny-sidor` 2 av 17 (rad 69, 95) | 3 | Sökordet, den kapade listan, och raden under ett namn som inte är användarnamnet |
| `app/chef/konton/personal/prov/personalen.test.ts` | `account-actions` 2 (rad 95, 122), `admin-ny-sidor` 1 (rad 104) | 5 | Hela e-posten lämnar aldrig servern, två rader är aldrig lika, det egna kontot har ingen knapp, och frågan följer mejlet |
| `bolagsskrivning.test.ts` | finns | 4 | **S** De tre rutterna nekar alla utom rätt konto, och inget sparat ändras, inte heller `play.players` och `play.ledger`. **S** Två samtidiga *Spärra* ger en ändring. **S** *Stäng för gott* nekas med en reservation eller öppen hand. **S** Personal: två tryck ger ett konto, sig själv och den sista går inte att ta bort, och länken står bara i brevet |
| `bolagsgrans.test.ts` | finns | 2 | **S** Chefen hittar båda bolagens spelare. Bolag A får samma svar för sin egen, för B:s och för en okänd, utan namnet i svaret. **S** Utan läsrätt på `play.players` eller `play.ledger` blir listan och händelserna null |
| `prov/hand/sparren.test.ts` | nytt | 1 | **S** Spärr mitt i en hand: handen avgörs en gång, saldot är lika med `play.ledger`, ingen reservation är kvar och nästa insats nekas. Efter *Öppna* går det att satsa igen |
| `start.test.ts`, stegen i `konton.ts` | nytt | 1 | I Chrome, under tio sekunder: sök, händelser, *Spärra*, *Öppna*, *Personal*. 390 och 1280 punkter |
| `bolagskroppar`, `meny`, `tillbaka` | finns | 0 | Nya och ändrade rader: tre kroppar, och *Konton* är öppen |

- S ska ses falla en gång. `start.test.ts` körs inte lokalt utan i CI. Kontomatrisen där prövar de nya sidorna och rutterna mot sju konton av sig själv. Den behöver `[spelare]` i `EXEMPEL` i `startprogram/matris.ts`, och därför ett fast id för `spelare-prov` i `laggInExtra`.
- Flyttas inte: `account-actions` rad 14 och 28 och `admin-arkiv-konto` rad 51, 66 och 91 (prövas redan i `skicka.test.ts` och `andring.test.ts`), rad 35 (*Ny spelare*), de ritade vyerna rad 74, 81, 86 och 108 (Chrome-fallet) och `admin-arkiv-konto` rad 108–144 (hör inte till konton). Att en spärr är samma sak två gånger och loggar ut prövas i `grund/planbok/prov/konto.test.ts` och upprepas inte.

## 5. Beroenden och gränser

Inga nya. Webben läser redan `grund/konton`, `grund/bolag` och `grund/planbok`. `npm run granser` avgör.

**Till ledaren**

- **Tolkning:** *bolaget sina spelare* blir ingen sida här. Förplanen ger bolaget tre menyval, och `sokSpelare` tar bara Scouts konton. Gränsen provas ändå. Ska bolaget ha en lista behövs den andra dörren nedan.
- **Dörrar som saknas:**

```ts
// grund/bolag: journalen för en enda spelare. Då syns vem som spärrade och varför
lasJournal(tx, aktor, { operatorId, urval, antal, fore, om?: { slag: 'player'; id: string } })
// grund/konton: sökning med läsbevis. Ett bevis för ett bolag ger bara det bolagets spelare
sokSpelare(tx: Tx, bevis: Lasbevis, u: { text: string; antal: number }): Promise<readonly string[]>
// grund/bolag: maskerad e-post i teamet
type Medlem = { /* som i dag */ epost: string | null }
```

- **Att känna till:** `sokSpelare` söker också i e-post som är inloggningsnamn. Chefen kan alltså bekräfta en adress hon redan har, men ser den aldrig.
- **Avvikelse från förplanen:** en egen sida per spelare i stället för sidopanel. Utseendet har ingen panel, och sidan läses på servern och har en egen adress.
- **Delade filer, varje ändrad rad i kvittot:** `sidor.ts`, `bolagskroppar.ts` och dess prov, `meny.test.ts`, `tillbaka.test.ts`, `bolagsgrans.test.ts`, `bolagsskrivning.test.ts`, `start.test.ts`, `startprogram/matris.ts` och tre `LAS-MIG.md`.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `spelare` | Sök, spelarens sida, händelser och spärr. **Skriver först av allt** `sidor.ts`, `bolagskroppar.ts`, `flikar.tsx`, `texter/chef/konton.ts` och signaturerna i avsnitt 3 | 540 |
| `personal` | Personalens sida, två rutter och texterna | 290 |
| `avstamning` | Gränsproven, handprovet och klickprovet | 360 |

De andra två läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills alla tre sidorna finns. Startprogrammet och skärmbilderna körs en gång, i hopsättningen.
