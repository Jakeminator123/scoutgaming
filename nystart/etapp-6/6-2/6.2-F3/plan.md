# 6.2-F3: lasAnvandning, vilka spel som använder en scenversion

**Slutsats:** en ny dörr i `grund/publicering`, på databasfunktionen `publish.older_versions_in_use` ur fil 064. Ingen databasfil, inget beroende, inget i `ytor/`. Det är förarbetet till 6.3-2, 6.2-4 och 6.7-10. Inget syns på skärmen.

## 1. Dörren

```ts
// @scout/grund-publicering. Läser bara. Rollen studio, och bara Scout
lasAnvandning(tx, aktor, scenversioner: readonly { sceneId: string; sceneVersion: number }[]): Promise<readonly Spelanvandning[]>;

type Spelanvandning = {
  bolag: { id: string; slug: string; namn: string };
  spel: Spel;
  versioner: readonly { version: number; sceneId: string; sceneVersion: number; visas: boolean }[];
};
```

## 2. Avgöranden

1. **`visas` skiljer på nu och klart.** Sant när spelet visar versionen, också pausat eller som utkast. Falskt när ett bord eller en oavgjord runda bara spelar den klart.
2. **Ett bolag får alltid nej, också om sina egna spel.** Frågan gäller alla bolag. Svaret säger aldrig något om bord, spelare eller pengar.
3. **Ett tomt svar betyder alltid att inget spel använder den.** En scenversion som inte finns ger `saknas` och fel form ger `ogiltigt`, eftersom svaret får avgöra om en fil raderas.
4. **Ett borttaget spel är med medan en runda är oavgjord.** Rundan visar fortfarande dealern.
5. **Dörren tar inga bolagslås.** Den som raderar läser den i en läsande transaktion, låser bolagen i svaret och läser den en gång till.

## 3. Prov

`prov/anvandning.test.ts` (ny): spelen i alla bolag, äldre version vid ett bord och i en oavgjord runda, borttaget spel, bolagens gräns och felen. Behörighetsraden står i `prov/rader/anvandning.ts`.

## 4. Lämnas

| Vad | Till |
|---|---|
| Vilka bolag som kan välja en viss scen. Dörren svarar bara om spel | Före 6.2-4 och 6.7-10 |
