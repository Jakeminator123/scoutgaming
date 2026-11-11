import test from 'node:test';
import assert from 'node:assert/strict';
test('v40 adds version-bound background experiences without changing any v39 fields',()=>{
 const current=presentationCapabilitiesForVersion(40);
 assert.deepEqual(current,{...presentationCapabilitiesForVersion(39),schemaVersion:40,backgroundExperience:'source-bound-profile-v3'});
 assert.equal(negotiatePresentationCapabilityVersion('40'),40);
 assert.equal(validatePresentationCapabilities(JSON.parse(JSON.stringify(current)),{expectedVersion:40}),current);
 assert.throws(()=>validatePresentationCapabilities(parsed(39),{expectedVersion:40}));
 assert.ok(JSON.stringify(current).length<2048);
});
import {
  PRESENTATION_CAPABILITY_VERSION_HEADER, PRESENTATION_CAPABILITY_DEFAULT_VERSION,
  negotiatePresentationCapabilityVersion, presentationCapabilitiesForVersion, validatePresentationCapabilities,
} from '../../../packages/presentation/capability-contract.mjs';
import { PRESENTATION_PACKAGE_LIMIT, PRESENTATION_PACKAGE_READ_LIMIT, PRESENTATION_PACKAGE_READ_NODE_LIMIT, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT } from '../../../packages/presentation/contracts/presentation-package-size.mjs';
import { STUDIO_CANONICAL_NODE_LIMIT, STUDIO_JSON_LIMIT } from '../../../packages/studio-registry/server/storage-contract.mjs';

const parsed = version => JSON.parse(JSON.stringify(presentationCapabilitiesForVersion(version)));
const versions = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51];
const invalid = error => error.code === 'presentation_capability_invalid' && error.statusCode === 503;
const unsupported = error => error.code === 'presentation_capability_version_unsupported' && error.statusCode === 406;

for(const [version,key,description] of [[42,'chatClipConditions','typed-phrase-facts-v1'],[43,'filmedVariantPlanning','transactional-measured-variants-v1'],[44,'dealerSourceFit','reference-plane-v1'],[45,'silentGesture','speech-slot-gesture-v1'],[46,'sceneTransitions','full-scene-clips-v1'],[47,'lobbyMedia','dealer-portraits-v1'],[48,'dealerSplit','contact-row-v1'],[49,'backgroundPan','drag-look-v1']])
test(`v${version} adds only its explicit behavior while preserving prior readers`,()=>{
  const before=presentationCapabilitiesForVersion(version-1),current=presentationCapabilitiesForVersion(version);
  assert.deepEqual(current,{...before,schemaVersion:version,[key]:description});
  assert.equal(before[key],undefined);assert.equal(negotiatePresentationCapabilityVersion(String(version)),version);
  assert.equal(validatePresentationCapabilities(parsed(version),{expectedVersion:version}),current);
  assert.throws(()=>validatePresentationCapabilities(parsed(version-1),{expectedVersion:version}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(version),[key]:'unknown'}),invalid);
  assert.ok(Buffer.byteLength(JSON.stringify(current))<=(version<45?2048:4096));
  assert.equal(PRESENTATION_CAPABILITY_DEFAULT_VERSION,2);
});

test('v35 adds explicit source takes without changing existing frozen profiles or the default',()=>{
  const cap=presentationCapabilitiesForVersion(35);
  assert.equal(negotiatePresentationCapabilityVersion('35'),35);
  assert.deepEqual(cap,{...presentationCapabilitiesForVersion(34),schemaVersion:35,filmedTakeSources:'registered-take-source-v1'});
  assert.equal(validatePresentationCapabilities(parsed(35),{expectedVersion:35}),cap);
  assert.throws(()=>validatePresentationCapabilities(parsed(34),{expectedVersion:35}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(35),filmedTakeSources:'guessed'}),invalid);
  assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
});

test('v30 explicitly adds embedded MP4 AV without changing v29 or the default', () => {
  assert.equal(negotiatePresentationCapabilityVersion('30'),30);
  const cap=presentationCapabilitiesForVersion(30);
  assert.deepEqual(cap,{...presentationCapabilitiesForVersion(29),schemaVersion:30,recordedEmbeddedAv:'embedded-mp4-av-v2'});
  assert.equal(validatePresentationCapabilities(parsed(30),{expectedVersion:30}),cap);
  assert.equal(Object.hasOwn(presentationCapabilitiesForVersion(29),'recordedEmbeddedAv'),false);
  assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
  assert.throws(()=>validatePresentationCapabilities(parsed(29),{expectedVersion:30}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(30),recordedEmbeddedAv:'unverified'}),invalid);
  for(const malformed of ['60','030','30, 30','30, 29'])assert.throws(()=>negotiatePresentationCapabilityVersion(malformed),unsupported);
});

