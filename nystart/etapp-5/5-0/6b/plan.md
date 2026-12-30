# 5.0 PR 6b: dialog, rullista och kvitto

**Slutsats:** utseendet får fyra saker: en fråga innan något händer (dialog), ett kvitto när det har hänt, en rullista och en tipstext. De syns i visningen där de gör nytta: chefen pausar ett spel, och bolaget lämnar *Nytt spel* utan att publicera. Tre delar, omkring 1 000 rader med prov (skattat).

**Kopplingen mellan scen och bolag får inget nytt steg.** Steg 5 och *Nytt spel* har samma val som i 6a, och *Publicera* är fortfarande ett tryck. Regeln skrivs in i utseendets `LAS-MIG.md`: *en scen, dealer, bakgrund eller ett bord väljs på bild, aldrig i en rullista*. Då kan de gamla listorna inte komma tillbaka den vägen.

## 1. Innehåll

| Fil i `visning/utseende/` | Vad | Rader (skattat) |
|---|---|---:|
| `dialog.tsx` | `Dialog`: rubrik, rad, innehåll och knappar. Nederst på telefon, mitt på sidan på dator. `Bekrafta`: frågan, följden rad för rad och två knappar | 140 |
| `dialoglage.ts` | När dialogen får stängas. Ren | 25 |
| `kvitto.tsx`, `kvittolista.ts` | Kort besked nederst. Gick det bra försvinner det efter 5 sekunder, men väntar medan man pekar på det eller har fokus i det. Ett fel ligger kvar tills man stänger det. Listan är ren | 130 |
| `rullista.tsx` | Ett val av fem eller fler, eller ett filter. Samma etikett, hjälp och fel som `Falt` | 100 |
| `tipstext.tsx` | Kort text vid pekare och fokus. Syns inte vid tryck på telefon, så inget viktigt får stå bara där | 35 |
| `stil.css`, `ord.ts`, `ikoner.ts`, `index.ts`, `LAS-MIG.md` | Två rörelser in, ingen ut. Det markerade i rullistan får ram med tvingade färger. Orden *Avbryt* och *Stäng* på båda språken. Tre ikoner. Meningen om att ingen använder Radix än stryks | 60 |

| Fil i `ytor/webb/` | Vad | Rader (skattat) |
|---|---|---:|
| `delar/osparat.ts` | Frågar en gång när man lämnar något osparat: vid en länk, vid utloggning och när fliken stängs | 95 |
| `app/visning/layout.tsx` | Platsen för kvitton, runt alla sidor i visningen | 5 |
| `app/visning/chef/spelkort.tsx`, `spelurval.ts`, `texter/visning/chef.ts` | *Pausa* frågar först, sedan kvitto. *Öppna* ger bara kvitto. Rullistan *Visa spel hos*, med *Alla bolag* förvalt | 95 |
| `app/visning/studio/karta.tsx` | Klippets namn som tipstext på rutorna | 10 |
| `app/visning/nytt-spel/formular.tsx`, `spelval.ts`, `texter/visning/nytt-spel.ts` | *Lämna utan att publicera?* när något är ändrat | 60 |
| `LAS-MIG.md` | `osparat.ts`, och hur en sida använder den | 10 |
| Prov, avsnitt 4 | | 235 |

**Regler för byggarna**

- `dialog.tsx`, `kvitto.tsx`, `rullista.tsx` och `tipstext.tsx` börjar med `'use client'`. Annars faller varje serversida som läser `.`.
- **Fokus tillbaka:** Radix lämnar bara tillbaka fokus till sin egen utlösare (läst i 1.3.8). Vår dialog öppnas med `oppen`, så den minns själv vad som hade fokus och ger tillbaka det i `onCloseAutoFocus`.
- `Bekrafta` börjar på *Avbryt*. Medan `arbetar` är sant går den inte att stänga: inte med Escape, inte bredvid och inte med *Avbryt*. Ett fel visas ovanför knapparna, och en lång text rullar medan knapparna ligger kvar.
- `fara` är bara för det som inte går att ångra. Att pausa går att ångra, så den knappen är `primar`.
- Kvittot får inte täcka en fylld knapp i 390 px och tar hänsyn till telefonens nederkant. Det läses upp en gång: `aria-live` på *Väntar på dig* tas bort.
- Bakgrunden bakom dialogen är `bg-bakgrund/80`. `farger.test.ts` fäller en egen färg.
- `osparat.ts` ritar inget. Sidan visar frågan med `Bekrafta`, i stället för gamla portalens ruta från webbläsaren. När fliken stängs, eller sidan laddas om, frågar webbläsaren själv: där går det inte att visa en egen.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Tabell och Flikar | En egen liten PR, 6c. Se *Till ledaren* |
| Mätare, Av och på | Den PR som först behöver dem |
| Sidopanel (spelaren under Konton) | 5.3 PR 5, som ett val på `Dialog` |
| Webbläsarens bakåtknapp när sidan öppnades utan omladdning | 5.3 PR 3a. Visningens länkar till *Nytt spel* laddar om sidan, så där frågar webbläsaren |
| Dialogens tre prov i en riktig webbläsare | PR 2b, som startar webben i `prov/klick` |

