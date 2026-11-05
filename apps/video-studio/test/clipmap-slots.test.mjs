// Klippkartans fack och klippnamn (lib/clipmap/slots.mjs) mot produktens kontrakt.
import test from 'node:test';
import assert from 'node:assert/strict';
import contract from '../../../packages/presentation/contracts/policies/studio-contract.json' with { type: 'json' };
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { clipLabel } from '../../studio/lib/clip-label.mjs';
import {
  SLOTS, SLOT_IDS, slotById, isKnownSlot, isSpeechSlot, isFullSceneSlot, seatSlot, slotPoses, slotVariant,
  clipPoses, clipMode, slotForFilename, CLIPMAP_FPS,
} from '../lib/clipmap/slots.mjs';

test('facken är kontraktets händelser utan turn och settle, som eventId/situation', () => {
  const expected = contract.events.filter(event => !['turn', 'settle'].includes(event.sourceType))
    .flatMap(event => (event.situations.length ? event.situations : ['']).map(situation => `${event.id}/${situation}`));
  assert.deepEqual([...SLOT_IDS].sort(), expected.sort());
  assert.equal(SLOTS.length, 32);
  assert.equal(new Set(SLOT_IDS).size, SLOT_IDS.length);
  assert.equal(CLIPMAP_FPS, 24);
  assert.ok(isKnownSlot('idle.ready/'));
  assert.ok(!isKnownSlot('turn.player/'));
  assert.ok(!isKnownSlot('deal.player.right/box4'), 'box4 hör till centre i kontraktet');
});

test('klippkartans ordning: vila, skon, plats 1–7, dealerns kort, vändning, tal, helscen', () => {
  assert.deepEqual(SLOT_IDS.slice(0, 13), ['idle.ready/', 'transition.shoe/to-shoe', 'transition.shoe/from-shoe',
    ...[1, 2, 3, 4, 5, 6, 7].map(seatSlot), 'deal.dealer/dealer-up', 'deal.dealer/dealer-hole', 'reveal.dealer/dealer-hole']);
  assert.deepEqual(SLOT_IDS.slice(-2), ['transition.scene/enter', 'transition.scene/exit']);
  assert.ok(SLOTS.slice(13, -2).every(slot => slot.kind === 'speech'));
});

test('platser: plats 1 = box0, vänster 1–2, mitten 3–5, höger 6–7', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(seatSlot), ['deal.player.left/box0', 'deal.player.left/box1', 'deal.player.centre/box2',
    'deal.player.centre/box3', 'deal.player.centre/box4', 'deal.player.right/box5', 'deal.player.right/box6']);
  assert.equal(seatSlot(0), null);
  assert.equal(seatSlot(8), null);
  assert.equal(seatSlot(2.5), null);
  assert.equal(slotById('deal.player.right/box5').seat, 6);
  assert.equal(slotById('deal.dealer/dealer-up').seat, 'dealer');
});

test('poskedjor per fack och variant', () => {
  const chain = (id, variant) => { const poses = slotPoses(id, variant); return poses && `${poses.start}>${poses.end}`; };
  assert.equal(chain('idle.ready/'), 'VILA>VILA');
  assert.equal(chain('transition.shoe/to-shoe'), 'VILA>REDO');
  assert.equal(chain('transition.shoe/from-shoe'), 'REDO>VILA');
  assert.deepEqual(['base', 'i', 'v', 'iv'].map(v => chain('deal.player.centre/box3', v)), ['REDO>REDO', 'VILA>REDO', 'REDO>VILA', 'VILA>VILA']);
  assert.deepEqual(['base', 'i', 'v', 'iv'].map(v => chain('deal.dealer/dealer-up', v)), ['REDO>REDO', 'VILA>REDO', 'REDO>VILA', 'VILA>VILA']);
  assert.equal(chain('deal.dealer/dealer-hole'), 'REDO>VILA');
  assert.equal(chain('deal.dealer/dealer-hole', 'i'), 'VILA>VILA');
  assert.equal(chain('deal.dealer/dealer-hole', 'v'), null, 'dolt kort har bara base och i');
  assert.equal(chain('reveal.dealer/dealer-hole'), 'VILA>VILA');
  assert.equal(chain('speak.other/win'), 'VILA>VILA');
  assert.equal(chain('transition.scene/enter'), null);
  assert.equal(chain('okänt/fack'), null);
  assert.equal(slotVariant('deal.dealer/dealer-hole', { start: 'REDO', end: 'VILA' }), 'base');
  assert.equal(slotVariant('deal.dealer/dealer-hole', { start: 'VILA', end: 'VILA' }), 'i');
  assert.equal(slotVariant('deal.player.left/box0', { start: 'REDO', end: 'VILA' }), 'v');
  assert.equal(slotVariant('reveal.dealer/dealer-hole', { start: 'VILA', end: 'VILA' }), null);
  assert.deepEqual(clipPoses({ slot: 'deal.player.left/box0', variant: 'iv' }), { start: 'VILA', end: 'VILA' });
  assert.deepEqual(clipPoses({ slot: 'deal.player.left/box0', poses: { start: 'VILA', end: 'REDO' } }), { start: 'VILA', end: 'REDO' });
});

