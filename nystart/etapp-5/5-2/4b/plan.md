# 5.2 PR 4b: hela spelet

**Slutsats:** spelaren dubblar, delar, försäkrar, lägger sidoinsats, fyller på, pausar efter en fråga och står i kö vid ett fullt bord. Bara klienten och proven ändras: kontraktet och spelservern bär redan allt. Tre delar, omkring 1 400 rader med prov (skattat). Går det över 1 500 flyttas först *Alla mina rutor* (omkring 40), sedan raden om tomt saldo.

## 1. Innehåll

`klient` är `spel/blackjack/klient`.

| Fil | Vad | Del |
|---|---|---|
| `klient/tryck.ts`, `regler.ts` | De nya knapparna, vilket kommando de blir, och försäkringens belopp | `logiken` |
| `klient/spela.ts` | Efter *Ja, pausa* väntar knapparna tills läget visar pausen | `logiken` |
| `klient/uppstart.ts`, `bordslage.ts` | Kopplar in kön (`vanta.ts` finns men används inte). Minns *Rensa* och kön | `logiken` |
| `klient/bordsvy.ts`, `skarm.ts`, `texter.ts`, `index.ts` | Kö, paus, försäkring, delade händer och sidoinsatser i raden och uppläsningen, på två språk | `logiken` |
| `klient/Mer.tsx` (ny) | *Mer* med pausfrågan, och *Fler val* | `ritar` |
| `klient/Forsakring.tsx`, `Delning.tsx` (nya) | *Ja* och *Nej*. Mina händer var för sig | `ritar` |
| `klient/Konsol.tsx`, `PlattBord.tsx`, `Spelbord.tsx`, `fokus.ts`, `matt.ts` | *Dubbla* och *Dela*, platserna, fokus. `Spelbord.tsx` bara där delarna tas emot | `ritar` |
| `prov/hand/fullt-bord.test.ts` (ny), `klientens-kommandon.test.ts`, `kedja.ts` | Den riktiga klienten mot den riktiga spelservern | `proven` |
| `prov/klick/startat/sidan/hela-spelet.ts` (ny), `start.test.ts` | Ett klickprov | `proven` |

**Lämnas:** *Profil* och *Historik* under *Mer* till PR 5, docka till PR 6 och *Bakgrund och bord* till PR 6b. Ljudet och serverns `kanAngra` till ledaren (avsnitt 5).

**Pengar och tryck**

- Allt i 4a:s plan gäller: ett tryck i taget genom `tryck.ts` och `spela.ts`, samma nummer och samma byte vid omförsök. Klienten räknar aldrig ut ett saldo eller ett utfall.
- *Dubbla* och *Dela* syns bara när de står i serverns `legalActions`. Räcker inte saldot säger servern nej, och raden säger varför.
- Sidoinsatsen kräver en huvudinsats på samma ruta och stannar vid `sideMax`.
- Försäkringens belopp står inte i läget. Frågan visar halva insatsen per egen hand, som kontraktet säger, och `prov/hand` kräver att det är exakt det servern reserverar.
- *Ångra* syns också efter *Rensa*, när det var spelarens senaste tryck i fönstret.
- Pausen: *Pausa spelet i 24 timmar?* med *Avbryt* och *Ja, pausa*. Frågan säger att den gäller alla bord och inte går att ta tillbaka, att en lagd insats kommer tillbaka och att en pågående hand bara kan stanna. Den går att nå också för den som tittar eller lämnar. Raden säger sedan när pausen är slut.

**Fokus och felträff**

- *Ta kort* och *Stanna* ligger kvar på 4a:s platser. *Dubbla* och *Dela* får egna fasta platser. *Ja* och *Nej* får ligga där *Ta kort* och *Stanna* ligger: servern väntar minst 4,7 s mellan svaret och nästa tur.
- När en dialog har öppnats, bytts eller stängts tar bordet, konsolen och *Ja, pausa* inget pektryck på 400 ms.
- Pausfrågan börjar på *Avbryt* och försäkringen på *Nej*. *Ja*, *Dubbla*, *Dela*, *Rensa*, *Fler val*, *Mer* och *Lämna bordet* får aldrig fokus av sig själva.
- En dialog stängs när fönstret byts, valet försvinner, anslutningen bryts eller svaret är osäkert. *Försök igen* täcks aldrig.

