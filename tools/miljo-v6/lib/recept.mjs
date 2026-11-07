// Kandidaternas modeller, format, referenser och promptar (generera.mjs). Referensfilerna ligger i återställningsmappen;
// borden använder bord A ställt på en enfärgad platta (bord.mjs forma), så att formen kan registreras mot bord A:s alfa.
const REC = 'C:/Users/jakem/dev/scoutgaming-recovery/2026-11-07';
export const FILER = Object.freeze({
  referens: `${REC}/v6/referens-kasinohall.png`,
  bordFormGpt: `${REC}/v6/bord/form/bord-a-platta-2912x1248.png`,
  bordFormGen4: `${REC}/v6/bord/form/bord-a-platta-2112x912.png`,
});
const one = text => text.replace(/\s+/g, ' ').trim();

const HALL = one(`a dark, luxurious casino hall in warm low light: a bronze and golden marble-like panel in the middle of the far
  wall, tall dark pillars with warm vertical light strips and glowing wall sconces, long rectangular pendant lights hanging from
  the dark ceiling, vases of white flowers on both sides, dark round gaming tables and black leather armchairs far back in the
  room on both sides, a dark patterned carpet, warm amber light, and a soft shallow depth of field that blurs everything`);
const TOM = one(`Remove everything in the foreground: no people at all, no dealer, no player, no blackjack table, no card shoe, no
  chairs near the camera, no cards and no chips. The lower part of the picture is the empty dark carpeted floor running evenly
  toward the camera, with nothing standing on it in the middle.`);
const VAGG = one(`In the centre of the picture, behind where a dealer's head and shoulders will be, a calm and evenly lit wall surface
  in a medium-dark warm bronze tone: no lamps, no bright spots, no busy detail there.`);
const FOTO = 'Photorealistic photograph, full-frame camera, 35 mm lens, f/2, natural colours. No text, no letters, no logos, no signs.';

const bakgrundGpt = (ram, extra = '') => one(`Use @ref only for the look of the room. Make a new photograph of the same hall, completely
  empty, seen from the same seated camera at the eye height of a seated player, looking straight at the back wall: ${HALL}. ${TOM}
  ${VAGG} ${ram} ${extra} ${FOTO}`);


// Borden: @form är bord A på grå platta. Formen, perspektivet, storleken och platsen i bilden ska vara exakt bord A:s, så
// att bilden kan registreras tillbaka på bord A:s alfa (bord.mjs passa). Inga stolar, ingen sko, inga kort eller marker.
const FORM = one(`@form shows a blackjack table on a plain flat grey background, seen from a seated player. Repaint exactly this
  table: the same half-moon shape, the same perspective, the same size and position in the picture, the same padded armrest rail,
  the same straight back edge toward the dealer with the recessed notch in its middle, the same apron and the same two legs.
  Keep the plain flat grey background around the table exactly as in @form, with no shadow on it.`);
const TOMT = 'No chairs, no people, no hands, no card shoe, no cards, no chips, no chip tray, nothing standing on the table.';
const SVART = one(`Restyle it as the table in @ref: deep black felt with a fine matte weave, a black padded leather armrest rail
  with a thin polished gold line along its inner edge, a black lacquered apron with a thin gold band, black legs with gold feet.`);
const TEXT = one(`On the felt, in the same place and at the same size as the print on @form, printed in elegant gold serif letters
  following the curve of the table: "BLACKJACK PAYS 3 TO 2" in capitals, below it in smaller letters "Dealer stands on all 17s",
  below it in capitals "INSURANCE PAYS 2 TO 1", and a thin gold arc line under the text. Spell the words exactly like that.`);
const GRON = one(`Restyle it as a classic, quiet casino table: moss green matte wool felt with a fine even weave, a dark brown
  padded leather armrest rail with fine stitching, a discreet dark walnut apron and legs below it, a thin dark bronze trim. The
  felt is completely plain: no text, no print, no lines, no markings of any kind.`);
const LJUS = 'Warm soft light from above as in @ref, subtle reflections on the leather. Photorealistic product photograph, sharp focus.';
const gpt = (id, promptText) => ({ id, refs: { form: FILER.bordFormGpt, ref: FILER.referens },
  body: { model: 'gpt_image_2_5_flare', ratio: '2912:1248', quality: 'high', background: 'opaque', outputCount: 1, promptText } });
const gen4 = (id, seed, promptText) => ({ id, refs: { form: FILER.bordFormGen4, ref: FILER.referens }, body: { model: 'gen4_image', ratio: '2112:912', seed, promptText } });

