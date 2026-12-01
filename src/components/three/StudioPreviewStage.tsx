// Bracket Studio preview (React Three Fiber): a picture of what you are about to make, in the game's colours.
//   bracket: match slabs pop in round by round, connectors draw toward the final, then a light runs one team's
//            path to the trophy. A new path every few seconds.
//   br:      squads drop onto the island, the zone ring closes, squads caught outside fade out, and the last
//            squad standing lights up gold. Then the lobby drops in again.
// Loaded lazily by StudioPreview. `still` (reduced motion) renders the finished picture once.
import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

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

// ---------------------------------------------------------------- bracket
interface Slab { x: number; y: number; round: number; index: number }

function bracketLayout(teams: number) {
  const leaves = Math.min(16, Math.max(4, 2 ** Math.ceil(Math.log2(Math.max(2, teams)))));
  const rounds = Math.log2(leaves); // matches: leaves/2, leaves/4 ... 1
  const width = 7.6, height = leaves >= 16 ? 4.6 : 3.8;
  const slabs: Slab[] = [];
  for (let r = 0; r < rounds; r++) {
    const count = leaves / 2 ** (r + 1);
    for (let i = 0; i < count; i++) {
      const y = height / 2 - ((i + .5) / count) * height;
      slabs.push({ x: -width / 2 + (r / rounds) * width, y, round: r, index: i });
    }
  }
  return { slabs, rounds, trophy: new THREE.Vector3(width / 2 + .2, 0, 0), slabH: Math.min(.34, (height / (leaves / 2)) * .55) };
}