test('v31 explicitly adds frozen native film planning without changing v30 or the default', () => {
  assert.equal(negotiatePresentationCapabilityVersion('31'),31);
  const cap=presentationCapabilitiesForVersion(31);
  assert.deepEqual(cap,{...presentationCapabilitiesForVersion(30),schemaVersion:31,nativeFilmedPlanning:'frozen-topology-v2'});
  assert.equal(validatePresentationCapabilities(parsed(31),{expectedVersion:31}),cap);
  for(const version of [2,30])assert.equal(Object.hasOwn(presentationCapabilitiesForVersion(version),'nativeFilmedPlanning'),false);
  assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
  assert.throws(()=>validatePresentationCapabilities(parsed(30),{expectedVersion:31}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(30),nativeFilmedPlanning:'frozen-topology-v2'}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(31),nativeFilmedPlanning:'unverified'}),invalid);
  for(const malformed of ['60','031','31.0',' 31','31 ','31, 31','31, 30',31,new String('31')])assert.throws(()=>negotiatePresentationCapabilityVersion(malformed),unsupported);
});

test('v32 explicitly adds proposed rest clips in a rotation without changing v31 or the default', () => {
  assert.equal(negotiatePresentationCapabilityVersion('32'),32);
  const cap=presentationCapabilitiesForVersion(32);
  assert.deepEqual(cap,{...presentationCapabilitiesForVersion(31),schemaVersion:32,idleRotationOffers:'rest-proposals-v1'});
  assert.equal(validatePresentationCapabilities(parsed(32),{expectedVersion:32}),cap);
  for(const version of [2,28,31])assert.equal(Object.hasOwn(presentationCapabilitiesForVersion(version),'idleRotationOffers'),false);
  assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
  assert.throws(()=>validatePresentationCapabilities(parsed(31),{expectedVersion:32}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(31),idleRotationOffers:'rest-proposals-v1'}),invalid);
  for(const malformed of ['60','032','32.0','32, 32','32, 31',32])assert.throws(()=>negotiatePresentationCapabilityVersion(malformed),unsupported);
});

test('v33 explicitly adds the lane miljöbild without changing v32 or the default', () => {
  assert.equal(negotiatePresentationCapabilityVersion('33'),33);
  const cap=presentationCapabilitiesForVersion(33);
  assert.deepEqual(cap,{...presentationCapabilitiesForVersion(32),schemaVersion:33,laneIllustration:'environment-image-v1'});
  assert.equal(validatePresentationCapabilities(parsed(33),{expectedVersion:33}),cap);
  for(const version of [2,31,32])assert.equal(Object.hasOwn(presentationCapabilitiesForVersion(version),'laneIllustration'),false);
  assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
  assert.throws(()=>validatePresentationCapabilities(parsed(32),{expectedVersion:33}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(32),laneIllustration:'environment-image-v1'}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(33),laneIllustration:'unverified'}),invalid);
  for(const malformed of ['60','033','33.0',' 33','33 ','33, 33','33, 32',33,new String('33')])assert.throws(()=>negotiatePresentationCapabilityVersion(malformed),unsupported);
});

test('v34 explicitly adds frozen studio filmed profiles on top of v33 without changing v33 or the default', () => {
  assert.equal(negotiatePresentationCapabilityVersion('34'),34);
  const cap=presentationCapabilitiesForVersion(34);
  assert.deepEqual(cap,{...presentationCapabilitiesForVersion(33),schemaVersion:34,filmedProfiles:'frozen-studio-profile-v1'});
  assert.equal(cap.laneIllustration,'environment-image-v1','v34 keeps the v33 miljöbild reader');
  assert.equal(validatePresentationCapabilities(parsed(34),{expectedVersion:34}),cap);
  for(const version of [2,32,33])assert.equal(Object.hasOwn(presentationCapabilitiesForVersion(version),'filmedProfiles'),false);
  assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
  assert.throws(()=>validatePresentationCapabilities(parsed(33),{expectedVersion:34}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(33),filmedProfiles:'frozen-studio-profile-v1'}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(34),filmedProfiles:'live-project'}),invalid);
  const {laneIllustration:_omitted,...withoutIllustration}=parsed(34);
  assert.throws(()=>validatePresentationCapabilities(withoutIllustration,{expectedVersion:34}),invalid);
  for(const malformed of ['60','034','34.0',' 34','34 ','34, 34','34, 33',34,new String('34')])assert.throws(()=>negotiatePresentationCapabilityVersion(malformed),unsupported);
});

