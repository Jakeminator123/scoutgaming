// Kvittot för speglingen ur games. ta-in.ts skriver det. Ändra det aldrig för hand.
// `fore` är avtrycket (sha256) av filen i games och `efter` av vår. Båda räknas med radslutet LF.
export const KVITTO: {
  readonly fran: string;
  readonly filer: Readonly<Record<string, { readonly ur: string; readonly fore: string; readonly efter: string }>>;
} = {
  fran: 'f36c21ae2fd7332102a4e2fe41bd583e150e8770',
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
      fore: '020a9800f21dccae5610199b6ee322e82f9853483c824443d4887304173109b1',
      efter: 'fbe01dc9697b8ed62300e75572bd02ee6bf9d98691c995d5cb5da43a3817c5a6',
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
    'bygge/grundperson/export.py': {
      ur: 'motor/bygge/grundperson/export.py',
      fore: '8e29248b3c8ccfdabf0e4bf58c863be6bfeb80577d3790e2a7aba2e4fde87fbc',
      efter: '2c8269da81652e3f75731ef7837d902b72b8d774cec0a490c1fd07c2bea6a1ae',
    },
    'bygge/grundperson/hals.py': {
      ur: 'motor/bygge/grundperson/hals.py',
      fore: '0f3c055f342021027103e8ee7a4b96c41267be5557dfab66a3f9f7fda5d3a21c',
      efter: '2c610c339d8eb83a2616ecd69af95d993ef0edc9a05cc4fe180c4c11110b0b31',
    },
    'prov/bygge/test_tumvikt.py': {
      ur: 'tester/test_tumvikt.py',
      fore: 'e1be72334e0d7fef233d16f029d7ebdac058f8af5efff1e099da2cd41d3b8ed5',
      efter: '40fe3b5d6e154614b606a0f27c84af14ab91f5ccd076d768b4c52d44d574e625',
    },
    'prov/bygge/test_armkedja.py': {
      ur: 'tester/test_armkedja.py',
      fore: 'd59942f6675c8f68f46bbd27e14c0ea74b805908f58dbf2cff30eaca9ae1eb40',
      efter: '3b512c90bd88ec83f02f6c9d0b6178ea78d1f538e957566bc00879044e9b4cb3',
    },
  },
};