test('tal, tyst gest och helscen', () => {
  const required = SLOTS.filter(slot => slot.requiredSpeech).map(slot => slot.situation);
  assert.deepEqual(required.sort(), [...NATIVE_ROOM_SPEECH_SLOTS].sort());
  assert.ok(isSpeechSlot('speak.goodluck/goodluck'));
  assert.ok(isSpeechSlot('speak.other/farewell'));
  assert.ok(!isSpeechSlot('idle.ready/'));
  assert.ok(isFullSceneSlot('transition.scene/exit'));
  assert.ok(!isFullSceneSlot('transition.shoe/from-shoe'));
  assert.equal(clipMode({ slot: 'speak.other/win', hasAudio: true }), 'tal');
  assert.equal(clipMode({ slot: 'speak.other/win', hasAudio: false }), 'tyst gest');
  assert.equal(clipMode({ slot: 'speak.other/win' }), 'tal');
  assert.equal(clipMode({ slot: 'transition.scene/enter' }), 'helscen');
  assert.equal(clipMode({ slot: 'idle.ready/' }), 'vila');
  assert.equal(clipMode({ slot: 'deal.dealer/dealer-up' }), 'handling');
  assert.equal(clipMode({ slot: 'nej' }), null);
  assert.equal(slotById('speak.goodluck/goodluck').speechText, 'Bets are closed. Good luck at my table!');
});

test('svenska etiketter är desamma som i Admin (apps/studio/lib/clip-label.mjs)', () => {
  for (const slot of SLOTS.filter(row => ['shoe', 'deal', 'reveal', 'speech'].includes(row.kind))) {
    assert.equal(slot.label, clipLabel({ familyId: `dealer/${slot.eventId}/${slot.situation}` }), slot.id);
  }
  assert.equal(slotById('idle.ready/').label, 'Grundloop');
  assert.equal(slotById('transition.scene/enter').label, 'Dealer kommer in');
  assert.equal(slotById('transition.scene/exit').label, 'Dealer går ut');
});

test('filnamn → fack', () => {
  const cases = {
    'palma-man_idle.mp4': ['idle.ready/', null],
    'palma-man_vila_till_redo.mp4': ['transition.shoe/to-shoe', null],
    'palma-man_redo_till_vila.mp4': ['transition.shoe/from-shoe', null],
    'palma-man_pos1.mp4': ['deal.player.left/box0', 'base'],
    'palma-man_pos5.mp4': ['deal.player.centre/box4', 'base'],
    'palma-man_pos6-i.mp4': ['deal.player.right/box5', 'i'],
    'palma-man_pos7-v.mp4': ['deal.player.right/box6', 'v'],
    'mannen-i-blatt_pos3-iv.mp4': ['deal.player.centre/box2', 'iv'],
    'palma-man_posdealer-iv.mp4': ['deal.dealer/dealer-up', 'iv'],
    'palma-man_hole.mp4': ['deal.dealer/dealer-hole', 'base'],
    'palma-man_hole-i.mp4': ['deal.dealer/dealer-hole', 'i'],
    'palma-man_flip.mp4': ['reveal.dealer/dealer-hole', null],
    'palma-man_goodluck-sv-1.mp4': ['speak.goodluck/goodluck', null],
    'palma-man_dealerblackjack-sv-1.mp4': ['speak.other/dealerblackjack', null],
    'kevin-enter-palma.mp4': ['transition.scene/enter', null],
    'kevin-v3-exit-palma.mp4': ['transition.scene/exit', null],
  };
  for (const [name, [slot, variant]] of Object.entries(cases)) {
    const parsed = slotForFilename(name);
    assert.equal(parsed.slotId, slot, name);
    assert.equal(parsed.variant, variant, name);
  }
  const speech = slotForFilename('dragan_win_sv_2.mp4');
  assert.equal(speech.slotId, 'speak.other/win');
  assert.equal(speech.language, 'sv');
  assert.equal(speech.take, 2);
  assert.equal(slotForFilename('kevin-v3_gest.mp4').slotId, null);
  assert.equal(slotForFilename('').slotId, null);
  assert.deepEqual(slotForFilename('pos1-pos2.mp4').slotIds.sort(), ['deal.player.left/box0', 'deal.player.left/box1']);
  assert.equal(slotForFilename('pos1-pos2.mp4').slotId, null, 'två fack ger inget enskilt förslag');
});
