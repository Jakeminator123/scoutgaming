'use client';
// Port av Palma Lounges 3D-rum (palma-react-room.tsx, palma-materials.tsx, lounge-chair.tsx).
// Generaliserat: kamera, objekt och tillgångar kommer ur bakgrundsfilens roomModel och assets.
// Deterministiskt: frameloop "never"; varje bild ritas med advance() när scenens tid ändras, och
// allt som rör sig läses ur en ref med {timeMs, event, interactive} i useFrame (ingen väggklocka).
import { Suspense, createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { Canvas, events, useFrame, useLoader, useThree, type ThreeEvent } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as THREE from 'three';
import type { BackgroundDoc, InteractiveState, RoomModel } from '../lib/coordinates/types.mjs';
import type { SceneEvent } from './clock.mjs';
import { chairSpinAngle, recordAngle } from './clock.mjs';
import { envelope } from './motion.mjs';
import type { InteractAction } from './PhotoBackground';
import { useExportResolution } from './barrier';

type V3 = [number, number, number];
export type RoomFrame = { timeMs: number; event: SceneEvent | null; interactive: InteractiveState };
type Urls = { sofa: string; armchair: string; woodColor: string; woodNormal: string; woodRoughness: string };
const neonColours = ['#ff143c', '#a126ff', '#ff8a30'];
const pulse = (e: SceneEvent | null, kind: string) => (e?.kind === kind ? envelope(e.progress) : 0);
const FrameContext = createContext<RefObject<RoomFrame> | null>(null);
const useRoomFrame = () => useContext(FrameContext)!;

// SVG-transformer skalar duken; strålkastningen måste använda den visade rektangeln (Palma).
const roomEvents: typeof events = state => ({ ...events(state), compute(event, state) {
  const rect = state.gl.domElement.getBoundingClientRect();
  state.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  state.raycaster.setFromCamera(state.pointer, state.camera);
} });

function wovenTexture() {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const n = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
    const v = Math.round(214 + Math.sin(x * Math.PI) * 10 + Math.cos(y * Math.PI) * 9 + n * 8);
    data.set([v, v, v, 255], (y * size + x) * 4);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(14, 20);
  texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.anisotropy = 2; texture.colorSpace = THREE.SRGBColorSpace; texture.needsUpdate = true;
  return texture;
}
function lightFalloff() {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const r = Math.hypot((x + .5) / size * 2 - 1, (y + .5) / size * 2 - 1); data.set([255, 255, 255, Math.round(Math.max(0, 1 - r) ** 3 * 180)], (y * size + x) * 4); }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); texture.needsUpdate = true; return texture;
}
type Materials = { wood: THREE.Texture[]; cloth: THREE.Texture; glow: THREE.Texture };
const MaterialContext = createContext<Materials | null>(null);
function RoomMaterials({ urls, children }: { urls: Urls; children: React.ReactNode }) {
  const originals = useLoader(THREE.TextureLoader, [urls.woodColor, urls.woodNormal, urls.woodRoughness]);
  const maps = useMemo(() => ({ wood: originals.map((source, i) => { const map = source.clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(2.4, 2.4); map.colorSpace = i === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace; map.anisotropy = 2; map.needsUpdate = true; return map; }), cloth: wovenTexture(), glow: lightFalloff() }), [originals]);
  useEffect(() => () => { maps.wood.forEach(map => map.dispose()); maps.cloth.dispose(); maps.glow.dispose(); }, [maps]);
  return <MaterialContext.Provider value={maps}>{children}</MaterialContext.Provider>;
}
function WoodMaterial({ color = '#73605b', roughness = .88 }: { color?: string; roughness?: number }) {
  const maps = useContext(MaterialContext)!;
  return <meshStandardMaterial color={color} map={maps.wood[0]} normalMap={maps.wood[1]} normalScale={new THREE.Vector2(.17, .17)} roughness={Math.max(.94, roughness)} />;
}
function ClothMaterial({ color = '#aaa1a0' }: { color?: string }) {
  const maps = useContext(MaterialContext)!;
  return <meshStandardMaterial color={color} map={maps.cloth} bumpMap={maps.cloth} bumpScale={.0015} roughness={.98} metalness={0} side={THREE.DoubleSide} />;
}