function Bracket({ teams, primary, secondary, still, start }: { teams: number; primary: string; secondary: string; still?: boolean; start: React.MutableRefObject<number> }) {
  const layout = useMemo(() => bracketLayout(teams), [teams]);
  const slabRefs = useRef<(THREE.Mesh | null)[]>([]);
  const trophy = useRef<THREE.Group>(null);
  const runner = useRef<THREE.Mesh>(null);
  // Connector lines: from each slab to the slab it feeds (or the trophy), as an elbow.
  const lines = useMemo(() => {
    const points: number[] = [];
    const meta: { round: number }[] = [];
    for (const slab of layout.slabs) {
      const next = slab.round === layout.rounds - 1 ? null : layout.slabs.find(s => s.round === slab.round + 1 && s.index === Math.floor(slab.index / 2));
      const to = next ? new THREE.Vector3(next.x, next.y, 0) : layout.trophy;
      const fromX = slab.x + .55, midX = (fromX + to.x - .55) / 2;
      const seg = [[fromX, slab.y], [midX, slab.y], [midX, slab.y], [midX, to.y], [midX, to.y], [to.x - (next ? .55 : .35), to.y]];
      for (const [x, y] of seg) points.push(x, y, -.02);
      meta.push({ round: slab.round });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return { geometry, meta };
  }, [layout]);
  useEffect(() => () => lines.geometry.dispose(), [lines]);
  const lineMat = useRef<THREE.LineBasicMaterial>(null);

  // The path a team takes to the title: one slab per round, re-picked every cycle.
  const path = useRef<Slab[]>([]);
  const cycle = useRef(-1);
  const pickPath = (seed: number) => {
    const random = rng(seed * 97 + 13);
    const leaves = layout.slabs.filter(s => s.round === 0).length;
    let index = Math.floor(random() * leaves);
    const chosen: Slab[] = [];
    for (let r = 0; r < layout.rounds; r++) { chosen.push(layout.slabs.find(s => s.round === r && s.index === index)!); index = Math.floor(index / 2); }
    path.current = chosen;
  };

  const base = useMemo(() => new THREE.Color('#2a2a31'), []);
  const lit = useMemo(() => new THREE.Color(primary), [primary]);
  const done = useMemo(() => new THREE.Color(secondary), [secondary]);

  useFrame(({ clock }) => {
    const t = still ? 12 : clock.elapsedTime - start.current;
    const build = 1.6; // seconds for the tree to appear
    // Every 4.5 s after the build, a new path runs to the trophy.
    const loop = Math.max(0, t - build);
    const n = Math.floor(loop / 4.5);
    if (n !== cycle.current) { cycle.current = n; pickPath(n + layout.slabs.length); }
    const local = still ? 4 : loop - n * 4.5;
    const reach = local / .55; // how many rounds the light has passed
    layout.slabs.forEach((slab, i) => {
      const mesh = slabRefs.current[i]; if (!mesh) return;
      const appear = backOut((t - slab.round * .28 - slab.index * .025) / .5);
      mesh.scale.set(appear, appear, appear);
      const onPath = path.current.indexOf(slab);
      const material = mesh.material as THREE.MeshStandardMaterial;
      if (onPath >= 0 && reach >= onPath) {
        material.color.copy(lit); material.emissive.copy(lit); material.emissiveIntensity = .55;
      } else if (slab.round < Math.floor(reach) && t > build) {
        material.color.copy(base).lerp(done, .18); material.emissive.set('#000'); material.emissiveIntensity = 0;
      } else { material.color.copy(base); material.emissive.set('#000'); material.emissiveIntensity = 0; }
      mesh.position.z = onPath >= 0 && reach >= onPath ? .08 : 0;
    });
    // Lines draw in round by round during the build.
    const segmentsPerSlab = 6;
    const drawnSlabs = layout.slabs.filter(s => t > .35 + s.round * .28 + .3).length;
    lines.geometry.setDrawRange(0, drawnSlabs * segmentsPerSlab);
    if (lineMat.current) lineMat.current.opacity = .55;
    // The light that runs the path.
    const r = runner.current;
    if (r) {
      const steps = [...path.current.map(s => new THREE.Vector3(s.x, s.y, .2)), layout.trophy.clone().setZ(.2)];
      const k = Math.min(steps.length - 1, reach);
      const a = steps[Math.floor(k)], b = steps[Math.min(steps.length - 1, Math.floor(k) + 1)];
      if (a && b) r.position.lerpVectors(a, b, ease(k - Math.floor(k)));
      r.visible = t > build && local < steps.length * .55 + .3;
    }
    // Trophy: rises after the build, flares when the light arrives.
    const g = trophy.current;
    if (g) {
      const rise = ease((t - build + .4) / .8);
      const arrive = clamp01(1 - Math.abs(reach - layout.rounds) * 1.6);
      g.scale.setScalar(.2 + rise * .8 + arrive * .18);
      g.rotation.y = t * .8;
    }
  });

  return <group position={[-.3, .55, 0]}>
    {layout.slabs.map((slab, i) => <mesh key={`${slab.round}-${slab.index}`} ref={el => { slabRefs.current[i] = el; }} position={[slab.x, slab.y, 0]} scale={0}>
      <boxGeometry args={[1.1, layout.slabH, .12]} />
      <meshStandardMaterial color="#2a2a31" metalness={.35} roughness={.45} />
    </mesh>)}
    <lineSegments geometry={lines.geometry}>
      <lineBasicMaterial ref={lineMat} color="#8a8a96" transparent opacity={0} />
    </lineSegments>
    <mesh ref={runner} visible={false}>
      <sphereGeometry args={[.09, 20, 14]} />
      <meshBasicMaterial color={primary} toneMapped={false} />
      <pointLight color={primary} intensity={4} distance={2.4} />
    </mesh>
    <group ref={trophy} position={layout.trophy} scale={.2}>
      <TrophyCup />
    </group>
  </group>;
}

function TrophyCup() {
  const cup = useMemo(() => new THREE.LatheGeometry([[0, 0], [.22, 0], [.24, .03], [.12, .07], [.06, .14], [.05, .28], [.08, .33], [.22, .4], [.3, .58], [.33, .72], [.29, .73], [.26, .6], [.0, .52]].map(([x, y]) => new THREE.Vector2(x, y)), 40), []);
  useEffect(() => () => cup.dispose(), [cup]);
  return <group position={[0, -.38, 0]}>
    <mesh geometry={cup}><meshStandardMaterial color={GOLD} metalness={1} roughness={.22} emissive="#3a2400" emissiveIntensity={.4} side={THREE.DoubleSide} /></mesh>
    {[-1, 1].map(side => <mesh key={side} position={[side * .33, .58, 0]} rotation={[0, 0, side * .3]}><torusGeometry args={[.1, .02, 8, 20, Math.PI * 1.1]} /><meshStandardMaterial color={GOLD} metalness={1} roughness={.25} /></mesh>)}
  </group>;
}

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
      : new THREE.Vector3(pointer.x * .7, pointer.y * .4 + .2, narrow ? 12.5 : 9.4);
    camera.position.lerp(target, still ? 1 : .06);
    camera.lookAt(0, kind === 'br' ? -1 : .3, 0);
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
      ? <Bracket teams={props.teams} primary={props.primary} secondary={props.secondary} still={props.still} start={start} />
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
