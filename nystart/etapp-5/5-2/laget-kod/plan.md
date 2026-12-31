# 5.2: Ångra efter omladdning, och försäkringen vid handen direkt

**Slutsats:** spelbordet fyller de tre fälten ur `laget-kontrakt`, och klienten läser dem. Bara läget ändras: ingen insats, reservation eller utbetalning räknas på ett nytt sätt. Tre delar, omkring 600 rader med prov (skattat). Spelservern behöver en ny utrullning, och webben får gå ut före den.

## 1. Innehåll

`B` = `spel/blackjack`.

| Fil | Vad | Del |
|---|---|---|
| `B/spelbord/koordinator.ts` | `snapshot` fyller `me.kanAngra` och `me.insurance`. Inget annat i filen ändras | `spelbordet` |
| `B/karna/runda.ts` | `settle` skriver `insuranceReturn` på varje hand, 0 utan försäkring. `result` är samma tal som förut | `spelbordet` |
| `B/prov/angra-forsakring.test.ts` (ny), `B/LAS-MIG.md` | Fälten mot det riktiga bordet, och raderna om vem som skickar och läser dem | `spelbordet` |
| `B/klient/tryck.ts` | *Ångra* syns efter `me.kanAngra`. Saknas fältet gäller `val.rensat` som i dag | `klienten` |
| `B/klient/regler.ts` | Försäkringens del ur `insuranceReturn`. Tre gånger beloppet blir reserv. `handensForsakring` (ny) | `klienten` |
| `B/klient/bordsvy.ts` | Handens `forsakring` kommer ur `handensForsakring`. `Delning.tsx` ritar den redan och ändras inte | `klienten` |
| `B/klient/prov/{tryck,regler,bordsvy,bordslage}.test.ts`, `B/klient/LAS-MIG.md` | Prov och regler | `klienten` |
| `B/prov/klientens-bord.test.ts` | Klienten mot det riktiga bordet, med och utan fälten | `proven` |
| `prov/hand/klientens-kommandon.test.ts`, `prov/hand/LAS-MIG.md` | Mot spelservern och databasen | `proven` |
| `prov/klick/startat/sidan/angra.ts` (ny), `spelaren.test.ts`, `prov/klick/LAS-MIG.md` | Klickprovet: stegen i egen fil, en testrad | `proven` |

**Regler**

- **`kanAngra`** är sant i fasen `bets` när något steg i spelarens `history` skiljer sig från det som ligger på hans rutor nu. Fältet finns alltid, också på ett oöppnat bord (falskt). Tiden, pausen och *Redo* prövar klienten som förut.
- **`insurance`** finns när rundans fas är `insurance` och spelaren har svarat: halva insatsen per egen hand för ja, tom lista för nej. Summan är exakt reservationen. Svaret ligger kvar i `r.insurance` efter frågan, så fasen måste prövas. Koden som reserverar och drar rörs inte: provet jämför beloppen.
- **Den andras läge** bär inget om svaret förrän alla har svarat. Då står det i handens `insured`, och `me.insurance` försvinner. Klienten lägger aldrig ihop de två.
- **`insuranceReturn`** når spelaren först i kvittot. Urvalet stryker det före bokföringen.
- **Klienten** räknar aldrig ett saldo. Reserven om tre gånger beloppet gäller bara en hand utan `insuranceReturn`: en äldre spelserver, eller ett kvitto från före utrullningen.

| Avvikelse | Skäl |
|---|---|
| `kanAngra` jämför med rutorna. Kontraktets plan sa bara att `history` inte är tom | Efter *Rensa* får en annan ta rutan. Den som sedan väljer en ny ruta hade sett *Ångra* fast inget kommer tillbaka |
| `val.rensat` och regeln om tre gånger beloppet är kvar som reserv. Kontraktets plan tog bort dem | Webben går ut före spelservern (ledarens avgörande) |
| `B/karna/runda.ts` ändras, fast mappen inte står i ledets lista | Beloppet räknas där `result` räknas. I spelbordet hade regeln stått på ett ställe till |

**Två versioner samtidigt**

| Möte | Vad som händer |
|---|---|
| Ny webb, gammal spelserver | Fälten saknas. Klienten gör som i dag |
| Gammal flik, ny spelserver | Tolken läser aldrig ett okänt fält, och de gamla fälten har samma värden |
| Rundan avgjordes före utrullningen och bokförs efter | Samma pengar. Kvittot saknar `insuranceReturn`, och reserven gäller |

**Lämnas:** `B/kontrakt/` rörs inte, inte heller samma regel i `kontrakt/handelser.ts` (den körs på servern). Resultatraden och texterna är desamma. Ett nej till försäkring får ingen egen text. Reserverna tas bort när ingen äldre spelserver eller flik finns kvar.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4800`, sedan `http://localhost:4800/provbolaget` (alltid `localhost`): *Kvällsbordet*, *Spela*, *Skapa konto*. Efter utrullningen går samma sak vid demobordet.

1. Ta en ruta, lägg 50 kr, *Fler val*, *Rensa*. Ladda om sidan. *Ångra* finns kvar, och ett tryck lägger tillbaka insatsen.
2. Två konton, det ena i ett privat fönster, satsar i samma runda. När dealern visar ett ess: tryck *Ja* i det ena. *Försäkring* med beloppet står vid rutan direkt, medan det andra fönstret fortfarande har frågan.