test('v37 adds only the published standard pointer and preserves the v36 contract',()=>{
  const current=presentationCapabilitiesForVersion(37);
  assert.deepEqual(current,{...presentationCapabilitiesForVersion(36),schemaVersion:37,standardAppearance:'published-reference-v1'});
  assert.equal(negotiatePresentationCapabilityVersion('37'),37);
  assert.equal(validatePresentationCapabilities(parsed(37),{expectedVersion:37}),current);
  assert.throws(()=>validatePresentationCapabilities(parsed(36),{expectedVersion:37}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(37),standardAppearance:'latest-draft'}),invalid);
});

test('v36 explicitly reads permanent layer tombstones while retaining every older contract',()=>{
 const current=presentationCapabilitiesForVersion(36);
 assert.deepEqual(current,{...presentationCapabilitiesForVersion(35),schemaVersion:36,layerAssetDeletion:'project-tombstones-v1'});
 assert.equal(negotiatePresentationCapabilityVersion('36'),36);
 assert.equal(validatePresentationCapabilities(parsed(36),{expectedVersion:36}),current);
 assert.throws(()=>validatePresentationCapabilities(parsed(35),{expectedVersion:36}),invalid);
 assert.throws(()=>validatePresentationCapabilities({...parsed(36),layerAssetDeletion:'unfenced'}),invalid);
 assert.equal(Object.hasOwn(presentationCapabilitiesForVersion(35),'layerAssetDeletion'),false);
 assert.equal(negotiatePresentationCapabilityVersion(undefined),2);
});

test('negotiation preserves default v2 and opts into v3-v34 only with one exact supported header', () => {
  assert.equal(PRESENTATION_CAPABILITY_VERSION_HEADER, 'X-Presentation-Capability-Version');
  assert.equal(PRESENTATION_CAPABILITY_DEFAULT_VERSION, 2);
  for (const absent of [undefined, null]) assert.equal(negotiatePresentationCapabilityVersion(absent), 2);
  assert.equal(negotiatePresentationCapabilityVersion('2'), 2);
  assert.equal(negotiatePresentationCapabilityVersion('3'), 3);
  assert.equal(negotiatePresentationCapabilityVersion('4'), 4);
  assert.equal(negotiatePresentationCapabilityVersion('5'), 5);
  assert.equal(negotiatePresentationCapabilityVersion('6'), 6);
  assert.equal(negotiatePresentationCapabilityVersion('7'), 7);
  assert.equal(negotiatePresentationCapabilityVersion('8'), 8);
  assert.equal(negotiatePresentationCapabilityVersion('9'), 9);
  assert.equal(negotiatePresentationCapabilityVersion('10'), 10);
  assert.equal(negotiatePresentationCapabilityVersion('11'), 11);
  assert.equal(negotiatePresentationCapabilityVersion('12'), 12);
  assert.equal(negotiatePresentationCapabilityVersion('13'), 13);
  assert.equal(negotiatePresentationCapabilityVersion('14'), 14);
  assert.equal(negotiatePresentationCapabilityVersion('15'), 15);
  assert.equal(negotiatePresentationCapabilityVersion('16'), 16);
  assert.equal(negotiatePresentationCapabilityVersion('17'), 17);
  assert.equal(negotiatePresentationCapabilityVersion('18'), 18);
  assert.equal(negotiatePresentationCapabilityVersion('19'), 19);
  assert.equal(negotiatePresentationCapabilityVersion('20'), 20);
  assert.equal(negotiatePresentationCapabilityVersion('21'), 21);
  assert.equal(negotiatePresentationCapabilityVersion('22'), 22);
  assert.equal(negotiatePresentationCapabilityVersion('23'), 23);
  assert.equal(negotiatePresentationCapabilityVersion('24'), 24);
  assert.equal(negotiatePresentationCapabilityVersion('25'), 25);
  assert.equal(negotiatePresentationCapabilityVersion('26'), 26);
  assert.equal(negotiatePresentationCapabilityVersion('27'), 27);
  assert.equal(negotiatePresentationCapabilityVersion('28'), 28);
  assert.equal(negotiatePresentationCapabilityVersion('29'), 29);
  assert.equal(negotiatePresentationCapabilityVersion('30'), 30);
  assert.equal(negotiatePresentationCapabilityVersion('31'), 31);
  assert.equal(negotiatePresentationCapabilityVersion('32'), 32);
  assert.equal(negotiatePresentationCapabilityVersion('33'), 33);
  assert.equal(negotiatePresentationCapabilityVersion('34'), 34);
  for (const malformed of ['', '1', '60', '034', '34, 34', '033', '33, 33', '032', '32, 32', '031', '31, 31', '31, 30', '030', '30, 30', '029', '29, 29', '28, 28', '028', '27, 27', '027', '026', '26, 26', '025', '25, 25', '024', '24, 24', '023', '23, 23', '022', '22, 22', '021', '21, 21', '020', '20, 20', '019', '19, 19', '018', '18, 18', '017', '17, 17', '016', '16, 16', '015', '15, 15', '014', '14, 14', '013', '13, 13', '012', '12, 12', '011', '11, 11', '010', '10, 10', '09', '9, 9', '08', '8, 8', '07', '7, 7', '06', '6, 6', '05', '5, 5', '4, 5', '04', '4, 4', '3, 4', '03', '3.0', ' 3', '3 ', '3, 3', '2, 3', 3, [], {}, new String('3')]) {
    assert.throws(() => negotiatePresentationCapabilityVersion(malformed), unsupported);
  }
});

