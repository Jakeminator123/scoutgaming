# Scenen i 3D

Kameran, ljuset, bordet, dealern och korten, ritade med three.js. Spelaren och studion ska använda samma scen. Än så länge finns bara beroendena här: mappen har ingen kod, och `exports` är tom så att ingen annan mapp når något.

- `three` och `@types/three` har alltid samma version. Höj dem tillsammans, i en egen PR.
- Versionen är 0.180.0, samma som dockan, riggen och den grå studion är byggda med. En nyare version kan ändra ljus, färg och skuggor, så jämför bilden före och efter.
- `meshoptimizer` packar upp den lätta dockan. Importera avkodaren ur `meshoptimizer/decoder`, så att packaren inte följer med till spelaren.
- `@gltf-transform/*` och `sharp` är till för verktygen som gör dockan lätt och är utvecklingsberoenden. Använd dem aldrig i scenens kod. De flyttar till `innehall/dockor` när `latt.ts` skrivs där. Ta då bort raderna här, om inget prov här använder dem.
- Mappen läser varken `spel` eller `visning/utseende`. Färger skickas in.