Den som sitter ensam ger alltid det sista svaret och ser beloppet direkt redan i dag. Skillnaden syns bara när någon annan väntar. Esset kommer i ungefär var trettonde runda, så skärmbilden tas med lagd sko. Kvittot säger det. Skärmbilder i 1280 och 390 px, utanför repot.

## 3. Dörrar

Inga nya. Typerna är kontraktets (`Bordslage['me']` och `Hand`) och är redan inne. Internt i paketen:

```ts
// spelbord/koordinator.ts
const kanAngra = (r: Bord, p: string): boolean;
/** undefined före svaret, och när alla har svarat. */
const forsakringssvaret = (r: Bord, p: string): Bordslage['me']['insurance'];
// klient/regler.ts
/** Handens insured. Medan de andra väntar: mitt eget svar för rutan, på hand 1. */
export function handensForsakring(lage: Bordslage, hand: Bordshand): number;
```

## 4. Prov

Inga flyttas ur de gamla repona (0 fall). Nya eller utökade, och vart och ett ses falla en gång:

| Fil | Fall | Fäller |
|---|---|---|
| `B/prov/angra-forsakring.test.ts` | 5 nya | **1.** *Ångra* genom fönstret: insats, *Rensa*, ny process, *Ångra*, tomt, runda, nästa fönster. Insats, saldo och reservation är som före *Rensa*, och samma nummer igen ändrar inget. **2.** Bara mitt: en annans insats, en ruta som en annan tog, paus. **3.** Svaret direkt på två rutor: summan är reservationen och saldots fall, nej är tom lista. Den andra och en åskådare ser inget. Samma nummer igen och en ny process ger en reservation. **4.** Alla har svarat, klockan svarar, och den som väntade lämnar: fältet är borta. **5.** `insuranceReturn`: vunnen, förlorad, utan och delad hand. En runda som avgjordes utan fältet ger samma pengar |
| `B/klient/prov/tryck.test.ts` | Rader i `FALL` | Fältet sant, falskt trots `val.rensat`, sant men *Redo*, paus, utan ruta och efter tiden. Dagens rader utan fältet är orörda |
| `B/klient/prov/{regler,bordsvy,bordslage}.test.ts` | 3 nya | Serverns belopp går före regeln, prövat med ett belopp som inte är tre gånger. Mitt svar syns på min hand, aldrig på en annans och aldrig dubbelt. Ett nyöppnat bord visar *Ångra* |
| `B/prov/klientens-bord.test.ts` | 1 nytt | Två versioner, varje läge i en runda med *Rensa* och försäkring. Utan fälten är bilden dagens. Med dem är varje gammalt fält oförändrat |
| `prov/hand/klientens-kommandon.test.ts` | 1 nytt, 1 utökat | **Nytt:** insats, *Rensa*, sidan öppnas på nytt, *Ångra* med dubbeltryck, två tappade svar och en omstart. Ett kvitto, en reservation, rätt saldo. **Utökat (försäkra):** beloppet per ruta på skärmen är reservationen, också efter omstarten, och ingen av den andras ramar bär det före hans svar |
| `prov/klick`, `spelaren.test.ts` | 1 nytt, under 10 s | *Rensa*, omladdning och *Ångra* i Chrome, med eget konto som sedan lämnar bordet |

Facitproven för kärnan läser namngivna fält (`B/prov/beteende.ts`) och ska vara gröna utan ändring. Blir ett rött har pengarna ändrats: rätta koden, aldrig facit.

**Körs lokalt:** typer, lint, gränser, form, `verktyg/repo.ts`, proven i `B`, `B/klient` och `tjanster/spelserver`, och de ändrade filerna i `prov/hand`, en i taget. Klickfallet prövas i en egen tillfällig fil utanför repot, eller av CI. Kvittot säger vilket.

## 5. Beroenden

Inga nya, varken utifrån eller mellan paketen. `granser.json`, `package.json` och låsfilen ändras inte.

**Till ledaren**

- **Utrullning av spelservern:** `B/karna` och `B/spelbord` ändras här, och `B/kontrakt` i PR:en före. Webben är säker att rulla ut först. Tills spelservern är ute ser spelaren ingen skillnad.
- **Kärnans summa** (`coreSha`) byts, eftersom filerna räknas i den.
- **Delade filer:** `prov/klick/startat/sidan/spelaren.test.ts` (en import och en testrad) och `prov/klick/LAS-MIG.md` (två rader). Båda har ändrats på `main` efter basen.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `spelbordet` | `B/spelbord`, `B/karna`, `B/LAS-MIG.md`, en ny provfil i `B/prov` | Inget. Skriver koden före proven, så att `proven` kan köra |
| `klienten` | `B/klient` | Inget. Provlägena byggs mot typen |
| `proven` | `B/prov/klientens-bord.test.ts`, `prov/hand`, `prov/klick` | Skriver mot kontraktet, ser proven falla, och kör dem igen när de två andra har skrivit sin kod |

Blir det mer än 1 500 rader, vilket inget tyder på, flyttas klickfallet. Proven i `prov/hand` flyttas aldrig.
