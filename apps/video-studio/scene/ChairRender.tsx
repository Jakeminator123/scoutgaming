'use client';
// Renderar en stolsmodell (glTF) rakt framifrån på genomskinlig bakgrund, för att ta fram stolens
// bild med alfa (/scen/stol?model=<sökväg i workspace/media>&size=1024). Bilden sparas med en
// skärmbild utan bakgrund och får sin sha256 i stolens koordinatfil.
import { Suspense, useLayoutEffect, useMemo } from 'react';
import { Canvas, useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { mediaUrl } from './barrier';

function Model({ url }: { url: string }) {
  const { scene } = useLoader(GLTFLoader, url);
  const { camera, invalidate } = useThree();
  const model = useMemo(() => {
    const clone = scene.clone(true), box = new THREE.Box3().setFromObject(clone), size = box.getSize(new THREE.Vector3());
    const scale = 1 / Math.max(size.x, size.y);
    clone.scale.setScalar(scale);
    clone.position.set(-(box.min.x + box.max.x) * scale / 2, -box.min.y * scale, -(box.min.z + box.max.z) * scale / 2);
    return clone;
  }, [scene]);
  useLayoutEffect(() => {
    const orthographic = camera as THREE.OrthographicCamera;
    orthographic.left = -.5; orthographic.right = .5; orthographic.top = .5; orthographic.bottom = -.5;
    orthographic.position.set(0, .5, 5); orthographic.lookAt(0, .5, 0); orthographic.updateProjectionMatrix();
    invalidate();
    requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.chairReady = 'true'; }));
  }, [camera, invalidate]);
  return <primitive object={model} dispose={null} />;
}

export function ChairRender({ model, size }: { model: string; size: number }) {
  return <div data-export-mode="" data-chair-render="" style={{ width: size, height: size, background: 'transparent' }}>
    <Canvas orthographic frameloop="demand" dpr={1} gl={{ alpha: true, antialias: true, preserveDrawingBuffer: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      camera={{ near: .1, far: 20 }} style={{ width: size, height: size, background: 'transparent' }} onCreated={({ gl }) => gl.setClearColor(0x000000, 0)}>
      <ambientLight intensity={.9} color="#d8cfc8" /><hemisphereLight intensity={.7} color="#fff3e6" groundColor="#4a3c34" />
      <directionalLight position={[1.5, 3, 4]} intensity={1.6} color="#fff1e0" />
      <Suspense fallback={null}><Model url={mediaUrl(model)} /></Suspense>
    </Canvas>
  </div>;
}
