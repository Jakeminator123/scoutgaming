# Kontraktet med Sprites: bordsbilden, samtalet och glömskan

**Slutsats:** Spelservern och Sprites får sina gemensamma former, var och en med en prövare som nekar okända fält. Dealerns hjärna får se spelarnas visningsnamn, saldon, korten som har visats och en kort historik. Den får bara läsa. Servern svarar fortfarande bara på `/fraga`. Ingen databasfil, ingen skärm, inget nytt beroende och ingen ändring i `granser.json`. Leveransen står inte i förplanen: den är steg 1 av tio i införandet av dealerns samtal.

## 1. Innehåll

| Fil | Vad |
|---|---|
| `tjanster/sprites/kontrakt.ts` | De nya formerna, prövarna och konstanterna. `/fraga`, dess former och prövare är oförändrade |
| `tjanster/sprites/prov/former.ts` (ny) | Giltiga exempel, som proven ändrar i |
| `tjanster/sprites/prov/bordsbild.test.ts` (ny) | Bordsbilden och historiken |
| `tjanster/sprites/prov/samtal.test.ts` (ny) | Läsrätten, samtalet, avslaget, klockan, glömskan och minnets gränser |
| `tjanster/sprites/LAS-MIG.md` | Formerna i tabeller, vad dörren visar, och att servern inte tar emot dem än |

`package.json` har redan dörren `@scout/tjanster-sprites/kontrakt`, så den ändras inte.

## 2. Dörrar

```ts
// @scout/tjanster-sprites/kontrakt, nytt
provaBordsbild(varde: unknown): Provat<Bordsbild>;
provaSamtalsfraga(varde: unknown): Provat<Samtalsfraga>;
provaSamtalssvar(varde: unknown): Provat<Samtalssvar>;
provaAvslag(varde: unknown): Provat<Avslag>;
provaGlomHosDealer(varde: unknown): Provat<GlomHosDealer>;
provaGlomSpelaren(varde: unknown): Provat<GlomSpelaren>;
provaKlart(varde: unknown): Provat<Klart>;
lasJson<T>(text: string, storst: number, prova: (varde: unknown) => Provat<T>): Provat<T>;
liknarEpost(namn: string): boolean;
klockanSkiljer(skickad: number, nu: number): boolean;
// SPRAK, FASER, UTFALL, VALORER, FARGER, AVSLAGSORSAKER, LANGSTA_NAMN, FLEST_I_HISTORIKEN, STORSTA_BILD, KLOCKTOLERANS_MS,
// LANGSTA_RESA_MS, MINNET
```

## 3. Val som nästa leverans ska känna till

| Val | Skäl |
|---|---|
| Bolag, bord, dealer, runda och svarets id är uuid | De fyra första är uuid i databasen. En dealers korta namn kan vara en persons namn, och ryms inte |
| Spelarens referens är 64 tecken, 0–9 och a–f | Formen av en HMAC-SHA256. Kontots id har inte den formen |
| Samma spelare på två platser har samma namn, saldo och historik | Annars kan dealern inte veta vilket saldo som gäller |
| Utfallet står på handen | En delad plats kan vinna den ena handen och förlora den andra |
| Historiken får inte nämna den pågående rundan | Utfallet före visningen avslöjar det dolda kortet |
| Sittningens antal och netto räknas efter mot historiken, så länge händerna ryms där | En summa där den pågående handen är med avslöjar också utfallet. Är händerna fler än tio måste spelserverns prov visa det |
| Historiken och minnet gäller spelaren hos dealern i ett bolag. Minnets nyckel är bolag, dealer och referens | En dealer kan sitta hos flera bolag, och Scouts spelare får spela hos alla |
| Spelservern börjar om historiken och sittningen när den skickar en glömska | Sprites kan inte skilja en glömd hand från en ny |
| `skickad` är med, utöver det uppdraget räknar upp | Med den nekas en bild där ett kort ännu inte har visats, också hos avsändaren, och klockor som skiljer får en egen orsak |
| Klockan: högst 2 s före mottagarens, högst 10 s efter | En bild som dröjer på vägen, eller medan maskinen vaknar, är inte ett klockfel |
| En fråga om en äldre bild i samma runda går att besvara | Annars hinner inget svar fram vid ett livligt bord |
| Stämningen är alltid med i samtalets svar | Uppdraget räknar upp den utan undantag |
| `liknarEpost` släpps ut | Spelservern maskerar med samma regel som prövaren nekar med. `maskeraEpost` i `grund/konton` behåller domänen och räcker inte |
| Inget svar är 204 utan kropp, som för `/fraga` | Ett tyst svar behöver ingen form |

## 4. Prov

**S** ska ses falla en gång, genom ett tillfälligt brott i prövaren.

| Prov | Fall |
|---|---|
| Läsrätten | **S** Varje prövare i kontraktet räknas upp, och varje form tar emot precis sina fält och inget annat ord ur kontraktet. Svaren bär bara ord, stämning, version, runda och svarets id |
| Bordsbilden | Ett giltigt exempel per fas. **S** Sko, dolt kort, kommande kort, konto-id, e-post, riktigt namn, adress, betalning och mätdata nekas på varje nivå, med fältets plats i meningen. **S** Ett andra dealerkort före dealerns tur, och ett kort som inte har visats. Utfall före avgörandet |
| Namn och pengar | **S** Ett visningsnamn som är en e-postadress. Längden, samma tecken som `grund/konton` nekar, hela tal. **S** Olika uppgifter om samma spelare |
| Historiken | **S** Högst tio händer. **S** Den pågående rundan, i raderna och i sittningens summa |
| Samtalet | Längderna, en rad, styrtecken. Stämningarna är spelets, lästa ur `onskan.ts` |
| Avslaget, klockan, glömskan, minnet | Precis tre orsaker. Gränserna på båda sidor. De två glömskorna tar aldrig emot varandra. Minnets fält har inget saldo, och dess nyckel är glömskans fält |
| Storleken | **S** Den största giltiga bilden ryms i 32 768 byte och den största frågan i 4 096. En byte för mycket nekas |

## 5. Lämnas

| Vad | Var |
|---|---|
| Vägarna i `server.ts`, minnet på disken och svaren | Nästa leverans |
| Spelserverns bild och klient, maskeringen av namn, och raden i `granser.json` | Steget efter |
| Klipplistan, en exakt fil, tal, mun, röst och modell | Senare steg |
| Raderna i `KARTA.md`, `nystart/MALBILD.md` och `nystart/PROTOKOLL.md` som säger emot kontraktet | Till ledaren |
