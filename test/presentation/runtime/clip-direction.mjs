import test from 'node:test';
import assert from 'node:assert/strict';
import { CLIP_DIRECTION_TAGS, CLIP_DIRECTION_GROUPS, clipDirectionTags, clipDirectionTerms, clipDurationRanks, matchClipDirection }
  from '../../../packages/presentation/contracts/clip-direction.mjs';
import { DEALER_IMPORT_GROUPS } from '../../../apps/studio/lib/dealers/dealer-import-catalog.mjs';

test('every describing word names exactly one stored fact and every group is a clip map group', () => {
  const owners = new Map();
  for (const row of CLIP_DIRECTION_TAGS) for (const word of [row.tag, ...row.words]) {
    assert.ok(!owners.has(word) || owners.get(word) === row.tag, `${word} belongs to ${owners.get(word)} and ${row.tag}`);
    owners.set(word, row.tag);
  }
  assert.deepEqual(Object.keys(CLIP_DIRECTION_GROUPS).sort(), DEALER_IMPORT_GROUPS.map(row => row.id).filter(id => id !== 'pose').sort());
  // "kort" means both card and short in Swedish; it must never mean a duration.
  assert.ok(!owners.has('kort'));
});

test('tags come only from körregel, selection methods and measured duration', () => {
  assert.deepEqual(clipDirectionTags({ grundloop: true, standard: true, rotation: { phase: 'any', from: 'rest', to: 'rest', calm: true, head: false } }), ['grundloop', 'standard', 'lugn']);
  assert.deepEqual(clipDirectionTags({ variant: true, rotation: { phase: 'bets', from: 'rest', to: 'clasped', calm: true, head: false }, use: 'rules' }), ['variant', 'lugn', 'insatser', 'knäppta händer', 'regel']);
  assert.deepEqual(clipDirectionTags({ variant: true, selection: { rules: false, model: true, random: true }, durationRank: 'shortest' }), ['variant', 'openclaw', 'slump', 'kortast']);
  assert.deepEqual(clipDirectionTags({ variant: true, rotation: { phase: 'decide', from: 'rest', to: 'rest', calm: false, head: true }, durationRank: 'longest' }), ['variant', 'huvudrörelse', 'beslut', 'längst']);
  assert.deepEqual(clipDirectionTags(), []);
});

test('duration ranks compare only clips with the same dealer, slot and poses', () => {
  const row = (id, durationMs, extra = {}) => ({ id, dealerId: 'linnea', slot: 'deal.player.centre/box3', pose: { start: 'REDO', end: 'REDO' }, durationMs, ...extra });
  const ranks = clipDurationRanks([row('a', 1625), row('b', 1250), row('c', 1400), row('d', 900, { pose: { start: 'VILA', end: 'REDO' } }),
    row('e', 500, { archived: true }), row('f', 700, { dealerId: 'dragan' }), row('g', null), row('h', 800, { slot: 'idle.ready/ready' }), row('i', 800, { slot: 'idle.ready/ready' })]);
  assert.deepEqual(Object.fromEntries(ranks), { b: 'shortest', a: 'longest' }, 'single, tied, archived and unmeasured clips get no rank');
});

test('terms keep ids, drop filler words and refuse control characters', () => {
  assert.deepEqual(clipDirectionTerms('Något lugnt och glatt, gärna en snabb giv!'), ['något', 'lugnt', 'glatt', 'snabb', 'giv']);
  assert.deepEqual(clipDirectionTerms('deal.player.centre/box3.'), ['deal.player.centre/box3']);
  assert.deepEqual(clipDirectionTerms('lugn\u0007'), []);
  assert.deepEqual(clipDirectionTerms('x'.repeat(241)), []);
});

test('a description ranks clips by stored facts first and reports words nothing explains', () => {
  const rows = [
    { id: 'base', dealerId: 'linnea', slot: 'idle.ready/ready', group: 'wait', name: 'Andas', description: '', slotName: 'Basloop och beteendeklipp', groupName: 'Vila', tags: ['grundloop', 'standard', 'lugn'] },
    { id: 'smile', dealerId: 'linnea', slot: 'idle.ready/ready', group: 'wait', name: 'Ler', description: 'Varmt leende vid en hälsning.', slotName: 'Basloop och beteendeklipp', groupName: 'Vila', tags: ['variant', 'openclaw'] },
    { id: 'quick', dealerId: 'linnea', slot: 'deal.player.centre/box3', group: 'players', name: 'Plats 4', description: '', slotName: 'Plats 4', groupName: 'Dela till spelare', tags: ['variant', 'kortast'] },
    { id: 'slow', dealerId: 'linnea', slot: 'deal.player.centre/box3', group: 'players', name: 'Plats 4 lugn', description: '', slotName: 'Plats 4', groupName: 'Dela till spelare', tags: ['standard', 'längst'] },
    { id: 'other', dealerId: 'dragan', slot: 'idle.ready/ready', group: 'wait', name: 'Andas', description: '', slotName: 'Basloop och beteendeklipp', groupName: 'Vila', tags: ['grundloop', 'standard', 'lugn'] },
  ];
  const dealers = [{ id: 'linnea', label: 'Linnea' }, { id: 'dragan', label: 'Dragan' }];
  const calm = matchClipDirection(rows, 'Linnea lugn', { dealers });
  assert.deepEqual(calm.dealerIds, ['linnea']);
  assert.deepEqual(calm.matches.map(hit => [hit.row.id, hit.matched[0].by]), [['base', 'tag'], ['slow', 'text']], 'a name is only text, never a tag');
  const quick = matchClipDirection(rows, 'snabb giv', { dealers });
  assert.equal(quick.matches[0].row.id, 'quick'); assert.deepEqual(quick.matches[0].matched.map(row => row.by), ['tag', 'group']);
  assert.deepEqual(matchClipDirection(rows, 'glad', { dealers }).matches.map(hit => hit.row.id), ['smile']);
  const unknown = matchClipDirection(rows, 'lugn regnbåge', { dealers });
  assert.deepEqual(unknown.unmatched, ['regnbåge']); assert.ok(unknown.matches.every(hit => hit.matched.every(row => row.term === 'lugn')));
  assert.equal(matchClipDirection(rows, '', { dealers }).matches.length, rows.length, 'an empty description lists the whole map');
  assert.deepEqual(matchClipDirection(rows, 'dragan', { dealers }).matches.map(hit => hit.row.id), ['other']);
});