function Box({ p, s, c = '#20151c', rotation, metal = .05, rough = .8, glow = 0, wood = false, materialRef }: { p: V3; s: V3; c?: string; rotation?: V3; metal?: number; rough?: number; glow?: number; wood?: boolean; materialRef?: (m: THREE.MeshStandardMaterial | null) => void }) {
  return <mesh position={p} rotation={rotation} castShadow receiveShadow><boxGeometry args={s} />{wood ? <WoodMaterial color={c} roughness={rough} /> : <meshStandardMaterial ref={materialRef} color={c} metalness={metal} roughness={rough} emissive={c} emissiveIntensity={glow} />}</mesh>;
}
function Cushion({ p, s, rotation }: { p: V3; s: V3; rotation?: V3 }) {
  const geometry = useMemo(() => new RoundedBoxGeometry(s[0], s[1], s[2], 3, Math.min(...s) * .36), [s[0], s[1], s[2]]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh geometry={geometry} position={p} rotation={rotation} castShadow receiveShadow><ClothMaterial color="#aaa6a3" /></mesh>;
}
function SwivelChair({ at, onClick }: { at: V3; onClick?: (e: ThreeEvent<MouseEvent>) => void }) {
  const frame = useRoomFrame(), moving = useRef<THREE.Group>(null), gl = useThree(state => state.gl), last = useRef(NaN);
  useFrame(() => {
    const angle = chairSpinAngle(frame.current.interactive.chairSwings, frame.current.timeMs);
    if (moving.current) moving.current.rotation.y = angle;
    if (angle !== last.current) { gl.shadowMap.needsUpdate = true; last.current = angle; }
  });
  return <group position={at} onClick={onClick}>
    <mesh position={[0, .26, 0]}><cylinderGeometry args={[.025, .034, .37, 16]} /><meshStandardMaterial color="#9c96a2" metalness={.9} roughness={.24} /></mesh>
    {Array.from({ length: 5 }, (_, i) => <group key={i} rotation={[0, i * Math.PI * 2 / 5, 0]}><Box p={[.17, .09, 0]} s={[.34, .025, .035]} c="#9d98a2" metal={.9} rough={.24} /><mesh position={[.34, .045, 0]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.045, .045, .045, 12]} /><meshStandardMaterial color="#18161c" roughness={.7} /></mesh></group>)}
    <group ref={moving}>
      <Cushion p={[0, .48, 0]} s={[.57, .13, .53]} /><Cushion p={[0, .87, -.21]} s={[.5, .7, .12]} rotation={[-.11, 0, 0]} /><Cushion p={[0, 1.32, -.25]} s={[.38, .22, .12]} />
      <Box p={[0, .76, -.28]} s={[.055, .68, .04]} c="#514857" metal={.6} />
      {[-1, 1].map(side => <group key={side}><Box p={[side * .3, .56, -.12]} s={[.03, .21, .04]} c="#605969" metal={.6} /><Cushion p={[side * .3, .68, -.02]} s={[.075, .055, .38]} /></group>)}
    </group>
  </group>;
}
function SlopingRoof() {
  const angle = Math.atan(.6 / 1.5), length = Math.hypot(1.5, .6);
  return <>{[-1, 1].map(side => <group key={side}>
    <Box p={[side * .75, 2.4, 0]} s={[length, .06, 3]} rotation={[0, 0, -side * angle]} c="#69605f" wood />
    {[-1.3, -.42, .48, 1.3].map(z => <Box key={z} p={[side * .75, 2.33, z]} s={[length, .085, .065]} rotation={[0, 0, -side * angle]} c="#8e7470" wood />)}
  </group>)}<Box p={[0, 2.65, 0]} s={[.08, .1, 3]} c="#8e7470" wood /><mesh><bufferGeometry><bufferAttribute attach="attributes-position" args={[new Float32Array([-1.5, 2.1, -1.5, 1.5, 2.1, -1.5, 0, 2.7, -1.5]), 3]} /><bufferAttribute attach="attributes-normal" args={[new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3]} /></bufferGeometry><WoodMaterial color="#7a625b" /></mesh></>;
}
function GltfModel({ url, at, rotation, size, axis }: { url: string; at: V3; rotation: V3; size: number; axis: 'x' | 'y' }) {
  const { scene } = useLoader(GLTFLoader, url);
  const model = useMemo(() => {
    const clone = scene.clone(true), box = new THREE.Box3().setFromObject(clone), scale = size / (box.max[axis] - box.min[axis]);
    clone.scale.setScalar(scale);
    clone.position.set(-(box.min.x + box.max.x) * scale / 2, -box.min.y * scale, -(box.min.z + box.max.z) * scale / 2);
    clone.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; } });
    return clone;
  }, [scene, size, axis]);
  return <group position={at} rotation={rotation}><primitive object={model} dispose={null} /></group>;
}
function Floor({ urls }: { urls: Urls }) {
  const originals = useLoader(THREE.TextureLoader, [urls.woodColor, urls.woodNormal]);
  const maps = useMemo(() => originals.map((source, index) => { const map = source.clone(); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.repeat.set(1.7, 1.7); map.colorSpace = index === 0 ? THREE.SRGBColorSpace : THREE.NoColorSpace; map.needsUpdate = true; return map; }), [originals]);
  useEffect(() => () => maps.forEach(map => map.dispose()), [maps]);
  return <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[3, 3]} /><meshStandardMaterial color="#b78f77" map={maps[0]} normalMap={maps[1]} normalScale={new THREE.Vector2(.25, .25)} roughness={.54} /></mesh>;
}
function Curtains({ position = [0, 1.04, -1.43], angle = 0, front = false, onToggle }: { position?: V3; angle?: number; front?: boolean; onToggle?: () => void }) {
  const frame = useRoomFrame(), last = useRef('');
  const geometry = useMemo(() => {
    const fabric = new THREE.PlaneGeometry(3, 2.05, 192, 16), indices = fabric.index!.array, split: number[] = [];
    // Trianglar över mittsömmen tas bort, så att öppna halvor aldrig sträcker en yta över glappet.
    for (let i = 0; i < indices.length; i += 3) { const triangle = [indices[i], indices[i + 1], indices[i + 2]], columns = triangle.map(index => index % 193); if (!(Math.min(...columns) < 96 && Math.max(...columns) >= 96)) split.push(...triangle); }
    fabric.setIndex(split); return fabric;
  }, []);
  useFrame(() => {
    const { event, interactive } = frame.current, open = front && interactive.curtainsOpen;
    const p = event?.kind === 'curtain' ? event.progress : 0, key = `${event?.kind === 'curtain' ? event.id : ''}:${p}:${open}`;
    if (key === last.current) return;
    last.current = key;
    const positions = geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const column = i % 193, u = column === 95 ? .5 : column / 192, v = Math.floor(i / 193) / 16, side = column < 96 ? -1 : 1;
      const x = (u - .5) * 3 + (open ? side * (.5 - Math.abs(u - .5)) * 2.15 : 0), wave = envelope(p) * Math.sin(p * Math.PI * 4 - v * 2) * v * .045;
      const moving = event?.id === 'left-curtain' ? u < .5 : u >= .5;
      positions.setXYZ(i, x, 1.025 - v * 2.05, Math.sin(u * Math.PI * 52 + .06 * Math.sin(v * 15 + u * 5)) * (.014 + v * .025) * (1 + .16 * Math.sin(u * 21)) + Math.sin(u * Math.PI * 104) * .006 + (moving ? wave : 0));
    }
    positions.needsUpdate = true; geometry.computeVertexNormals();
  });
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={position} rotation={[0, angle, 0]} geometry={geometry} onClick={onToggle ? e => { e.stopPropagation(); onToggle(); } : undefined} receiveShadow><ClothMaterial color="#9f9694" /></mesh>;
}

