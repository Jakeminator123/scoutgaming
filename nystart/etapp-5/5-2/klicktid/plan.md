# Klickprovens tid

**Slutsats:** jobbet `klick-sidan-4` tog 228 av sina 300 sekunder, och provsteget 206 av körarens 240. Spelarens startfil blir två, sidans klickjobb blir fem, och den grå studions långa flöde blir två fall. Inget i produktens kod ändras, inget tak höjs och inget fall stryks. CI är den första riktiga mätningen.

## 1. Spelarens startfil

| Fil | Fall | Summa i CI före delningen | Provsteget, räknat med 56 s för starten |
|---|---:|---:|---:|
| `spelaren.test.ts`: lobbyn, registreringen, vem som når bordet, sidoinsatsen, *Ångra*, dealern, bakgrund och bord, stängningen | 21 | 76 s | 132 s |
| `spelarens-rundor.test.ts` (ny): en annans runda, en hel hand, historiken och profilen, bolagets rapport | 4 | 78 s | 134 s |

- **Det som hör ihop stannar ihop:** historiken läser handen som *två spelare och en hel hand* vann. Rapporten räknar händerna i båda rundorna. Utan medspelarens runda hade bolagets resultat blivit noll, och ett fel tecken eller en saknad hand hade synts sämre.
- **De andra är fria:** sidoinsatsen och *Ångra* har egna konton och lämnar bordet tomt. Valet av bakgrund och bord ligger kvar efter dealerns fall, som lägger ut *Dealerbordet*.
- **Den nya filen** har egna portar, 4590 till 4614, och lägger ut spelen före sitt första fall. Stängningen prövas bara i `spelaren.test.ts`, som förut i en av filerna.

## 2. Jobben

Sidans jobb går från `--del 1/4` till `4/4` till `--del 1/5` till `5/5`. Reglerna för delar finns redan i `verktyg/ci.test.ts`, och en ny provfil får ett jobb av sig själv. De tre startfilerna står intill varandra i bokstavsordning och hamnar i jobb 3, 4 och 5.

Ny regel i `verktyg/ci.test.ts`: startfilerna letas upp i mappen, var och en ska ha precis ett jobb, och de ska vara fem. Den gamla regeln såg bara startfiler som redan hade ett jobb.

## 3. Den grå studion

Fallet tog 39,6 sekunder, mot högst 30. Det första fallet gör valen, och det andra fortsätter i samma fönster: nästa steg, länken, omladdningen och det andra kontot.

**Avviker från uppdraget:** delningen ligger före *Nästa: Lägg ut*, inte där det första fönstret stängs. Där blev delarna 28 och 8 sekunder på den egna datorn, alltså omkring 31 i CI. Nu är de i snitt 35 och 65 procent i tre körningar, alltså omkring 14 och 26 sekunder i CI. Fönstret lämnas över, för fliken minns valen och just det prövas.

## 4. Prov

- `assert`-raderna är desamma före och efter: 142 hos spelaren, och 44 i den grå studion plus en som säger om det första fallet inte blev klart.
- Fallen: 25 blir 21 och 4, med samma namn. Den grå studions 6 blir 7.
- Reglerna bryts med flit: ett struket jobb, en startfil utan jobb, en borttagen startfil och ett fall utan rad.

## 5. Kvar

Rätta raderna i `prov/klick/LAS-MIG.md` efter första körningen i CI.
