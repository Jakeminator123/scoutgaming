// Orden i rutan för egna filmklipp i steg 4.
import { GRANSER, type Egetklipp, type Klippfel } from '../egna-klipp.ts';

const mb = (antal: number): string => `${antal / 1024 / 1024} MB`;

/** `riktning` är `ut` till spelaren eller `in` till dealern, och `franHand` handen som en delning tar kortet från. Ett eget klipp säger dem inte. */
type Mal = Pick<Egetklipp, 'plats' | 'hand' | 'kort'> & { readonly riktning?: 'ut' | 'in' | null; readonly franHand?: number | null };
const platsen = ({ plats, hand }: Mal): string => `plats ${plats}${hand !== null && hand > 1 ? `, hand ${hand}` : ''}`;
/** Meningen med platsen i, när klippet säger en plats. */
const medPlats = (med: (plats: string) => string, utan: string) => (mal: Mal): string => (mal.plats === null ? utan : med(platsen(mal)));
/** Meningen med riktningen i, så att vägen ut och vägen in på samma plats aldrig heter lika. Utan riktning gäller `annars`. */
const medRiktning = (ut: string, hem: string, annars: (mal: Mal) => string) => (mal: Mal): string => {
  if (mal.riktning == null) return annars(mal);
  const [gor, ord] = mal.riktning === 'ut' ? [ut, 'till'] : [hem, 'från'];
  return mal.plats === null ? gor : `${gor} ${ord} ${platsen(mal)}`;
};

/** En mening för varje handling i spelets lista. En annan handling heter En annan rörelse. */
const RORELSER: Readonly<Record<string, string | ((mal: Mal) => string)>> = {
  vila: 'Vilar',
  svep: 'Sveper över bordet',
  'till-skon': 'Går till skon',
  'fran-skon': 'Går från skon',
  'vanta-vid-skon': 'Väntar vid skon',
  'dra-kort': 'Drar ett kort ur skon',
  'ge-kort': (mal) => (mal.kort === null ? 'Lägger ett kort' : medPlats((plats) => `Kort ${mal.kort} till ${plats}`, `Dealerns kort ${mal.kort}`)(mal)),
  titta: 'Tittar på sitt dolda kort',
  'hand-hem': medPlats((plats) => `Tar hem handen från ${plats}`, 'Tar hem handen'),
  'ratta-kort': medPlats((plats) => `Rättar till ett kort på ${plats}`, 'Rättar till sitt kort'),
  dela: (mal) => medPlats((plats) => `Delar korten på ${plats}`, 'Delar korten')(mal) + (mal.franHand ? `, från hand ${mal.franHand}` : ''),
  peka: medPlats((plats) => `Pekar på ${plats}`, 'Pekar'),
  'vand-kort': 'Vänder sitt dolda kort',
  'erbjud-forsakring': 'Erbjuder försäkring',
  forsakring: medRiktning('Betalar ut försäkringen', 'Tar in försäkringen', medPlats((plats) => `Försäkringen på ${plats}`, 'Försäkringen')),
  marker: medRiktning('Betalar ut marker', 'Tar in marker', medPlats((plats) => `Marker på ${plats}`, 'Marker')),
  'samla-in': medPlats((plats) => `Samlar in korten på ${plats}`, 'Samlar in korten'),
};

const FEL: Readonly<Record<Klippfel, string>> = {
  'ingen-film': 'Filmen går inte att läsa. Spara den som en vanlig MP4 och välj den igen.',
  'for-stor': `Filmen är större än ${mb(GRANSER.perFilm)}. Gör den kortare eller mindre.`,
  'for-mycket': `Filmerna är tillsammans större än ${mb(GRANSER.allt)}. Ta bort någon och välj den här igen.`,
  ojamn: 'Bilderna i filmen kommer inte i jämn takt. Spara den med fast bildfrekvens.',
  'gar-inte': 'Webbläsaren kan inte visa filmen. Spara den som en vanlig MP4 och välj den igen.',
  'ingen-bakgrund': 'Filmen har varken grön bakgrund eller en mask under bilden. Därför går den inte att lägga över bordet.',
  'trasig-uppgift': 'Uppgiftsfilen går inte att använda. Rätta den, och välj den och filmen igen.',
  'fel-uppgift': 'Uppgiftsfilen hör till en annan film. Välj rätt fil tillsammans med filmen.',
  'annat-bord': 'Filmen är gjord för ett bord med en annan form.',
};

const OKANT = 'Okänt klipp';

export const film = {
  rubrik: 'Prova egna filmklipp',
  rad: 'Välj filmer från datorn och se dem dela kort över bordet.',
  granser: `Högst ${GRANSER.klipp} klipp, ${mb(GRANSER.perFilm)} per film och ${mb(GRANSER.allt)} tillsammans. Bara MP4, med grön bakgrund eller en mask under bilden.`,
  stannar: 'Klippen finns bara i den här fliken och skickas inte någonstans. De försvinner när du laddar om eller lämnar sidan.',
  namnet: 'Säg vilket kort klippet delar genom att skriva det i filnamnet: P4C1 är kort 1 till plats 4 och DC2 är dealerns kort 2. En uppgiftsfil med samma namn som filmen går också bra.',
  valj: 'Välj filmer',
  listan: 'Dina klipp',
  laser: 'Läser filmen …',
  okantRad: 'Det går att spela men lägger inget kort.',
  gissad: 'Platsen i bilden är gissad.',
  overTaket: 'Större än en telefon klarar.',
  spela: 'Spela',
  spelaAlla: 'Spela alla',
  spelar: 'Spelar',
  taBort: 'Ta bort',
  /** Skärmläsaren behöver veta vilken rad knappen hör till. */
  forRaden: (knapp: string, filnamn: string): string => `${knapp} ${filnamn}`,
  tomBordet: 'Töm bordet',
  vantar: 'Bordet behöver visas innan du kan spela.',
  gickInte: 'Filmen gick inte att visa. Korten ligger ändå på sina platser.',
  utanfor: (antal: number): string => (antal === 1 ? '1 klipp passar inte ihop med de andra. Spela det för sig.' : `${antal} klipp passar inte ihop med de andra. Spela dem för sig.`),
  ingetIhop: 'Klippen passar inte ihop, så de spelas ett i taget.',
  overtaliga: (antal: number): string => `${antal === 1 ? '1 film' : `${antal} filmer`} fick inte plats. Du kan ha ${GRANSER.klipp} klipp på en gång.`,
  ensamma: (antal: number): string => (antal === 1 ? '1 uppgiftsfil hör inte till någon av filmerna. De ska ha samma namn.' : `${antal} uppgiftsfiler hör inte till någon av filmerna. De ska ha samma namn.`),
  fel: FEL,
  vad: (klipp: Pick<Egetklipp, 'handling'> & Mal): string => {
    if (klipp.handling === null) return OKANT;
    const rorelsen = Object.hasOwn(RORELSER, klipp.handling) ? RORELSER[klipp.handling]! : 'En annan rörelse';
    return typeof rorelsen === 'string' ? rorelsen : rorelsen(klipp);
  },
} as const;
