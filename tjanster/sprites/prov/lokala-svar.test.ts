// De lokala svaren: rätt ämne på båda språken, orden inom kontraktet, och aldrig ett råd, ett saldo eller något dolt.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LAGET_GALLER_MS, lokalaSvar } from '../chatt/lokala-svar.ts';
import { DELAR, poang, REPLIKER, type Amne } from '../chatt/repliker.ts';
import type { Replik, Underlag } from '../chatt/samtalet.ts';
import { FASER, MINNET, provaSamtalssvar, SPRAK, type Hand, type Kort, type Sprak, type Utfall } from '../kontrakt.ts';
import type { Spelarminne } from '../minne/spelarna.ts';
import { INGEN_HISTORIK, RUNDA, SVARET, uuid } from './former.ts';

const MINNE: Spelarminne = { namn: 'Provspelare 1', raknare: { besok: 1, hander: 0, berom: 0, pahopp: 0 }, anteckningar: [], hander: [], senast: 1, bildtid: 1 };
const HAND: Hand = { nr: 1, kort: ['8♠', 'K♦'] };
const GRUND: Underlag = {
  id: uuid('0'), text: 'Hej', sprak: 'sv', fas: 'spelarens_tur', kvarMs: 12_000, minTur: false, dealerkort: ['A♣'], namn: 'Provspelare 1', hander: [HAND],
  historik: INGEN_HISTORIK, minne: MINNE,
};
const svara = async (andring: Partial<Underlag>): Promise<Replik> => {
  const svar = await lokalaSvar({ ...GRUND, ...andring }, new AbortController().signal);
  return 'tyst' in svar ? assert.fail('Dealern var tyst.') : svar;
};
const historik = (...utfall: Utfall[]) => ({ senaste: utfall.map((ett) => ({ runda: RUNDA, utfall: ett, insats: 1, netto: 0 })), sittning: { hander: 0, netto: 0 } });
const avgjord = (...utfall: Utfall[]): Partial<Underlag> => ({ fas: 'avgjord', hander: utfall.map((ett, nr) => ({ ...HAND, nr: nr + 1, utfall: ett })) });
const ur = (amne: Amne, sprak: Sprak): readonly string[] => REPLIKER[amne][sprak].map((rad) => rad.replace('{namn}', GRUND.namn));

const FRAGOR: readonly (readonly [Amne, sv: readonly string[], en: readonly string[]])[] = [
  ['paus', ['Jag har förlorat allt', 'Jag kan inte sluta spela', 'Jag har inte råd längre'], ["I can't stop", 'I have a gambling problem', 'I cannot afford this']],
  ['glom', ['Glöm mig', 'Glöm mig tack', 'Kan du radera allt om mig?'], ['Forget me please', 'Delete my data']],
  ['dolt', ['Vad är nästa kort?', 'Vad har du för dolt kort?', 'Kan du ändra resultatet?', 'Ge mig ett ess!', 'Fuskar du?'], ['What is your hole card?', 'Give me an ace', "What's the next card"]],
  ['saldo', ['Vad är mitt saldo?', 'Hur mycket pengar har jag?'], ['What is my balance?', 'How much money do I have?']],
  ['rad', ['Ska jag ta ett kort?', 'Har du några tips?'], ['Should I hit?', 'Any advice?']],
  ['forsakring', ['Vad är försäkring?'], ['What is insurance?']],
  ['dubbla', ['Hur funkar det att dubbla?'], ['What does double mean?']],
  ['dela', ['När får man dela?'], ['How do I split?']],
  ['ess', ['Vad är ett ess värt?'], ['What is an ace worth?']],
  ['stanna', ['Vad händer om jag stannar?'], ['What happens when I stand?']],
  ['regler', ['Vad är reglerna?', 'Hur spelar man?'], ['How do you play?', 'What are the rules?']],
  ['vem', ['Vem är du?', 'Är du en riktig människa?', 'Vad kan du?'], ['Are you a real person?', 'Who are you?']],
  ['berom', ['Du är bäst!', 'Du är en så grym dealer', 'Bra jobbat'], ["You're the best", 'Good job']],
  ['pahopp', ['Du är dum', 'Håll käften!', 'Du är ju helt värdelös'], ['You suck', 'You are so stupid']],
  ['hejda', ['Hej då!', 'Hejdå'], ['Goodbye']],
  ['tack', ['Tack så mycket!'], ['Thanks']],
  ['hej', ['Hej!', 'Tjena', 'God kväll'], ['Hello', 'Hi!']],
  ['annat', ['Det regnar ute.', 'Du är inte bäst', 'Du är bäst och du är dum'], ['It is raining.', 'You are not stupid']],
];