**Går det mot 1 500 rader** stryks tipstexten först, sedan rullistans hjälp och fel.

## 2. Det ägaren ser

`npm ci`, sedan `npm run dev --workspace @scout/ytor-webb -- --port 4400`, och öppna `http://localhost:4400/visning`. För en telefon på samma nät: `npm run bygg --workspace @scout/ytor-webb`, sedan `npm exec --workspace @scout/ytor-webb -- next start --port 4400`.

| Sida | Tryck på | Då händer |
|---|---|---|
| `/visning/chef` | *Pausa* | *Pausa Salongen?* med följden: spelet försvinner ur lobbyn, den som är mitt i en hand får spela klart, och det går att öppna igen. *Avbryt* eller *Pausa spelet*. Sedan kvittot *Salongen är pausat* |
| `/visning/chef` | *Öppna*, eller *Öppna alla* | Bara kvittot |
| `/visning/chef` | *Visa spel hos* | Bara det bolagets spel. Talen överst och *Väntar på dig* gäller alltid alla |
| `/visning/nytt-spel` | Byt namnet, tryck på *Till start* | *Lämna utan att publicera?* med *Stanna kvar* eller *Lämna*. Har man inte ändrat något kommer ingen fråga |

## 3. Dörrar

Nytt i `.` hos `@scout/visning-utseende`. `exports` ändras inte.

```ts
export function Dialog(p: { oppen: boolean; onStang: () => void; rubrik: string; rad?: ReactNode; children?: ReactNode; knappar?: ReactNode; arbetar?: boolean; sprak?: Sprak });
export function Bekrafta(p: {
  oppen: boolean; rubrik: string; foljder?: readonly string[]; children?: ReactNode;
  knapp: string; avbryt?: string;                 // avbryt är annars Avbryt
  slag?: 'primar' | 'fara';                       // annars primar
  arbetar?: boolean; stoppad?: boolean; fel?: string; // stoppad: knappen är avstängd, till exempel vid ett hinder
  onJa: () => void; onAvbryt: () => void; sprak?: Sprak;
});
export type Kvittoval = { ton?: 'godkant' | 'fel'; text: string; rad?: string }; // annars godkant
export function Kvittoplats(p: { children: ReactNode; sprak?: Sprak });          // en per app, i layouten
export function useKvitto(): (kvitto: Kvittoval) => void;                        // kastar utanför Kvittoplats
export type Rullval<T extends string> = { varde: T; namn: string; rad?: string; avstangd?: boolean };
export function Rullista<T extends string>(p: { etikett: string; val: readonly Rullval<T>[]; valt: T | null; onByt: (varde: T) => void; tomt?: string; hjalp?: ReactNode; fel?: ReactNode; className?: string }); // ett varde får inte vara tomt
export function Tipstext(p: { text: string; children: ReactElement });
// dialoglage.ts och kvittolista.ts, inne i paketet
export function stangning(arbetar: boolean, onStang: () => void): { onOpenChange(oppen: boolean): void; onEscapeKeyDown(h: { preventDefault(): void }): void; onInteractOutside(h: { preventDefault(): void }): void };
export type Kvittorad = Required<Pick<Kvittoval, 'ton' | 'text'>> & { id: number; rad?: string; tid: number | null }; // null: ligger kvar
export function laggTill(lista: readonly Kvittorad[], nytt: Kvittoval, id: number): readonly Kvittorad[];              // högst tre, och ett fel trängs aldrig ut av ett godkänt
```

Nytt i webben. `osparat.ts` lever kvar när visningen stryks:

