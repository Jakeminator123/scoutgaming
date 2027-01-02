// Kvittot för speglingen ur games. ta-in.ts skriver det. Ändra det aldrig för hand.
// `fore` är avtrycket (sha256) av filen i games och `efter` av vår. Båda räknas med radslutet LF.
export const KVITTO: {
  readonly fran: string;
  readonly filer: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string }>>;
  /** Ligger med avsikt inte i Git. Bara filen med avtrycket `efter` duger när kedjan körs. */
  readonly utanforGit: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string; readonly varfor: string }>>;
} = {
  fran: '7f2e8f0848d70aeeddc923fa20c32e3cff3d0a0c',
  filer: {
    'bygge/lokalt.py': {
      ur: 'motor/bygge/lokalt.py',
      fore: 'ad2fffd8298a18c929a4f51dc04085acb044aff3aa9924e190ee35d60bd7b69a',
      efter: '517827e5f79b87d215f24c183e5c00182913795150dfb663b3ce94d1cf9b641d',
    },
    'bygge/grundperson/grundperson.py': {
      ur: 'motor/bygge/grundperson/grundperson.py',
      fore: 'bf68608056dcd1d4a7f2143acaa16d4e9f1eb06d307898c85ff14e3a51b83a66',
      efter: '2b39218b9da6d63da938e1c3427ee3936fda24a5bd8c4c87dab832c9531bba49',
    },
    'bygge/grundperson/avatar_meshy_build.py': {
      ur: 'motor/bygge/grundperson/avatar_meshy_build.py',
      fore: '183c12236b7624bd2c259db8c967b11a5274d762fd9c46e3d25469082e060c38',
      efter: '6f13f5dc9c5be046f23f3f2cd4e6da6c6976ac447d797347b5ff9f32af72d51e',
    },
    'bygge/grundperson/avatar_digit_deformation.py': {
      ur: 'motor/bygge/grundperson/avatar_digit_deformation.py',
      fore: 'c32e71c2c3a79103697d0d750f869c870ed1b0b94e8110d1ee6c560227cc7683',
      efter: '9f0fadb99e9633f76f657981081cd0613a51a590dc60a3f06016925d2e7c3fe2',
    },
    'bygge/grundperson/avatar_meshy_fingers.py': {
      ur: 'motor/bygge/grundperson/avatar_meshy_fingers.py',
      fore: '49e8642bfb3401f0075b0ff7204f9be7f21c3f0f9f01c36de6aebd7a7e25a3e9',
      efter: 'b72bd4dfc035558c790c7c11f269c64029fbf5ebafec101f7c3b3afc9f44ae78',
    },
    'bygge/grundperson/avatar_elbow.py': {
      ur: 'motor/bygge/grundperson/avatar_elbow.py',
      fore: '2a69e8ba83cd8c0f786ca4cdbbbd85eff90853cad51a5c71efbcc8aec4391499',
      efter: '699f9f87e54916a09f5590476c762a7bd611af0a476067fa59ec31d6979e464b',
    },
    'bygge/grundperson/avatar_elbow_surface.py': {
      ur: 'motor/bygge/grundperson/avatar_elbow_surface.py',
      fore: 'eed2abca8c43b0e426f3d5968c5ffced9b01537dcd371dee8e9dfa49922c0f79',
      efter: '286660ee6163ff375c1a039707de245e73e9ad645848cedc4b4b6a36e81a0a73',
    },
    'bygge/grundperson/avatar_sleeve_fit.py': {
      ur: 'motor/bygge/grundperson/avatar_sleeve_fit.py',
      fore: '182def306cf5a826a66f8f0af8577d8d9e360a8e5780fc6fa4b66452f3d59b9d',
      efter: '91f6f162e2583d16f8cf335ee8a5ece0af96f0f4f2ca58a8b5577acc031e9c29',
    },
    'bygge/grundperson/glb.py': {
      ur: 'motor/bygge/grundperson/glb.py',
      fore: '5a589b1fdfccf6e28e111dcdb681de1272405b474b76fe35f2f28cd9191abb0c',
      efter: '1c1ab02f409ec87fda0f5821fc4050957eab2a8cf3dbdd469008660f9a200d50',
    },
    'bygge/grundperson/filer.py': {
      ur: 'motor/bygge/grundperson/filer.py',
      fore: '9d1db01fbfb6b1c76ce4b9661889094f68e6ce1c92955aa3224ce65b48751582',
      efter: 'ab9d20ff3647a9d73930891a74ad150b4eedf44e5460c07bab925a07a80ea312',
    },
    'bygge/grundperson/bygg.py': {
      ur: 'motor/bygge/grundperson/bygg.py',
      fore: '22718ae2d3e4c8a821e00f18498efbc1f052899d28b4f48fa0f01145f8c8e799',
      efter: 'e84934eda565797bd74994a3c315e8e1a764d83d956c31be074dd66194be883f',
    },
    'bygge/grundperson/armbagsvikter.py': {
      ur: 'motor/bygge/grundperson/armbagsvikter.py',
      fore: '250c773a5417817daf60358c80c8871a934ebdfc6fca8749eec3840188d75627',
      efter: 'ff11e098bfe275b4abeb4966eb4747bdb71ad72e6b53931da8c16918fa0ee548',
    },
    'bygge/grundperson/montera.py': {
      ur: 'motor/bygge/grundperson/montera.py',
      fore: '29086cf3c155b26f29f3d2dcc8499d1c8dbbf40e43bc8d93b8ec530b788a6933',
      efter: '11f3e43d1e9c8afd0e38895d45fe9e079f3e9bc07e9979604a7d673865281745',
    },
    'bygge/grundperson/rackvidd.py': {
      ur: 'motor/bygge/grundperson/rackvidd.py',
      fore: '727dd5a9161c88cf5245330b3dc19a445dfaf0abe90c43af5ba836bfdbfdb779',
      efter: '299fcd5ab713a8b9e8fc9181644d845f30f630dabae45b6f9090542b0df6105a',
    },
    'bygge/grundperson/kroppsform.py': {
      ur: 'motor/bygge/grundperson/kroppsform.py',
      fore: 'd9a6077b77b7f519868968c3ef5306fd1ed3b76ff8f13efb91242b13d6cdca8a',
      efter: 'efe3ec92c89cac5d59dd31fe752d783c2fb7f3348f1e58cce78638fb55cac9f5',
    },
    'bygge/grundperson/rigg/surface.py': {
      ur: 'motor/bygge/grundperson/rigg/surface.py',
      fore: '5b9c3057a9c109404a4d433549b21d9fedf75f3e08afb87847c686a07f4ef95c',
      efter: 'e1c1ac2b625c9f3b66f5854b7bdba718e1ded4fe90c04ea08a66913abf949285',
    },
    'bygge/grundperson/rigg/bind_mesh.py': {
      ur: 'motor/bygge/grundperson/rigg/bind_mesh.py',
      fore: '61998faaa02effe626353a6f245b102863ff1876b6bdbe68fba18540edbed255',
      efter: 'b3b26df86852eaf93213e5dd2faa2743562f73efcf9f00553dbf3fbc6d054a04',
    },
    'bygge/grundperson/rigg/armkedja.py': {
      ur: 'motor/bygge/grundperson/rigg/armkedja.py',
      fore: 'cfe766152a4ee41b97c8ff2aab6dd06e25aad300469510a263b6705a1b98285b',
      efter: '5cb40d27010ab3466e622bfebad4bd864edc342270749abaab0d07555328f991',
    },
    'bygge/grundperson/rigg/render_source.py': {
      ur: 'motor/bygge/grundperson/rigg/render_source.py',
      fore: '0b866d5913192d9de63adc33d380e757e73f5dffee9a3cfdd9d63d544ec5a3e8',
      efter: 'e9aa5be658584290f175309c3a482eb3c3f68d3b0bd2a584324ccdd326ee22ab',
    },
    'bygge/grundperson/rigg/render_poses.py': {
      ur: 'motor/bygge/grundperson/rigg/render_poses.py',
      fore: '39def453fdc66da92cc5671daa99dfdc91987bb1e999caef674e42b54bdcfaf8',
      efter: '5ddb7950ba6c0f5d03ca326ed503fa775501bbcb9e123e16f2e1901620ac3fe8',
    },
    'bygge/grundperson/rigg/track_render.py': {
      ur: 'motor/bygge/grundperson/rigg/track_render.py',
      fore: '81b61f735df77ab38e506c95a57ca3ad97a06356dc6ef19253598d662cd90e1d',
      efter: 'b381aef767d10467b6cb080aea691dc7dba1c2317f98c0033d06a545949852cd',
    },
    'bygge/grundperson/rigg/refine_shoulders.py': {
      ur: 'motor/bygge/grundperson/rigg/refine_shoulders.py',
      fore: 'd407b804260c3ef438955275aa919a7f6ec81d503b151dbe74c8498e24646f99',
      efter: '48d3eacbbb1ea58cbec2ec653384f915f2e8dc9741cab8cf4b581dada8c38d4c',
    },
    'bygge/grundperson/portratt/mesh_atlas.py': {
      ur: 'motor/bygge/grundperson/portratt/mesh_atlas.py',
      fore: 'e8d3dde9bbffb1ffdcd9ada2e118a71c6d844063749a51c9cc2bb1f2cc6f41a7',
      efter: '873b896065dfefc57819b21edaf69b3112beb7709081fc9705b862b8a57686d2',
    },
    'bygge/grundperson/portratt/mesh_landmark.py': {
      ur: 'motor/bygge/grundperson/portratt/mesh_landmark.py',
      fore: 'f39bda2996f2d92519e1d7ccd50daa67f862162009ace71b752fb354e83c092a',
      efter: 'ff6ce4d94fa13f6e6afb3c6a4cc6493dff25da81069eed8ac4ca36c92946b838',
    },
    'bygge/grundperson/ansikte/bygg_mimik.py': {
      ur: 'motor/bygge/grundperson/ansikte/bygg_mimik.py',
      fore: '97a9be0fdb507c966dacea460145483a4d15e9cdc0e34a016c3bba8824577be4',
      efter: '362ac9ffc90fa7522620a67b2d9e84981324a9e557f2771f17a932e05413e5e9',
    },
    'bygge/grundperson/ansikte/meshy_ansikte.py': {
      ur: 'motor/bygge/grundperson/ansikte/meshy_ansikte.py',
      fore: '0ce0b7a9c517f6cd019bbdd3a143b5819fd6984b637218a8ecc5e2e27e7d623a',
      efter: 'e2b17bbb636287819628f57229c52f9d6ea794baea311a3d631533b033eaf11d',
    },
    'bygge/miner/mun_blick.py': {
      ur: 'motor/bygge/miner/mun_blick.py',
      fore: '5e8752c7eef364050436cc3b3b7d067cd1749378a2096a64f9a7cfe46fbd16e6',
      efter: '060e575420aea41727de9d4d72ccd9248d2716188afa20e67654fed1b9709ea3',
    },
    'bygge/miner/munhala.py': {
      ur: 'motor/bygge/miner/munhala.py',
      fore: 'b1ebc32e5c645245f333a5a9dbcb7625029ff57ffae6c6c735589a0696233b99',
      efter: 'baf3ccf7593a4ea6fa758667a7a0cdf6c22c73da3aa8823d0e9e7216e3052043',
    },
    'bygge/miner/minbilder.py': {
      ur: 'motor/bygge/miner/minbilder.py',
      fore: '434e82c9b4eff2d748f04cea5106ea3416989ef6a7c9f47feded689e9a2457db',
      efter: 'f7a4558eafb9acbde2e59f3f5484ba05833234c379d3e64722c222a755c2e08b',
    },
    'bygge/miner/minfalt.py': {
      ur: 'motor/bygge/miner/minfalt.py',
      fore: 'f7c5894240131a968b5d1d88a8b30af0d3cb95ff87420789bdb0d2d36ccefe31',
      efter: '4450968e688f55f220e0f0dfefa9bc6e8d17d1567e299925283ba18ebc6b6220',
    },
    'bygge/miner/drivning.py': {
      ur: 'motor/bygge/miner/drivning.py',
      fore: '95ee05844bb7a3fbe43681f5520a82f35e9024f4f55abf0c7d863c94a016ecd6',
      efter: '604406bef84c7520b7361a22291b4e7e1744d6d6a0ac2720903964df3ffcc857',
    },
    'bygge/miner/kontroll.py': {
      ur: 'motor/bygge/miner/kontroll.py',
      fore: '14866704e5ccd06adb35aa3b606a4a4c25733d0254a27e6e70c50b3b640d88e4',
      efter: 'd41b470500913b3483aeab03b8dca5d7b0fe097394083116a8de0b1f6589fe53',
    },
    'bygge/miner/nat.py': {
      ur: 'motor/bygge/miner/nat.py',
      fore: '3f28cd3d30f2f2cb7000f0045343660d56b61cfce1bf6a1ecfd23a4950144778',
      efter: '305a2bc23ae3d28d2e9d39b7137930211471a01d463659137d49331f4b843165',
    },
    'bygge/miner/glbfil.py': {
      ur: 'motor/bygge/miner/glbfil.py',
      fore: '35767004535d509a6656809bf7de549bc8b8c26c9fe6a15754eb3d9e99766a25',
      efter: 'f69b7f7e80c7b332523e5d7f9b4da4df088b603ac419a111673730ded5f60e63',
    },
    'bygge/miner/raster.py': {
      ur: 'motor/bygge/miner/raster.py',
      fore: '97b36c1b47e3457a41c4534a2c140686fbe098ddef3d82d18c435524a397b83d',
      efter: '6b1d08f5c23ce301b8936389f169d0be43e99608007baab0c4cd58ee32d06ed6',
    },
    'bygge/miner/mp_las.py': {
      ur: 'motor/bygge/miner/mp_las.py',
      fore: '51de26b2da5f11f52cb38f5a922f7cf9e04beaca66bed1490609b9a02231856d',
      efter: '1308be7e6496dc8c90d21e041e718a7928f2bf37fbe52ae9e69f5b51d3cc9202',
    },
    'bygge/lappsynk/lappformer.py': {
      ur: 'motor/bygge/lappsynk/lappformer.py',
      fore: '2fdf5cece50cce7942b005cc2b892bad0be8b13e54b34e12517f8a41dab6755d',
      efter: '15279955c59c2e4e221a14d173c5b3bd5d00c257c60532311a3c025f88754144',
    },
    'bygge/grundperson/export.py': {
      ur: 'motor/bygge/grundperson/export.py',
      fore: '8264e5d110feab07762c82c900979ca236c63ebf3887b132afdd8aaa21ebc1c8',
      efter: '7f1ae03037b7290b39482600f08fbdcb0b923c84b4af3299caad1b351082a9fe',
    },
    'bygge/grundperson/hals.py': {
      ur: 'motor/bygge/grundperson/hals.py',
      fore: '0f3c055f342021027103e8ee7a4b96c41267be5557dfab66a3f9f7fda5d3a21c',
      efter: '2c610c339d8eb83a2616ecd69af95d993ef0edc9a05cc4fe180c4c11110b0b31',
    },
    'bygge/referenskropp.json': {
      ur: 'motor/bygge/referenskropp.json',
      fore: 'b6d7059e5b308ff1808c8da94a132f27139930a9b12410bcb489322b14f03bca',
      efter: 'b6d7059e5b308ff1808c8da94a132f27139930a9b12410bcb489322b14f03bca',
    },
    'matning/personunderlag.json': {
      ur: 'gemensamt/personunderlag.json',
      fore: 'cee3c5d43e27c0a6102cfb4fe9ea14fd96f4531ae41e7152c739ebaa6b6ff423',
      efter: 'cee3c5d43e27c0a6102cfb4fe9ea14fd96f4531ae41e7152c739ebaa6b6ff423',
    },
    'matning/filer.py': {
      ur: 'motor/filer.py',
      fore: '9541bd893e6bcac1645b62ad10781899d2a9baeb5f07056a3dd167506a090d9d',
      efter: '67eab7225320d2525f72847e9f5264ee787a686bc8f487785185e7572e246c77',
    },
    'matning/kvalitet.py': {
      ur: 'motor/kvalitet.py',
      fore: 'e4892fb0df567a8f1b0dd8037145397e5afd4c13e5542b6fe2497e6175cb7918',
      efter: '14ffe6dde180c5d7c80516c483c33486bfb3f02429f8556276d4feaf2df80b3b',
    },
    'matning/omtag.py': {
      ur: 'motor/omtag.py',
      fore: 'ce465ed4c7c0bf2cbcee255f522ce0808a2fd0f271877193f08a8fd71a93116c',
      efter: 'd864b77c3336fda0526cfa914479f226f34586f8ee33e0afcb8f514407151850',
    },
    'matning/paket.py': {
      ur: 'motor/paket.py',
      fore: 'c428d9c457fc53cdaed8f0be2307639470c715a6b2008b9f976220d19cf0a503',
      efter: '5d8ed075fbc41df01ea5eeb3b8b6abc3047310009ee8142f9df50c4f9c4d7f2e',
    },
    'matning/kallor.py': {
      ur: 'motor/kallor.py',
      fore: '1e0be8432a5b26d5e70d9c12c6acc47a00d12433b4d1ab2f808703c0562f4b59',
      efter: '1344160a93bcf2cfd889c562d8ae5f7a3dde110aa5db6e6643a084ec10b3a1e0',
    },
    'matning/video.py': {
      ur: 'motor/video.py',
      fore: 'be58ab613d422f3160574753b3a61c99db51a8500d8112c69dcab1640a40e6ea',
      efter: '243703d37b14172980e2b5f7f4ad20794a90a4c42d97b212c8f7dfe576284fd6',
    },
    'matning/mediapipe_matt.py': {
      ur: 'motor/mediapipe_matt.py',
      fore: '085a4449f9ec401ffcfe21f6ed5c6e1fe7b874b8e99d4a7dd3b8c51f60a2f607',
      efter: 'cf2175c2ff8d8210d94b6227089fb5d96eb3065fe8addc5725db01897507e8f4',
    },
    'matning/matning.py': {
      ur: 'motor/matning.py',
      fore: 'c0036f8e586bc7b40d0934812221036b7c8fac7b9d3d17c77176880a8737931e',
      efter: 'afb8dfcf6de4ea4cbe3798350a79bbe50d3b38ee65d7bfc9b9531dca47dbfbc2',
    },
    'matning/person.py': {
      ur: 'motor/person.py',
      fore: 'cdb0e04e21d414896ec29746e181d0eaa6f07761bdcbe1cd27d935e346f398c8',
      efter: 'c4dd49b7b01b1eee07cf380d9eb2f229bef04beb1dfae68ed10edee85fde2c2b',
    },
    'matning/serie.py': {
      ur: 'motor/serie.py',
      fore: 'f1a121f6dd45d0df9d32f3ed65de5709ea7ac10427f2b2cafeb5a45d9aca3bf8',
      efter: '6d1030fa98946f0f010cdb01260d723b1badd97f1e9d0c2992565350a8423bc8',
    },
    'matning/studio.py': {
      ur: 'motor/studio.py',
      fore: '5c67df39e5a3e97cfe72813aa642f892c6c1ab3b6868e6bfc5ffbff449ff4f91',
      efter: '8fc83d4c8bb2f8873705710b18cf81bdb36ae52d6d02568041ed4b8517df47a4',
    },
    'matning/urval.py': {
      ur: 'motor/urval.py',
      fore: 'c40f89092ac87aeb4ac85b4245c583b5ff619c35d49df4314f06849c27fa36ba',
      efter: 'cce6c4f7b09db7b50590105833d4d902cfd96fc6fdc0f9d7e4a3173fcf91f8cf',
    },
    'prov/matning/provkallor.py': {
      ur: 'tester/kallor.py',
      fore: 'c89a9e1f3a87818463ab3768b97e5792bc94033a2c845c9e65e57d8ca370a028',
      efter: 'dadd3d098549c079f315c2c29c672274a025dd498f6edc6e301e759140016bd9',
    },
    'prov/matning/test_matning.py': {
      ur: 'tester/test_matning.py',
      fore: '4a4a7121a31af1f2dc7719e3da907613cbd2d7d99cc1985bfd79644a82c99861',
      efter: '1f1e7471a37e423167a945feae73e78aeb7027f661d1fe1f7b4d68622352137f',
    },
    'prov/matning/test_serie.py': {
      ur: 'tester/test_serie.py',
      fore: 'bc8ef802a7542f5f83639503e985ac109d94ec0631c2ac48fb90bf22eb03f7f1',
      efter: 'dff5470ca5c614ae383848d0bcda5d9864c6d7940157f13e37dea3599b073bf0',
    },
    'prov/matning/test_urval.py': {
      ur: 'tester/test_personbygge.py',
      fore: '4055412cf29369aa7324a5959151b525548be0a4b00be0658b331c849291e703',
      efter: '7c9bbd1a838d412113b7206620af20834bc49a4e6c118587124812c8b4e71b31',
    },
    'prov/bygge/test_tumvikt.py': {
      ur: 'tester/test_tumvikt.py',
      fore: 'e1be72334e0d7fef233d16f029d7ebdac058f8af5efff1e099da2cd41d3b8ed5',
      efter: '40fe3b5d6e154614b606a0f27c84af14ab91f5ccd076d768b4c52d44d574e625',
    },
    'prov/bygge/test_armkedja.py': {
      ur: 'tester/test_armkedja.py',
      fore: 'a94ddd80fac84f2403954040298377f26b719f0d1f8a2e0b8ba7f97a7733eb54',
      efter: '86b5a79d785d50cb9e23770101e2758ada8ff1cb3f02af767bd97188355e9e2b',
    },
  },
  utanforGit: {
    'forval.json': {
      ur: 'motor/bygge/miner/forval.json',
      fore: '17d79edfd2b0591fffc11aeec54e7b44b2013f6efa23c458a8fd0b1c7b2ee09b',
      efter: '8da28f191a555790cc4452cc9fab8103ebb67c0f2dc8e1a80a8deadcd07a32d4',
      varfor: 'Förvalen bygger på mätningar av verkliga personer.',
    },
  },
};