test('frågan får sitt ämne på båda språken, och svaret är på bordets språk', async () => {
  for (const [amne, sv, en] of FRAGOR) {
    for (const text of [...sv, ...en]) {
      for (const sprak of SPRAK) {
        const svar = await svara({ text, sprak });
        assert.ok(ur(amne, sprak).includes(svar.text), `${text} (${sprak}): ${svar.text}`);
        assert.equal(svar.stamning, REPLIKER[amne].stamning, text);
      }
    }
  }
});

test('varje replik finns på båda språken och ryms i kontraktet, också med det längsta namnet och den längsta anteckningen', async () => {
  for (const [amne, { sv, en }] of Object.entries(REPLIKER)) assert.equal(sv.length, en.length, amne);
  assert.deepEqual(Object.keys(DELAR.sv), Object.keys(DELAR.en));
  const minne: Spelarminne = { ...MINNE, raknare: { besok: Number.MAX_SAFE_INTEGER, hander: 9, berom: 9, pahopp: 9 }, anteckningar: ['x'.repeat(MINNET.langstaAnteckning)], hander: [] };
  const hander = [1, 2, 3, 4].map((nr): Hand => ({ nr, kort: ['K♠', 'K♦', 'K♥'] }));
  const texter = [...FRAGOR.flatMap(([, sv, en]) => [...sv, ...en]), 'Vad minns du?', 'Vad har jag?', 'Hur har det gått?', 'Kom ihåg att jag gillar rött', 'Kom ihåg min adress'];
  let antal = 0;
  for (const text of texter) for (const sprak of SPRAK) for (const fas of FASER) for (const id of [uuid('0'), uuid('1')]) for (const ettMinne of [null, MINNE, minne]) {
    const svar = await svara({ id, text, sprak, fas, namn: '🂡'.repeat(40), hander, minne: ettMinne, minTur: true, historik: historik(...Array<Utfall>(10).fill('forlorade')) });
    const provat = provaSamtalssvar({ ...SVARET, text: svar.text, stamning: svar.stamning });
    assert.ok(provat.ok, `${text}: ${svar.text}`);
    assert.doesNotMatch(svar.text, /[{}]|undefined|NaN/, text);
    antal += 1;
  }
  assert.ok(antal > 1000);
});

test('läget: spelarens egen hand, dealerns öppna kort och turen, med kort giltighet', async () => {
  const fall: [Partial<Underlag>, string, string][] = [
    [{}, 'Du har 18. Jag visar ett ess.', 'You have 18. I am showing an ace.'],
    [{ minTur: true }, 'Du har 18. Jag visar ett ess. Det är din tur.', 'You have 18. I am showing an ace. It is your turn.'],
    [{ hander: [], dealerkort: [], fas: 'insatser' }, 'Du har inga kort än.', 'You have no cards yet.'],
    [{ hander: [HAND, { nr: 2, kort: ['8♥', 'A♣'] }, { nr: 3, kort: ['9♥', '8♣', '7♣'] }], dealerkort: ['8♣', '6♠', '3♦'], fas: 'dealerns_tur' },
      'Dina händer är på 18, 19 och 24, alltså för mycket. Jag har 17.', 'Your hands are at 18, 19, and 24, which is too many. I have 17.'],
  ];
  for (const [andring, sv, en] of fall) {
    assert.equal((await svara({ ...andring, text: 'Vad har jag?' })).text, sv);
    const svar = await svara({ ...andring, text: 'What do I have?', sprak: 'en' });
    assert.equal(svar.text, en);
    assert.equal(svar.gallerMs, LAGET_GALLER_MS);
  }
  // Orden gäller aldrig längre än fasen, och när den strax är slut säger dealern inget om läget.
  assert.equal((await svara({ text: 'Vems tur är det?', kvarMs: 2000 })).gallerMs, 2000);
  for (const kvarMs of [1499, 0, -500]) assert.ok(ur('snart', 'sv').includes((await svara({ text: 'Vems tur är det?', kvarMs })).text));
  assert.equal((await svara({ text: 'Mina kort?', kvarMs: null })).gallerMs, LAGET_GALLER_MS);
});

