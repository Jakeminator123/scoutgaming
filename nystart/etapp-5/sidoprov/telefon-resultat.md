# Telefonprovet på riktiga telefoner

Resultat som ägaren har kört själv och klistrat in. Kompletterar `filmprov.md`, som bara är mätt i Edge på datorn.

## iPhone, Safari, iOS 18.7, 29 december 2026 (wifi)

### Film, hel bild (1920 × 2160, ritad i 780 × 438)

| Mått | Utfall | Gräns | Dom |
|---|---|---|---|
| Första bilden | 3,7 s | 3 s | Faller |
| Tappade bildrutor | 4 av 473 (0,8 %) | 2 % | Klarar |
| Längsta paus mellan klipp | 100 ms, mitten 100 ms av 9 skarvar | 200 ms | Klarar |
| Genomskinlig | ja, hörnet 0 av 255, dealern 190 | ja | Klarar |
| Fick starta själv | ja, `play()` nekades aldrig | ja | Klarar |
| Längsta stopp inne i ett klipp | 186 ms (ett, efter 1,9 s) | – | – |
| Skärmen | 58,8 bilder/s, sämsta 5 % över 17 ms | – | – |
| Webbläsarens egna tappade | 0 + 0 | – | – |

Grafik: Apple GPU. Skärm 390 × 699, täthet 3. Nästa klipp klart efter högst 62 ms, ställs fram 750 ms före skarven.

Vad det betyder:
- Film med mask blir genomskinlig i Safari på iPhone, och filmen får starta utan tryck. Det var den största risken i scenytan.
- Skarven är 100 ms på varje byte (42 ms på datorn). Det är jämnt och under gränsen, men syns som ett hack på två bildrutor. Värt att prova ett annat tal för hur tidigt nästa klipp ställs fram.
- Det enda som faller är första bilden, 3,7 s, och det i det största formatet. *Hel bild* ligger över gränsen på 8 704 makroblock och var väntad att falla; den spelades ändå.

Saknas än: *Utsnitt* och *Stående* (de format som ska användas), de två 3D-proven, strömsparläge, och en enkel Android.

## Datorn, Chrome, 29 december 2026 (före omstarten)

Ogiltigt. Sidan låg i bakgrunden, och Chrome ritade utan grafikkortet (`Microsoft Basic Render Driver`): 7,2 bilder/s och 70 % tappade rutor i *Utsnitt*.
