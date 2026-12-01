// Bracket Studio preview (React Three Fiber): a picture of what you are about to make, in the game's colours.
//   bracket: StudioBracketScene (match cards with team rows, round names, glowing rails, a comet that runs the
//            winner's path to the trophy, then a shockwave, sparks and a beam). A new winner every few seconds.
//   br:      squads drop onto the island, the zone ring closes, squads caught outside fade out, and the last
//            squad standing lights up gold. Then the lobby drops in again.
// Loaded lazily by StudioPreview. `still` (reduced motion) renders the finished picture once.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { BracketScene } from './StudioBracketScene';

export interface StudioPreviewStageProps {
  kind: 'bracket' | 'br';
  /** First-round teams for a bracket (drawn up to 16), squads for a lobby (drawn up to 25). */
  teams: number;
  primary: string;
  secondary: string;
  playKey: string;
  still?: boolean;
  lite?: boolean;
  paused?: boolean;
  onReady?: () => void;
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const ease = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const backOut = (t: number) => { const c = 1.7, x = clamp01(t) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
const GOLD = '#f5c451';

/** Seeded random, so a layout stays put while the scene re-renders. */
function rng(seed: number) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }

// ---------------------------------------------------------------- battle royale
function Lobby({ teams, primary, secondary, still, lite, start }: { teams: number; primary: string; secondary: string; still?: boolean; lite?: boolean; start: React.MutableRefObject<number> }) {
  const count = Math.min(25, Math.max(6, teams));
  const LOOP = 9;
  const squads = useMemo(() => {
    const random = rng(count * 31 + 7);
    return Array.from({ length: count }, (_, i) => {
      const a = random() * Math.PI * 2, r = Math.sqrt(random()) * 2.6;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, delay: .1 + random() * 1.2, i };
    });
  }, [count]);
  // Zone centre drifts to a spot inside the island; the last squad is the one nearest it.
  const zone = useMemo(() => { const random = rng(count * 5 + 1); const a = random() * Math.PI * 2; return new THREE.Vector2(Math.cos(a) * .7, Math.sin(a) * .7); }, [count]);
  const order = useMemo(() => squads.map(s => ({ s, d: Math.hypot(s.x - zone.x, s.z - zone.y) })).sort((a, b) => b.d - a.d), [squads, zone]);
  const winner = order[order.length - 1].s.i;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const wall = useRef<THREE.Mesh>(null);
  const crown = useRef<THREE.PointLight>(null);
  // Squads are drawn unlit so they read clearly from above: game colour lifted toward white, grey once out, gold for the winner.
  const colors = useMemo(() => ({ squad: new THREE.Color(secondary).lerp(new THREE.Color('#ffffff'), .35), out: new THREE.Color('#55555f'), win: new THREE.Color(GOLD) }), [secondary]);
  const tmp = useMemo(() => new THREE.Color(), []);

  useFrame(({ clock }) => {
    const raw = still ? LOOP - .6 : clock.elapsedTime - start.current;
    const t = raw % LOOP;
    // Zone: full island until 2.4 s, then closes on the centre to a small circle by 7.4 s.
    const close = ease((t - 2.4) / 5);
    const radius = THREE.MathUtils.lerp(3.1, .45, close);
    const cx = THREE.MathUtils.lerp(0, zone.x, close), cz = THREE.MathUtils.lerp(0, zone.y, close);
    if (ring.current) { ring.current.scale.setScalar(radius); ring.current.position.set(cx, .02, cz); }
    if (wall.current) { wall.current.scale.set(radius, 1, radius); wall.current.position.set(cx, .5, cz); }
    const m = mesh.current; if (!m) return;
    squads.forEach((s, k) => {
      const land = ease((t - s.delay) / .9);
      const y = THREE.MathUtils.lerp(4.5, .16, land) + (land < 1 ? Math.sin((t - s.delay) * 6) * .04 : 0);
      const outside = Math.hypot(s.x - cx, s.z - cz) > radius;
      const isWinner = s.i === winner && t > 7.2;
      dummy.position.set(s.x, y, s.z);
      const fade = outside ? .45 : 1;
      dummy.scale.setScalar(t < s.delay ? 0 : (isWinner ? 1.5 : 1) * (outside ? .7 : 1));
      dummy.updateMatrix();
      m.setMatrixAt(k, dummy.matrix);
      tmp.copy(isWinner ? colors.win : outside ? colors.out : colors.squad);
      m.setColorAt(k, tmp.multiplyScalar(fade));
    });
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    if (crown.current) {
      const s = squads[winner];
      crown.current.position.set(s.x, 1, s.z);
      crown.current.intensity = t > 7.2 ? 6 + Math.sin(t * 6) * 2 : 0;
    }
  });

