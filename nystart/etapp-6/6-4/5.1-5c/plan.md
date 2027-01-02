# 5.1-5c: hand 3 och 4

Sista raden i [plan 5.1](../../../etapp-5/plan-5-1.md), avsnitt 6. Spelet delar redan till fyra händer, och servern avgör allt. Listan har nu rörelser för givar, delningar och vägar hem i hand 3 och 4. Här stryks reglerna på vår sida som säger att de saknas, och klienten frågar efter rätt delning. Inget utfall, saldo eller tid ändras, och databasen rörs inte.

## Filer

| Fil | Vad |
|---|---|
| `innehall/rorelsescheman/format.ts` | `Klippmal` får det frivilliga fältet `franHand` |
| `spel/blackjack/klient/moment.ts` | En delning säger källhanden när den inte är handen närmast före |
| `visning/klippvaljare/valjare.ts` | Källhanden står sist i nyckeln, bara när den finns |
| `spel/blackjack/prov/tackning.ts`, `provrundor.ts` | Reserven tar bara marker, försäkringsmarker och en delning från en annan hand. Ny runda: hand 1 delas två gånger |
| `innehall/rorelser/vagar.ts`, `rakna-fram.ts` | `starKvar` och skälet `star-kvar` stryks. Hand 3 och 4 får samma vägar som hand 1 och 2 |
| `ytor/studio/texter/bestall.ts`, `bestall-klipp.ts` | Meningen om `star-kvar` stryks, och `vagarna` får inte längre handen |
| `innehall/rorelsescheman/kontroll.ts`, studions två `indata.ts` | Ett schema, ett val och en beställning med `franHand` nekas tills databasen har ett fält för den |
| `ytor/studio/app/(studion)/4-gra-studio/kortval.ts` | `HANDERNA` är fyra. `ovrigaRutor`: delningen visas vid handen som den skapar, annars står 21 delningar i en rad. `korten.tsx` använder den |
| `ytor/studio/app/(studion)/3-rorelser/leden.ts` | En delning tar handens andra kort från handen närmast före, också till hand 3 och 4 |
| `ytor/studio/spelplan.ts` | Samma regel för ett eget filmklipp: det andra kortet lämnar handen närmast före |
| Proven bredvid, `prov/klick/startat/studion/klicka-kort.ts` | Nedan |
| `LAS-MIG.md` i mapparna, `KARTA.md`, `plan-5-1.md`, `PLAN-5.md` | Det som sade att hand 3 och 4 saknas |

## Dörrar

`exports` och `granser.json` är oförändrade.

```ts
// innehall/rorelsescheman/format.ts
export type Klippmal = {
  readonly plats?: number; readonly hand?: number; readonly kort?: number; readonly riktning?: 'ut' | 'in';
  /** 1 till 3, bara på en delning från en annan hand än den närmast före. */
  readonly franHand?: number;
};
// innehall/rorelser/vagar.ts: starKvar borta, och fältet hand i Hal
export type Skal = 'gar-inte-att-gora' | 'ingen-kalla' | 'nar-inte' | 'sparen-saknas' | 'saker-pa-bordet' | 'kommer-senare';
// ytor/studio, kortval.ts
export const HANDERNA: readonly [1, 2, 3, 4];
```

## Val

- **Delas hand 1 när hand 2 finns blir steget en lucka.** Schemat har inga rader med källhand än, så reservtrappan flyttar kortet på samma tid och till samma plats, utan dealerns rörelse. Förut valdes rörelsen från hand 2. Det syns i studion: vid spelbordet väljs ingen delning än, se Lämnas.
- **På kartan och i steg 4** är en delning alltid den från handen närmast före. De andra har ingen ruta.
- **Före en delning har varje tidigare hand två kort,** som i spelet: båda händerna får sitt andra kort direkt efter varje delning.

## Prov

1. Nyckeln är ordagrant som förut för varje mål utan källhand, och en delning från hand 1 och en från hand 2 får aldrig varandras klipp.
2. En delning från en annan hand än den närmaste: momentet säger källan, kortet tas ur rätt hand, och steget saknar klipp.
3. Fyra händer på två grannplatser, också i scenspelaren med docka och film: samma kort, tider och utfall med och utan klipp, och inget klipp gör en delning från fel hand.
4. En utebliven första bild: bordet, korten och tiderna är desamma.
5. Täckningen: hela rundor med hand 3 och 4 på listan och på standardschemat, utan andra luckor än de tre som reserven får ta.
6. Räkna fram och vägarna för hand 3 och 4, på påhittade rörelser.
7. Steg 4: rutorna för alla fyra händer, leden för delningen, och ett steg i klickprovet där hand 4 väljs i 390 och 320 punkter.

## Lämnas

- Källhanden i databasen och schemarader för de andra delningarna (`5.1-5c-dorrar`). Till dess gäller trappan där.
- **Vid spelbordet gör dealern ingen delning,** inte heller den till hand 2. `dela` står i `BYTER_KORT` i `spel/blackjack/klient/scenplanen.ts`, tillsammans med `titta` och `vand-kort`, tills den bakade filen säger i vilken ruta kortet byts. Kortet byts på sin tid. Ingen leverans har det än.
