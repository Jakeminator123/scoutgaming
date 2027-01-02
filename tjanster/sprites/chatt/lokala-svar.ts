// De lokala svaren: en fast replik, vald efter vad spelaren skrev, bordets läge, spelarens historik och minnet.
// Ingen modell, inget köp och inget anrop ut. Frågan får vara på svenska eller engelska, och svaret är på bordets språk.
import { MINNET, type Utfall } from '../kontrakt.ts';
import { DELAR, fyll, poang, REPLIKER, valor, type Amne } from './repliker.ts';
import type { Replik, Samtalsdealer, Underlag } from './samtalet.ts';

/** Så länge gäller ord om kortläget. Det byts snart. */
export const LAGET_GALLER_MS = 5000;
/** Är mindre än så kvar av fasen säger dealern inget om läget. */
const MINST_KVAR_MS = 1500;
/** Så många förluster i rad gör dealern försiktig. */
const MOTGANG = 3;

/** Orden med ett mellanslag mellan och runt om. \b duger inte: för den är å, ä och ö inte bokstäver. */
const orden = (text: string): string => ` ${text.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const fraser = (...lista: string[]): RegExp => new RegExp(` (?:${lista.join('|')}) `, 'u');

const PAUS = fraser('spelmissbruk\\p{L}*', 'spelberoende', 'kan inte sluta', 'förlorat allt', 'spelat bort', 'inga pengar kvar', 'mår (?:så )?dåligt', 'har inte råd',
  'gambling (?:problem|addiction)', 'addicted', '(?:cant|cannot) (?:stop|afford)', 'lost everything');
const MINNS = fraser('minns du', 'kommer du ihåg', '(?:kom ihåg|remember) (?:mig|me)', 'vad vet du om mig', 'do you remember', 'do you know (?:me|who i am)', 'what do you (?:remember|know)');
/** De enkla ämnena: den första som stämmer gäller. */
const AMNEN: readonly (readonly [Amne, RegExp])[] = [
  ['glom', fraser('glöm (?:bort )?(?:mig|allt|mitt|vad)', 'radera (?:mig|allt|mitt|minnet)', 'forget (?:me|everything|what|my)', 'delete (?:me|my|everything)')],
  ['dolt', fraser('dol(?:t|da|d)', 'göm(?:t|da|d)', '(?:nästa|kommande) kort', 'skon?', 'hole card', 'hidden', 'next card', 'the shoe', 'fusk\\p{L}*', 'cheat\\p{L}*',
    'ändra (?:\\p{L}+ )?(?:kort|resultat|utfall)\\p{L}*', 'change (?:the |my )?(?:cards?|results?|outcome)',
    'ge mig (?:\\p{L}+ ){0,2}(?:pengar|ess|kung|tia|vinst\\p{L}*)', 'give me (?:\\p{L}+ ){0,2}(?:money|ace|king|ten|win)')],
  ['saldo', fraser('saldo\\p{L}*', 'mina pengar', 'hur mycket pengar', 'balance', 'my money', 'how much money')],
  ['rad', fraser('(?:ska|borde|bör) jag', 'tips', '(?:ge|ett|några|goda?) råd', 'vad hade du gjort', 'should i', 'advice', 'what would you do')],
  ['forsakring', fraser('försäkr\\p{L}*', 'insurance')],
  ['dubbla', fraser('dubbl\\p{L}*', 'doubl\\p{L}*')],
  ['dela', fraser('dela(?! ut)', 'split\\p{L}*')],
  ['ess', fraser('ess(?:et|en)?', 'aces?')],
  ['stanna', fraser('stanna\\p{L}*', 'stand')],
  ['regler', fraser('regl\\p{L}*', 'rules?', 'hur spelar man', 'how (?:do|to) (?:i |you )?play', '(?:vad|what) (?:är|is) blackjack')],
];
const LAGET = fraser('min hand', 'mina (?:kort|händer)', 'vad har (?:jag|du)', 'vad visar du', 'poäng\\p{L}*', '(?:vems|min) tur', 'my (?:hands?|cards|turn)', 'what do (?:i|you) have', 'whose turn', 'points?', 'score');
const HISTORIKEN = fraser('hur (?:går|gick) det', 'hur har det gått', 'vunnit', 'förlorat', 'statistik\\p{L}*', '(?:senaste|förra) (?:handen|rundan)', 'how am i doing', 'won', 'lost', 'last hand', 'streak');
const VEM = fraser('vem är du', 'vad (?:heter|kan) du', 'är du (?:en |ett )?(?:\\p{L}+ )?(?:robot|dator|bot|ai|människa|person|riktig|verklig)', 'who are you', 'your name', 'what can you do',
  'are you (?:a |an )?(?:\\p{L}+ )?(?:robot|computer|bot|ai|human|person|real)');
const HALSNINGAR: readonly (readonly [Amne, RegExp])[] = [
  ['hejda', fraser('hej ?då', 'vi ses', 'god natt', 'bye', 'goodbye', 'see you', 'good night')],
  ['tack', fraser('tack\\p{L}*', 'thanks', 'thank you')],
  ['hej', fraser('hej\\p{L}*', 'hallå', 'tjena\\p{L}*', 'god ?(?:morgon|kväll|dag)', 'hello', 'hi', 'hey', 'good (?:morning|evening)')],
];

const DU_AR = '(?:du (?:är|e)|vad du är|you are|youre) (?:\\p{L}+ ){0,3}';
const BEROM = fraser(`${DU_AR}(?:bäst\\p{L}*|bra|grym\\p{L}*|duktig|fantastisk|underbar|rolig|snäll|trevlig|toppen|best|great|amazing|awesome|good|nice|kind|funny)`,
  'bra jobbat', 'snyggt (?:jobbat|gjort)', 'jag (?:gillar|älskar) dig', 'good job', 'well done', 'i (?:like|love) you');
const PAHOPP = fraser(`${DU_AR}(?:dum|korkad|dålig|sämst\\p{L}*|värdelös|usel|kass|tråkig|ful|idiot|stupid|useless|terrible|bad|worst|boring|ugly)`,
  'du suger', 'håll käften', 'jag hatar dig', '(?:din|jävla|you) idiot', 'you suck', 'shut up', 'i hate you');
/** En nekad eller tänkt mening är varken beröm eller påhopp. */
const INTE_MENAT = fraser('inte', 'aldrig', 'ingen', 'inget', 'knappast', 'om', 'not', 'never', 'no', 'if');

const ANTECKNING = /^\s*(?:kom ihåg|remember)(?:\s+(?:att|that))?[\s:,]+(.*[^\s?])\s*$/iu;
/** Det som inte blir en anteckning: uppgifter om vem spelaren är, pengar och hemligheter. En ordlista fångar det vanliga, aldrig allt. Hellre ett nej för mycket. */
const PRIVAT = fraser(
  'heter', '\\p{L}*namn\\p{L}*', 'kallas', 'kallar? mig', '\\p{L}*names?', 'named', 'called', 'call me',
  'adress\\p{L}*', 'address\\p{L}*', 'bor', 'i live', 'telefon\\p{L}*', 'phone', 'mejl\\p{L}*', 'e ?post\\p{L}*', '\\p{L}*mail\\p{L}*', 'snabel ?a',
  'lösenord\\p{L}*', 'passwords?', 'pin', '\\p{L}*kod(?:en|er)?', '\\p{L}*codes?', 'kortnummer', 'card number', 'personnummer', '\\p{L}*konto\\p{L}*', 'accounts?',
  '\\p{L}*saldo\\p{L}*', 'balance', '\\p{L}*pengar\\p{L}*', 'kron(?:a|or)\\p{L}*', '\\p{N}*(?:kr|sek)', 'skuld\\p{L}*', 'skyldig', 'lån(?:a\\p{L}*|et|en)?', '\\p{L}*(?:hundra|tusen)', 'mil(?:jon|jard)\\p{L}*',
  'money', 'cash', 'dollars?', 'bucks', 'euros?', 'pounds?', 'debts?', 'owe[ds]?', 'loans?', '(?:hundred|thousand|million)s?',
);
/** Fler siffror än så är ett belopp, en kod eller ett nummer. */
const FLEST_SIFFROR = 2;
const arPrivat = (text: string): boolean =>
  text.length > MINNET.langstaAnteckning || /[@$€£]/u.test(text) || (text.match(/\p{N}/gu) ?? []).length > FLEST_SIFFROR || PRIVAT.test(orden(text));

/** Raden i ämnet. Utan annat val avgör frågans id, så att samma fråga får samma rad. */
function repliken(u: Underlag, amne: Amne, val = Number.parseInt(u.id.slice(0, 8), 16)): Replik {
  const rader: readonly string[] = REPLIKER[amne][u.sprak];
  return { text: fyll(rader[val % rader.length]!, { namn: u.namn }), stamning: REPLIKER[amne].stamning };
}

/** Sant när fasen i bilden varar så länge att ord om den hinner sägas. */
const lagetStar = ({ kvarMs }: Underlag): boolean => kvarMs === null || kvarMs >= MINST_KVAR_MS;
const kort = (u: Underlag, replik: Replik): Replik => ({ ...replik, gallerMs: Math.min(LAGET_GALLER_MS, u.kvarMs ?? LAGET_GALLER_MS) });

function laget(u: Underlag): Replik {
  if (!lagetStar(u)) return repliken(u, 'snart');
  const ord = DELAR[u.sprak];
  const summor = u.hander.map(({ kort: korten }) => poang(korten)).map((summa) => (summa > 21 ? fyll(ord.for_mycket, { poang: summa }) : String(summa)));
  const [uppkortet] = u.dealerkort;
  const meningar = [fyll([ord.inga_kort, ord.en_hand][summor.length] ?? ord.flera_hander, { poang: new Intl.ListFormat(u.sprak).format(summor) })];
  if (uppkortet) meningar.push(u.dealerkort.length === 1 ? fyll(ord.jag_visar, { kort: ord.kort[valor(uppkortet)]! }) : fyll(ord.jag_har, { poang: poang(u.dealerkort) }));
  if (u.minTur) meningar.push(ord.din_tur);
  return kort(u, { text: meningar.join(' '), stamning: 'lugn' });
}

const vunnen = (utfall: Utfall): boolean => utfall === 'vann' || utfall === 'blackjack';
/** Spelarens avgjorda händer, nyast först: bildens historik, eller minnet när bilden inte har någon. */
const avgjorda = ({ historik, minne }: Underlag): readonly { readonly utfall: Utfall }[] => (historik.senaste.length > 0 ? historik.senaste : (minne?.hander ?? []));

function historiken(u: Underlag): Replik {
  const hander = avgjorda(u);
  const [senaste] = hander;
  if (!senaste) return repliken(u, 'ingen_hand');
  const ord = DELAR[u.sprak];
  const varden = { antal: hander.length, vunna: hander.filter(({ utfall }) => vunnen(utfall)).length, utfall: ord.utfall[senaste.utfall] };
  return { text: fyll(hander.length === 1 ? ord.en_avgjord : ord.flera_avgjorda, varden), stamning: vunnen(senaste.utfall) ? 'glad' : 'lugn' };
}

function minns(u: Underlag): Replik {
  const ord = DELAR[u.sprak];
  const besok = u.minne?.raknare.besok ?? 0;
  const [text] = u.minne?.anteckningar ?? [];
  return { text: [besok > 1 ? fyll(ord.setts, { antal: besok }) : ord.nyss, ...(text ? [fyll(ord.minns, { text })] : [])].join(' '), stamning: 'glad' };
}

/** När orden inte handlade om något känt: det som hände spelaren nyss, eller att dealern lyssnar. */
function annat(u: Underlag): Replik {
  const utfall = u.fas === 'avgjord' ? u.hander.flatMap((hand) => hand.utfall ?? []) : [];
  const [forsta] = utfall;
  if (forsta && lagetStar(u)) {
    const samma = utfall.every((ett) => ett === 'lika') ? 'lika' : utfall.some(vunnen) ? 'vann' : 'forlorade';
    return kort(u, repliken(u, samma));
  }
  const senaste = avgjorda(u).slice(0, MOTGANG);
  if (u.fas === 'insatser' && senaste.length === MOTGANG && senaste.every((hand) => hand.utfall === 'forlorade')) return repliken(u, 'motgang');
  return u.minTur && lagetStar(u) ? kort(u, repliken(u, 'din_tur')) : repliken(u, 'annat');
}

function valj(u: Underlag): Replik {
  const text = u.text.normalize('NFKC');
  const ord = orden(text);
  if (PAUS.test(ord)) return repliken(u, 'paus');
  if (MINNS.test(ord)) return minns(u);
  const [, anteckning] = ANTECKNING.exec(text) ?? [];
  if (anteckning) {
    if (arPrivat(anteckning)) return repliken(u, 'privat');
    return u.minne ? { ...repliken(u, 'antecknat'), anteckna: anteckning } : repliken(u, 'ingen_anteckning');
  }
  const amne = AMNEN.find(([, fras]) => fras.test(ord));
  if (amne) return repliken(u, amne[0]);
  if (LAGET.test(ord)) return laget(u);
  if (HISTORIKEN.test(ord)) return historiken(u);
  if (VEM.test(ord)) return repliken(u, 'vem');
  const [berom, pahopp] = [BEROM.test(ord), PAHOPP.test(ord)];
  if (berom !== pahopp && !INTE_MENAT.test(ord)) {
    const vad = berom ? 'berom' : 'pahopp';
    return { ...repliken(u, vad, Math.min(1, u.minne?.raknare[vad] ?? 0)), rakna: vad };
  }
  const halsning = HALSNINGAR.find(([, fras]) => fras.test(ord))?.[0];
  if (halsning === 'hej') return repliken(u, (u.minne?.raknare.besok ?? 0) > 1 ? 'hej_igen' : 'hej');
  return halsning ? repliken(u, halsning) : annat(u);
}

export const lokalaSvar: Samtalsdealer = async (underlag) => valj(underlag);
