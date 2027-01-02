// Kvittot för speglingen ur games. ta-in.ts skriver det. Ändra det aldrig för hand.
// `fore` är avtrycket (sha256) av filen i games och `efter` av vår. Båda räknas med radslutet LF.
export const KVITTO: {
  readonly fran: string;
  readonly filer: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string }>>;
} = {
  fran: 'f36c21ae2fd7332102a4e2fe41bd583e150e8770',
  filer: {
    'leder.json': {
      ur: 'gemensamt/rigg/leder.json',
      fore: '1af874c04535d4157a83d8bafa8cd3e2cc18cd58a51eeef317a8229e4b6ead54',
      efter: '1af874c04535d4157a83d8bafa8cd3e2cc18cd58a51eeef317a8229e4b6ead54',
    },
    'mimik.json': {
      ur: 'gemensamt/rigg/mimik.json',
      fore: '177f279bfe7a363409c65db440c2a881a7a4b2d119e01e721456e4a7819509de',
      efter: '177f279bfe7a363409c65db440c2a881a7a4b2d119e01e721456e4a7819509de',
    },
    'handprofiler.json': {
      ur: 'gemensamt/rigg/handprofiler.json',
      fore: 'e08cbc94ee5d3cbca5ca08f4d537ef48ed70a906f5503453471509c8235e3138',
      efter: 'e08cbc94ee5d3cbca5ca08f4d537ef48ed70a906f5503453471509c8235e3138',
    },
    'standard.json': {
      ur: 'gemensamt/rigg/standard.json',
      fore: '0d64aa4caf7759a1d64fda6f65c3b7e3c245643d801d5dc33343e20d5518667e',
      efter: '0d64aa4caf7759a1d64fda6f65c3b7e3c245643d801d5dc33343e20d5518667e',
    },
    'glb.ts': {
      ur: 'rorelser/rigg/glb.ts',
      fore: 'f270f56462216bbccb74841a8a398a376fdfb288d1679a62e7980c33c8a41d9a',
      efter: '177e6ea61d7673043f99c2b94a6f8c1bd38fdbc468e48f500f2abeb690336dac',
    },
    'figur/figure-model.ts': {
      ur: 'rorelser/rigg/dockan/kropp/figure-model.ts',
      fore: 'dbc55c7434392b866dd6e9d6998f7a21d907e7512c13c98271852f364bf425a1',
      efter: 'a1f7816e24cb69a669e83c662d90c1729a7d30043031e750de676c80400bba85',
    },
    'figur/doll.ts': {
      ur: 'rorelser/rigg/dockan/kropp/doll.ts',
      fore: '28739a68e0ff7402fdccd54fd4d27be492010c2c7a33a6b3f812567e4961c69b',
      efter: 'e564f575a25f6621c0449c196353933b5a5007a50c31cdbd4ddea8e2d681b2f6',
    },
    'figur/hand-rule.ts': {
      ur: 'rorelser/rigg/dockan/kropp/hand-rule.ts',
      fore: '345e0349c5c7b243c3eb98116799b2895cc3120af6e59b3fb1f7fe154ca3cade',
      efter: 'ba9c3554f5ed4fcd5bd62c1cbb987ad1ae068e9e3d5c9d7d107b5fc007078e35',
    },
    'figur/hand-pose.ts': {
      ur: 'rorelser/rigg/dockan/kropp/hand-pose.ts',
      fore: '21dd8e823de66dc75780064ae264cd54c14c75c93aac01a5a0ec825d9ae44f70',
      efter: '1e8e6937c76c7a9c2ec100352145e3ca8d67d3d6201833b5d199edab81f18fce',
    },
    'figur/armbage.ts': {
      ur: 'rorelser/rigg/dockan/kropp/armbage.ts',
      fore: '3c3f717d39bf1e2a940b408c4b14e4b90a6c1235691d49ccd881772fbae70189',
      efter: 'b3cf57f3bd84d7de2ecb868fdd4b97c68ffa1986b03a06e1d1b6526d4f3c2ec8',
    },
    'figur/korttumboj.ts': {
      ur: 'rorelser/rigg/dockan/kropp/korttumboj.ts',
      fore: '6b381f504c253ed0af3333f889ef26d60393b6e2efe4e0fdcc4858bba208cfa4',
      efter: 'b476dca74c7444a9b2df13f322a2d353b268588b68ca03384edc9734d77969df',
    },
    'figur/fingertopp.ts': {
      ur: 'rorelser/rigg/dockan/kropp/fingertopp.ts',
      fore: '20315b22358bc0a269c62232460adf5584eb0689e4088ed38a66fb6ce1f56f07',
      efter: '93b0ccf8a8bca29e4387bd779a2cc87d6b790c52f1cda50e59e6d15b7e958be1',
    },
    'figur/vilohand.ts': {
      ur: 'rorelser/rigg/dockan/kropp/vilohand.ts',
      fore: 'f9d8655734fe076021f42228ab605cee2f5bba0d17da8eee6fbea5e5b03fdcf2',
      efter: '2a0577784f19a3aebb86166056ffffbefefdd4f2568cf388470a992e953208a0',
    },
    'figur/armbagslyft.ts': {
      ur: 'rorelser/rigg/armbagslyft.ts',
      fore: 'a6025c0456461b4c4c65f500e09e96be6f4ef8e88d61b682c9da9207f656041f',
      efter: 'fc5b5bee75100f90b9ad23c477776f3dc9e02cdde9793c31bc9e6b1a894bfa9d',
    },
    'figur/bordskontakt.ts': {
      ur: 'rorelser/rigg/bordskontakt.ts',
      fore: '7b59f7f81564dfff4c17c70fac8389787ef221b160a28cc1836355c4941f6007',
      efter: '90622756270d11450f6bde0286b83e5d198fb13692b3972c87b1f97a2da07629',
    },
    'figur/fingergrepp.ts': {
      ur: 'rorelser/rigg/fingergrepp.ts',
      fore: '0f491294cc563e0b552679cbe46071ead3ea914c1248a540c88ad9ea3c001092',
      efter: 'e858059c4ac47d0b1328b2595b694fefc5b4d3b2bc8e2e1b0e6f6a5f836fa96b',
    },
    'figur/kortgrepp.ts': {
      ur: 'rorelser/rigg/kortgrepp.ts',
      fore: 'aaed1e8c4550848506511ca4c57c1cc50bd3ede28fbe742a523410386127e4cb',
      efter: '3002dc925adc61815ec985959011ed4204cecf192dbb51f2c8b8b06fd36bda9e',
    },
    'figur/individuell.ts': {
      ur: 'rorelser/rigg/individuell.ts',
      fore: '76471e41665463b31910234bc77daa3ca373ac22eea97322d3a9d1a57aa9f493',
      efter: '71c0b0622d68b8abab75b78cf38a7bcf57766bd64283f8b626737f927245561a',
    },
    'figur/handmatt.ts': {
      ur: 'rorelser/rigg/handmatt.ts',
      fore: '0ff4df0b90bcbb6d59ee9911d7ba2abbe93c580a5ef39b603ad119de9bf9bf1c',
      efter: 'e9927c1dc5015971e2c4e04e157360102e70dacc6e5a03c0cef164bdf6a89e27',
    },
    'figur/sarg.ts': {
      ur: 'rorelser/rigg/sarg.ts',
      fore: '27a0c92229afd527355eb07dc5980db4410912c57f5ea4e1a4073d2041880ded',
      efter: 'e9c50cf9cc68099c55c6897e229c7db0eee43e0ed3e29930c363b7eae99e98b4',
    },
    'figur/handplan.ts': {
      ur: 'rorelser/rigg/handplan.ts',
      fore: 'f814c568ca9f8ee9690fef79705c22e66bce3e95a741156f7fd322aea3dc0951',
      efter: 'cd32518fdf8f4d0aab10cc39b2de678b18e2514de75e92de42ef4b02a19c92de',
    },
    'figur/handankare.ts': {
      ur: 'rorelser/rigg/standarden/handankare.ts',
      fore: 'e0e8b9921b2ca42f4d6c7933d9edde92c0847f07cc2b06538f82577e3d312968',
      efter: 'd0198d2a8844510e7722136144eeb09a2f11405ca7c6275b9d987af92e18c2b6',
    },
    'figur/skogrepp.ts': {
      ur: 'rorelser/rigg/standarden/skogrepp.ts',
      fore: '1a6dee8fcf0d3377b4490f38a8a79a82a7ec5a7e9ad7ef4e0f6cd00b0e277633',
      efter: 'bf9e36401474a7c9c0665a7fb4f745f3586af9a396de6b0e871577b0e7523610',
    },
    'figur/hand.ts': {
      ur: 'gemensamt/rigg/hand.ts',
      fore: '3a45dc594b4ed468701b1ade4da93f2ea7921f4973e129b5dcd45c58f4e6533c',
      efter: 'f9ed524f5525409af01fbb8063a88a562cb70d0d7fb65ae11e89ca2d66fb54e4',
    },
    'figur/rigg.ts': {
      ur: 'rorelser/rigg/standarden/rigg.ts',
      fore: 'd26a451b164fa828d9c82c7896a632fe66cc2f6171d6a48e2a73b18742d5bab9',
      efter: 'bcb3a3ca5a83144bd4548cdfeef615514e3abaebb7a6ac34065802242bbcd896',
    },
    'figur/hojd.ts': {
      ur: 'gemensamt/hojd.ts',
      fore: 'dc1d0d4573cb8c9fcf73b5a121fe4ef2cfed270081fbca06813276ef9488b461',
      efter: '0d26f5daaff9e29e70d7164f1eb1bc8eb4830182f7b33899832d63295ea7268a',
    },
    'figur/spar.ts': {
      ur: 'rorelser/spar.ts',
      fore: 'b678baa18dc69e138a76902a12dab87d980d9c7f7250fb57c529113f7b70fe08',
      efter: '415fd7ac61ac0db970b8725ac09e9cce42231bedc4018b6566548499fbaf4f3c',
    },
  },
};