**Fullt bord:** den som saknar ruta köar av sig själv. Raden säger *Bordet är fullt. Vi säger till när en ruta blir ledig*, också mitt i en runda, och sedan *En ruta är ledig. Tryck på den*. Kön har en egen kommandoklient och låser aldrig en knapp. **Avvikelse:** förplanens knapp *Titta* byggs inte, eftersom den som väntar redan tittar.

**Delade händer** läses upp med namn: *Hand 1 har 12. Hand 2 har 18*. Raden följer rundans netto: en vunnen hand med en större förlorad sidoinsats är ingen vinst.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4850`, sedan `http://localhost:4850/provbolaget` (alltid `localhost`): *Kvällsbordet*, *Spela*, *Skapa konto*.

1. Tryck på två rutor och en mark på varje. *Fler val*: sidoinsats, *Alla mina rutor*, *Dubbla insatsen*, *Rensa*. Sedan *Ångra* och *Redo*.
2. *Dubbla* finns på varje ny hand. *Dela* kommer på ungefär var sjunde hand och försäkringen i var trettonde runda (räknat på korten), så flera rutor går fortare.
3. *Mer*: *Fyll på*, *Lämna bordet* och *Pausa i 24 timmar*. Pausen är riktig, så ta den sist eller med ett nytt konto.
4. Fullt bord: ta alla sju rutor med två konton, lägg en insats på varje och öppna bordet med ett tredje.

Skärmbilder av varje steg i 1280 och 390 px, utanför repot. Kvittot säger hur par och ess togs fram.

## 3. Dörrar

`logiken` skriver dem först av allt, med tomma svar.

```ts
// klient/tryck.ts
export type Drag = Atgard;
export type Sidofalt = 'pp' | 'tp';
export type Markval = Readonly<{ mark: number; valbar: boolean }>;
// Tryck får:
  | { slag: 'sido'; falt: Sidofalt; mark: number } | { slag: 'alla'; mark: number } | { slag: 'forsakra'; ja: boolean }
  | { slag: 'rensa' | 'dubblaInsatsen' | 'pafyllning' | 'paus' }
// Konsolbild får. En tom lista eller null betyder att valet inte finns:
  sido: Readonly<Record<Sidofalt, readonly Markval[]>>; alla: readonly Markval[]; insatsruta: number | null;
  rensa: boolean; dubblaInsatsen: boolean; forsakra: Readonly<{ belopp: number | null; ja: boolean }> | null;
  pafyllning: number | null; paus: boolean;
// klient/regler.ts: halva insatsen för mina händer, null när det inte går jämnt ut
export function forsakringsbelopp(lage: Bordslage): number | null;
// klient/bordsvy.ts
export type Val = Readonly<{ ruta: number | null; rensat?: string | null; koat?: boolean }>; // rensat är fönstrets id
// Bordsfas får 'forsakring_andra': jag har svarat och de andra inte. Bordsbild får ko: 'vantar' | 'ledig' | null
// klient/texter.ts: Bordstexter får mer, fler, paus, forsakring, delning och ko
// klient/Mer.tsx, Forsakring.tsx, Delning.tsx
export type Konsoldel = Readonly<{ bild: Bordsbild; kommando: Kommandolage; ansluten: boolean; ord: Bordstexter; vidTryck(t: Tryck): void }>;
export function Mer(p: Konsoldel): ReactElement | null;
export function Flerval(p: Konsoldel): ReactElement | null;
export function Forsakring(p: Konsoldel): ReactElement | null;
export function Delning(p: Pick<Konsoldel, 'bild' | 'ord'>): ReactElement | null;
// prov/hand/kedja.ts: en Webblasare öppnar bordet med den riktiga klienten, genom kanalen
oppnaBordet(val?: { bordId?: string; tid?: Tidtagare }): Bordet;
```

`oppnaBordet` i `uppstart.ts` behåller sin signatur. **Det klickprovet läser:** knapparnas namn, `data-konsol`, `data-mark`, `data-utfall` och nya `data-hand="<1–4>"`.

## 4. Prov