/** Två alltid monterade siluetter; synlighet, läge och opacitet sätts per bildruta. */
function Guests() {
  const frame = useRoomFrame();
  const rigs = [useRef<THREE.Group>(null), useRef<THREE.Group>(null)];
  const materials = useMemo(() => ['#151021', '#251722', '#171e22', '#151019', '#1f1424', '#19131b', '#56444c'].map(color => new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0 })), []);
  useEffect(() => () => materials.forEach(material => material.dispose()), [materials]);
  useFrame(() => {
    const event = frame.current.event, person = event?.kind === 'person';
    const p = event?.progress ?? 0, fade = person ? envelope(p) : 0, step = Math.sin(p * Math.PI * 12), count = event?.id === 'two-friends' ? 2 : 1;
    for (const material of materials) material.opacity = fade;
    materials[1].color.set(event && event.seed % 2 ? '#251722' : '#171e22');
    rigs.forEach((rig, i) => {
      const group = rig.current;
      if (!group) return;
      group.visible = person && i < count;
      if (!group.visible || !event) return;
      group.position.set(-1.35 + p * 1.65 - i * .32, 0, -1.18);
      group.scale.setScalar(.78 + (event.seed % 3) * .07);
      const [body, legs, arms, hat, box] = group.children as THREE.Object3D[];
      (body as THREE.Mesh).scale.set(event.id === 'coat-passes' ? 1.3 : 1, 1, event.id === 'coat-passes' ? 1.3 : 1);
      legs.children.forEach((leg, index) => { const side = index ? 1 : -1; leg.rotation.x = step * side * .26; });
      arms.children.forEach((arm, index) => { const side = index ? 1 : -1; arm.rotation.set(step * side * -.22, 0, event.id === 'host-greets' && side === 1 ? -1.3 : side * .14); });
      hat.visible = event.id === 'hat-at-the-door' || event.id === 'porter-with-case';
      box.visible = ['server-with-tray', 'reader-passes', 'porter-with-case', 'musician-passes'].includes(event.id);
      box.position.y = event.id === 'porter-with-case' ? .55 : 1;
    });
  });
  return <>{rigs.map((rig, i) => <group key={i} ref={rig} visible={false}>
    <group><mesh position={[0, 1.38, 0]} material={materials[0]}><sphereGeometry args={[.11, 12, 8]} /></mesh><mesh position={[0, 1.02, 0]} material={materials[1]}><capsuleGeometry args={[.13, .43, 4, 10]} /></mesh></group>
    <group>{[-1, 1].map(side => <group key={side} position={[side * .09, .75, 0]}><mesh position={[0, -.33, 0]} material={materials[3]}><capsuleGeometry args={[.046, .55, 3, 8]} /></mesh></group>)}</group>
    <group>{[-1, 1].map(side => <group key={side} position={[side * .15, 1.2, 0]}><mesh position={[0, -.23, 0]} material={materials[4]}><capsuleGeometry args={[.045, .37, 3, 8]} /></mesh></group>)}</group>
    <mesh position={[0, 1.48, 0]} material={materials[5]}><cylinderGeometry args={[.14, .16, .06, 12]} /></mesh>
    <mesh position={[.22, 1, 0]} material={materials[6]}><boxGeometry args={[.22, .12, .17]} /></mesh>
  </group>)}</>;
}

