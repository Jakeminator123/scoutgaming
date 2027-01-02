// Tjänsternas fråga vid start: är de versioner jag behöver körda, och från samma text? Den installerar aldrig något.
import { Lagringsfel } from './fel.ts';
import type { Fragare } from './typer.ts';

/**
 * Kontrollsumman för varje fil i schema/. Den står här och läses inte från disken, eftersom webben byggs till ett paket
 * utan SQL-filerna. En ny fil får en ny rad här, och provet säger vilken summa som gäller. Raden för en körd fil ändras
 * aldrig, inte heller baslinjens: provet faller om filens text ändras.
 */
export const SUMMOR: Readonly<Record<number, string>> = {
  // ==== Steg 1: baslinjen (001 till 009) ====
  1: 'a3f075dd117fa5aaf2a01a61844ee4a4fc99f91a71c046f95c96c6d2864258cc',
  2: '888ec0001add0dc5cf38e7ef9860d2d5f8849a888f7bed8d7b48755a2045765e',
  3: '8367350d671a1f6ddb190260785cdaec56c677cc8d471adcb167a72163a1f65d',

  // ==== Steg 3: plånboken (010 till 019) ====
  10: '43791d9f189e203679d31db0b8ba4ca716dcb6a988bdbb18b2b02dbcc0fe10e9',
  11: '450afef72366f0eff941f53fedcb9008e461cc31ebaa797cc6e1b87755acd91e',
  // ==== Steg 5: publicering och filer (030 till 039) ====
  30: '00f8723852b9aeb07e5d383744e0cecc58a7ecb4e994555f16177ac73270ea70',
  31: '3893d6c07ac4bd8d6ffc79baf5f551c1fd5625bc7ba8399a45057bca8d279b0c',
  32: 'f39f116035930326223fe7cfbaa28ee855512b8af39e57502d6e8c098cf59cb0',
  33: 'c1f69b39e0dceb20d23f090d027ee1219515aac55fbe428631393740f107101b',

  // ==== Steg 6: spelbordet (040 till 049) ====
  40: '7e4e0dcb8758d788d0b1838ef9d9d318b3c638ab15831652612b13a492bc798c',

  // ==== Etapp 5: scenytan (060) ====
  60: '5c317fcb5bfffb49c2e4aff85d8390fcf536794dd1eb51b84eb71fd26a496d5b',

  // ==== Etapp 6: beställningen (061) ====
  61: 'dae0503098fa54c305c3bed98bb4b80da60b34707d0a0a38f4c70877e044e4e3',

  // ==== Etapp 6: personen (062) ====
  62: '6b5c24550d9686a671dc467d28cd08d429d1b02a2b6033ff37806581fba1e0df',

  // ==== Etapp 6: studion (063) ====
  63: 'f0dfbc8cc4dd95dd930f7eac982fb63a1e53a04b5162c16c538789a4e7991472',

  // ==== Etapp 6: klippval (064) ====
  64: 'a836cadddddfe176c8eeab5be3a3a4f6a252c668ad86373be5ad93b7ea7cbafe',

  // ==== Etapp 6: ankarbilder (065) ====
  65: '19c4d83c5b7ba5c3cfe06d3c6cc34502ad384293e0d8d8ee24f3158a9a95bb98',

  // ==== Etapp 6: raderingens spärr (066) ====
  66: '2172a119fe33262d46c390973d208d59c9b1b518c4b91e8cf4ea94d3140ba144',

  // ==== Etapp 6: dealerns filslag (067) ====
  67: 'd07d833f976491c4f0eaeadc134bd2a4a2527cd53ef32bbe709bee9afae3c4c1',

  // ==== Etapp 6: raderingens spel (068) ====
  68: '18a64851ef7a084551609a5a6193dccc0225eafd6c5697208e72d24ead82b718',

  // ==== Etapp 6: tagningar (069) ====
  69: '3396191fd78de7dbf4d97cf70131618d219f747eabf196a682617bcde599db8a',

  // ==== Etapp 6: dockbyggen (070) ====
  70: '027e01b75bdba246f68fc3c3bc39daaf36041f6e4a56280e40eebd463ff6dbc0',

  // ==== Etapp 6: raderingens utkast (071) ====
  71: 'e49b432a22929ce3b88219b7d630662d60e69140114e32351c51812910cac088',

  // ==== Etapp 6: scenens senaste sparning (072) ====
  72: 'c443ce96b3ab4526aeb960a771074ae3fe712d27a083f5374014875790610992',

  // ==== Etapp 6: biblioteket (073) ====
  73: '965e358d66b3dc2dc518d837238c08e2d32258ef52299e02324d68cfb62a8fdc',

  // ==== Etapp 6: bibliotekets namn (074) ====
  74: 'cc3023278bc1f6379cf5a6a0fe9c25bb7ad6a88601b77e666539efcff6347cf1',

  // ==== Etapp 7: bordets senaste insats (075) ====
  75: '55753fa465107b7ace806b6206f1c514e188e0900a98861060b0695e45cad64c',

  // ==== Etapp 6: glömskans kö (076) ====
  76: 'ad75688bf3be1eb8d73741510904395a738b425121da049d5e0ea6e47bf1de4f',
  // ==== Etapp 6: källhanden (077) ====
  77: '3914e0e9ffbb0d34fcead1fb404d72820e7644dcb3c94230928517593e9590ad',
};

const lista = (nummer: readonly number[]): string => nummer.map((ett) => String(ett).padStart(3, '0')).join(', ');

/**
 * Tjänstens krav vid start. Namnger de versioner som saknas och de som kördes från en annan text än den som tjänsten är
 * byggd med, med koden saknar_schema. Installerar aldrig något.
 */
export async function kravSchema(fragare: Fragare, versioner: readonly number[]): Promise<void> {
  if (versioner.length === 0 || versioner.some((nummer) => !Object.hasOwn(SUMMOR, nummer))) {
    throw new RangeError('Kravet ska nämna minst en version, och varje version ska ha en rad i SUMMOR.');
  }
  // Frågan om tabellen finns ställs först. En saknad tabell hade annars fällt anroparens transaktion.
  const [tabell] = (
    await fragare.query<{ finns: boolean }>(
      `SELECT EXISTS (SELECT FROM pg_catalog.pg_class t JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = 'ops' AND t.relname = 'schema_migrations') AS finns`,
    )
  ).rows;
  const rader = tabell?.finns
    ? (await fragare.query<{ version: number; checksum: string }>('SELECT version, checksum FROM ops.schema_migrations')).rows
    : [];
  const korda = new Map(rader.map(({ version, checksum }) => [version, checksum]));
  const kravda = [...new Set(versioner)].sort((a, b) => a - b);
  const saknas = kravda.filter((nummer) => !korda.has(nummer));
  const andrade = kravda.filter((nummer) => korda.has(nummer) && korda.get(nummer) !== SUMMOR[nummer]);
  if (saknas.length === 0 && andrade.length === 0) return;
  const fel = new Lagringsfel('saknar_schema');
  fel.message = [
    ...(saknas.length > 0 ? [`Schemat saknar version ${lista(saknas)}. Kör installationen.`] : []),
    ...(andrade.length > 0 ? [`Schemat har en annan text i version ${lista(andrade)} än den som tjänsten är byggd med.`] : []),
  ].join(' ');
  throw fel;
}