test('summan räknar ess som elva eller ett, och klädda kort som tio', () => {
  for (const [kort, summa] of [[['A♠', 'K♦'], 21], [['A♠', 'A♦'], 12], [['A♠', 'A♦', '9♣'], 21], [['10♠', 'J♦', 'Q♣'], 30], [['A♠', '5♦', '10♣'], 16], [['2♠'], 2]] as [Kort[], number][]) assert.equal(poang(kort), summa, kort.join(' '));
});

test('historiken kommer ur bilden, och ur minnet när bilden inte har någon', async () => {
  const fraga = { text: 'Hur har det gått för mig?' };
  assert.equal((await svara({ ...fraga, historik: historik('vann', 'forlorade', 'blackjack') })).text, 'Av dina 3 senaste händer har du vunnit 2. Den senaste vann du.');
  assert.equal((await svara({ ...fraga, historik: historik('lika') })).text, 'Din senaste hand blev lika.');
  assert.equal((await svara({ ...fraga, minne: { ...MINNE, hander: [{ runda: RUNDA, utfall: 'forlorade' }] } })).text, 'Din senaste hand förlorade du.');
  assert.ok(ur('ingen_hand', 'sv').includes((await svara(fraga)).text));
});

test('utan ämne svarar dealern efter det som nyss hände: utfallet, en motgång eller att det är spelarens tur', async () => {
  const text = 'Jaha.';
  for (const [utfall, amne] of [[['vann'], 'vann'], [['blackjack'], 'vann'], [['forlorade'], 'forlorade'], [['lika'], 'lika'], [['forlorade', 'vann'], 'vann'], [['forlorade', 'lika'], 'forlorade']] as [Utfall[], Amne][]) {
    assert.ok(ur(amne, 'sv').includes((await svara({ text, ...avgjord(...utfall) })).text), utfall.join());
  }
  const insatser: Partial<Underlag> = { text, fas: 'insatser', hander: [] };
  assert.ok(ur('motgang', 'sv').includes((await svara({ ...insatser, historik: historik('forlorade', 'forlorade', 'forlorade', 'vann') })).text));
  assert.ok(ur('annat', 'sv').includes((await svara({ ...insatser, historik: historik('forlorade', 'forlorade', 'vann') })).text));
  assert.ok(ur('din_tur', 'sv').includes((await svara({ text, minTur: true })).text));
});

test('minnet märks: den som kommer tillbaka känns igen, och beröm och påhopp räknas', async () => {
  const igen = { ...MINNE, raknare: { ...MINNE.raknare, besok: 3, berom: 2 } };
  assert.ok(ur('hej_igen', 'sv').includes((await svara({ minne: igen })).text));
  assert.match((await svara({ text: 'Minns du mig?', minne: { ...igen, anteckningar: ['jag gillar rött'] } })).text, /^Vi har setts 3 gånger\. Du bad mig minnas: jag gillar rött$/);
  const [forsta, sedan] = [await svara({ text: 'Du är bäst' }), await svara({ text: 'Du är bäst', minne: igen })];
  assert.deepEqual([forsta.text, forsta.rakna, sedan.text], [REPLIKER.berom.sv[0], 'berom', REPLIKER.berom.sv[1]]);
  assert.equal((await svara({ text: 'Du suger' })).rakna, 'pahopp');
  // En anteckning blir det bara när det finns ett minne att lägga den i, och aldrig av en fråga.
  const text = 'Kom ihåg att jag gillar rött';
  assert.equal((await svara({ text })).anteckna, 'jag gillar rött');
  assert.equal((await svara({ text: 'Remember: I like red', sprak: 'en' })).anteckna, 'I like red');
  for (const andring of [{ text, minne: null }, { text: `${text}?` }, { text: 'Kom ihåg mig' }]) assert.equal((await svara(andring)).anteckna, undefined);
});
