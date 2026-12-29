import assert from 'node:assert/strict';
import test from 'node:test';
import { filerUtanProv, kravHelKorning, raknaTap } from './tap.ts';

const TAP = '# tests 4\n# suites 0\n# pass 4\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 5\n';

test('bara en hel körning räknas', () => {
  const hel = { tests: 4, pass: 4, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
  assert.deepEqual(kravHelKorning(raknaTap(TAP)), hel);
  assert.deepEqual(kravHelKorning(raknaTap(TAP.replaceAll('\n', '\r\n'))), hel);
});

test('överhoppat, todo, avbrutet, rött, noll prov och en trasig rapport är fel', () => {
  const tre = TAP.replace('# pass 4', '# pass 3');
  const trasiga = {
    'överhoppat': tre.replace('# skipped 0', '# skipped 1'),
    todo: tre.replace('# todo 0', '# todo 1'),
    avbrutet: tre.replace('# cancelled 0', '# cancelled 1'),
    'rött': tre.replace('# fail 0', '# fail 1'),
    'noll prov': TAP.replace('# tests 4', '# tests 0').replace('# pass 4', '# pass 0'),
    'en rad saknas': TAP.replace('# cancelled 0\n', ''),
    'tom rapport': '',
  };
  for (const [namn, tap] of Object.entries(trasiga)) {
    assert.throws(() => kravHelKorning(raknaTap(tap)), /Körningen är inte hel/, namn);
  }
  // Också när bara det egna fältet säger ifrån.
  for (const falt of ['fail', 'cancelled', 'skipped', 'todo']) {
    assert.throws(() => kravHelKorning(raknaTap(TAP.replace(`# ${falt} 0`, `# ${falt} 1`))), /inte hel/, falt);
  }
});

test('en fil utan prov känns igen på att filens namn står som ett grönt prov', () => {
  const tap = 'ok 1 - ett riktigt prov\nok 2 - grund\\\\x\\\\tom.test.ts\n    ok 1 - inre\nok 3 - spel/[bord]/tom.test.ts\n';
  assert.deepEqual(
    filerUtanProv(tap, ['grund/x/tom.test.ts', 'grund/x/full.test.ts', 'spel/[bord]/tom.test.ts']),
    ['grund/x/tom.test.ts', 'spel/[bord]/tom.test.ts'],
  );
});