**S** = ses falla en gång. Kvittot säger vad som bröts.

| Provfil | Flyttat | Nytt |
|---|---|---|
| `prov/hand/fullt-bord.test.ts` | 1 (`shared-table-full.mjs:333`) | **S** Den tredje spelaren får en ruta efter rundan, och kön förnyas inte sedan |
| `prov/hand/klientens-kommandon.test.ts` | – | **S** Dubbla, dela, försäkra och sidoinsats med tappat svar och med avbrott mitt i rundan: en rörelse i databasen per tryck. Försäkringens belopp är reservationens |
| `klient/prov/tryck.test.ts`, `regler.test.ts` | Högst 6 ur `shared-room-app.mjs` (rad 651, 713, 845, 1715, 1890, 1909). Det som redan står där stryks | **S** Varje ny knapp i varje fas: det som inte syns ger `null`. Varje kommando godtas av kontraktets tolk |
| `klient/prov/spela.test.ts` | – | **S** Två tryck ger ett anrop. **S** Osäkert ger samma byte. **S** Pausen väntar på läget. **S** Inget tryck hamnar på nästa hand |
| `klient/prov/uppstart.test.ts` | 1 (rad 2048) | **S** Kön startar vid fullt bord, slutar med en ruta, med paus och vid stängning, och låser aldrig en knapp |
| `klient/prov/bordsvy.test.ts`, `skarm.test.ts`, `texter.test.ts` | 1 (rad 2037) | **S** Delade händer läses var för sig. Nettot styr raden. Två 4a-fall vänds: fullt bord och dealerns ess |
| `klient/prov/fokus.test.ts`, `matt.test.ts` | – | **S** De sju knapparna får aldrig fokus. Platserna krockar inte. Kontrast 4,5:1 och 3:1 mot bordets gröna |

**Klickprovet:** ett nytt fall under 10 s (skattat). *Fler val* med sidoinsats, *Mer* och pausfrågan med fokus på *Avbryt*. Mått i 320, 390, 860 och 1280 px, med 200 % text, tvingade färger och mindre rörelse. En hel giv tar minst 14,7 s, så delning och försäkring visas med ramar som provet ändrar på vägen till sidan. *Lämna bordet* flyttar in under *Mer*, så raderna 1432, 1451, 1508 och 1574–1576 i `start.test.ts` ändras. Kvittot listar varje ändrad rad.

## 5. Beroenden

Inget nytt yttre paket, ingen ändring i `granser.json` och ingen ny rad i `package.json`.

**Till ledaren**

| Nr | Vad | Varför |
|---:|---|---|
| 1 | `kanAngra: boolean` i `Bordslage['me']`. Värdet i koordinatorns läge: `(r.history[spelarId]?.length ?? 0) > 0` | Den som laddar om efter *Rensa* ser inte *Ångra*. Inga pengar står på spel. Kräver kontrakt, spelbord och ny utrullning av spelservern |
| 2 | Raderna i `start.test.ts` ovan | Filen delas med andra led |
| 3 | `nystart/etapp-5/plan-5-2.md`, rad 34 och 120 | Saldot sjunker redan när insatsen läggs. *Titta* utgår. `logiken` rättar båda |
| 4 | En riktig telefon och en skärmläsare | Provas av ägaren efter utrullning |
| 5 | Ljudet under *Mer* | Står i förplanens avgörande 10 men i ingen leverans |

## 6. Delar

| Del | Skriver bara i | Rader (skattat) |
|---|---|---:|
| `logiken` | `klient/*.ts` utom `fokus.ts` och `matt.ts`, med prov. `klient/LAS-MIG.md`, `spel/blackjack/prov/klientens-bord.test.ts`, raderna 34 och 120 i `plan-5-2.md` | 610 |
| `ritar` | `klient/*.tsx` utom `Dealerbild.tsx`, `klient/fokus.ts`, `klient/matt.ts`, med prov | 410 |
| `proven` | `prov/hand/`, `prov/klick/startat/sidan/`, `prov/klick/LAS-MIG.md` | 380 |

`proven` börjar med `prov/hand` och kör klickprovet när de två andra är klara. Bara `proven` startar servrar, på port 4850 till 4859.