export const KANDIDATER = Object.freeze({
  bakgrund: [
    { id: 'K1-gpt-1920x1440', refs: { ref: FILER.referens }, body: { model: 'gpt_image_2_5_flare', ratio: '1920:1440', quality: 'high', background: 'opaque', outputCount: 1,
      promptText: bakgrundGpt('The frame is 4:3: the same view as @ref, with more of the dark ceiling and the pendant lights above.') } },
    { id: 'K2-gpt-2560x1920', refs: { ref: FILER.referens }, body: { model: 'gpt_image_2_5_flare', ratio: '2560:1920', quality: 'high', background: 'opaque', outputCount: 1,
      promptText: bakgrundGpt('The frame is 4:3: the same view as @ref, with more of the dark ceiling and the pendant lights above.') } },
    { id: 'K3-gpt-1920x1440-djup', refs: { ref: FILER.referens }, body: { model: 'gpt_image_2_5_flare', ratio: '1920:1440', quality: 'high', background: 'opaque', outputCount: 1,
      promptText: bakgrundGpt('The frame is 4:3: the same view as @ref, with more of the dark ceiling and the pendant lights above.',
        'The hall is deeper and quieter than in @ref: fewer tables, larger soft bokeh circles from the distant lamps, the far wall slightly darker.') } },
    { id: 'K4-gen4-1440x1080', refs: { ref: FILER.referens }, body: { model: 'gen4_image', ratio: '1440:1080', seed: 6601,
      promptText: one(`@ref the same dark luxurious casino hall from the same seated camera, but completely empty: no people, no
        blackjack table, no card shoe, no chairs in the foreground. Bronze and golden marble panel on the far wall, dark pillars with
        warm light strips, glowing sconces, long pendant lights, white flowers, distant round tables, dark patterned carpet, warm amber
        light, soft shallow depth of field. Empty floor in the lower part, a calm medium-dark bronze wall in the centre. More dark
        ceiling at the top. Photorealistic photograph, no text, no letters, no signs.`) } },
    { id: 'K5-gpt-2560x1920-mjuk', refs: { ref: FILER.referens }, body: { model: 'gpt_image_2_5_flare', ratio: '2560:1920', quality: 'high', background: 'opaque', outputCount: 1,
      promptText: bakgrundGpt('The frame is 4:3: the same view as @ref, with more of the dark ceiling and the pendant lights above.',
        'Strong shallow depth of field as in @ref: the far wall, the lamps and the distant tables are softly out of focus with round bokeh; the carpet is a plain dark carpet with a subtle low-contrast pattern, also soft.') } },
    { id: 'K6-gpt-2560x1920-nara', refs: { ref: FILER.referens }, body: { model: 'gpt_image_2_5_flare', ratio: '2560:1920', quality: 'high', background: 'opaque', outputCount: 1,
      promptText: bakgrundGpt('The frame is 4:3: the same view as @ref, with more of the dark ceiling and the pendant lights above.',
        'The camera stands as close to the far wall as in @ref, so the dark gaming tables on both sides are near and large at the sides of the picture. Strong shallow depth of field: everything is softly out of focus with round bokeh from the lamps; the carpet is plain and dark with a subtle low-contrast pattern.') } },
  ],
  svart: [
    gpt('S1-gpt', one(`${FORM} ${SVART} ${TEXT} ${TOMT} ${LJUS}`)),
    gpt('S2-gpt', one(`${FORM} ${SVART} ${TEXT} ${TOMT} ${LJUS}`)),
    gpt('S3-gpt-matt', one(`${FORM} ${SVART} The felt is a very dark charcoal black, the leather has a soft satin sheen and the gold is a warm brushed gold. ${TEXT} ${TOMT} ${LJUS}`)),
    gen4('S4-gen4', 7601, one(`@form exactly this blackjack table, same shape, perspective, size and position, on the same plain grey
      background. Restyled like the table in @ref: black felt, black padded leather armrest rail with a thin gold line, black lacquered
      apron with a thin gold band, black legs with gold feet. Plain felt without any print. ${TOMT} Warm soft light, photorealistic.`)),
  ],
  gront: [
    gpt('G1-gpt', one(`${FORM} ${GRON} ${TOMT} ${LJUS}`)),
    gpt('G2-gpt', one(`${FORM} ${GRON} ${TOMT} ${LJUS}`)),
    gpt('G3-gpt-djup', one(`${FORM} ${GRON} The green is a deep, slightly muted moss green; the leather a rich dark chocolate brown. ${TOMT} ${LJUS}`)),
    gen4('G4-gen4', 7602, one(`@form exactly this blackjack table, same shape, perspective, size and position, on the same plain grey
      background. Moss green matte wool felt, dark brown padded leather armrest rail with stitching, discreet dark walnut apron and
      legs, thin dark bronze trim. Completely plain felt: no text, no print, no markings. ${TOMT} Warm soft light, photorealistic.`)),
  ],
});
