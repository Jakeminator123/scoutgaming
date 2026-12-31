# 5.2: läget säger om det går att ångra, och bär den egna försäkringen

**Slutsats:** tre fält läggs till i `spel/blackjack/kontrakt/lage.ts`, och alla tre får saknas. Bara kontraktet och dess prov ändras, omkring 150 rader. Spelbordet börjar skicka fälten och klienten läsa dem i nästa leverans. Inget syns för ägaren än.

## 1. Varför

| Fynd | I dag | Fältet som löser det |
|---|---|---|
| B21 | Klienten minns själv att *Rensa* var det senaste. Efter en omladdning är *Ångra* borta, fast servern hade sagt ja | `me.kanAngra` |
| B19 | Saldot sjunker när spelaren försäkrar, men försäkringen syns vid handen först när alla har svarat | `me.insurance` |
| Klientens egen regel | Klienten räknar tre gånger försäkringen när dealern har blackjack | Handens `insuranceReturn` |

## 2. Formen

```ts
// Hand
insuranceReturn?: number;                                   // den del av result som är försäkringens, insatsen inräknad
// Bordslage['me']
kanAngra?: boolean;
insurance?: readonly { box: number; insats: number }[];     // tom lista är nej
```

| Val | Skäl | Det som valdes bort |
|---|---|---|
| Svaret ligger i `me`, inte på handen i `round` | Rundan är densamma för alla vid bordet. I `me` kan svaret inte nå någon annan, och det skiljer nej från en spelserver som inte känner fältet | Handens `insured` i förtid: inget nytt fält, men ett fel i spelbordet hade visat svaret för alla, och 0 hade betytt både nej och okänt |
| Ett belopp per ruta | Försäkringen visas vid handen. Med bara en summa hade klienten fått dela upp den själv | Ett tal för alla rutor |
| Inget `null` före svaret | `insuranceDue` säger redan att svaret saknas | `null`, tom lista och lista: tre lägen där två räcker |
| Försäkringens del ligger på handen, bredvid `result` | Kvittot bär redan händerna, och klienten ritar dem med samma kod som en pågående runda. En delad ruta har försäkringen på en hand, så summan per ruta är handens tal | En egen lista i kvittot |

## 3. Regler i urvalet

- **Före bokföringen** skrivs `insuranceReturn` aldrig av. Beloppet säger att dealern har blackjack.
- **En annan spelares svar** fäller läget på två ställen: en ruta i `me.insurance` som inte är spelarens, och en hand med `insured` medan `round.phase` är `insurance`. Spelbordet skickar inget av det i dag. Ett svar utanför `me` läses aldrig.
- **Fel form** fäller läget, som för alla andra fält.

## 4. Två versioner samtidigt

Webben rullas ut vid merge och spelservern för hand efteråt.

| Möte | Vad som händer |
|---|---|
| Ny webb, gammal spelserver | Fälten saknas, också som nycklar. Klienten gör som i dag |
| Gammal webb, ny spelserver | Tolken skriver bara av fälten i sin egen lista. Ett okänt fält fäller inget, och alla gamla fält har samma värde |

## 5. Prov

I `spel/blackjack/prov/lage.test.ts`, mot lägen ur den riktiga koordinatorn. Alla ses falla en gång.

| Prov | Fäller |
|---|---|
| Läget säger om det finns något att ångra | Ett fält som inte skrivs av eller inte prövas |
| Mitt svar står i mitt läge medan de andra väntar | Fel belopp, samma ruta två gånger, nej som försvinner |
| En annan spelares svar når mig aldrig | En främmande ruta, och ett svar på handen före tiden |
| Kvittot säger vad försäkringen gav för varje hand | Beloppet före bokföringen |
| Webben och spelservern rullas ut var för sig | Ett nytt fält som krävs, eller som ändrar ett gammalt. Båda hållen |

Vandringen genom varje fält i samma fil får också med de tre nya.

## 6. Nästa leverans

- **Spelbordet** (`snapshot` i `koordinator.ts`): `kanAngra` är sant i fasen `bets` när spelarens `history` inte är tom. `insurance` är halva insatsen per egen hand när svaret är ja, och summan ska vara precis reservationen. Bara i rundans fas `insurance`.
- **Kärnan** (`settle` i `runda.ts`): `insuranceReturn` på varje hand, 0 utan försäkring. Då står regeln på samma ställe som `result`.
- **Klienten** slutar minnas *Rensa*, visar försäkringen ur `me.insurance`, och tar bort sin regel om tre gånger beloppet. Ett kvitto som sparades före utrullningen saknar `insuranceReturn` tills spelarens nästa runda är bokförd. Nästa plan säger vad som visas då.
