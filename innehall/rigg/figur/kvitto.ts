// Kvittot för speglingen ur games. ta-in.ts skriver det. Ändra det aldrig för hand.
// `fore` är avtrycket (sha256) av filen i games och `efter` av vår. Båda räknas med radslutet LF.
export const KVITTO: {
  readonly fran: string;
  readonly filer: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string }>>;
} = {
  fran: 'dbeffa6',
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
      fore: '7b95c921fcee6fbe1a5940c4b3917774d59989b7a5e622167762a42eca9e2aa5',
      efter: '7b95c921fcee6fbe1a5940c4b3917774d59989b7a5e622167762a42eca9e2aa5',
    },
    'glb.ts': {
      ur: 'rorelser/rigg/glb.ts',
      fore: '40cee2c1a17c5df970072acdb7fdf4caa69ebf8054d1379d168d6349b985663b',
      efter: 'bf3ad30b9f5de3ecca9b993ad1cf7ea64139dc84579216c63d2d85145be81876',
    },
    'figur/figure-model.ts': {
      ur: 'rorelser/rigg/dockan/kropp/figure-model.ts',
      fore: '25cc08726465d8e9227ce006d689c4bf11d1e082970ca4b8e2ce46167ee76ae4',
      efter: 'b4b77fdc9b96410ec47915dd2b0e543785ba43c3edfdb0a312ac419152c28b50',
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
      fore: '19bf0cda0a0b6e727d3e8e30709106d1ba5f56e537cf22603fb9b2a05f765ab5',
      efter: '2d8e754eec607a05a54b1346f7509f96a2df7135f25177022aa2d8d8b36cd53e',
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
    'figur/armbagslyft.ts': {
      ur: 'rorelser/rigg/armbagslyft.ts',
      fore: 'a6025c0456461b4c4c65f500e09e96be6f4ef8e88d61b682c9da9207f656041f',
      efter: 'fc5b5bee75100f90b9ad23c477776f3dc9e02cdde9793c31bc9e6b1a894bfa9d',
    },
    'figur/bordskontakt.ts': {
      ur: 'rorelser/rigg/bordskontakt.ts',
      fore: '8e7433d71e7f718049bd450af9cc67ae7f9906a0e85184b4dae1b48fd2816759',
      efter: '5a6d10e0153cc1d41f23629c9d2445852b2075139a97336cc82e316b09070aac',
    },
    'figur/fingergrepp.ts': {
      ur: 'rorelser/rigg/fingergrepp.ts',
      fore: '7dc6ff5416e6ba06c653ad86bc71169a72288839bd5d4d47b8addfec0598fcaf',
      efter: 'c1af80e28b8d90d8e7e01cb841996724ffdae8b9ad1964a829c743e5210870ef',
    },
    'figur/individuell.ts': {
      ur: 'rorelser/rigg/individuell.ts',
      fore: '34caa3f303752bfcd4c18ea9fb7e8ea163f9b6e32f103c3576a158fcf3f8a160',
      efter: '5f0e483be3a80259e1704473c1cbbdc13a6e8b46b3f85602d90201f2a86aa316',
    },
    'figur/handmatt.ts': {
      ur: 'rorelser/rigg/handmatt.ts',
      fore: '0ff4df0b90bcbb6d59ee9911d7ba2abbe93c580a5ef39b603ad119de9bf9bf1c',
      efter: 'e9927c1dc5015971e2c4e04e157360102e70dacc6e5a03c0cef164bdf6a89e27',
    },
    'figur/sarg.ts': {
      ur: 'rorelser/rigg/sarg.ts',
      fore: '5b169738c6bff18a6cee801743cb7d83b5253c22b5d64344d11bffff444d7a08',
      efter: '0828c9e62af55826932521670dac6b474ece3479a7e36c6f133e9f726b596cfd',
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
      fore: 'c517c977d009d967e9103edeeca82bc0c3a842bfb0c1aa7e0d212adf578357e3',
      efter: '7caedfc3aee69651eb088be18729b5c5396aa2e6d213f9dc57921c4dd8388de0',
    },
    'figur/rigg.ts': {
      ur: 'rorelser/rigg/standarden/rigg.ts',
      fore: 'be14340d4e2e995a3dd4c2bd1491322d9fd012b06b538078797f980320c70c6a',
      efter: 'd0a4f1f3727da8ba540d4d0c955a7186d31e0b0562bcb726bd267a7b34b22b81',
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