  return <group rotation={[0, 0, 0]}>
    {/* The island and its grid. */}
    <mesh rotation={[-Math.PI / 2, 0, 0]}><circleGeometry args={[3.3, 72]} /><meshStandardMaterial color="#17171c" metalness={.3} roughness={.8} /></mesh>
    <gridHelper args={[6.6, 22, '#2b2b33', '#222228']} position={[0, .005, 0]} />
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, .01, 0]}><ringGeometry args={[3.28, 3.34, 96]} /><meshBasicMaterial color="#3a3a44" /></mesh>
    {/* The closing zone: a bright line on the ground and a soft wall. */}
    <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[.975, 1, 96]} /><meshBasicMaterial color={primary} toneMapped={false} /></mesh>
    <mesh ref={wall}><cylinderGeometry args={[1, 1, 1, 64, 1, true]} /><meshBasicMaterial color={primary} transparent opacity={.12} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} /></mesh>
    <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
      <capsuleGeometry args={[.15, .26, 4, lite ? 8 : 14]} />
      <meshBasicMaterial toneMapped={false} />
    </instancedMesh>
    <pointLight ref={crown} color={GOLD} intensity={0} distance={3} />
  </group>;
}

// ---------------------------------------------------------------- shared
function Rig({ kind, still }: { kind: StudioPreviewStageProps['kind']; still?: boolean }) {
  const { camera, size } = useThree();
  useFrame(({ clock, pointer }) => {
    const narrow = size.width < 640;
    const target = kind === 'br'
      ? new THREE.Vector3(Math.sin(clock.elapsedTime * .15) * 1.2 + pointer.x * .6, 5.2 + pointer.y * .4, (narrow ? 7.6 : 6.2))
      : new THREE.Vector3(.5 + pointer.x * .5, .4 + pointer.y * .3, narrow ? 12.8 : 8.9);
    camera.position.lerp(target, still ? 1 : .06);
    camera.lookAt(kind === 'br' ? 0 : .2, kind === 'br' ? -1 : .25, 0);
  });
  return null;
}

function Scene(props: StudioPreviewStageProps) {
  const start = useRef(0);
  const { clock, invalidate } = useThree();
  useEffect(() => { start.current = clock.elapsedTime; invalidate(); }, [props.playKey, clock, invalidate]);
  useEffect(() => { const id = requestAnimationFrame(() => props.onReady?.()); return () => cancelAnimationFrame(id); }, []);
  return <>
    <Rig kind={props.kind} still={props.still} />
    <ambientLight intensity={.55} />
    <directionalLight position={[3, 6, 5]} intensity={1.6} color="#fff3e2" />
    <pointLight position={[-5, 2, 3]} intensity={14} color={props.primary} distance={14} />
    <pointLight position={[5, -2, 3]} intensity={10} color={props.secondary} distance={14} />
    {props.kind === 'bracket'
      ? <BracketScene teams={props.teams} primary={props.primary} secondary={props.secondary} still={props.still} lite={props.lite} start={start} />
      : <Lobby teams={props.teams} primary={props.primary} secondary={props.secondary} still={props.still} lite={props.lite} start={start} />}
  </>;
}

export default function StudioPreviewStage(props: StudioPreviewStageProps) {
  return <div className="adp-stage-canvas">
    <Canvas frameloop={props.paused || props.still ? 'demand' : 'always'} dpr={props.lite ? [1, 1.5] : [1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ fov: 36, near: .1, far: 60, position: [0, 0, 10] }}
      onCreated={({ gl }) => { gl.toneMapping = THREE.NeutralToneMapping; }}>
      <Scene {...props} />
    </Canvas>
  </div>;
}
