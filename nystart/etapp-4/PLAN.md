# Etapp 4, steg 3 till 7: samlad plan

**Slutsats: planerna går att bygga efter.** Dörrarna mellan stegen passar ihop i typkontrollen. Kritiken hittade 33 fel: 32 är åtgärdade i planerna och ett är avvisat. Det som stoppar är ändringarna i steg 1. Sju av dem måste in före steg 3.

- Detaljerna står i [dorrar.md](dorrar.md) och `plan-3.md` till `plan-7.md`. Säger de olika gäller `dorrar.md`. Svaret på varje fynd står i `slut.json`.
- Ingen kod är skriven för steg 3 till 7, och inget av deras prov är kört.

## Stegen

| Steg | Delar som går samtidigt | Filer ur flyttlistan | Gamla provfall → tas in | Nya prov | Väntar på |
|---|---|---:|---|---|---|
| **3 Plånboken** | Öppning, sedan A plånbok, B konto, C läsning, D kontroll | 12 | 67 → 27 | 31 nekade fall och 12 krav till | Steg 1 med sju ändringar |
| **4 Konton och bolag** | Start, sedan A–C konton, D–E bolag | 73 | 327 → 195, och 13 ur två filer utan `test()` | 35 krav | Steg 1. Steg 3 för två prov. |
| **5 Filer och publicering** | Start, sedan A–B filer, C–F publicering | 34 | ungefär 81 → 68 | 27 krav | Filer: steg 1. Publicering: steg 4. |
| **6 Spelbordet** | Start, sedan A lager, B körning, C händelser, D koordinator, E databasprov, F skobevis | 27 | 215 → 200, och 7 från tidigare steg | 32 krav, ungefär 160 fall (skattning) | Steg 1 till 5 |
| **7 Kanal och tjänster** | 0a, B ingress, C realtidskanal. Sedan 0b, A, D, E, F | 66 | 365 → 237 | 17 krav | 0a, B och C: steg 1. Resten: steg 6. |
| **Summa** | | **212** | **ungefär 1 055 → 747** | | |

Fall som inte tas in är strukna med skäl, täcks av ett nytt prov eller hör till en senare etapp. Varje plan har listan. Alla 64 nummer i skyddsnätet har en ägare eller ett skäl till att de väntar (`dorrar.md`, avsnitt 7).

## Byggordningen

| Omgång | Byggs samtidigt | Börjar när |
|---|---|---|
| Nu | Steg 7: ingressen, realtidskanalen, `utrullning.ts`. Ren kod i steg 3, 4 och 5. | Genast. In i `main` efter steg 1. |
| A | Steg 3, steg 4 konton, steg 5 filer | Steg 1 och dess ändringar är inne |
| B | Steg 4 bolag, steg 5 publicering. Bredvid: steg 6 mot minneslagret. | Konton är inne. Steg 2 för steg 6. |
| C | Steg 6 mot databasen. Bredvid: steg 7 del A. | Steg 3 och publiceringen är inne |
| D | Steg 7: spelservern, avbilden och en hel hand genom kanalen | Steg 6 är inne |

- **In i `main`:** 1, 2, 3, 4 konton, 5 filer, 4 bolag, 5 publicering, 6, 7, 8. Steg 3, 4 konton och 5 filer får byta plats.
- **Gemensamma filer** (`granser.json`, låsfilen, rollfilen, baslinjen) skrivs bara av ledaren. SQL-filen och raderna som hör till den går in i samma commit. Enda undantaget är steg 7 del E, som är ensam då.
- **Granskas av någon annan än den som skrev:** steg 3 del A och B, steg 4 `aktor`, `skydd`, `forsok` och `krav`, steg 6 del A och D, steg 7 `tilltrade`.

## De fem största riskerna

Skattningar, 1 till 5.

| # | Risk | Sannolikhet | Påverkan | Skydd |
|---:|---|---:|---:|---|
| 1 | Pengakoden byter allt på en gång: ören, id:n, tabeller och utbetalning. Ett missat ställe ger fel med faktor hundra. | 3 | 5 | 200 inspelade rundor ur den gamla koden spelas om. Bokföringen kontrolleras efter varje databasprov. |
| 2 | Spelaren får ett fel fast insatsen är lagd, och klienten lägger den en gång till. | 3 | 5 | Samma `commandId` ger det sparade svaret. Provet finns i steg 7, och kravet på klienten går till etapp 5. |
| 3 | En rutt glömmer att pröva vem som frågar. Då kan ett annat bolags pengar synas. | 3 | 5 | Läsningarna kräver ett bevis som bara prövningen ger. En skrivning utan omläsning rullas tillbaka. En ny funktion utan nekat prov fäller provet. |
| 4 | Det globala låset finns kvar till steg 8 och döljer att ett finare lås saknas. | 4 | 4 | Proven av lås körs också utan det globala låset och ska ses falla. |
| 5 | Ändringarna i steg 1 kommer inte in före steg 3. Då blir steg 1:s egna prov röda, och läsningarna av pengar saknar sitt bevis. | 4 | 3 | Ledarens beslut 1 nedan. |

## Det ledaren måste avgöra

| # | Fråga | Förslag | Senast |
|---:|---|---|---|
| 1 | Vem gör de 15 ändringarna i steg 1 och de fyra i steg 2? Klockan 21.40 den 29 december var två av dem halvt gjorda och resten inte gjorda. | Lämna dem till de två byggena nu. Resten går in i en liten egen PR. | Punkt 1, 2, 3, 6, 10, 11 och 14 före steg 3 |
| 2 | Får bolaget se skobeviset? Målbilden lovar det, planerna ger det bara till chefen, som i dag. | Ja, i etapp 5, steg 3, med ett prov att ett annat bolags bord nekas. Annars rättas målbilden. | Före steg 7 del D |
| 3 | Ska påfyllningen av demokronor ha en gräns? I dag är antalet fritt. | Behåll dagens regel i etapp 4. Vill ni ha en gräns: neka när saldot räcker till minsta insatsen. | Före steg 6 del D |
| 4 | När frågas ägaren om fillagringen, spelserverns nya tjänst och miljövariablerna? | En gång, om allt. Steg 3 till 7 väntar inte på svaret. | Före första riktiga uppladdningen och före steg 8 |

**Ledaren gör också:** starten för varje steg, en egen PR för beroendet `ws` före realtidskanalen, tre rättelser i målbilden tillsammans med steg 1, och en avstämning mot skyddsnätet före varje merge.