test('v1-v34 exact representations advertise features while the legacy ID list never becomes registry authority', () => {
  const shared = { registeredDealerIds: ['nora'], compositing: 'per-clip' };
  assert.deepEqual(presentationCapabilitiesForVersion(1), { schemaVersion: 1, ...shared });
  assert.deepEqual(presentationCapabilitiesForVersion(2), { schemaVersion: 2, ...shared, rooms: 'operator-owned-v2' });
  assert.deepEqual(presentationCapabilitiesForVersion(3), { schemaVersion: 3, ...shared, rooms: 'operator-owned-v2',
    registeredDealerMode: 'saved-registry-idle-v1', frozenDealerIdle: 'operator-package-v2' });
  assert.deepEqual(presentationCapabilitiesForVersion(4), { schemaVersion: 4, ...shared, rooms: 'operator-owned-v2',
    registeredDealerMode: 'saved-registry-idle-v1', frozenDealerIdle: 'operator-package-v2', frozenDealerEvents: 'operator-package-v3' });
  assert.deepEqual(presentationCapabilitiesForVersion(5), {...presentationCapabilitiesForVersion(4),schemaVersion:5,dealerLifecycle:'trash-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(6), {...presentationCapabilitiesForVersion(5),schemaVersion:6,resourceLifecycle:'operator-room-archive-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(9), {...presentationCapabilitiesForVersion(8),schemaVersion:9,rouletteRooms:'european-single-zero-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(10), {...presentationCapabilitiesForVersion(9),schemaVersion:10,dealerSets:'authoring-categories-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(11), {...presentationCapabilitiesForVersion(10),schemaVersion:11,materialTrash:'detached-assets-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(12), {...presentationCapabilitiesForVersion(11),schemaVersion:12,mediaAlpha:'png-vp9-v1',rouletteMedia:'action-pose-slots-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(13), {...presentationCapabilitiesForVersion(12),schemaVersion:13,tableGame:'immutable-game-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(14), {...presentationCapabilitiesForVersion(13),schemaVersion:14,dealerCategoryTrash:'retained-categories-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(15), {...presentationCapabilitiesForVersion(14),schemaVersion:15,rouletteIdle:'explicit-game-idle-v1',rouletteStart:'explicit-game-start-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(16), {...presentationCapabilitiesForVersion(15),schemaVersion:16,blackjackTableGeometry:'asset-static-anchors-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(17), {...presentationCapabilitiesForVersion(16),schemaVersion:17,recordedSpeech:'exact-take-review-v1',filmedDealVariants:'sixteen-explicit-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(18), {...presentationCapabilitiesForVersion(17),schemaVersion:18,presentationCompression:'gzip-brotli-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(19), {...presentationCapabilitiesForVersion(18),schemaVersion:19,blackjackBetMode:'under-cards-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(20), {...presentationCapabilitiesForVersion(19),schemaVersion:20,speechSlots:'explicit-line-standard-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(21), {...presentationCapabilitiesForVersion(20),schemaVersion:21,blackjackAnchors:'v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(22), {...presentationCapabilitiesForVersion(21),schemaVersion:22,clipPoses:'vila-redo-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(23), {...presentationCapabilitiesForVersion(22),schemaVersion:23,roomGameConfigs:'administration-drafts-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(24), {...presentationCapabilitiesForVersion(23),schemaVersion:24,layerPlayback:'table-and-jitter-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(25), {...presentationCapabilitiesForVersion(24),schemaVersion:25,blackjackAutoScale:'dealer-source-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(8), {...presentationCapabilitiesForVersion(7),schemaVersion:8,backgroundPlayback:'rules-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(28), {...presentationCapabilitiesForVersion(27),schemaVersion:28,idleRotation:'pose-graph-v1'});
  assert.deepEqual(presentationCapabilitiesForVersion(29),{...presentationCapabilitiesForVersion(28),schemaVersion:29,mediaTiming:'byte-bound-timeline-v1',extendedPresentation:'bounded-envelope-v2'});
  for (const version of versions) {
    const input = parsed(version), checked = validatePresentationCapabilities(input);
    assert.deepEqual(checked, input); assert.ok(Object.isFrozen(checked)); assert.ok(Object.isFrozen(checked.registeredDealerIds));
    input.registeredDealerIds[0] = 'johanna'; input.compositing = 'anything';
    assert.equal(checked.registeredDealerIds[0], 'nora'); assert.equal(checked.compositing, 'per-clip');
    assert.throws(() => checked.registeredDealerIds.push('johanna'), TypeError);
  }
});

test('expected-version validation rejects downgrade even when the old response is otherwise valid', () => {
  for (const version of versions) {
    assert.equal(validatePresentationCapabilities(parsed(version), { expectedVersion: version }).schemaVersion, version);
    for (const expected of versions.filter(expected => expected !== version)) {
      assert.throws(() => validatePresentationCapabilities(parsed(version), { expectedVersion: expected }), invalid);
    }
  }
  for (const version of [undefined, null, 0, 60, '4', '3', 3.1, {}, []]) assert.throws(() => presentationCapabilitiesForVersion(version), invalid);
  assert.throws(() => validatePresentationCapabilities(parsed(3), { expectedVersion: '3' }), invalid);
});

test('each schema rejects missing/extra properties and altered feature values', () => {
  for (const version of versions) {
    const input = parsed(version);
    for (const key of Object.keys(input)) { const missing = { ...input }; delete missing[key]; assert.throws(() => validatePresentationCapabilities(missing), invalid); }
    for (const [key, value] of [['extra', true], ['schemaVersion', String(version)], ['compositing', 'layered'], ['registeredDealerIds', []],
      ['registeredDealerIds', ['nora', 'johanna']], ['registeredDealerIds', ['johanna']], ['registeredDealerIds', ['Nora']], ['registeredDealerIds', null]]) {
      assert.throws(() => validatePresentationCapabilities({ ...input, [key]: value }), invalid);
    }
    if (version >= 2) assert.throws(() => validatePresentationCapabilities({ ...input, rooms: 'any-room' }), invalid);
    if (version >= 4) assert.throws(() => validatePresentationCapabilities({ ...input, frozenDealerEvents: 'latest-draft' }), invalid);
    if (version >= 5) assert.throws(() => validatePresentationCapabilities({...input,dealerLifecycle:'unchecked-purge'}),invalid);
    if(version>=7)assert.throws(()=>validatePresentationCapabilities({...input,dealerArchiveCascade:'unchecked'}),invalid);
    if(version>=9)assert.throws(()=>validatePresentationCapabilities({...input,rouletteRooms:'double-zero'}),invalid);
    if(version>=10)assert.throws(()=>validatePresentationCapabilities({...input,dealerSets:'frozen-package-versions'}),invalid);
    if(version>=11)assert.throws(()=>validatePresentationCapabilities({...input,materialTrash:'hidden-active-links'}),invalid);
    if(version>=12){assert.throws(()=>validatePresentationCapabilities({...input,mediaAlpha:'unverified'}),invalid);assert.throws(()=>validatePresentationCapabilities({...input,rouletteMedia:'blackjack-slots'}),invalid);}
    if(version>=34)assert.throws(()=>validatePresentationCapabilities({...input,filmedProfiles:'live-project'}),invalid);
    if(version>=33)assert.throws(()=>validatePresentationCapabilities({...input,laneIllustration:'unverified'}),invalid);
    if(version>=32)assert.throws(()=>validatePresentationCapabilities({...input,idleRotationOffers:'any-clip'}),invalid);
    if(version>=31)assert.throws(()=>validatePresentationCapabilities({...input,nativeFilmedPlanning:'unverified'}),invalid);
    if(version>=30)assert.throws(()=>validatePresentationCapabilities({...input,recordedEmbeddedAv:'unverified'}),invalid);
    if(version>=29){
      assert.throws(()=>validatePresentationCapabilities({...input,mediaTiming:'approximate'}),invalid);
      assert.throws(()=>validatePresentationCapabilities({...input,extendedPresentation:'unbounded'}),invalid);
    }
    if(version>=28)assert.throws(()=>validatePresentationCapabilities({...input,idleRotation:'unchecked'}),invalid);
    if(version>=17)assert.throws(()=>validatePresentationCapabilities({...input,recordedSpeech:'approximate-duration'}),invalid);
    if(version>=18)assert.throws(()=>validatePresentationCapabilities({...input,presentationCompression:'unbounded'}),invalid);
    if(version>=19)assert.throws(()=>validatePresentationCapabilities({...input,blackjackBetMode:'unbound'}),invalid);
    if(version>=17)assert.throws(()=>validatePresentationCapabilities({...input,filmedDealVariants:'unbounded'}),invalid);
    if(version>=8)assert.throws(()=>validatePresentationCapabilities({...input,backgroundPlayback:'unbounded'}),invalid);
    if (version >= 3) {
      assert.throws(() => validatePresentationCapabilities({ ...input, registeredDealerMode: 'caller-registry' }), invalid);
      assert.throws(() => validatePresentationCapabilities({ ...input, frozenDealerIdle: 'latest-draft' }), invalid);
    }
  }
});

test('untrusted prototypes, accessors, hidden or symbol properties cannot widen the portable payload', () => {
  for (const value of [undefined, null, [], true, 3, '3', Object.create(parsed(3))]) assert.throws(() => validatePresentationCapabilities(value), invalid);
  const nullPrototype = Object.assign(Object.create(null), parsed(3));
  assert.equal(validatePresentationCapabilities(nullPrototype).schemaVersion, 3);
  for (const property of ['hidden', Symbol('hidden')]) {
    const input = parsed(3); Object.defineProperty(input, property, { value: true });
    assert.throws(() => validatePresentationCapabilities(input), invalid);
  }
  const accessor = parsed(3); Object.defineProperty(accessor, 'schemaVersion', { get() { assert.fail('payload accessor executed'); }, enumerable: true });
  assert.throws(() => validatePresentationCapabilities(accessor), invalid);
  for (const decorate of [ids => Object.defineProperty(ids, 'hidden', { value: true }), ids => { ids[Symbol('hidden')] = true; },
    ids => Object.defineProperty(ids, '0', { get() { assert.fail('array accessor executed'); }, enumerable: true }), ids => Object.setPrototypeOf(ids, null)]) {
    const input = parsed(3); decorate(input.registeredDealerIds); assert.throws(() => validatePresentationCapabilities(input), invalid);
  }
});


test('v38 requires frozen source room binding with current access authority',()=>{
 const current=presentationCapabilitiesForVersion(38);
 assert.deepEqual(current,{...presentationCapabilitiesForVersion(37),schemaVersion:38,sceneRetirement:'frozen-room-binding-v1'});
 assert.equal(negotiatePresentationCapabilityVersion('38'),38);
 assert.deepEqual(validatePresentationCapabilities(parsed(38),{expectedVersion:38}),current);
 assert.throws(()=>validatePresentationCapabilities(parsed(37),{expectedVersion:38}),invalid);
});

test('v39 explicitly negotiates retained room-local bindings without changing older contracts',()=>{
 const current=presentationCapabilitiesForVersion(39);
 assert.deepEqual(current,{...presentationCapabilitiesForVersion(38),schemaVersion:39,dealerRetirement:'room-scoped-bindings-v1'});
 assert.equal(negotiatePresentationCapabilityVersion('39'),39);
 assert.deepEqual(validatePresentationCapabilities(parsed(39),{expectedVersion:39}),current);
 assert.throws(()=>validatePresentationCapabilities(parsed(38),{expectedVersion:39}),invalid);
 assert.throws(()=>validatePresentationCapabilities({...parsed(39),dealerRetirement:'unscoped'}),invalid);
});
test('v41 explicitly negotiates scoped absence while all earlier capability responses remain unchanged',()=>{
  const old=presentationCapabilitiesForVersion(40),next=presentationCapabilitiesForVersion(41);
  assert.deepEqual(next,{...old,schemaVersion:41,presentationRetirement:'scoped-absence-v1'});
  assert.equal(old.presentationRetirement,undefined);
  assert.deepEqual(validatePresentationCapabilities(next,{expectedVersion:41}),next);
  assert.throws(()=>validatePresentationCapabilities(old,{expectedVersion:41}),invalid);
  assert.equal(negotiatePresentationCapabilityVersion('41'),41);
});

// v50: the engine advertises the largest presentation envelope it reads, as a number. Admin
// compares it with sizes, so a string (or any other value) is a different contract and invalid.
test('v50 advertises packageLimit as the number 122880 on top of v49 and v49 stays unchanged',()=>{
  const before=presentationCapabilitiesForVersion(49),current=presentationCapabilitiesForVersion(50);
  assert.deepEqual(current,{...before,schemaVersion:50,packageLimit:122880});
  assert.equal(typeof current.packageLimit,'number');assert.equal(current.packageLimit,PRESENTATION_PACKAGE_LIMIT);
  assert.match(JSON.stringify(current),/"packageLimit":122880[,}]/);
  assert.equal(Object.hasOwn(before,'packageLimit'),false);
  assert.equal(negotiatePresentationCapabilityVersion('50'),50);
  assert.equal(validatePresentationCapabilities(parsed(50),{expectedVersion:50}),current);
  assert.throws(()=>validatePresentationCapabilities(parsed(49),{expectedVersion:50}),invalid);
  for(const packageLimit of ['122880',122880.5,30720,131072,null])
    assert.throws(()=>validatePresentationCapabilities({...parsed(50),packageLimit},{expectedVersion:50}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(49),packageLimit:122880}),invalid);
  assert.ok(Buffer.byteLength(JSON.stringify(current))<=4096);
});

// v51: the engine reads a package of up to 1 048 576 bytes of JSON in an envelope of up to 262 144
// characters and says so as numbers. v50 keeps its exact 122 880, so an Admin that reads v50 is unaffected.
test('v51 advertises packageOutputLimit 1048576, packageNodeLimit 100000 and packageLimit 262144 as numbers; v50 stays unchanged',()=>{
  const before=presentationCapabilitiesForVersion(50),current=presentationCapabilitiesForVersion(51);
  assert.deepEqual(current,{...before,schemaVersion:51,packageLimit:262144,packageOutputLimit:1048576,packageNodeLimit:100000});
  assert.equal(current.packageLimit,PRESENTATION_PACKAGE_READ_LIMIT);assert.equal(current.packageOutputLimit,PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT);
  assert.equal(current.packageNodeLimit,PRESENTATION_PACKAGE_READ_NODE_LIMIT);
  // Every reader's canonical text (hashes and comparisons of the whole package) takes the advertised values.
  assert.ok(STUDIO_CANONICAL_NODE_LIMIT>=PRESENTATION_PACKAGE_READ_NODE_LIMIT&&STUDIO_JSON_LIMIT>=PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT);
  assert.equal(before.packageLimit,122880);assert.equal(Object.hasOwn(before,'packageOutputLimit'),false);assert.equal(Object.hasOwn(before,'packageNodeLimit'),false);
  for(const packageNodeLimit of ['100000',20000,null])
    assert.throws(()=>validatePresentationCapabilities({...parsed(51),packageNodeLimit},{expectedVersion:51}),invalid);
  assert.match(JSON.stringify(current),/"packageOutputLimit":1048576[,}]/);
  assert.equal(negotiatePresentationCapabilityVersion('51'),51);
  assert.equal(validatePresentationCapabilities(parsed(51),{expectedVersion:51}),current);
  assert.throws(()=>validatePresentationCapabilities(parsed(50),{expectedVersion:51}),invalid);
  assert.throws(()=>validatePresentationCapabilities(parsed(51),{expectedVersion:50}),invalid);
  for(const packageOutputLimit of ['1048576',1048576.5,262144,2097152,null])
    assert.throws(()=>validatePresentationCapabilities({...parsed(51),packageOutputLimit},{expectedVersion:51}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(51),packageLimit:122880},{expectedVersion:51}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(50),packageOutputLimit:1048576}),invalid);
  assert.ok(Buffer.byteLength(JSON.stringify(current))<=4096);
});

// v54: a transition.scene record may carry the dealer's green key (a dealer-plane Till bord / Från bord clip on green
// screen). Older readers reject that compositing, so Admin registers one only after the engine advertises v54.
test('v54 advertises the dealer-plane scene transition on top of v53 and v53 stays unchanged',()=>{
  const before=presentationCapabilitiesForVersion(53),current=presentationCapabilitiesForVersion(54);
  assert.deepEqual(current,{...before,schemaVersion:54,sceneTransitionDealerPlane:'green-key-dealer-layer-v1'});
  assert.equal(before.sceneTransitionDealerPlane,undefined);
  assert.equal(negotiatePresentationCapabilityVersion('54'),54);
  assert.equal(validatePresentationCapabilities(parsed(54),{expectedVersion:54}),current);
  assert.throws(()=>validatePresentationCapabilities(parsed(53),{expectedVersion:54}),invalid);
  assert.throws(()=>validatePresentationCapabilities({...parsed(54),sceneTransitionDealerPlane:'unknown'}),invalid);
  assert.ok(Buffer.byteLength(JSON.stringify(current))<=4096);
});

// v55: Bordsstandarden (seven phone seats, a table contour, the tray detail) on top of v54's dealer-plane scene transition.
test('v55 adds Bordsstandarden (seven phone seats, a table contour, the tray detail) on top of v54, which stays unchanged', () => {
  const v54 = presentationCapabilitiesForVersion(54), v55 = presentationCapabilitiesForVersion(55);
  assert.equal(v54.tableStandard, undefined);
  assert.deepEqual(v55, { ...v54, schemaVersion: 55, tableStandard: 'seven-seats-contour-tray-v1' });
  assert.equal(negotiatePresentationCapabilityVersion('55'), 55);
  assert.equal(validatePresentationCapabilities(parsed(55), { expectedVersion: 55 }), v55);
  assert.throws(() => validatePresentationCapabilities(parsed(54), { expectedVersion: 55 }), invalid);
  assert.throws(() => validatePresentationCapabilities({ ...parsed(55), tableStandard: 'unknown' }), invalid);
  assert.throws(() => negotiatePresentationCapabilityVersion('60'), unsupported);
  assert.ok(Buffer.byteLength(JSON.stringify(v55)) <= 4096);
});

test('v56 adds the pan depth (scene-standard.mjs) on top of v55, which stays unchanged', () => {
  const v55 = presentationCapabilitiesForVersion(55), v56 = presentationCapabilitiesForVersion(56);
  assert.equal(v55.sceneDepth, undefined);
  assert.deepEqual(v56, { ...v55, schemaVersion: 56, sceneDepth: 'pan-depth-v1' });
  assert.equal(negotiatePresentationCapabilityVersion('56'), 56);
  assert.deepEqual(validatePresentationCapabilities(structuredClone(v56), { expectedVersion: 56 }), v56);
  assert.throws(() => validatePresentationCapabilities(structuredClone(v55), { expectedVersion: 56 }));
  assert.throws(() => validatePresentationCapabilities({ ...structuredClone(v55), sceneDepth: 'pan-depth-v1' }));
  for (const malformed of ['60', '056', '56, 56']) assert.throws(() => negotiatePresentationCapabilityVersion(malformed));
  assert.ok(Buffer.byteLength(JSON.stringify(v56)) <= 4096);
});

test('v57 adds a detail behind the dealer (composition.details[].behind) on top of v56, which stays unchanged', () => {
  const v56 = presentationCapabilitiesForVersion(56), v57 = presentationCapabilitiesForVersion(57);
  assert.equal(v56.sceneDetailBehind, undefined);
  assert.deepEqual(v57, { ...v56, schemaVersion: 57, sceneDetailBehind: 'behind-dealer-v1' });
  assert.equal(negotiatePresentationCapabilityVersion('57'), 57);
  assert.deepEqual(validatePresentationCapabilities(structuredClone(v57), { expectedVersion: 57 }), v57);
  assert.throws(() => validatePresentationCapabilities(structuredClone(v56), { expectedVersion: 57 }));
  assert.throws(() => validatePresentationCapabilities({ ...structuredClone(v56), sceneDetailBehind: 'behind-dealer-v1' }));
  for (const malformed of ['60', '057', '57, 57']) assert.throws(() => negotiatePresentationCapabilityVersion(malformed));
  assert.ok(Buffer.byteLength(JSON.stringify(v57)) <= 4096);
});

test('v58 adds the dealer talbank (dealers[].movingSpeech) on top of v57, which stays unchanged', () => {
  const v57 = presentationCapabilitiesForVersion(57), v58 = presentationCapabilitiesForVersion(58);
  assert.equal(v57.movingSpeech, undefined);
  assert.deepEqual(v58, { ...v57, schemaVersion: 58, movingSpeech: 'dealer-bank-registration-v1' });
  assert.equal(negotiatePresentationCapabilityVersion('58'), 58);
  assert.deepEqual(validatePresentationCapabilities(structuredClone(v58), { expectedVersion: 58 }), v58);
  assert.throws(() => validatePresentationCapabilities(structuredClone(v57), { expectedVersion: 58 }));
  assert.throws(() => validatePresentationCapabilities({ ...structuredClone(v57), movingSpeech: 'dealer-bank-registration-v1' }));
  for (const malformed of ['058', '58, 58']) assert.throws(() => negotiatePresentationCapabilityVersion(malformed));
  assert.ok(Buffer.byteLength(JSON.stringify(v58)) <= 4096);
});

test('v59 adds the dealer GPU endpoint (dealers[].movingEndpoint) on top of v58, which stays unchanged', () => {
  const v58 = presentationCapabilitiesForVersion(58), v59 = presentationCapabilitiesForVersion(59);
  assert.equal(v58.movingEndpoint, undefined);
  assert.deepEqual(v59, { ...v58, schemaVersion: 59, movingEndpoint: 'dealer-endpoint-registration-v1' });
  assert.equal(negotiatePresentationCapabilityVersion('59'), 59);
  assert.deepEqual(validatePresentationCapabilities(structuredClone(v59), { expectedVersion: 59 }), v59);
  assert.throws(() => validatePresentationCapabilities(structuredClone(v58), { expectedVersion: 59 }));
  assert.throws(() => validatePresentationCapabilities({ ...structuredClone(v58), movingEndpoint: 'dealer-endpoint-registration-v1' }));
  for (const malformed of ['60', '059', '59, 59']) assert.throws(() => negotiatePresentationCapabilityVersion(malformed));
  assert.ok(Buffer.byteLength(JSON.stringify(v59)) <= 4096);
});