const screenVertex = 'varying vec2 uvScreen;void main(){uvScreen=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const screenFragment = `precision mediump float;uniform float time;varying vec2 uvScreen;
void main(){vec2 p=uvScreen;float ribbon=sin(p.x*9.+time*.55+sin(p.y*8.-time*.3)*1.2);float light=exp(-abs(p.y-.48-ribbon*.11)*15.);vec3 c=mix(vec3(.025,.025,.12),vec3(.12,.3,.65),p.y);c+=light*mix(vec3(.75,.12,.32),vec3(.18,.7,.85),p.x);c*=.92+.08*sin(time*.8);gl_FragColor=vec4(c,1.);}`;

function Scene({ model, urls, onInteract, onReady }: { model: RoomModel; urls: Urls; onInteract?: (action: InteractAction) => void; onReady: (advance: () => void) => void }) {
  const frame = useRoomFrame();
  const { camera, gl } = useThree(), advance = useThree(state => state.advance);
  const at = (name: string, fallback: V3): V3 => (model.objects[name] as V3 | undefined) ?? fallback;
  const record = useRef<THREE.Group>(null), mirror = useRef<THREE.Mesh>(null), screenGroup = useRef<THREE.Group>(null), beam = useRef<THREE.Mesh>(null);
  const purple = useRef<THREE.PointLight>(null), neonLight = useRef<THREE.PointLight>(null), recordLight = useRef<THREE.PointLight>(null);
  const bloom = useRef<THREE.SpriteMaterial>(null), bulb = useRef<THREE.MeshBasicMaterial>(null), lens = useRef<THREE.MeshStandardMaterial>(null);
  const strips = useRef<(THREE.MeshStandardMaterial | null)[]>([]), dust = useRef<THREE.Group>(null), plant = useRef<THREE.Group>(null);
  const maps = useContext(MaterialContext)!;
  const screen = useMemo(() => ({ time: { value: 0 } }), []);
  // Mittlinjen (yaw 0) håller den filmade dealern och bordet i linje; cirka tio graders lutning nedåt.
  useLayoutEffect(() => { camera.position.set(...model.camera.position); camera.lookAt(...model.camera.target); camera.updateProjectionMatrix(); }, [camera, model]);
  useLayoutEffect(() => { gl.shadowMap.autoUpdate = false; gl.shadowMap.needsUpdate = true; return () => { gl.shadowMap.autoUpdate = true; }; }, [gl]);
  useLayoutEffect(() => { onReady(() => advance(performance.now(), true)); }, [advance, onReady]);
  // Ingen egen loop: en ändrad dukstorlek ritas om här.
  const size = useThree(state => state.size);
  useEffect(() => { advance(performance.now(), true); }, [size.width, size.height, advance]);
  useFrame(() => {
    const { timeMs, event, interactive } = frame.current;
    screen.time.value = timeMs / 1000;
    if (record.current) record.current.rotation.y = recordAngle(timeMs, interactive.musicOn) + pulse(event, 'record') * (event?.progress ?? 0) * Math.PI * 12;
    if (mirror.current) mirror.current.rotation.y = pulse(event, 'clock') * .6;
    const dim = interactive.lampOn ? 1 - pulse(event, 'lamp') * (event?.id === 'lamp-rests' ? 1 : .6) : .1;
    const neon = neonColours[interactive.neon % 3];
    if (purple.current) purple.current.intensity = 2.3 * dim;
    if (bloom.current) bloom.current.opacity = .7 * dim;
    if (bulb.current) bulb.current.color.set(interactive.lampOn ? '#f6b6ff' : '#251826');
    if (neonLight.current) { neonLight.current.color.set(neon); neonLight.current.intensity = 2.4 + pulse(event, 'window'); }
    strips.current.forEach(material => { material?.color.set(neon); material?.emissive.set(neon); });
    if (recordLight.current) { recordLight.current.color.set(neon); recordLight.current.intensity = .2 + pulse(event, 'jukebox') + pulse(event, 'sign'); }
    if (screenGroup.current) screenGroup.current.visible = interactive.projectorOn;
    if (beam.current) beam.current.visible = interactive.projectorOn;
    if (lens.current) { lens.current.color.set(interactive.projectorOn ? '#ccdcff' : '#111019'); lens.current.emissiveIntensity = interactive.projectorOn ? 3 : 0; }
    if (dust.current) {
      dust.current.visible = event?.kind === 'dust';
      dust.current.children.forEach((child, i) => {
        child.position.set(-1 + (i % 5) * .25, 1 + Math.floor(i / 5) * .15 + (event?.progress ?? 0) * .09, -.4);
        ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = pulse(event, 'dust') * .65;
      });
    }
    if (plant.current) { plant.current.visible = event?.kind === 'plant'; plant.current.rotation.z = Math.sin((event?.progress ?? 0) * Math.PI * 4) * pulse(event, 'plant') * .17; }
  });
  const click = (action: InteractAction) => onInteract ? (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if (e.nativeEvent.detail < 2) onInteract(action); } : undefined;
  const lamp = at('lamp', [-.97, 1.64, -1.16]);
  return <>
    <color attach="background" args={['#140c18']} /><ambientLight intensity={.55} color="#bcaeb1" /><hemisphereLight intensity={.55} color="#cabdc8" groundColor="#594746" />
    <pointLight ref={purple} position={[-1.2, 1.85, -.65]} color="#be1aff" intensity={2.3} distance={4} decay={2} />
    <pointLight ref={neonLight} position={[1.1, 1.9, -.9]} color={neonColours[0]} intensity={2.4} distance={4} decay={2} />
    <spotLight position={[0, 1.95, 1.3]} target-position={[0, .1, -.2]} angle={1.1} penumbra={.8} color="#c8b9b4" intensity={2} castShadow shadow-mapSize={[model.performance?.shadowMapSize ?? 512, model.performance?.shadowMapSize ?? 512]} shadow-bias={-.001} />
    <Floor urls={urls} />
    <sprite position={[lamp[0], lamp[1], lamp[2] + .09]} scale={[.55, .55, 1]}><spriteMaterial ref={bloom} map={maps.glow} color="#dd47ff" transparent opacity={.7} blending={THREE.AdditiveBlending} depthWrite={false} /></sprite>
    <Box p={[-1.53, 1.1, 0]} s={[.06, 2.2, 3]} c="#35202a" /><Box p={[1.53, 1.1, 0]} s={[.06, 2.2, 3]} c="#30202b" /><Box p={[0, 1.1, -1.53]} s={[3, 2.2, .06]} c="#211523" />
    <SlopingRoof />
    <Box p={[0, 1.99, -1.39]} s={[2.95, .018, .018]} c={neonColours[0]} glow={1.1} materialRef={m => { strips.current[0] = m; }} />
    {[-1.46, 1.46].map((x, i) => <Box key={x} p={[x, 1.99, 0]} s={[.018, .018, 2.8]} c={neonColours[0]} glow={4} materialRef={m => { strips.current[i + 1] = m; }} />)}
    <Curtains front onToggle={onInteract ? () => onInteract('curtains') : undefined} /><Curtains position={[-1.43, 1.04, 0]} angle={Math.PI / 2} /><Curtains position={[1.43, 1.04, 0]} angle={-Math.PI / 2} />
    <Guests />
    <GltfModel url={urls.sofa} at={at('sofa', [1.07, 0, -.38])} rotation={[0, -Math.PI / 2, 0]} size={1.65} axis="x" />
    <SwivelChair at={at('chair', [-.93, 0, -.15])} onClick={click('chair')} />
    <group position={at('armchair', [-.3, 0, -.98])} scale={.48}><GltfModel url={urls.armchair} at={[0, 0, 0]} rotation={[0, .35, 0]} size={1.55} axis="y" /></group>
    <mesh position={[-.9, .012, -.44]} rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[.52, 40]} /><meshBasicMaterial color="#06000b" transparent opacity={.34} depthWrite={false} /></mesh>
    <group position={at('recordPlayer', [-1.15, 0, .57])} onClick={click('music')}>
      <Box p={[0, .42, 0]} s={[.48, .84, .42]} c="#1e1420" /><Box p={[0, .87, 0]} s={[.46, .08, .36]} c="#77514a" rough={.42} />
      <group ref={record} position={[0, .92, 0]}><mesh><cylinderGeometry args={[.145, .145, .008, 40]} /><meshStandardMaterial color="#10101a" roughness={.3} /></mesh><mesh position={[0, .007, 0]}><cylinderGeometry args={[.042, .042, .007, 20]} /><meshBasicMaterial color="#eea249" /></mesh><Box p={[.09, .008, 0]} s={[.07, .005, .004]} c="#bca48b" /></group>
      <pointLight ref={recordLight} position={[0, 1.05, .1]} color={neonColours[0]} intensity={.2} distance={1} />
    </group>
    <group position={lamp} onClick={click('lamp')}><mesh rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.06, .09, .13, 20]} /><meshStandardMaterial color="#3d243e" metalness={.6} roughness={.3} /></mesh><mesh position={[0, 0, .07]}><sphereGeometry args={[.045, 12, 8]} /><meshBasicMaterial ref={bulb} color="#f6b6ff" /></mesh></group>
    <mesh ref={mirror} position={at('mirror', [.72, 1.7, -.93])} scale={[1, .85, 1]}><icosahedronGeometry args={[.22, 2]} /><meshStandardMaterial color="#a28b99" metalness={.45} roughness={.29} /></mesh><Box p={[.72, 1.97, -.93]} s={[.007, .27, .007]} c="#6e596b" metal={.8} />
    <group position={at('projector', [-.48, 1.94, .28])} onClick={click('projector')}><Box p={[0, 0, 0]} s={[.27, .105, .19]} c="#28232e" rough={.45} /><mesh position={[.06, 0, -.104]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[.035, .035, .032, 20]} /><meshStandardMaterial ref={lens} color="#111019" emissive="#b8caff" emissiveIntensity={0} /></mesh></group>
    <group position={at('screen', [.35, 1.52, -1.35])} onClick={click('projector')}><Box p={[0, .34, 0]} s={[1.08, .045, .05]} c="#ddd2d4" /><group ref={screenGroup} visible={false}><mesh><planeGeometry args={[1.02, .61]} /><shaderMaterial vertexShader={screenVertex} fragmentShader={screenFragment} uniforms={screen} /></mesh><pointLight position={[0, 0, .28]} color="#9db4ff" intensity={1.2} distance={2} /></group></group>
    <mesh ref={beam} visible={false}><bufferGeometry><bufferAttribute attach="attributes-position" args={[new Float32Array([-.42, 1.94, .16, -.16, 1.22, -1.34, .86, 1.22, -1.34, -.42, 1.94, .16, .86, 1.22, -1.34, .86, 1.82, -1.34, -.42, 1.94, .16, .86, 1.82, -1.34, -.16, 1.82, -1.34, -.42, 1.94, .16, -.16, 1.82, -1.34, -.16, 1.22, -1.34]), 3]} /></bufferGeometry><meshBasicMaterial color="#b4c8ff" transparent opacity={.025} side={THREE.DoubleSide} depthWrite={false} /></mesh>
    <group ref={dust} visible={false}>{Array.from({ length: 15 }, (_, i) => <mesh key={i}><sphereGeometry args={[.006, 4, 4]} /><meshBasicMaterial color="#d9b9f3" transparent opacity={0} /></mesh>)}</group>
    <group ref={plant} position={[-.97, 1.42, -1.12]} visible={false}>{[-1, 1].map(side => <mesh key={side} position={[side * .04, 0, 0]} scale={[.4, 1, .1]} rotation={[0, 0, side * .5]}><sphereGeometry args={[.08, 8, 8]} /><meshStandardMaterial color="#8c4d75" /></mesh>)}</group>
  </>;
}

export function roomUrls(background: BackgroundDoc, url: (path: string) => string): Urls | null {
  const a = background.assets ?? {};
  if (!a.sofa || !a.armchair || !a.woodColor || !a.woodNormal || !a.woodRoughness) return null;
  return { sofa: url(a.sofa.path), armchair: url(a.armchair.path), woodColor: url(a.woodColor.path), woodNormal: url(a.woodNormal.path), woodRoughness: url(a.woodRoughness.path) };
}

/** 3D-rummet i en duk. `frameRef` läses vid varje advance(); `onReady` får funktionen som ritar en bild. */
export function Room3D({ model, urls, frameRef, onReady, onInteract, withDealer, preserveDrawingBuffer = false }: {
  model: RoomModel; urls: Urls; frameRef: RefObject<RoomFrame>; onReady: (advance: () => void) => void;
  onInteract?: (action: InteractAction) => void; withDealer: boolean; preserveDrawingBuffer?: boolean;
}) {
  const perf = model.performance;
  // I webbläsarens export visas scenen förminskad; dukens täthet räknas upp så att den ritar som lokalt.
  const resolution = useExportResolution();
  return <div className="vs-room3d" data-react-room="">
    <Canvas events={roomEvents} frameloop="never" dpr={(withDealer ? perf?.dprWithDealer ?? .65 : perf?.dprWithoutDealer ?? .85) * resolution} camera={{ fov: model.camera.fov, near: .05, far: 10 }}
      shadows={{ type: THREE.PCFSoftShadowMap }} gl={{ antialias: true, alpha: false, powerPreference: 'low-power', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.1, preserveDrawingBuffer }}
      fallback={<div className="vs-layer-status">3D stöds inte här. Välj en fotobakgrund.</div>}>
      <FrameContext.Provider value={frameRef}>
        <Suspense fallback={null}><RoomMaterials urls={urls}><Scene model={model} urls={urls} onInteract={onInteract} onReady={onReady} /></RoomMaterials></Suspense>
      </FrameContext.Provider>
    </Canvas>
  </div>;
}