```ts
// delar/osparat.ts
export type Vakt = { provaLamna(vidare: () => void): boolean; lamna(): void; stanna(): void; slapp(): void; aterstall(): void; foreStangning(h: Pick<BeforeUnloadEvent, 'preventDefault' | 'returnValue'>): void };
export function skapaVakt(p: { arAndrat: () => boolean; onFraga: (fragar: boolean) => void }): Vakt;
export function lamnarSidan(klick: { button: number; defaultPrevented: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }, lank: { href: string; target: string; download: string }, har: string): boolean;
export function useOsparat(andrat: boolean): Pick<Vakt, 'provaLamna' | 'lamna' | 'stanna' | 'slapp'> & { fragar: boolean }; // slapp: före sidans egen växling
// app/visning/chef/spelurval.ts och nytt-spel/spelval.ts
export function spelHos(spel: readonly Exempelspel[], bolag: string | 'alla'): readonly Exempelspel[];
export function andrat(val: Spelval, sparat: Spelval): boolean; // sparat: förvalen, eller det som senast publicerades
```

## 4. Prov

| Flyttas ur gamla scoutgaming | Fall | Till |
|---|---:|---|
| `partner-navigation-guard` | 1, delat på 3 | `ytor/webb/delar/prov/osparat.test.ts` |
| `portal-form`: låst medan något pågår | 2 av 5, den del som går att räkna ut | `visning/utseende/prov/dialoglage.test.ts` |

`portal-form` prövar i övrigt gamla klasser och uppmärkning. Det beteendet provas i webbläsaren nedan.

| Nytt prov | Fall | Fäller |
|---|---:|---|
| `osparat.test.ts`, utöver de flyttade | 3 | Ett klick med Ctrl, i ny flik eller inom samma sida ger en fråga. *Stanna kvar* går ändå vidare. `slapp()` släpper inte |
| `dialoglage.test.ts` | 2 | Escape eller ett tryck bredvid stänger medan något pågår. `onStang` anropas inte, eller två gånger, när inget pågår |
| `kvittolista.test.ts` | 3 | Ett fel försvinner av sig självt. Fler än tre ligger kvar. Ett fel trängs ut av ett godkänt |
| `farger.test.ts` | 1 | Det markerade i rullistan saknar ram med tvingade färger |
| `spelurval.test.ts`, `spelval.test.ts` | 1 + 2 | Filtret tappar ett spel. Orörda förval räknas som ändrade, eller ett nytt namn gör det inte |

Kontrasten provas redan för alla färger på alla ytor. `visning.test.ts` och `texter.test.ts` läser de nya filerna av sig själva.

**I webbläsaren, i slutkontrollen** (390, 320 och 1366 px, på den byggda sidan):

- Bara tangentbord: dialogen börjar på *Avbryt*, Tab stannar i den, Escape stänger, och fokus är tillbaka på samma knapp.
- Rullistan går att välja i med piltangenter.
- En lång bekräftelse rullar i 390 × 640, och knapparna syns.
- Tvingade färger och 200 procent text. Konsolen är tom.
- *Till start* frågar en gång, också fast länken är Nexts egen.

`npm run kontroll` och `npm run bygg` ska vara gröna.

## 5. Beroenden, gränser och till ledaren

Inga nya beroenden: Radix kom med F2. `package.json`, `package-lock.json` och `granser.json` ändras inte.

**Till ledaren**

1. **Tabell och Flikar har ingen ägare.** Förplanen lade dem i 6a, som sköt dem vidare. 5.3 PR 1 och 5.2 PR 5 räknar med tabellen och 5.1 PR 3b med flikarna. Förslag: en liten PR 6c direkt efter, omkring 250 rader (skattat). 6a växte från 1 480 till 2 177 rader, så de läggs inte här.
2. Kan dialogens tre fall ur `portal-form-browser` läggas i 5.0 PR 2b? De fäller fel fokus, som inget prov utan webbläsare ser.
3. Följden vid paus, att en påbörjad hand spelas klart, är förplan 5.3:s regel för ett borttaget bolag. Stäm av den mot etapp 4 innan den riktiga sidan byggs i 5.3 PR 6.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `utseende` | `visning/utseende/` | Inget. **Skriver först av allt** signaturerna i avsnitt 3 och raderna i `index.ts`, med enkla komponenter som fungerar. Gör dem sedan färdiga |
| `chef` | `ytor/webb/app/visning/layout.tsx`, `app/visning/chef/`, `app/visning/studio/karta.tsx`, `texter/visning/chef.ts` | Läser `utseende`s dörr. Börjar med `spelurval.ts` och texterna |
| `osparat` | `ytor/webb/delar/osparat.ts`, `delar/prov/`, `app/visning/nytt-spel/`, `texter/visning/nytt-spel.ts`, `ytor/webb/LAS-MIG.md` | Läser `Bekrafta`. Börjar med `osparat.ts` och dess prov |

Ändras en signatur skriver delen det i sitt kvitto. Ingen kör `npm install`.
